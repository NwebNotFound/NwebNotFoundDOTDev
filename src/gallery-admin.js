// Gallery administration (T-99 part 2, docs/gallery.md "Verwaltung"). Owner only: the admin check of the Verwaltung
// (Discord session + verified mc link + rank admin) AND the site owner (PIXELWAND_OWNER_DISCORD_ID, like Studio).
// Anyone else gets a 404 that does not reveal the route; a write needs the site's own Origin (no cross-site forms).
//
// The browser compresses and strips the picture (public/design/gallery-admin.js); this module trusts none of that: it
// sniffs the bytes, strips metadata again (stripMetadata), checks the sizes and the storage budget and stores the
// copies under their SHA-256 key. Uploads become drafts. Nothing here makes a picture public except an explicit status.
import { COLLECTIONS, BUILTIN, PUBLIC_SQL, isPublicRow, sniffImage, stripMetadata, clearGalleryMemo, purgeGalleryImages } from "./gallery.js";
import { LIMITS, KINDS, STATUSES, cleanTags, okDay, uniqueSlug } from "../public/design/gallery-upload.js";
import { SMART_WALLPAPERS } from "../public/design/gallery-view.js";
import { isSiteOwner } from "./studio-api.js";
import { purgeSite } from "./admin.js";

const MAIN = "nwebnotfound.dev";
const priv = { "cache-control": "private, no-store", "x-robots-tag": "noindex" };
const out = (o, status = 200) => Response.json(o, { status, headers: priv });
const KEY = /^[0-9a-f]{64}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
const COLL = /^[a-z0-9][a-z0-9-]{0,39}$/;
const BUILTIN_SLUGS = new Set(COLLECTIONS.map((c) => c.slug));
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
const BERLIN = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });

/** Text field: trimmed, at most `max` characters, `undefined` when invalid. */
const str = (v, max, req = false) => {
  if (v == null) return req ? undefined : "";
  if (typeof v !== "string") return undefined;
  const s = v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
  if (req && !s) return undefined;
  return s.length <= max ? s : undefined;
};
const flag = (v) => (v === true || v === 1 ? 1 : v === false || v === 0 || v == null ? 0 : undefined);

/** Folders an artwork may live in: the built-in ones except the smart Wallpapers folder, and every extra row. */
export async function folderSlugs(env) {
  const rows = (await env.DB.prepare("SELECT slug FROM gallery_collections").all()).results || [];
  return new Set([...COLLECTIONS.filter((c) => !c.smart).map((c) => c.slug), ...rows.map((r) => r.slug)]);
}

/** One artwork's editable fields after merging a change into the current row. Returns { val } or { err: [fields] }. */
export function cleanArtwork(b, folders, now = Date.now()) {
  const o = {
    collection: typeof b.collection === "string" && COLL.test(b.collection) && folders.has(b.collection) ? b.collection : undefined,
    slug: typeof b.slug === "string" && SLUG.test(b.slug) && !b.slug.endsWith("-") ? b.slug : undefined,
    title_de: str(b.title_de, 120, true), title_en: str(b.title_en, 120),
    desc_de: str(b.desc_de, 2000), desc_en: str(b.desc_en, 2000),
    provenance_de: str(b.provenance_de, 400), provenance_en: str(b.provenance_en, 400),
    artist: str(b.artist, 80),
    created_on: b.created_on == null || b.created_on === "" ? null : okDay(b.created_on) ? b.created_on : undefined,
    tags: typeof b.tags === "string" || Array.isArray(b.tags) ? cleanTags(b.tags) : b.tags == null ? "" : undefined,
    kind: KINDS.includes(b.kind) ? b.kind : undefined,
    status: STATUSES.includes(b.status) ? b.status : undefined,
    publish_at: b.publish_at == null || b.publish_at === "" ? null : Number.isInteger(b.publish_at) && b.publish_at > 0 && b.publish_at < 4e12 ? b.publish_at : undefined,
    sort: b.sort == null ? 100 : Number.isInteger(b.sort) && b.sort >= 0 && b.sort <= 99999 ? b.sort : undefined,
    featured: flag(b.featured), wallpaper_ok: flag(b.wallpaper_ok), download_ok: flag(b.download_ok),
  };
  if (o.tags !== undefined && o.tags.length > 400) o.tags = undefined;
  if (o.status === "scheduled" && o.publish_at == null) o.publish_at = undefined;
  const bad = Object.keys(o).filter((k) => o[k] === undefined);
  if (bad.length) return { err: bad };
  // "Published" means public from now on: it keeps an earlier publication time, a future one becomes now.
  if (o.status === "published" && (o.publish_at == null || o.publish_at > now)) o.publish_at = now;
  if (o.status === "draft" || o.status === "withdrawn") o.publish_at = o.publish_at ?? null;
  return { val: o };
}
/** The Wallpapers folder lists pieces from every folder by their address alone, so a wallpaper's address must be unique
 *  among all wallpapers (built-in ones too), not only within its own folder. */
async function wallTaken(env, v, id) {
  if (BUILTIN.some((b) => b.wall && b.s === v.slug && b.c !== v.collection)) return true;
  return !!(await env.DB.prepare("SELECT 1 AS x FROM gallery_artworks WHERE slug = ? AND collection <> ? AND wallpaper_ok = 1 AND deleted_at IS NULL AND id <> ? LIMIT 1").bind(v.slug, v.collection, id).first());
}
const FIELDS = ["collection", "slug", "title_de", "title_en", "desc_de", "desc_en", "provenance_de", "provenance_en", "artist", "created_on", "tags", "kind", "status", "publish_at", "sort", "featured", "wallpaper_ok", "download_ok"];

/** The Chirp note for a picture (Verwaltung › What's new mechanism, table changelog, one row per artwork by `source`). */
export function announcement(row, now = Date.now()) {
  const col = COLLECTIONS.find((c) => c.slug === row.collection);
  const fde = col ? col.de : row.collection, fen = col ? col.en : row.collection;
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
  const tde = row.title_de, ten = row.title_en || row.title_de;
  return {
    day: BERLIN.format(now), area: "website", change_type: "new", source: "gallery:" + row.id,
    title_de: cut("Neu in der Galerie: " + tde, 80), title_en: cut("New in the Gallery: " + ten, 80),
    text_de: cut(row.desc_de || `Ein neues Bild im Ordner „${fde}“.`, 300),
    text_en: cut(row.desc_en || `A new picture in the “${fen}” folder.`, 300),
  };
}
/** `guard` = [id, updated_at]: the note is only written when that save went through (same D1 batch). */
const noteLive = (env, row, now, guard) => {
  const a = announcement(row, now);
  const g = guard ? "EXISTS (SELECT 1 FROM gallery_artworks WHERE id = ? AND updated_at = ?)" : "1";
  return env.DB.prepare(`INSERT INTO changelog (day, area, change_type, title_de, title_en, text_de, text_en, status, sort, version, updated_at, source)
      SELECT ?, ?, ?, ?, ?, ?, ?, 'live', 0, 1, ?, ? WHERE ${g}
      ON CONFLICT(source) WHERE source IS NOT NULL DO UPDATE SET status = 'live', title_de = excluded.title_de, title_en = excluded.title_en,
        text_de = excluded.text_de, text_en = excluded.text_en, version = version + 1, updated_at = excluded.updated_at`)
    .bind(a.day, a.area, a.change_type, a.title_de, a.title_en, a.text_de, a.text_en, now, a.source, ...(guard || []));
};
const noteOff = (env, id, now, guard) => env.DB.prepare(`UPDATE changelog SET status = 'draft', version = version + 1, updated_at = ? WHERE source = ? AND status <> 'draft'${guard ? " AND EXISTS (SELECT 1 FROM gallery_artworks WHERE id = ? AND updated_at = ?)" : ""}`)
  .bind(now, "gallery:" + id, ...(guard || []));

const SHOWN = `(a.collection IN (${COLLECTIONS.map((c) => `'${c.slug}'`).join(", ")}) OR a.collection IN (SELECT slug FROM gallery_collections WHERE hidden = 0))`;
/** Scheduled pieces whose time has come and that asked for a Chirp note get it (hourly cron and every admin list load).
 *  Only rows that are public right now: a draft or a future piece never reaches the news, the feed or Chirp. */
export async function announceDue(env, now = Date.now()) {
  let rows = [];
  try { rows = (await env.DB.prepare(`SELECT a.* FROM gallery_artworks AS a WHERE a.announce = 1 AND ${PUBLIC_SQL} AND ${SHOWN} LIMIT 20`).bind(now).all()).results || []; }
  catch { return 0; }   // before migration 0035
  if (!rows.length) return 0;
  const st = [];
  for (const r of rows) st.push(noteLive(env, r, now), env.DB.prepare("UPDATE gallery_artworks SET announce = 2 WHERE id = ? AND announce = 1").bind(r.id));
  await env.DB.batch(st);
  purgeSite("changelog");
  return rows.length;
}

/** The request body as bytes, or "too_large" as soon as it passes `max` (the rest is not read). */
async function readCapped(req, max) {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { reader.cancel().catch(() => {}); return "too_large"; }
    parts.push(value);
  }
  const all = new Uint8Array(n); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return all;
}

async function readPicture(file, max, maxSide) {
  if (!file || typeof file.arrayBuffer !== "function") return { err: "missing" };
  if (file.size > max) return { err: "too_large" };
  const raw = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(raw);
  if (!kind) return { err: "invalid_image" };
  const bytes = stripMetadata(raw);
  if (!bytes) return { err: "invalid_image" };
  if (bytes.length > max) return { err: "too_large" };
  if (!kind.width || !kind.height || Math.max(kind.width, kind.height) > maxSide) return { err: "invalid_dimensions" };
  return { ...kind, bytes, size: bytes.length, key: hex(await crypto.subtle.digest("SHA-256", bytes)) };
}

/** What each stored copy is, for the admin list and the public <picture>: the format from the sniffed bytes (never the
 *  browser's word), quality, method and SSIM as the encoder reported them (numbers only). Short keys: d display,
 *  m medium, t thumb, f fallback. */
export function encodingOf(enc, copies) {
  const FMT = { "image/avif": "avif", "image/webp": "webp", "image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif" };
  const o = {};
  for (const [k, p] of Object.entries(copies)) {
    if (!p) continue;
    const e = enc && typeof enc === "object" && enc[k] && typeof enc[k] === "object" ? enc[k] : {};
    const q = Number.isInteger(e.q) && e.q >= 0 && e.q <= 100 ? e.q : null;
    const ssim = typeof e.ssim === "number" && e.ssim >= 0 && e.ssim <= 1 ? Math.round(e.ssim * 10000) / 10000 : null;
    const how = ["original", "lossless", "oxipng"].includes(e.how) ? e.how : "";
    o[k] = { f: FMT[p.mime] || "", ...(q != null ? { q } : {}), ...(how ? { how } : {}), ...(ssim != null ? { ssim } : {}) };
  }
  return JSON.stringify(o);
}

/** Storage use: every stored gallery picture (length() of a BLOB reads its size from the record, not the bytes). */
async function usage(env) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(length(bytes)), 0) AS b FROM gallery_images").all();
  const row = r.results?.[0] || {};
  return { bytes: row.b || 0, images: row.n || 0, quota: LIMITS.quota, db: Number(r.meta?.size_after) || null };
}

const LIST_COLS = `a.id, a.collection, a.slug, a.title_de, a.title_en, a.desc_de, a.desc_en, a.provenance_de, a.provenance_en, a.artist, a.created_on, a.tags,
  a.kind, a.width, a.height, a.status, a.publish_at, a.sort, a.featured, a.wallpaper_ok, a.download_ok, a.thumb_key, a.display_key, a.original_key,
  a.medium_key, a.fallback_key, a.encoding, a.created_at, a.updated_at, a.deleted_at, a.source_bytes, a.announce,
  (SELECT length(bytes) FROM gallery_images WHERE key = a.medium_key) AS medium_bytes,
  (SELECT length(bytes) FROM gallery_images WHERE key = a.fallback_key) AS fallback_bytes,
  (SELECT length(bytes) FROM gallery_images WHERE key = a.display_key) AS display_bytes,
  CASE WHEN a.thumb_key = a.display_key THEN 0 ELSE (SELECT length(bytes) FROM gallery_images WHERE key = a.thumb_key) END AS thumb_bytes`;

export function makeGalleryAdmin({ isAdmin, logWrites = (src, r) => r }) {
  const hits = new Map();
  const limited = (id, now) => {
    const h = hits.get(id);
    if (!h || now - h.start >= 60000) { hits.set(id, { start: now, n: 1 }); return false; }
    return ++h.n > 120;
  };
  const originOk = (req) => { const o = req.headers.get("origin"); if (!o) return false; try { return new URL(o).hostname === MAIN; } catch { return false; } };
  const json = async (req, max = 16000) => {
    if (!/^application\/json\b/i.test(req.headers.get("content-type") || "")) return { err: out({ error: "json_expected" }, 415) };
    const t = await req.text();
    if (t.length > max) return { err: out({ error: "too_large" }, 413) };
    try { const b = JSON.parse(t); return b && typeof b === "object" && !Array.isArray(b) ? { b } : { err: out({ error: "invalid_json" }, 400) }; }
    catch { return { err: out({ error: "invalid_json" }, 400) }; }
  };
  const log = (env, who, item, action, before, now) => env.DB.prepare("INSERT INTO admin_log (at, discord_id, section, item, action, before_json) VALUES (?, ?, 'gallery', ?, ?, ?)")
    .bind(now, String(who.id), String(item), action, before == null ? null : JSON.stringify(before));
  const changed = () => { clearGalleryMemo(); };
  const one = (env, id) => env.DB.prepare(`SELECT ${LIST_COLS} FROM gallery_artworks AS a WHERE a.id = ?`).bind(id).first();

  async function list(env, now) {
    await announceDue(env, now).catch(() => 0);
    const [items, cols] = await env.DB.batch([
      env.DB.prepare(`SELECT ${LIST_COLS} FROM gallery_artworks AS a ORDER BY a.collection, a.sort, a.id LIMIT 1000`),
      env.DB.prepare("SELECT slug, title_de, title_en, desc_de, desc_en, sort, hidden, created_at FROM gallery_collections ORDER BY sort, slug"),
    ]);
    const builtin = COLLECTIONS.map((c) => ({ slug: c.slug, title_de: c.de, title_en: c.en, desc_de: c.dde, desc_en: c.den, sort: c.sort, hidden: 0, builtin: true,
      smart: c.smart || "", placeholder: !!c.placeholder }));
    return out({ items: (items.results || []).map((r) => ({ ...r, public: isPublicRow(r, now) })), collections: [...builtin, ...(cols.results || [])],
      usage: await usage(env), limits: LIMITS, now });
  }

  /** POST /artworks (multipart): meta (JSON), display (file), thumb (file, optional for small pictures), medium (file,
   *  optional: ≤ 960 px for phones), fallback (file: a WebP/PNG/JPEG copy, needed when the medium or display copy is
   *  AVIF, for browsers without AVIF). Always a draft. */
  async function create(req, env, who, now) {
    if (Number(req.headers.get("content-length")) > LIMITS.request) return out({ error: "too_large" }, 413);
    if (!/^multipart\/form-data\b/i.test(req.headers.get("content-type") || "")) return out({ error: "multipart_expected" }, 415);
    // The body is read with a cap, so a request without a length (chunked) cannot make the Worker buffer more.
    const body = await readCapped(req, LIMITS.request);
    if (body === "too_large") return out({ error: "too_large" }, 413);
    let form;
    try { form = await new Response(body, { headers: { "content-type": req.headers.get("content-type") } }).formData(); } catch { return out({ error: "invalid_form" }, 400); }
    let meta;
    try { meta = JSON.parse(String(form.get("meta") || "")); } catch { return out({ error: "invalid_json" }, 400); }
    if (!meta || typeof meta !== "object") return out({ error: "invalid_json" }, 400);
    const kind = KINDS.includes(meta.kind) ? meta.kind : "illustration";
    const display = await readPicture(form.get("display"), LIMITS.display, kind === "pixel" ? LIMITS.pixelSide : LIMITS.side);
    if (display.err) return out({ error: display.err, file: "display" }, display.err === "too_large" ? 413 : 400);
    const t = form.get("thumb");
    // No thumbnail: a small picture is its own (and small pixel art, which the grid scales with nearest neighbour).
    const ownThumb = (Math.max(display.width, display.height) <= LIMITS.thumbSide && display.size <= LIMITS.thumb) || (kind === "pixel" && display.size <= LIMITS.pixelThumbReuse);
    const thumb = t && typeof t !== "string" ? await readPicture(t, LIMITS.thumb, LIMITS.thumbSide) : ownThumb ? display : { err: "missing" };
    if (thumb.err) return out({ error: thumb.err, file: "thumb" }, thumb.err === "too_large" ? 413 : 400);
    if (kind === "animated" && !["image/gif", "image/webp"].includes(display.mime)) return out({ error: "invalid_fields", fields: ["kind"] }, 400);
    if (display.mime === "image/gif" && kind !== "animated" && kind !== "pixel") return out({ error: "invalid_fields", fields: ["kind"] }, 400);
    // The still frame of an animation is the reduced-motion picture (<picture><source media=…>): not AVIF, so every browser shows it.
    if (kind === "animated" && thumb.mime === "image/avif") return out({ error: "invalid_image", file: "thumb" }, 400);
    const extra = async (name, max, side) => { const f = form.get(name); return f && typeof f !== "string" ? readPicture(f, max, side) : null; };
    const medium = kind === "illustration" ? await extra("medium", LIMITS.medium, LIMITS.mediumSide) : null;
    if (medium?.err) return out({ error: medium.err, file: "medium" }, medium.err === "too_large" ? 413 : 400);
    if (medium && (medium.width > display.width || medium.height > display.height || medium.mime === "image/gif")) return out({ error: "invalid_dimensions", file: "medium" }, 400);
    const big = medium || display;
    // (an AVIF thumbnail alone needs none: the WebP medium/display copy stands in for it)
    const fallback = big.mime === "image/avif" ? await extra("fallback", LIMITS.medium, LIMITS.side) : null;
    if (fallback?.err) return out({ error: fallback.err, file: "fallback" }, fallback.err === "too_large" ? 413 : 400);
    if (fallback && (fallback.mime === "image/avif" || fallback.mime === "image/gif")) return out({ error: "invalid_image", file: "fallback" }, 400);
    if (big.mime === "image/avif" && !fallback) return out({ error: "invalid_fields", fields: ["fallback"] }, 400);
    // The public pages and the admin list read at most LIMITS.items rows: refuse more instead of losing pictures silently.
    const count = (await env.DB.prepare("SELECT COUNT(*) AS n FROM gallery_artworks").first())?.n ?? 0;
    if (count >= LIMITS.items) return out({ error: "too_many", limit: LIMITS.items }, 507);
    const folders = await folderSlugs(env);
    const taken = new Set(((await env.DB.prepare("SELECT slug FROM gallery_artworks WHERE collection = ?").bind(String(meta.collection || "")).all()).results || []).map((r) => r.slug));
    const sort = ((await env.DB.prepare("SELECT MAX(sort) AS m FROM gallery_artworks WHERE collection = ? AND deleted_at IS NULL").bind(String(meta.collection || "")).first())?.m ?? 0) + 1;
    const c = cleanArtwork({ ...meta, kind, status: "draft", publish_at: null, sort, slug: typeof meta.slug === "string" && SLUG.test(meta.slug) ? uniqueSlug(meta.slug, taken) : meta.slug }, folders, now);
    if (c.err) return out({ error: "invalid_fields", fields: c.err }, 400);
    if (c.val.wallpaper_ok && await wallTaken(env, c.val, 0)) return out({ error: "invalid_fields", fields: ["slug"], taken: true, wallpapers: true }, 400);
    // The budget counts what is new: a picture already stored (same bytes) costs nothing.
    const fresh = [display, thumb, medium, fallback].filter((p, i, a) => p && a.findIndex((x) => x && x.key === p.key) === i);
    const known = new Set(((await env.DB.prepare(`SELECT key FROM gallery_images WHERE key IN (${fresh.map(() => "?").join(", ")})`).bind(...fresh.map((p) => p.key)).all()).results || []).map((r) => r.key));
    const add = fresh.filter((p) => !known.has(p.key)).reduce((n, p) => n + p.size, 0);
    const use = await usage(env);
    if (add && use.bytes + add > LIMITS.quota) return out({ error: "storage_full", usage: use }, 507);
    const source = Number.isInteger(meta.source_bytes) && meta.source_bytes >= 0 && meta.source_bytes < 1e10 ? meta.source_bytes : 0;
    const encoding = encodingOf(meta.enc, { d: display, m: medium, t: thumb === display ? null : thumb, f: fallback });
    const v = c.val, cols = [...FIELDS, "width", "height", "thumb_key", "display_key", "medium_key", "fallback_key", "encoding", "created_at", "updated_at", "source_bytes", "announce"];
    const vals = [...FIELDS.map((k) => v[k]), display.width, display.height, thumb.key, display.key, medium?.key || null, fallback?.key || null, encoding, now, now, source, meta.announce ? 1 : 0];
    const res = logWrites("admin-gallery", await env.DB.batch([
      ...fresh.filter((p) => !known.has(p.key)).map((p) => env.DB.prepare("INSERT OR IGNORE INTO gallery_images (key, mime, width, height, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(p.key, p.mime, p.width, p.height, p.bytes, now)),
      env.DB.prepare(`INSERT INTO gallery_artworks (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")}) RETURNING id`).bind(...vals),
    ]).catch((e) => { if (/UNIQUE constraint failed/i.test(String(e?.message))) return null; throw e; }));
    if (!res) return out({ error: "invalid_fields", fields: ["slug"], taken: true }, 400);
    const id = res[res.length - 1].results[0].id;
    return out({ ok: true, item: await one(env, id), usage: await usage(env) }, 201);
  }

  /** PATCH /artworks/<id>: metadata, folder, status (+ publish_at), flags, order value and the Chirp note. */
  async function update(req, env, who, cur, now) {
    const r = await json(req); if (r.err) return r.err;
    const b = r.b;
    if (cur.deleted_at != null) return out({ error: "in_trash" }, 409);
    if (b.updated_at !== cur.updated_at) return out({ error: "conflict", item: cur }, 409);
    const merged = {}; for (const k of FIELDS) merged[k] = Object.hasOwn(b, k) ? b[k] : cur[k];
    // keep an earlier publication time when the piece stays published
    const c = cleanArtwork(merged, await folderSlugs(env), now);
    if (c.err) return out({ error: "invalid_fields", fields: c.err }, 400);
    const v = c.val;
    if (v.status === "published" && cur.status === "published" && cur.publish_at && cur.publish_at <= now) v.publish_at = cur.publish_at;
    if (v.wallpaper_ok && await wallTaken(env, v, cur.id)) return out({ error: "invalid_fields", fields: ["slug"], taken: true, wallpapers: true }, 400);
    if (v.collection !== cur.collection && !Object.hasOwn(b, "sort")) v.sort = ((await env.DB.prepare("SELECT MAX(sort) AS m FROM gallery_artworks WHERE collection = ?").bind(v.collection).first())?.m ?? 0) + 1;
    const after = { ...cur, ...v, deleted_at: null };
    const pub = isPublicRow(after, now) && (BUILTIN_SLUGS.has(after.collection) || !!(await env.DB.prepare("SELECT 1 AS x FROM gallery_collections WHERE slug = ? AND hidden = 0").bind(after.collection).first()));
    const wasPub = isPublicRow(cur, now);
    // Chirp note: `announce: true` asks for it (now, or when a scheduled piece goes public), `false` takes it back.
    let announce = cur.announce;
    if (b.announce === true) announce = cur.announce === 2 && pub ? 2 : 1;
    if (b.announce === false) announce = 0;
    const st = [];
    const upd = Math.max(now, cur.updated_at + 1);
    st.push(env.DB.prepare(`UPDATE gallery_artworks SET ${FIELDS.map((k) => k + " = ?").join(", ")}, announce = ?, updated_at = ? WHERE id = ? AND updated_at = ? AND deleted_at IS NULL`)
      .bind(...FIELDS.map((k) => v[k]), pub && announce === 1 ? 2 : announce === 2 && !pub ? 1 : announce, upd, cur.id, cur.updated_at));
    if (pub && announce >= 1) st.push(noteLive(env, after, now, [cur.id, upd]));
    if (!pub || announce === 0) st.push(noteOff(env, cur.id, now, [cur.id, upd]));
    if (pub !== wasPub) st.push(log(env, who, cur.id, pub ? "publish" : "withdraw", { status: cur.status, publish_at: cur.publish_at }, now));
    let res;
    try { res = logWrites("admin-gallery", await env.DB.batch(st)); }
    catch (e) { if (/UNIQUE constraint failed/i.test(String(e?.message))) return out({ error: "invalid_fields", fields: ["slug"], taken: true }, 400); throw e; }
    if (!res[0].meta?.changes) return out({ error: "conflict", item: await one(env, cur.id) }, 409);
    changed(); purgeSite("changelog");
    if (wasPub && !pub) await purgeGalleryImages(req, [cur.thumb_key, cur.display_key, cur.original_key, cur.medium_key, cur.fallback_key]);
    return out({ ok: true, item: { ...(await one(env, cur.id)), public: pub } });
  }

  /** Safe delete: only a piece that is not public goes to the trash (withdraw first); restore brings it back as withdrawn;
   *  only a piece in the trash can be deleted for good, and only with its address typed as confirmation. */
  async function trash(req, env, who, cur, now) {
    if (cur.deleted_at != null) return out({ ok: true, unchanged: true, item: cur });
    if (isPublicRow(cur, now)) return out({ error: "withdraw_first" }, 409);
    const st = [env.DB.prepare("UPDATE gallery_artworks SET deleted_at = ?, status = CASE WHEN status = 'scheduled' THEN 'withdrawn' ELSE status END, featured = 0, updated_at = ? WHERE id = ? AND deleted_at IS NULL").bind(now, Math.max(now, cur.updated_at + 1), cur.id),
      noteOff(env, cur.id, now), log(env, who, cur.id, "trash", { status: cur.status, publish_at: cur.publish_at }, now)];
    logWrites("admin-gallery", await env.DB.batch(st));
    changed();
    await purgeGalleryImages(req, [cur.thumb_key, cur.display_key, cur.original_key, cur.medium_key, cur.fallback_key]);
    return out({ ok: true, item: await one(env, cur.id) });
  }
  async function restore(env, who, cur, now) {
    if (cur.deleted_at == null) return out({ ok: true, unchanged: true, item: cur });
    logWrites("admin-gallery", await env.DB.batch([
      env.DB.prepare("UPDATE gallery_artworks SET deleted_at = NULL, status = CASE WHEN status = 'draft' THEN 'draft' ELSE 'withdrawn' END, announce = CASE WHEN announce = 2 THEN 1 ELSE announce END, updated_at = ? WHERE id = ?").bind(Math.max(now, cur.updated_at + 1), cur.id),
      log(env, who, cur.id, "restore", null, now)]));
    changed();
    return out({ ok: true, item: await one(env, cur.id) });
  }
  async function destroy(req, env, who, cur, now) {
    const r = await json(req); if (r.err) return r.err;
    if (cur.deleted_at == null) return out({ error: "trash_first" }, 409);
    if (r.b.confirm !== cur.slug) return out({ error: "confirm_required" }, 400);
    const keys = [...new Set([cur.thumb_key, cur.display_key, cur.original_key, cur.medium_key, cur.fallback_key].filter(Boolean))];
    const unused = `key IN (${keys.map(() => "?").join(", ")}) AND NOT EXISTS (SELECT 1 FROM gallery_artworks AS a WHERE a.thumb_key = gallery_images.key OR a.display_key = gallery_images.key OR a.original_key = gallery_images.key OR a.medium_key = gallery_images.key OR a.fallback_key = gallery_images.key)`;
    const before = { ...cur }; delete before.display_bytes; delete before.thumb_bytes; delete before.medium_bytes; delete before.fallback_bytes;
    logWrites("admin-gallery", await env.DB.batch([
      env.DB.prepare("DELETE FROM gallery_artworks WHERE id = ? AND deleted_at IS NOT NULL").bind(cur.id),
      env.DB.prepare(`DELETE FROM gallery_images WHERE ${unused}`).bind(...keys),
      env.DB.prepare("DELETE FROM changelog WHERE source = ? AND status = 'draft'").bind("gallery:" + cur.id),
      log(env, who, cur.id, "delete", before, now),
    ]));
    changed();
    await purgeGalleryImages(req, keys);
    return out({ ok: true, deleted: 1, usage: await usage(env) });
  }

  /** POST /order { collection, ids: [ids in the wanted order] }: sort becomes 1..n in one statement. */
  async function order(req, env, now) {
    const r = await json(req); if (r.err) return r.err;
    const { collection, ids } = r.b;
    if (typeof collection !== "string" || !COLL.test(collection) || !Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every((n) => Number.isInteger(n) && n > 0) || new Set(ids).size !== ids.length) return out({ error: "invalid_fields", fields: ["order"] }, 400);
    const have = ((await env.DB.prepare("SELECT id FROM gallery_artworks WHERE collection = ? AND deleted_at IS NULL").bind(collection).all()).results || []).map((x) => x.id);
    if (have.length !== ids.length || !ids.every((id) => have.includes(id))) return out({ error: "conflict" }, 409);
    const list = JSON.stringify(ids);
    await env.DB.prepare(`UPDATE gallery_artworks SET sort = (SELECT j.key + 1 FROM json_each(?1) AS j WHERE j.value = gallery_artworks.id), updated_at = MAX(updated_at + 1, ?2)
      WHERE collection = ?3 AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?1)) AND sort <> (SELECT j.key + 1 FROM json_each(?1) AS j WHERE j.value = gallery_artworks.id)`).bind(list, now, collection).run();
    changed();
    const rows = (await env.DB.prepare("SELECT id, sort, updated_at FROM gallery_artworks WHERE collection = ? AND deleted_at IS NULL ORDER BY sort, id").bind(collection).all()).results || [];
    return out({ ok: true, items: rows });
  }

  /** Folders: create a new one, rename / describe / hide an extra one. The built-in folders live in code. */
  async function collection(req, env, who, slug, now) {
    const r = await json(req); if (r.err) return r.err;
    const b = r.b;
    const o = { title_de: str(b.title_de, 80, true), title_en: str(b.title_en, 80), desc_de: str(b.desc_de, 400), desc_en: str(b.desc_en, 400),
      sort: b.sort == null ? 100 : Number.isInteger(b.sort) && b.sort >= 0 && b.sort <= 9999 ? b.sort : undefined, hidden: flag(b.hidden) };
    if (req.method === "POST" && !slug) {
      const s = typeof b.slug === "string" && COLL.test(b.slug) && !b.slug.endsWith("-") ? b.slug : undefined;
      const bad = Object.keys(o).filter((k) => o[k] === undefined).concat(s ? [] : ["slug"]);
      if (bad.length) return out({ error: "invalid_fields", fields: bad }, 400);
      if (BUILTIN_SLUGS.has(s)) return out({ error: "invalid_fields", fields: ["slug"], taken: true }, 400);
      const res = await env.DB.prepare("INSERT OR IGNORE INTO gallery_collections (slug, title_de, title_en, desc_de, desc_en, sort, hidden, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(s, o.title_de, o.title_en, o.desc_de, o.desc_en, o.sort, o.hidden, now).run();
      if (!res.meta?.changes) return out({ error: "invalid_fields", fields: ["slug"], taken: true }, 400);
      logWrites("admin-gallery", await log(env, who, s, "folder", null, now).run());
      changed();
      return out({ ok: true, collection: { slug: s, ...o, created_at: now } }, 201);
    }
    if (req.method !== "PATCH" || !slug) return out({ error: "method_not_allowed" }, 405);
    if (BUILTIN_SLUGS.has(slug)) return out({ error: "builtin" }, 409);
    const cur = await env.DB.prepare("SELECT * FROM gallery_collections WHERE slug = ?").bind(slug).first();
    if (!cur) return out({ error: "not_found" }, 404);
    const m = { title_de: Object.hasOwn(b, "title_de") ? o.title_de : cur.title_de, title_en: Object.hasOwn(b, "title_en") ? o.title_en : cur.title_en,
      desc_de: Object.hasOwn(b, "desc_de") ? o.desc_de : cur.desc_de, desc_en: Object.hasOwn(b, "desc_en") ? o.desc_en : cur.desc_en,
      sort: Object.hasOwn(b, "sort") ? o.sort : cur.sort, hidden: Object.hasOwn(b, "hidden") ? o.hidden : cur.hidden };
    const bad = Object.keys(m).filter((k) => m[k] === undefined);
    if (bad.length) return out({ error: "invalid_fields", fields: bad }, 400);
    const hiding = m.hidden && !cur.hidden, showing = !m.hidden && cur.hidden;
    const st = [env.DB.prepare("UPDATE gallery_collections SET title_de = ?, title_en = ?, desc_de = ?, desc_en = ?, sort = ?, hidden = ? WHERE slug = ?").bind(m.title_de, m.title_en, m.desc_de, m.desc_en, m.sort, m.hidden, slug),
      log(env, who, slug, "folder", cur, now)];
    let keys = [];
    if (hiding) {
      // Its pictures stop being public, so their Chirp notes go back to draft; a note that was out is written again
      // when the folder is shown (announce 2 -> 1, announceDue).
      st.push(env.DB.prepare("UPDATE changelog SET status = 'draft', version = version + 1, updated_at = ? WHERE status <> 'draft' AND source IN (SELECT 'gallery:' || id FROM gallery_artworks WHERE collection = ?)").bind(now, slug),
        env.DB.prepare("UPDATE gallery_artworks SET announce = 1 WHERE collection = ? AND announce = 2").bind(slug));
      keys = ((await env.DB.prepare("SELECT thumb_key, display_key, original_key, medium_key, fallback_key FROM gallery_artworks WHERE collection = ?").bind(slug).all()).results || []).flatMap((r) => [r.thumb_key, r.display_key, r.original_key, r.medium_key, r.fallback_key]);
    }
    logWrites("admin-gallery", await env.DB.batch(st));
    changed();
    if (hiding) { purgeSite("changelog"); await purgeGalleryImages(req, keys); }
    if (showing) await announceDue(env, now).catch(() => 0);
    return out({ ok: true, collection: { ...cur, ...m } });
  }

  /** The owner's own view of a stored picture (drafts too). Private: never in a shared cache. */
  async function picture(req, env, key) {
    if (!KEY.test(key)) return out({ error: "not_found" }, 404);
    if (req.headers.get("if-none-match") === `"${key}"`) return new Response(null, { status: 304, headers: { "cache-control": "private, max-age=86400", etag: `"${key}"` } });
    const row = await env.DB.prepare("SELECT mime, bytes FROM gallery_images WHERE key = ?").bind(key).first();
    if (!row) return out({ error: "not_found" }, 404);
    return new Response(new Uint8Array(row.bytes), { headers: { "content-type": row.mime, "cache-control": "private, max-age=86400", etag: `"${key}"`, "x-content-type-options": "nosniff", "x-robots-tag": "noindex" } });
  }

  const ROUTE = /^\/api\/admin\/gallery(?:\/(artworks|collections|order|img)(?:\/([a-z0-9-]{1,64})(?:\/(trash|restore))?)?)?$/;
  return {
    /** /api/admin/gallery/*: null when the path is not ours. */
    async api(req, env, url, now = Date.now()) {
      const p = url.pathname;
      if (p !== "/api/admin/gallery" && !p.startsWith("/api/admin/gallery/")) return null;
      const a = await isAdmin(req, env).catch(() => ({ err: 500 }));
      const m = ROUTE.exec(p);
      if (a.err || !isSiteOwner(a.user, env) || !m) return out({ error: "not_found" }, 404);
      const method = req.method;
      if (method !== "GET" && method !== "HEAD") {
        if (!originOk(req)) return out({ error: "bad_origin" }, 403);
        if (limited(String(a.user.id), now)) return out({ error: "rate_limited" }, 429);
      }
      const [, section, id, action] = m;
      try {
        if (!section) return method === "GET" ? await list(env, now) : out({ error: "method_not_allowed" }, 405);
        if (section === "img") return method === "GET" && id && !action ? await picture(req, env, id) : out({ error: "not_found" }, 404);
        if (section === "order") return method === "POST" && !id ? await order(req, env, now) : out({ error: "method_not_allowed" }, 405);
        if (section === "collections") return action ? out({ error: "not_found" }, 404) : await collection(req, env, a.user, id, now);
        if (!id) return method === "POST" ? await create(req, env, a.user, now) : out({ error: "method_not_allowed" }, 405);
        if (!/^\d{1,9}$/.test(id)) return out({ error: "not_found" }, 404);
        const cur = await one(env, +id);
        if (!cur) return out({ error: "not_found" }, 404);
        if (action === "trash" && method === "POST") return await trash(req, env, a.user, cur, now);
        if (action === "restore" && method === "POST") return await restore(env, a.user, cur, now);
        if (!action && method === "PATCH") return await update(req, env, a.user, cur, now);
        if (!action && method === "DELETE") return await destroy(req, env, a.user, cur, now);
        if (!action && method === "GET") return out({ item: { ...cur, public: isPublicRow(cur, now) } });
        return out({ error: "method_not_allowed" }, 405);
      } catch (e) {
        if (/no such (table|column)/i.test(String(e?.message))) return out({ error: "migration_missing" }, 503);
        throw e;
      }
    },
  };
}

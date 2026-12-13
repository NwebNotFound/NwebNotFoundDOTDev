// Only the confirmed site owner can upload, inspect a draft, or change publication.
// Public metadata and downloads are projected from the same D1 row on every request.
import { PART, LIMIT, STEM_LIMIT, TYPES } from "../public/design/studio-format.js";
import { archivePlan } from "./studio-zip.js";
import { locationFor, planArchive, previewSeconds, verifyRelease } from "./studio-archive.js";

// Leave headroom for database pages, metadata, and the account's other objects.
export const QUOTA = 4 * 1024 ** 3;
const media = (env, item) => env.STUDIO_AUDIO.getByName(item.files[0].object);

const origin = "https://nwebnotfound.dev";
const slug = /^[a-z0-9][a-z0-9-]{0,62}$/;
const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const error = (reason, status = 400) => reply({ error: reason }, status);
const missing = () => error("not_found", 404);
const change = (r) => r.meta?.changes === 1;
const clean = (x, max) => typeof x === "string" && x.trim().length <= max ? x.trim() : "";
const unpack = row => row && ({ ...row, meta: JSON.parse(row.meta), files: JSON.parse(row.files) });
const complete = item => item.files.every(f => f.parts.length === Math.ceil((f.kept ?? f.bytes) / PART));
const all = async (db, where) => (await db.prepare("SELECT * FROM studio_items " + where).all()).results.map(unpack);
const get = async (db, id) => unpack(await db.prepare("SELECT * FROM studio_items WHERE id = ?").bind(id).first());
const validCrc = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const filename = s => s.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

function metadata(m, kind) {
  if (!m || typeof m !== "object") return null;
  const title = clean(m.title, 120), bpm = Number(m.bpm) || 0;
  if (!title || !(bpm === 0 || bpm >= 1 && bpm <= 999) || !Array.isArray(m.tags) ||
      m.tags.length > 12 || m.tags.some(t => !clean(t, 32)) ||
      (m.terms && !clean(m.terms, 1500)) || (m.info && !clean(m.info, 800)) ||
      (m.parent && !slug.test(m.parent))) return null;
  return { title, bpm, key: clean(m.key, 16), tags: [...new Set(m.tags.map(t => t.trim()))],
    instrument: clean(m.instrument, 40), info: clean(m.info, 800), terms: clean(m.terms, 1500),
    parent: kind === "loop" ? m.parent || "" : "", download: kind === "loop" || (kind === "track" && m.download === true) };
}

function fileList(input, kind, id) {
  if (!Array.isArray(input) || !input.length || input.length > (kind === "track" ? 9 : 1)) return null;
  const result = [];
  for (const [i, f] of input.entries()) {
    if (!f || !Object.hasOwn(TYPES, f.ext) || !Number.isInteger(f.bytes) || f.bytes < 12 ||
        f.bytes > LIMIT || !validCrc(f.crc) || !clean(f.name, 60) ||
        (kind === "project") !== (f.ext === "flp") ||
        ((kind === "loop" || input.length > 1) && f.ext !== "wav") ||
        (kind !== "project" && !(Number.isFinite(f.duration) && f.duration > 0 && f.duration <= 3600))) return null;
    const label = i ? String(i).padStart(2, "0") + "-" + (filename(f.name) || "Stem") : kind === "track" ? "Mix" : kind === "loop" ? "Loop" : "Project";
    const peaks = Array.isArray(f.peaks) && f.peaks.length <= 360 && f.peaks.every(n => Number.isInteger(n) && n >= 0 && n <= 100) ? f.peaks : [];
    result.push({ name: f.name.trim(), filename: id + "-" + label + "." + f.ext, ext: f.ext, bytes: f.bytes,
      duration: f.duration || 0, peaks, crc: f.crc, parts: [] });
  }
  return result;
}

function view(item, admin = false) {
  const { id, kind, meta, files, published_at } = item;
  const out = { id, kind, ...meta, released: published_at, files: files.map((file, i) => {
    const { parts, crc, partial, object, kept, ...visible } = file;
    if (admin) { visible.received = parts.length; visible.checksum = crc; }
    return visible;
  }) };
  if (files.length > 1) out.zipBytes = archivePlan(item).bytes;
  if (meta.archive) {
    out.archive = { tag: meta.archive.tag, seconds: meta.archive.seconds };
    if (admin) out.archive.pending = !!meta.archive.pending;
  }
  if (admin) Object.assign(out, { version: item.version, state: item.state, ready: complete(item), bytes: item.bytes });
  return out;
}

export async function releases(env) {
  if (!env.STUDIO_AUDIO) return [];
  const items = await all(env.DB, "WHERE state='live' AND kind IN ('track','loop') ORDER BY published_at DESC,id");
  const live = items.filter(complete).map(item => view(item));
  for (const item of live) if (item.parent && !live.some(t => t.kind === "track" && t.id === item.parent)) item.parent = "";
  return live;
}

async function start(env, input) {
  const { id, kind } = input;
  if (typeof id !== "string" || !slug.test(id) || !["loop","track","project"].includes(kind)) return error("invalid_item");
  const meta = metadata(input, kind), files = fileList(input.files, kind, id);
  if (!meta || !files) return error("invalid_files");
  const bytes = files.reduce((total, file) => total + file.bytes, 0);
  if (bytes - files[0].bytes > STEM_LIMIT) return error("stems_too_large", 413);
  files[0].object = crypto.randomUUID();
  // Reusing a link after deletion must invalidate every tab holding the old item.
  const version = Number.parseInt(crypto.randomUUID().replaceAll("-", "").slice(0, 12), 16) + 1;
  // Reserve the entire release, including any interrupted uploads, before accepting bytes.
  const result = await env.DB.prepare(`INSERT OR IGNORE INTO studio_items (id,kind,meta,files,bytes,version,updated_at)
    SELECT ?,?,?,?,?,?,? WHERE COALESCE((SELECT SUM(bytes) FROM studio_items),0) + ? <= ?`)
    .bind(id, kind, JSON.stringify(meta), JSON.stringify(files), bytes, version, Date.now(), bytes, QUOTA).run();
  if (!change(result)) return await get(env.DB, id) ? error("id_taken", 409) : error("storage_full", 413);
  return reply({ id, version }, 201);
}

async function upload(req, env, item, i, part) {
  const f = item.files[i];
  if (!f || item.state !== "draft" || item.published_at || part !== f.parts.length ||
      part >= Math.ceil(f.bytes / PART) || item.version !== Number(req.headers.get("If-Match"))) return error("conflict", 409);
  const bytes = Math.min(PART, f.bytes - PART * part);
  if (req.headers.get("Content-Type") !== "application/octet-stream" || Number(req.headers.get("Content-Length")) !== bytes) return error("invalid_size");
  const result = await media(env, item).append(req.body, f, part, i ? item.files[0] : null, item.kind === "loop");
  if (result.error) return error(result.error);
  const { key, head, checksum } = result;
  Object.assign(f, head, { partial: checksum });
  f.parts.push(key);
  const updated = await env.DB.prepare("UPDATE studio_items SET files=?, updated_at=?, version=version+1 WHERE id=? AND version=? AND state='draft'")
    .bind(JSON.stringify(item.files), Date.now(), item.id, item.version).run();
  if (!change(updated)) {
    await media(env, item).discard(key);
    return error("conflict", 409);
  }
  const ready = complete(item);
  // A dropped D1 acknowledgement can leave an extra immutable chunk. At completion
  // there are no more valid writes, so this manifest also covers private projects.
  if (ready && !await media(env, item).reconcile(item.files)) return error("syncing",503);
  return reply({ version: item.version + 1, ready });
}

async function archive(env, item, input) {
  const { action, tag, confirm } = input;
  const object = media(env, item);
  const resuming = item.state === "draft" && !!item.meta.archive?.pending;
  if ((!resuming && item.state !== "live") || item.kind !== "track" || !complete(item)) return error("invalid_action");
  if (action === "archive" && (confirm !== item.id || input.backup !== true)) return error("backup_required");
  if (item.meta.archive?.pending) {
    if (action !== "archive" || tag !== item.meta.archive.tag) return error("conflict", 409);
    if (!await verifyRelease(item, tag, object)) return error("release_mismatch");
  } else {
    const plan = planArchive(item, tag);
    if (!plan) return error("invalid_tag");
    const hashes = await verifyRelease(item, tag, object);
    if (!hashes) return error("release_mismatch");
    if (action === "check_archive") return reply({ tag, savings: plan.savings, seconds: previewSeconds });
    item.meta.archive = { tag, seconds: previewSeconds, pending: true, hashes };
    item.files = plan.files;
    // Switch the links before pruning full-length stems. Keep the original reservation
    // until the object confirms that it has retained exactly the preview data.
    const swap = await env.DB.prepare(`UPDATE studio_items SET meta=?, files=?, version=version+1, updated_at=?
      WHERE id=? AND version=? AND state='live'`)
      .bind(JSON.stringify(item.meta), JSON.stringify(item.files), Date.now(), item.id, item.version).run();
    if (!change(swap)) return error("conflict", 409);
    item.version++;
  }
  if (!await object.reconcile(item.files)) return error("syncing", 503);
  delete item.meta.archive.pending;
  const retained = item.files.reduce((a,f) => a + (f.kept ?? f.bytes), 0);
  const done = await env.DB.prepare("UPDATE studio_items SET meta=?, bytes=?, version=version+1, updated_at=? WHERE id=? AND version=?")
    .bind(JSON.stringify(item.meta), retained, Date.now(), item.id, item.version).run();
  return change(done) ? reply({ savings: item.bytes - retained }) : error("conflict", 409);
}

async function modify(env, item, input) {
  if (input.version !== item.version) return error("conflict", 409);
  const { action } = input;
  if (action === "archive" || action === "check_archive") return archive(env, item, input);
  if (item.meta.archive?.pending && action !== "withdraw" && action !== "delete") return error("conflict",409);
  if (action === "delete") {
    if (item.state === "live" || input.confirm !== item.id) return error("withdraw_first", 409);
    if (item.state !== "deleting") {
      const locked = await env.DB.prepare("UPDATE studio_items SET state='deleting', version=version+1 WHERE id=? AND version=? AND state='draft'")
        .bind(item.id, item.version).run();
      if (!change(locked)) return error("conflict", 409);
    }
    // A failed storage operation leaves a non-public tombstone. The owner can retry it.
    await media(env, item).erase();
    await env.DB.prepare("DELETE FROM studio_items WHERE id=? AND state='deleting' AND json_extract(files,'$[0].object')=?")
      .bind(item.id, item.files[0].object).run();
    return reply({ deleted: true });
  }
  if (item.state === "deleting" || !["save", "publish", "withdraw"].includes(action)) return error("invalid_action");
  const publishing = action === "publish";
  if (item.state === "live" && action !== "withdraw") return error("withdraw_first", 409);
  const m = action === "withdraw" ? item.meta : metadata(input, item.kind);
  if (!m) return error("invalid_item");
  if (item.meta.archive) {
    if (["title","bpm","key","terms"].some(k => m[k] !== item.meta[k])) return error("archive_locked");
    m.archive = item.meta.archive;
  }
  if (publishing) {
    if (!complete(item) || item.kind === "project" || input.cleared !== true) return error("not_cleared");
    if (m.download && item.files[0].ext !== "wav") return error("wav_only");
    if ((m.download || item.files.length > 1) && !m.terms) return error("terms_required");
    if (m.parent) {
      const parent = await get(env.DB, m.parent);
      if (parent?.kind !== "track" || parent.state !== "live") return error("invalid_parent");
    }
    if (!await media(env, item).verify(item.files)) return error("syncing", 503);
    if (m.archive && !await verifyRelease(item, m.archive.tag, media(env,item))) return error("release_mismatch");
  }
  const now = Date.now();
  const result = await env.DB.prepare(`UPDATE studio_items SET meta=?, state=?, version=version+1,
    published_at=COALESCE(published_at,?), updated_at=? WHERE id=? AND version=?`)
    .bind(JSON.stringify(m), publishing ? "live" : "draft", publishing ? now : null, now, item.id, item.version).run();
  return change(result) ? reply({ version: item.version + 1 }) : error("conflict", 409);
}

export function byteRange(header, size) {
  if (!header) return [0, size - 1];
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!m || !m[1] && !m[2]) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from <= to && from < size ? [from, to] : null;
}

async function deliver(req, env, item, slot, admin, download) {
  if (!complete(item) || item.state === "deleting" || (!admin && (item.state !== "live" || item.kind === "project"))) return missing();
  const zip = slot === "stems.zip";
  const f = item.files[Number(slot)];
  if (zip && item.meta.archive && req.method === "GET" && new URL(req.url).searchParams.has("check")) {
    // A single short-lived public availability check covers the entire package.
    // Unique per release to avoid carrying health across withdraw/recreate cycles.
    const cache = caches.default;
    const key = new Request(origin + "/__studio/" + item.files[0].object + "/" + item.meta.archive.tag);
    const cached = await cache.match(key);
    if (cached) return reply(await cached.json());
    const available = !!await verifyRelease(item, item.meta.archive.tag, media(env,item));
    await cache.put(key, Response.json({ available }, { headers: { "Cache-Control":"public,max-age=" + (available ? 300 : 30) } })).catch(()=>{});
    return reply({ available });
  }
  if (zip && item.files.length < 2 || !zip && (!f || (!admin && download && slot === "0" && !item.meta.download))) return missing();
  // Native players (no Web Audio) request a small, independently playable WAV.
  // Never send a native player to GitHub for a retained stem preview.
  const preview = !zip && slot !== "0" && !download && new URL(req.url).searchParams.has("preview");
  const size = zip ? archivePlan(item).bytes : preview ?
    f.offset + Math.min(f.frames, f.rate * previewSeconds) * f.frame : f.bytes;
  const range = !zip && req.headers.get("Range");
  const bounds = byteRange(range, size);
  if (!bounds) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size, "Cache-Control":"no-store" } });
  const [from, to] = bounds, length = to - from + 1;
  if (!preview && item.meta.archive && (zip || slot !== "0" && (download || !range || to >= f.kept))) {
    const name = zip ? item.id + "-Stems.zip" : f.filename;
    return new Response(null, { status: 302, headers: {
      "Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer",
      Location: locationFor(item.meta.archive.tag, name)
    }});
  }
  const attachment = zip || download || item.kind === "project";
  const headers = {
    "Cache-Control": "private, no-store, no-transform",
    "Content-Type": zip ? "application/zip" : TYPES[f.ext],
    "Content-Length": String(length),
    "Content-Disposition": (attachment ? "attachment" : "inline") + '; filename="' + (zip ? item.id + "-Stems.zip" : f.filename) + '"',
    "Accept-Ranges": zip ? "none" : "bytes",
    "X-Content-Type-Options": "nosniff",
  };
  if (range) headers["Content-Range"] = `bytes ${from}-${to}/${size}`;
  const init = { headers, status: range ? 206 : 200 };
  if (req.method === "HEAD") return new Response(null, init);
  const stream = await media(env, item).open(item, slot, from, to, preview ? size : 0);
  return new Response(stream, init);
}

export const isSiteOwner = (user, env) => !!user?.id && /^\d{17,20}$/.test(env.PIXELWAND_OWNER_DISCORD_ID || "") &&
  String(user.id) === env.PIXELWAND_OWNER_DISCORD_ID;

export async function studioApi(req, env, ctx, url, adminCheck) {
  const match = /^\/api\/(admin\/)?studio(?:\/([a-z0-9][a-z0-9-]{0,62})(?:\/(stems\.zip|[0-8])(?:\/(\d{1,2}))?)?)?$/.exec(url.pathname);
  if (!match) return missing();
  const [, admin, id, slot, part] = match;
  const method = req.method;
  if (admin) {
    const { user } = await adminCheck(req, env);
    if (!isSiteOwner(user, env)) return missing();
    if (!["GET", "HEAD"].includes(method) && req.headers.get("Origin") !== origin) return error("bad_origin", 403);
  } else if (method !== "GET" && method !== "HEAD") return missing();
  if (!env.STUDIO_AUDIO) return error("unavailable", 503);
  try {
    if (!id && method === "GET") {
      if (!admin) return reply({ items: await releases(env) });
      const items = await all(env.DB, "ORDER BY updated_at DESC");
      return reply({ items: items.map(r => view(r, true)), used: items.reduce((a, r) => a + r.bytes, 0), quota: QUOTA });
    }
    const item = id && await get(env.DB, id);
    if (id && !item) return missing();
    if (slot !== undefined) {
      if (part !== undefined) return admin && method === "PUT" && slot !== "stems.zip" ?
        await upload(req, env, item, Number(slot), Number(part)) : missing();
      if (method === "GET" || method === "HEAD") return await deliver(req, env, item, slot, admin, url.searchParams.has("download"));
      return missing();
    }
    if (!admin || method !== "POST") return missing();
    if (!/^application\/json\b/i.test(req.headers.get("Content-Type") || "") || Number(req.headers.get("Content-Length")) > 50000) return error("invalid_item");
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object") return error("invalid_item");
    return id ? await modify(env, item, input) : await start(env, input);
  } catch {
    return error("unavailable", 503);
  }
}

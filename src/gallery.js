// Gallery (T-99, migration 0035, docs/gallery.md). The data behind /gallery: built-in collections and the built-in
// public artwork from files this site already serves (code, not database rows), plus what Nils adds in D1.
//
// Only public artwork leaves this module: status 'published' (publish_at empty or past) or 'scheduled' with a past
// publish_at, not deleted, in a collection that exists and is not hidden. Drafts, future scheduled pieces and
// withdrawn ones never reach a page, the JSON in a page, a picture address, a wallpaper or the search.
import { render, esc, SMART_WALLPAPERS } from "../public/design/gallery-view.js";

/** Built-in folders. `placeholder`: hidden until something public is in it. `smart: "wallpaper"`: also shows every
 *  picture from other folders that may be used as a wallpaper. */
export const COLLECTIONS = [
  { slug: "cyberpunk", de: "Cyberpunk", en: "Cyberpunk", dde: "Cyberpunk-Bilder: Figuren, Städte und Stimmungen.", den: "Cyberpunk artwork: characters, cities and moods.", sort: 10 },
  { slug: "cardbound", de: "Card Bound", en: "Card Bound", dde: "Öffentliche Grafik aus dem Kartenspiel Card Bound.", den: "Public art from the card game Card Bound.", sort: 20 },
  { slug: "my-cardbound", de: "Meine Card-Bound-Sammlung", en: "My Card Bound collection", dde: "", den: "", sort: 30, placeholder: true },
  { slug: "capribi", de: "Capribi", en: "Capribi", dde: "", den: "", sort: 40, placeholder: true },
  { slug: "harutronic", de: "Harutronic", en: "Harutronic", dde: "", den: "", sort: 50, placeholder: true },
  { slug: "nwebos", de: "NwebOS", en: "NwebOS", dde: "Hintergründe und Symbole dieses Desktops.", den: "Wallpapers and icons of this desktop.", sort: 60 },
  { slug: "landscapes", de: "Landschaften", en: "Landscapes", dde: "Landschaften und Umgebungen.", den: "Landscapes and environments.", sort: 70 },
  { slug: "personal", de: "Persönlich", en: "Personal", dde: "Weitere ausgewählte Bilder.", den: "Other selected pictures.", sort: 80 },
  { slug: SMART_WALLPAPERS, de: "Hintergründe", en: "Wallpapers", dde: "Alles, was du als Desktop-Hintergrund nehmen kannst.", den: "Everything you can use as your desktop wallpaper.", sort: 90, smart: "wallpaper" },
];

const DESK = "/design/desktop/";
const NWEBOS_LINK = { href: "/chirp/@nwebos", de: "NwebOS in Chirp", en: "NwebOS in Chirp" };
const DESK_SOURCE = { pde: "Desktop von NwebOS, seit dem 13. Dezember 2026.", pen: "NwebOS desktop, since 13 December 2026." };
/** Built-in public artwork: files in public/ that the site already shows. `wall` is the existing desktop paper id
 *  (public/design/nwebos.js papers), so "Set as wallpaper" picks the same wallpaper as Desktop settings. */
export const BUILTIN = [
  { c: "nwebos", s: "meadow-day", de: "Wiese am Tag", en: "Meadow by day", dde: "Das Standard-Hintergrundbild von NwebOS: ein grüner Hügel unter blauem Himmel.", den: "The default NwebOS wallpaper: a green hill under a blue sky.",
    date: "2026-12-13", ...DESK_SOURCE, tags: ["wallpaper", "landscape", "day", "nwebos"], kind: "illustration", w: 1672, h: 941, feat: true, wall: "meadow", file: DESK + "meadow.webp" },
  { c: "nwebos", s: "meadow-night", de: "Wiese bei Nacht", en: "Meadow at night", dde: "Dieselbe Wiese im Nachtmodus des Desktops.", den: "The same meadow in the desktop’s night mode.",
    date: "2026-12-13", ...DESK_SOURCE, tags: ["wallpaper", "landscape", "night", "nwebos"], kind: "illustration", w: 1672, h: 941, wall: "meadow", file: DESK + "meadow-night.webp" },
  { c: "nwebos", s: "hillside-studio-day", de: "Studio am Hang", en: "Hillside Studio", dde: "Pixel-Hintergrund: ein Haus am See, Berge und eine Katze auf dem Zaun.", den: "Pixel wallpaper: a house by the lake, mountains and a cat on the fence.",
    date: "2026-12-13", ...DESK_SOURCE, tags: ["wallpaper", "pixel-art", "landscape", "day", "cat", "nwebos"], kind: "pixel", w: 512, h: 288, feat: true, wall: "studio", file: DESK + "day.png" },
  { c: "nwebos", s: "hillside-studio-night", de: "Studio am Hang bei Nacht", en: "Hillside Studio at night", dde: "Dasselbe Haus nachts, mit hellen Fenstern und Mondsichel.", den: "The same house at night, with lit windows and a crescent moon.",
    date: "2026-12-13", ...DESK_SOURCE, tags: ["wallpaper", "pixel-art", "landscape", "night", "cat", "nwebos"], kind: "pixel", w: 512, h: 288, feat: true, wall: "studio", file: DESK + "night.png" },
  { c: "nwebos", s: "hillside-studio-phone-day", de: "Studio am Hang, hochkant", en: "Hillside Studio, portrait", dde: "Die Fassung für Handys im Hochformat.", den: "The version for phones held upright.",
    date: "2026-12-13", ...DESK_SOURCE, tags: ["wallpaper", "pixel-art", "phone", "day", "nwebos"], kind: "pixel", w: 224, h: 432, wall: "studio", file: DESK + "day-portrait.png" },
  { c: "nwebos", s: "hillside-studio-phone-night", de: "Studio am Hang, hochkant bei Nacht", en: "Hillside Studio, portrait at night", dde: "Die Handy-Fassung bei Nacht.", den: "The phone version at night.",
    date: "2026-12-13", ...DESK_SOURCE, tags: ["wallpaper", "pixel-art", "phone", "night", "nwebos"], kind: "pixel", w: 224, h: 432, wall: "studio", file: DESK + "night-portrait.png" },
  { c: "nwebos", s: "nwebos-cat", de: "Die NwebOS-Katze", en: "The NwebOS cat", dde: "Das Symbol, das NwebOS auf dem Startbildschirm eines Handys zeigt.", den: "The icon NwebOS shows on a phone’s home screen.",
    date: "2026-12-13", pde: "App-Symbol von NwebOS.", pen: "NwebOS app icon.", tags: ["pixel-art", "icon", "cat", "nwebos"], kind: "pixel", w: 180, h: 180, file: DESK + "cat-180.png" },
  { c: "nwebos", s: "phone-icons", de: "Symbole für den Handy-Startbildschirm", en: "Phone home screen icons", dde: "Elf Symbole in 32 Pixeln aus dem ersten Handy-Startbildschirm von NwebOS.", den: "Eleven 32-pixel icons from NwebOS’s first phone home screen.",
    date: "2026-11-07", pde: "Symbolleiste von NwebOS, November 2026.", pen: "NwebOS icon sheet, November 2026.", tags: ["pixel-art", "icon", "phone", "nwebos"], kind: "pixel", w: 352, h: 32, file: "/nwebos/icons-32.png" },
  { c: "cardbound", s: "desktop-card", de: "Card-Bound-Karte vom Desktop", en: "Card Bound desktop card", dde: "Die Karte, mit der der NwebOS-Desktop Card Bound öffnet.", den: "The card that opens Card Bound from the NwebOS desktop.",
    date: "2026-12-16", pde: "Desktop-Verknüpfung von Card Bound, seit dem 16. Dezember 2026.", pen: "Card Bound desktop shortcut, since 16 December 2026.", tags: ["pixel-art", "card-bound"], kind: "pixel", w: 96, h: 144, feat: true, file: DESK + "card-bound.png",
    links: [{ href: "https://cardbound.nwebnotfound.dev/", de: "Card Bound spielen", en: "Play Card Bound" }, { href: "/chirp/@cardbound", de: "Card Bound in Chirp", en: "Card Bound in Chirp" }] },
];

/** The public condition, in SQL (bind ?1 = now in ms) and the same rule in JS (unit-tested against each other). */
export const PUBLIC_SQL = `a.deleted_at IS NULL AND ((a.status = 'published' AND (a.publish_at IS NULL OR a.publish_at <= ?1)) OR (a.status = 'scheduled' AND a.publish_at IS NOT NULL AND a.publish_at <= ?1))`;
export function isPublicRow(row, now = Date.now()) {
  if (!row || row.deleted_at != null) return false;
  if (row.status === "published") return row.publish_at == null || row.publish_at <= now;
  if (row.status === "scheduled") return row.publish_at != null && row.publish_at <= now;
  return false;
}

export const imagePath = (key) => "/api/gallery/img/" + key;
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
const COLL = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KEY = /^[0-9a-f]{64}$/;
const tagList = (s) => String(s || "").split(",").map((t) => t.trim().toLowerCase()).filter((t) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(t)).slice(0, 12);
function linkList(json) {
  let v = [];
  try { v = JSON.parse(json || "[]"); } catch { return []; }
  return (Array.isArray(v) ? v : []).slice(0, 6).filter((l) => l && typeof l.href === "string" && (/^\/[a-z0-9]/i.test(l.href) || /^https:\/\/[^\s"<>]+$/.test(l.href)) && !l.href.startsWith("//"))
    .map((l) => ({ href: l.href.slice(0, 300), de: String(l.de || l.en || l.href).slice(0, 120), en: String(l.en || l.de || l.href).slice(0, 120) }));
}

/** A D1 row as a public item. */
export function rowToItem(r) {
  return {
    c: r.collection, s: r.slug, de: r.title_de, en: r.title_en || "", dde: r.desc_de || "", den: r.desc_en || "", date: r.created_on || "",
    artist: r.artist || "", pde: r.provenance_de || "", pen: r.provenance_en || "", tags: tagList(r.tags), links: linkList(r.links),
    kind: ["pixel", "illustration", "animated"].includes(r.kind) ? r.kind : "illustration", w: r.width, h: r.height,
    feat: !!r.featured, wall: r.wallpaper_ok ? (r.kind === "pixel" ? "gp:" : "g:") + r.collection + "/" + r.slug : "",
    dl: !!(r.download_ok && r.original_key), sort: r.sort ?? 100,
    t: imagePath(r.thumb_key), d: imagePath(r.display_key), o: r.download_ok && r.original_key ? imagePath(r.original_key) : "",
  };
}
const builtinItem = (b, i) => ({ c: b.c, s: b.s, de: b.de, en: b.en, dde: b.dde, den: b.den, date: b.date, artist: b.artist || "", pde: b.pde || "", pen: b.pen || "",
  tags: b.tags, links: b.links || [NWEBOS_LINK], kind: b.kind, w: b.w, h: b.h, feat: !!b.feat, wall: b.wall || "", dl: !!b.dl, sort: i, t: b.thumb || b.file, d: b.file, o: b.dl ? b.file : "" });

/** Pure: built-ins + public rows + extra collections → the data the views use. Rows are filtered again here. */
export function assemble(rows = [], extraCollections = [], now = Date.now()) {
  const cols = COLLECTIONS.map((c) => ({ ...c }));
  for (const x of extraCollections) {
    if (!x || !COLL.test(x.slug) || cols.some((c) => c.slug === x.slug) || x.hidden) continue;
    cols.push({ slug: x.slug, de: x.title_de, en: x.title_en || "", dde: x.desc_de || "", den: x.desc_en || "", sort: x.sort ?? 100 });
  }
  const hidden = new Set(extraCollections.filter((x) => x && x.hidden).map((x) => x.slug));
  const known = new Set(cols.map((c) => c.slug));
  const items = BUILTIN.map(builtinItem);
  for (const r of rows) {
    if (!isPublicRow(r, now) || !known.has(r.collection) || hidden.has(r.collection)) continue;
    if (!SLUG.test(r.slug) || !KEY.test(r.thumb_key || "") || !KEY.test(r.display_key || "")) continue;
    if (items.some((it) => it.c === r.collection && it.s === r.slug)) continue;   // a built-in keeps its address
    items.push(rowToItem(r));
  }
  const rank = new Map(cols.map((c) => [c.slug, c.sort]));
  items.sort((a, b) => (rank.get(a.c) - rank.get(b.c)) || (a.sort - b.sort) || String(b.date).localeCompare(String(a.date)) || a.s.localeCompare(b.s));
  cols.sort((a, b) => a.sort - b.sort || a.slug.localeCompare(b.slug));
  for (const c of cols) c.count = c.smart === "wallpaper" ? items.filter((it) => it.c === c.slug || it.wall).length : items.filter((it) => it.c === c.slug).length;
  return { collections: cols, items };
}

// One query each for rows and collections, no picture bytes. Kept for 30 s per Worker instance, so a busy gallery does
// not read D1 on every page; a change shows up within half a minute. Before migration 0035 the queries fail and the
// gallery shows its built-in pictures only.
const ROW_COLS = "a.collection, a.slug, a.title_de, a.title_en, a.desc_de, a.desc_en, a.created_on, a.artist, a.provenance_de, a.provenance_en, a.tags, a.links, a.kind, a.width, a.height, a.status, a.publish_at, a.sort, a.featured, a.wallpaper_ok, a.download_ok, a.thumb_key, a.display_key, a.original_key, a.deleted_at";
let MEMO = null;
export function clearGalleryMemo() { MEMO = null; }
export async function loadGallery(env, now = Date.now()) {
  if (MEMO && now - MEMO.at < 30000 && now >= MEMO.at) return MEMO.data;
  let rows = [], cols = [];
  try {
    const [a, c] = await env.DB.batch([
      env.DB.prepare(`SELECT ${ROW_COLS} FROM gallery_artworks AS a WHERE ${PUBLIC_SQL} ORDER BY a.sort, a.id LIMIT 500`).bind(now),
      env.DB.prepare("SELECT slug, title_de, title_en, desc_de, desc_en, sort, hidden FROM gallery_collections ORDER BY sort, slug LIMIT 100"),
    ]);
    rows = a.results || []; cols = c.results || [];
  } catch { rows = []; cols = []; }
  // A scheduled piece shows up at most 30 s after its time (the memo), never before it (the query).
  const data = assemble(rows, cols, now);
  MEMO = { at: now, data };
  return data;
}

/** The view for a /gallery address and query. Returns null for anything that is not a gallery view shape. */
export function galleryRoute(m, params) {
  const c = m?.[1] || "", s = m?.[2] || "";
  if (c && !COLL.test(c)) return null;
  if (s && !SLUG.test(s)) return null;
  const q = c ? "" : String(params.get("q") || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 80);
  const tag = c ? "" : String(params.get("tag") || "").toLowerCase().slice(0, 40);
  return { c, s, q, tag: /^[a-z0-9-]*$/.test(tag) ? tag : "", fav: !c && params.get("fav") === "1" };
}

/** Window content + share data for nwebosPage. The data travels in the page as JSON (public items only). */
export function osGallery(lang, data, view, sprite) {
  const out = render(data, lang, view, { sprite, favs: [] });
  const json = JSON.stringify({ collections: data.collections, items: data.items }).replace(/</g, "\\u003c");
  const r = out.r;
  let share = null;
  if (r.type === "item") {
    const it = r.item, de = lang !== "en";
    share = { title: out.title, desc: (de ? it.dde || it.den : it.den || it.dde) || "", image: it.d, width: it.w, height: it.h, alt: out.title,
      canonical: `/gallery/${it.c}/${it.s}`, published: it.date ? it.date + "T12:00:00Z" : "" };
  } else if (r.type === "folder") {
    const de = lang !== "en", first = r.list[0];
    share = { title: out.title, desc: (de ? r.col.dde : r.col.den) || "", image: first?.d || "", width: first?.w, height: first?.h, alt: first ? (de ? first.de : first.en || first.de) : "" };
  }
  return { html: out.html + `<script type="application/json" class="gal-data">${json}</script>`, title: out.title, status: out.status, share, type: r.type };
}

/* ---------- pictures from D1 ---------- */
// The folder must be shown too: a built-in one or an extra one that is not hidden (unknown or hidden folders show nothing).
const SHOWN_FOLDER = `(a.collection IN (${COLLECTIONS.map((c) => `'${c.slug}'`).join(", ")}) OR a.collection IN (SELECT slug FROM gallery_collections WHERE hidden = 0))`;
const PUBLIC_IMAGE = `SELECT 1 AS x FROM gallery_artworks AS a WHERE ${PUBLIC_SQL} AND ${SHOWN_FOLDER} AND (a.thumb_key = ?2 OR a.display_key = ?2 OR (a.download_ok = 1 AND a.original_key = ?2)) LIMIT 1`;
/** GET/HEAD /api/gallery/img/<key>: only while a public artwork uses the picture (an original only when downloads are
 *  allowed). Public answers are cached for a day in the browser and at the edge; a 304 needs no BLOB read. */
export async function serveGalleryImage(req, env, ctx, key) {
  const head = req.method === "HEAD";
  const base = { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" };
  const missing = () => new Response(head ? null : "Not found", { status: 404, headers: { ...base, "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=60" } });
  if (req.method !== "GET" && !head) return new Response(null, { status: 405, headers: { ...base, allow: "GET, HEAD", "cache-control": "no-store" } });
  if (!KEY.test(key)) return missing();
  const cache = typeof caches !== "undefined" ? caches.default : null, ck = new Request(new URL(imagePath(key), req.url).toString());
  if (cache && !head) { const hit = await cache.match(ck).catch(() => null); if (hit) return hit; }
  const now = Date.now(), etag = `"${key}"`;
  const ok = await env.DB.prepare(PUBLIC_IMAGE).bind(now, key).first().catch(() => null);
  if (!ok) return missing();
  const cc = "public, max-age=86400";
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { ...base, etag, "cache-control": cc } });
  const row = await env.DB.prepare(`SELECT mime, ${head ? "NULL AS bytes" : "bytes"} FROM gallery_images WHERE key = ?`).bind(key).first().catch(() => null);
  if (!row) return missing();
  const res = new Response(head ? null : new Uint8Array(row.bytes), { headers: { ...base, "content-type": row.mime, "cache-control": cc, etag } });
  if (cache && !head && ctx?.waitUntil) ctx.waitUntil(cache.put(ck, res.clone()).catch(() => {}));
  return res;
}

/** GET /api/gallery/wall/<collection>/<slug>: the display picture of a public artwork that may be a wallpaper. The desktop
 *  stores only "g:<collection>/<slug>", so a withdrawn piece or one whose permission was taken back stops showing. */
export async function galleryWall(req, env, c, s) {
  const no = new Response(null, { status: 404, headers: { "cache-control": "public, max-age=60" } });
  if (!COLL.test(c || "") || !SLUG.test(s || "")) return no;
  const data = await loadGallery(env);
  const it = data.items.find((x) => x.c === c && x.s === s && x.wall);
  if (!it) return no;
  return new Response(null, { status: 302, headers: { location: it.d, "cache-control": "public, max-age=3600" } });
}

/* ---------- uploads (for the admin, part 2): what a picture is and how its private metadata goes ---------- */
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
/** { mime, width, height } from the bytes themselves, or null. */
export function sniffImage(b) {
  if (!(b instanceof Uint8Array) || b.length < 24) return null;
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && ascii(b, 12, 4) === "IHDR") return { mime: "image/png", width: be32(b, 16), height: be32(b, 20) };
  if (ascii(b, 0, 4) === "GIF8") return { mime: "image/gif", width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const t = ascii(b, 12, 4);
    if (t === "VP8X") return { mime: "image/webp", width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (t === "VP8 " && b.length >= 30) return { mime: "image/webp", width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
    if (t === "VP8L" && b.length >= 25) { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { mime: "image/webp", width: 1 + (v & 0x3fff), height: 1 + ((v >>> 14) & 0x3fff) }; }
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) return { mime: "image/jpeg", width: (b[i + 7] << 8) | b[i + 8], height: (b[i + 5] << 8) | b[i + 6] };
      i += 2 + len;
    }
  }
  return null;
}
const concat = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
/** The same picture without camera, location, author or editing metadata: JPEG APP1 (EXIF/XMP), APP13 (IPTC) and
 *  comments; PNG text, time and EXIF chunks; GIF comments and unknown application blocks (the loop block stays);
 *  WebP EXIF and XMP chunks. Pixels and colour profiles are untouched. Returns null for anything it cannot parse. */
export function stripMetadata(b) {
  const kind = sniffImage(b)?.mime;
  if (kind === "image/png") {
    const keep = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "acTL", "fcTL", "fdAT"]);
    const parts = [b.subarray(0, 8)];
    for (let i = 8; i < b.length;) {
      if (i + 12 > b.length) return null;
      const len = be32(b, i), type = ascii(b, i + 4, 4), end = i + 12 + len;
      if (end > b.length) return null;
      if (keep.has(type)) parts.push(b.subarray(i, end));
      i = end;
      if (type === "IEND") break;
    }
    return concat(parts);
  }
  if (kind === "image/jpeg") {
    const parts = [b.subarray(0, 2)];
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xda) { parts.push(b.subarray(i)); return concat(parts); }   // start of scan: the rest is image data
      const len = (b[i + 2] << 8) | b[i + 3], end = i + 2 + len;
      if (end > b.length) return null;
      if (!(m === 0xe1 || m === 0xed || m === 0xfe || (m >= 0xe3 && m <= 0xec) || m === 0xef)) parts.push(b.subarray(i, end));
      i = end;
    }
    return null;
  }
  if (kind === "image/webp") {
    const parts = [];
    for (let i = 12; i < b.length;) {
      if (i + 8 > b.length) return null;
      const type = ascii(b, i, 4), len = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0, end = i + 8 + len + (len & 1);
      if (i + 8 + len > b.length) return null;
      if (type !== "EXIF" && type !== "XMP ") {
        const chunk = b.slice(i, Math.min(end, b.length));
        if (type === "VP8X") chunk[8] &= ~0x0c;   // clear the EXIF and XMP flags
        parts.push(chunk);
      }
      i = end;
    }
    const body = concat(parts), head = new Uint8Array(12);
    head.set(b.subarray(0, 12)); const size = body.length + 4;
    head[4] = size & 255; head[5] = (size >> 8) & 255; head[6] = (size >> 16) & 255; head[7] = (size >>> 24) & 255;
    return concat([head, body]);
  }
  if (kind === "image/gif") {
    let i = 13;
    if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 7) + 1));
    const parts = [b.subarray(0, i)];
    const blocks = (j) => { while (j < b.length && b[j] !== 0) j += b[j] + 1; return j + 1; };
    while (i < b.length) {
      const t = b[i];
      if (t === 0x3b) { parts.push(b.subarray(i, i + 1)); return concat(parts); }
      if (t === 0x2c) {
        let j = i + 10;
        if (b[i + 9] & 0x80) j += 3 * (1 << ((b[i + 9] & 7) + 1));
        j = blocks(j + 1);
        parts.push(b.subarray(i, j)); i = j; continue;
      }
      if (t === 0x21) {
        const label = b[i + 1], j = blocks(i + 2);
        const loop = label === 0xff && ascii(b, i + 3, 11) === "NETSCAPE2.0";
        if (label === 0xf9 || label === 0x01 || loop) parts.push(b.subarray(i, j));
        i = j; continue;
      }
      return null;
    }
    return null;
  }
  return null;
}

export { esc };

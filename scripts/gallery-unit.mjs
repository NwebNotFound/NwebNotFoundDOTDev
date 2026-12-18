#!/usr/bin/env node
// Gallery (T-99): visibility, queries, routes, pictures, wallpaper, metadata stripping and the sync shape.
// Runs migration 0035 in an in-memory SQLite (node:sqlite) behind a small D1 stand-in, so the real SQL is tested.
//   node scripts/gallery-unit.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  COLLECTIONS, BUILTIN, PUBLIC_SQL, isPublicRow, assemble, loadGallery, clearGalleryMemo, galleryRoute, osGallery,
  serveGalleryImage, galleryWall, sniffImage, stripMetadata, imagePath,
} from "../src/gallery.js";
import { render, resolve, search, fmtDate, galleryHref, visibleCollections, itemsIn } from "../public/design/gallery-view.js";
import { cleanSync, GALLERY_WALL } from "../src/sync.js";
import { nwebosPage, nwebosRoute } from "../src/nwebos.js";

const ROOT = new URL("..", import.meta.url);
const db = new DatabaseSync(":memory:");
db.exec(fs.readFileSync(new URL("migrations/0035_gallery.sql", ROOT), "utf8"));
// D1 binds ?1, ?2 by number; node:sqlite only by position, so numbered parameters are expanded here.
const numbered = (sql, args) => { if (!/\?\d/.test(sql)) return [sql, args]; const out = []; return [sql.replace(/\?(\d+)/g, (_, i) => { out.push(args[i - 1]); return "?"; }), out]; };
const q = (sql, args, fn) => { const [s, a] = numbered(sql, args); return db.prepare(s)[fn](...a); };
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  first: async () => q(sql, args, "get") ?? null,
  all: async () => ({ results: q(sql, args, "all") }),
  run: async () => q(sql, args, "run"),
});
const env = { DB: { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.all())) } };

const NOW = Date.now();   // the picture route reads the clock itself
const HOUR = 3600e3;
const key = (n) => n.toString(16).padStart(64, "0");
const png = fs.readFileSync(new URL("public/design/desktop/cat-180.png", ROOT));
for (let i = 1; i <= 20; i++) db.prepare("INSERT INTO gallery_images (key, mime, width, height, bytes, created_at) VALUES (?, 'image/png', 180, 180, ?, ?)").run(key(i), png, NOW);
let n = 0;
function art(slug, status, extra = {}) {
  n++;
  const r = { collection: "cyberpunk", slug, title_de: "Titel " + slug, title_en: "Title " + slug, status, publish_at: null, kind: "illustration", width: 180, height: 180,
    thumb_key: key(n), display_key: key(n), original_key: null, wallpaper_ok: 0, download_ok: 0, featured: 0, created_at: NOW, updated_at: NOW, ...extra };
  const cols = Object.keys(r);
  db.prepare(`INSERT INTO gallery_artworks (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(...cols.map((c) => r[c]));
  return r;
}
const pub = art("neon-street", "published", { tags: "cyberpunk,city", wallpaper_ok: 1, created_on: "2026-12-01", desc_de: "Eine Straße.", desc_en: "A street." });
const pubPast = art("rain-roof", "published", { publish_at: NOW - HOUR, kind: "pixel", wallpaper_ok: 1, download_ok: 1, original_key: key(19) });
const pubFuture = art("future-published", "published", { publish_at: NOW + HOUR });
const draft = art("secret-draft", "draft", { wallpaper_ok: 1 });
const schedFuture = art("scheduled-future", "scheduled", { publish_at: NOW + HOUR, wallpaper_ok: 1 });
const schedPast = art("scheduled-past", "scheduled", { publish_at: NOW - HOUR });
const withdrawn = art("withdrawn-one", "withdrawn", { wallpaper_ok: 1 });
const deleted = art("deleted-one", "published", { deleted_at: NOW - HOUR });
const orphan = art("in-unknown-folder", "published", { collection: "nowhere" });
const hiddenCol = art("in-hidden-folder", "published", { collection: "secret-folder" });
const extra = art("in-extra-folder", "published", { collection: "sketches" });
const capribi = art("first-creature", "published", { collection: "capribi" });
db.prepare("INSERT INTO gallery_collections (slug, title_de, title_en, sort, hidden, created_at) VALUES ('sketches','Skizzen','Sketches',95,0,?), ('secret-folder','Geheim','Secret',96,1,?)").run(NOW, NOW);

// 1. The SQL and the JS rule agree, row by row.
{
  const all = db.prepare("SELECT * FROM gallery_artworks").all();
  const viaSql = new Set(q(`SELECT a.slug FROM gallery_artworks AS a WHERE ${PUBLIC_SQL}`, [NOW], "all").map((r) => r.slug));
  for (const r of all) assert.equal(isPublicRow(r, NOW), viaSql.has(r.slug), "SQL and JS agree for " + r.slug);
  assert.deepEqual([...viaSql].sort(), ["first-creature", "in-extra-folder", "in-hidden-folder", "in-unknown-folder", "neon-street", "rain-roof", "scheduled-past"].sort());
  for (const r of [draft, schedFuture, withdrawn, deleted, pubFuture]) assert.equal(isPublicRow({ ...r, deleted_at: r.deleted_at ?? null }, NOW), false, "never public: " + r.slug);
  assert.equal(isPublicRow({ status: "scheduled", publish_at: null, deleted_at: null }, NOW), false);
  assert.throws(() => db.prepare("INSERT INTO gallery_artworks (collection, slug, title_de, status, width, height, thumb_key, display_key, created_at, updated_at) VALUES ('cyberpunk','x','X','scheduled',1,1,?,?,1,1)").run(key(1), key(1)), /CHECK/, "scheduled needs publish_at");
  assert.throws(() => db.prepare("INSERT INTO gallery_artworks (collection, slug, title_de, status, width, height, thumb_key, display_key, created_at, updated_at) VALUES ('cyberpunk','Bad Slug','X','draft',1,1,?,?,1,1)").run(key(1), key(1)), /CHECK/, "slug shape");
}

// 2. loadGallery: built-ins + public rows only, hidden/unknown folders dropped, placeholders shown once filled.
clearGalleryMemo();
const data = await loadGallery(env, NOW);
{
  const slugs = data.items.map((i) => i.s);
  for (const s of ["neon-street", "rain-roof", "scheduled-past", "in-extra-folder", "first-creature"]) assert.ok(slugs.includes(s), "public: " + s);
  for (const s of ["secret-draft", "scheduled-future", "withdrawn-one", "deleted-one", "future-published", "in-unknown-folder", "in-hidden-folder"]) assert.ok(!slugs.includes(s), "not public: " + s);
  for (const b of BUILTIN) assert.ok(data.items.some((i) => i.c === b.c && i.s === b.s), "built-in " + b.s);
  const vis = visibleCollections(data).map((c) => c.slug);
  assert.ok(vis.includes("cyberpunk") && vis.includes("landscapes") && vis.includes("personal") && vis.includes("wallpapers") && vis.includes("sketches"));
  assert.ok(vis.includes("capribi"), "placeholder with an item shows");
  assert.ok(!vis.includes("my-cardbound") && !vis.includes("harutronic") && !vis.includes("secret-folder"), "empty placeholders and hidden folders stay hidden");
  const json = JSON.stringify(data);
  for (const s of ["secret-draft", "scheduled-future", "withdrawn-one", "Titel secret-draft"]) assert.ok(!json.includes(s), "draft text never in the data: " + s);
  // Wallpapers folder: own items + everything allowed as wallpaper (built-in papers, neon-street, rain-roof)
  const walls = itemsIn(data, "wallpapers").map((i) => i.s);
  assert.ok(walls.includes("neon-street") && walls.includes("rain-roof") && walls.includes("meadow-day") && !walls.includes("nwebos-cat"));
  assert.equal(data.items.find((i) => i.s === "rain-roof").wall, "gp:cyberpunk/rain-roof");
  assert.equal(data.items.find((i) => i.s === "neon-street").wall, "g:cyberpunk/neon-street");
  assert.equal(data.items.find((i) => i.s === "meadow-day").wall, "meadow");
  assert.equal(data.items.find((i) => i.s === "neon-street").o, "", "no original without download permission");
  assert.equal(data.items.find((i) => i.s === "rain-roof").o, imagePath(key(19)));
}
// a migration-less database: built-ins only, no error
{
  clearGalleryMemo();
  const broken = { DB: { prepare: () => stmt("SELECT * FROM nope"), batch: async () => { throw new Error("no such table: gallery_artworks"); } } };
  const d = await loadGallery(broken, NOW);
  assert.equal(d.items.length, BUILTIN.length);
  clearGalleryMemo();
}

// 2b. The Wallpapers folder addresses pieces by slug alone: a clash keeps the first, so list, count and prev/next agree.
{
  const row = (c, s) => ({ collection: c, slug: s, title_de: s, status: "published", publish_at: null, kind: "pixel", width: 1, height: 1, thumb_key: key(1), display_key: key(1), wallpaper_ok: 1, sort: 1 });
  const d = assemble([row("cyberpunk", "city"), row("landscapes", "city"), row("landscapes", "meadow-day")], [], NOW);
  const walls = itemsIn(d, "wallpapers");
  assert.equal(walls.filter((it) => it.s === "city").length, 1);
  assert.equal(walls.filter((it) => it.s === "meadow-day").length, 1, "a built-in wallpaper keeps its address");
  assert.equal(new Set(walls.map((it) => it.s)).size, walls.length);
  assert.equal(d.collections.find((c) => c.slug === "wallpapers").count, walls.length);
  assert.equal(d.items.filter((it) => it.s === "city").length, 2, "both stay in their own folders");
}

// 3. Routes and views.
{
  const P = (q) => new URLSearchParams(q);
  assert.deepEqual(galleryRoute(null, P("")), { c: "", s: "", q: "", tag: "", fav: false });
  assert.deepEqual(galleryRoute(["", "nwebos", "meadow-day"], P("q=x")), { c: "nwebos", s: "meadow-day", q: "", tag: "", fav: false });
  assert.equal(galleryRoute(null, P("tag=Pixel-Art")).tag, "pixel-art");
  assert.equal(galleryRoute(null, P("tag=<x>")).tag, "");
  assert.equal(nwebosRoute("/gallery").k, "gallery");
  assert.equal(nwebosRoute("/gallery/nwebos").k, "gallery");
  assert.equal(nwebosRoute("/gallery/nwebos/meadow-day").k, "gallery");
  assert.equal(nwebosRoute("/gallery/nwebos/meadow-day/x"), null);
  assert.equal(nwebosRoute("/gallery/Bad"), null);
  const v = (c, s, q = "", tag = "") => resolve(data, { c, s, q, tag }).type;
  assert.equal(v("", ""), "root");
  assert.equal(v("nwebos", ""), "folder");
  assert.equal(v("nwebos", "meadow-day"), "item");
  assert.equal(v("wallpapers", "meadow-day"), "item", "the Wallpapers folder shows wallpapers from other folders");
  assert.equal(v("wallpapers", "nwebos-cat"), "notfound");
  assert.equal(v("cardbound", "meadow-day"), "notfound", "a picture only in its own folder");
  assert.equal(v("cyberpunk", "secret-draft"), "notfound");
  assert.equal(v("my-cardbound", ""), "notfound", "an empty placeholder is not a page");
  assert.equal(v("nope", ""), "notfound");
  assert.equal(v("", "", "neon"), "search");
  assert.deepEqual(search(data, "wiese", "").map((i) => i.s).sort(), ["meadow-day", "meadow-night"]);
  assert.deepEqual(search(data, "MEADOW night", "").map((i) => i.s), ["meadow-night"]);
  assert.ok(search(data, "", "pixel-art").every((i) => i.tags.includes("pixel-art")));
  assert.equal(search(data, "secret", "").length, 0);
  assert.equal(fmtDate("2026-12-13", "de"), "13. Dezember 2026");
  assert.equal(fmtDate("2026-12-13", "en"), "13 December 2026");
  assert.equal(galleryHref("en", "nwebos", "meadow-day"), "/en/gallery/nwebos/meadow-day");
  // prev/next wrap within the folder; viewer markup
  const one = render(data, "de", { c: "nwebos", s: "meadow-day" }, { sprite: "/s.svg" });
  assert.equal(one.status, 200);
  assert.ok(one.html.includes('rel="prev"') && one.html.includes('rel="next"') && one.html.includes('href="/gallery/nwebos/meadow-night"'));
  assert.ok(one.html.includes("13. Dezember 2026") && one.html.includes("Bild 1 von 8"));
  assert.ok(/<button[^>]*data-gv-wall/.test(one.html), "meadow may be a wallpaper");
  assert.ok(!one.html.includes("data-gv-dl"), "no download unless allowed");
  const px = render(data, "en", { c: "cyberpunk", s: "rain-roof" }, {});
  assert.ok(px.html.includes('class="gv-img px"') && px.html.includes("data-gv-dl") && px.html.includes('download="rain-roof.'), "pixel art + download");
  assert.ok(px.html.includes("Picture") && !px.html.includes("Bild "), "English viewer");
  const cat = render(data, "de", { c: "nwebos", s: "nwebos-cat" }, {});
  assert.ok(!/<button[^>]*data-gv-wall/.test(cat.html), "only allowed pictures offer the wallpaper");
  // no-JS: JS-only controls are hidden in the markup, links work
  assert.ok(/data-gv-zoom="in"[^>]*hidden/.test(one.html) && /<a [^>]*data-gv-next/.test(one.html));
  // Only the Full screen controls carry data-gv-full (the toolbar button and the More item phones use upright): the
  // picture once did too, and the iPhone guard hid the picture.
  assert.equal((one.html.match(/data-gv-full/g) || []).length, 2);
  assert.equal((one.html.match(/<button[^>]*data-gv-full/g) || []).length, 2);
  assert.ok(!/<img[^>]*data-gv-full/.test(one.html));
  // Size and type on separate rows; the search heading uses the quotation marks of the page language.
  assert.ok(/<dd>\d+&nbsp;×&nbsp;\d+&nbsp;px<\/dd>/.test(one.html), "size row without the type");
  assert.ok(render(data, "en", { q: "neon" }, {}).html.includes("Search: “neon”") && render(data, "de", { q: "neon" }, {}).html.includes("Suche: „neon“"), "quotes per language");
  // One row: secondary actions in More (a <details>, so Download works without JS); More is hidden when only JS fills it.
  assert.ok(/<details class="gv-more" data-gv-more>[\s\S]*data-gv-dl/.test(px.html), "download inside More, shown without JS");
  assert.ok(/<details class="gv-more" hidden data-gv-more>/.test(one.html), "no download: More waits for JS");
  assert.ok(/style="--gv-ar:0\.5628"/.test(one.html), "the stage knows the picture's shape");
  assert.ok(one.html.includes('class="gal-status" role="status">Bild 1 von 8<'), "status bar: the position only (size is in the pane)");
  assert.equal((one.html.match(/data-gv-up/g) || []).length, 1, "one way back in the viewer markup besides the bar");
  // The gallery's own 404: back to the folder when the folder exists.
  const nf = render(data, "en", { c: "cyberpunk", s: "secret-draft" }, {});
  assert.equal(nf.status, 404);
  assert.ok(nf.html.includes('data-view="notfound"') && nf.html.includes("Picture not found") && nf.html.includes('href="/en/gallery/cyberpunk"'));
  assert.ok(render(data, "de", { c: "nope", s: "" }, {}).html.includes("Ordner nicht gefunden"));
}

// 4. Page: osGallery + nwebosPage (og meta, canonical, JSON without drafts, 404 shapes).
{
  const g = osGallery("en", data, { c: "wallpapers", s: "neon-street" }, "/s.svg");
  assert.equal(g.type, "item");
  assert.equal(g.share.canonical, "/gallery/cyberpunk/neon-street");
  const html = nwebosPage({ lang: "en", app: "gallery", path: "/gallery/wallpapers/neon-street", content: { gallery: g.html }, title: g.title + " · Gallery", gallery: g.share });
  assert.ok(html.includes('<link rel="canonical" href="https://nwebnotfound.dev/en/gallery/cyberpunk/neon-street">'));
  assert.ok(html.includes(`<meta property="og:image" content="https://nwebnotfound.dev${imagePath(key(1))}">`));
  assert.ok(html.includes('<meta property="og:title" content="Title neon-street">') && html.includes('<meta name="description" content="A street.">'));
  assert.ok(html.includes('/design/nwebos-gallery.css') && html.includes('data-module="/design/nwebos-gallery.js'));
  assert.ok(!html.includes("secret-draft") && !html.includes("scheduled-future") && !html.includes("withdrawn-one"));
  const home = nwebosPage({ lang: "de" });
  assert.ok(home.includes('data-open="gallery"') && home.includes("Galerie"), "desktop icon + start menu");
  assert.ok(/"t":"Galerie","d":"App","p":"\/gallery"/.test(home), "search entry");
  assert.ok(!home.includes("nwebos-gallery.css"), "the stylesheet only loads with the window");
  assert.equal(osGallery("de", data, { c: "cyberpunk", s: "secret-draft" }, "").status, 404);
}

// 5. Pictures: only while a public artwork uses them; originals only with download permission.
{
  const get = (k, h = {}) => serveGalleryImage(new Request("https://nwebnotfound.dev" + imagePath(k), { headers: h }), env, null, k);
  const ok = await get(pub.thumb_key);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/png");
  assert.match(ok.headers.get("cache-control"), /^public, max-age=3600$/);
  assert.equal((await ok.arrayBuffer()).byteLength, png.length);
  assert.equal((await get(pub.thumb_key, { "if-none-match": `"${pub.thumb_key}"` })).status, 304);
  for (const r of [draft, schedFuture, withdrawn, deleted, pubFuture, orphan, hiddenCol]) assert.equal((await get(r.thumb_key)).status, 404, "picture of " + r.slug);
  assert.equal((await get(extra.thumb_key)).status, 200, "an extra folder that is shown");
  assert.equal((await get(capribi.thumb_key)).status, 200, "a placeholder folder once it has a public picture");
  assert.equal((await get(key(19))).status, 200, "original with download permission");
  db.prepare("UPDATE gallery_artworks SET download_ok = 0 WHERE slug = 'rain-roof'").run();
  assert.equal((await get(key(19))).status, 404, "original without download permission");
  db.prepare("UPDATE gallery_artworks SET download_ok = 1 WHERE slug = 'rain-roof'").run();
  assert.equal((await get("zz")).status, 404);
  const post = await serveGalleryImage(new Request("https://x/", { method: "POST" }), env, null, pub.thumb_key);
  assert.equal(post.status, 405);
}

// 6. Wallpaper redirect: only public pictures allowed as wallpaper.
{
  clearGalleryMemo();
  const w = await galleryWall(new Request("https://x/"), env, "cyberpunk", "neon-street");
  assert.equal(w.status, 302); assert.equal(w.headers.get("location"), imagePath(pub.display_key));
  for (const [c, s] of [["cyberpunk", "secret-draft"], ["cyberpunk", "withdrawn-one"], ["nwebos", "nwebos-cat"], ["cyberpunk", "scheduled-future"], ["x", "../y"]]) {
    assert.equal((await galleryWall(new Request("https://x/"), env, c, s)).status, 404, "no wallpaper: " + s);
  }
  clearGalleryMemo();
}

// 7. Metadata stripping (uploads, admin part 2) and format sniffing.
{
  const crc = () => new Uint8Array(4);
  const chunk = (type, body) => { const b = new Uint8Array(12 + body.length); new DataView(b.buffer).setUint32(0, body.length); b.set(new TextEncoder().encode(type), 4); b.set(body, 8); b.set(crc(), 8 + body.length); return b; };
  const cat = (...a) => { const o = new Uint8Array(a.reduce((x, y) => x + y.length, 0)); let i = 0; for (const p of a) { o.set(p, i); i += p.length; } return o; };
  const ihdr = new Uint8Array(13); new DataView(ihdr.buffer).setUint32(0, 7); new DataView(ihdr.buffer).setUint32(4, 5);
  const gps = new TextEncoder().encode("GPSLatitude 52.5");
  const pngIn = cat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("tEXt", gps), chunk("eXIf", gps), chunk("IDAT", new Uint8Array([1, 2, 3])), chunk("IEND", new Uint8Array()));
  assert.deepEqual(sniffImage(pngIn), { mime: "image/png", width: 7, height: 5 });
  const pngOut = stripMetadata(pngIn);
  assert.ok(!Buffer.from(pngOut).includes("GPS") && Buffer.from(pngOut).includes("IDAT") && Buffer.from(pngOut).includes("IEND"));
  const seg = (m, body) => cat(new Uint8Array([0xff, m, (body.length + 2) >> 8, (body.length + 2) & 255]), body);
  const sof = new Uint8Array([8, 0, 5, 0, 7, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const jpgIn = cat(new Uint8Array([0xff, 0xd8]), seg(0xe0, new TextEncoder().encode("JFIF\0")), seg(0xe1, cat(new TextEncoder().encode("Exif\0\0"), gps)), seg(0xfe, gps), seg(0xc0, sof), new Uint8Array([0xff, 0xda, 0, 2, 9, 9, 0xff, 0xd9]));
  assert.deepEqual(sniffImage(jpgIn), { mime: "image/jpeg", width: 7, height: 5 });
  const jpgOut = stripMetadata(jpgIn);
  assert.ok(!Buffer.from(jpgOut).includes("GPS") && !Buffer.from(jpgOut).includes("Exif") && Buffer.from(jpgOut).includes("JFIF"));
  assert.deepEqual(sniffImage(jpgOut), { mime: "image/jpeg", width: 7, height: 5 });
  // Data after the end of the image (appended thumbnails, MPF, motion photos) goes; progressive scans and tables stay,
  // stuffed bytes and restart markers inside a scan are image data, an APP1 between scans goes.
  const tail = cat(new TextEncoder().encode("MPF\0"), gps);
  const prog = cat(new Uint8Array([0xff, 0xd8]), seg(0xc2, sof), new Uint8Array([0xff, 0xda, 0, 2, 1, 0xff, 0, 2, 0xff, 0xd3, 4]), seg(0xe1, cat(new TextEncoder().encode("Exif\0\0"), gps)),
    seg(0xc4, new Uint8Array([0, 1])), new Uint8Array([0xff, 0xda, 0, 2, 5, 0xff, 0xff, 0xd9]), tail);
  const progOut = stripMetadata(prog);
  assert.ok(progOut && !Buffer.from(progOut).includes("GPS") && !Buffer.from(progOut).includes("MPF"), "no metadata after EOI or between scans");
  assert.deepEqual([...progOut.slice(-2)], [0xff, 0xd9], "ends at EOI");
  assert.ok(Buffer.from(progOut).includes(Buffer.from([0xff, 0, 2, 0xff, 0xd3, 4])) && Buffer.from(progOut).includes(Buffer.from([0xff, 0xc4, 0, 4, 0, 1])), "scan data and tables kept");
  assert.equal(stripMetadata(cat(jpgIn, tail)).length, jpgOut.length, "appended data dropped");
  const gifIn = cat(new TextEncoder().encode("GIF89a"), new Uint8Array([7, 0, 5, 0, 0, 0, 0]), new Uint8Array([0x21, 0xfe, gps.length]), gps, new Uint8Array([0]),
    new Uint8Array([0x21, 0x01, 12, 0, 0, 0, 0, 7, 0, 5, 0, 1, 1, 0, 0, gps.length]), gps, new Uint8Array([0]),
    new Uint8Array([0x21, 0xff, 11]), new TextEncoder().encode("NETSCAPE2.0"), new Uint8Array([3, 1, 0, 0, 0]),
    new Uint8Array([0x2c, 0, 0, 0, 0, 7, 0, 5, 0, 0, 2, 2, 0x44, 0x01, 0, 0x3b]));
  const gifOut = stripMetadata(gifIn);
  assert.ok(gifOut && !Buffer.from(gifOut).includes("GPS") && Buffer.from(gifOut).includes("NETSCAPE2.0") && gifOut[gifOut.length - 1] === 0x3b);
  const riff = (type, body) => cat(new TextEncoder().encode(type), new Uint8Array([body.length & 255, (body.length >> 8) & 255, 0, 0]), body, body.length & 1 ? new Uint8Array(1) : new Uint8Array());
  const vp8x = new Uint8Array(10); vp8x[0] = 0x08; vp8x[4] = 6; vp8x[7] = 4;
  const inner = cat(new TextEncoder().encode("WEBP"), riff("VP8X", vp8x), riff("VP8L", new Uint8Array([0x2f, 0, 0, 0, 0])), riff("EXIF", gps));
  const webIn = cat(new TextEncoder().encode("RIFF"), new Uint8Array([inner.length & 255, inner.length >> 8, 0, 0]), inner);
  assert.equal(sniffImage(webIn).mime, "image/webp");
  const webOut = stripMetadata(webIn);
  assert.ok(!Buffer.from(webOut).includes("GPS") && !Buffer.from(webOut).includes("EXIF"));
  assert.equal(webOut[20] & 0x08, 0, "EXIF flag cleared");
  assert.equal(new DataView(webOut.buffer, webOut.byteOffset).getUint32(4, true), webOut.length - 8, "RIFF size updated");
  assert.equal(stripMetadata(new Uint8Array(40)), null);
}

// 8. Sync: favourites and gallery wallpapers in the "desk" namespace.
{
  assert.ok(cleanSync("desk", { c: { w: ["g:cyberpunk/neon-street", 5], "g:nwebos/meadow-day": [1, 4], "g:nwebos/x": [null, 3] } }));
  assert.ok(cleanSync("desk", { c: { w: ["gp:cyberpunk/rain-roof", 5] } }));
  assert.ok(cleanSync("desk", { c: { w: ["meadow", 5] } }));
  assert.equal(cleanSync("desk", { c: { w: ["https://evil/x.png", 5] } }), null);
  assert.equal(cleanSync("desk", { c: { "g:Bad/x": [1, 1] } }), null);
  assert.equal(cleanSync("desk", { c: { "g:a/b": [2, 1] } }), null);
  assert.equal(cleanSync("desk", { c: { "x:a/b": [1, 1] } }), null);
  assert.ok(GALLERY_WALL.test("g:a/b") && !GALLERY_WALL.test("g:a/b/c"));
  const many = {}; for (let i = 0; i < 201; i++) many["g:a/p" + i] = [1, i];
  assert.equal(cleanSync("desk", { c: many }), null, "at most 200 favourites");
}
assert.equal(COLLECTIONS.filter((c) => c.placeholder).map((c) => c.slug).join(), "my-cardbound,capribi,harutronic");
console.log("gallery unit ok");

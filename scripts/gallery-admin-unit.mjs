#!/usr/bin/env node
// Gallery administration (T-99 part 2): the owner-only API (src/gallery-admin.js) and the upload helpers
// (public/design/gallery-upload.js). Runs migration 0035 plus the changelog/admin_log tables of schema.sql in an
// in-memory SQLite (node:sqlite) behind a D1 stand-in, so the real SQL runs. Nothing touches a real database.
//   node scripts/gallery-admin-unit.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { makeGalleryAdmin, announceDue, announcement, cleanArtwork } from "../src/gallery-admin.js";
import { loadGallery, clearGalleryMemo, rowToItem, serveGalleryImage } from "../src/gallery.js";
import * as U from "../public/design/gallery-upload.js";

const ROOT = new URL("..", import.meta.url);
const db = new DatabaseSync(":memory:");
db.exec(fs.readFileSync(new URL("migrations/0035_gallery.sql", ROOT), "utf8"));
// The tables of schema.sql this module writes to (same columns and the unique source index).
db.exec(`CREATE TABLE changelog (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, area TEXT NOT NULL DEFAULT 'website', title_de TEXT NOT NULL, title_en TEXT,
  text_de TEXT NOT NULL DEFAULT '', text_en TEXT, status TEXT NOT NULL DEFAULT 'draft', sort INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL,
  source TEXT, edited INTEGER NOT NULL DEFAULT 0, pr_url TEXT, change_type TEXT);
  CREATE UNIQUE INDEX changelog_source ON changelog (source) WHERE source IS NOT NULL;
  CREATE TABLE admin_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, discord_id TEXT NOT NULL, section TEXT NOT NULL, item TEXT NOT NULL, action TEXT NOT NULL, before_json TEXT);`);

// D1 stand-in: numbered parameters, `meta.changes` for writes, RETURNING rows, batch in a transaction (like D1).
const numbered = (sql, args) => { if (!/\?\d/.test(sql)) return [sql, args]; const out = []; return [sql.replace(/\?(\d+)/g, (_, i) => { out.push(args[i - 1]); return "?"; }), out]; };
const norm = (a) => a.map((v) => (v instanceof Uint8Array ? v : v === undefined ? null : typeof v === "boolean" ? Number(v) : v));
const exec = (sql, args) => {
  const [s, a] = numbered(sql, norm(args)), st = db.prepare(s);
  if (/^\s*(SELECT|WITH)/i.test(s) || /\bRETURNING\b/i.test(s)) return { results: st.all(...a), meta: {} };
  const r = st.run(...a); return { results: [], meta: { changes: Number(r.changes) } };
};
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), first: async () => exec(sql, args).results[0] ?? null, all: async () => exec(sql, args), run: async () => exec(sql, args), _x: () => exec(sql, args) });
const env = { PIXELWAND_OWNER_DISCORD_ID: "100000000000000001", DB: { prepare: (sql) => stmt(sql), batch: async (list) => {
  db.exec("BEGIN"); try { const r = list.map((s) => s._x()); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } } } };

const OWNER = { id: "100000000000000001" }, OTHER = { id: "100000000000000002" };
let who = OWNER;
const admin = makeGalleryAdmin({ isAdmin: async () => (who ? { user: who } : { err: 401 }) });
const O = "https://nwebnotfound.dev";
async function call(method, path, body, { origin = O, raw } = {}) {
  const headers = {};
  if (origin) headers.origin = origin;
  let b;
  if (raw) b = raw;
  else if (body !== undefined) { headers["content-type"] = "application/json"; b = JSON.stringify(body); }
  const req = new Request(O + "/api/admin/gallery" + path, { method, headers, body: b });
  const res = await admin.api(req, env, new URL(req.url));
  const ct = res.headers.get("content-type") || "";
  return { s: res.status, j: ct.includes("json") ? await res.json() : null, h: res.headers, res };
}
const cat = (...a) => { const o = new Uint8Array(a.reduce((x, y) => x + y.length, 0)); let i = 0; for (const p of a) { o.set(p, i); i += p.length; } return o; };
const chunk = (type, body) => { const b = new Uint8Array(12 + body.length); new DataView(b.buffer).setUint32(0, body.length); b.set(new TextEncoder().encode(type), 4); b.set(body, 8); return b; };
const png = new Uint8Array(fs.readFileSync(new URL("public/design/desktop/cat-180.png", ROOT)));
const withGps = cat(png.subarray(0, 33), chunk("tEXt", new TextEncoder().encode("GPSLatitude 52.5")), png.subarray(33));
const form = (meta, display, thumb) => { const f = new FormData(); f.append("meta", JSON.stringify(meta)); if (display) f.append("display", new Blob([display], { type: "image/png" }), "d"); if (thumb) f.append("thumb", new Blob([thumb], { type: "image/png" }), "t"); return f; };
const sha = (b) => createHash("sha256").update(b).digest("hex");

// 1. Upload helpers (pure).
{
  assert.equal(U.titleFromName("neon_street-02.png"), "Neon street 02");
  assert.equal(U.titleFromName("über_die Brücke.JPEG"), "Über die Brücke");
  assert.equal(U.slugify("Über die Brücke!"), "ueber-die-bruecke");
  assert.equal(U.slugify("…"), "bild");
  assert.equal(U.uniqueSlug("a", ["a", "a-2"]), "a-3");
  assert.equal(U.uniqueSlug("b", new Set(["a"])), "b");
  assert.equal(U.cleanTags("Pixel Art, City, , !!, city"), "pixel-art,city");
  assert.equal(U.cleanTags(Array.from({ length: 20 }, (_, i) => "t" + i)).split(",").length, 12);
  assert.ok(U.okDay("2026-12-18") && !U.okDay("2026-02-30") && !U.okDay("18.12.2026"));
  assert.equal(U.dayOf(Date.UTC(2026, 11, 17, 23, 30)), "2026-12-18", "Berlin day");
  const gif = (frames) => cat(new TextEncoder().encode("GIF89a"), new Uint8Array([2, 0, 2, 0, 0, 0, 0]),
    ...Array.from({ length: frames }, () => new Uint8Array([0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, 2, 0x44, 0x01, 0])), new Uint8Array([0x3b]));
  assert.equal(U.isAnimated(gif(1)), false); assert.equal(U.isAnimated(gif(2)), true);
  const webp = (flags) => { const x = new Uint8Array(30); x.set(new TextEncoder().encode("RIFF"), 0); x.set(new TextEncoder().encode("WEBPVP8X"), 8); x[16] = 10; x[20] = flags; return x; };
  assert.equal(U.isAnimated(webp(0x02)), true); assert.equal(U.isAnimated(webp(0)), false);
  assert.equal(U.isAnimated(png), false);
  const px = new Uint8ClampedArray(4 * 300); for (let i = 0; i < 300; i++) { px[i * 4] = i; px[i * 4 + 1] = i >> 8; px[i * 4 + 3] = 255; }
  assert.equal(U.countColors(px), 257, "stops after the limit");
  assert.equal(U.countColors(new Uint8ClampedArray(16)), 1, "transparent counts once");
  assert.ok(U.looksPixel(512, 288, 40) && !U.looksPixel(512, 288, 300) && !U.looksPixel(4000, 10, 3));
  assert.deepEqual(U.plan(3200, 1600, "illustration"), { display: { w: 1600, h: 800 }, thumb: { w: 400, h: 200 }, smooth: true });
  assert.deepEqual(U.plan(800, 600, "illustration").display, { w: 800, h: 600 }, "never enlarged");
  assert.deepEqual(U.plan(512, 288, "pixel"), { display: { w: 512, h: 288 }, thumb: { w: 256, h: 144 }, smooth: false }, "whole-number shrink");
  assert.deepEqual(U.plan(1300, 20, "pixel").thumb, { w: 325, h: 5 });
  assert.equal(U.plan(96, 144, "pixel").thumb, null, "a small pixel piece is its own thumbnail");
  assert.equal(U.sizeLabel(1536 * 1024, "de"), "1,5 MB"); assert.equal(U.sizeLabel(1536 * 1024, "en"), "1.5 MB"); assert.equal(U.sizeLabel(2048, "en"), "2 KB");
  assert.equal(U.fromLocalInput(U.toLocalInput(Date.UTC(2026, 11, 24, 17, 0))), Date.UTC(2026, 11, 24, 17, 0));
  assert.equal(U.fromLocalInput("nope"), null);
}

// 2. Who may use it: only the signed-in site owner who is also an admin; writes need the site's Origin.
{
  who = null; assert.equal((await call("GET", "")).s, 404, "signed out: 404");
  who = OTHER; assert.equal((await call("GET", "")).s, 404, "an admin who is not the owner: 404");
  who = OWNER;
  const r = await call("GET", "");
  assert.equal(r.s, 200); assert.match(r.h.get("cache-control"), /private, no-store/);
  assert.ok(r.j.collections.some((c) => c.slug === "cyberpunk" && c.builtin) && r.j.usage.quota === U.LIMITS.quota && r.j.items.length === 0);
  assert.equal((await call("POST", "/collections", { slug: "x", title_de: "X" }, { origin: null })).s, 403, "no Origin");
  assert.equal((await call("POST", "/collections", { slug: "x", title_de: "X" }, { origin: "https://evil.example" })).s, 403, "foreign Origin");
  assert.equal((await call("GET", "/nope")).s, 404);
  who = OTHER; assert.equal((await call("POST", "/artworks", undefined, { raw: form({}, png) })).s, 404, "a non-owner cannot upload");
  who = OWNER;
}

// 3. Upload: metadata stripped again on the server, stored by SHA-256, always a draft, never public.
let A, B;
{
  const r = await call("POST", "/artworks", undefined, { raw: form({ collection: "cyberpunk", title_de: "Katze", slug: "katze", kind: "pixel", created_on: "2026-12-18", tags: "Cat, Pixel Art", source_bytes: 123456, status: "published" }, withGps) });
  assert.equal(r.s, 201, JSON.stringify(r.j));
  A = r.j.item;
  assert.equal(A.status, "draft", "uploads are drafts, whatever the form says");
  assert.equal(A.tags, "cat,pixel-art"); assert.equal(A.width, 180); assert.equal(A.source_bytes, 123456);
  assert.equal(A.thumb_key, A.display_key, "a small picture is its own thumbnail");
  const stored = db.prepare("SELECT bytes FROM gallery_images WHERE key = ?").get(A.display_key).bytes;
  assert.ok(!Buffer.from(stored).includes("GPS"), "GPS stripped on the server"); assert.equal(sha(stored), A.display_key, "key = SHA-256 of the stored bytes");
  const again = await call("POST", "/artworks", undefined, { raw: form({ collection: "cyberpunk", title_de: "Katze 2", slug: "katze", kind: "pixel" }, png) });
  assert.equal(again.s, 201); B = again.j.item;
  assert.equal(B.slug, "katze-2", "a taken address gets a number"); assert.equal(B.display_key, A.display_key, "same bytes are stored once");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM gallery_images").get().n, 1);
  assert.equal(B.sort, A.sort + 1, "new pictures go to the end of the folder");
  clearGalleryMemo();
  assert.ok(!(await loadGallery(env)).items.some((i) => i.s === "katze"), "a draft is not public");
  assert.equal((await serveGalleryImage(new Request(O + "/x"), env, null, A.display_key)).status, 404, "nor is its picture");
  const own = await call("GET", "/img/" + A.display_key);
  assert.equal(own.s, 200); assert.match(own.h.get("cache-control"), /^private/); assert.equal(own.h.get("content-type"), "image/png");
  assert.equal((await call("GET", "/img/" + "0".repeat(64))).s, 404);
  // refusals
  assert.equal((await call("POST", "/artworks", undefined, { raw: form({ collection: "wallpapers", title_de: "X", slug: "x", kind: "pixel" }, png) })).j.error, "invalid_fields", "the smart folder holds nothing of its own");
  assert.equal((await call("POST", "/artworks", undefined, { raw: form({ collection: "cyberpunk", title_de: "", slug: "x", kind: "pixel" }, png) })).j.fields.join(), "title_de");
  assert.equal((await call("POST", "/artworks", undefined, { raw: form({ collection: "cyberpunk", title_de: "X", slug: "x" }, new TextEncoder().encode("not a picture at all, really")) })).j.error, "invalid_image");
  const big = new Uint8Array(U.LIMITS.display + 10); big.set(png);
  assert.equal((await call("POST", "/artworks", undefined, { raw: form({ collection: "cyberpunk", title_de: "X", slug: "x", kind: "pixel" }, big) })).s, 413, "per-file limit");
  const wide = cat(png.subarray(0, 16), new Uint8Array([0, 0, 0x10, 0, 0, 0, 0, 10]), png.subarray(24));
  assert.equal((await call("POST", "/artworks", undefined, { raw: form({ collection: "cyberpunk", title_de: "X", slug: "x" }, wide) })).j.error, "invalid_dimensions", "4096 px is more than a display copy");
  const quota = U.LIMITS.quota; U.LIMITS.quota = 10;
  const full = await call("POST", "/artworks", undefined, { raw: form({ collection: "cyberpunk", title_de: "X", slug: "x", kind: "pixel" }, withGps.subarray(0)) });
  U.LIMITS.quota = quota;
  assert.equal(full.s, 201, "the same bytes again cost nothing, even when the budget is spent");
  db.prepare("DELETE FROM gallery_artworks WHERE id = ?").run(full.j.item.id);
  const different = cat(   // bKGD is kept by stripMetadata, so these bytes are new
    png.subarray(0, 33), chunk("bKGD", new Uint8Array([0, 1, 0, 2, 0, 3])), png.subarray(33));
  U.LIMITS.quota = 10;
  assert.equal((await call("POST", "/artworks", undefined, { raw: form({ collection: "cyberpunk", title_de: "X", slug: "x", kind: "pixel" }, different) })).s, 507, "storage budget");
  U.LIMITS.quota = quota;
}

// 4. Status, publish_at, flags and the Chirp note.
{
  const live = () => db.prepare("SELECT * FROM changelog WHERE source = ?").get("gallery:" + A.id);
  let r = await call("PATCH", "/artworks/" + A.id, { updated_at: A.updated_at - 1, status: "published" });
  assert.equal(r.s, 409, "an old version is a conflict");
  r = await call("PATCH", "/artworks/" + A.id, { updated_at: A.updated_at, status: "published", announce: true, wallpaper_ok: true, download_ok: true, featured: true, title_en: "Cat", desc_de: "Eine Katze.", collection: "nowhere" });
  assert.equal(r.s, 400); assert.deepEqual(r.j.fields, ["collection"]);
  r = await call("PATCH", "/artworks/" + A.id, { updated_at: A.updated_at, status: "published", announce: true, wallpaper_ok: true, download_ok: true, featured: true, title_en: "Cat", desc_de: "Eine Katze." });
  assert.equal(r.s, 200, JSON.stringify(r.j)); A = r.j.item;
  assert.ok(r.j.item.public && A.publish_at <= Date.now() && A.announce === 2);
  const note = live();
  assert.equal(note.status, "live"); assert.equal(note.title_de, "Neu in der Galerie: Katze"); assert.equal(note.title_en, "New in the Gallery: Cat");
  assert.equal(note.text_de, "Eine Katze."); assert.equal(note.text_en, "A new picture in the “Cyberpunk” folder."); assert.equal(note.change_type, "new"); assert.equal(note.area, "website");
  clearGalleryMemo();
  const it = (await loadGallery(env)).items.find((i) => i.s === "katze");
  assert.ok(it && it.feat && it.wall === "gp:cyberpunk/katze" && it.dl && it.o === "/api/gallery/img/" + A.display_key && it.x === "png", "public, with wallpaper and a download of the web copy");
  assert.equal((await call("POST", `/artworks/${A.id}/trash`)).j.error, "withdraw_first", "a public picture cannot go to the trash");
  r = await call("PATCH", "/artworks/" + A.id, { updated_at: A.updated_at, status: "withdrawn" });
  A = r.j.item;
  assert.ok(!r.j.item.public && A.announce === 1 && live().status === "draft", "withdrawn: the note leaves Chirp and the feed, and would come back with the picture");
  r = await call("PATCH", "/artworks/" + A.id, { updated_at: A.updated_at, status: "published" });
  A = r.j.item; assert.ok(A.announce === 2 && live().status === "live" && db.prepare("SELECT COUNT(*) AS n FROM changelog").get().n === 1, "one note per picture");
  r = await call("PATCH", "/artworks/" + A.id, { updated_at: A.updated_at, announce: false });
  A = r.j.item; assert.ok(A.announce === 0 && live().status === "draft", "unticking takes the note back");
  // scheduled: no note before its time, the cron (announceDue) writes it after
  const later = Date.now() + 2 * 3600e3;
  r = await call("PATCH", "/artworks/" + B.id, { updated_at: B.updated_at, status: "scheduled", publish_at: later, announce: true });
  B = r.j.item; assert.ok(!r.j.item.public && B.announce === 1 && B.publish_at === later);
  assert.equal(db.prepare("SELECT * FROM changelog WHERE source = ?").get("gallery:" + B.id), undefined, "a future piece never reaches the news");
  assert.equal(await announceDue(env), 0, "not yet");
  assert.equal(await announceDue(env, later + 1), 1, "after its time");
  assert.equal(db.prepare("SELECT status FROM changelog WHERE source = ?").get("gallery:" + B.id).status, "live");
  assert.equal(await announceDue(env, later + 2), 0, "only once");
  assert.equal((await call("PATCH", "/artworks/" + B.id, { updated_at: (await call("GET", "/artworks/" + B.id)).j.item.updated_at, status: "scheduled", publish_at: null })).j.fields.join(), "publish_at", "scheduled needs a time");
  assert.equal(announcement({ id: 9, collection: "x", title_de: "A".repeat(200), title_en: "", desc_de: "", desc_en: "" }).title_de.length, 80, "titles fit the news");
  assert.equal(cleanArtwork({ collection: "cyberpunk", slug: "a", title_de: "A", kind: "pixel", status: "published", publish_at: Date.now() + 9e6 }, new Set(["cyberpunk"]), 5).val.publish_at, 5, "published means now");
}

// 5. Order, folders.
{
  const C = (await call("POST", "/artworks", undefined, { raw: form({ collection: "cyberpunk", title_de: "Drei", slug: "drei", kind: "pixel" }, png) })).j.item;
  const ids = [C.id, B.id, A.id];
  let r = await call("POST", "/order", { collection: "cyberpunk", ids });
  assert.equal(r.s, 200); assert.deepEqual(r.j.items.map((x) => x.id), ids); assert.deepEqual(r.j.items.map((x) => x.sort), [1, 2, 3]);
  assert.equal((await call("POST", "/order", { collection: "cyberpunk", ids: [C.id, B.id] })).s, 409, "the whole folder or nothing");
  assert.equal((await call("POST", "/order", { collection: "cyberpunk", ids: [C.id, C.id, A.id] })).s, 400);
  r = await call("POST", "/collections", { slug: "skizzen", title_de: "Skizzen", title_en: "Sketches" });
  assert.equal(r.s, 201);
  assert.equal((await call("POST", "/collections", { slug: "skizzen", title_de: "Nochmal" })).j.taken, true);
  assert.equal((await call("POST", "/collections", { slug: "nwebos", title_de: "X" })).j.taken, true, "a built-in address is taken");
  assert.equal((await call("PATCH", "/collections/nwebos", { title_de: "X" })).j.error, "builtin");
  r = await call("PATCH", "/collections/skizzen", { title_de: "Zeichnungen", title_en: "Drawings" });
  assert.equal(r.j.collection.title_de, "Zeichnungen");
  let c = (await call("GET", "/artworks/" + C.id)).j.item;
  r = await call("PATCH", "/artworks/" + C.id, { updated_at: c.updated_at, collection: "skizzen", status: "published" });
  assert.equal(r.s, 200); assert.ok(r.j.item.public);
  await call("PATCH", "/collections/skizzen", { hidden: true });
  clearGalleryMemo();
  assert.ok(!(await loadGallery(env)).items.some((i) => i.s === "drei"), "a hidden folder hides its pictures");
  c = (await call("GET", "/artworks/" + C.id)).j.item;
  r = await call("PATCH", "/artworks/" + C.id, { updated_at: c.updated_at, title_de: "Drei!" });
  assert.equal(r.j.item.public, false, "and the admin knows it");
}

// 6. Safe delete: trash (not public), restore (as withdrawn), delete for good only from the trash with the address typed.
{
  const before = db.prepare("SELECT COUNT(*) AS n FROM gallery_images").get().n;
  let a = (await call("GET", "/artworks/" + A.id)).j.item;
  let r = await call("PATCH", "/artworks/" + A.id, { updated_at: a.updated_at, status: "withdrawn" });
  assert.equal((await call("DELETE", "/artworks/" + A.id, { confirm: "katze" })).j.error, "trash_first");
  r = await call("POST", `/artworks/${A.id}/trash`);
  assert.equal(r.s, 200); assert.ok(r.j.item.deleted_at && r.j.item.featured === 0);
  a = r.j.item;
  assert.equal((await call("PATCH", "/artworks/" + A.id, { updated_at: a.updated_at, status: "published" })).j.error, "in_trash", "nothing in the trash goes public");
  r = await call("POST", `/artworks/${A.id}/restore`);
  assert.ok(r.j.item.deleted_at == null && r.j.item.status === "withdrawn");
  await call("POST", `/artworks/${A.id}/trash`);
  assert.equal((await call("DELETE", "/artworks/" + A.id, { confirm: "nope" })).j.error, "confirm_required");
  r = await call("DELETE", "/artworks/" + A.id, { confirm: "katze" });
  assert.equal(r.s, 200); assert.equal(db.prepare("SELECT COUNT(*) AS n FROM gallery_artworks WHERE id = ?").get(A.id).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM gallery_images").get().n, before, "a picture still used by another piece stays");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM changelog WHERE source = ?").get("gallery:" + A.id).n, 0, "its hidden note goes too");
  for (const id of [B.id]) { let x = (await call("GET", "/artworks/" + id)).j.item; await call("PATCH", "/artworks/" + id, { updated_at: x.updated_at, status: "draft" }); await call("POST", `/artworks/${id}/trash`); await call("DELETE", "/artworks/" + id, { confirm: x.slug }); }
  const C = db.prepare("SELECT id, slug, updated_at FROM gallery_artworks WHERE slug = 'drei'").get();
  await call("PATCH", "/artworks/" + C.id, { updated_at: C.updated_at, status: "draft" }); await call("POST", `/artworks/${C.id}/trash`); await call("DELETE", "/artworks/" + C.id, { confirm: "drei" });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM gallery_images").get().n, 0, "the last user frees the storage");
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM admin_log WHERE section = 'gallery'").get().n >= 8, "every publish, withdraw, trash, restore and delete is logged");
}

// 7. A row with download permission but no stored original downloads its display copy.
{
  const it = rowToItem({ collection: "c", slug: "s", title_de: "T", kind: "illustration", width: 1, height: 1, thumb_key: "a".repeat(64), display_key: "b".repeat(64), original_key: null, download_ok: 1, file_mime: "image/webp" });
  assert.ok(it.dl && it.o === "/api/gallery/img/" + "b".repeat(64) && it.x === "webp");
  assert.equal(rowToItem({ collection: "c", slug: "s", title_de: "T", kind: "pixel", width: 1, height: 1, thumb_key: "a".repeat(64), display_key: "b".repeat(64), download_ok: 0 }).o, "");
}
// 8. Review fixes: a folder hidden after its picture was announced, wallpaper addresses, the item cap, chunked uploads.
{
  const note = (id) => db.prepare("SELECT status FROM changelog WHERE source = ?").get("gallery:" + id)?.status;
  await call("POST", "/collections", { slug: "mappe", title_de: "Mappe" });
  let P = (await call("POST", "/artworks", undefined, { raw: form({ collection: "mappe", title_de: "Stadt", slug: "stadt", kind: "pixel" }, png) })).j.item;
  let r = await call("PATCH", "/artworks/" + P.id, { updated_at: P.updated_at, status: "published", announce: true, wallpaper_ok: true });
  assert.ok(r.j.item.public && note(P.id) === "live");
  await call("PATCH", "/collections/mappe", { hidden: true });
  assert.equal(note(P.id), "draft", "hiding the folder takes the note out of Chirp and the feeds");
  assert.equal(db.prepare("SELECT announce FROM gallery_artworks WHERE id = ?").get(P.id).announce, 1, "and it is due again");
  await call("PATCH", "/collections/mappe", { hidden: false });
  assert.equal(note(P.id), "live", "showing the folder brings it back");
  // A second wallpaper with the same address in another folder (or a built-in wallpaper's address) is refused.
  let Q = (await call("POST", "/artworks", undefined, { raw: form({ collection: "landscapes", title_de: "Stadt", slug: "stadt", kind: "pixel" }, png) })).j.item;
  r = await call("PATCH", "/artworks/" + Q.id, { updated_at: Q.updated_at, status: "published", wallpaper_ok: true });
  assert.equal(r.s, 400); assert.ok(r.j.wallpapers && r.j.taken, "wallpaper address must be unique");
  r = await call("PATCH", "/artworks/" + Q.id, { updated_at: Q.updated_at, status: "published", wallpaper_ok: false });
  assert.equal(r.s, 200, "without the wallpaper flag the folder address is enough");
  Q = r.j.item;
  r = await call("PATCH", "/artworks/" + Q.id, { updated_at: Q.updated_at, slug: "meadow-day", wallpaper_ok: true });
  assert.ok(r.s === 400 && r.j.wallpapers, "a built-in wallpaper's address is taken too");
  assert.equal((await call("POST", "/artworks", undefined, { raw: form({ collection: "landscapes", title_de: "S", slug: "stadt-w", kind: "pixel", wallpaper_ok: true }, png) })).s, 201);
  assert.ok((await call("POST", "/artworks", undefined, { raw: form({ collection: "personal", title_de: "S", slug: "stadt", kind: "pixel", wallpaper_ok: true }, png) })).j.wallpapers, "also at upload");
  // The cap on artworks.
  const items = U.LIMITS.items; U.LIMITS.items = db.prepare("SELECT COUNT(*) AS n FROM gallery_artworks").get().n;
  r = await call("POST", "/artworks", undefined, { raw: form({ collection: "landscapes", title_de: "Z", slug: "z", kind: "pixel" }, png) });
  U.LIMITS.items = items;
  assert.equal(r.s, 507); assert.equal(r.j.error, "too_many");
  // A body without Content-Length (chunked) is read only up to the request limit.
  const fd = await new Request(O, { method: "POST", body: form({ collection: "landscapes", title_de: "Z", slug: "z", kind: "pixel" }, new Uint8Array(U.LIMITS.request * 3).fill(7)) });
  const ct = fd.headers.get("content-type"), bytes = new Uint8Array(await fd.arrayBuffer());
  let sent = 0;
  const stream = new ReadableStream({ pull(c) { if (sent >= bytes.length) return c.close(); c.enqueue(bytes.subarray(sent, sent + 65536)); sent += 65536; } });
  const req = new Request(O + "/api/admin/gallery/artworks", { method: "POST", headers: { origin: O, "content-type": ct }, body: stream, duplex: "half" });
  assert.equal(req.headers.get("content-length"), null);
  const res = await admin.api(req, env, new URL(req.url));
  assert.equal(res.status, 413, "chunked oversize body refused");
  assert.ok(sent < bytes.length, "and not read to the end");
}
console.log("gallery admin unit ok");

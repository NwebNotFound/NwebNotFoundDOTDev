// Pictures inside posts, short texts and chapters (migration 0033, src/content-image.js).
// Standalone: `node scripts/content-image-test.mjs` (Node >= 22.5, SQLite). scripts/e2e.mjs runs the same checks
// through the local Worker and D1 (`send` = fetch, `db` = wrangler).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeBlog } from "../src/blog.js";
import { renderMarkdown } from "../src/markdown.js";
import { makeD1 } from "./d1-sqlite.mjs";
import { jpeg, resizedHeader } from "./blog-cover-test.mjs";

const origin = "https://nwebnotfound.dev";
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

/** `send(target, { user, method, headers, body })` -> Response; `db.exec(sql)`, `db.rows(sql)` -> [{...}]. */
export async function checkContentImages(send, db) {
  const call = (target, init = {}) => send(target, init);
  const editor = async (target, data, method = "POST", status = 200) => {
    const res = await call(target, { user: "admin", method, headers: { origin, "content-type": "application/json" }, body: JSON.stringify(data) });
    assert.equal(res.status, status, `${method} ${target} returned ${res.status}`);
    return res.json();
  };
  const put = (query, { user = "admin", source = origin, type = "image/jpeg", bytes = jpeg, alt = "Füße & Himmel", extra = {} } = {}) =>
    call("/api/blog/admin/images" + query, { user, method: "PUT", duplex: "half", body: bytes, headers: {
      ...(source ? { origin: source } : {}), ...(type ? { "content-type": type } : {}),
      ...(alt == null ? {} : { "x-image-alt": encodeURIComponent(alt) }), ...extra } });
  const get = (key, init = {}) => call("/api/img/" + key, init);
  const count = async (where = "1") => (await db.rows(`SELECT count(*) AS n FROM content_images WHERE ${where}`))[0].n;
  const key = sha(jpeg);

  // ---- upload to a draft post ----
  const post = await editor("/api/blog/admin/posts", { slug: "fixture-content-image", title_de: "Bilder", body_de: "Text" }, "POST", 201);
  const q = "?post=" + post.id;
  const ok = await put(q);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { key, url: "/api/img/" + key, alt: "Füße & Himmel", width: 3, height: 2 });
  assert.equal(await count(), 1);
  assert.equal((await (await put(q, { alt: "again" })).json()).key, key);
  assert.equal(await count(), 1, "the same bytes are stored once per owner");

  // ---- validation ----
  const expect = async (response, status, error) => {
    assert.equal(response.status, status);
    if (error) assert.equal((await response.json()).error, error);
  };
  await expect(await put(q, { user: null }), 401);
  await expect(await put(q, { user: "reader" }), 403);
  await expect(await put(q, { source: "" }), 403, "bad_origin");
  await expect(await put(q, { source: "https://example.org" }), 403, "bad_origin");
  await expect(await put(q, { type: "image/png" }), 415, "jpeg_expected");
  await expect(await put(q, { bytes: Buffer.from("\x89PNG\r\n\x1a\nnot a jpeg", "latin1") }), 400, "invalid_jpeg");
  await expect(await put(q, { bytes: jpeg.subarray(0, 120) }), 400, "invalid_jpeg");
  await expect(await put(q, { bytes: resizedHeader(1601, 2) }), 400, "invalid_dimensions");
  await expect(await put(q, { bytes: resizedHeader(3, 2401) }), 400, "invalid_dimensions");
  // A forged Content-Length cannot be sent through fetch(); the in-process harness can.
  if (db.forgeLength) await expect(await put(q, { extra: { "content-length": String(384 * 1024 + 1) } }), 413, "too_large");
  await expect(await put(q, { bytes: Buffer.concat([jpeg, Buffer.alloc(384 * 1024)]) }), 413, "too_large");
  await expect(await put(q, { alt: "x".repeat(161) }), 400, "invalid_alt");
  await expect(await put(q, { alt: "line\nbreak" }), 400, "invalid_alt");
  await expect(await put("?post=" + crypto.randomUUID()), 404, "not_found");
  await expect(await put("?item=99999"), 404, "not_found");
  await expect(await put(""), 400, "owner_expected");
  await expect(await put(q + "&item=1"), 400, "owner_expected");
  await expect(await put("?item=0"), 400, "owner_expected");
  assert.equal(await count(), 1);
  assert.equal((await call("/api/blog/admin/images" + q, { user: "admin", method: "GET" })).status, 405);

  // ---- a draft's picture is never public ----
  const draft = await get(key);
  assert.equal(draft.status, 404);
  assert.match(draft.headers.get("cache-control"), /no-store/);
  assert.equal((await get(key, { user: "reader" })).status, 404);
  assert.equal((await get(key, { method: "HEAD" })).status, 404);
  const mine = await get(key, { user: "admin" });
  assert.equal(mine.status, 200);
  assert.equal(mine.headers.get("content-type"), "image/jpeg");
  assert.equal(mine.headers.get("x-content-type-options"), "nosniff");
  assert.match(mine.headers.get("cache-control"), /private, no-store/);
  assert.deepEqual(Buffer.from(await mine.arrayBuffer()), jpeg);
  assert.equal((await get("g".repeat(64), { user: "admin" })).status, 404);
  assert.equal((await get("abc", { user: "admin" })).status, 404);
  assert.equal((await get(key, { method: "POST", user: "admin", headers: { origin } })).status, 405);

  // ---- the renderer accepts only the exact key form ----
  const html = renderMarkdown(`![Füße](/api/img/${key})`);
  assert.match(html, new RegExp(`<img src="/api/img/${key}" alt="Füße"`));
  for (const bad of [`/api/img/${key.slice(1)}`, `/api/img/${key.toUpperCase()}`, `/api/img/${key}/x`, `/api/img/${key}?x=1`, `//example.org/api/img/${key}`, `/api/img/../x`])
    assert.ok(!renderMarkdown(`![x](${bad})`).includes("<img"), bad);

  // ---- a draft's preview link: the token opens its pictures (never cached), a wrong token or another post's does not ----
  assert.ok(post.preview_token, "a new post has a preview token");
  await db.exec(`UPDATE blog_posts SET body_de = '![x](/api/img/${key})' WHERE id = '${post.id}'`);
  const viaToken = await get(key + "?preview=" + post.preview_token);
  assert.equal(viaToken.status, 200);
  assert.match(viaToken.headers.get("cache-control"), /no-store/);
  assert.equal((await get(key + "?preview=" + "x".repeat(32))).status, 404);
  assert.equal((await get(key + "?preview=bad")).status, 404);
  const other = await editor("/api/blog/admin/posts", { slug: "fixture-content-image-other", title_de: "Anderer", body_de: "Text" }, "POST", 201);
  assert.equal((await get(key + "?preview=" + other.preview_token)).status, 404, "another draft's token opens nothing here");
  const draftJson = await (await call("/api/blog/post/fixture-content-image?preview=" + post.preview_token)).json();
  assert.ok(draftJson.html.includes(`src="/api/img/${key}?preview=${post.preview_token}"`), draftJson.html);

  // ---- published: public, cached for a day (a withdrawn post's pictures fall out soon); withdrawn: private again ----
  await editor("/api/blog/admin/posts/" + post.id + "/status", { base: post.updated_at, status: "published" });
  const pub = await get(key);
  assert.equal(pub.status, 200);
  assert.equal(pub.headers.get("content-type"), "image/jpeg");
  assert.match(pub.headers.get("cache-control"), /public/);
  assert.match(pub.headers.get("cache-control"), /max-age=86400/);
  assert.doesNotMatch(pub.headers.get("cache-control"), /immutable/);
  assert.equal(pub.headers.get("etag"), `"${key}"`);
  assert.deepEqual(Buffer.from(await pub.arrayBuffer()), jpeg);
  const headPub = await get(key, { method: "HEAD" });
  assert.equal(headPub.status, 200);
  assert.equal((await headPub.arrayBuffer()).byteLength, 0);
  const state = await (await call("/api/blog/admin/posts/" + post.id, { user: "admin" })).json();
  await editor("/api/blog/admin/posts/" + post.id + "/status", { base: state.updated_at, status: "withdrawn" });
  assert.equal((await get(key)).status, 404);
  assert.equal((await get(key, { user: "admin" })).status, 200);

  // ---- a writing item: public only while it is live in a live (or missing) series ----
  await db.exec("INSERT INTO writing_items (id, kind, slug, title_de, status, updated_at) VALUES (9101, 'short', 'fixture-image-text', 'Text', 'draft', 1)");
  const bytes2 = resizedHeader(5, 7), key2 = sha(bytes2);
  const item = await put("?item=9101", { bytes: bytes2 });
  assert.equal(item.status, 200);
  assert.equal((await item.json()).key, key2);
  assert.equal((await get(key2)).status, 404);
  assert.equal((await get(key2, { user: "admin" })).status, 200);
  await db.exec("UPDATE writing_items SET status = 'live' WHERE id = 9101");
  assert.equal((await get(key2)).status, 200);
  await db.exec("UPDATE writing_items SET status = 'archived' WHERE id = 9101");
  assert.equal((await get(key2)).status, 200);
  await db.exec("INSERT INTO writing_series (id, slug, title_de, status, updated_at) VALUES (9101, 'fixture-image-series', 'Serie', 'draft', 1)");
  await db.exec("UPDATE writing_items SET status = 'live', kind = 'story', series_id = 9101, chapter = 1 WHERE id = 9101");
  const hidden = await get(key2);
  assert.equal(hidden.status, 404, "a chapter in a private series stays private");
  assert.match(hidden.headers.get("cache-control"), /no-store/);
  await db.exec("UPDATE writing_series SET status = 'live' WHERE id = 9101");
  assert.equal((await get(key2)).status, 200);
  await db.exec("UPDATE writing_items SET status = 'draft' WHERE id = 9101");
  assert.equal((await get(key2)).status, 404);

  // ---- the same bytes in a draft and in a live text: public through the live one only ----
  await put("?item=9101");
  assert.equal(await count(`key = '${key}'`), 2);
  assert.equal((await get(key)).status, 404);
  await db.exec("UPDATE writing_items SET status = 'live', series_id = NULL, kind = 'short' WHERE id = 9101");
  assert.equal((await get(key)).status, 200, "public while any live owner holds it");

  // ---- a limit per owner ----
  await db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 59) INSERT INTO content_images (key, item_id, width, height, jpeg, created_at) SELECT lower(hex(randomblob(32))), 9101, 1, 1, x'ff', 1 FROM n`);
  assert.equal(await count("item_id = 9101"), 61, "two real pictures and 59 fillers");
  await expect(await put("?item=9101", { bytes: resizedHeader(9, 9) }), 409, "too_many");
  await expect(await put("?item=9101"), 200);   // the same bytes are no new picture

  // ---- deleting the owner deletes its pictures ----
  await db.exec("DELETE FROM writing_items WHERE id = 9101");
  assert.equal(await count("item_id IS NOT NULL"), 0);
  await db.exec(`DELETE FROM blog_posts WHERE id = '${post.id}'`);
  assert.equal(await count(), 0);
  await db.exec("DELETE FROM writing_series WHERE id = 9101");
}

async function standalone() {
  const DB = makeD1(), env = { DB };
  DB.raw.exec(`INSERT INTO mc_links (discord_id,mc_name,mc_uuid,has_role,verified,updated_at)
    VALUES ('1','Editor','00000000000040008000000000000001',1,1,0);
    INSERT INTO mc_player_ranks (uuid,name,rank,color,weight,updated_at)
    VALUES ('00000000000040008000000000000001','Editor','admin','c',100,0)`);
  const blog = makeBlog({
    MAIN: "nwebnotfound.dev", safeEq: (a, b) => a === b, rand: () => crypto.randomUUID(),
    getUser: async req => req.headers.has("x-test-id") ? { id: req.headers.get("x-test-id") } : null,
    json: (body, status = 200, headers = {}) => Response.json(body, { status, headers }),
  });
  const send = async (target, { user, ...init }) => {
    const url = new URL(target, origin), req = new Request(url, { ...init, duplex: "half" });
    if (user) req.headers.set("x-test-id", user === "admin" ? "1" : "2");
    return url.pathname.startsWith("/api/img/") ? blog.image(req, env, url.pathname.slice(9)) : blog.api(url.pathname, req, env, url);
  };
  await checkContentImages(send, { forgeLength: true, exec: async (q) => DB.raw.exec(q), rows: async (q) => DB.raw.prepare(q).all().map((r) => ({ ...r })) });
  DB.raw.close();
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await standalone();
  console.log("content-image-test ok");
}

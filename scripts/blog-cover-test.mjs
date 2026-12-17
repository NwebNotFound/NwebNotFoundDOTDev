// Run with Node >=22.5 for SQLite. scripts/e2e.mjs reuses the same API checks
// through the local Worker so D1's binary parameter/response handling is covered.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeBlog } from "../src/blog.js";
import { makeD1 } from "./d1-sqlite.mjs";

const origin = "https://nwebnotfound.dev";
const max = 384 * 1024;
// A 3x2 Chrome canvas export, including its ICC colour profile.
export const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAACAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAdEAACAgEFAAAAAAAAAAAAAAABAgADEQQFEyGR/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAZEQABBQAAAAAAAAAAAAAAAAAAAQIDM3H/2gAMAwEAAhEDEQA/AIG5otepQIqqOCk4Ax2alJPsREocNbcQMn//2Q==", "base64");
export function resizedHeader(width, height) {
  const b = Buffer.from(jpeg), frame = b.indexOf(Buffer.from([0xff, 0xc0]));
  assert.ok(frame > 0);
  b.writeUInt16BE(height, frame + 5);
  b.writeUInt16BE(width, frame + 7);
  return b;
}
function exactLimit() {
  // Pad with length-delimited JPEG application segments, before quantization.
  const at = jpeg.indexOf(Buffer.from([0xff, 0xdb]));
  const parts = [jpeg.subarray(0, at)];
  for (let left = max - jpeg.length; left > 0;) {
    const n = Math.min(60_000, left), segment = Buffer.alloc(n);
    segment.writeUInt16BE(0xffef, 0);
    segment.writeUInt16BE(n - 2, 2);
    parts.push(segment);
    left -= n;
  }
  return Buffer.concat([...parts, jpeg.subarray(at)]);
}

export async function checkBlogCovers(send, inspect) {
  const call = async (target, expected, init = {}) => {
    const res = await send(target, init);
    assert.equal(res.status, expected, `${init.method || "GET"} ${target.split("?")[0]} returned ${res.status}, expected ${expected}`);
    if (target.startsWith("/api/blog/cover/")) {
      assert.match(res.headers.get("cache-control") || "", /no-store/);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      if (res.ok) {
        assert.equal(res.headers.get("content-type"), "image/jpeg");
        return Buffer.from(await res.arrayBuffer());
      }
    }
    const value = await res.json();
    if (!res.ok) assert.ok(value.error);
    return value;
  };
  const head = async (target, status) => {
    const res = await send(target, { method: "HEAD" });
    assert.equal(res.status, status);
    assert.match(res.headers.get("cache-control") || "", /no-store/);
    if (status === 200) assert.equal(res.headers.get("content-type"), "image/jpeg");
    assert.equal((await res.arrayBuffer()).byteLength, 0);
  };
  const editor = (target, data, method = "POST", status = 200) =>
    call(target, status, { user: "admin", method, headers: { origin, "content-type": "application/json" }, body: JSON.stringify(data) });
  const doc = { slug: "fixture-blog-cover", title_de: "Titel", body_de: "Ein Text", title_en: "Title", body_en: "A longer English text." };
  const render = "/api/blog/admin/render";
  const ending = "\n\n**At the end**";
  const md = "line ".repeat(29996) + ending;
  const chapterPreview = await editor(render, { kind:"writing", md });
  assert.match(chapterPreview.html, /<strong>At the end<\/strong>/);
  await editor(render, { kind:"writing", md:"a".repeat(150001) }, "POST", 413);
  await editor(render, { md }, "POST", 413);
  const created = await editor("/api/blog/admin/posts", doc, "POST", 201);
  const post = "/api/blog/admin/posts/" + created.id, endpoint = post + "/cover";
  const publicPost = "/api/blog/post/" + doc.slug, image = "/api/blog/cover/" + doc.slug;
  const detail = () => call(post, 200, { user: "admin" });
  const initial = created.updated_at, alt = "Füße im Gras & Himmel ☁️";
  const write = (base, status, { user = "admin", method = "PUT", type = "image/jpeg", source = origin, bytes = jpeg, caption = encodeURIComponent(alt) } = {}) =>
    call(endpoint, status, { user, method, headers: {
      ...(source ? { origin: source } : {}), ...(base ? { "if-match": String(base) } : {}),
      ...(type ? { "content-type": type } : {}), ...(caption == null ? {} : { "x-cover-alt": caption }),
    }, ...(method === "PUT" ? { body: bytes, duplex: "half" } : {}) });
  const status = (base, state) => editor(post + "/status", { base, status: state });
  const listed = async () => (await call("/api/blog?lang=en", 200)).posts.find(p => p.slug === doc.slug);

  assert.equal((await detail()).cover, null);
  await write(initial, 401, { user: null });
  await write(initial, 403, { user: "reader" });
  await write(initial, 403, { source: "https://example.test" });
  await write(initial, 403, { source: "" });
  await write(initial, 405, { method: "POST" });
  await write(null, 400);
  await write("*", 400);
  await write("1.2", 400);
  await write(initial, 415, { type: "image/png" });
  await write(initial, 415, { type: "" });
  // Send an unannounced size. Even a chunked body must stop at the byte cap.
  const overflow = new ReadableStream({ start(c) {
    c.enqueue(jpeg); c.enqueue(new Uint8Array(max + 1 - jpeg.length)); c.close();
  } });
  assert.equal((await write(initial, 413, { bytes: overflow })).error, "too_large");
  for (const bytes of [Buffer.alloc(0), Buffer.from("<svg/>"), Buffer.from([255,216,255,217]), jpeg.subarray(0, -2), Buffer.concat([jpeg, Buffer.from("extra")])]) {
    assert.equal((await write(initial, 400, { bytes })).error, "invalid_jpeg");
  }
  for (const [w, h] of [[1441, 960], [1440, 961], [0, 1], [1, 0]]) {
    assert.equal((await write(initial, 400, { bytes: resizedHeader(w, h) })).error, "invalid_dimensions");
  }
  for (const caption of ["%xx", "a".repeat(161), "%00", "%0A"]) {
    assert.equal((await write(initial, 400, { caption })).error, "invalid_alt");
  }
  assert.equal((await detail()).updated_at, initial);
  const put = await write(initial, 200), cover = put.cover;
  assert.ok(put.updated_at > initial);
  assert.match(cover.key, /^[0-9a-f-]{36}$/);
  assert.deepEqual(cover, { key: cover.key, alt, width: 3, height: 2 });
  const url = image + "?v=" + cover.key;
  const preview = (token, address = url) => address + "&preview=" + encodeURIComponent(token);
  const draft = await detail();
  assert.deepEqual(draft.cover, cover);
  assert.ok(!("jpeg" in draft) && !("cover_key" in draft));
  assert.equal(await listed(), undefined);
  await call(publicPost, 404);
  await call(url, 404);
  await call(url, 404, { user: "reader" });
  await head(url, 404);
  await call(preview("invalid"), 404);
  assert.deepEqual(await call(url, 200, { user: "admin" }), jpeg);
  assert.deepEqual(await call(preview(created.preview_token), 200), jpeg);
  assert.deepEqual((await call(publicPost + "?preview=" + created.preview_token, 200)).cover, cover);
  const token = (await editor(post + "/preview-token", {})).preview_token;
  await call(preview(created.preview_token), 404);
  assert.deepEqual(await call(preview(token), 200), jpeg);
  assert.equal((await write(initial, 409)).updated_at, put.updated_at);
  await write(initial, 409, { method: "DELETE" });
  await editor(post, { base: initial, title_de: "Stale edit" }, "PUT", 409);
  assert.deepEqual((await detail()).cover, cover);
  if (inspect) await inspect({ doc, cover, token, published: false });

  const published = await status(put.updated_at, "published");
  const item = await listed();
  assert.deepEqual(item.cover, cover);
  assert.equal(item.has_en, true);
  assert.equal(item.title, doc.title_en);
  assert.ok(!("body" in item) && !("preview_token" in item) && !("jpeg" in item));
  assert.deepEqual((await call(publicPost, 200)).cover, cover);
  await call(image, 404);
  await call(url.replace(doc.slug, "wrong-slug"), 404);
  assert.deepEqual(await call(url, 200), jpeg);
  await head(url, 200);
  if (inspect) await inspect({ doc, cover, token, published: true });
  const bytes = exactLimit();
  assert.equal(bytes.length, max);
  const replace = await write(published.updated_at, 200, { caption: null, bytes });
  assert.notEqual(replace.cover.key, cover.key);
  assert.equal(replace.cover.alt, "");
  const next = image + "?v=" + replace.cover.key;
  await call(url, 404, { user: "admin" });
  await write(published.updated_at, 409, { method: "DELETE" });
  await write(replace.updated_at, 403, { method: "DELETE", source: "" });
  await write(replace.updated_at, 403, { method: "DELETE", user: "reader" });
  assert.deepEqual((await listed()).cover, replace.cover);
  assert.deepEqual(await call(next, 200), bytes);

  const withdrawn = await status(replace.updated_at, "withdrawn");
  await head(next, 404);
  assert.equal(await listed(), undefined);
  await call(next, 404);
  await call(preview(token), 404);
  assert.deepEqual(await call(preview(token, next), 200), bytes);
  assert.deepEqual(await call(next, 200, { user: "admin" }), bytes);
  const removed = await write(withdrawn.updated_at, 200, { method: "DELETE" });
  assert.equal(removed.cover, null);
  assert.ok(removed.updated_at > withdrawn.updated_at);
  assert.equal((await detail()).cover, null);
  await call(next, 404, { user: "admin" });
  await call(preview(token, next), 404);
  return { id: created.id, endpoint };
}

async function sqliteChecks() {
  const read = file => fs.readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const migration = read("migrations/0028_blog_covers.sql");
  // Existing installations can apply the migration twice without changing posts.
  const legacy = makeD1({ schema: false }).raw;
  legacy.exec(read("migrations/0016_blog.sql"));
  legacy.exec("INSERT INTO blog_posts (id,slug,category,title_de,created_at,updated_at) VALUES ('old','old','notizen','Old',1,1)");
  legacy.exec(migration);
  legacy.exec(migration);
  assert.equal(legacy.prepare("SELECT title_de FROM blog_posts WHERE id='old'").get().title_de, "Old");
  const DB = makeD1(), env = { DB };
  const ddl = db => db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='blog_covers'").get().sql.replace(/\s+/g, " ");
  assert.equal(ddl(DB.raw), ddl(legacy), "the standalone schema matches migration 0028");
  legacy.close();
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
    return blog.api(url.pathname, req, env, url);
  };
  const { id, endpoint } = await checkBlogCovers(send, async ({ doc, cover, token, published }) => {
    const req = new Request(origin);
    for (const lang of ["de", "en"]) {
      const address = new URL((lang === "en" ? "/en" : "") + "/blog/feed.xml", origin);
      const rss = (options = {}) => blog.page("/blog/feed.xml", new Request(address, options), env, address, lang);
      const response = await rss(), xml = await response.text(), etag = response.headers.get("etag");
      assert.ok(etag);
      assert.equal((await rss({headers: {"if-none-match": "W/" + etag}})).status, 304);
      const head = await rss({method: "HEAD"});
      assert.equal(head.status, 200);
      assert.equal(head.headers.get("etag"), etag);
      assert.equal(await head.text(), "");
      assert.ok(xml.includes(`<language>${lang}</language>`));
      assert.ok(!xml.includes(token) && !xml.includes("preview="));
      assert.equal(xml.includes(doc.slug), published);
      assert.equal(xml.includes(cover.key), published);
      if (published) {
        const base = lang === "en" ? origin + "/en" : origin;
        assert.ok(xml.includes(`<title>${doc["title_" + lang]}</title>`));
        assert.ok(xml.includes(`<guid isPermaLink="true">${base}/blog/${doc.slug}</guid>`));
        assert.ok(xml.includes(`<img src="${origin}/api/blog/cover/${doc.slug}?v=${cover.key}"`));
        assert.ok(xml.includes(doc["body_" + lang]));
        assert.ok(!xml.includes(doc["body_" + (lang === "de" ? "en" : "de")]));
      }
      const rows = await blog.os.list(env, lang);
      assert.equal(rows.length, published ? 1 : 0);
      if (published) {
        assert.equal(rows[0].has_en, true);
        assert.equal(rows[0].body_len, doc["body_" + lang].length);
        assert.deepEqual(rows[0].cover, cover);
      } else {
        assert.equal(await blog.os.post(req, env, doc.slug, null, lang), null);
      }
      const result = await blog.os.post(req, env, doc.slug, published ? null : token, lang);
      assert.equal(result.priv, !published);
      assert.deepEqual(result.post.cover, cover);
      assert.equal(result.post.body_len, doc["body_" + lang].length);
    }
    const saved = DB.raw.prepare("SELECT length(jpeg) AS size, typeof(jpeg) AS type FROM blog_covers").get();
    assert.equal(saved.type, "blob");
    assert.equal(saved.size, jpeg.length);
  });
  assert.equal(DB.raw.prepare("SELECT count(*) AS n FROM blog_covers").get().n, 0);
  // Force two contenders to choose the same next timestamp. An earlier winner's
  // new version must never make the stale contender's write predicate true.
  const base = Date.now() + 60_000;
  DB.raw.prepare("UPDATE blog_posts SET updated_at=? WHERE id=?").run(base, id);
  const headers = { origin, "content-type": "image/jpeg", "if-match": String(base) };
  const put = { user: "admin", method: "PUT", headers, body: jpeg };
  const oversized = await send(endpoint, { ...put, headers: { ...headers, "content-length": String(max + 1) } });
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error, "too_large");
  assert.equal((await send(endpoint.replace(id, crypto.randomUUID()), put)).status, 404);
  DB.raw.exec("CREATE TRIGGER reject_update BEFORE UPDATE ON blog_posts BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END");
  await assert.rejects(() => send(endpoint, put), /fixture rollback/);
  assert.equal(DB.raw.prepare("SELECT count(*) AS n FROM blog_covers").get().n, 0);
  DB.raw.exec("DROP TRIGGER reject_update");
  const first = await (await send(endpoint, put)).json();
  assert.equal(first.updated_at, base + 1);
  assert.equal((await send(endpoint, put)).status, 409);
  assert.equal((await send(endpoint, { method: "DELETE", user: "admin", headers })).status, 409);
  assert.equal(DB.raw.prepare("SELECT cover_key FROM blog_covers").get().cover_key, first.cover.key);
  // Deleting the post must remove the corresponding picture, reactions and
  // slug-based reading rows together, without touching another post.
  const { slug, preview_token } = DB.raw.prepare("SELECT slug, preview_token FROM blog_posts WHERE id=?").get(id);
  const postPath = "/api/blog/admin/posts/" + id;
  const remove = (data, user = "admin", site = origin) => send(postPath, {
    method: "DELETE", user, headers: { origin: site, "content-type": "application/json" }, body: JSON.stringify(data)
  });
  const version = { base: first.updated_at, confirm: id };
  DB.raw.prepare("INSERT INTO blog_reads VALUES ('1', ?, 40, 100), ('1', 'blog:other', 80, 100)").run("blog:" + slug);
  DB.raw.prepare("INSERT INTO blog_reactions VALUES (?, '1', 'heart', 100), ('other', '1', 'heart', 100)").run(id);
  assert.equal((await remove(version, null)).status, 401);
  assert.equal((await remove(version, "reader")).status, 403);
  assert.equal((await remove(version, "admin", "https://example.org")).status, 403);
  assert.equal((await remove({ ...version, confirm: "other" })).status, 400);
  assert.equal((await remove({ confirm: id })).status, 400);
  assert.equal((await remove({ ...version, base })).status, 409);
  DB.raw.exec("CREATE TRIGGER stop_delete BEFORE DELETE ON blog_posts BEGIN SELECT RAISE(ABORT, 'delete rollback'); END");
  await assert.rejects(() => remove(version), /delete rollback/);
  DB.raw.exec("DROP TRIGGER stop_delete");
  assert.equal(DB.raw.prepare("SELECT count(*) AS n FROM blog_reads").get().n, 2);
  assert.equal(DB.raw.prepare("SELECT count(*) AS n FROM blog_reactions").get().n, 2);
  assert.equal(DB.raw.prepare("SELECT cover_key FROM blog_covers").get().cover_key, first.cover.key);
  assert.deepEqual(await (await remove(version)).json(), { ok:true, deleted:id });
  assert.equal((await remove(version)).status, 404);
  assert.equal((await send(postPath, { user:"admin" })).status, 404);
  assert.equal((await send("/api/blog/post/" + slug + "?preview=" + preview_token, {})).status, 404);
  assert.deepEqual(DB.raw.prepare("SELECT post_id FROM blog_reads").all().map(row => row.post_id), ["blog:other"]);
  assert.deepEqual(DB.raw.prepare("SELECT post_id FROM blog_reactions").all().map(row => row.post_id), ["other"]);
  assert.equal(DB.raw.prepare("SELECT count(*) AS n FROM blog_covers").get().n, 0);
  DB.raw.close();
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await sqliteChecks();
  console.log("blog-cover-test ok");
}

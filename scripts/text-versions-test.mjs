// Version history of posts, short texts and chapters (migration 0034, src/text-versions.js).
// Standalone: `node scripts/text-versions-test.mjs` (Node >= 22.5, SQLite) checks posts. scripts/e2e.mjs runs the
// same checks through the local Worker and D1 and adds a writing item (`db.writing`).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeBlog } from "../src/blog.js";
import { countWords, VERSION_KEEP } from "../src/text-versions.js";
import { makeD1 } from "./d1-sqlite.mjs";

const origin = "https://nwebnotfound.dev";

export async function checkTextVersions(send, db) {
  const call = (target, init = {}) => send(target, init);
  const json = async (target, data, method, status = 200, user = "admin") => {
    const res = await call(target, { user, method, headers: { origin, "content-type": "application/json" }, body: data ? JSON.stringify(data) : undefined });
    assert.equal(res.status, status, `${method} ${target} returned ${res.status}`);
    return res.json();
  };
  const list = async (query, user = "admin") => (await (await call("/api/blog/admin/versions" + query, { user })).json()).versions;
  const rows = (where) => db.rows(`SELECT id, lang, title, body FROM text_versions WHERE ${where} ORDER BY id`);

  assert.equal(countWords("# Titel\n\nzwei **Wörter** - hier 1. Punkt"), 5);

  // ---- a post: the first change keeps the first text, a run of autosaves does not ----
  const post = await json("/api/blog/admin/posts", { slug: "fixture-text-versions", title_de: "Erste", body_de: "eins zwei drei" }, "POST", 201);
  const q = "?post=" + post.id;
  assert.deepEqual(await list(q), [], "a new post has no history");
  let at = post.updated_at;
  const save = async (data, status = 200) => { const r = await json("/api/blog/admin/posts/" + post.id, { base: at, ...data }, "PUT", status); if (status === 200) at = r.updated_at; return r; };
  await save({ body_de: "eins zwei drei vier" });
  let v = await list(q);
  assert.equal(v.length, 1);
  assert.equal(v[0].lang, "de"); assert.equal(v[0].title, "Erste"); assert.equal(v[0].words, 3);
  await save({ body_de: "eins zwei drei vier fünf" });
  await save({ body_de: "eins zwei drei vier fünf sechs" });
  assert.equal((await list(q)).length, 1, "saves inside the five-minute gap add nothing");
  await save({ body_de: "eins zwei drei vier fünf sechs" });
  await save({ tags: ["x"] });
  assert.equal((await list(q)).length, 1, "a save without a text change keeps nothing");
  await save({ body_de: "restore point" , snapshot: true });
  v = await list(q);
  assert.equal(v.length, 2, "a restore asks for a snapshot of the text it replaces");
  const newest = await (await call("/api/blog/admin/versions/" + v[0].id, { user: "admin" })).json();
  assert.equal(newest.body, "eins zwei drei vier fünf sechs"); assert.equal(newest.words, 6); assert.equal(newest.lang, "de");
  assert.match((await call("/api/blog/admin/versions/" + v[0].id, { user: "admin" })).headers.get("cache-control"), /no-store/);

  // ---- a stale save is rejected and keeps nothing ----
  const stale = await json("/api/blog/admin/posts/" + post.id, { base: at - 1, body_de: "stale", snapshot: true }, "PUT", 409);
  assert.equal(stale.error, "conflict");
  assert.equal((await list(q)).length, 2);
  // a taken slug rolls the whole batch back
  await json("/api/blog/admin/posts", { slug: "fixture-text-versions-b", title_de: "Zweite", body_de: "x" }, "POST", 201);
  assert.equal((await json("/api/blog/admin/posts/" + post.id, { base: at, slug: "fixture-text-versions-b", body_de: "changed", snapshot: true }, "PUT", 409)).error, "slug_taken");
  assert.equal((await list(q)).length, 2, "a rolled-back save leaves no version");

  // ---- English has its own history and its own gap ----
  await save({ title_en: "First", body_en: "one two" });
  assert.equal((await list(q)).filter((x) => x.lang === "en").length, 0, "nothing to keep while English was empty");
  await save({ body_en: "one two three" });
  const en = (await list(q)).filter((x) => x.lang === "en");
  assert.equal(en.length, 1); assert.equal(en[0].title, "First"); assert.equal(en[0].words, 2);

  // ---- only the newest VERSION_KEEP are kept per item and language ----
  await db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${VERSION_KEEP + 5}) INSERT INTO text_versions (kind, item_id, lang, title, body, saved_at) SELECT 'post', '${post.id}', 'de', 'filler', 'filler ' || i, 1 FROM n`);
  await save({ body_de: "after the fillers", snapshot: true });
  const de = (await rows(`kind = 'post' AND item_id = '${post.id}' AND lang = 'de'`));
  assert.equal(de.length, VERSION_KEEP);
  assert.equal(de.at(-1).body, "restore point", "the newest kept text is the one just replaced");
  assert.equal((await rows(`kind = 'post' AND item_id = '${post.id}' AND lang = 'en'`)).length, 1, "pruning one language leaves the other");

  // ---- admin only; the owner must be named ----
  assert.equal((await call("/api/blog/admin/versions" + q, {})).status, 401);
  assert.equal((await call("/api/blog/admin/versions" + q, { user: "reader" })).status, 403);
  assert.equal((await call("/api/blog/admin/versions/" + de[0].id, { user: "reader" })).status, 403);
  assert.equal((await call("/api/blog/admin/versions/" + de[0].id, {})).status, 401);
  assert.equal((await call("/api/blog/admin/versions" + q, { user: "admin", method: "POST", headers: { origin } })).status, 405);
  assert.equal((await call("/api/blog/admin/versions", { user: "admin" })).status, 400);
  assert.equal((await call("/api/blog/admin/versions?post=nope", { user: "admin" })).status, 400);
  assert.equal((await call("/api/blog/admin/versions" + q + "&item=1", { user: "admin" })).status, 400);
  assert.equal((await call("/api/blog/admin/versions/0", { user: "admin" })).status, 404);
  assert.equal((await call("/api/blog/admin/versions/999999999", { user: "admin" })).status, 404);
  assert.deepEqual(await list("?post=" + crypto.randomUUID()), []);
  // ---- deleting the post deletes its history ----
  const now = await (await call("/api/blog/admin/posts/" + post.id, { user: "admin" })).json();
  await json("/api/blog/admin/posts/" + post.id, { base: now.updated_at, confirm: post.id }, "DELETE");
  assert.equal((await rows(`kind = 'post' AND item_id = '${post.id}'`)).length, 0);
  const other = (await (await call("/api/blog/admin/posts", { user: "admin" })).json()).posts.find((p) => p.slug === "fixture-text-versions-b");
  await json("/api/blog/admin/posts/" + other.id, { base: other.updated_at, confirm: other.id }, "DELETE");

  // ---- a short text ----
  if (!db.writing) return;
  const made = await json("/api/admin/writing", { kind: "short", slug: "fixture-text-versions-short", title_de: "Kurz", body_de: "a b c" }, "POST", 201);
  const item = made.item, wq = "?item=" + item.id;
  assert.deepEqual(await list(wq), []);
  const patch = (data, version) => json("/api/admin/writing/" + item.id, { version, ...data }, "PATCH");
  let r = await patch({ body_de: "a b c d" }, item.version);
  v = await list(wq);
  assert.equal(v.length, 1); assert.equal(v[0].words, 3);
  r = await patch({ body_de: "a b c d e" }, r.item.version);
  assert.equal((await list(wq)).length, 1, "inside the gap");
  r = await patch({ body_de: "restore", snapshot: true }, r.item.version);
  assert.equal((await list(wq)).length, 2);
  const stale2 = await call("/api/admin/writing/" + item.id, { user: "admin", method: "PATCH", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ version: 1, body_de: "stale", snapshot: true }) });
  assert.equal(stale2.status, 409);
  assert.equal((await list(wq)).length, 2);
  assert.equal((await call("/api/blog/admin/versions" + wq, { user: "reader" })).status, 403);
  const del = await call("/api/admin/writing/" + item.id, { user: "admin", method: "DELETE", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ version: r.item.version }) });
  assert.equal(del.status, 200);
  assert.equal((await rows(`kind = 'writing' AND item_id = '${item.id}'`)).length, 0);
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
    return blog.api(url.pathname, req, env, url);
  };
  await checkTextVersions(send, { exec: async (q) => DB.raw.exec(q), rows: async (q) => DB.raw.prepare(q).all().map((r) => ({ ...r })) });
  DB.raw.close();
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await standalone();
  console.log("text-versions-test ok");
}

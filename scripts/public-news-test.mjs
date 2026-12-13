// Runs directly and from scripts/e2e.mjs on an isolated, in-memory database.
import assert from "node:assert/strict";
import { makeD1 } from "./d1-sqlite.mjs";
import { publicNews } from "../src/public-news.js";
import { releases } from "../src/studio-api.js";
import { PART } from "../public/design/studio-format.js";
import { changelog, changelogFeed } from "../src/nwebos-apps.js";
import { checkWellFormed } from "./xml-check.mjs";

const DB = makeD1(), db = DB.raw, env = { DB, STUDIO_AUDIO: {} };
const news = (lang = "de") => publicNews(env, lang);
const winter = Date.parse("2025-01-14T23:15:00Z");
const summer = Date.parse("2025-06-21T22:15:00Z");
const future = Date.now() + 86400000;
assert.deepEqual(await publicNews({}, "de"), []);
assert.deepEqual(await news(), [], "empty catalogues must not produce sample posts");

function post(slug, date, status = "published", en = "") {
  db.prepare(`INSERT INTO blog_posts (id,slug,status,category,title_de,body_de,title_en,body_en,
    author_id,preview_token,created_at,updated_at,published_at)
    VALUES (?,?,?,'notizen','Ein Einblick','secret-body','An inside look',?,
      'secret-author','secret-preview',1,2,?)`).run("secret-" + slug, slug, status, en, date);
}
post("entry", winter, "published", "x".repeat(3600));
post("de-only", winter - 1, "published", " \t\r\n\u00a0\u202f\ufeff");
post("unpublished", summer, "draft");
post("withdrawn", summer, "withdrawn");
post("not-yet", future);
post("no-date", null);
post("empty", summer);
db.exec("UPDATE blog_posts SET body_de='   ' WHERE slug='empty'");

function sound(id, kind, date, files, state = "live") {
  const meta = { title: id === "mix" ? "Dawn" : "Birds & <bells>", bpm: 105, info: "secret-notes" };
  db.prepare(`INSERT INTO studio_items (id,kind,state,meta,files,bytes,updated_at,published_at)
    VALUES (?,?,?,?,?,1000,1,?)`).run(id, kind, state, JSON.stringify(meta), JSON.stringify(files), date);
}
const file = { bytes: PART, parts: ["secret-part"], object: "secret-object", filename: "stem.wav" };
sound("mix", "track", summer, [file, { ...file, bytes: 3 * PART, kept: PART }]);
sound("birds", "loop", summer - 1, [file]);
sound("incomplete", "track", summer, [file, { ...file, bytes: PART + 1 }]);
sound("project", "project", summer, [file], "draft");
sound("draft", "track", summer, [file], "draft");
sound("gone", "loop", summer, [file], "deleting");
assert.deepEqual((await releases(env)).map(r => r.id), ["mix", "birds"]);
sound("scheduled", "track", future, [file]);

db.exec(`INSERT INTO writing_series (id,slug,title_de,title_en,status,updated_at) VALUES
  (1,'reise','Meine Reise','My journey','live',1),(2,'hidden','secret-series',NULL,'draft',2)`);
function story(slug, series, chapter, date, status = "live") {
  db.prepare(`INSERT INTO writing_items (slug,kind,series_id,chapter,status,published_at,updated_at,
    title_de,title_en,body_de,body_en) VALUES (?,?,?,?,?,?,1,'Anfang','Beginning','secret-text',?)`)
    .run(slug, chapter ? "story" : "short", series, chapter, status, date, chapter ? "secret-translation" : null);
}
story("chapter-one", 1, 1, summer - 2);
story("standalone", null, null, summer - 3);
story("archived", 1, 2, summer, "archived");
story("unfinished", 1, 3, summer, "draft");
story("hidden", 2, 1, summer);
story("orphaned", 99, 1, summer);
story("not-live-yet", 1, 4, future);

const en = await news("en"), de = await news();
const ids = items => items.map(e => e.id);
assert.deepEqual(ids(en), ["music-mix", "music-birds", "stories-chapter-one", "stories-standalone", "blog-entry", "blog-de-only"]);
assert.deepEqual(ids(de), ids(en));
assert.deepEqual(en[0], { day: "2025-06-22", area: "music", title: "Dawn", text: "Track · 105 BPM",
  href: "/en/music?track=mix", id: "music-mix", published_at: summer });
assert.deepEqual(en[2], { day: "2025-06-22", area: "stories", title: "Beginning", text: "My journey · Chapter 1",
  href: "/en/writing/reise/1", id: "stories-chapter-one", published_at: summer - 2 });
assert.deepEqual(en[4], { day: "2025-01-15", area: "blog", title: "An inside look", text: "3 min read",
  href: "/en/blog/entry", id: "blog-entry", published_at: winter });
assert.equal(en[5].title, "Ein Einblick");
assert.match(en[5].text, /in German/);
assert.equal(de[2].text, "Meine Reise · Kapitel 1");
assert.equal(de[4].text, "1 Min. Lesezeit");
assert.deepEqual(de.map(e => e.href), ["/music?track=mix", "/music?loop=birds", "/writing/reise/1",
  "/writing/standalone", "/blog/entry", "/blog/de-only"]);
assert.ok(en.every((e, i) => e.href === "/en" + de[i].href));
assert.doesNotMatch(JSON.stringify([en, de]), /secret-/);
assert.deepEqual(ids(await publicNews({ DB }, "de")), ids(de).slice(2), "no Studio binding means no playable links");
for (const [lang, items] of [["en", en], ["de", de]]) {
  const page = changelog(lang, new Date(), [], items);
  const feed = changelogFeed(lang, new Date(), [], items);
  assert.deepEqual(checkWellFormed(feed).errors, []);
  for (const e of items) {
    assert.ok(page.includes('href="' + e.href + '"'), e.href);
    assert.ok(feed.includes("<link>https://nwebnotfound.dev" + e.href + "</link>"), e.href);
    assert.ok(feed.includes("changelog:" + e.id + "</guid>"), e.id);
  }
  for (const body of [page, feed]) {
    assert.match(body, /Birds &amp; &lt;bells&gt;/);
    assert.doesNotMatch(body, /secret-|\/blog\/unpublished|track=incomplete|writing\/hidden/);
  }
}

db.exec(`UPDATE blog_posts SET status='withdrawn' WHERE slug='entry';
  UPDATE studio_items SET state='draft' WHERE id='birds';
  UPDATE writing_series SET status='draft' WHERE id=1;`);
const visible = await news();
assert.deepEqual(ids(visible), ["music-mix", "stories-standalone", "blog-de-only"], "immediate withdrawal");
for (const render of [changelog, changelogFeed]) {
  assert.doesNotMatch(render("de", new Date(), [], visible), /\/blog\/entry|loop=birds|writing\/reise/);
}
db.exec("UPDATE studio_items SET files='malformed' WHERE id='incomplete'");
assert.deepEqual(await news(), visible, "invalid file manifests cannot enter the feed");
db.exec("DROP TABLE writing_series");
assert.deepEqual(ids(await news()), ["music-mix", "blog-de-only"]);
db.exec("DROP TABLE studio_items");
assert.deepEqual(ids(await news()), ["blog-de-only"]);
for (let i = 0; i < 50; i++) post("older-" + i, winter - 10 - i);
const archive = await news();
assert.equal(archive.length, 30);
assert.equal(archive[0].id, "blog-de-only");
assert.equal(archive.at(-1).id, "blog-older-28");
db.exec("DROP TABLE blog_posts");
assert.deepEqual(await news(), []);
db.exec("CREATE TABLE blog_posts (unexpected INTEGER)");
await assert.rejects(news, /no such column/, "only absent tables are optional");
db.close();
console.log("public-news-test ok");

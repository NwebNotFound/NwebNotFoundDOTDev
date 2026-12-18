// Runs directly and from scripts/e2e.mjs on an isolated, in-memory database.
import assert from "node:assert/strict";
import { makeD1 } from "./d1-sqlite.mjs";
import { publicNews } from "../src/public-news.js";
import { CARD_BOUND_FEED, cardBoundItems, cardBoundNews } from "../src/cardbound-news.js";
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
assert.deepEqual(en[0], { day: "2025-06-22", area: "music", title: "Dawn", text: "Track, 105 BPM",
  href: "/en/music?track=mix", id: "music-mix", published_at: summer });
assert.deepEqual(en[2], { day: "2025-06-22", area: "stories", title: "Beginning", text: "My journey, Chapter 1",
  href: "/en/writing/reise/1", id: "stories-chapter-one", published_at: summer - 2 });
assert.deepEqual(en[4], { day: "2025-01-15", area: "blog", title: "An inside look", text: "3 min read",
  href: "/en/blog/entry", id: "blog-entry", published_at: winter });
assert.equal(en[5].title, "Ein Einblick");
assert.match(en[5].text, /in German/);
assert.equal(de[2].text, "Meine Reise, Kapitel 1");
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

// T-97: a blog item carries the author's summary (in the language shown) and the cover for feed readers, never the body
db.exec("UPDATE blog_posts SET summary_de='Kurz gesagt.', summary_en='In short.' WHERE slug='entry'");
db.prepare("INSERT INTO blog_covers (post_id, cover_key, alt, width, height, jpeg) VALUES (?,?,?,?,?,?)").run("secret-entry", "k1", "Ein Foto", 1200, 800, Buffer.from([1, 2, 3]));
{
  const [en1, de1] = [await news("en"), await news()].map(list => list.find(e => e.id === "blog-entry"));
  assert.equal(en1.summary, "In short."); assert.equal(de1.summary, "Kurz gesagt.");
  assert.deepEqual(de1.photo, { path: "/api/blog/cover/entry?v=k1", width: 1200, height: 800, alt: "Ein Foto" });
  assert.ok(!("summary" in (await news()).find(e => e.id === "blog-de-only")), "no empty summary");
  const feed = changelogFeed("en", new Date(), [], await news("en"));
  assert.ok(feed.includes("<description>In short.</description>") && feed.includes("/api/blog/cover/entry?v=k1") && !/secret-/.test(feed));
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
db.exec("DROP TABLE blog_covers");
assert.deepEqual(await news(), archive, "a database without blog_covers still lists the posts");
db.exec("DROP TABLE blog_posts");
assert.deepEqual(await news(), []);
db.exec("CREATE TABLE blog_posts (unexpected INTEGER)");
await assert.rejects(news, /no such column/, "only absent tables are optional");
db.close();

// Keep this test offline. The game's channel escapes the first paragraph
// and its call to action as HTML inside an RSS description.
const channel = body => `<rss version="2.0"><channel>${body}</channel></rss>`;
const gameItem = (slug, time = winter, title = "Rox &amp; Amic") => `<item>
  <title>${title}</title>
  <link>https://cardbound.nwebnotfound.dev/updates/${slug}</link>
  <guid isPermaLink="false">cardbound:updates:${slug}</guid>
  <pubDate>${new Date(time).toUTCString()}</pubDate>
  <description>&lt;p&gt;A &amp;amp; B&#x2019;s story.&lt;/p&gt;&lt;p&gt;Ignored link&lt;/p&gt;</description>
</item>`;
const body = channel(gameItem("old", winter - 1000) + gameItem("one") + gameItem("two") +
  gameItem("one") + gameItem("future", future) + gameItem("undated", 0) +
  gameItem("preview?token=hidden") + gameItem("draft").replace("</item>", "<status>draft</status></item>") +
  gameItem("foreign").replace("cardbound.nwebnotfound.dev", "bad.example") +
  gameItem("mismatch").replace("updates:mismatch", "updates:other"));
const games = cardBoundItems(body);
assert.deepEqual(ids(games), ["cardbound:updates:one", "cardbound:updates:two", "cardbound:updates:old"]);
assert.equal(games[0].day, "2025-01-15");
assert.equal(games[0].text, "A & B’s story.");
assert.equal(games[0].title, "Rox & Amic");
assert.equal(cardBoundItems(channel(Array.from({length:36}, (_,i) => gameItem("card-"+i)).join(""))).length, 30);
assert.deepEqual(cardBoundItems(body.slice(0,-6)), []);
assert.deepEqual(cardBoundItems("<!DOCTYPE rss>" + body), []);
assert.deepEqual(cardBoundItems(channel(gameItem("one","bad-date"))), []);
assert.equal(cardBoundItems(channel(gameItem("one").replace("A &amp;amp; B", "&amp;lt;img src=x&amp;gt;")))[0].text, "");
{ // Covers: only the game's own content-addressed PNGs may become images.
  const file = "https://cardbound.nwebnotfound.dev/updates/covers/" + "a1".repeat(32) + ".png";
  const parse = url => cardBoundItems(channel(gameItem("one").replace("</item>", `<media:thumbnail url="${url}" width="96" height="80"/></item>`)))[0];
  assert.equal(parse(file).cover, file);
  for (const bad of ["https://bad.example/a.png", file.replace("https:", "http:"), file.replace(".png", ".svg"), file + "?x=1", "javascript:alert(1)"])
    assert.ok(!("cover" in parse(bad)), bad);
}
for (const lang of ["de", "en"]) {
  const rows = [...games, { ...games[0], href:"https://bad.example" }];
  const page = changelog(lang, new Date(), [], rows);
  const feed = changelogFeed(lang, new Date(), [], rows);
  assert.deepEqual(checkWellFormed(feed).errors, []);
  assert.ok(page.includes('data-clf="cardbound" data-count="3"'));
  assert.ok(page.includes(`data-sub="cardbound" href="${CARD_BOUND_FEED}"`));
  assert.ok(!changelog(lang, new Date(), []).includes('data-clf="cardbound"'));
  for (const e of games) {
    assert.ok(page.includes(`href="${e.href}"`));
    assert.ok(feed.includes(`<link>${e.href}</link>`));
    assert.equal(feed.split(`>${e.id}</guid>`).length, 2);
  }
  for (const source of [page, feed]) {
    assert.doesNotMatch(source, /bad\.example|Ignored link|token=hidden|updates\/draft|updates\/future/);
    assert.match(source, /Rox &amp; Amic/);
  }
}
const gameResponse = xml => new Response(xml, {headers:{"content-type":"application/rss+xml; charset=utf-8"}});
let cached = null, calls = 0;
const cache = { match:async () => cached?.clone(), put:async (_, res) => { cached = res; } };
const fetcher = async (url, opts) => {
  calls++;
  assert.equal(url, CARD_BOUND_FEED);
  assert.deepEqual(opts.headers, {accept:"application/rss+xml"});
  assert.equal(opts.redirect, "manual");
  return gameResponse(body);
};
assert.deepEqual(await cardBoundNews(cache, fetcher), games);
assert.match(cached.headers.get("cache-control"), /max-age=120/);
assert.deepEqual(await cardBoundNews(cache, fetcher), games);
assert.equal(calls, 1);
cached = null;
assert.deepEqual(await cardBoundNews(cache, async () => gameResponse(channel(""))), [], "withdrawals clear the game list");
assert.match(cached.headers.get("cache-control"), /max-age=20/);
for (const failure of [async () => { throw Error("offline"); }, async () => new Response(body, {status:503}),
  async () => new Response(body, {status:302, headers:{"content-type":"application/rss+xml",location:"https://example.org/"}}),
  async () => new Response(body), async () => gameResponse(channel(" ".repeat(270000) + gameItem("too-big")))]) {
  assert.deepEqual(await cardBoundNews(null, failure), []);
}
const broken = async () => { throw Error("cache unavailable"); };
assert.deepEqual(await cardBoundNews({ match:broken, put:broken }, fetcher), games);
console.log("public-news-test ok");

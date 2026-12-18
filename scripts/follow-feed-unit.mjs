// Followed-sources feed (/chirp/feed.xml?f=, /chirp/atom.xml?f=): canonical parameter, the other feeds' GUIDs and dates, RSS and Atom.
import assert from "node:assert/strict";
import { changelogFeed, followParam, FEED_URL, FOLLOW_AREAS, NEWS_TOPICS } from "../src/nwebos-apps.js";
import { checkWellFormed } from "./xml-check.mjs";

// the parameter: sorted, no repeats, only sources of the timeline (the guestbook has no feed)
assert.deepEqual(followParam("music,blog,music"), ["blog", "music"]);
assert.deepEqual(followParam(FOLLOW_AREAS.slice().reverse().join(",")), FOLLOW_AREAS);
for (const bad of [null, undefined, "", ",", "blog,", ",blog", "guestbook", "blog,guestbook", "Blog", "blog music", "constructor", "__proto__", "x".repeat(200)]) assert.equal(followParam(bad), null, String(bad));
assert.ok(!FOLLOW_AREAS.includes("guestbook"));
assert.equal(FEED_URL.follow("de", ["blog", "music"]), "/chirp/feed.xml?f=blog,music");
assert.equal(FEED_URL.follow("en", ["blog"], true), "/en/chirp/atom.xml?f=blog");

const now = new Date("2026-12-16T12:00:00Z");
const row = (id, area, i = 0) => ({ id, day: "2026-12-15", area, title_de: `${area} <&> ${i}`, title_en: `${area} <&> ${i} en`, text_de: "Text & mehr", text_en: "Text & more", change_type: "new", pr_url: null });
const rows = [...Array.from({ length: 35 }, (_, i) => row(i + 1, "website", i)), row(90, "pixelwall"), row(91, "server")];
const extra = [
  ...Array.from({ length: 3 }, (_, i) => ({ day: "2026-12-16", area: "music", title: `Track ${i}`, text: "Track", href: `/en/music?track=t${i}`, id: `music:t${i}`, published_at: now.getTime() - i })),
  { day: "2026-12-16", area: "blog", title: "Post", text: "Ein Post", href: "/blog/post", id: "blog-post", published_at: now.getTime() - 5 },
];
const items = xml => xml.split("<item>").slice(1);
const entries = xml => xml.split("<entry>").slice(1);
const field = (item, name) => new RegExp(`<${name}[^>]*>([^<]*)</${name}>`).exec(item)?.[1];

for (const lang of ["de", "en"]) {
  const all = new Map(items(changelogFeed(lang, now, rows, extra)).map(i => [field(i, "title"), i]));
  const own = FEED_URL.follow(lang, ["music", "pixelwall"]), self = "https://nwebnotfound.dev" + own;
  const xml = changelogFeed(lang, now, rows, extra, ["music", "pixelwall"]), list = items(xml);
  assert.ok(checkWellFormed(xml).ok, JSON.stringify(checkWellFormed(xml)));
  assert.ok(xml.includes(`<atom:link href="${self}" rel="self" type="application/rss+xml"/>`));
  const channel = xml.split("<item>")[0];
  for (const name of ["title", "link", "description", "language"]) assert.ok(field(channel, name), `channel ${name}`);
  assert.equal(field(channel, "title"), (lang === "de" ? "Dein Feed: Musik, Pixelwand" : "Your feed: Music, Pixel Wall") + " – NwebNotFound");
  assert.equal(list.length, 4, "three tracks and the pixel wall note, nothing else");
  // the same entries as the combined and the topic feeds: same GUID, same date
  const topic = new Map(items(changelogFeed(lang, now, rows, extra, "pixelwall")).map(i => [field(i, "title"), i]));
  for (const item of list) {
    const t = field(item, "title");
    for (const other of [all.get(t), topic.get(t)]) if (other) { assert.equal(field(item, "guid"), field(other, "guid")); assert.equal(field(item, "pubDate"), field(other, "pubDate")); assert.equal(field(item, "link"), field(other, "link")); }
  }
  assert.ok(list.some(i => topic.has(field(i, "title"))), "a topic entry is in it");
  // one source is the topic feed's rows; everything is the combined timeline, capped at 30
  const one = items(changelogFeed(lang, now, rows, extra, ["pixelwall"]));
  assert.deepEqual(one.map(i => field(i, "guid")), [...topic.values()].map(i => field(i, "guid")));
  assert.equal(items(changelogFeed(lang, now, rows, extra, FOLLOW_AREAS)).length, 30);
  // no source followed that has entries: a valid empty feed
  assert.equal(items(changelogFeed(lang, now, [], [], ["cardbound"])).length, 0);
  assert.ok(checkWellFormed(changelogFeed(lang, now, [], [], ["cardbound"])).ok);

  // Atom: same entries, well-formed, ids from the RSS GUIDs
  const a = changelogFeed(lang, now, rows, extra, ["music", "pixelwall"], "atom"), aself = "https://nwebnotfound.dev" + FEED_URL.follow(lang, ["music", "pixelwall"], true);
  assert.ok(checkWellFormed(a).ok, JSON.stringify(checkWellFormed(a)));
  assert.ok(a.includes(`<link rel="self" type="application/atom+xml" href="${aself}"/>`) && a.includes(`<id>${aself}</id>`));
  const es = entries(a);
  assert.equal(es.length, list.length);
  es.forEach((e, i) => {
    assert.equal(field(e, "title"), field(list[i], "title"));
    assert.equal(field(e, "id"), field(list[i], "guid"), "Atom id = RSS GUID");
    assert.equal(new Date(field(e, "published")).getTime(), new Date(field(list[i], "pubDate")).getTime());
    assert.match(field(e, "updated"), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    // the same link, author and excerpt as the RSS item, plus an HTML body
    assert.equal(/<link rel="alternate" type="text\/html" href="([^"]+)"\/>/.exec(e)[1], field(list[i], "link"));
    assert.equal(field(e, "name"), field(list[i], "dc:creator"));
    assert.equal(field(e, "summary"), field(list[i], "description"));
    assert.ok(/<content type="html">&lt;figure&gt;&lt;img [^<]*&lt;\/figure&gt;&lt;p&gt;/.test(e) && e.includes("<media:thumbnail"));
  });
  assert.match(field(a.split("<entry>")[0], "updated"), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.ok(checkWellFormed(changelogFeed(lang, now, [], [], ["cardbound"], "atom")).ok);
}
// the existing feeds did not change
assert.ok(Object.keys(NEWS_TOPICS).length === 3);
console.log("follow-feed-unit ok");

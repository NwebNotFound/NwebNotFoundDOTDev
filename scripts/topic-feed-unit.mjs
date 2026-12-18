// Topic feeds (/changelog/<topic>/feed.xml): valid RSS 2.0, one source each, the combined feed's GUIDs.
import assert from "node:assert/strict";
import { changelogFeed, FEED_URL, NEWS_TOPICS } from "../src/nwebos-apps.js";
import { checkWellFormed } from "./xml-check.mjs";

const now = new Date("2026-12-16T12:00:00Z");
const row = (id, area, i = 0) => ({ id, day: "2026-12-15", area, title_de: `${area} <&> ${i}`, title_en: `${area} <&> ${i} en`, text_de: "Text & mehr", text_en: "Text & more", change_type: "new", pr_url: null });
// 35 website notes first: they fill the combined feed, so a topic must not be cut off by another source.
const rows = [...Array.from({ length: 35 }, (_, i) => row(i + 1, "website", i)), row(90, "pixelwall"), row(91, "server")];
const extra = Array.from({ length: 3 }, (_, i) => ({ day: "2026-12-16", area: "music", title: `Track ${i}`, text: "Track", href: `/en/music?track=t${i}`, id: `music:t${i}`, published_at: now.getTime() - i }));
const items = xml => xml.split("<item>").slice(1);
const field = (item, name) => new RegExp(`<${name}[^>]*>([^<]*)</${name}>`).exec(item)?.[1];

for (const lang of ["de", "en"]) {
  const all = new Map(items(changelogFeed(lang, now, rows, extra)).map(i => [field(i, "title"), field(i, "guid")]));
  for (const [topic, { title, area }] of Object.entries(NEWS_TOPICS)) {
    const xml = changelogFeed(lang, now, rows, extra, topic), list = items(xml), self = "https://nwebnotfound.dev" + FEED_URL.topic(lang, topic);
    const check = checkWellFormed(xml);
    assert.ok(check.ok, `${self}: ${JSON.stringify(check)}`);
    assert.ok(xml.includes(`<atom:link href="${self}" rel="self" type="application/rss+xml"/>`), self);
    // RSS 2.0 requires title, link and description on the channel.
    const channel = xml.split("<item>")[0];
    for (const name of ["title", "link", "description", "language"]) assert.ok(field(channel, name), `${self} channel ${name}`);
    assert.equal(field(channel, "title"), `${title[lang === "de" ? 0 : 1]} – NwebNotFound`);
    assert.equal(list.length, { music: 3, pixelwall: 1, website: 30 }[area], self);
    const guids = list.map(i => field(i, "guid"));
    assert.equal(new Set(guids).size, guids.length, "unique GUIDs");
    for (const item of list) {
      assert.ok(field(item, "title") && /^https:\/\/nwebnotfound\.dev\//.test(field(item, "link")), self);
      assert.equal(new Date(field(item, "pubDate")).toUTCString(), field(item, "pubDate"), "RFC 822 date");
      const same = all.get(field(item, "title"));
      if (same) assert.equal(field(item, "guid"), same, "the same entry keeps its GUID across feeds");
      // 18 Dec: a release note opens its own article, a track its own page; every item names its source and has a picture.
      const release = /^changelog:release-(\d+)$/.exec(field(item, "guid"));
      if (release) assert.equal(field(item, "link"), `https://nwebnotfound.dev${lang === "en" ? "/en" : ""}/chirp/post/release-${release[1]}`, self);
      else assert.match(field(item, "link"), /\/music\?track=/, self);
      assert.ok(field(item, "dc:creator") && item.includes("<content:encoded>") && item.includes("<media:thumbnail"), self);
    }
  }
  assert.equal(changelogFeed(lang, now, rows, extra, "guestbook"), changelogFeed(lang, now, rows, extra), "an unknown topic is the combined feed, never an error");
}
console.log("topic-feed-unit ok");

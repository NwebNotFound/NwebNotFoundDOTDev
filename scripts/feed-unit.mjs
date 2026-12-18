#!/usr/bin/env node
// Unit-Tests für die Feeds (Phase 3b, docs/creative-hub-plan.md §8 "Feeds"): Wohlgeformtheit,
// XML-Escapes und CDATA, Datumsformate, stabile GUIDs, draft/archived-Ausschluss, Auszug-Länge,
// Determinismus, ETag/304-Vergleich und Routen-Auflösung.
// Läuft allein (`node scripts/feed-unit.mjs`) und wird von scripts/e2e.mjs importiert, damit die CI
// (die nur e2e ausführt) sie mitnimmt.
import assert from "node:assert/strict";
import { analyze, toIndex } from "../src/content.js";
import { renderMarkdown } from "../src/markdown.js";
import {
  buildFeeds,
  cdata,
  feedEtag,
  feedFor,
  feedItems,
  feedLang,
  feedPaths,
  itemHtml,
  itemSummary,
  matchesEtag,
  permalinkOf,
  renderFeed,
  rfc822,
  rfc822Time,
  rfc3339,
  xmlEscape,
} from "../src/feed.js";
import { makeT } from "../src/i18n/index.js";
import { checkWellFormed } from "./xml-check.mjs";

const SITE = "nwebnotfound.dev";
const feedsOf = (writing, series = []) => buildFeeds({ writing, series, site: SITE, t: makeT });
const feedAt = (feeds, path) => {
  const feed = feedFor(feeds, path);
  assert.ok(feed, `no feed at ${path} (have: ${feeds.map((f) => f.path).join(", ")})`);
  return feed;
};

const mk = (o) => ({
  file: `${o.slug}.md`,
  title: o.title || o.slug,
  slug: o.slug,
  kind: o.kind || "blog",
  date: o.date,
  updated: o.updated || null,
  tags: o.tags || [],
  draft: !!o.draft,
  archived: !!o.archived,
  lang: o.lang || "de",
  summary: o.summary || null,
  cover: null,
  series: o.series || null,
  seriesTitle: o.seriesTitle || null,
  chapter: o.chapter || null,
  wordCount: 1,
  readingMinutes: 1,
  body: o.body || "text",
  html: o.html || `<p>${o.body || "text"}</p>`,
});

/* ---- 1. the checker itself (a test that cannot fail is worth nothing) --------------------------- */
assert.deepEqual(checkWellFormed("<a><b/></a>"), { ok: true, errors: [] });
assert.deepEqual(checkWellFormed('<?xml version="1.0"?>\n<rss><item><![CDATA[<p>a &amp; b c</p>]]></item></rss>').ok, true, "CDATA is not markup");
assert.equal(checkWellFormed("<a><b></a></b>").ok, false, "mismatched tags are caught");
assert.equal(checkWellFormed("<a>x & y</a>").ok, false, "a bare ampersand is caught");
assert.equal(checkWellFormed("<a>]]></a>").ok, false, "a stray ]]> is caught");
assert.equal(checkWellFormed('<a x=1></a>').ok, false, "an unquoted attribute is caught");
assert.equal(checkWellFormed("<a/><b/>").ok, false, "two root elements are caught");
assert.equal(checkWellFormed("<a>").ok, false, "an unclosed element is caught");
assert.equal(checkWellFormed("<a><!-- x --></a>").ok, true, "comments are allowed");

/* ---- 2. escaping and CDATA --------------------------------------------------------------------- */
assert.equal(xmlEscape(`A & B <c> "d" 'e'`), "A &amp; B &lt;c&gt; &quot;d&quot; &apos;e&apos;");
assert.equal(xmlEscape("a ]]> b"), "a ]]&gt; b", "]]> is escaped in text, so it can never end a section");
assert.equal(cdata("plain"), "<![CDATA[plain]]>");
assert.equal(cdata("a ]]> b"), "<![CDATA[a ]]]]><![CDATA[> b]]>", "]]> inside CDATA is split");

/* ---- 3. dates ---------------------------------------------------------------------------------- */
assert.equal(rfc822("2026-11-03"), "Tue, 03 Nov 2026 00:00:00 GMT");
assert.equal(rfc822("2024-02-29"), "Thu, 29 Feb 2024 00:00:00 GMT", "leap day");
assert.equal(rfc822("2026-02-30"), null, "a day that does not exist has no RFC 822 form");
assert.equal(rfc822(""), null);
assert.equal(rfc822Time(1797197305870), "Sun, 13 Dec 2026 21:28:25 GMT", "a moment in ms, with the time of day");
for (const bad of [null, undefined, 0, -1, NaN, "", "abc", Infinity, 1e20]) assert.equal(rfc822Time(bad), null, `no usable time: ${bad}`);
assert.equal(rfc3339("2026-11-03"), "2026-11-03T00:00:00Z");
assert.equal(rfc3339("2026-13-01"), null);

/* ---- 4. selection: drafts out, archived out, newest first, capped ------------------------------ */
{
  const writing = [
    mk({ slug: "draft", date: "2026-11-09", draft: true }),
    mk({ slug: "archived", date: "2026-11-08", archived: true }),
    mk({ slug: "blog-de", date: "2026-11-07", tags: ["kaffee"] }),
    mk({ slug: "blog-en", date: "2026-11-06", lang: "en" }),
    mk({ slug: "chapter-1", kind: "story", series: "serie", seriesTitle: "Die Serie", chapter: 1, date: "2026-11-05" }),
    mk({ slug: "chapter-2", kind: "story", series: "serie", chapter: 2, date: "2026-11-04" }),
  ];
  assert.deepEqual(feedItems(writing).map((w) => w.slug), ["blog-de", "blog-en", "chapter-1", "chapter-2"], "drafts and archived never enter a feed");
  assert.deepEqual(feedItems(writing, { type: "kind", kind: "story" }).map((w) => w.slug), ["chapter-1", "chapter-2"]);
  assert.deepEqual(feedItems(writing, { type: "series", series: "serie" }).map((w) => w.slug), ["chapter-1", "chapter-2"]);
  assert.equal(feedLang(writing), "de", "the majority language wins (3 de, 1 en)");
  assert.equal(feedLang([mk({ slug: "a", lang: "en", date: "2026-01-02" }), mk({ slug: "b", lang: "de", date: "2026-01-01" })]), "en", "a tie goes to the newest entry");
  assert.equal(feedLang([]), "de", "an empty feed falls back to German");
  const many = Array.from({ length: 35 }, (_, i) => mk({ slug: `p${String(i).padStart(2, "0")}`, date: `2026-01-${String((i % 28) + 1).padStart(2, "0")}` }));
  assert.equal(feedItems(many).length, 30, "at most 30 entries");
}

/* ---- 5. the feeds of an index ------------------------------------------------------------------ */
{
  const writing = [
    mk({ slug: "draft", date: "2026-11-09", draft: true, title: "DRAFT TITLE" }),
    mk({ slug: "archived", date: "2026-11-08", archived: true, title: "ARCHIVED TITLE" }),
    mk({ slug: "blog-one", date: "2026-11-07", tags: ["kaffee", "test"], title: `Kaffee & Kuchen <toll> "x"`, html: "<p>Volltext mit ]]> und &amp; Zeichen.</p>" }),
    mk({ slug: "blog-two", date: "2026-11-06", lang: "en", title: "English post" }),
    mk({ slug: "blog-three", date: "2026-11-05", lang: "en", title: "Second English post" }),
    mk({ slug: "chapter-1", kind: "story", series: "serie", seriesTitle: "Die Serie", chapter: 1, date: "2026-11-04", summary: "Kapitel eins kurz." }),
    mk({ slug: "chapter-2", kind: "story", series: "serie", chapter: 2, date: "2026-11-03", body: "wort ".repeat(120) }),
  ];
  const series = [{ slug: "serie", title: "Die Serie", chapters: ["chapter-1", "chapter-2"], count: 2 }];
  const feeds = feedsOf(writing, series);

  assert.deepEqual(
    feeds.map((f) => f.path),
    [
      "/writing/atom.xml",
      "/writing/blog/atom.xml",
      "/writing/blog/feed.xml",
      "/writing/feed.xml",
      "/writing/series/serie/atom.xml",
      "/writing/series/serie/feed.xml",
      "/writing/stories/atom.xml",
      "/writing/stories/feed.xml",
    ],
    "every scope has an RSS and an Atom feed (sorted by path)",
  );
  assert.ok(feeds.every((f) => f.path.startsWith("/writing/")), "writing is the only section with feeds");

  for (const feed of feeds) {
    const check = checkWellFormed(feed.xml);
    assert.deepEqual(check.errors, [], `${feed.path} is well-formed`);
    assert.ok(feed.xml.startsWith('<?xml version="1.0" encoding="utf-8"?>'), `${feed.path} starts with the XML declaration`);
    assert.equal(feed.count > 0, true, `${feed.path} has entries`);
    assert.ok(feed.etag.startsWith('"') && feed.etag.endsWith('"'), `${feed.path} has a quoted ETag`);
    assert.ok(feed.lastModified, `${feed.path} has a Last-Modified from the newest entry`);
    assert.ok(!feed.xml.includes("DRAFT TITLE") && !feed.xml.includes("ARCHIVED TITLE"), `${feed.path} contains no draft and no archived item`);
  }

  const all = feedAt(feeds, "/writing/feed.xml");
  assert.equal(all.format, "rss");
  assert.equal(all.lang, "de", "3 German entries against 2 English ones");
  assert.equal(all.count, 5);
  assert.ok(all.xml.includes('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">'), "RSS 2.0 with the Atom self-link namespace");
  assert.ok(all.xml.includes('<atom:link href="https://nwebnotfound.dev/writing/feed.xml" rel="self" type="application/rss+xml"/>'), "RSS carries its own URL");
  assert.ok(all.xml.includes("<language>de</language>"), "RSS carries the content language");
  assert.equal(all.lastModified, "Sat, 07 Nov 2026 00:00:00 GMT", "Last-Modified comes from the newest entry, not from the clock");
  assert.ok(all.xml.includes("<lastBuildDate>Sat, 07 Nov 2026 00:00:00 GMT</lastBuildDate>"), "lastBuildDate comes from the newest entry");

  // stable GUIDs: the permalink at the language the text was written in
  assert.ok(all.xml.includes('<guid isPermaLink="true">https://nwebnotfound.dev/de/writing/blog-one</guid>'), "the GUID is the permalink");
  assert.ok(all.xml.includes('<link>https://nwebnotfound.dev/en/writing/blog-two</link>'), "an English post links to its English URL");
  assert.equal(permalinkOf(SITE, writing[2]), "https://nwebnotfound.dev/de/writing/blog-one");

  // titles are escaped, a `]]>` in a title cannot end a section
  assert.ok(all.xml.includes("<title>Kaffee &amp; Kuchen &lt;toll&gt; &quot;x&quot;</title>"), "the title is escaped");
  assert.ok(all.xml.includes("und &amp; Zeichen"), "the CDATA keeps the HTML entity as it is");

  // blog = full text in CDATA, story = excerpt plus link
  const blogItem = all.xml.slice(all.xml.indexOf("<item>"), all.xml.indexOf("</item>"));
  assert.ok(blogItem.includes("<description><![CDATA[<p>Volltext mit ]]]]><![CDATA[> und &amp; Zeichen.</p>]]></description>"), "a blog post carries its full text, `]]>` split inside CDATA");
  assert.ok(all.xml.includes("<category>kaffee</category>") && all.xml.includes("<category>test</category>"), "tags become categories");

  const stories = feedAt(feeds, "/writing/stories/feed.xml");
  assert.ok(stories.xml.includes("<description><![CDATA[<p>Kapitel eins kurz.</p><p><a href=\"https://nwebnotfound.dev/de/writing/chapter-1\">Weiterlesen</a></p>]]></description>"), "a story carries summary plus link");
  assert.ok(!stories.xml.includes("wort ".repeat(120)), "a story does not carry its full text");
  assert.ok(stories.xml.includes("\u2026</p>"), "a cut story excerpt ends with an ellipsis");

  const seriesAtom = feedAt(feeds, "/writing/series/serie/atom.xml");
  assert.equal(seriesAtom.format, "atom");
  assert.ok(seriesAtom.xml.includes('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="de">'), "Atom 1.0 with the content language");
  assert.ok(seriesAtom.xml.includes('<title>NwebNotFound – Serie: Die Serie</title>'), "the series feed is titled after the series");
  assert.ok(seriesAtom.xml.includes('<link rel="self" type="application/atom+xml" href="https://nwebnotfound.dev/writing/series/serie/atom.xml"/>'), "Atom carries its own URL");
  assert.ok(seriesAtom.xml.includes("<published>2026-11-04T00:00:00Z</published>") && seriesAtom.xml.includes("<updated>2026-11-04T00:00:00Z</updated>"), "RFC 3339 dates");
  assert.ok(seriesAtom.xml.indexOf("chapter-1") < seriesAtom.xml.indexOf("chapter-2"), "newest first");
  assert.ok(seriesAtom.xml.includes('<category term=""/>') === false, "no empty category");

  // the English-only feed is English end to end
  const blog = feedAt(feeds, "/writing/blog/atom.xml");
  assert.equal(blog.lang, "en", "the blog feed's language is the language of its content");
  assert.ok(blog.xml.includes('xml:lang="en"') && blog.xml.includes("New writing from nwebnotfound.dev"), "title and description follow the feed language");
  assert.ok(blog.xml.includes("und &amp;amp; Zeichen"), "Atom escapes the HTML, so a reader sees the same entity");

  // Atom `type="html"` content is escaped HTML, so an excerpt with markup stays text
  const storiesAtom = feedAt(feeds, "/writing/stories/atom.xml");
  assert.ok(storiesAtom.xml.includes('<content type="html">&lt;p&gt;Kapitel eins kurz.&lt;/p&gt;&lt;p&gt;&lt;a href=&quot;https://nwebnotfound.dev/de/writing/chapter-1&quot;&gt;Weiterlesen&lt;/a&gt;&lt;/p&gt;</content>'), "Atom content is escaped HTML");
  assert.ok(storiesAtom.xml.includes('<summary type="text">Kapitel eins kurz.</summary>'), "Atom carries a plain-text summary");

  // excerpt length: a story without a summary is cut at ~280 characters
  const long = mk({ slug: "long", kind: "story", series: "serie", chapter: 3, date: "2026-11-03", body: "wort ".repeat(200) });
  assert.ok(itemSummary(long).length <= 281, `the excerpt stays short (${itemSummary(long).length})`);
  assert.ok(itemSummary(long).endsWith("\u2026"), "a cut excerpt ends with an ellipsis");
  assert.ok(itemHtml(long, permalinkOf(SITE, long), "Weiterlesen").includes("Weiterlesen"));
  const blogItem2 = mk({ slug: "full", date: "2026-11-03", html: "<p>eins</p><p>zwei</p>" });
  assert.equal(itemHtml(blogItem2, permalinkOf(SITE, blogItem2), "Weiterlesen"), "<p>eins</p><p>zwei</p>", "a blog post keeps its full text");
}

/* ---- 6. determinism: two builds of the same content are byte-identical ------------------------- */
{
  const writing = [mk({ slug: "a", date: "2026-11-07" }), mk({ slug: "b", date: "2026-11-06", lang: "en" })];
  const first = feedsOf(writing);
  const second = feedsOf(writing);
  assert.equal(JSON.stringify(first), JSON.stringify(second), "no clock, no randomness: same content, same bytes");
  const changed = feedsOf([mk({ slug: "a", date: "2026-11-07" }), mk({ slug: "b", date: "2026-11-06", lang: "en", title: "Anders" })]);
  assert.notEqual(feedAt(changed, "/writing/feed.xml").etag, feedAt(first, "/writing/feed.xml").etag, "different content, different ETag");
}

/* ---- 7. an empty index still produces valid feeds --------------------------------------------- */
{
  const feeds = feedsOf([], []);
  assert.deepEqual(feeds.map((f) => f.path), ["/writing/atom.xml", "/writing/feed.xml"], "only the two main feeds exist without content");
  for (const feed of feeds) {
    assert.deepEqual(checkWellFormed(feed.xml).errors, [], `${feed.path} is valid XML with 0 entries`);
    assert.equal(feed.count, 0);
    assert.equal(feed.lastModified, null, "an empty feed has no Last-Modified");
    assert.ok(!feed.xml.includes("<item>") && !feed.xml.includes("<entry>"), "an empty feed has no entries");
  }
  const rss = feedAt(feeds, "/writing/feed.xml");
  const atom = feedAt(feeds, "/writing/atom.xml");
  assert.ok(rss.xml.includes("<lastBuildDate>Thu, 01 Jan 1970 00:00:00 GMT</lastBuildDate>"), "an empty RSS feed uses a fixed date, not the build time");
  assert.ok(atom.xml.includes("<updated>1970-01-01T00:00:00Z</updated>"), "an empty Atom feed uses a fixed date");
}

/* ---- 8. routes and validators ------------------------------------------------------------------ */
assert.deepEqual(feedPaths(), { rss: "/writing/feed.xml", atom: "/writing/atom.xml" });
assert.deepEqual(feedPaths({ type: "kind", kind: "story" }), { rss: "/writing/stories/feed.xml", atom: "/writing/stories/atom.xml" });
assert.deepEqual(feedPaths({ type: "kind", kind: "blog" }), { rss: "/writing/blog/feed.xml", atom: "/writing/blog/atom.xml" });
assert.deepEqual(feedPaths({ type: "series", series: "sommer" }), { rss: "/writing/series/sommer/feed.xml", atom: "/writing/series/sommer/atom.xml" });

{
  const feeds = feedsOf([mk({ slug: "a", date: "2026-11-07" })]);
  assert.equal(feedFor(feeds, "/writing/feed.xml").path, "/writing/feed.xml");
  assert.equal(feedFor(feeds, "/writing/feed.xml/").path, "/writing/feed.xml", "a trailing slash still resolves");
  assert.equal(feedFor(feeds, "/de/writing/feed.xml").path, "/writing/feed.xml", "the language prefix is ignored");
  assert.equal(feedFor(feeds, "/en/writing/atom.xml").path, "/writing/atom.xml");
  assert.equal(feedFor(feeds, "/writing/feed.xml?x=1"), null, "a query string is not part of the lookup");
  assert.equal(feedFor(feeds, "/writing/notes/feed.xml"), null);
  assert.equal(feedFor(feeds, "/writing/"), null);
  assert.equal(feedFor([], "/writing/feed.xml"), null);
}

{
  const etag = feedEtag("<rss/>");
  assert.equal(feedEtag("<rss/>"), etag, "the ETag is derived from the body only");
  assert.notEqual(feedEtag("<rss />"), etag);
  assert.ok(matchesEtag(etag, etag));
  assert.ok(matchesEtag(`W/${etag}`, etag), "a weak comparison still matches");
  assert.ok(matchesEtag(`"anderer", ${etag}`, etag), "a list is understood");
  assert.ok(matchesEtag("*", etag));
  assert.ok(!matchesEtag('"anderer"', etag));
  assert.ok(!matchesEtag(null, etag) && !matchesEtag("", etag), "no header, no 304");
  assert.ok(!matchesEtag(etag, null));
}

/* ---- 9. integration with the content index (drafts never reach a feed) ------------------------- */
{
  const text = (fm) => ({ file: `${fm.match(/slug: (\S+)/)[1]}.md`, text: `---\n${fm}\n---\n\nText.\n` });
  const { entries, errors } = analyze([
    text("title: Sichtbar\nslug: sichtbar\nkind: blog\ndate: 2026-11-07\nlang: de"),
    text("title: Entwurf\nslug: entwurf\nkind: blog\ndate: 2026-11-06\ndraft: true\nlang: de"),
  ]);
  assert.deepEqual(errors, []);
  const { writing } = toIndex(entries, renderMarkdown);
  const xml = feedAt(feedsOf(writing), "/writing/feed.xml").xml;
  assert.ok(xml.includes("Sichtbar") && !xml.includes("Entwurf"), "a draft that never entered the index cannot appear in a feed");
  assert.deepEqual(checkWellFormed(xml).errors, [], "a feed built from the real content pipeline is well-formed");
}

/* ---- 10. renderFeed is pure and format-aware --------------------------------------------------- */
{
  const options = { items: [], site: SITE, selfPath: "/writing/feed.xml", title: "T", desc: "D", lang: "de", readMore: "Weiterlesen" };
  assert.equal(renderFeed({ ...options, format: "rss" }), renderFeed({ ...options, format: "rss" }));
  assert.ok(renderFeed({ ...options, format: "atom" }).includes("<feed xmlns"));
  assert.ok(renderFeed({ ...options, format: "rss" }).includes("<rss version"));
}

/* ---- 11. News feeds (changelogFeed): readable items, unchanged identity (18 Dec) --------------------- */
// Nils read the What's New feed in Feeeed: an item opened the whole Chirp timeline (groups, visitor posts). Items now link to
// one article each and carry a picture, the source and a small HTML body. GUIDs, Atom ids, dates and titles must not move.
{
  const fs = await import("node:fs");
  const crypto = await import("node:crypto");
  const { changelogFeed, newsArticle, newsArticlePath, NEWS_TOPICS, FOLLOW_AREAS, NEWS_CARD } = await import("../src/nwebos-apps.js");
  const { SHARE_BYTES } = await import("../src/share.js");
  const { CHANGELOG_MD } = await import("../src/generated/changelog.js");
  const { NOW, ROWS, EXTRA } = await import("./fixtures/feed-identity-input.mjs");
  const snap = JSON.parse(fs.readFileSync(new URL("./fixtures/feed-identity.json", import.meta.url), "utf8"));
  const pick = (xml, atom) => xml.split(atom ? "<entry>" : "<item>").slice(1).map(i => {
    const f = n => new RegExp(`<${n}[^>]*>([^<]*)</${n}>`).exec(i)?.[1];
    return atom ? [f("title"), f("id"), f("published"), f("updated")] : [f("title"), f("guid"), f("pubDate")];
  });
  // The snapshot (fixtures/feed-identity.json) was taken from the renderer before this change. The Minecraft changelog
  // mirror is part of every feed; when its text changes the lists may grow, but no entry may get another id, date or title.
  const sameMirror = crypto.createHash("sha256").update(CHANGELOG_MD).digest("hex") === snap.md;
  let compared = 0;
  for (const lang of ["de", "en"]) for (const [name, rows] of [["d1", ROWS], ["fallback", null]]) {
    const variants = { all: "", ...Object.fromEntries(Object.keys(NEWS_TOPICS).map(k => [k, k])), follow: FOLLOW_AREAS, followSome: ["pixelwall", "server", "website"] };
    for (const [v, topic] of Object.entries(variants)) for (const atom of Array.isArray(topic) ? [false, true] : [false]) {
      const key = `${lang}/${name}/${v}/${atom ? "atom" : "rss"}`, xml = changelogFeed(lang, NOW, rows, EXTRA, topic, atom ? "atom" : "rss");
      assert.deepEqual(checkWellFormed(xml).errors, [], key + " is well-formed");
      const now = pick(xml, atom), before = snap.feeds[key];
      if (sameMirror) assert.deepEqual(now, before, key + ": ids, dates and titles unchanged");
      else { const byId = new Map(before.map(r => [r[1], r])); for (const r of now) if (byId.has(r[1])) assert.deepEqual(r, byId.get(r[1]), key + " " + r[1]); }
      compared += now.length;
    }
  }
  assert.ok(compared > 500, "the snapshot covers every variant");

  for (const lang of ["de", "en"]) {
    const xml = changelogFeed(lang, NOW, ROWS, EXTRA), items = xml.split("<item>").slice(1);
    const f = (i, n) => new RegExp(`<${n}[^>]*>([^<]*)</${n}>`).exec(i)?.[1];
    assert.ok(xml.includes('xmlns:content="http://purl.org/rss/1.0/modules/content/"') && xml.includes('xmlns:dc="http://purl.org/dc/elements/1.1/"') && xml.includes('xmlns:media="http://search.yahoo.com/mrss/"'));
    assert.ok(/<image><url>https:\/\/nwebnotfound\.dev\/design\/desktop\/cat-180\.png<\/url>/.test(xml), "the channel has an icon");
    for (const i of items) {
      const title = f(i, "title"), link = f(i, "link"), guid = f(i, "guid");
      assert.ok(f(i, "dc:creator"), title + ": the source is the author");
      assert.ok(f(i, "description") && !/[<>]/.test(f(i, "description")) && f(i, "description").length <= 260, title + ": a short plain excerpt");
      const html = f(i, "content:encoded");
      assert.ok(html && html.includes("&lt;p&gt;") && !html.includes("<p>"), title + ": an escaped HTML body");
      // Every item has a picture readers show, except a Card Bound article without a cover (the game sends none).
      if (title !== "No cover") assert.ok(/<media:content url="https:\/\/[^"]+" medium="image"/.test(i) && /<media:thumbnail url=/.test(i), title + ": a picture readers show");
      else assert.ok(!i.includes("<media:"), "no made-up picture");
      if (guid.startsWith("cardbound:")) {
        assert.match(link, /^https:\/\/cardbound\.nwebnotfound\.dev\/updates\//, "Card Bound keeps its own page");
        assert.ok(!i.includes("<enclosure") && (title !== "Patch 0.9" || i.includes("/updates/covers/")), "Card Bound uses its cover, no made-up length");
        continue;
      }
      const m = /^https:\/\/nwebnotfound\.dev(\/en)?\/chirp\/post\/([^<]+)$/.exec(link);
      if (/^changelog:(?:blog-|music-|stories-)/.test(guid)) assert.ok(!m && /\/(?:blog|music|writing)\b/.test(link), title + ": a publication keeps its own page");
      else {
        // Release notes (website, server, pixel wall, blog/music/writing notes) and the mirror: their own article, never a day of the timeline.
        assert.ok(m && (lang === "en") === !!m[1], title + ": links its article in the feed's language: " + link);
        assert.equal(newsArticle(lang, NOW, ROWS, EXTRA, decodeURIComponent(m[2]))?.e?.title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;"), title, "the article is this entry");
        assert.ok(!link.includes("#") && !link.includes("tab="), "no timeline link");
      }
      const enc = /<enclosure url="([^"]+)" length="(\d+)" type="image\/jpeg"\/>/.exec(i);
      assert.ok(enc && enc[1].endsWith(`-${lang}.jpg`) && Number(enc[2]) > 10000, title + ": the source's share picture as enclosure");
    }
    const release = items.find(i => f(i, "guid") === "changelog:release-980");
    assert.equal(f(release, "link"), "https://nwebnotfound.dev" + newsArticlePath(lang, "release-980"));
    // T-97: an item reads like a normal article in a reader (Feeeed showed only the lower-case subline): the picture
    // first, then real paragraphs (the subline as a sentence, the facts, what the source is) and the way to the page.
    const unx = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
    const rel = unx(f(release, "content:encoded"));
    assert.match(rel, new RegExp(`^<figure><img src="https://nwebnotfound\\.dev/design/share/chirp-${lang}\\.jpg" width="1200" height="630" alt="${lang === "en" ? "Chirp: news from the site" : "Chirp: Neuigkeiten von der Seite"}"></figure><p>`), "the picture first, with the share card's alt text");
    assert.ok(rel.includes(lang === "en" ? "<p>One sentence &amp; more.</p>" : "<p>Ein Satz &amp; mehr.</p>"), "the subline as the lede");
    assert.ok(rel.includes(lang === "en" ? "<p>A new feature for NwebOS, released on 16 December 2026. The code is in pull request <a href=\"https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/220\">#220</a>"
      : "<p>Eine neue Funktion für NwebOS, veröffentlicht am 16. Dezember 2026. Den Code dazu findest du in Pull Request <a href=\"https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/220\">#220</a>"), "facts paragraph");
    assert.ok(rel.includes(lang === "en" ? "on GitHub. NwebOS is my home on the web" : "auf GitHub. NwebOS ist mein Zuhause im Netz") && rel.includes(`<a href="https://nwebnotfound.dev${lang === "en" ? "/en" : ""}/chirp/post/release-980">${lang === "en" ? "Read on nwebnotfound.dev" : "Auf nwebnotfound.dev lesen"}</a>`), "source and the article link");
    assert.equal(f(release, "description"), lang === "en" ? "One sentence &amp; more." : "Ein Satz &amp; mehr.", "a clean summary sentence");
    for (const i of items) {
      const html = unx(f(i, "content:encoded")), text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      assert.ok((html.match(/<p>/g) || []).length >= 2 && text.length >= (f(i, "guid").startsWith("cardbound:") ? 10 : 80), f(i, "title") + ": real paragraphs, " + text.length);
      assert.ok(!/<(?:script|style|iframe)/i.test(html), "fixed markup only");
    }
    // a blog post: the author's summary and cover, a link to the post; never its body
    const post = unx(f(items.find(i => f(i, "guid") === "changelog:blog-ein-post"), "content:encoded"));
    assert.ok(post.startsWith('<figure><img src="https://nwebnotfound.dev/api/blog/cover/ein-post?v=k1" width="1200" height="800" alt="Ein Bild"></figure><p>Worum es geht.</p>') && post.includes('<a href="https://nwebnotfound.dev/blog/ein-post">'), post);
    assert.equal(f(items.find(i => f(i, "guid") === "changelog:blog-ein-post"), "description"), "Worum es geht.");
    // Atom: author, plain summary and HTML content
    const a = changelogFeed(lang, NOW, ROWS, EXTRA, FOLLOW_AREAS, "atom"), e1 = a.split("<entry>")[1];
    assert.ok(e1.includes("<author><name>") && /<summary type="text">[^<]*<\/summary>/.test(e1) && /<content type="html">&lt;(?:p|figure)&gt;/.test(e1) && a.includes("<icon>"));
  }
  // The enclosure lengths are the real file sizes.
  for (const [k, n] of Object.entries(SHARE_BYTES)) assert.equal(fs.statSync(new URL(`../public/design/share/${k}.jpg`, import.meta.url)).size, n, k + ".jpg size (run after share-cards.py)");
  for (const card of new Set(Object.values(NEWS_CARD))) for (const l of ["de", "en"]) assert.ok(SHARE_BYTES[`${card}-${l}`], card);
  // Visitor posts never enter a feed: the feed renderer has no input for them, and no visitor text leaks through rows.
  assert.ok(!changelogFeed("de", NOW, ROWS, EXTRA).includes("gb-"));
}

console.log("feed-unit ok");

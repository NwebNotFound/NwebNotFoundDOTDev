#!/usr/bin/env node
// Unit tests for the NwebOS shell (src/nwebos.js): opt-in switch, OS paths, server-rendered content
// (escaping, current app first, both languages), no Microsoft names or assets, icon sprite in sync.
// Runs alone (`node scripts/nwebos-unit.mjs`) and is imported by scripts/e2e.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import { nwebosPage, nwebosChoice, nwebosApp, nwebosRoute, OS_PATHS, APPS, ownerStatus } from "../src/nwebos.js";
import { SHARE } from "../src/share.js";
import { cleanBlock } from "../src/admin.js";
import { blogList, blogPost, notfound, profile, changelog, music, writing, chapter, text, newsArticle, newsArticlePath, newsPost, newsExcerpt, newsSummary, newsAuthorPath, sentence } from "../src/nwebos-apps.js";
import { chirp, chirpNews, chirpName, chirpOfficial, chirpPost, chirpQuery, chirpView, dayLabel, profileMeta, profilePath, HANDLE, CHIRP_FILTERS, CHIRP_VIEWS } from "../src/chirp.js";
import { studioCatalog } from "../src/studio.js";
import { buildSprite } from "./build-nwebos-icons.mjs";

const U = (q = "") => new URL("https://nwebnotfound.dev/chirp" + q);
assert.deepEqual(nwebosChoice(U()), { on: true, setCookie: null }, "NwebOS is the only site");
assert.equal(nwebosChoice(U()).on, true);
assert.match(nwebosChoice(U("?nwebos=0")).setCookie, /^nnf_os=; Path=\/; Max-Age=0; Secure; SameSite=Lax$/, "a left-over opt-out link clears the old cookie");
assert.equal(nwebosChoice(U("?nwebos=0")).on, true, "?nwebos=0 no longer opts out");
assert.match(nwebosChoice(U("?nwebos=1")).setCookie, /Max-Age=0/);
// /guestbook and /changelog are permanent redirects to Chirp (worker.js), not OS windows any more.
assert.deepEqual(OS_PATHS, ["/", "/about", "/portfolio", "/blog", "/music", "/writing", "/gallery", "/chirp", "/trash", "/five", "/profile", "/pixelwand"]);
assert.equal(nwebosApp("/"), ""); assert.equal(nwebosApp("/chirp"), "chirp"); assert.equal(nwebosApp("/guestbook"), null); assert.equal(nwebosApp("/changelog"), null); assert.equal(nwebosApp("/blog"), "blog");
// Chirp profiles: /chirp/@handle is the Chirp window on that profile; only the five handles are routes
for (const h of ["nwebos", "minecraft", "pixelwall", "music", "blog", "writing", "cardbound"]) { const r = nwebosRoute("/chirp/@" + h); assert.deepEqual([r.k, r.m[1]], ["chirp", h]); }
for (const p of ["/chirp/@nobody", "/chirp/@Blog", "/chirp/@blog/", "/chirp/@", "/chirp/blog", "/chirp/@blog/x", "/chirp/@constructor"]) assert.equal(nwebosRoute(p), null, p);
{ const pr = profileMeta("blog", "en"), pg = nwebosPage({ lang: "en", app: "chirp", path: "/chirp/@blog", content: { chirp: "<p>x</p>" }, profile: pr });
  assert.ok(pg.includes("<title>Blog (@blog) · Chirp · NwebOS</title>") && pg.includes('data-path="/chirp"') && pg.includes('data-sub="/@blog"'), "the window stays /chirp; the profile is its sub-path");
  assert.ok(pg.includes('<link rel="canonical" href="https://nwebnotfound.dev/en/chirp/@blog">') && pg.includes('hreflang="de" href="https://nwebnotfound.dev/chirp/@blog"'), "canonical and alternates name the profile");
  assert.ok(pg.includes('content="Nils writes about what he is building') && pg.includes("/design/share/blog-en.jpg") && pg.includes('<link rel="alternate" type="application/rss+xml" title="Blog · Chirp" href="/en/blog/feed.xml">'), "bio, share card and the profile's feed");
  const plain = nwebosPage({ lang: "en", app: "chirp", path: "/chirp", content: { chirp: "<p>x</p>" } });
  assert.ok(plain.includes('data-path="/chirp"') && !plain.includes("data-sub=") && !plain.replace(/class="project-news" href="[^"]*"/g, "").includes("@blog"), "the plain Chirp page has no profile (the Projects folder's update links aside)"); }
// every main-site page is a window: posts and chapters by pattern; the editor, feeds and unknown paths are not
assert.equal(nwebosRoute("/blog/eine-navigation").k, "blog-post"); assert.equal(nwebosRoute("/blog/eine-navigation").m[1], "eine-navigation");
for (const p of ["/blog/feed", "/blog/-x", "/blog/a/b", "/blog/admin/x", "/sommerfest", "/writing/x", "/api/blog"]) assert.equal(nwebosRoute(p), null, p);
// the editor is a module window on /blog/admin and /blog/admin/<uuid> (admin is checked by the worker)
assert.equal(nwebosRoute("/blog/admin").k, "blog-edit"); assert.equal(nwebosRoute("/blog/admin/12345678-1234-1234-1234-123456789012").m[1], "12345678-1234-1234-1234-123456789012"); assert.equal(nwebosRoute("/blog/admin/writing/42").k, "blog-edit", "the one editor also opens a writing item"); assert.equal(nwebosRoute("/blog/admin/writing/42").m[1], "writing/42"); assert.notEqual(nwebosRoute("/blog/admin/writing/abc")?.k, "blog-edit");
{ const ed = nwebosPage({ app: "blog-edit", path: "/blog/admin", content: { "blog-edit": "<p>JS</p>" } }); assert.ok(/id="app-blog-edit"[^>]*data-module="\/design\/nwebos-editor\.js\?v=/.test(ed) && !nwebosPage({}).includes("app-blog-edit") && !/data-open="blog-edit"/.test(nwebosPage({})), "editor: module window, only on its address, no desktop icon"); }
assert.deepEqual([nwebosRoute("/writing/roman/3").k, nwebosRoute("/writing/roman/3").m[2]], ["chapter", "3"]);
// dynamic windows only on their own address; 404 window keeps the status; search index without the blog
// A news article (/chirp/post/<id>, 18 Dec): what an RSS item opens. One entry and nothing else.
{
  const now = new Date("2026-12-16T12:00:00Z");
  const rows = [
    { id: 980, day: "2026-12-16", area: "website", title_de: "Chirp-<Profile>", title_en: "Chirp profiles", text_de: "Erste Zeile.\nZweite Zeile & mehr.", text_en: "Line one.", change_type: "new", pr_url: "https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/220" },
    { id: 981, day: "2026-12-16", area: "server", title_de: "Ränge", title_en: "Ranks", text_de: "", text_en: "", change_type: "fixed", pr_url: null },
  ];
  const extra = [{ day: "2026-12-16", area: "blog", title: "Post", text: "3 Min.", href: "/blog/post", id: "blog-post", published_at: now.getTime() - 1 }];
  assert.equal(nwebosRoute("/chirp/post/release-980").k, "chirp-post");
  assert.equal(nwebosRoute("/chirp/post/release-980").m[1], "release-980");
  assert.equal(nwebosRoute("/chirp/post/2026-11-06-neue-startseite").k, "chirp-post");
  assert.equal(nwebosRoute("/chirp/post/2026-11-20-%C3%BCber").m[1], "2026-11-20-%C3%BCber", "a slug with an umlaut stays percent-encoded");
  for (const bad of ["/chirp/post/", "/chirp/post/a/b", "/chirp/post/<x>", "/chirp/post/" + "a".repeat(241)]) assert.notEqual(nwebosRoute(bad)?.k, "chirp-post", bad);
  assert.equal(nwebosRoute("/chirp/@blog").k, "chirp", "profiles still open Chirp");
  assert.equal(newsArticlePath("en", "release-980"), "/en/chirp/post/release-980");
  assert.equal(newsArticle("de", now, rows, extra, "release-980").e.title, "Chirp-<Profile>");
  assert.equal(newsArticle("de", now, rows, extra, "blog-post").e.href, "/blog/post", "a publication: the worker sends it to its page");
  for (const id of ["release-1", "gb-12", "nope", "2026-12-16-x"]) assert.equal(newsArticle("de", now, rows, extra, id), null, id);
  // entries without an ID (the Minecraft changelog mirror) are named by their day and title; the other language redirects
  const mirror = newsArticle("de", now, null, [], "2026-11-06-neue-startseite");
  assert.ok(mirror?.e && !mirror.e.id, "a mirror entry has an article");
  // with no release table the same title comes from the built-in site log first: no claim about the mc changelog there
  assert.ok(!newsPost("de", mirror.e).includes("Changelog auf mc."), "a site-log entry makes no claim about the mc changelog");
  const mirrored = newsArticle("de", now, [], [], "2026-11-06-neue-startseite");
  assert.ok(mirrored?.e.mirror && newsPost("de", mirrored.e).includes("Sie steht auch im Changelog auf mc.nwebnotfound.dev."), "a mirror entry says where else it is listed");
  const other = newsArticle("en", now, null, [], "2026-11-06-neue-startseite");
  assert.ok(other?.other?.startsWith("/en/chirp/post/2026-11-06-") && newsArticle("en", now, null, [], decodeURIComponent(other.other.slice(15))).e, "the English address of the same entry: " + other?.other);
  // T-97: the article reads like any news article in a reader (Feeeed, Safari Reader, Readability): one article with an h1,
  // a byline with the source and a time, the picture with its size, real paragraphs (lede, facts, what the source is).
  assert.equal(sentence("every entry opens its own page"), "Every entry opens its own page.");
  assert.equal(sentence("iOS shows it"), "iOS shows it.");
  assert.equal(sentence("npm runs"), "npm runs.");
  assert.equal(sentence("Schon fertig!"), "Schon fertig!");
  assert.equal(sentence(""), "");
  for (const lang of ["de", "en"]) {
    const en = lang === "en", { e } = newsArticle(lang, now, rows, extra, "release-980"), html = newsPost(lang, e);
    assert.equal((html.match(/<article/g) || []).length, 1, "one article");
    assert.equal((html.match(/<h1/g) || []).length, 1, "one title");
    assert.ok(html.includes(en ? "<h1 id=\"cp-title\">Chirp profiles</h1>" : "<h1 id=\"cp-title\">Chirp-&lt;Profile&gt;</h1>"), "escaped title");
    assert.ok(html.includes(`<span class="byline author"><a rel="author" href="${en ? "/en" : ""}/chirp/@nwebos">NwebOS</a></span> · <time datetime="2026-12-16">${en ? "16 Dec 2026" : "16.12.2026"}</time> · <span class="cp-type">${en ? "New" : "Neu"}</span>`), "byline in the UI language");
    const text = /<div class="cp-text">([\s\S]*?)<\/div>/.exec(html)[1];
    assert.match(text, new RegExp(`^<figure class="cp-fig"><img src="/design/share/chirp-${lang}\\.jpg\\?v=[^"]+" width="1200" height="630" alt="[^"]+"`), "the picture first, with its size and alt text");
    assert.ok(text.includes(en ? "<p class=\"cp-lede\">Line one.</p>" : "<p class=\"cp-lede\">Erste Zeile.</p><p>Zweite Zeile &amp; mehr.</p>"), "the subline as the lede, one paragraph per line");
    assert.ok(text.includes(en ? "<p class=\"cp-ctx\">A new feature for NwebOS, released on 16 December 2026. The code is in pull request <a href=\"https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/220\">#220</a> in the public NwebNotFoundDOTDev repository on GitHub. NwebOS is my home on the web"
      : "<p class=\"cp-ctx\">Eine neue Funktion für NwebOS, veröffentlicht am 16. Dezember 2026. Den Code dazu findest du in Pull Request <a href=\"https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/220\">#220</a>"), "facts from the real fields");
    assert.ok(text.includes(en ? "on GitHub. NwebOS is my home on the web" : "auf GitHub. NwebOS ist mein Zuhause im Netz"), "what the source is, in the same paragraph");
    const plain = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    assert.ok((text.match(/<p[ >]/g) || []).length >= 2 && Math.max(...text.split("</p>").map(p => p.replace(/<[^>]+>/g, "").length)) >= 140 && plain.length >= 250, "enough body text for a reader view: " + plain.length);
    assert.ok(html.includes(`${en ? "/en" : ""}/chirp?post=release-980`) && html.includes("pull/220"));
    assert.ok(!/ch-row|ch-grp|data-gb-id|ch-thread|ch-compose|data-ch-reply/.test(html), "no timeline, visitor posts, replies or composer");
    // a fix without a subline still has a body: the facts and the source; no made-up lede
    const fix = newsPost(lang, newsArticle(lang, now, rows, extra, "release-981").e);
    assert.ok(!fix.includes("cp-lede") && fix.includes(en ? "A fix for the Minecraft server, released on 16 December 2026." : "Eine Fehlerbehebung für den Minecraft-Server, veröffentlicht am 16. Dezember 2026.")
      && !/[Cc]hangelog (?:auf|on) mc\./.test(fix), "only entries from the Minecraft changelog mirror say they are listed there");
    assert.equal(newsSummary(lang, e), en ? "Line one." : "Erste Zeile. Zweite Zeile & mehr.");
    const news = { title: e.title, desc: newsSummary(lang, e, 200), card: "chirp", author: "NwebOS", authorPath: newsAuthorPath(lang, "website"), section: "NwebOS", id: "release-980", published: "2026-12-16T12:00:00.000Z" };
    const page = nwebosPage({ lang, app: "chirp-post", path: "/chirp/post/release-980", title: e.title, content: { "chirp-post": html }, news });
    const base = `https://nwebnotfound.dev${en ? "/en" : ""}/chirp/post/release-980`;
    assert.ok(page.includes(`<link rel="canonical" href="${base}">`) && page.includes(`<meta property="og:url" content="${base}">`), "canonical");
    assert.ok(page.includes(`<meta property="og:title" content="${en ? "Chirp profiles" : "Chirp-&lt;Profile&gt;"}">`) && page.includes('<meta property="og:type" content="article">') && page.includes('<meta name="author" content="NwebOS">'));
    assert.ok(page.includes(`<meta property="og:image" content="https://nwebnotfound.dev/design/share/chirp-${lang}.jpg`) && page.includes('article:published_time" content="2026-12-16T12:00:00.000Z"') && page.includes('<meta property="article:author" content="NwebOS">'));
    assert.ok(page.includes(`<meta property="og:description" content="${en ? "Line one." : "Erste Zeile. Zweite Zeile &amp; mehr."}">`), "a clean summary sentence");
    assert.ok(page.includes(`<title>${en ? "Chirp profiles" : "Chirp-&lt;Profile&gt;"} · NwebOS</title>`));
    // a document, not the desktop: one section, no shell script, its own light CSS, ways back to the desktop and Chirp
    assert.ok(page.includes('class="no-js nwebos ndoc"') && page.includes("/design/nwebos-article.css?v=") && !page.includes("/design/nwebos.js") && !page.includes('id="desk"'), "document page");
    assert.equal((page.match(/<section class="app"/g) || []).length, 1, "only the article");
    assert.ok(/<main id="apps" class="nd-main"><section class="app" id="app-chirp-post" data-app="chirp-post"/.test(page), "the shell can still open it as a window");
    assert.ok(page.includes(`href="${en ? "/en" : ""}/chirp?post=release-980"`) && page.includes('hreflang="de"') && page.includes('hreflang="en"') && page.includes(en ? "Open in the NwebOS desktop" : "Im NwebOS-Desktop öffnen"));
    const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(page)[1]);
    assert.equal(ld["@type"], "NewsArticle"); assert.equal(ld.headline, e.title); assert.equal(ld.datePublished, "2026-12-16T12:00:00.000Z");
    assert.equal(ld.author.name, "NwebOS"); assert.equal(ld.author.url, `https://nwebnotfound.dev${en ? "/en" : ""}/chirp/@nwebos`); assert.equal(ld.inLanguage, lang);
    assert.equal(ld.image[0], `https://nwebnotfound.dev/design/share/chirp-${lang}.jpg`); assert.equal(ld.mainEntityOfPage, base);
    assert.ok(!/<\/script>[^<]*<\/script>/.test(page) && !ld.headline.includes("</"), "JSON-LD is safe in the page");
  }
  assert.equal(newsExcerpt("a ".repeat(200), 50).length <= 50, true);
  assert.ok(newsExcerpt("word ".repeat(100), 60).endsWith("…"));
}
const post = nwebosPage({ app: "blog-post", path: "/blog/x", title: "Ein <Titel>", content: { "blog-post": "<p>inhalt</p>" } });
assert.ok(post.includes('id="app-blog-post"') && post.includes("<title>Ein &lt;Titel&gt; · NwebOS</title>") && !nwebosPage({ app: "about" }).includes('id="app-blog-post"'));
const nf = nwebosPage({ app: "notfound", path: "/sommerfest", content: { notfound: notfound("de", "/sommerfest") }, status: 404 });
assert.ok(nf.includes('"status":404') && nf.includes("/sommerfest") && nf.includes('id="app-notfound"'));
const idx = JSON.parse(/<script type="application\/json" id="os-l">(.*?)<\/script>/.exec(nwebosPage({}))[1]).idx;
assert.ok(idx.some((r) => r.t === "Blog" && r.p === "/blog") && idx.some((r) => /^Wiki: /.test(r.t) && r.url.startsWith("https://mc.nwebnotfound.dev/wiki/")) && !idx.some((r) => r.k === "soon"));
// app markup escapes user and post data
const emptyBlog = blogList("en", []);
assert.doesNotMatch(emptyBlog, /data-bq|data-cat=/);
assert.match(emptyBlog, /data-open="chirp"/);
assert.match(emptyBlog, /blog\/feed/);
{
  const series = [
    { title:"One", slug:"one", chapters:[{ n:1, title:"Arrival", item:{ tags:["night"] } }] },
    { title:"Two & <three>", slug:"two", chapters:[
      { n:1, title:"Departure", item:{ tags:["day"] } },
      { n:2, title:"The last train", item:{ tags:["night"] } },
    ] },
  ];
  const shorts = [{ slug:"station", title:"Platform", tags:["night"] }];
  const all = writing("en", series, shorts);
  assert.equal((all.match(/class="book-entry"/g) || []).length, 2, "Both published series are listed");
  assert.match(all, /Two &amp; &lt;three&gt;/);
  assert.match(all, /href="\/en\/writing\/one\/1".*?Start reading[\s\S]*href="\/en\/writing\/two\/1".*?Start reading/);
  const night = writing("de", series, shorts, { tag:"night" });
  assert.match(night, /\/writing\/one\/1[\s\S]*\/writing\/two\/2">Kapitel 2 lesen[\s\S]*\/writing\/station/);
  assert.doesNotMatch(night, /Departure|\/writing\/two\/1/);
  const only = writing("de", series, shorts, { series:"two" });
  assert.match(only, /Departure[\s\S]*The last train/);
  assert.doesNotMatch(only, /Arrival|Platform/);
  assert.match(writing("de", [{ ...series[0], chapters:[] }]), /lib-empty/);
  const sparse = chapter("en", { title:"Winter", slug:"winter", chapters:[{ n:7 }] }, { title:"Snow", chapter:7 }, "Notes");
  assert.match(sparse, /data-copy="https:\/\/nwebnotfound.dev\/en\/writing\/winter\/7"/);
  assert.doesNotMatch(sparse, /7 of 1/);
  assert.match(chapter("de", series[1], { title:"Abfahrt", chapter:1 }, "Text"), /Kapitel 1 von 2/);
  assert.match(text("de", shorts[0], "Notiz"), /data-copy="https:\/\/nwebnotfound.dev\/de\/writing\/station"/);
}
const bl = blogList("de", [{ slug: "a", category: "bauen", tags: ["<b>"], title: "<img src=x>", summary: "s", published_at: 1794059416661, body_len: 900, hearts: 2 }]);
assert.match(bl, /<button[^>]+data-cat="bauen"/);
assert.doesNotMatch(bl, /<button[^>]+data-cat="server"/, "Don't offer empty blog categories");
assert.ok(!bl.includes("<img src=x>") && bl.includes("&lt;img src=x&gt;") && !bl.includes("#<b>"));
// Blog (T-100): the blog's own profile in Chirp's look; server-side filters for no-JS; no browser toolbar any more.
{
  const p = (slug, category, tags, t, extra = {}) => ({ slug, category, tags, title: "T " + slug, summary: "S " + slug, published_at: t, body_len: 2400, hearts: 0, ...extra });
  const posts = [p("neu", "bauen", ["holz"], Date.UTC(2026, 11, 14), { hearts: 3 }), p("loop", "musik", ["fl"], Date.UTC(2026, 10, 20), { cover: { key: "k", width: 800, height: 450, alt: "x" } }), p("pause", "server", [], Date.UTC(2026, 10, 2))];
  const de = blogList("de", posts), en = blogList("en", posts);
  assert.doesNotMatch(de + en, /ie-tb|ie-addr|ie-status|name="go"|data-ie=/, "no browser toolbar, address bar or status bar");
  assert.match(de, /class="bl journal blt"/);
  assert.match(de, /<header class="ch-pp p-blog bl-prof">\s*<div class="ch-ban" aria-hidden="true"><\/div>[\s\S]*class="ch-pav"><svg[^>]*>[\s\S]*#i-cat[\s\S]*<h1 class="ch-pn">[\s\S]*Nils’ Blog[\s\S]*class="ch-ok"[\s\S]*@blog · von Nils[\s\S]*class="ch-bio">Was ich baue, was schiefging/, "profile header: banner, cat, name with the mark, handle, tagline");
  assert.match(de, /<dt>Beiträge<\/dt><dd>3<\/dd>[\s\S]*<dt>Zuletzt<\/dt><dd><time datetime="2026-12-14">14\.12\.2026<\/time>/, "post count and latest day");
  assert.match(de, /href="\/chirp\/@blog" data-open="chirp">In Chirp öffnen<\/a><a class="xpbtn bl-rss" href="\/blog\/feed\.xml">/);
  assert.match(en, /href="\/en\/chirp\/@blog" data-open="chirp">Open in Chirp<\/a><a class="xpbtn bl-rss" href="\/en\/blog\/feed\.xml"/);
  assert.match(en, /<dt>Posts<\/dt><dd>3<\/dd>[\s\S]*14 Dec 2026/);
  assert.match(de, /<nav class="cats"[\s\S]*data-cat="">Alle<\/button>/, "category tabs in Chirp's style");
  assert.match(de, /<label class="bl-arch"><span>Archiv<\/span><select name="month"/);
  assert.match(de, /<form class="bl-side" method="get" action="\/blog" role="search"[\s\S]*<noscript><button type="submit"/, "filters are a GET form without JS");
  assert.match(de, /<button type="submit" name="topic" value="musik" aria-pressed="false" data-cat="musik"/);
  // A post is a timeline row: picture, Nils with the mark, @blog, day, reading time, category; title, excerpt, cover, tags, actions.
  assert.equal((de.match(/<article class="journal-entry ch-row"/g) || []).length, 3);
  assert.match(de, /<article class="journal-entry ch-row" data-cat="bauen"[\s\S]*?class="ch-av" aria-hidden="true"><svg[\s\S]*?<p class="ch-by journal-date"><span class="ch-nm"><b>Nils<\/b><span class="ch-ok"[\s\S]*?@blog[\s\S]*?<time datetime="2026-12-14">14\.12\.2026<\/time>[\s\S]*?2 Min\. Lesezeit<\/span><span class="bl-cat">Devlogs<\/span>/);
  assert.match(de, /<a class="journal-link" href="\/blog\/neu"><h2 class="ch-ti">T neu<\/h2><p class="bl-x">S neu<\/p><\/a>/, "a post without a cover has no picture");
  assert.match(de, /href="\/blog\/loop"><h2 class="ch-ti">T loop<\/h2><p class="bl-x">S loop<\/p><span class="bl-pic"><img class="post-photo"[^>]+alt=""[^>]+loading="lazy">/, "the cover large, like a tweet picture");
  assert.match(de, /<p class="bl-tags"><a href="\/blog\?tag=holz" data-tag-go="holz">#holz<\/a><\/p>/, "tags filter the list, also without JS");
  assert.match(de, /<a class="ch-a bl-go" href="\/blog\/neu" tabindex="-1">[\s\S]*?<strong>Beitrag lesen<\/strong><\/a><span class="ch-a gb-count" role="img" aria-label="3 Herzen">[\s\S]*?<button type="button" class="ch-a" data-copy="https:\/\/nwebnotfound\.dev\/de\/blog\/neu" aria-label="Link kopieren: T neu">/, "Read, the blog's own heart count, copy link");
  assert.doesNotMatch(de, /data-ch-heart/, "no Chirp heart button: Chirp's hearts only work inside Chirp");
  assert.match(en, /min read[\s\S]*Read post[\s\S]*Copy link: T neu/);
  // ?topic / ?month / ?q / ?tag filter on the server too (no-JS), with the same rule as the window.
  const music = blogList("en", posts, { topic: "musik" });
  assert.match(music, /class="bl journal blt fl"/);
  assert.match(music, /data-cat="bauen"[^>]*hidden>/);
  assert.doesNotMatch(music, /data-cat="musik"[^>]*hidden>/);
  assert.match(music, /value="musik" class="on" aria-pressed="true"/);
  assert.match(music, /<b data-blog-heading>Music<\/b> <span data-blog-count>1 post<\/span>/);
  assert.match(music, /<a class="lnk" data-clear href="\/en\/blog">/, "reset is a link without JS");
  const month = blogList("de", posts, { month: "2026-11" });
  assert.match(month, /<option value="2026-11"[^>]* selected>/);
  assert.equal((month.match(/<article [^>]*hidden>/g) || []).length, 1);
  assert.equal((blogList("de", posts, { tag: "holz" }).match(/<article [^>]*hidden>/g) || []).length, 2);
  const none = blogList("de", posts, { q: "<b>nichts" });
  assert.match(none, /class="empty nohit">/);
  assert.match(none, /value="&lt;b&gt;nichts"/);
  assert.ok(!none.includes("<b>nichts"));
  // 50 posts is the list's cap: the count says "at least".
  assert.match(blogList("en", Array.from({ length: 50 }, (_, i) => p("p" + i, "bauen", [], Date.UTC(2026, 10, 1) - i))), /<dd>50\+<\/dd>/);
  assert.match(blogList("de", []), /bl-empty blt[\s\S]*bl-prof[\s\S]*Noch keine Beiträge/, "an empty blog keeps the profile header");
  // Reader: the old reader bar, the head as a Chirp post, author box, Read next, Older/Newer.
  const post = { slug: "neu", category: "bauen", tags: ["holz"], title: "Neu", summary: "", html: "<p>x</p>", toc: [], published_at: Date.UTC(2026, 11, 14), body_len: 1200, has_en: true, lang: "de" };
  const rd = blogPost("de", post, {}, { related: [posts[1], posts[2]], older: { slug: "loop", title: "Loop" } });
  assert.doesNotMatch(rd, /ie-tb|ie-addr|ie-status/);
  assert.match(rd, /class="rd blt"[\s\S]*<div class="rbar"><a class="tbtn" data-blog-back href="\/blog" data-open="blog">‹ Alle Beiträge<\/a>/);
  assert.match(rd, /data-fs="-1"[\s\S]*hreflang="en"[\s\S]*data-copy=/, "text size, language and link stay in the bar");
  assert.equal((rd.match(/a[^>]*hreflang=/g) || []).length, 1, "one language link in the reader");
  assert.match(rd, /<p class="crumb2"><a href="\/blog">Blog<\/a> › <a href="\/blog\?topic=bauen">Devlogs<\/a><\/p><div class="bl-by"><span class="ch-av" aria-hidden="true">[\s\S]*?<b>Nils<\/b><span class="ch-ok"[\s\S]*?@blog[\s\S]*?14\.12\.2026<\/time> · 1 Min\. Lesezeit<\/span><\/p><\/div><h1>Neu<\/h1><p class="bl-tags"><a href="\/blog\?tag=holz">#holz<\/a><\/p>/, "the head of a post is a Chirp post");
  assert.match(rd, /class="bl-author"[\s\S]*Geschrieben von Nils[\s\S]*href="\/about" data-open="about"[\s\S]*\/chirp\/@blog/);
  assert.match(rd, /class="bl-rel"[\s\S]*Mehr zum Lesen[\s\S]*href="\/blog\/loop"[\s\S]*class="post-photo"[\s\S]*href="\/blog\/pause"[\s\S]*data-art="server"[\s\S]*#i-admin/);
  assert.match(rd, /data-prev>/);
  const pv = blogPost("en", { ...post, lang: "en" }, {}, { preview: true, previewToken: "tok", related: [posts[1]] });
  assert.doesNotMatch(pv, /bl-author|bl-rel|data-copy|\?tag=/, "a private preview shows no author box, no related posts, no share link and no tag links");
}
// About me (T-100): projects and new releases only from site data; Chirp and the guestbook one click away.
{
  const recent = [{ area: "blog", title: "Pixel <b>", href: "/en/blog/pixel", published_at: Date.UTC(2026, 11, 14) }, { area: "music", title: "Loop 1", href: "/en/music?loop=l1", published_at: Date.UTC(2026, 11, 2) },
    { area: "stories", title: "Kapitel 1", href: "/en/writing/s/1", published_at: Date.UTC(2026, 11, 1) }, { area: "cardbound", title: "x", href: "https://cardbound.nwebnotfound.dev/x", published_at: 1 }];
  const a = nwebosPage({ lang: "en", app: "about", path: "/about", site: { recent } });
  const box = /<div class="about-now">[\s\S]*?<\/div>/.exec(a)[0];
  assert.match(box, /Working on[\s\S]*href="\/en\/blog" data-open="blog"/);
  assert.doesNotMatch(box, /href="\/en\/about"/, "About does not list itself");
  assert.match(box, /Recently published[\s\S]*Pixel &lt;b&gt;[\s\S]*Blog · <time datetime="2026-12-14">14 Dec 2026[\s\S]*Music ·[\s\S]*Library ·/);
  assert.doesNotMatch(box, /cardbound/);
  assert.match(a, /class="xpbtn about-chirp" href="\/en\/chirp" data-open="chirp"[\s\S]*href="\/en\/chirp\?tab=guestbook" data-open="chirp"[^>]*>[\s\S]*Guestbook/);
  assert.match(a, />My projects</);
  assert.match(nwebosPage({ lang: "de", app: "about", path: "/about" }), /Gerade dran[\s\S]*Alles Neue in Chirp/);
  assert.match(nwebosPage({ lang: "de", app: "about", path: "/about" }), /Auf diesem Desktop sammle ich/);
  assert.match(nwebosPage({ lang: "en", app: "about", path: "/about" }), /On this desktop I collect my music, my stories and the projects I’m tinkering with right now\./);
}
assert.ok(profile("de", null).includes("Mit Discord anmelden") && !profile("de", null).includes("data-pf-delete"), "guest profile: sign-in prompt, no data");

const withTopic = blogList("en", [{ slug: "demo", category: "notizen", tags: ["studio","audio"], title:"Test", summary:"Example", published_at: 1794059416661, body_len:20, hearts:0 }]);
assert.match(withTopic, /data-cat="#studio"/);
assert.doesNotMatch(withTopic, /data-cat="notizen"/);
assert.match(withTopic, /class="bl-side" hidden/);
assert.doesNotMatch(withTopic, /class="cover"|post-photo|<img |class="rxc"|data-open="writing"/, "A post without a cover has no photo (a list of several gets pixel art, see below)");
const pictured = { slug:"keys", title:"Keys", cover:{key:"photo-123",width:800,height:640,alt:'Old keys "on the desk" <after>'},
  tags:[], toc:[], html:"", lang:"en", has_en:true, published_at:1794059416661 };
assert.match(blogList("en", [pictured]), /class="post-photo"[^>]+alt=""[^>]+loading="lazy"/);
const privateReader = blogPost("en",pictured,{}, {preview:true,previewToken:"a+b/?"});
assert.match(privateReader, /cover\/keys\?v=photo-123&amp;preview=a%2Bb%2F%3F/);
assert.match(privateReader, /alt="Old keys &quot;on the desk&quot; &lt;after&gt;"/);
assert.match(privateReader, /href="\/de\/blog\/keys\?preview=a%2Bb%2F%3F"/);
assert.doesNotMatch(blogPost("de",pictured,{}, {previewToken:"never-public"}), /never-public/);
assert.doesNotMatch(privateReader, /data-copy/, "no public sharing action on previews");
assert.match(blogPost("de",{...pictured, lang:"de"}), /data-copy="https:\/\/nwebnotfound\.dev\/de\/blog\/keys"/);
const articleHead = overrides => nwebosPage({ lang:"en",app:"blog-post",path:"/blog/keys",title:"Keys",
  article:{...pictured,summary:'A "small" <desk>',status:"published",...overrides} }).split("</head>")[0];
assert.match(articleHead(), /<title>Keys<\/title>/);
assert.match(articleHead(), /og:title" content="Keys"/);
assert.match(articleHead(), /og:type" content="article"/);
assert.match(articleHead(), /og:url" content="https:\/\/nwebnotfound\.dev\/en\/blog\/keys"/);
assert.match(articleHead(), /og:image" content="https:\/\/nwebnotfound\.dev\/api\/blog\/cover\/keys\?v=photo-123"/);
assert.match(articleHead(), /og:image:alt" content="Old keys &quot;on the desk&quot; &lt;after&gt;"/);
assert.match(articleHead(), /og:description" content="A &quot;small&quot; &lt;desk&gt;"/);
assert.match(articleHead(), /og:image:width" content="800"/);
assert.doesNotMatch(articleHead({cover:null}), /og:image|preview\.png/);
assert.doesNotMatch(articleHead({status:"draft"}), /og:image|photo-123|small|og:type"/);
assert.doesNotMatch(articleHead({status:"withdrawn"}), /photo-123|og:image|preview\.png/);
// Every shared window has its own picture and text. The pictures are drawn ahead by scripts/share-cards.py.
for (const lang of ["de", "en"]) for (const [app, card] of Object.entries(SHARE)) {
  const head = nwebosPage({ lang, app: app === "home" ? "" : app }).split("</head>")[0];
  assert.ok(head.includes(`og:image" content="https://nwebnotfound.dev/design/share/${app}-${lang}.jpg?v=`), app);
  assert.ok(head.includes('name="twitter:card" content="summary_large_image"') && head.includes(`og:description" content="${card[lang].desc}"`), app);
  const jpg = fs.readFileSync(new URL(`../public/design/share/${app}-${lang}.jpg`, import.meta.url));
  assert.ok(jpg[0] === 0xff && jpg[1] === 0xd8 && jpg.length < 300000, app);
}
assert.match(nwebosPage({ lang: "en", app: "notfound", status: 404 }), /design\/share\/home-en\.jpg/);

for (const lang of ["de", "en"]) assert.doesNotMatch(nwebosPage({ lang }), /Sommer Edition|Summer Edition/);
const evil = { name: '"><img src=x onerror=alert(1)>', message: "<script>alert(2)</script>", created_at: "2026-11-07 10:00:00", avatar: 'https://cdn.discordapp.com/x.png"onload="alert(3)' };
const gb = nwebosPage({ lang: "de", app: "chirp", content: { chirp: chirp("de", { news: chirpNews("de", new Date(), [], [], null, { ready: true, hearts: {}, replies: {}, entries: [{ ...evil, id: 9, hearts: 0 }] }), view: { f: "guestbook", view: "" } }) }, sitekey: "0xKEY" });
assert.ok(!/<script>alert|<img src=x|"onload=/.test(gb), "entries are escaped");
assert.ok(gb.indexOf('id="app-chirp"') < gb.indexOf('id="app-about"'), "current app first (no-JS readers, crawlers)");
assert.match(gb, /<title>Chirp · NwebOS<\/title>/);
assert.ok(gb.includes('<link rel="canonical" href="https://nwebnotfound.dev/chirp">') && gb.includes('hreflang="en" href="https://nwebnotfound.dev/en/chirp"'));
assert.ok(!gb.includes('id="app-guestbook"') && !gb.includes('id="app-changelog"'), "no separate Guestbook or What's New window");
assert.ok(gb.includes('"sitekey":"0xKEY"') && !/<script(?![^>]*(src=|type="application\/json"))/.test(gb), "no inline executable script (CSP)");
const en = nwebosPage({ lang: "en", app: "about" });
assert.ok(en.startsWith("<!doctype html>\n<html lang=\"en\"") && en.includes("Hi, I'm Nils.") && en.includes('href="/en/portfolio"') && en.includes("<title>About me · NwebOS</title>"));
const home = nwebosPage({ lang: "de" });
assert.ok(home.includes('<link rel="canonical" href="https://nwebnotfound.dev/">') && home.includes('class="dicon" href="/blog"') && home.includes(`href="https://mc.nwebnotfound.dev/"`));
for (const a of APPS.filter((x) => x.win)) assert.ok(home.includes(`data-open="${a.k}"`), a.k);
// Chirp took the Guestbook slot; the Sign in tile moved to the tray as an account button.
{
  const icons = [...home.matchAll(/<li><a class="dicon" href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(icons.includes("/chirp") && !icons.includes("/guestbook") && !home.includes("data-p3i"), "desktop: Chirp icon, no Sign in tile");
  assert.match(home, /<a class="tacct" href="\/profile" data-open="profile" data-tacct aria-label="Anmelden"/);
  assert.match(nwebosPage({ lang: "en" }), /<a class="tacct" href="\/en\/profile" data-open="profile" data-tacct aria-label="Sign in"/);
  // XP taskbar: a lighter notification area, a guest icon instead of the Discord tile. The language links live in the Start menu footer.
  assert.ok(!home.includes('class="lbar"') && !/<div class="tray">.*class="lang"/s.test(home.split("<footer")[1]) && home.includes('class="nfy"') && home.includes('title="Anmelden mit Discord"'), "tray: no language band, notification area, sign-in provider tooltip");
  assert.ok(nwebosPage({ lang: "en" }).includes('title="Sign in with Discord"') && home.includes('<span class="tguest">') && !/class="dsc"/.test(home), "guest icon, no Discord tile in the tray");
  assert.match(home, /<nav class="lang" data-lang="de" aria-label="Sprache"><a href="\/de" hreflang="de" lang="de" aria-current="true">DE<\/a><a href="\/en" hreflang="en" lang="en">EN<\/a><\/nav>/, "language links unchanged");
  // T-76 phone dock: a toolbar of four labelled slots (Start, Windows, Search, clock = quick menu); each name starts with its visible label.
  const enHome = nwebosPage({ lang: "en" });
  const dock = (page) => /<div class="mbar" role="toolbar"[^>]*>(.*?)<\/div><\/footer>/s.exec(page)[1];
  assert.ok(home.includes('<div class="mbar" role="toolbar" aria-label="Taskleiste">') && enHome.includes('<div class="mbar" role="toolbar" aria-label="Taskbar">'), "dock is a named toolbar");
  assert.equal((dock(home).match(/<button type="button" class="dk/g) || []).length, 4, "four dock slots");
  assert.ok(dock(home).includes('aria-label="Start – Startbildschirm"') && dock(enHome).includes('aria-label="Start – Home screen"'), "Start names its visible label");
  assert.ok(/data-wins[^>]*aria-label="Fenster">.*<span class="dl">Fenster<\/span>/.test(dock(home)) && /data-wins[^>]*aria-label="Windows">.*<span class="dl">Windows<\/span>/.test(dock(enHome)), "Windows slot DE/EN");
  assert.ok(dock(home).includes('<span class="dl">Suche</span>') && dock(enHome).includes('<span class="dl">Search</span>'), "Search slot DE/EN");
  assert.ok(dock(home).includes('data-quick aria-haspopup="dialog"') && dock(home).includes('<time class="dl" data-qclock>'), "the clock is the quick menu's label");
  assert.ok(!/t-sun|t-moon|s-on|s-off|mlang/.test(dock(home)), "no separate tray icons in the dock");
  assert.ok(dock(home).includes("#i-tray-wins") && dock(home).includes("#i-tray-find"), "dock icons come from the sprite");
  assert.match(home, /<div class="smbot"><nav class="lang" data-lang="de"[^>]*>.*?<\/nav><button type="button" data-egg="logout">Abmelden<\/button><button type="button" data-egg="shutdown" class="sd">Herunterfahren<\/button>/, "Start menu footer: language, sign out, shut down");
  assert.match(nwebosPage({ lang: "en" }), /data-egg="logout">Sign out<\/button><button type="button" data-egg="shutdown" class="sd">Shut down</);
  assert.match(home, /<ul class="side">.*<a href="\/chirp" data-open="chirp">.*<span>Chirp<\/span>/s, "the start menu's What's New entry is Chirp");
  assert.equal((home.match(/href="\/chirp" data-open="chirp"/g) || []).length >= 2, true, "desktop icon and start menu");
  assert.match(home, /<span title="Minecraft-Server">Minecraft<\/span>/, "short desktop label, full name as tooltip");
  const enIdx = JSON.parse(/<script type="application\/json" id="os-l">(.*?)<\/script>/.exec(nwebosPage({ lang: "en" }))[1]).idx;
  assert.ok(enIdx.some((r) => r.t === "Minecraft server") && !enIdx.some((r) => r.t === "Minecraft-Server"), "English search says Minecraft server");
  assert.ok(enIdx.some((r) => r.t === "Guestbook" && r.p === "/en/chirp?tab=guestbook"), "Guestbook is searchable and opens Chirp");
}
// Nils' tray status (site_blocks "home.status"): no row, no markup; only in the language it was written in; escaped.
{
  const home = nwebosPage({});
  assert.ok(!home.includes('id="tst"') && !home.includes('class="balloon"') && !home.includes('class="mst"'), "no status: no tray icon, no balloon");
  const status = (de) => ({ blocks: { "home.status": { de } } });
  const music = { text: "hört gerade Project_261", icon: "music", href: "/music", link: "Musik öffnen ›" };
  const de = nwebosPage({ site: status(music) });
  for (const part of ['id="tst"', 'id="tstb"', "#i-tray-phones", 'aria-label="Nils: hört gerade Project_261"', 'href="/music"', ">Musik öffnen ›</a>", 'class="mst"'])
    assert.ok(de.includes(part), "status markup: " + part);
  assert.ok(/<div class="balloon" id="tstb" data-status="[a-z0-9]+" hidden>/.test(de), "the balloon starts hidden");
  assert.ok(nwebosPage({ lang: "en", site: status(music) }).includes('id="tst"') === false, "a German-only status is not shown in English");
  assert.ok(nwebosPage({ lang: "en", site: { blocks: { "home.status": { en: { ...music, text: "listening" } } } } }).includes('href="/en/music"'), "a local link follows the page language");
  assert.ok(!nwebosPage({ site: status({ ...music, until: "2000-01-01T00:00:00Z" }) }).includes('id="tst"'), "an expired status disappears");
  assert.ok(nwebosPage({ site: status({ ...music, until: "2999-01-01T00:00:00Z" }) }).includes('id="tst"'), "a status before its end shows");
  const evil = nwebosPage({ site: status({ text: "<b>fett</b>", icon: "note" }) });
  assert.ok(evil.includes("&lt;b&gt;fett&lt;/b&gt;") && !evil.includes("<b>fett</b>") && evil.includes("#i-tray-say") && evil.includes(">Ansehen ›</a>") === false, "status text is escaped; no link without href");
  assert.ok(nwebosPage({ site: status({ ...music, href: "https://example.org/x", link: "" }) }).includes('<a href="https://example.org/x" target="_blank" rel="noopener">Ansehen ›</a>'), "outside links open in a new tab with the default text");
  assert.ok(nwebosPage({ site: status({ ...music, since: "2026-12-16T12:40:00Z" }) }).includes('<time datetime="2026-12-16T12:40:00Z" data-since></time>'), "the since time is formatted on the client");
  assert.equal(typeof ownerStatus, "function");
  assert.equal(ownerStatus({}, "de"), null);
  assert.equal(ownerStatus(status({ text: "", icon: "note" }), "de"), null);
  const a1 = ownerStatus(status(music), "de"), a2 = ownerStatus(status({ ...music, text: "arbeitet an Card Bound" }), "de");
  assert.ok(a1.key && a1.key !== a2.key && a1.ic === "tray-phones", "a new status gets a new key (first sight again)");
  assert.equal(ownerStatus(status({ ...music, icon: "work" }), "de").ic, "terminal");
  assert.equal(ownerStatus(status({ ...music, icon: "???" }), "de").ic, "tray-say");
  assert.deepEqual(cleanBlock("home.status", "de", { ...music, since: "2026-12-16T12:40:00Z", until: "2026-12-16T18:00:00Z" }),
    { ...music, since: "2026-12-16T12:40:00Z", until: "2026-12-16T18:00:00Z" });
  assert.deepEqual(cleanBlock("home.status", "en", { text: " working on Card Bound ", icon: "nope" }), { text: "working on Card Bound", icon: "note", href: "", link: "", since: "", until: "" });
  assert.equal(cleanBlock("home.status", "de", { ...music, href: "javascript:alert(1)" }), null, "no script links");
  assert.equal(cleanBlock("home.status", "de", { ...music, text: "x".repeat(81) }), null, "text at most 80 characters");
  assert.equal(cleanBlock("home.status", "de", { ...music, text: "" }), null, "text required");
  assert.equal(cleanBlock("home.status", "de", { ...music, until: "bald" }), null, "invalid end time");
  assert.equal(cleanBlock("home.status", "*", music), null, "German and English only");
}
// Rule 10: no Minecraft head on the main site; Discord only. No Microsoft names or assets.
for (const page of [gb, en, home]) {
  assert.ok(!page.includes("/mc-head/"), "no MC head on the main domain");
  assert.ok(!/windows|microsoft|\bxp\b|bliss|luna/i.test(page.replace(/window/gi, "")), "no Microsoft names");
}
const js = fs.readFileSync(new URL("../public/design/nwebos.js", import.meta.url), "utf8"), css = fs.readFileSync(new URL("../public/design/nwebos.css", import.meta.url), "utf8");
assert.ok(!/<canvas|getContext\(|requestAnimationFrame|addEventListener\("(scroll|resize)"/.test(js), "perf budget: no canvas, no rAF loop, no scroll/resize listeners");
assert.ok(!/microsoft|windows xp|tahoma\.ttf|segoe.*\.woff/i.test(css) && !/url\((?!\/design\/|\/mc-icon\/)/.test(css), "only our own assets in CSS");
// The games hook: both sections carry the module URL, no-JS fallback text, and their icons exist in the sprite.
for (const k of ["mines", "five"]) {
  assert.ok(home.includes(`id="app-${k}" data-app="${k}" data-path="${k === "five" ? "/five" : ""}" data-module="/design/nwebos-games.js?v=`), k + " section carries data-module");
  assert.ok(fs.readFileSync(new URL("../public/design/nwebos-icons.svg", import.meta.url), "utf8").includes(`id="i-${k}"`), k + " icon in the sprite");
}
assert.ok(home.includes("Pixelminen") && home.includes("nojs-g") && nwebosPage({ lang: "en" }).includes("Pixel Mines"), "game windows have names and no-JS text in both languages");
assert.ok(["Pixelminen", "Fünf"].every((n) => idx.some((r) => r.t === n && (r.k || r.p))) && JSON.parse(/<script type="application\/json" id="os-l">(.*?)<\/script>/.exec(nwebosPage({ lang: "en" }))[1]).idx.some((r) => r.t === "Pixel Mines" && r.k === "mines"), "games are in the search index");
const gjs = fs.readFileSync(new URL("../public/design/nwebos-games.js", import.meta.url), "utf8");
assert.ok(!/<canvas|getContext\(|requestAnimationFrame|addEventListener\("(scroll|resize)"/.test(gjs) && /NwebOS\.register\("mines"/.test(gjs) && /NwebOS\.register\("five"/.test(gjs), "games: registered, no canvas/rAF");
assert.match(home, /id="app-terminal"[^>]*data-path=""[^>]*data-module="\/design\/nwebos-terminal\.js\?v=/);
assert.equal((home.match(/data-open="terminal"/g) || []).length, 2, "Terminal is on the desktop and Start");
assert.ok(idx.some((r) => r.k === "terminal" && r.kw.includes("konsole")), "Terminal is searchable without a route");
assert.equal(nwebosRoute("/terminal"), null, "Terminal has no HTTP route");
// The committed sprite matches its source.
const sprite = buildSprite(JSON.parse(fs.readFileSync(new URL("./nwebos-icons.json", import.meta.url), "utf8")));
assert.equal(fs.readFileSync(new URL("../public/design/nwebos-icons.svg", import.meta.url), "utf8").replace(/\r\n/g, "\n"), sprite,   // a Windows checkout may have CRLF
  "public/design/nwebos-icons.svg is out of date: node scripts/build-nwebos-icons.mjs");
// Server rendered Minecraft icons point straight at the texture (no /mc-icon redirect = no Worker request per icon).
{
  const { iconSrc, TEX_BASE } = await import("../src/mc-icon.js");
  const { nwebosMcPage } = await import("../src/nwebos-mc.js");
  assert.match(iconSrc("iron_sword"), /^https:\/\/cdn\.jsdelivr\.net\/.+\/item\/iron_sword\.png$/);
  assert.ok(iconSrc("iron_sword").startsWith(TEX_BASE));
  assert.equal(iconSrc("minecraft:diamond"), iconSrc("diamond"));
  assert.match(iconSrc("player_head"), /^https:\/\/mc-heads\.net\/head\//);
  assert.equal(iconSrc("not valid!"), "/mc-icon/v2/not%20valid!", "invalid ids keep the route (it answers 404)");
  assert.equal(iconSrc("air"), "/mc-icon/v2/air", "air keeps the route (SVG fallback)");
  const page = nwebosMcPage({ title: "t", body: "<p>x</p>" });
  assert.ok(!/<img class="tx[^>]*src="\/mc-icon\//.test(page), "shell icons no longer use /mc-icon");
  assert.ok(/<img class="tx[^>]*src="https:\/\/cdn\.jsdelivr\.net\//.test(page), "shell icons use the texture URL");
}
// /api/me: one joined query, same shape; the old three-query path stays as a fallback.
{
  const { getUserWithPrefs, ME_SQL, sign } = await import("../src/discord-session.js");
  assert.match(ME_SQL, /FROM sessions s LEFT JOIN mc_links l .* LEFT JOIN user_prefs p /);
  const row = { discord_id: "123", username: "nils", global_name: "Nils", avatar: null, mc_name: "NilsMC", pref_id: "123", lang: "de", theme: "dark", sound: 1, boot: 0, reduced_motion: 0 };
  const sqls = [];
  const env = { DISCORD_CLIENT_ID: "a", DISCORD_CLIENT_SECRET: "b", SESSION_SECRET: "s", DB: { prepare: (q) => { sqls.push(q); return { bind: () => ({ first: async () => row }) }; } } };
  const req = new Request("https://x/api/me", { headers: { cookie: "nnf_session=" + encodeURIComponent(await sign(env, "sid1")) } });
  const got = await getUserWithPrefs(req, env);
  assert.equal(sqls.length, 1, "one D1 query");
  assert.deepEqual([got.user.id, got.user.name, got.mc_name, got.prefs], ["123", "Nils", "NilsMC", { lang: "de", theme: "dark", sound: 1, boot: 0, reduced_motion: 0 }]);
  row.pref_id = null; row.mc_name = null;
  assert.deepEqual([(await getUserWithPrefs(req, env)).mc_name, (await getUserWithPrefs(req, env)).prefs], [null, null], "no link, no prefs row");
  // Join fails (a table is missing on an old local DB): the sequential path answers.
  const calls = [];
  const env2 = { ...env, DB: { prepare: (q) => ({ bind: () => ({ first: async () => { calls.push(q); if (q.includes("LEFT JOIN")) throw new Error("no such table: user_prefs"); if (q.includes("FROM sessions")) return row; if (q.includes("mc_links")) return { mc_name: "Old" }; throw new Error("no such table"); } }) }) } };
  const fb = await getUserWithPrefs(req, env2);
  assert.deepEqual([fb.user.id, fb.mc_name, fb.prefs], ["123", "Old", null], "fallback path");
  assert.equal((await getUserWithPrefs(new Request("https://x/"), env)).user, null, "no cookie, no query");
}
// Chirp live refresh and the foreground session check use the throttled values.
{
  const js = fs.readFileSync(new URL("../public/design/nwebos.js", import.meta.url), "utf8");
  assert.match(js, /function newsDelay\(\) \{ return Date\.now\(\) - lastInput > 600000 \? 300000 : 180000; \}/);
  assert.ok(!/checkChangelog\(true\); \}, 120000/.test(js));
  // Focus and tab switches always recheck the session: a sign-in or rename elsewhere shows at once (T-75 kept this).
}
console.log("nwebos-unit ok");
// Neuigkeiten: one row per change, also when the mc changelog repeats a website change of that day (Design QA #115)
{ const titles = [...changelog("de").matchAll(/<li data-t="[^"]+">.*?<b>([^<]+)<\/b>/g)].map((m) => m[1]); assert.ok(titles.length > 0 && new Set(titles).size === titles.length, "changelog rows unique: " + titles.join(" | ")); }

// ---------- Chirp (src/chirp.js) ----------
{
  const q = (s) => new URLSearchParams(s);
  assert.deepEqual(CHIRP_FILTERS, ["all", "following", "games", "music", "reading", "updates", "guestbook"]);
  assert.deepEqual(CHIRP_VIEWS, ["search", "saved", "rss"]);
  assert.deepEqual(chirpView(q("")), { f: "all", view: "" });
  assert.deepEqual(chirpView(q("f=music")), { f: "music", view: "" });
  assert.deepEqual(chirpView(q("f=nope")), { f: "all", view: "" }, "unknown filters fall back to All");
  assert.deepEqual(chirpView(q("tab=guestbook")), { f: "guestbook", view: "" }, "old guestbook links land on the Guestbook filter");
  assert.deepEqual(chirpView(q("tab=changelog")), { f: "updates", view: "" }, "old Changelog links land on Updates");
  assert.deepEqual(chirpView(q("tab=rss")), { f: "all", view: "rss" });
  assert.deepEqual(chirpView(q("tab=saved")), { f: "all", view: "saved" });
  assert.deepEqual(chirpView(q("area=cardbound")), { f: "games", view: "" }, "Card Bound links keep ?area=");
  assert.deepEqual(chirpView(q("area=server")), { f: "updates", view: "" });
  assert.equal(chirpPost(q("post=cardbound:updates:card-3")), "cardbound:updates:card-3");
  assert.equal(chirpPost(q("post=" + encodeURIComponent('"><img src=x>'))), "", "a permalink is an entry ID, nothing else");
  assert.equal(chirpQuery(q("q=++new+++world+")), "new world");
  assert.equal(dayLabel("2026-12-16", "de"), "16.12.2026");
  assert.equal(dayLabel("2026-12-16", "en"), "16 Dec 2026", "English dates are English");
  const now = new Date("2026-12-16T12:00:00Z");
  const rows = [
    { id: 7, day: "2026-12-16", area: "website", title_de: "Startmenü passt", title_en: "Start menu fits", text_de: "", text_en: "", pr_url: "https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/321", change_type: "fixed", status: "live" },
    { id: 8, day: "2026-12-15", area: "server", title_de: "Neue Welt", title_en: "New world", text_de: "", text_en: "", pr_url: "", change_type: "new", status: "live" },
  ];
  const cb = Array.from({ length: 16 }, (_, i) => ({ day: "2026-12-16", area: "cardbound", title: "Card " + i, text: "", href: "https://cardbound.nwebnotfound.dev/updates/card-" + i, id: "cardbound:updates:card-" + i, published_at: now.getTime() - i }));
  const music2 = [1, 2].map((i) => ({ day: "2026-12-16", area: "music", title: "Track " + i, text: "Track", href: "/en/music?track=t" + i, id: "music-t" + i, published_at: now.getTime() - 100 - i }));
  const music5 = [1, 2, 3, 4, 5].map((i) => ({ day: "2026-12-14", area: "music", title: "Song " + i, text: "Track", href: "/en/music?track=s" + i, id: "music-s" + i, published_at: now.getTime() - 2 * 864e5 - i }));
  const n = chirpNews("en", now, rows, [...cb, ...music2, ...music5]);
  assert.match(n.home, /data-g="2026-12-16\/cardbound">.*?<b>(?:<a[^>]*>)?Card Bound(?:<\/a>)?<\/b>.*?<b class="ch-ti">16 updates<\/b>/, "16 Card Bound posts of one day become one post");
  assert.match(n.home, /data-g="2026-12-14\/music">.*?<b class="ch-ti">5 new tracks<\/b>/);
  assert.equal((n.home.match(/class="ch-gb" aria-expanded="false" aria-controls="chg-en-[^"]+-(?:cardbound|music)"/g) || []).length, 2, "two group toggles for the publications");
  assert.equal((n.home.match(/data-entry="cardbound:updates:card-/g) || []).length, 16, "every item is still in the group");
  assert.equal((n.home.match(/class="ch-row" data-t="music"/g) || []).length, 7, "two tracks stay single posts, five are grouped");
  assert.ok(n.home.includes("Start menu fits") && n.home.includes("New world") && n.home.includes("#321 ↗"), "one timeline: release notes with their PR link");
  assert.match(n.home, /<strong class="cl-type">Fixed<\/strong>/);
  assert.match(n.home, /<li data-f="updates" class="ch-row" data-t="website" data-entry="release-7">/);
  assert.match(n.home, /<audio controls preload="none" src="\/api\/studio\/t1\/0" aria-label="Play: Track 1"><\/audio>/, "a track plays in place and loads nothing before Play");
  assert.ok(!n.home.includes("data-ch-heart"), "no hearts or replies before the social data is there");
  // Pins: the real row inside the profile header (same look, one set of buttons in the timeline); a gone entry shows nothing.
  const pins = chirpNews("en", now, rows, [...cb, ...music2], { website: "release-7", cardbound: "cardbound:updates:card-3" });
  assert.match(pins.home, /data-ch-prof="website".*<ul class="ch-pinned"><li class="ch-row is-pinned" data-t="website">.*<p class="ch-pinl">Pinned<\/p>.*Start menu fits.*href="\/en\/chirp\?post=release-7"/s);
  assert.match(pins.home, /<ul class="ch-pinned">.*href="https:\/\/cardbound\.nwebnotfound\.dev\/updates\/card-3"/s);
  assert.equal((pins.home.match(/data-entry="cardbound:updates:card-3"/g) || []).length, 1, "the pinned copy has no entry id of its own");
  assert.ok(!chirpNews("en", now, rows, [...cb, ...music2], { website: "release-99", cardbound: "" }).home.includes("ch-pinned"));
  assert.ok(chirpNews("en", now, rows, [...cb, ...music2], { music: "music-t2" }).home.match(/p-music".*?<ul class="ch-pinned">.*?Track 2/s), "Music, Blog and Writing can pin too");
  assert.match(n.stamp, /Last updated <time datetime="2026-12-16">16 Dec 2026<\/time>/);
  // Visitors: posts join their day, replies to an official post hang under it, counts are plain numbers.
  const social = {
    ready: true, hearts: { "music-t1": 3 }, replies: { "music-t1": 1 },
    entries: [
      { id: 41, name: "Ada", message: "Hallo <b>", created_at: "2026-12-16 09:00:00", avatar: null, hearts: 2, replies: [{ id: 43, name: "Bo", message: "Hi Ada", created_at: "2026-12-16 09:30:00", avatar: null, hearts: 0 }] },
      { id: 42, name: "Cy", message: "Love it", created_at: "2026-12-16 10:00:00", avatar: null, hearts: 0, about: "music-t1" },
      { id: 44, name: "Di", message: "Old one", created_at: "2026-12-16 10:05:00", avatar: null, hearts: 0, about: "music-gone" },
      { id: 45, name: "Ed", message: "Old blog", created_at: "2026-12-16 10:06:00", avatar: null, hearts: 0, about: "blog-old-news" },
    ],
  };
  const s = chirpNews("en", now, rows, [...cb, ...music2], null, social);
  assert.match(s.home, /<li data-f="guestbook" class="ch-row ch-v" data-t="guestbook" data-entry="gb-41" data-gb-id="41">/);
  assert.ok(s.home.includes("Hallo &lt;b&gt;") && !s.home.includes("Hallo <b>"), "visitor text is escaped");
  assert.match(s.home, /data-entry="gb-41".*<ul class="ch-thread"><li class="ch-row ch-v re" data-t="guestbook" data-entry="gb-43"/s, "a reply follows its post");
  assert.match(s.home, /data-entry="music-t1".*<ul class="ch-thread"><li class="ch-row ch-v re"[^>]*data-entry="gb-42"/s, "a reply to an official post hangs under it");
  assert.equal((s.home.match(/data-entry="gb-42"/g) || []).length, 1, "and is not a post of its own");
  assert.match(s.home, /data-entry="gb-44"/, "a reply whose post is gone stays visible");
  assert.match(s.home, /data-entry="gb-44".*?Replying to an older song/s, "and says what kind of post it answered");
  assert.match(s.home, /data-entry="gb-45".*?Replying to an older <a href="\/en\/blog\/old-news">blog post<\/a>/s, "an old blog post is linked");
  assert.match(s.home, /data-ch-heart="music-t1" data-hearts="3" aria-pressed="false" aria-label="Heart: Track 1 · 3"/);
  assert.match(s.home, /data-ch-reply="music-t1" aria-label="Reply: Track 1">.*?<span>1<\/span>/);
  assert.equal(JSON.parse(s.home.match(/data-counts="([^"]+)"/)[1].replace(/&quot;/g, '"')).guestbook, 3, "counts cover visitor posts");
  // The whole window
  const page = chirp("en", { news: n, view: { f: "all", view: "" } });
  // Profiles are pages: /chirp/@handle. The picture and the name link there; the filter shows posts only, no cards.
  assert.match(page, /<a class="ch-av" href="\/en\/chirp\/@cardbound" data-ch-prof-go="cardbound" tabindex="-1" aria-hidden="true">/, "the picture links the profile page");
  assert.match(page, /<span class="ch-nm"><b><a href="\/en\/chirp\/@cardbound" data-ch-prof-go="cardbound" aria-label="Profile: Card Bound">Card Bound<\/a><\/b><span class="ch-ok" role="img"/, "the name links the profile; the mark sits in the same run, outside the link");
  assert.ok(!page.includes('class="ch-prof') && !page.includes("#prof-"), "no profile cards in the feed any more");
  assert.equal((page.match(/<article class="ch-pp[^>]*? hidden>/g) || []).length, 7, "the seven profiles wait hidden for the window, shown only on their own page");
  assert.deepEqual(Object.keys(HANDLE), ["nwebos", "minecraft", "pixelwall", "music", "blog", "writing", "cardbound"]);
  assert.equal(profilePath("de", "stories"), "/chirp/@writing"); assert.equal(profilePath("en", "website"), "/en/chirp/@nwebos");
  assert.equal(profileMeta("evil", "de"), null); assert.equal(profileMeta("constructor", "de"), null);
  assert.deepEqual([profileMeta("writing", "en").area, profileMeta("writing", "en").name, profileMeta("writing", "en").card], ["stories", "Writing", "writing"]);
  { const mf = chirp("en", { news: n, view: { f: "music", view: "" } });
    assert.ok(!mf.includes("ch-pp p-music\" id=\"prof-music\" data-ch-prof=\"music\" tabindex=\"-1\" aria-labelledby=\"pn-music\">"), "a filter does not open a profile");
    const m = chirp("en", { news: n, profile: "music" }), d = chirp("de", { news: chirpNews("de", now, rows, [...cb, ...music2]), profile: "music" });
    assert.match(m, /<article class="ch-pp p-music" id="prof-music" data-ch-prof="music" tabindex="-1" aria-labelledby="pn-music">/, "the open profile is not hidden");
    assert.equal((m.match(/<article class="ch-pp[^>]*? hidden>/g) || []).length, 6, "the other six wait hidden for the window");
    assert.match(m, /data-prof="music"/); assert.ok(!/<nav class="ch-tabs"[^>]*>.*aria-current="page".*<span class="ch-tools">/s.test(m.replace(/<span class="ch-tools">.*/s, '<span class="ch-tools">')), "no filter is marked");
    assert.match(m, /<h2 class="ch-pn" id="pn-music"><span class="ch-nm ch-nm--lg"><b>Music<\/b><span class="ch-ok"/, "name with the mark in the header");
    assert.match(m, /@music<\/p>/); assert.match(m, /href="\/en\/music">Media Player<\/a>/, "the profile opens the Media Player inside the desktop");
    assert.match(m, /data-ch-copy="https:\/\/nwebnotfound\.dev\/en\/chirp\/@music"/, "copy link names the page");
    assert.match(m, /<dt>Posts<\/dt><dd>7<\/dd>/, "posts counted from the loaded timeline");
    assert.ok(!m.includes("<dt>Hearts</dt>"), "unknown hearts are left out, never 0");
    assert.match(m, /<li hidden data-f="games" class="ch-grp" data-t="cardbound"/, "other sources are hidden without JS");
    assert.match(m, /<li data-f="music" class="ch-row" data-t="music"[^>]*>/); assert.match(m, /<p hidden data-f="games" class="hint"/, "the game's note is hidden");
    assert.match(m, /<p class="hint ch-end" data-ch-end="music">/, "a list end note for the open profile");
    assert.match(d, /<dt>Beiträge<\/dt>/); assert.match(d, /Zurück zu Chirp/); assert.match(d, /Benutzername <\/span>@music/); }
  { const cbPage = chirp("en", { news: chirpNews("en", now, rows, []), profile: "cardbound" });
    assert.match(cbPage, /The articles could not be loaded just now\./, "a Card Bound feed that fails says so, the header stays");
    assert.match(chirp("de", { news: chirpNews("de", now, rows, []), profile: "blog" }), /Hier ist noch nichts von Blog\./, "an empty profile has its own text"); }
  { const cap = chirpNews("en", now, rows, [...cb, ...Array.from({ length: 30 }, (_, i) => ({ day: "2026-12-1" + (i % 5), area: "blog", title: "P" + i, text: "", href: "/en/blog/p" + i, id: "blog-p" + i, published_at: now.getTime() - i }))]);
    assert.match(chirp("en", { news: cap, profile: "blog" }), /<dt>Posts<\/dt><dd>30\+<\/dd>/, "a full feed says 30+, never a made-up total");
    const hearts = chirpNews("en", now, rows, [...cb, ...music2], null, { ready: true, hearts: { "music-t1": 3, "music-t2": 2 }, replies: {}, entries: [] });
    assert.match(chirp("en", { news: hearts, profile: "music" }), /<dt>Hearts<\/dt><dd>5<\/dd>/); }
  // The name and the mark: one helper, the mark outside the link, the seal's box is its visible 12 by 12.
  assert.match(chirpName("Blog", true, { link: { href: "/chirp/@blog", area: "blog", label: "Profil: Blog" } }), /^<span class="ch-nm"><b><a [^>]*>Blog<\/a><\/b><span class="ch-ok"/);
  assert.match(chirpName("Nils <b>", false), /<b>Nils &lt;b&gt;<\/b>/); assert.match(chirpOfficial(true), /viewBox="1 1 12 12" width="12" height="12"/);
  // Every official source (also the Minecraft server and the pixel wall) has a profile: picture and name of every row are links.
  { const srcs = ["website", "server", "pixelwall", "blog", "music", "stories"], href = a => a === "blog" ? "/blog/x" : a === "music" ? "/music?track=x" : "/writing/x";
    const ex = ["blog", "music", "stories"].map((a, i) => ({ day: "2026-12-16", area: a, title: "Src " + a, text: "", href: href(a), id: a + "-e2e", published_at: now.getTime() - i }));
    const rel = ["website", "server", "pixelwall"].map((a, i) => ({ id: 900 + i, day: "2026-12-16", area: a, title_de: "Rel " + a, title_en: "Rel " + a, text_de: "", text_en: "", change_type: "new", pr_url: "" }));
    for (const lang of ["de", "en"]) { const html = chirp(lang, { news: chirpNews(lang, now, rel, ex) }), p = lang === "en" ? "/en" : "";
      for (const a of srcs) {
        assert.match(html, new RegExp(`<a class="ch-av" href="${p}/chirp/@\\w+" data-ch-prof-go="${a}"`), a + ": picture links " + lang);
        assert.match(html, new RegExp(`<b><a href="${p}/chirp/@\\w+" data-ch-prof-go="${a}"`), a + ": name links " + lang); }
      assert.ok(!/<span class="ch-av" aria-hidden/.test(html.replace(/<article class="ch-pp.*?<\/article>/gs, "")), "no source row keeps a plain picture " + lang);
      assert.ok(!/<p class="ch-by"><span class="ch-nm"><b>[^<]/.test(html.replace(/<article class="ch-pp.*?<\/article>/gs, "")), "no source row keeps a plain name " + lang); }
    assert.equal(profilePath("en", "server"), "/en/chirp/@minecraft"); assert.equal(profilePath("de", "pixelwall"), "/chirp/@pixelwall");
    assert.deepEqual([profileMeta("minecraft", "en").area, profileMeta("minecraft", "en").name, profileMeta("pixelwall", "de").name], ["server", "Minecraft server", "Pixelwand"]);
    for (const h of Object.keys(HANDLE)) assert.ok(profileMeta(h, "de") && profileMeta(h, "de").feed, "profile meta: " + h); }
  assert.match(page, /<nav class="ch-tabs" aria-label="Chirp">/);
  for (const f of CHIRP_FILTERS) assert.match(page, new RegExp(`href="/en/chirp${f === "all" ? "" : "\\?f=" + f}" data-ch-f="${f}"`), "a link per filter: " + f);
  assert.match(page, /data-ch-f="all" aria-current="page"/);
  for (const v of CHIRP_VIEWS) assert.match(page, new RegExp(`class="ch-tool" href="/en/chirp\\?tab=${v}" data-ch-view="${v}"`));
  assert.match(page, /<section class="ch-pane" data-ch-pane="home"><div class="ch-compose" data-gb-compose>/, "the composer sits above the timeline");
  assert.match(page, /next=https%3A%2F%2Fnwebnotfound\.dev%2Fen%2Fchirp/, "sign-in returns to Chirp");
  assert.match(page, /<section class="ch-pane" data-ch-pane="rss" hidden>/);
  assert.match(page, /<a class="ch-a" href="\/en\/chirp\?post=cardbound%3Aupdates%3Acard-3" data-ch-link/, "every entry has its own address");
  // Filters work without JS: the server hides other posts and empty days.
  const music = chirp("en", { news: n, view: { f: "music", view: "" } });
  assert.match(music, /data-ch-f="music" aria-current="page"/);
  assert.match(music, /<li hidden data-f="updates" class="ch-row" data-t="website"/);
  assert.match(music, /<li data-f="music" class="ch-row" data-t="music" data-entry="music-t1">/);
  assert.match(music, /<li hidden data-ch-fs="updates" data-ch-ts="[\w ]*">/, "a day without music is hidden");
  // Permalinks open All with the post marked, its group opened.
  const linked = chirp("en", { news: n, view: { f: "guestbook", view: "" }, post: "cardbound:updates:card-3" });
  assert.match(linked, /data-chirp data-f="all" data-view=""/, "a permalink opens the timeline that has the entry");
  assert.match(linked, /class="ch-grp open" data-t="cardbound" data-g="2026-12-16\/cardbound">.*?<button type="button" class="ch-gb" aria-expanded="true"/s);
  assert.equal((linked.match(/aria-current="true" class="ch-row is-post[^>]*data-entry="cardbound:updates:card-3"/g) || []).length, 1);
  assert.equal((linked.match(/ch-grp open/g) || []).length, 1, "other groups stay closed");
  const single = chirp("en", { news: n, post: "music-t1" });
  assert.equal((single.match(/ch-grp open/g) || []).length, 0, "a post outside a group opens none");
  const lost = chirp("en", { news: n, post: "release-999" });
  assert.ok(lost.includes("ch-gone") && !lost.includes("is-post"), "a missing entry says so");
  const found = chirp("en", { news: n, view: { f: "all", view: "search" }, q: "WORLD new" });
  assert.match(found, /data-ch-hits>1 result</);
  assert.match(found, /data-ch-results><li data-f="updates" class="ch-row" data-t="server"/);
  assert.match(chirp("de", { news: n, view: { f: "all", view: "search" }, q: '"><script>' }), /value="&quot;&gt;&lt;script&gt;"/);
  assert.match(chirp("en", { news: s, view: { f: "all", view: "search" }, q: "hallo" }), /data-ch-results><li data-f="guestbook" class="ch-row ch-v"[^>]*data-gb-id="41"/, "search covers visitor posts");
  for (const feed of ["https://nwebnotfound.dev/changelog/feed.xml", "https://nwebnotfound.dev/en/changelog/feed.xml", "https://nwebnotfound.dev/blog/feed.xml", "https://nwebnotfound.dev/en/blog/feed.xml", "https://nwebnotfound.dev/writing/feed.xml",
    "https://cardbound.nwebnotfound.dev/feed.xml", ...["news", "patch-notes", "cards", "expansions", "lore", "stories"].map((k) => `https://cardbound.nwebnotfound.dev/feeds/${k}.xml`)])
    assert.ok(page.includes(`data-copy-feed="${feed}"`), "RSS center lists " + feed);
  assert.equal((page.match(/data-copy-feed=/g) || []).length, 15, "no invented feeds");
  const de = chirp("de", { news: chirpNews("de", now, [], [], null, { ready: true, hearts: {}, replies: {}, entries: [] }) });
  assert.match(de, /Schreib Nils etwas\. Dein Beitrag und dein Discord-Name sind öffentlich\./);
  assert.match(de, /next=https%3A%2F%2Fnwebnotfound\.dev%2Fchirp"/);
  assert.match(de, /href="\/chirp\?f=guestbook" data-ch-f="guestbook">Gästebuch</);
}
// Review fixes: social not ready, long music ids, reply to an old post, following note without JS, hidden toggle without JS.
{
  const nowR = new Date("2026-12-16T12:00:00Z");
  const rows = [{ id: 7, day: "2026-12-16", area: "website", title_de: "Startmenü passt", title_en: "Start menu fits", text_de: "", text_en: "", pr_url: "", change_type: "fixed", status: "live" }];
  const longId = "music-" + "a1".repeat(24) + "b";   // 49 characters after the prefix
  const tracks = [{ day: "2026-12-16", area: "music", title: "Long", text: "Track", href: `/en/music?track=${longId.slice(6)}`, id: longId, published_at: nowR.getTime() - 100 }];
  // (a) not ready: no heart or reply buttons, visitor posts still render
  const notReady = chirpNews("en", nowR, rows, tracks, null, { ready: false, hearts: {}, replies: {}, entries: [{ id: 7, name: "Eve", message: "still here", created_at: "2026-12-16 09:00:00", avatar: null, hearts: 0 }] });
  assert.ok(!notReady.home.includes("data-ch-heart") && !notReady.home.includes("data-ch-reply"), "no social buttons when the social data is not ready");
  assert.ok(notReady.home.includes("still here") && notReady.home.includes('data-entry="gb-7"'), "visitor posts render without the social data");
  // (b) a reply to an official post that is not among the newest top-level rows still hangs under its post, count from replies
  const oldReply = chirpNews("en", nowR, rows, tracks, null, { ready: true, hearts: {}, replies: { [longId]: 1 }, entries: [{ id: 3, name: "Old", message: "late answer", created_at: "2026-11-01 09:00:00", avatar: null, hearts: 0, about: longId }] });
  assert.match(oldReply.home, new RegExp(`data-entry="${longId}".*<ul class="ch-thread"><li class="ch-row ch-v re"[^>]*data-entry="gb-3".*late answer`, "s"), "old reply stays under its post");
  assert.equal((oldReply.home.match(/late answer/g) || []).length, 1, "and is not a post of its own");
  assert.match(oldReply.home, new RegExp(`data-ch-reply="${longId}"[^>]*>.*?<span>1</span>`, "s"), "reply count matches");
  // (c) a long music id keeps its full id in the player, and the server's id pattern accepts it
  assert.ok(oldReply.home.includes(`src="/api/studio/${longId.slice(6)}/0"`), "player keeps the full track id");
  const postId = /const POST_ID = \/(.*)\/;/.exec(fs.readFileSync(new URL("../src/worker.js", import.meta.url), "utf8"));
  assert.ok(postId, "POST_ID found in worker.js");
  const POST_ID = new RegExp(postId[1]);
  assert.ok(POST_ID.test(longId) && POST_ID.test("music-" + "a".repeat(63)) && !POST_ID.test("music-" + "a".repeat(64)) && !POST_ID.test("music--x") && POST_ID.test("music-t1"), "POST_ID accepts long music ids, no more than 63");
  // (d) the following note is in the HTML for f=following, both languages; other filters leave it empty
  for (const [lg, text] of [["de", "Folge einem Profil"], ["en", "Follow a profile"]]) {
    const fol = chirp(lg, { news: chirpNews(lg, nowR, rows, tracks, null, null), view: { f: "following", view: "" } });
    assert.match(fol, new RegExp(`<p class="ch-none"[^>]*>${text}`), "following note without JS: " + lg);
    assert.match(chirp(lg, { news: chirpNews(lg, nowR, rows, tracks, null, null), view: { f: "all", view: "" } }), /<p class="ch-none"[^>]*><\/p>/, "empty note on other filters: " + lg);
  }
  // (e) without JS the group toggle is hidden (the list is open)
  assert.match(fs.readFileSync(new URL("../public/design/nwebos-chirp.css", import.meta.url), "utf8"), /\.no-js \.ch-chev,\.no-js \.ch-gb\{display:none\}/, ".no-js hides .ch-gb");
}
console.log("chirp unit ok");
// phone polish 3: no text glyphs in the player (iOS draws them as emoji), pixel icons, no made-up tracks
{ const m = music("de"); assert.match(m, /Noch keine Tracks/); assert.doesNotMatch(m, /<button|<input|Sommerloop|Hitzefrei/); }
{
  const origin = "https://nwebnotfound.dev";
  const loop = { type: "loop", id: "fixture", title: "<Fixture>", bpm: 120, key: "Am", tags: ["dry", "dry"] };
  const assets = (response) => ({ fetch(request) {
    assert.equal(request.url, origin + "/studio/index.json");
    return response;
  } });
  const populated = await studioCatalog(assets(Response.json({ v: 1, items: [
    loop, { ...loop, title: "Duplicate" }, { ...loop, id: "../unsafe" }, { ...loop, id: "beat", type: "beat" },
  ] })), origin);
  assert.deepEqual(populated, { loops: [{ id: "fixture", title: "<Fixture>", bpm: 120, key: "Am", tags: ["dry"] }], unavailable: false });
  assert.match(music("en", populated), /&lt;Fixture&gt;/);
  assert.doesNotMatch(music("en", populated), /<Fixture>|Duplicate|unsafe|data-loop="beat"/);
  assert.match(nwebosPage({ lang: "en" }), /data-studio-load><a href="\/en\/music">/);
  for (const response of [new Response(null, { status: 404 }), Response.json({ v: 1, items: [] })]) {
    assert.deepEqual(await studioCatalog(assets(response), origin), { loops: [], unavailable: false });
  }
  for (const response of [new Response(null, { status: 503 }), Response.json({ v: 2, items: [] })]) {
    const unavailable = await studioCatalog(assets(response), origin);
    assert.deepEqual(unavailable, { loops: [], unavailable: true });
    assert.match(music("de", unavailable), /konnte nicht geladen werden/);
  }
}
{ const sp = fs.readFileSync(new URL("../public/design/nwebos-icons.svg", import.meta.url), "utf8"); for (const k of ["play", "pause", "prev", "next", "shuffle", "repeat", "back", "close", "search"]) assert.ok(sp.includes(`id="i-c-${k}"`), k); }


// Cross-device sync (migration 0032): the server's shape rules (src/sync.js) and the client's merge rules (public/design/nwebos-sync.js).
{
  const { cleanSync, canonical, byteLength, BADGE_IDS, SYNC_MAX, PROGRESS_GOALS, CHIRP_AREAS, WALLPAPERS } = await import("../src/sync.js");
  const { badgeNames } = await import("../src/nwebos-apps.js");
  const vm = await import("node:vm");
  assert.deepEqual([...BADGE_IDS].sort(), Object.keys(badgeNames("de")).sort(), "sync badge ids = the album's ids");
  assert.deepEqual(CHIRP_AREAS.slice().sort(), Object.keys((await import("../src/chirp.js")).FILTER_OF).sort(), "sync follow areas = Chirp sources");
  // validation: canonical output, defaults, strictness
  assert.deepEqual(cleanSync("badges", { s: 5, p: { fuenf5: 3 }, b: { spin: 1700000000000, manager: 1 } }), { b: { manager: 1, spin: 1700000000000 }, p: { fuenf5: 3 }, s: 5 });
  assert.equal(canonical(cleanSync("badges", { b: { spin: 2, manager: 1 } })), '{"b":{"manager":1,"spin":2},"p":{},"s":0}', "keys are sorted, defaults filled");
  assert.deepEqual(cleanSync("badges", { b: { wordsmith: -1 } }).b, { wordsmith: -1 });
  for (const bad of [null, [], "x", { x: 1 }, { b: { hax: 1 } }, { b: { spin: 0 } }, { b: { spin: -1 } }, { b: { spin: 1.5 } }, { b: { spin: "1" } }, { b: [] }, { p: { pixel: 11 } }, { p: { boot: 1 } }, { p: { fuenf5: -1 } }, { s: 16 }, { s: -1 }, { s: 1.5 }, { b: { spin: 1 }, extra: 1 }])
    assert.equal(cleanSync("badges", bad), null, JSON.stringify(bad));
  assert.equal(cleanSync("nope", {}), null);
  assert.equal(cleanSync("__proto__", {}), null);
  assert.deepEqual(cleanSync("desk", { c: { w: ["studio", 5] } }), { c: { w: ["studio", 5] } });
  for (const bad of [{ c: { w: ["mars", 1] } }, { c: { w: [null, 1] } }, { c: { x: ["meadow", 1] } }, { c: { w: ["meadow"] } }, { c: { w: ["meadow", -1] } }, { c: { w: ["meadow", 1.5] } }, { c: { w: ["meadow", 1, 2] } }, { d: {} }])
    assert.equal(cleanSync("desk", bad), null, JSON.stringify(bad));
  assert.deepEqual(cleanSync("chirp", { c: { "s:blog-a": ["Titel", 9], "f:blog": ["blog-b", 7], "f:music": [null, 3], "s:gb-12": [null, 4], "f:guestbook": ["", 1] } }).c["f:music"], [null, 3]);
  for (const bad of [{ c: { "f:nope": ["x", 1] } }, { c: { "s:": ["x", 1] } }, { c: { "s:a b": ["x", 1] } }, { c: { "s:<x>": ["x", 1] } }, { c: { "s:a": ["", 1] } }, { c: { "s:a": ["x".repeat(61), 1] } }, { c: { "s:a": ["x\u0000", 1] } }, { c: { "f:blog": ["x".repeat(81), 1] } }, { c: { "s:a": [5, 1] } }, { c: { "x:a": ["x", 1] } }, { c: { "s:a": "x" } }, { c: [] }])
    assert.equal(cleanSync("chirp", bad), null, JSON.stringify(bad));
  const many = (n, dead) => ({ c: Object.fromEntries(Array.from({ length: n }, (_, i) => ["s:p" + i, [dead ? null : "t", i]])) });
  assert.ok(cleanSync("chirp", many(200, false)) && !cleanSync("chirp", many(201, false)), "saved cap 200");
  assert.ok(cleanSync("chirp", many(40, true)) && !cleanSync("chirp", many(41, true)), "tombstone cap 40");
  assert.ok(byteLength(canonical(cleanSync("chirp", { c: { "s:a": ["Ä".repeat(60), 1] } }))) > 100 && SYNC_MAX === 8192);
  assert.equal(PROGRESS_GOALS.pixel, 10); assert.deepEqual(WALLPAPERS, ["meadow", "studio", "solid"]);

  // the client's rules, run the way a browser would load the file (no document: only the pure part is set up)
  const win = {}; vm.runInNewContext(fs.readFileSync(new URL("../public/design/nwebos-sync.js", import.meta.url), "utf8"), { window: win });
  const S = win.NwebSync.core, same = (a, b, m) => assert.equal(S.stable(a), S.stable(b), m);   // objects from the other realm: compare by value
  // badges: earliest date, dateless -1 loses to a date, progress max, Studio B bits add up, order does not matter
  const A = { b: { spin: 500, manager: 100, wordsmith: -1 }, p: { fuenf5: 2 }, s: 1 }, B = { b: { spin: 300, boot: 9, wordsmith: 700 }, p: { fuenf5: 4, pixel: 1 }, s: 6 };
  same(S.mergeBadges(A, B), { b: { spin: 300, manager: 100, wordsmith: 700, boot: 9 }, p: { fuenf5: 4, pixel: 1 }, s: 7 });
  assert.equal(S.stable(S.mergeBadges(A, B)), S.stable(S.mergeBadges(B, A)), "commutative");
  assert.equal(S.stable(S.mergeBadges(A, S.mergeBadges(A, B))), S.stable(S.mergeBadges(A, B)), "idempotent: a replay changes nothing");
  same(S.mergeBadges({ b: { wordsmith: -1 } }, { b: { wordsmith: -1 } }).b, { wordsmith: -1 });
  same(S.mergeBadges(null, undefined), { b: {}, p: {}, s: 0 });
  assert.ok(Object.keys(cleanSync("badges", S.mergeBadges(A, B)).b).length === 4, "the merge result passes the server's validation");
  // cells: the newer stamp wins per key, a tombstone wins when newer, ties are decided the same way on both sides
  const X = { "f:blog": ["blog-1", 10], "s:a": ["Alt", 5], "s:b": [null, 8] }, Y = { "f:blog": ["blog-2", 20], "s:a": [null, 6], "s:b": ["Neu", 7], "s:c": ["C", 1] };
  same(S.mergeCells(X, Y), { "f:blog": ["blog-2", 20], "s:a": [null, 6], "s:b": [null, 8], "s:c": ["C", 1] });
  assert.equal(S.stable(S.mergeCells(X, Y)), S.stable(S.mergeCells(Y, X)), "different stamps: the same result in either order");
  same(S.mergeCells({ "s:a": ["x", 3] }, { "s:a": ["y", 3] }), { "s:a": ["y", 3] }, "a tie: the account (second argument) wins");
  same(S.mergeCells(S.mergeCells(X, Y), Y), S.mergeCells(X, Y), "idempotent");
  same(S.mergeCells({ w: ["meadow", 0] }, { w: ["solid", 4] }), { w: ["solid", 4] }, "the account's stamped value beats a device that never synced (0)");
  same(S.mergeCells({ w: ["meadow", 0] }, { w: ["solid", 0] }), { w: ["solid", 0] }, "two never-synced devices: whoever uploaded first is the account's value");
  // stamping: unchanged values keep their stamp, changes get `now`, removals become tombstones, a never-synced device stamps 0
  const marks = {};
  same(S.stamp({ "s:a": "A", "s:n": "N" }, { "s:a": ["A", 5], "s:z": ["Z", 6], "s:t": [null, 2] }, marks, 99), { "s:a": ["A", 5], "s:n": ["N", 99], "s:z": [null, 99], "s:t": [null, 2] });
  same(S.stamp({ w: "solid" }, null, {}, 99), { w: ["solid", 0] });
  const m2 = { "s:n": 99 }; same(S.stamp({ "s:n": "N" }, {}, m2, 123)["s:n"], ["N", 99], "a stamp stays stable until it is synced");
  // trimming: caps first, then the oldest go until the text fits; the result still passes the server
  const big = { c: {} }; for (let i = 0; i < 260; i++) big.c["s:post-" + i] = ["T".repeat(60), i + 1];
  const small = S.trim("chirp", big), kept = Object.keys(small.c);
  assert.ok(S.stable(small).length <= 7600 && kept.length < 200 && kept.includes("s:post-259") && !kept.includes("s:post-0"), "newest saved posts survive the size limit");
  assert.ok(cleanSync("chirp", small) && byteLength(canonical(cleanSync("chirp", small))) <= SYNC_MAX);
  const dead = { c: {} }; for (let i = 0; i < 50; i++) dead.c["s:d" + i] = [null, i];
  assert.equal(Object.keys(S.trim("chirp", dead).c).length, 40);
  same(S.trim("desk", { c: { w: ["solid", 1] } }), { c: { w: ["solid", 1] } });
  assert.ok(S.isEmpty("badges", { b: {}, p: {}, s: 0 }) && !S.isEmpty("badges", { b: {}, p: {}, s: 1 }) && S.isEmpty("chirp", { c: {} }) && !S.isEmpty("desk", { c: { w: ["solid", 0] } }));

  // games (unfinished Five / Pixel Mines rounds): strict shapes, canonical key order, the client's check equals the server's
  {
    const F = { w: "0a1b2c3d4e", v: "de", n: 7, g: ["SONNE", "BLÄTT"] }, Mn = { v: "9x9", s: 42, n: 9, b: "0123456789abcdef".repeat(6).slice(0, 81) };
    const ok = cleanSync("games", { c: { mines: [Mn, 5], five: [F, 6] } });
    assert.equal(canonical(ok), '{"c":{"five":[{"g":["SONNE","BLÄTT"],"n":7,"v":"de","w":"0a1b2c3d4e"},6],"mines":[{"b":"' + Mn.b + '","n":9,"s":42,"v":"9x9"},5]}}', "games: sorted keys, canonical text");
    assert.deepEqual(cleanSync("games", { c: { five: [null, 9] } }), { c: { five: [null, 9] } }, "a finished round is an empty cell");
    assert.deepEqual(cleanSync("games", {}), { c: {} });
    const badFive = [{ ...F, v: "fr" }, { ...F, n: 0 }, { ...F, n: 2 ** 31 }, { ...F, n: 1.5 }, { ...F, w: "0A1B2C3D4E" }, { ...F, w: "0a1b2c3d4" }, { ...F, g: [] }, { ...F, g: ["SONNE", "SONNE", "SONNE", "SONNE", "SONNE", "SONNE"] },
      { ...F, g: ["sonne"] }, { ...F, g: ["SONN"] }, { ...F, v: "en", g: ["BLÄTT"] }, { ...F, g: "SONNE" }, { ...F, x: 1 }, (({ w, ...r }) => r)(F), [F]];
    const badMines = [{ ...Mn, v: "16x16" }, { ...Mn, s: 1000 }, { ...Mn, s: -1 }, { ...Mn, b: Mn.b.slice(1) }, { ...Mn, b: Mn.b.slice(1) + "g" }, { ...Mn, b: Mn.b.toUpperCase() }, { ...Mn, n: "9" }, { ...Mn, extra: 1 }];
    for (const bad of badFive) { assert.equal(cleanSync("games", { c: { five: [bad, 1] } }), null, "five " + JSON.stringify(bad)); assert.equal(S.okGame("five", bad), false, "client five " + JSON.stringify(bad)); }
    for (const bad of badMines) { assert.equal(cleanSync("games", { c: { mines: [bad, 1] } }), null, "mines " + JSON.stringify(bad)); assert.equal(S.okGame("mines", bad), false, "client mines " + JSON.stringify(bad)); }
    assert.ok(S.okGame("five", F) && S.okGame("mines", Mn) && S.okGame("five", { ...F, v: "en", g: ["CLOUD"] }), "the client accepts what the server accepts");
    for (const bad of [{ c: { chess: [null, 1] } }, { c: { __proto__: null, five: [F, -1] } }, { c: { five: [F] } }, { c: { five: [F, 1, 2] } }, { c: [] }, { x: {} }, { c: { five: ["F", 1] } }])
      assert.equal(cleanSync("games", bad), null, JSON.stringify(bad));
    assert.equal(cleanSync("games", JSON.parse('{"c":{"__proto__":[null,1]}}')), null, "no prototype keys");
    // merge: the newest move wins per game; a finished round (null) newer than a save clears it on the other device; ties: the account
    const G = (f, m) => ({ c: { ...(f ? { five: f } : {}), ...(m ? { mines: m } : {}) } });
    same(S.merge("games", G([F, 10], [Mn, 4]), G([null, 12], [Mn, 3])), G([null, 12], [Mn, 4]), "finished elsewhere later: cleared; the newer Mines board stays");
    same(S.merge("games", G([F, 20]), G([null, 12])), G([F, 20]), "a round started after the other device finished survives");
    same(S.merge("games", G([F, 5]), G([{ ...F, g: ["SONNE"] }, 5])), G([{ ...F, g: ["SONNE"] }, 5]), "tie: the account's round wins");
    same(S.merge("games", G(null, [Mn, 1]), G([F, 2])), G([F, 2], [Mn, 1]), "each game on its own");
    assert.ok(cleanSync("games", S.merge("games", G([F, 10], [Mn, 4]), G([null, 12]))), "the merge result passes the server");
    same(S.gameCells({ five: [F, 3], mines: [{ ...Mn, s: 5000 }, 3], chess: [null, 1], x: 1 }), { five: [F, 3] }, "a stored round the server would refuse never leaves the device");
    same(S.trim("games", G([F, 1])), G([F, 1])); assert.ok(S.isEmpty("games", { c: {} }) && !S.isEmpty("games", G([null, 1])));
  }

  // Two devices and one account, end to end: the real client file, the real handler (src/profile-v3.js), a fake D1 table.
  {
    const { makeProfile } = await import("../src/profile-v3.js");
    const rows = new Map(); let reads = 0, writes = 0;
    const DB = { prepare: (sql) => ({ bind: (...a) => ({
      first: async () => { reads++; return rows.get(a[1]) || null; },
      all: async () => { reads += rows.size; return { results: [...rows].map(([ns, r]) => ({ ns, rev: r.rev, json: r.json })) }; },
      run: async () => {
        if (/^INSERT OR IGNORE INTO user_sync/.test(sql)) { if (rows.has(a[1])) return { meta: { changes: 0 } }; writes++; rows.set(a[1], { rev: 1, json: a[2] }); return { meta: { changes: 1 } }; }
        if (/^UPDATE user_sync/.test(sql)) { const r = rows.get(a[3]); if (!r || r.rev !== a[4]) return { meta: { changes: 0 } }; writes++; rows.set(a[3], { rev: r.rev + 1, json: a[0] }); return { meta: { changes: 1 } }; }
        throw new Error("unexpected SQL " + sql);
      } }) }) };
    let uid = "42";
    const P = makeProfile({ json: (b, s = 200, h = {}) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", ...h } }), getUser: async () => ({ id: uid }), MAIN: "nwebnotfound.dev" });
    const env = { DB };
    let posted = 0, foreign = 0;
    function device(start) {
      const ls = new Map(Object.entries(start.ls || {})), timers = [], found = { b: { ...(start.badges || {}) }, p: {} }, events = [];
      const win = { NwebOS: { syncBadges: () => ({ b: { ...found.b }, p: { ...found.p } }), adoptBadges: (b, p) => { let c = false; for (const [k, v] of Object.entries(b)) if (!(k in found.b) || (v > 0 && v < found.b[k])) { found.b[k] = v; c = true; } return c; } } };
      const ctx = { window: win, localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
        document: { documentElement: { dataset: {} }, visibilityState: "visible", addEventListener() {}, dispatchEvent: (e) => events.push(e.detail.ns) }, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o.detail; } },
        addEventListener() {}, setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: (i) => { if (i) timers[i - 1] = null; },
        fetch: async (url, init) => { posted++; return P.sync(new Request("https://nwebnotfound.dev" + url, { method: init.method, headers: { ...init.headers, origin: "https://nwebnotfound.dev" }, body: init.body }), env); } };
      vm.runInNewContext(fs.readFileSync(new URL("../public/design/nwebos-sync.js", import.meta.url), "utf8"), ctx);
      return { ls, found, events, S: win.NwebSync, ready: async () => { for (const f of timers.splice(0)) if (f) f(); await new Promise((r) => setTimeout(r, 20)); } };
    }
    const pull = async () => await P.syncRead(env, uid);
    const A = device({ badges: { manager: 100 }, ls: { "nwebos.chirp.saved": JSON.stringify([{ id: "blog-x", title: "X", href: "/blog/x" }]), "nwebos.chirp.follow": JSON.stringify({ blog: "blog-9" }), "nwebos.wallpaper": "studio", "nwebos.studio-b.v1": "1" } });
    A.S.session({ id: uid }, await pull()); await A.ready();
    assert.deepEqual([...rows.keys()].sort(), ["badges", "chirp", "desk"], "the guest's discoveries are uploaded once on sign-in");
    assert.equal(posted, 3);
    // a second device with its own local state: the account's wallpaper wins, everything else is added both ways
    const B = device({ badges: { spin: 50 }, ls: { "nwebos.chirp.saved": JSON.stringify([{ id: "blog-y", title: "Y" }]), "nwebos.wallpaper": "solid", "nwebos.studio-b.v1": "2" } });
    B.S.session({ id: uid }, await pull());
    assert.equal(B.found.b.manager, 100, "a badge found on device A shows on device B");
    assert.equal(B.ls.get("nwebos.wallpaper"), "studio", "the account's wallpaper wins on a device that never synced");
    assert.equal(B.ls.get("nwebos.studio-b.v1"), "3", "Studio B bits add up");
    assert.deepEqual(JSON.parse(B.ls.get("nwebos.chirp.saved")).map((x) => x.id).sort(), ["blog-x", "blog-y"]);
    assert.equal(JSON.parse(B.ls.get("nwebos.chirp.follow")).blog, "blog-9");
    assert.ok(B.events.includes("badges") && B.events.includes("chirp") && B.events.includes("desk"), "the windows are told to repaint");
    await B.ready();
    A.S.session({ id: uid }, await pull());     // a reload of A, later
    assert.equal(A.found.b.spin, 50, "and the other way round");
    // nothing changed: no request, no write
    const p0 = posted, w0 = writes; await A.ready(); A.S.touch("badges"); await A.ready(); A.S.touch("chirp"); A.S.touch("desk"); await A.ready();
    assert.equal(posted, p0, "an unchanged namespace is not sent"); assert.equal(writes, w0);
    // a stale revision (both devices unsaved from the same row) is re-pulled, merged and retried once
    A.ls.set("nwebos.chirp.saved", JSON.stringify([{ id: "blog-a2", title: "A2" }, ...JSON.parse(A.ls.get("nwebos.chirp.saved"))]));
    B.ls.set("nwebos.chirp.saved", JSON.stringify([{ id: "blog-b2", title: "B2" }, ...JSON.parse(B.ls.get("nwebos.chirp.saved"))]));
    B.S.touch("chirp"); await B.ready();
    const rev = rows.get("chirp").rev; A.S.touch("chirp"); await A.ready();
    assert.equal(rows.get("chirp").rev, rev + 1, "one conflict, one retry, one write");
    const ids = Object.keys(JSON.parse(rows.get("chirp").json).c).filter((k) => k.startsWith("s:")).sort();
    assert.deepEqual(ids, ["s:blog-a2", "s:blog-b2", "s:blog-x", "s:blog-y"], "both devices' saves survive");
    assert.ok(JSON.parse(A.ls.get("nwebos.chirp.saved")).some((x) => x.id === "blog-b2"), "the retrying device adopted the other's post");
    // unsaving travels (tombstone), and a stale second device does not bring the post back
    B.ls.set("nwebos.chirp.saved", JSON.stringify(JSON.parse(B.ls.get("nwebos.chirp.saved")).filter((x) => x.id !== "blog-x")));
    await new Promise((r) => setTimeout(r, 2)); B.S.touch("chirp"); await B.ready();
    assert.equal(JSON.parse(rows.get("chirp").json).c["s:blog-x"][0], null);
    A.S.session({ id: uid }, await pull());
    assert.ok(!JSON.parse(A.ls.get("nwebos.chirp.saved")).some((x) => x.id === "blog-x"), "an unsaved post is gone on the other device");
    // a new wallpaper on A reaches B at the next load
    A.ls.set("nwebos.wallpaper", "meadow"); await new Promise((r) => setTimeout(r, 2)); A.S.touch("desk"); await A.ready();
    B.S.session({ id: uid }, await pull()); assert.equal(B.ls.get("nwebos.wallpaper"), "meadow");
    // an unfinished round follows the account; finishing it on one device clears it on the other; the newest move wins
    {
      const R = "nwebos.games.resume", F1 = { g: ["SONNE"], n: 5, v: "de", w: "0a0b0c0d0e" }, F2 = { ...F1, g: ["SONNE", "BLATT"] }, M1 = { b: "0".repeat(81), n: 3, s: 12, v: "9x9" };
      const now = Date.now(), res = (d) => JSON.parse(d.ls.get(R) || "{}");
      A.ls.set(R, JSON.stringify({ five: [F1, now], mines: [M1, now] })); A.S.touch("games"); await A.ready();
      assert.equal(JSON.parse(rows.get("games").json).c.five[0].g[0], "SONNE", "A's round is on the account");
      B.S.session({ id: uid }, await pull());
      assert.deepEqual(res(B).five, [F1, now], "device B gets A's round"); assert.ok(B.events.includes("games"), "the game windows are told");
      B.ls.set(R, JSON.stringify({ ...res(B), five: [null, now + 50] })); B.S.touch("games"); await B.ready();   // B finishes Five
      A.ls.set(R, JSON.stringify({ ...res(A), five: [F2, now + 20] }));                                          // A's older move, never sent
      A.S.session({ id: uid }, await pull());
      assert.deepEqual(res(A).five, [null, now + 50], "a round finished on B is cleared on A, even with an older unsent move there");
      assert.deepEqual(res(A).mines, [M1, now], "Pixel Mines is untouched");
      await A.ready();
      A.ls.set(R, JSON.stringify({ ...res(A), mines: [{ ...M1, s: 30 }, now + 90] })); A.S.touch("games"); await A.ready();
      B.ls.set(R, JSON.stringify({ ...res(B), mines: [{ ...M1, s: 20 }, now + 60] }));
      B.S.session({ id: uid }, await pull());
      assert.equal(res(B).mines[0].s, 30, "the newest board wins");
      assert.ok(cleanSync("games", JSON.parse(rows.get("games").json)), "the stored row is valid");
    }
    // the stored text is canonical and within the limit; a different account on the same device starts as a new device
    for (const r of rows.values()) assert.ok(byteLength(r.json) <= SYNC_MAX);
    const before = rows.size; uid = "43"; rows.clear();
    A.S.session({ id: "43" }, {}); await A.ready();
    assert.equal(before, 4); assert.ok(rows.has("badges"), "another account on the same device uploads this device's discoveries as a new device");
    uid = "42";
  }

  // The Worker can ship before migration 0032: no table = a calm answer (no throw, so no 500 and no error log), and the client stops for the page.
  {
    const { makeProfile } = await import("../src/profile-v3.js");
    const gone = () => { throw new Error("D1_ERROR: no such table: user_sync: SQLITE_ERROR"); };
    const env = { DB: { prepare: () => ({ bind: () => ({ first: async () => gone(), all: async () => gone(), run: async () => gone() }) }) } };
    const P = makeProfile({ json: (b, s = 200, h = {}) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", ...h } }), getUser: async () => ({ id: "42" }), MAIN: "nwebnotfound.dev" });
    const write = (body) => P.sync(new Request("https://nwebnotfound.dev/api/profile/sync", { method: "POST", headers: { origin: "https://nwebnotfound.dev" }, body: JSON.stringify(body) }), env);
    const r = await write({ ns: "desk", rev: 0, json: { c: { w: ["solid", 0] } } });
    assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: false, unavailable: true });
    assert.deepEqual(await P.syncRead(env, "42"), { off: true }, "/api/me?sync=1 says so instead of pretending the account has no rows");
    await assert.rejects(P.sync(new Request("https://nwebnotfound.dev/api/profile/sync", { method: "POST", headers: { origin: "https://nwebnotfound.dev" }, body: JSON.stringify({ ns: "desk", rev: 0, json: { c: { w: ["solid", 0] } } }) }), { DB: { prepare: () => ({ bind: () => ({ first: async () => { throw new Error("D1_ERROR: network lost"); } }) }) } }), /network lost/, "other database errors are still errors");
    // the client: `off` from /api/me, or an `unavailable` answer, ends every send for the page
    for (const via of ["me", "post"]) {
      let posted = 0; const timers = [];
      const ls = new Map([["nwebos.wallpaper", "solid"], ["nwebos.chirp.saved", JSON.stringify([{ id: "blog-x", title: "X" }])]]);
      const win = { NwebOS: { syncBadges: () => ({ b: {}, p: {} }), adoptBadges: () => false } };
      const ctx = { window: win, localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
        document: { documentElement: { dataset: {} }, visibilityState: "visible", addEventListener() {}, dispatchEvent() {} }, CustomEvent: class { constructor(t, o) { this.detail = o.detail; } },
        addEventListener() {}, setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: (i) => { if (i) timers[i - 1] = null; },
        fetch: async (url, init) => { posted++; return write(JSON.parse(init.body)); } };
      vm.runInNewContext(fs.readFileSync(new URL("../public/design/nwebos-sync.js", import.meta.url), "utf8"), ctx);
      const run = async () => { for (const f of timers.splice(0)) if (f) f(); await new Promise((r) => setTimeout(r, 20)); };
      win.NwebSync.session({ id: "42" }, via === "me" ? await P.syncRead(env, "42") : {}); await run();
      if (via === "post") assert.equal(posted, 1, "the first send finds out; the other namespaces are not tried");
      win.NwebSync.touch("desk"); win.NwebSync.touch("chirp"); win.NwebSync.touch("badges"); await run();
      assert.equal(posted, via === "post" ? 1 : 0, "no further requests this page (" + via + ")");
    }
  }
}

// ---- Menu bars (T-84, public/design/nwebos-menus.js): every tree in both languages, guest and admin ----
{
  const vm = await import("node:vm");
  const win = {};
  vm.runInNewContext(fs.readFileSync(new URL("../public/design/nwebos-menus.js", import.meta.url), "utf8"), { window: win });
  const M = win.NwebOSMenus;
  // A stand-in for the page: every selector finds an element in its default state.
  const node = (text) => ({ textContent: text, firstChild: { nodeType: 3, textContent: text }, hidden: false, disabled: false, open: true, dataset: { paneEd: "w" }, offsetParent: {},
    style: { getPropertyValue: () => "" }, getAttribute: () => "true", closest: () => null, click() {}, focus() {}, cloneNode() { return this; }, classList: { contains: () => false } });
  const ctxFor = (lang, admin, phone = false) => ({ lang, mac: false, phone, title: "App", admin, edit: admin ? () => {} : null,
    $: () => node("x"), $$: () => [node("Alpha"), node("Beta"), node("Gamma")], shown: () => true, take: () => ({ href: "/blog/feed.xml" }),
    path: (p) => (lang === "en" ? "/en" : "") + p, bare: () => "/admin", isMax: () => false,
    open() {}, close() {}, minimize() {}, toggleMax() {}, subscribe() {}, help() {}, copy() {}, terminal() {}, shortcuts() {}, about() {} });
  const RESERVED = ["Mod+KeyT", "Mod+KeyN", "Mod+KeyW", "Mod+KeyQ", "Mod+Tab", "Mod+KeyL", "Mod+KeyD", "Mod+KeyH", "Mod+KeyJ", "Mod+KeyO", "Mod+KeyU", "Mod+KeyR", "F5", "F11", "F12", "Alt+ArrowLeft", "Alt+ArrowRight", "Alt+Home", "Mod+Plus", "Mod+Minus", "Mod+Digit0"];
  const ADMIN_ONLY = new Set(["edit-page", "edit-projects", "new-post", "manage", "moderate"]);
  const apps = Object.keys(M.defs);
  assert.ok(["about", "portfolio", "blog", "blog-post", "chirp-post", "writing", "chapter", "text", "chirp", "music", "terminal", "trash", "mines", "five", "profile", "admin", "blog-edit"].every((k) => apps.includes(k)), "every app window has a definition");
  for (const k of apps) for (const admin of [false, true]) for (const lang of ["de", "en"]) {
    const tree = M.build(k, ctxFor(lang, admin)), i = lang === "en" ? 1 : 0, where = `${k} ${lang}${admin ? " admin" : ""}`;
    assert.equal(tree.menus.at(-1).id, "help", where + ": Help is last");
    assert.equal(tree.menus[0].id, "file", where + ": File is first");
    const tops = new Set();
    for (const m of tree.menus) {
      const top = M.label(m.label[i]);
      assert.ok(top.key && !tops.has(top.key), `${where}: menu title ${top.text} needs its own access key`); tops.add(top.key);
      const keys = new Set();
      for (const it of m.items) {
        if (it.type === "sep") continue;
        assert.ok(Array.isArray(it.label) && it.label[0] && it.label[1], `${where}/${it.id}: German and English label`);
        if (!admin) assert.ok(!ADMIN_ONLY.has(it.id), `${where}: ${it.id} is admin only`);
        if (it.dynamic) continue;
        assert.equal((it.label[i].replace(/&&/g, "").match(/&/g) || []).length, 1, `${where}/${it.id}: exactly one access key in ${it.label[i]}`);
        const key = M.label(it.label[i]).key;
        assert.ok(!keys.has(key), `${where}/${m.id}: access key ${key} used twice (${it.label[i]})`); keys.add(key);
      }
    }
    const chords = new Map();
    for (const m of tree.menus) for (const it of m.items) {
      if (!it.keys) continue;
      for (const mac of [false, true]) {
        const c = M.parse(it.keys, mac), win2 = typeof it.keys === "object" ? it.keys.win : it.keys;
        assert.ok(c, `${where}/${it.id}: chord parses`);
        const id = JSON.stringify([c, it.scope || "window", mac]);
        assert.ok(!chords.has(id) || chords.get(id) === it.id, `${where}: ${it.id} and ${chords.get(id)} share a key`); chords.set(id, it.id);
        if (!mac) assert.ok(!(c.ctrl && c.alt), `${where}/${it.id}: no Ctrl+Alt (AltGr on German keyboards)`);
        if (!it.native) assert.ok(!RESERVED.includes(win2), `${where}/${it.id}: ${win2} belongs to the browser`);
      }
      if (it.scope === "bare") assert.ok(!["five", "terminal", "blog-edit", "admin"].includes(k), `${where}: no plain keys where people type`);
    }
  }
  // Admin items never reach a visitor; the shared tails are always there and never on a phone where they make no sense.
  const aboutRow = (title, lang = "de") => M.build("blog-post", { ...ctxFor(lang, false), title }).menus.at(-1).items.find((it) => it.id === "about").label[lang === "en" ? 1 : 0];
  assert.equal(M.label(aboutRow("Q&A: Tom & Jerry")).text, "Über diese Seite …", "reader title never leaks into the About row");
  assert.equal(M.label(aboutRow("Q&A", "en")).text, "About this window …");
  assert.equal(M.label(aboutRow("Über mich")).text, "Über mich …", "About app: no doubled Über");
  assert.equal(M.label(aboutRow("Über mich")).key, "b");
  assert.equal(M.label(aboutRow("About me", "en")).text, "About me …");
  assert.equal(M.label(aboutRow("About Q&A", "en")).text, "About Q&A …", "& in a title stays literal");
  assert.ok(!M.build("about", ctxFor("de", false)).menus.some((m) => m.id === "edit"), "About: no Edit menu for visitors");
  assert.ok(M.build("about", ctxFor("de", true)).menus.some((m) => m.id === "edit"), "About: Edit for the owner");
  const phone = M.build("blog-post", ctxFor("de", false, true)).menus;
  assert.ok(!phone.some((m) => m.items.some((it) => ["min", "max", "keys"].includes(it.id))), "phone sheet: no Minimise, Maximise or shortcut list");
  assert.equal(phone.find((m) => m.id === "view").phoneFirst, true, "readers list View first on phones");
  // Labels follow the UI language and the platform.
  assert.equal(M.fmt("Mod+Shift+Digit7", "de", false), "Strg+Umschalt+7");
  assert.equal(M.fmt("Mod+Shift+Digit7", "en", false), "Ctrl+Shift+7");
  assert.equal(M.fmt("Mod+Shift+Digit7", "en", true), "⇧⌘7");
  assert.equal(M.fmt("Alt+Shift+ArrowDown", "de", false), "Alt+Umschalt+↓");
  assert.equal(M.fmt("Alt+Shift+KeyL", "en", false), "Alt+Shift+L");
  assert.equal(M.fmt("Delete", "de", false), "Entf");
  assert.equal(M.fmt({ win: "Ctrl+Shift+Digit2", mac: "Cmd+Alt+Digit2" }, "de", true), "⌥⌘2");
  assert.equal(M.aria("Mod+KeyP", false), "Control+P"); assert.equal(M.aria("Mod+KeyP", true), "Meta+P"); assert.equal(M.aria("Alt+Shift+ArrowUp", false), "Alt+Shift+ArrowUp");
  // German layout: Shift+7 types "/", AltGr (Ctrl+Alt) types characters and is never a shortcut.
  const ev = (o) => ({ key: "", code: "", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, getModifierState: (m) => m === "AltGraph" && !!o.altGraph, ...o });
  assert.ok(M.matches("Mod+Shift+Digit7", ev({ key: "/", code: "Digit7", ctrlKey: true, shiftKey: true }), false), "Ctrl+Shift+7 on QWERTZ");
  assert.ok(!M.matches("/", ev({ key: "/", code: "Digit7", ctrlKey: true, shiftKey: true }), false), "a Ctrl chord is not the plain slash");
  assert.ok(M.matches("/", ev({ key: "/", code: "Digit7", shiftKey: true }), false), "plain / typed with Shift+7");
  assert.ok(M.matches("Plus", ev({ key: "+", code: "BracketRight" }), false) && M.matches("Plus", ev({ key: "+", code: "NumpadAdd" }), false), "+ on QWERTZ and the numpad");
  assert.ok(M.matches("Plus", ev({ key: "+", code: "Equal", shiftKey: true }), false), "+ typed with Shift on US");
  assert.ok(!M.matches("Mod+Digit2", ev({ key: "²", code: "Digit2", ctrlKey: true, altKey: true, altGraph: true }), false), "AltGr+2 types ², no shortcut");
  assert.ok(M.matches("Alt+Shift+KeyL", ev({ key: "Ï", code: "KeyL", altKey: true, shiftKey: true }), true), "Option+Shift+L on a Mac by the physical key");
  assert.ok(M.matches("Mod+KeyB", ev({ key: "b", code: "KeyB", metaKey: true }), true) && !M.matches("Mod+KeyB", ev({ key: "b", code: "KeyB", ctrlKey: true }), true), "Cmd on a Mac, not Ctrl");
  assert.ok(M.matches("n", ev({ key: "N", code: "KeyN", shiftKey: false }), false) && !M.matches("n", ev({ key: "N", code: "KeyN", shiftKey: true }), false), "plain letters only without modifiers");
  assert.ok(!M.matches("n", ev({ key: "n", code: "KeyN", isComposing: true }), false), "IME composition is never a shortcut");
  assert.ok(M.matches("F2", ev({ key: "F2", code: "F2" }), false) && M.matches("Delete", ev({ key: "Delete", code: "Delete" }), false));
  // Every global key the sheet lists is safe (no Ctrl+letter) and both languages exist.
  for (const [labels, chords] of M.global) { assert.ok(labels[0] && labels[1]); for (const chord of [].concat(chords)) assert.ok(!M.parse(chord, false).ctrl, chord); }
  for (const k of Object.keys(M.about)) assert.ok(M.about[k][0] && M.about[k][1], "About text " + k);
  console.log("menus unit ok (" + apps.length + " app trees)");
}

// The public profile (/u/<handle>, src/public-profile.js) has its own file.
await import("./public-profile-unit.mjs");

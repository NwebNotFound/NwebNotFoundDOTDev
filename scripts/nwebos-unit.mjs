#!/usr/bin/env node
// Unit tests for the NwebOS shell (src/nwebos.js): opt-in switch, OS paths, server-rendered content
// (escaping, current app first, both languages), no Microsoft names or assets, icon sprite in sync.
// Runs alone (`node scripts/nwebos-unit.mjs`) and is imported by scripts/e2e.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import { nwebosPage, nwebosChoice, nwebosApp, nwebosRoute, OS_PATHS, APPS } from "../src/nwebos.js";
import { blogList, blogPost, notfound, profile, changelog, music, writing, chapter, text } from "../src/nwebos-apps.js";
import { studioCatalog } from "../src/studio.js";
import { buildSprite } from "./build-nwebos-icons.mjs";

const U = (q = "") => new URL("https://nwebnotfound.dev/guestbook" + q);
assert.deepEqual(nwebosChoice(U()), { on: true, setCookie: null }, "NwebOS is the only site");
assert.equal(nwebosChoice(U()).on, true);
assert.match(nwebosChoice(U("?nwebos=0")).setCookie, /^nnf_os=; Path=\/; Max-Age=0; Secure; SameSite=Lax$/, "a left-over opt-out link clears the old cookie");
assert.equal(nwebosChoice(U("?nwebos=0")).on, true, "?nwebos=0 no longer opts out");
assert.match(nwebosChoice(U("?nwebos=1")).setCookie, /Max-Age=0/);
assert.deepEqual(OS_PATHS, ["/", "/about", "/portfolio", "/blog", "/music", "/writing", "/guestbook", "/trash", "/profile", "/changelog", "/pixelwand"]);
assert.equal(nwebosApp("/"), ""); assert.equal(nwebosApp("/guestbook"), "guestbook"); assert.equal(nwebosApp("/blog"), "blog");
// every main-site page is a window: posts and chapters by pattern; the editor, feeds and unknown paths are not
assert.equal(nwebosRoute("/blog/eine-navigation").k, "blog-post"); assert.equal(nwebosRoute("/blog/eine-navigation").m[1], "eine-navigation");
for (const p of ["/blog/feed", "/blog/-x", "/blog/a/b", "/blog/admin/x", "/sommerfest", "/writing/x", "/api/blog"]) assert.equal(nwebosRoute(p), null, p);
// the editor is a module window on /blog/admin and /blog/admin/<uuid> (admin is checked by the worker)
assert.equal(nwebosRoute("/blog/admin").k, "blog-edit"); assert.equal(nwebosRoute("/blog/admin/12345678-1234-1234-1234-123456789012").m[1], "12345678-1234-1234-1234-123456789012");
{ const ed = nwebosPage({ app: "blog-edit", path: "/blog/admin", content: { "blog-edit": "<p>JS</p>" } }); assert.ok(/id="app-blog-edit"[^>]*data-module="\/design\/nwebos-editor\.js\?v=/.test(ed) && !nwebosPage({}).includes("app-blog-edit") && !/data-open="blog-edit"/.test(nwebosPage({})), "editor: module window, only on its address, no desktop icon"); }
assert.deepEqual([nwebosRoute("/writing/roman/3").k, nwebosRoute("/writing/roman/3").m[2]], ["chapter", "3"]);
// dynamic windows only on their own address; 404 window keeps the status; search index without the blog
const post = nwebosPage({ app: "blog-post", path: "/blog/x", title: "Ein <Titel>", content: { "blog-post": "<p>inhalt</p>" } });
assert.ok(post.includes('id="app-blog-post"') && post.includes("<title>Ein &lt;Titel&gt; · NwebOS</title>") && !nwebosPage({ app: "about" }).includes('id="app-blog-post"'));
const nf = nwebosPage({ app: "notfound", path: "/sommerfest", content: { notfound: notfound("de", "/sommerfest") }, status: 404 });
assert.ok(nf.includes('"status":404') && nf.includes("/sommerfest") && nf.includes('id="app-notfound"'));
const idx = JSON.parse(/<script type="application\/json" id="os-l">(.*?)<\/script>/.exec(nwebosPage({}))[1]).idx;
assert.ok(idx.some((r) => r.t === "Blog" && r.p === "/blog") && idx.some((r) => /^Wiki: /.test(r.t) && r.url.startsWith("https://mc.nwebnotfound.dev/wiki/")) && !idx.some((r) => r.k === "soon"));
// app markup escapes user and post data
const emptyBlog = blogList("en", []);
assert.doesNotMatch(emptyBlog, /data-bq|data-cat=/);
assert.match(emptyBlog, /data-open="changelog"/);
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
assert.ok(profile("de", null).includes("Mit Discord anmelden") && !profile("de", null).includes("data-pf-delete"), "guest profile: sign-in prompt, no data");

const withTopic = blogList("en", [{ slug: "demo", category: "notizen", tags: ["studio","audio"], title:"Test", summary:"Example", published_at: 1794059416661, body_len:20, hearts:0 }]);
assert.match(withTopic, /data-cat="#studio"/);
assert.doesNotMatch(withTopic, /data-cat="notizen"/);
assert.match(withTopic, /class="bl-side" hidden/);
assert.doesNotMatch(withTopic, /class="cover"|post-photo|<img |class="rxc"|data-open="writing"/, "A story without art is text-only");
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
assert.match(nwebosPage({lang:"en"}), /og:image" content="https:\/\/nwebnotfound\.dev\/design\/desktop\/preview\.png/);

for (const lang of ["de", "en"]) assert.doesNotMatch(nwebosPage({ lang }), /Sommer Edition|Summer Edition/);
const evil = { name: '"><img src=x onerror=alert(1)>', message: "<script>alert(2)</script>", created_at: "2026-11-07 10:00:00", avatar: 'https://cdn.discordapp.com/x.png"onload="alert(3)' };
const gb = nwebosPage({ lang: "de", app: "guestbook", entries: [evil], sitekey: "0xKEY" });
assert.ok(!/<script>alert|<img src=x|"onload=/.test(gb), "entries are escaped");
assert.ok(gb.indexOf('id="app-guestbook"') < gb.indexOf('id="app-about"'), "current app first (no-JS readers, crawlers)");
assert.match(gb, /<title>Gästebuch · NwebOS<\/title>/);
assert.ok(gb.includes('<link rel="canonical" href="https://nwebnotfound.dev/guestbook">') && gb.includes('hreflang="en" href="https://nwebnotfound.dev/en/guestbook"'));
assert.ok(gb.includes('"sitekey":"0xKEY"') && !/<script(?![^>]*(src=|type="application\/json"))/.test(gb), "no inline executable script (CSP)");
const en = nwebosPage({ lang: "en", app: "about" });
assert.ok(en.startsWith("<!doctype html>\n<html lang=\"en\"") && en.includes("Hi, I'm Nils.") && en.includes('href="/en/portfolio"') && en.includes("<title>About me · NwebOS</title>"));
const home = nwebosPage({ lang: "de" });
assert.ok(home.includes('<link rel="canonical" href="https://nwebnotfound.dev/">') && home.includes('class="dicon" href="/blog"') && home.includes(`href="https://mc.nwebnotfound.dev/"`));
for (const a of APPS.filter((x) => x.win)) assert.ok(home.includes(`data-open="${a.k}"`), a.k);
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
  assert.ok(home.includes(`id="app-${k}" data-app="${k}" data-path="" data-module="/design/nwebos-games.js?v=`), k + " section carries data-module");
  assert.ok(fs.readFileSync(new URL("../public/design/nwebos-icons.svg", import.meta.url), "utf8").includes(`id="i-${k}"`), k + " icon in the sprite");
}
assert.ok(home.includes("Pixelminen") && home.includes("nojs-g") && nwebosPage({ lang: "en" }).includes("Pixel Mines"), "game windows have names and no-JS text in both languages");
assert.ok(["Pixelminen", "Fünf"].every((n) => idx.some((r) => r.t === n && r.k)) && JSON.parse(/<script type="application\/json" id="os-l">(.*?)<\/script>/.exec(nwebosPage({ lang: "en" }))[1]).idx.some((r) => r.t === "Pixel Mines" && r.k === "mines"), "games are in the search index");
const gjs = fs.readFileSync(new URL("../public/design/nwebos-games.js", import.meta.url), "utf8");
assert.ok(!/<canvas|getContext\(|requestAnimationFrame|addEventListener\("(scroll|resize)"/.test(gjs) && /NwebOS\.register\("mines"/.test(gjs) && /NwebOS\.register\("five"/.test(gjs), "games: registered, no canvas/rAF");
assert.match(home, /id="app-terminal"[^>]*data-path=""[^>]*data-module="\/design\/nwebos-terminal\.js\?v=/);
assert.equal((home.match(/data-open="terminal"/g) || []).length, 2, "Terminal is on the desktop and Start");
assert.ok(idx.some((r) => r.k === "terminal" && r.kw.includes("konsole")), "Terminal is searchable without a route");
assert.equal(nwebosRoute("/terminal"), null, "Terminal has no HTTP route");
assert.match(home, /id="app-volume"[^>]*data-path=""[^>]*data-module="\/design\/nwebos-volume\.js\?v=/);
assert(!idx.some(r => r.k === "volume") && !home.includes('data-open="volume"'));
assert(!home.includes("autumn.json") && !home.includes("/design/volume/"), "backup is lazy");
// The committed sprite matches its source.
const sprite = buildSprite(JSON.parse(fs.readFileSync(new URL("./nwebos-icons.json", import.meta.url), "utf8")));
assert.equal(fs.readFileSync(new URL("../public/design/nwebos-icons.svg", import.meta.url), "utf8").replace(/\r\n/g, "\n"), sprite,   // a Windows checkout may have CRLF
  "public/design/nwebos-icons.svg is out of date: node scripts/build-nwebos-icons.mjs");
console.log("nwebos-unit ok");
// Neuigkeiten: one row per change, also when the mc changelog repeats a website change of that day (Design QA #115)
{ const titles = [...changelog("de").matchAll(/<li data-t="[^"]+">.*?<b>([^<]+)<\/b>/g)].map((m) => m[1]); assert.ok(titles.length > 0 && new Set(titles).size === titles.length, "changelog rows unique: " + titles.join(" | ")); }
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


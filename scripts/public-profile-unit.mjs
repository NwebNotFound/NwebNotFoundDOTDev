#!/usr/bin/env node
// Unit tests for the public profile (src/public-profile.js, docs/public-profile.md): what the owner may store, what a
// visitor sees, that private and unknown read the same, and that nothing private reaches the page.
// Runs alone (`node scripts/public-profile-unit.mjs`) and from scripts/nwebos-unit.mjs.
import assert from "node:assert/strict";
import { cleanPublic, fromRow, defaults, renderPage, renderMissing, savedIds, savedPosts, earnedBadges, gameTotals, suggestHandle, handleOk, settingsJson, formBody, SHOW, SHOW_DEFAULT } from "../src/public-profile.js";
import { profile } from "../src/nwebos-apps.js";
import { nwebosPage } from "../src/nwebos.js";
import { chirp, chirpNews } from "../src/chirp.js";

// handles
assert.equal(suggestHandle("Nils.W"), "nilsw");
assert.equal(suggestHandle("ab"), "ab-1");
assert.equal(suggestHandle("admin"), "admin-1", "a reserved name is never suggested");
assert.equal(suggestHandle("nils"), "nils-1", "the owner's names are not suggested to others");
assert.ok(handleOk("lena") && !handleOk("li") && !handleOk("-lena") && !handleOk("lena-") && !handleOk("Lena") && !handleOk("a".repeat(25)));
assert.ok(!handleOk("nils") && handleOk("nils", true), "only the site owner may take nils");
assert.ok(!handleOk("cinder") && !handleOk("luna") && !handleOk("cardbounddev"), "the site's characters and game account are reserved");

// the owner's choice
const opts = { projects: [1, 2, 7], music: ["beat-a", "loop-b"] };
{
  const { v } = cleanPublic({ public: true, handle: "  Lena_K ", show: { projects: true, saved: true, games: 1, x: true }, idx: false, frame: "pixel", bg: "studio", fp: ["7", "9", "7"], fm: ["beat-a"], cb: "" }, opts);
  assert.deepEqual(v, { public: 1, handle: "lena_k", s: { projects: 1, music: 0, badges: 0, games: 1, saved: 1, cardbound: 0 }, idx: 0, frame: "pixel", bg: "studio", fp: [7], fm: ["beat-a"], cb: "" },
    "handle lower case, unknown sections ignored, withdrawn favourites dropped quietly, duplicates once");
  assert.equal(settingsJson(v), '{"s":{"projects":1,"music":0,"badges":0,"games":1,"saved":1,"cardbound":0},"idx":0,"frame":"pixel","bg":"studio","fp":[7],"fm":["beat-a"],"cb":""}');
}
for (const [b, err] of [
  [{ handle: "x" }, "handle"], [{ handle: "admin" }, "reserved"], [{ handle: "nils" }, "reserved"], [{ handle: "lena", frame: "gold" }, "invalid"],
  [{ handle: "lena", bg: "https://evil" }, "invalid"], [{ handle: "lena", fp: ["1", "2", "7", "1"] }, "favourites"],
  [{ handle: "lena", cb: "https://evil.example/#profile/code/aaaaaaaaaaaaaaaaaaaaaaaa" }, "cardbound"], [null, "invalid"], [[], "invalid"],
]) assert.equal(cleanPublic(b, opts).error, err, JSON.stringify(b));
assert.equal(cleanPublic({ handle: "nils" }, { owner: true }).v.handle, "nils");
assert.equal(cleanPublic({ handle: "lena", cb: "https://cardbound.nwebnotfound.dev/#profile/code/AbC_-0123456789abcdefghi" }, opts).v.cb, "AbC_-0123456789abcdefghi", "the game's share link keeps only its code");
{ // a plain form post (no JS)
  const fd = new URLSearchParams("public=1&handle=lena&show=badges&show=saved&frame=luna&bg=wall&fp=2&fm=loop-b&cb=");
  const { v } = cleanPublic(formBody(fd), opts);
  assert.deepEqual([v.public, v.s.badges, v.s.saved, v.s.games, v.bg, v.fp, v.fm], [1, 1, 1, 0, "wall", [2], ["loop-b"]]);
}

// stored rows
assert.deepEqual(defaults("Lena").s, SHOW_DEFAULT);
assert.equal(defaults("Lena").public, 0, "private by default");
assert.equal(SHOW_DEFAULT.saved, 0, "saved posts are off by default");
{
  const d = fromRow({ handle: "lena", public: 1, json: "{broken" }, "lena");
  assert.deepEqual(d.s, SHOW_DEFAULT, "a damaged row falls back to the defaults, never to everything");
  const r = fromRow({ handle: "lena", public: 1, json: JSON.stringify({ s: { saved: 1 }, frame: "evil", fp: [1, "2", 3, 4, 5], cb: "<x>" }) }, "lena");
  assert.deepEqual([r.s.saved, r.frame, r.fp, r.cb], [1, "luna", [1, 3, 4], ""]);
}

// what the page reads
{
  // Only official posts, never a visitor's guestbook entry; the synced title is ignored, the site names the post.
  const ids = savedIds({ c: { "s:blog-a": ["Spam http://x.example", 5], "s:blog-b": [null, 9], "f:music": ["x", 1], "s:gb-3": ["Someone else's message", 7], "s:release-4": ["R", 8], "s:music-beat": ["B", 1] } });
  assert.deepEqual(ids, ["blog-b", "blog-a", "music-beat"], "official ids only, newest first");
  const events = [{ id: "blog-a", title: "Post A", href: "/en/blog/a" }, { id: "music-beat", title: "Beat", href: "/en/music?track=beat" }, { id: "blog-x", title: "Other", href: "/blog/x" }];
  assert.deepEqual(savedPosts(ids, events), [{ id: "blog-a", title: "Post A", href: "/en/blog/a" }, { id: "music-beat", title: "Beat", href: "/en/music?track=beat" }], "withdrawn or unknown ids drop out; titles from the site");
  assert.deepEqual(savedPosts(["blog-a"], [{ id: "blog-a", title: "A", href: "https://evil.example/" }]), [], "only links on this site");
}
assert.deepEqual(earnedBadges([{ badge: "gruss", earned_at: 5 }, { badge: "_merged", earned_at: 9 }], { b: { boot: 3, gruss: 2, nope: 1 } }), ["boot", "gruss"], "earliest date per badge, newest first");
assert.deepEqual(gameTotals([{ game: "five", variant: "de", played: 3, won: 2, streak: 1, best_streak: 2 }, { game: "five", variant: "en", played: 1, won: 1, streak: 1, best_streak: 4 }]).five, { played: 4, won: 3, streak: 1, best_streak: 4 });

// the page
const set = fromRow({ handle: "lena", public: 1, json: settingsJson(cleanPublic({ handle: "lena", show: { projects: true, music: true, badges: true, games: true, saved: false, cardbound: true }, frame: "paper", bg: "meadow", fp: ["1"], fm: ["beat-a"] }, opts).v) }, "");
const data = { handle: "lena", name: "Lena <script>", avatar: "/u/lena/avatar?v=1", set, projects: [{ title: "Blog", href: "/en/blog" }], music: [{ title: "Beat", href: "/en/music?track=beat-a" }],
  badges: ["gruss"], games: gameTotals([]), saved: [{ id: "blog-secret", title: "Secret saved", href: "/blog/secret" }] };
for (const lang of ["de", "en"]) {
  const h = renderPage(lang, data);
  assert.ok(h.includes("Lena &lt;script&gt;") && !h.includes("<script>alert") && !/Lena <script>/.test(h), "the name is escaped");
  assert.ok(h.includes('<meta name="robots" content="noindex">'), "no search engines unless the owner allows them");
  assert.ok(!h.includes("Secret saved"), "saved posts stay hidden while their switch is off");
  assert.ok(!/cdn\.discordapp|\d{17,20}/.test(h), "no Discord address or ID on the page");
  assert.ok(h.includes(`href="${lang === "en" ? "/en" : ""}/chirp?tab=guestbook"`), "profile → guestbook");
  assert.ok(h.includes('class="up-av up-f-paper"') && h.includes('up-bg-meadow'), "frame and background");
  assert.ok(h.includes(`<html lang="${lang}"`) && h.includes('hreflang="de" href="https://nwebnotfound.dev/u/lena"') && h.includes('hreflang="en" href="https://nwebnotfound.dev/en/u/lena"'));
  assert.ok(h.includes("https://cardbound.nwebnotfound.dev/") && !h.includes("#profile/code/"), "Card Bound without a share link: the game only");
  assert.ok(!/reading|gelesen|Lesefortschritt/.test(h.replace(/Lesefortschritt, E-Mail/, "")), "no reading progress");
}
{
  const idx = renderPage("de", { ...data, set: { ...set, idx: 1, s: { ...set.s, saved: 1 }, cb: "a".repeat(24) } });
  assert.ok(idx.includes('content="index"') && idx.includes("Secret saved") && idx.includes('href="/blog/secret"') && idx.includes("#profile/code/" + "a".repeat(24)));
  const prev = renderPage("en", data, { preview: true });
  assert.ok(prev.includes("Preview: this page is private") && prev.includes('content="noindex"') && !prev.includes('rel="canonical"'));
}
assert.equal(renderMissing("de", "lena").replace(/lena/g, ""), renderMissing("de", "nobody").replace(/nobody/g, ""), "private and unknown look the same");
assert.ok(renderMissing("en", "x").includes('content="noindex"'));
for (const k of SHOW) assert.ok(k in SHOW_DEFAULT);

// the profile window's tab
{
  const d = { user: { name: "Lena", username: "lena", avatar: "https://cdn.discordapp.com/embed/avatars/1.png" }, gbCount: 0, entries: [], reads: [], badges: [], games: {},
    pub: { set: defaults("lena"), projects: [{ id: 1, de: "Blog", en: "Blog" }], music: [] } };
  for (const lang of ["de", "en"]) {
    const h = profile(lang, d);
    assert.ok(h.includes('data-pane="p3-pub"') && h.includes('action="/api/profile/public"') && h.includes('name="handle" value="lena"'), "Public tab with a plain form");
    assert.ok(!/name="public" value="1" class="p3-cb" data-p3-pub-on checked/.test(h) && h.includes('name="show" value="saved" class="p3-cb">'), "public off, saved posts off");
    assert.ok(h.includes(`href="${lang === "en" ? "/en" : ""}/u/lena?preview"`), "a preview link while private");
  }
  assert.ok(profile("de", { ...d, pub: null }).includes("noch nicht eingerichtet"), "before the migration the tab says so");
  assert.ok(profile("en", { ...d, pubNote: "taken" }).includes("Someone already has that address"));
}
// Projects → Chirp and guestbook → profile (brief §14)
{
  const pg = nwebosPage({ lang: "en", app: "portfolio", path: "/portfolio", content: {}, site: { projects: [{ id: 3, sort: 1, status: "live", progress: 10, href: "/music", icon: "music", title_de: "Musik", title_en: "Music", text_de: "x", text_en: "x" }] } });
  assert.ok(pg.includes('class="project-news" href="/en/chirp/@music" data-open="chirp"'), "a project with a Chirp profile links its updates");
  const entries = [{ id: 4, name: "Lena", message: "hi", created_at: "2026-12-18 10:00:00", hearts: 0, handle: "lena", replies: [] }, { id: 5, name: "Max", message: "yo", created_at: "2026-12-18 10:00:00", hearts: 0, replies: [] }];
  const html = chirp("en", { news: chirpNews("en", new Date(), [], [], null, { ready: true, hearts: {}, replies: {}, entries }), view: { f: "guestbook", view: "" } });
  assert.ok(html.includes('<a href="/en/u/lena" class="ch-uprof">Lena</a>') && !html.includes('href="/en/u/max"'), "a public profile's name links to it");
}
console.log("public profile unit ok");

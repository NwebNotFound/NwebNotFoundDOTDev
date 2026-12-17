#!/usr/bin/env node
// Unit tests for the Bibliothek data layer (src/library.js, T-83). No network: fetch and cache are injected.
// Runs alone (`node scripts/library-unit.mjs`) and is imported by scripts/e2e.mjs.
import assert from "node:assert/strict";
import {
  parseFrontmatter, haruHidden, normaliseHaruManifest, parseHaruText, normaliseCardBound, cachedText, loadHaruManifest,
  loadHaruText, loadCardBound, guardMarkdown, MD_MAX_LINE, MD_MAX_QUOTE, clothIndex, continueAt, buildShelf, blankCoverSvg, READ_KEY, haruKey, cbKey, siteKey,
  HARU_MANIFEST_URL, CARDBOUND_LIBRARY_URL, CARDBOUND_LIBRARY_PAGE, LIMITS, warnText,
} from "../src/library.js";

/* ---- frontmatter ---- */
const fm = parseFrontmatter('---\ntitle: "Last Stop"\npublished: false\nwords: 12\ntags: [a, "b c"]\nlist:\n  - x\n  - y\nreleaseAt: 2030-01-01\n---\n\nBody **here**\n');
assert.equal(fm.meta.title, "Last Stop"); assert.equal(fm.meta.published, false); assert.equal(fm.meta.words, 12);
assert.deepEqual(fm.meta.tags, ["a", "b c"]); assert.deepEqual(fm.meta.list, ["x", "y"]); assert.equal(fm.body, "Body **here**");
assert.deepEqual(parseFrontmatter("no front\nmatter"), { meta: {}, body: "no front\nmatter" });
assert.deepEqual(parseFrontmatter("---\nunclosed: 1\ntext").meta, {}, "unclosed frontmatter is just text");
assert.equal(Object.getPrototypeOf(parseFrontmatter("---\n__proto__: x\n---\nb").meta), Object.prototype);
assert.equal(({}).x, undefined);

/* ---- visibility ---- */
const now = Date.parse("2026-12-17T00:00:00Z");
assert.equal(haruHidden({ published: false }, now), true);
assert.equal(haruHidden({ listed: "false" }, now), true);
assert.equal(haruHidden({ comingSoon: true }, now), true);
assert.equal(haruHidden({ releaseAt: "2027-01-01" }, now), true, "future");
assert.equal(haruHidden({ releaseAt: "garbage" }, now), true, "unreadable date fails closed");
assert.equal(haruHidden({ releaseAt: "2026-01-01" }, now), false, "past");
assert.equal(haruHidden({ title: "x" }, now), false);
assert.equal(haruHidden(null, now), true);

/* ---- manifest ---- */
const manifest = { items: [
  { id: "src-stories-last-stop-md", kind: "short story", title: "Last Stop", path: "src/stories/last-stop.md", preview: "P", words: 4892, tags: ["Sodeine"], contentWarning: "graphic violence", canon: true },
  { id: "src-skits-shots-in-suarmi-md", kind: "skit", title: "Shots", path: "src/skits/shots.md", words: 10, contentWarning: "guns" },
  { id: "hidden", title: "H", path: "src/h.md", published: false },
  { id: "soon", title: "S", path: "src/s.md", comingSoon: true },
  { id: "bad path", title: "B", path: "src/b.md" },
  { id: "evil", title: "E", path: "../etc/passwd.md" },
  { id: "evil2", title: "E", path: "https://evil.example/x.md" },
  { id: "notmd", title: "E", path: "src/x.html" },
  { id: "src-stories-last-stop-md", title: "Dup", path: "src/dup.md" },
  { id: "", title: "NoId", path: "src/n.md" }, null, "x",
] };
const items = normaliseHaruManifest(manifest, now);
assert.deepEqual(items.map((i) => i.id), ["src-stories-last-stop-md", "src-skits-shots-in-suarmi-md"]);
assert.equal(items[0].textUrl, "https://nwebnotfound.github.io/HaruReader/src/stories/last-stop.md");
assert.equal(items[0].cover.src, "/content-assets/covers/haru-last-stop.jpg");
assert.equal(items[0].minutes, 25); assert.equal(items[0].lang, "en"); assert.equal(items[0].contentWarning, "graphic violence");
assert.equal(items[1].minutes, 1);
assert.deepEqual(normaliseHaruManifest({}, now), []); assert.deepEqual(normaliseHaruManifest("x", now), []);
const bulk = normaliseHaruManifest({ items: Array.from({ length: 500 }, (_, i) => ({ id: "i" + i, title: "t", path: `a/${i}.md` })) }, now);
assert.equal(bulk.length, LIMITS.haruItems, "item cap");

/* ---- Haru text ---- */
const ok = parseHaruText("---\ntitle: T\ncontentWarning: own warning\n---\nHello", items[0], now);
assert.equal(ok.hidden, false); assert.equal(ok.body, "Hello"); assert.equal(ok.contentWarning, "own warning");
assert.equal(parseHaruText("---\ntitle: T\n---\nHello", items[0], now).contentWarning, "graphic violence", "falls back to manifest warning");
assert.equal(parseHaruText("---\npublished: false\n---\nHello", items[0], now).hidden, true);
// HaruReader's own markup: ambient cues, the leading title and the warning quote are not part of the story text
{
  const real = "---\ntitle: Last Stop\n---\n\n# Last Stop\n\n> **Content warning:** graphic violence and threat.\n\n<!-- ambient: night, neon -->\n\n\u201cSo,\u201d Jinji says.\n\n<!-- ambient: dark,\n  suspense -->\n\n* * *\n\nEnd.";
  const r = parseHaruText(real, { contentWarning: null }, now);
  assert.equal(r.body, "\u201cSo,\u201d Jinji says.\n\n* * *\n\nEnd.", r.body);
  assert.equal(r.contentWarning, "graphic violence and threat.", "the quote's warning is used when nothing else names one");
  assert.equal(parseHaruText(real, items[0], now).contentWarning, "graphic violence", "the manifest warning wins over the quote");
  const plain = parseHaruText("---\ntitle: T\n---\n# T\n\n> A quote the story starts with.\n\nText", items[0], now);
  assert.ok(plain.body.startsWith("> A quote"), "an ordinary opening quote stays");
  assert.equal(parseHaruText("---\ntitle: T\n---\n# T\n\n<!-- ambient: x -->\n", items[0], now).hidden, true, "nothing left to read counts as missing");
}
assert.equal(parseHaruText("---\nlisted: false\n---\nHello", items[0], now).hidden, true);
assert.equal(parseHaruText("---\nreleaseAt: 2099-01-01\n---\nHello", items[0], now).hidden, true);
assert.equal(parseHaruText("x".repeat(LIMITS.haruText + 1), items[0], now).hidden, true);
assert.equal(parseHaruText(null, items[0], now).hidden, true);

/* ---- Card Bound ---- */
const cbJson = { books: [
  { id: "ink-captain", title: "Ink <b>Captain</b>", summary: "S", publishedAt: "2026-12-01T10:00:00Z", url: "https://cardbound.nwebnotfound.dev/updates/ink-captain",
    cover: "https://cardbound.nwebnotfound.dev/updates/covers/" + "a".repeat(64) + ".png",
    chapters: [{ id: "one", title: "One", paragraphs: ["Hello <script>x</script>", "", "World two"] }, { id: "BAD ID", title: "", paragraphs: ["x"] }, { title: "empty", paragraphs: [] }, { paragraphs: "no" }] },
  { id: "evil-cover", title: "E", url: "javascript:alert(1)", cover: "https://evil.example/c.png", chapters: [{ title: "c", paragraphs: ["p"] }] },
  { id: "Bad Id", title: "B", chapters: [{ title: "c", paragraphs: ["p"] }] },
  { id: "no-chapters", title: "N", chapters: [] },
  { id: "ink-captain", title: "Dup", chapters: [{ title: "c", paragraphs: ["p"] }] },
  { id: "x", title: "", chapters: [{ title: "c", paragraphs: ["p"] }] }, 7,
] };
const books = normaliseCardBound(cbJson);
assert.deepEqual(books.map((b) => b.id), ["ink-captain", "evil-cover"]);
assert.equal(books[0].chapters.length, 2); assert.deepEqual(books[0].chapters[0].paragraphs, ["Hello <script>x</script>", "World two"], "kept as plain text; the page escapes it");
assert.equal(books[0].chapters[1].id, "2", "invalid chapter id falls back to the number"); assert.equal(books[0].chapters[1].title, "2");
assert.deepEqual(books[0].cover, { src: cbJson.books[0].cover, width: 96, height: 80, pixel: true });
assert.equal(books[0].originalUrl, "https://cardbound.nwebnotfound.dev/updates/ink-captain");
assert.equal(books[0].publishedAt, Date.parse("2026-12-01T10:00:00Z"));
assert.equal(books[1].cover, null, "foreign cover host -> blank"); assert.equal(books[1].originalUrl, CARDBOUND_LIBRARY_PAGE, "javascript: url -> library page");
assert.deepEqual(normaliseCardBound(null), []); assert.deepEqual(normaliseCardBound({ books: "x" }), []);
const huge = normaliseCardBound({ books: [{ id: "h", title: "H", chapters: Array.from({ length: 400 }, () => ({ title: "c", paragraphs: Array.from({ length: 700 }, () => "y".repeat(7000)) })) }] });
assert.ok(huge[0].chapters.length <= LIMITS.cbChapters && huge[0].chapters[0].paragraphs.length <= LIMITS.cbParagraphs && huge[0].chapters[0].paragraphs[0].length <= LIMITS.cbParagraph, "caps");
assert.ok(huge[0].chapters.reduce((s, c) => s + c.paragraphs.join("").length, 0) <= LIMITS.cbTotalChars, "total chars bounded");

/* ---- cached fetch (fake cache + fake fetch) ---- */
const fakeCache = () => { const m = new Map(); return { m, async match(r) { const v = m.get(r.url); return v ? new Response(v.body, v) : undefined; }, async put(r, res) { m.set(r.url, { body: await res.text(), headers: [...res.headers] }); } }; };
const counted = (impl) => { const f = async (...a) => { f.n++; return impl(...a); }; f.n = 0; return f; };
let cache = fakeCache();
let f = counted(async () => new Response('{"items":[]}', { status: 200 }));
let r = await cachedText("https://x.test/a.json", { fetch: f, cache });
assert.deepEqual([r.ok, r.cached, f.n], [true, false, 1]);
r = await cachedText("https://x.test/a.json", { fetch: f, cache });
assert.deepEqual([r.ok, r.cached, f.n], [true, true, 1], "second call is served from the cache");
// failure: remembered, so one fetch per window
cache = fakeCache(); f = counted(async () => new Response("no", { status: 404 }));
r = await cachedText("https://x.test/b.json", { fetch: f, cache });
assert.deepEqual([r.ok, r.reason], [false, "status-404"]);
r = await cachedText("https://x.test/b.json", { fetch: f, cache });
assert.deepEqual([r.ok, r.reason, f.n], [false, "status-404", 1], "failure cached with its original reason, no second fetch");
// a fresh isolate (empty memo) reading the shared cache keeps the reason too (the shelf tells 404 from "down")
r = await cachedText("https://x.test/b.json", { fetch: f, cache: { match: cache.match.bind(cache), put: cache.put.bind(cache) } });
assert.deepEqual([r.ok, r.reason, r.cached, f.n], [false, "status-404", true, 1], "reason survives the cache round trip");
// network error never throws
f = counted(async () => { throw new TypeError("boom"); });
r = await cachedText("https://x.test/c.json", { fetch: f, cache: fakeCache() });
assert.deepEqual([r.ok, r.reason], [false, "network"]);
// timeout
f = counted((url, { signal }) => new Promise((_, rej) => signal.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" })))));
r = await cachedText("https://x.test/d.json", { fetch: f, cache: fakeCache(), timeoutMs: 20 });
assert.deepEqual([r.ok, r.reason], [false, "timeout"]);
// size cap (declared and actual)
r = await cachedText("https://x.test/e.json", { fetch: async () => new Response("x".repeat(50)), cache: fakeCache(), maxBytes: 10 });
assert.deepEqual([r.ok, r.reason], [false, "too-large"]);
r = await cachedText("https://x.test/e2.json", { fetch: async () => new Response("x", { headers: { "content-length": "999" } }), cache: fakeCache(), maxBytes: 10 });
assert.equal(r.reason, "too-large");
// broken cache must not break the page; no fetch at all fails closed
const broken = { async match() { throw new Error("cache down"); }, async put() { throw new Error("cache down"); } };
r = await cachedText("https://x.test/f.json", { fetch: async () => new Response("ok"), cache: broken });
assert.equal(r.ok, true);
r = await cachedText("https://x.test/g.json", { fetch: null, cache: null });
assert.equal(r.ok, false);
// no shared in-flight promise across requests; a repeat view after the first is served without a fetch or a re-parse
cache = fakeCache(); f = counted(async () => new Response('{"a":1}'));
let parses = 0; const parse = (t) => { parses++; return JSON.parse(t); };
await cachedText("https://x.test/h.json", { fetch: f, cache, parse });
r = await cachedText("https://x.test/h.json", { fetch: f, cache, parse });
assert.deepEqual([f.n, parses, r.value.a, r.cached], [1, 1, 1, true], "memoised parse");
r = await cachedText("https://x.test/h.json", { fetch: f, cache: { match: cache.match.bind(cache), put: cache.put.bind(cache) }, parse });
assert.deepEqual([f.n, parses], [1, 2], "another isolate reads the cache entry and parses once");
// chunked body without content-length: stopped at the byte cap, not buffered whole
let pulled = 0;
const big = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(1024)); if (pulled > 5000) c.close(); } });
r = await cachedText("https://x.test/big.json", { fetch: async () => new Response(big), cache: fakeCache(), maxBytes: 4096 });
assert.deepEqual([r.ok, r.reason], [false, "too-large"]); assert.ok(pulled < 20, "stream cancelled early: " + pulled);
// redirects are not followed
r = await cachedText("https://x.test/redir.json", { fetch: async (u, init) => { assert.equal(init.redirect, "manual"); return new Response("", { status: 302, headers: { location: "https://evil.test/" } }); }, cache: fakeCache() });
assert.deepEqual([r.ok, r.reason], [false, "status-302"]);

/* ---- loaders ---- */
const urls = [];
const fx = async (url) => {
  urls.push(url);
  if (url === HARU_MANIFEST_URL) return new Response(JSON.stringify(manifest));
  if (url.endsWith("src/stories/last-stop.md")) return new Response("---\ntitle: Last Stop\n---\nThree students wait.");
  if (url === CARDBOUND_LIBRARY_URL) return new Response("nope", { status: 404 });
  return new Response("", { status: 404 });
};
const hm = await loadHaruManifest({ fetch: fx, cache: fakeCache(), now });
assert.equal(hm.ok, true); assert.equal(hm.items.length, 2);
const ht = await loadHaruText(hm.items[0], { fetch: fx, cache: fakeCache(), now });
assert.equal(ht.ok, true); assert.equal(ht.body, "Three students wait.");
assert.equal((await loadHaruText({ path: "../x.md" }, { fetch: fx, cache: fakeCache() })).ok, false, "path re-validated");
assert.equal((await loadHaruText(hm.items[1], { fetch: fx, cache: fakeCache(), now })).ok, false, "missing text -> not ok");
const cb404 = await loadCardBound({ fetch: fx, cache: fakeCache() });
assert.deepEqual([cb404.ok, cb404.reason, cb404.books.length], [false, "status-404", 0]);
assert.equal((await loadHaruManifest({ fetch: async () => new Response("<html>"), cache: fakeCache() })).reason, "invalid-json");
assert.ok(urls.every((u) => u.startsWith("https://nwebnotfound.github.io/") || u.startsWith("https://cardbound.nwebnotfound.dev/")), "only the two known hosts");

/* ---- blank cover ---- */
assert.equal(clothIndex("abc"), clothIndex("abc")); assert.ok([0, 1, 2].includes(clothIndex("x")));
assert.equal(new Set(Array.from({ length: 60 }, (_, i) => clothIndex("book-" + i))).size, 3, "all three cloths occur");
const svg = blankCoverSvg('Tom & <Jerry> "x"', "Nils", 1);
assert.ok(svg.includes("cloth-1") && svg.includes("&amp;") && svg.includes("&lt;Jerry&gt;") && !svg.includes("<Jerry>") && svg.includes(">Nils<"));
assert.ok(blankCoverSvg("", "Nils", 7).includes("cloth-1"), "colour wraps");

const long = blankCoverSvg("Eine sehr lange Geschichte ueber Donaudampfschifffahrtsgesellschaft und noch mehr Worte", "Card Bound", 0);
const ys = [...long.matchAll(/class="bc-t"/g)].length; assert.ok(ys <= 4 && long.includes("\u2026"), "title capped at 4 lines with an ellipsis");
assert.ok([...long.matchAll(/y="(\d+)" text-anchor="middle" class="bc-t"/g)].every((m) => Number(m[1]) <= 200), "last title line stays above the author line");
const plateSvg = blankCoverSvg("A B C D E F G H I J K L M N O P", "Card Bound", 1, { plate: true });
assert.ok([...plateSvg.matchAll(/class="bc-t"/g)].length <= 2 && plateSvg.includes("bc-plate"), "plate variant: 2 lines");

/* ---- hiding flags: numbers, status words, truncated frontmatter, markdown guard ---- */
assert.equal(haruHidden({ published: 0 }), true, "published: 0");
assert.equal(haruHidden({ draft: 1 }), true); assert.equal(haruHidden({ comingSoon: 1 }), true);
assert.equal(haruHidden({ status: "draft" }), true); assert.equal(haruHidden({ visibility: "Private" }), true);
assert.equal(haruHidden({ status: "published", listed: 1 }), false); assert.equal(haruHidden({ published: 1 }), false);
const longFm = `---\ntitle: x\ntags:\n${Array.from({ length: 400 }, (_, i) => `  - tag-number-${i}`).join("\n")}\npublished: false\n---\nBody`;
assert.equal(parseHaruText(longFm, {}).hidden, true, "frontmatter cut at the cap fails closed");
assert.equal(parseHaruText("---\ntitle: x\nstatus: draft\n---\nBody", {}).hidden, true);
assert.ok(!guardMarkdown("a ".repeat(5000)).split("\n").some((l) => l.length > MD_MAX_LINE), "long line split");
assert.equal(guardMarkdown("Plain prose, unchanged.\n\n> quote"), "Plain prose, unchanged.\n\n> quote");
assert.ok(!/^>>>>>>/.test(guardMarkdown(">".repeat(5000) + " x")) && (guardMarkdown(">".repeat(5000) + " x").match(/>/g) || []).length <= MD_MAX_QUOTE, "quote depth capped");
const cbw = normaliseCardBound({ books: [{ id: "w", title: "W", contentWarning: "Violence", chapters: [{ title: "c", paragraphs: ["p"] }] }] });
assert.equal(cbw[0].contentWarning, "Violence");

/* ---- keys ---- */
for (const k of [siteKey("sommer", 3), haruKey("src-stories-last-stop-md"), cbKey("ink-captain", 2), "blog:x"]) assert.ok(READ_KEY.test(k), k);
for (const k of ["haru:", "haru:a b", "cb:Ink:1", "cb:x", "writing:x", "haru:../x"]) assert.ok(!READ_KEY.test(k), k);

/* ---- continue ---- */
assert.equal(continueAt(["a", "b", "c"], {}), null);
assert.deepEqual(continueAt(["a", "b", "c"], { a: 100, b: 40 }), { index: 1, key: "b", pct: 40 });
assert.deepEqual(continueAt(["a", "b", "c"], { a: 100 }), { index: 1, key: "b", pct: 0 });
assert.equal(continueAt(["a", "b"], { a: 100, b: 100 }), null);

/* ---- shelf ---- */
const site = { series: [{ slug: "sommer", title: "Sommerfunken", chapters: [{ n: 1, title: "Eins", slug: "sommer-1" }, { n: 2, title: "Zwei", slug: "sommer-2" }] }, { slug: "leer", title: "L", chapters: [] }], shorts: [{ slug: "kurz", title: "Kurz", minutes: 3 }] };
const prog = { "writing:sommer:1": 100, "writing:sommer:2": 30 };
let shelf = buildShelf({ site, cardbound: cb404, haru: hm, progress: prog, lang: "en" });
assert.deepEqual(shelf.sections.map((s) => s.id), ["nils", "cardbound", "haru"]);
const [nils, cbs, hs] = shelf.sections;
assert.deepEqual(nils.tiles.map((t) => t.href), ["/en/writing/series/sommer", "/en/writing/kurz"]);
assert.equal(nils.tiles[0].chapters, 2); assert.equal(nils.tiles[0].resume.key, "writing:sommer:2"); assert.ok(nils.tiles[0].blank.colour >= 0);
assert.equal(cbs.tiles.length, 0, "no fake books"); assert.deepEqual(cbs.fallback, { href: CARDBOUND_LIBRARY_PAGE, state: "original" });
assert.equal(hs.tiles.length, 2); assert.equal(hs.tiles[0].warning, "graphic violence"); assert.equal(hs.tiles[0].blank, null); assert.equal(hs.tiles[1].cover.src, "/content-assets/covers/haru-shots-in-suarmi.jpg");
assert.equal(hs.tiles[0].href, "/en/writing/haru/src-stories-last-stop-md"); assert.equal(hs.tiles[0].lang, "en");
shelf = buildShelf({ site, cardbound: { ok: true, books }, haru: { ok: false, reason: "timeout" }, lang: "de" });
assert.equal(shelf.sections[1].tiles[0].href, "/writing/cardbound/ink-captain"); assert.equal(shelf.sections[1].tiles[0].plate, true);
assert.equal(shelf.sections[1].tiles[1].plate, false, "no cover -> blank cloth only");
assert.deepEqual(shelf.sections[2].fallback.state, "unreachable"); assert.equal(shelf.sections[2].tiles.length, 0);
assert.equal(buildShelf({ cardbound: { ok: false, reason: "timeout" } }).sections[1].fallback.state, "unreachable");
assert.equal(buildShelf().sections[0].tiles.length, 0, "empty input is fine");

/* ---- reader polish: series, drop cap ---- */
{
  const man = normaliseHaruManifest({ items: [
    { id: "a", path: "src/stories/a.md", title: "A", words: 10, sequenceId: "kat-outskirts", sequenceOrder: 1 },
    { id: "b", path: "src/stories/b.md", title: "B", words: 10, sequenceId: "kat-outskirts", sequenceOrder: 2 },
    { id: "c", path: "src/stories/c.md", title: "C", words: 10, sequenceId: "Bad Id!", sequenceOrder: 1 },
    { id: "d", path: "src/stories/d.md", title: "D", words: 10, sequenceOrder: 2 },
    { id: "e", path: "src/stories/e.md", title: "E", words: 10, sequenceOrder: 3 },
  ] });
  assert.equal(man[0].sequence, "kat-outskirts"); assert.equal(man[1].seqOrder, 2); assert.equal(man[2].sequence, undefined, "an odd sequence id is dropped");
  assert.equal(man[3].sequence, undefined, "a missing sequence id is not the string undefined"); assert.equal(man[4].seqOrder, undefined);
  const { leadClass } = await import("../src/library-pages.js");
  const long = "Mina bolts upright on her mattress, heart hammering against her ribs. The sound leaves a thin ring behind in her ears.";
  assert.equal(leadClass(`<p>${long}</p>`), "drop");
  assert.equal(leadClass(`<p>\u201C${long}\u201D</p>`), "drop nodrop", "a quotation mark would be swallowed by the cap");
  assert.equal(leadClass("<p><strong>Bang!</strong></p><p>x</p>"), "drop nodrop", "a one-liner gets no cap");
}

/* ---- content warnings are plain text (Nils 17 Dec: no visible tags) ---- */
assert.equal(warnText("FIXTURE warning: violence and <b>death</b>.", 200), "FIXTURE warning: violence and death.");
assert.equal(warnText("**Content warning:** gore &amp; death", 200), "gore & death");
assert.equal(warnText("> graphic violence, `blood`", 200), "graphic violence, blood");
assert.equal(warnText("a &lt;script&gt;x&lt;/script&gt; b", 200), "a x b", "an encoded tag is removed too, not shown");
assert.equal(warnText("graphic violence, body horror, blood/gore, death, and threat.", 200), "graphic violence, body horror, blood/gore, death, and threat.", "the real HaruReader warning is unchanged");
assert.equal(warnText(42, 200), "");

console.log("library-unit: ok");

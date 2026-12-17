#!/usr/bin/env node
// Unit tests for the configurable shelf (src/library-shelf.js): validation of the stored configuration, the assignment
// of books to categories and the "Continue reading" list. No network, no D1. Imported by scripts/e2e.mjs.
import assert from "node:assert/strict";
import { cleanShelf, DEFAULT_SHELF, shelfConfig, categoryOf, layoutShelf, continueReading, tileRef, SHELF_LIMITS } from "../src/library-shelf.js";
import { buildShelf } from "../src/library.js";
import { cleanBlock } from "../src/admin.js";
import { shelfWindow } from "../src/library-pages.js";

const cat = (o = {}) => ({ id: "a", title: { de: "A", en: "A" }, note: { de: "", en: "" }, hidden: false, rest: false, sources: [], items: [], tags: [], ...o });
const rest = (o = {}) => cat({ id: "more", rest: true, sources: ["site"], ...o });
const ok = (categories) => cleanShelf({ categories });

/* ---- validation ---- */
assert.deepEqual(cleanShelf(DEFAULT_SHELF), DEFAULT_SHELF, "the default is valid and stays as it is");
assert.deepEqual(cleanBlock("library.shelf", "*", DEFAULT_SHELF), DEFAULT_SHELF);
assert.equal(cleanBlock("library.shelf", "de", DEFAULT_SHELF), null, "one row for both languages");
const n = ok([cat({ title: { de: "  Neu \n x ", en: "" }, tags: ["Horror", "horror", " Mut "], sources: ["haru", "haru"], note: { de: "n", en: "" } }), rest()]);
assert.equal(n.categories[0].title.de, "Neu x"); assert.equal(n.categories[0].title.en, "Neu x", "a missing English title falls back to German");
assert.deepEqual(n.categories[0].tags, ["horror", "mut"]); assert.deepEqual(n.categories[0].sources, ["haru"]);
assert.deepEqual(Object.keys(ok([cat({ evil: 1 }), rest()]).categories[0]).sort(), ["hidden", "id", "items", "note", "rest", "sources", "tags", "title"], "unknown keys are dropped");
for (const [why, bad] of [
  ["no categories", []], ["no rest", [cat()]], ["two rests", [rest({ id: "x" }), rest()]], ["rest not last", [rest(), cat()]], ["rest hidden", [cat(), rest({ hidden: true })]],
  ["duplicate id", [cat(), cat(), rest()]], ["bad id", [cat({ id: "A b" }), rest()]], ["empty id", [cat({ id: "" }), rest()]], ["long id", [cat({ id: "a".repeat(33) }), rest()]],
  ["no German title", [cat({ title: { de: " ", en: "x" } }), rest()]], ["title too long", [cat({ title: { de: "x".repeat(61), en: "" } }), rest()]], ["note too long", [cat({ note: { de: "x".repeat(241), en: "" } }), rest()]],
  ["control character", [cat({ title: { de: "a\u0000b", en: "" } }), rest()]], ["unknown source", [cat({ sources: ["nope"] }), rest()]], ["source not a list", [cat({ sources: "haru" }), rest()]],
  ["bad ref", [cat({ items: ["haru:../x"] }), rest()]], ["unknown ref kind", [cat({ items: ["blog:x"] }), rest()]], ["too many items", [cat({ items: Array.from({ length: 101 }, (_, i) => `haru:i${i}`) }), rest()]],
  ["too many tags", [cat({ tags: Array.from({ length: 13 }, (_, i) => `t${i}`) }), rest()]], ["tag too long", [cat({ tags: ["x".repeat(41)] }), rest()]], ["hidden not boolean", [cat({ hidden: "yes" }), rest()]],
  ["category not an object", ["x", rest()]], ["too many categories", Array.from({ length: SHELF_LIMITS.categories + 1 }, (_, i) => (i === SHELF_LIMITS.categories ? rest() : cat({ id: `c${i}` })))],
]) assert.equal(ok(bad), null, why);
for (const bad of [null, [], "x", {}, { categories: "x" }]) assert.equal(cleanShelf(bad), null);
assert.equal(shelfConfig(undefined), DEFAULT_SHELF); assert.equal(shelfConfig({ categories: [] }), DEFAULT_SHELF, "a stored row that no longer validates falls back");
assert.equal(shelfConfig({ categories: [cat(), rest()] }).categories.length, 2);

/* ---- assignment ---- */
const site = { series: [{ slug: "sommer", title: "Sommer", tags: ["Horror"], chapters: [{ n: 1, title: "Eins" }, { n: 2, title: "Zwei" }, { n: 3, title: "Drei" }] }], shorts: [{ slug: "kurz", title: "Kurz", minutes: 3, tags: ["mut"] }, { slug: "lang", title: "Lang" }] };
const haruItems = [{ id: "h1", title: "H1", kind: "story", path: "a.md", textUrl: "", preview: "", words: 1000, minutes: 5, tags: ["Dark"], contentWarning: "cw", cover: null, originalUrl: "x" }, { id: "h2", title: "H2", kind: "skit", path: "b.md", textUrl: "", preview: "", words: 10, minutes: 1, tags: [], contentWarning: null, cover: null, originalUrl: "x" }];
const books = [{ id: "b1", title: "B1", chapters: [{ n: 1, title: "x" }, { n: 2, title: "y" }], minutes: 4, cover: null, summary: "", originalUrl: "u", publishedAt: 1, contentWarning: null }];
const shelf = (progress = {}, over = {}) => buildShelf({ site, cardbound: { ok: true, books }, haru: { ok: true, items: haruItems }, progress, lang: "de", ...over });
const lay = (cats, s = shelf()) => layoutShelf({ categories: cats }, s, "de").categories.map((c) => [c.id, c.tiles.map((t) => t.id)]);
const refs = shelf().sections.flatMap((s) => s.tiles.map(tileRef));
assert.deepEqual(refs, ["series:sommer", "text:kurz", "text:lang", "cb:b1", "haru:h1", "haru:h2"]);

// the default: Harutronic, Card Bound, the rest
assert.deepEqual(lay(DEFAULT_SHELF.categories), [["haru", ["h1", "h2"]], ["cardbound", ["b1"]], ["more", ["sommer", "kurz", "lang"]]]);
// explicit beats tag beats source; the order of an explicit list is the order on the shelf
assert.deepEqual(lay([cat({ id: "pick", items: ["haru:h2", "cb:b1", "haru:h1"] }), cat({ id: "tags", tags: ["horror", "mut"] }), cat({ id: "h", sources: ["haru"] }), rest()]),
  [["pick", ["h2", "b1", "h1"]], ["tags", ["sommer", "kurz"]], ["more", ["lang"]]]);
// a tile is in exactly one category, even when two categories list it
assert.deepEqual(lay([cat({ id: "p", items: ["haru:h1"] }), cat({ id: "q", items: ["haru:h1"], sources: ["haru"] }), rest()]).flatMap(([, ids]) => ids).filter((x) => x === "h1").length, 1);
// nothing disappears: unmatched books fall into the last category
assert.deepEqual(lay([cat({ id: "h", sources: ["haru"] }), rest({ sources: [] })]), [["h", ["h1", "h2"]], ["more", ["sommer", "kurz", "lang", "b1"]]]);
// hidden: the category and its books are off the shelf; empty categories are not drawn
assert.deepEqual(lay([cat({ id: "h", sources: ["haru"], hidden: true }), cat({ id: "e", sources: [] }), rest({ sources: ["site", "cardbound"] })]), [["more", ["sommer", "kurz", "lang", "b1"]]]);
assert.deepEqual(categoryOf({ categories: [cat({ items: ["haru:h1"] }), rest()] }, { source: "haru", id: "h1", tags: [] }), { index: 0, pos: 0 });
// English titles and notes follow the language, with German as the fallback
const en = layoutShelf({ categories: [cat({ id: "z", title: { de: "Zett", en: "Zed" }, note: { de: "Hinweis", en: "" }, sources: ["haru"] }), rest()] }, shelf(), "en").categories[0];
assert.equal(en.title, "Zed"); assert.equal(en.note, "Hinweis");
// a source that is not live yet brings its honest link into the category that lists it, with no books
const noCb = buildShelf({ site, cardbound: { ok: false, reason: "status-404" }, haru: { ok: false, reason: "timeout" }, lang: "de" });
const nl = layoutShelf(DEFAULT_SHELF, noCb, "de").categories;
assert.deepEqual(nl.map((c) => [c.id, c.tiles.length, c.fallbacks.map((f) => [f.source, f.state])]), [["haru", 0, [["haru", "unreachable"]]], ["cardbound", 0, [["cardbound", "original"]]], ["more", 3, []]]);
assert.deepEqual(layoutShelf(DEFAULT_SHELF, buildShelf({ lang: "de" }), "de").categories.map((c) => c.id).slice(-1), ["more"], "an empty site still shows the rest category with its empty text");

// an empty rest category is not drawn while the books sit elsewhere
assert.deepEqual(lay([cat({ id: "all", sources: ["site", "haru", "cardbound"] }), rest()]).map((x) => x[0]), ["all"]);

/* ---- continue reading ---- */
const prog = { "cb:b1:1": 100, "haru:h1": 40, "writing:sommer:2": 20, "blog:kurz": 100, "writing:sommer:1": 100 };   // most recent first
let c = continueReading(shelf(prog), prog);
assert.deepEqual(c.map((x) => x.tile.id), ["b1", "h1", "sommer"], "recent first; a finished text is not offered");
assert.equal(c[0].url, "/writing/cardbound/b1/2", "after a finished chapter: the next chapter"); assert.equal(c[1].url, "/writing/haru/h1/read"); assert.equal(c[2].url, "/writing/sommer/2");
assert.deepEqual(continueReading(shelf({}), {}), [], "nothing started: nothing offered");
assert.equal(continueReading(shelf({ "writing:sommer:1": 100, "writing:sommer:2": 100, "writing:sommer:3": 100 }), {}).length, 0, "a finished series is not offered");
const many = { ...site, shorts: Array.from({ length: 9 }, (_, i) => ({ slug: `s${i}`, title: `S${i}`, minutes: 1 })) };
const mp = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`blog:s${i}`, 10 + i]));
assert.equal(continueReading(buildShelf({ site: many, progress: mp, lang: "de" }), mp).length, 6, "at most six");
assert.equal(continueReading(buildShelf({ site: many, progress: mp, lang: "de" }), mp)[0].tile.id, "s0", "order of the reads");

/* ---- the window ---- */
const L = (progress, o) => shelfWindow("de", layoutShelf(DEFAULT_SHELF, shelf(progress), "de"), o);
let h = L(prog, { cont: continueReading(shelf(prog), prog) });
assert.ok(h.indexOf("data-shelf-cont") > 0 && h.indexOf("data-shelf-cont") < h.indexOf('data-shelf="haru"'), "Continue comes first");
assert.ok(h.includes("Kapitel 2 von 2") && h.includes("40 %") && h.includes("Kapitel 2 von 3 · 20 %"), "hints: chapter n of N, percent");
assert.ok(h.includes('href="/writing/cardbound/b1/2"') && h.includes('href="/writing/haru/h1/read"'), "links go to where the reader stopped");
assert.ok(h.indexOf('data-shelf="haru"') < h.indexOf('data-shelf="cardbound"') && h.indexOf('data-shelf="cardbound"') < h.indexOf('data-shelf="more"'), "categories in order");
h = L({}, { cont: [] }); assert.ok(!h.includes("data-shelf-cont") && !h.includes("Weiterlesen"), "signed in, nothing started: no section");
h = L({}, { guest: true }); assert.ok(/data-shelf-cont data-guest hidden/.test(h) && h.includes('data-keys="cb:b1:1 cb:b1:2"') && h.includes('data-urls="/writing/cardbound/b1/1 /writing/cardbound/b1/2"'), "guest: hidden placeholder, tiles carry keys for the browser");
h = L({}, {}); assert.ok(!h.includes("data-shelf-cont"), "no JavaScript and no account: no section");
assert.ok(shelfWindow("en", layoutShelf(DEFAULT_SHELF, shelf(), "en"), { guest: true }).includes("Continue reading"));
h = shelfWindow("de", layoutShelf({ categories: [cat({ title: { de: "<b>x</b>", en: "" }, note: { de: "<i>n</i>", en: "" }, sources: ["haru"] }), rest()] }, shelf(), "de"));
assert.ok(h.includes("&lt;b&gt;x&lt;/b&gt;") && h.includes("&lt;i&gt;n&lt;/i&gt;") && !h.includes("<b>x</b>"), "titles and notes are escaped");

// Continue reading follows the shelf: a book in a hidden category is not offered to a signed-in reader either
{
  const { shelfContent } = await import("../src/library-routes.js");
  const realFetch = globalThis.fetch; globalThis.fetch = () => Promise.reject(new Error("no network in tests"));
  try {
    const p = { "writing:sommer:1": 30 };
    const cfg = (hidden) => ({ categories: [cat({ id: "s", hidden, tags: ["horror"] }), rest()] });
    const shown = await shelfContent({}, "de", site, p, { signedIn: true, stored: cfg(false) });
    const hid = await shelfContent({}, "de", site, p, { signedIn: true, stored: cfg(true) });
    assert.ok(shown.includes("data-shelf-cont") && /\/writing\/sommer/.test(shown), "visible: offered");
    assert.ok(!hid.includes("/writing/sommer"), "hidden: not offered");
  } finally { globalThis.fetch = realFetch; }
}

console.log("library-shelf-unit: ok");

// The configurable Bibliothek shelf (site_blocks key "library.shelf", language "*"): a list of categories, each with a
// title and note in German and English, a show/hide switch and a rule for which books belong in it. Pure functions:
// validation of what the Verwaltung sends, the default layout, the assignment of tiles to categories and the
// "Continue reading" list. Nothing here touches D1 or renders HTML.
//
// Assignment (every tile lands in exactly one category):
//   1. explicit items ("series:sommer", "text:kurz", "haru:<id>", "cb:<id>"), first category that lists it
//   2. tags (a site text's tags or a Haru item's tags, compared in lower case), first category that lists one
//   3. source (site | haru | cardbound), first category that lists it
//   4. otherwise the last category (the "rest" category, which can never be hidden), so nothing disappears.
// A hidden category hides its books from the shelf; they stay readable by their address.

export const SHELF_KEY = "library.shelf";
export const SHELF_SOURCES = ["site", "haru", "cardbound"];
export const SHELF_LIMITS = { categories: 12, title: 60, note: 240, items: 100, tags: 12, tag: 40, id: 32 };
export const CONTINUE_MAX = 6;

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REF = /^(?:series|text|haru|cb):[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufffe\uffff]/;
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** The shelf as it is until Nils saves one: Harutronic, Card Bound, then everything else. */
export const DEFAULT_SHELF = {
  categories: [
    { id: "haru", title: { de: "Harutronic", en: "Harutronic" }, note: { de: "Geschichten von Harutronic aus HaruReader. Alle Texte sind auf Englisch, mit Inhaltshinweis.", en: "Stories by Harutronic from HaruReader. All texts are in English, with a content warning." }, hidden: false, rest: false, sources: ["haru"], items: [], tags: [] },
    { id: "cardbound", title: { de: "Card Bound", en: "Card Bound" }, note: { de: "Geschichten aus der Welt von Card Bound. Sie liegen im Spiel und hier zum Lesen. Texte auf Englisch.", en: "Stories from the world of Card Bound, in the game and here to read. Texts are in English." }, hidden: false, rest: false, sources: ["cardbound"], items: [], tags: [] },
    { id: "more", title: { de: "Weitere Texte", en: "More writing" }, note: { de: "Meine eigenen Serien und Texte.", en: "My own series and texts." }, hidden: false, rest: true, sources: ["site"], items: [], tags: [] },
  ],
};

const text = (v, max, { req = false } = {}) => {
  if (v == null || v === "") return req ? undefined : "";
  if (typeof v !== "string" || CTRL.test(v.replace(/[\n\t]/g, " "))) return undefined;
  const s = v.replace(/\s+/g, " ").trim();
  if (req && !s) return undefined;
  return s.length <= max ? s : undefined;
};
const list = (v, max, one) => {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > max) return undefined;
  const out = [];
  for (const x of v) { const y = one(x); if (y === undefined) return undefined; if (y && !out.includes(y)) out.push(y); }
  return out;
};

/** Validate and normalise what the Verwaltung sends. null = refuse (the caller answers 400). Unknown keys are dropped,
 *  everything else must be exactly valid: caps, known sources, id and reference shapes, one rest category, last. */
export function cleanShelf(d) {
  if (!isObj(d) || !Array.isArray(d.categories) || d.categories.length < 1 || d.categories.length > SHELF_LIMITS.categories) return null;
  const out = [], ids = new Set();
  for (const c of d.categories) {
    if (!isObj(c) || !isObj(c.title)) return null;
    const note = isObj(c.note) ? c.note : {};
    const id = typeof c.id === "string" && c.id.length <= SHELF_LIMITS.id && ID.test(c.id) ? c.id : null;
    const de = text(c.title.de, SHELF_LIMITS.title, { req: true }), en = text(c.title.en, SHELF_LIMITS.title);
    const nde = text(note.de, SHELF_LIMITS.note), nen = text(note.en, SHELF_LIMITS.note);
    const hidden = c.hidden === undefined ? false : c.hidden === true ? true : c.hidden === false ? false : undefined;
    const rest = c.rest === undefined ? false : c.rest === true ? true : c.rest === false ? false : undefined;
    const sources = list(c.sources, SHELF_SOURCES.length, (s) => (SHELF_SOURCES.includes(s) ? s : undefined));
    const items = list(c.items, SHELF_LIMITS.items, (s) => (typeof s === "string" && REF.test(s) ? s : undefined));
    const tags = list(c.tags, SHELF_LIMITS.tags, (s) => { const t = text(s, SHELF_LIMITS.tag); return t === undefined ? undefined : t.toLowerCase(); });
    if (!id || ids.has(id) || [de, en, nde, nen, hidden, rest, sources, items, tags].includes(undefined)) return null;
    ids.add(id);
    out.push({ id, title: { de, en: en || de }, note: { de: nde, en: nen }, hidden, rest, sources, items, tags });
  }
  // exactly one catch-all, at the end, never hidden: this is what keeps every book on the shelf
  if (out.filter((c) => c.rest).length !== 1 || !out[out.length - 1].rest || out[out.length - 1].hidden) return null;
  return { categories: out };
}

/** The configuration to use: a stored one that still validates, else the default. */
export function shelfConfig(stored) { return (stored && cleanShelf(stored)) || DEFAULT_SHELF; }

/** Reference of a tile as the configuration names it. */
export const tileRef = (t) => (t.source === "site" ? `${t.kind === "short" ? "text" : "series"}:${t.id}` : t.source === "cardbound" ? `cb:${t.id}` : `haru:${t.id}`);

/** Which category a tile belongs to: its index into config.categories, and the explicit-item position (or -1). */
export function categoryOf(config, tile) {
  const cats = config.categories, ref = tile.ref || tileRef(tile), tags = (tile.tags || []).map((t) => String(t).toLowerCase());
  let i = cats.findIndex((c) => c.items.includes(ref));
  if (i >= 0) return { index: i, pos: cats[i].items.indexOf(ref) };
  i = cats.findIndex((c) => tags.length && c.tags.some((t) => tags.includes(t)));
  if (i >= 0) return { index: i, pos: -1 };
  i = cats.findIndex((c) => c.sources.includes(tile.source));
  return { index: i >= 0 ? i : cats.length - 1, pos: -1 };
}

/** shelf = buildShelf(...). -> { categories: [{ id, title, note, tiles, fallbacks, rest }], empty }
 *  Hidden categories and categories with nothing to show are left out. The rest category also stays when nothing at
 *  all is on the shelf, and then says that no chapter is public yet. A source that is down or not
 *  live yet brings its link into the category that lists that source. */
export function layoutShelf(config, shelf, lang) {
  const de = lang !== "en", cats = config.categories;
  const buckets = cats.map(() => []);
  for (const s of shelf.sections) for (const t of s.tiles) { const c = categoryOf(config, t); buckets[c.index].push({ t, pos: c.pos, n: buckets[c.index].length }); }
  const fallbackOf = new Map(shelf.sections.filter((s) => s.fallback).map((s) => [s.source, s.fallback]));
  const outCats = [];
  const anyTiles = buckets.some((b, i) => !cats[i].hidden && b.length);
  cats.forEach((c, i) => {
    if (c.hidden) return;
    const tiles = buckets[i].sort((a, b) => (a.pos < 0 ? 1e9 : a.pos) - (b.pos < 0 ? 1e9 : b.pos) || a.n - b.n).map((x) => x.t);
    const fallbacks = c.sources.filter((s) => fallbackOf.has(s) && s !== "site").map((s) => ({ source: s, ...fallbackOf.get(s) }));
    if (!tiles.length && !fallbacks.length && !(c.rest && !anyTiles)) return;
    outCats.push({ id: c.id, title: de ? c.title.de : c.title.en || c.title.de, note: de ? c.note.de : c.note.en || c.note.de, tiles, fallbacks, rest: c.rest });
  });
  return { categories: outCats };
}

/** The reader's started and unfinished books, most recent first. `progress` is { key: pct } in the order the server
 *  returned it (most recently read first). Each entry is the tile plus where to continue. */
export function continueReading(shelf, progress = {}, max = CONTINUE_MAX) {
  const order = new Map(Object.keys(progress).map((k, i) => [k, i]));
  const rows = [];
  for (const s of shelf.sections) for (const t of s.tiles) {
    if (!t.resume) continue;
    const rank = Math.min(...(t.keys || []).map((k) => (order.has(k) ? order.get(k) : 1e9)));
    rows.push({ tile: t, rank, url: t.urls?.[t.resume.index] || t.href });
  }
  return rows.sort((a, b) => a.rank - b.rank).slice(0, max);
}

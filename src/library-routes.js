// Data + rendering for the Bibliothek windows of the Worker (/writing shelf, /writing/cardbound|haru/...).
import { loadHaruManifest, loadHaruText, loadCardBound, buildShelf, haruKey, cbKey, HARU_HOME, CARDBOUND_LIBRARY_PAGE, clothIndex } from "./library.js";
import { libraryOptions } from "./library-env.js";
import { shelfConfig, layoutShelf, continueReading } from "./library-shelf.js";
import { shelfWindow, cardboundBook, haruBook, cardboundReader, haruReader, libraryUnreachable } from "./library-pages.js";

/** The shelf window. `site` as for buildShelf; `progress` { key: pct } of the signed-in reader, most recent first (or {});
 *  `signedIn` decides where "Continue reading" comes from (server progress, or the guest's browser); `stored` is the
 *  site_blocks row "library.shelf" (undefined: the default categories). */
export async function shelfContent(env, lang, site, progress, { signedIn = false, stored } = {}) {
  const o = libraryOptions(env);
  const [cardbound, haru] = await Promise.all([loadCardBound(o), loadHaruManifest(o)]);
  const shelf = buildShelf({ site, cardbound, haru, progress, lang });
  const layout = layoutShelf(shelfConfig(stored), shelf, lang);
  // Continue reading only offers books that are on the shelf: a hidden category takes its books out here too
  const visible = { sections: [{ tiles: layout.categories.flatMap((c) => c.tiles) }] };
  return shelfWindow(lang, layout, signedIn ? { cont: continueReading(visible, progress) } : { guest: true });
}

/** route.m = [path, "cardbound"|"haru", id, "n"|"read"?]. -> { html, title, status } or null (= 404 window). */
export async function libraryPage(env, lang, route, reading, progress = {}) {
  try { return await renderLibraryPage(env, lang, route, reading, progress); }
  catch (e) {
    // a render bug is not "this chapter was deleted": say so (503), log it, and keep the link to the original
    console.error("library page failed", route?.m?.[1], route?.m?.[2], e?.message || e);
    const cb = route?.m?.[1] === "cardbound";
    return { html: libraryUnreachable(lang, cb ? { original: CARDBOUND_LIBRARY_PAGE, name: "Card Bound" } : { original: HARU_HOME, name: "HaruReader" }), title: cb ? "Card Bound" : "HaruReader", status: 503 };
  }
}
async function renderLibraryPage(env, lang, route, reading, progress) {
  const [, src, id, part] = route.m;
  const o = libraryOptions(env);
  if (src === "cardbound") {
    const r = await loadCardBound(o);
    if (!r.ok) {
      if (r.reason === "status-404") return null;   // the route is not live yet: no fake books
      return { html: libraryUnreachable(lang, { original: CARDBOUND_LIBRARY_PAGE, name: "Card Bound" }), title: "Card Bound", status: 503 };
    }
    const book = r.books.find((b) => b.id === id);
    if (!book) return null;
    if (!reading) return { html: cardboundBook(lang, book, progress), title: book.title, status: 200 };
    const n = Number(part), c = book.chapters.find((x) => x.n === n);
    if (!c) return null;
    return { html: cardboundReader(lang, book, n), title: `${book.title} · ${lang === "en" ? "Chapter" : "Kapitel"} ${n}`, status: 200 };
  }
  const m = await loadHaruManifest(o);
  if (!m.ok) return { html: libraryUnreachable(lang, { original: HARU_HOME, name: "HaruReader" }), title: "HaruReader", status: 503 };
  const item = m.items.find((i) => i.id === id);
  if (!item) return null;
  item.colour = clothIndex(`haru:${item.id}`);
  const t = await loadHaruText(item, o);
  if (!reading) {
    // the file can say more than the manifest (hidden, content warning): ask it too, one cached fetch per hour
    if (!t.ok && t.reason === "hidden") return null;
    return { html: haruBook(lang, item, progress, t.ok ? t.contentWarning : null), title: item.title, status: 200 };
  }
  if (!t.ok) {
    if (t.reason === "hidden") return null;
    return { html: libraryUnreachable(lang, { original: HARU_HOME, name: "HaruReader" }), title: item.title, status: 503 };
  }
  const next = item.sequence ? m.items.find((i) => i.sequence === item.sequence && i.seqOrder === item.seqOrder + 1) : null;
  return { html: haruReader(lang, item, t.body, { ...t, next }), title: item.title, status: 200 };
}

/** Does this progress key point at something that exists? (blog.js asks before it stores a read.)
 *  When the source cannot be asked right now (down, timeout), a well-formed key is accepted: the reader did read it,
 *  and the per-reader cap on stored reads bounds the abuse. A source that answers and does not list it says no. */
export async function libraryKeyExists(env, key) {
  const o = libraryOptions(env);
  let m;
  if ((m = /^haru:(.+)$/.exec(key))) { const r = await loadHaruManifest(o); return r.ok ? r.items.some((i) => i.id === m[1]) : r.reason !== "status-404" && r.reason !== "invalid-json"; }
  if ((m = /^cb:([^:]+):(\d+)$/.exec(key))) { const r = await loadCardBound(o); return r.ok ? r.books.some((b) => b.id === m[1] && b.chapters.some((c) => c.n === Number(m[2]))) : r.reason !== "status-404" && r.reason !== "invalid-json"; }
  return false;
}
export { haruKey, cbKey };

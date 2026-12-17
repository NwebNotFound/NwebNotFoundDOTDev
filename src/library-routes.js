// Data + rendering for the Bibliothek windows of the Worker (/writing shelf, /writing/cardbound|haru/...).
import { loadHaruManifest, loadHaruText, loadCardBound, buildShelf, haruKey, cbKey, HARU_HOME, CARDBOUND_LIBRARY_PAGE, clothIndex } from "./library.js";
import { libraryOptions } from "./library-env.js";
import { shelfWindow, cardboundBook, haruBook, cardboundReader, haruReader, libraryUnreachable } from "./library-pages.js";

/** The shelf window. `site` as for buildShelf; `progress` { key: pct } of the signed-in reader (or {}). */
export async function shelfContent(env, lang, site, progress) {
  const o = libraryOptions(env);
  const [cardbound, haru] = await Promise.all([loadCardBound(o), loadHaruManifest(o)]);
  return shelfWindow(lang, buildShelf({ site, cardbound, haru, progress, lang }));
}

/** route.m = [path, "cardbound"|"haru", id, "n"|"read"?]. -> { html, title, status } or null (= 404 window). */
export async function libraryPage(env, lang, route, reading, progress = {}) {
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
  if (!reading) return { html: haruBook(lang, item, progress), title: item.title, status: 200 };
  const t = await loadHaruText(item, o);
  if (!t.ok) {
    if (t.reason === "hidden") return null;
    return { html: libraryUnreachable(lang, { original: HARU_HOME, name: "HaruReader" }), title: item.title, status: 503 };
  }
  return { html: haruReader(lang, item, t.body, t), title: item.title, status: 200 };
}

/** Does this progress key point at something that exists? (blog.js asks before it stores a read.) */
export async function libraryKeyExists(env, key) {
  const o = libraryOptions(env);
  let m;
  if ((m = /^haru:(.+)$/.exec(key))) { const r = await loadHaruManifest(o); return r.ok && r.items.some((i) => i.id === m[1]); }
  if ((m = /^cb:([^:]+):(\d+)$/.exec(key))) { const r = await loadCardBound(o); return r.ok && r.books.some((b) => b.id === m[1] && b.chapters.some((c) => c.n === Number(m[2]))); }
  return false;
}
export { haruKey, cbKey };

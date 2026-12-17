// The Bibliothek windows (T-83): the shelf at /writing, the Card Bound and Harutronic book pages and their readers.
// Pure string builders over the data from src/library.js; every function returns the inner HTML of one NwebOS window,
// readable without JavaScript, German and English. External text never arrives as HTML: Haru Markdown goes through
// src/markdown.js, Card Bound paragraphs are escaped plain text.
import { esc, href, subb, dateLong, dateIso, copyLink } from "./nwebos-apps.js";
import { renderMarkdown } from "./markdown.js";
import { blankCoverSvg, CARDBOUND_LIBRARY_PAGE, HARU_HOME, haruKey, cbKey } from "./library.js";

const KINDS = {
  novel: ["Roman", "Novel"], short: ["Kurztext", "Short text"], book: ["Buch", "Book"], skit: ["Skit", "Skit"],
  story: ["Geschichte", "Story"], "short story": ["Kurzgeschichte", "Short story"],
};
const kindName = (kind, de) => { const k = KINDS[String(kind || "").toLowerCase()]; return k ? k[de ? 0 : 1] : esc(kind || ""); };
const warn = (de) => (de ? "Inhaltshinweis" : "Content warning");

/** Cover: the real picture, or the cloth cover with title and author (Card Bound's 96x80 plate sits on a cloth cover). */
export function coverHtml(t) {
  if (t.cover && !t.plate) {
    return `<span class="cover"><img src="${esc(t.cover.src)}" width="${t.cover.width}" height="${t.cover.height}" alt="" loading="lazy" decoding="async"></span>`;
  }
  const blank = t.blank || { colour: 0, title: t.title, author: "" };
  const svg = blankCoverSvg(blank.title, blank.author, blank.colour, { plate: !!(t.plate && t.cover) }).replace(' role="img"', ' aria-hidden="true"').replace(/ aria-label="[^"]*"/, "");
  if (t.plate && t.cover) {
    return `<span class="cover has-plate">${svg}<img class="plate" src="${esc(t.cover.src)}" width="${t.cover.width}" height="${t.cover.height}" alt="" loading="lazy" decoding="async"></span>`;
  }
  return `<span class="cover">${svg}</span>`;
}

const credit = (de, url, who = "Harutronic / HaruReader") =>
  `<p class="src">${de ? "Quelle" : "Source"}: ${esc(who)} · <a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${de ? "Zum Original" : "Original"}</a></p>`;
const englishNote = (de) => (de ? `<p class="arch" role="note" lang="de">Dieser Text ist auf Englisch.</p>` : `<p class="arch" role="note">This text is in English.</p>`);
const cwBox = (de, text) => text ? `<div class="cw" role="note"><b>${warn(de)}:</b> <span lang="en">${esc(text)}</span></div>` : "";

function hint(de, tile) {
  const r = tile.resume;
  if (!r) return `<span class="cont" data-cont="${de ? "Weiterlesen" : "Continue"}" hidden></span>`;
  const more = tile.chapters > 1 ? ` · ${de ? "Kapitel" : "chapter"} ${r.index + 1}` : "";
  return `<span class="cont">${de ? "Weiterlesen" : "Continue"}${more}</span>`;
}

function tile(de, t) {
  const meta = [kindName(t.kind, de), t.chapters > 1 ? `${t.chapters} ${de ? "Kapitel" : "chapters"}` : t.minutes ? `${t.minutes} ${de ? "Min." : "min"}` : ""].filter(Boolean).join(" · ");
  const english = t.source !== "site" || (t.lang && t.lang !== (de ? "de" : "en"));
  return `<li class="tile"><a href="${esc(t.href)}"${t.keys?.length ? ` data-keys="${esc(t.keys.join(" "))}"` : ""}>${coverHtml(t)}<b class="tt">${esc(t.title)}</b>`
    + `<small class="tm">${meta}${t.source !== "site" || english ? ` · <span lang="en">EN</span>` : ""}</small>${t.warning ? `<small class="tw"><b>${warn(de)}:</b> <span lang="en">${esc(t.warning)}</span></small>` : ""}${hint(de, t)}</a></li>`;
}

const outside = (de, state, href_, name) => {
  if (state === "unreachable") return `<p class="nz" role="status">${de ? "Gerade nicht erreichbar." : "Not reachable right now."} <a href="${esc(href_)}" rel="noopener noreferrer" target="_blank">${de ? `${esc(name)} im Original lesen` : `Read ${esc(name)} at the original`}</a></p>`;
  return `<p class="nz">${de ? "Diese Bibliothek liegt im Spiel selbst." : "This library lives in the game itself."} <a href="${esc(href_)}" rel="noopener noreferrer" target="_blank">${de ? "Card Bound-Bibliothek öffnen" : "Open the Card Bound library"}</a></p>`;
};

/** The shelf: `shelf` from buildShelf(). */
export function shelfWindow(lang, shelf) {
  const de = lang !== "en";
  const heads = { nils: de ? "Nils" : "Nils", cardbound: "Card Bound", haru: "Harutronic" };
  const notes = {
    cardbound: de ? "Geschichten aus der Welt von Card Bound. Sie liegen im Spiel und hier zum Lesen. Texte auf Englisch." : "Stories from the world of Card Bound, in the game and here to read. Texts are in English.",
    haru: de ? "Geschichten von Harutronic aus HaruReader. Alle Texte sind auf Englisch, mit Inhaltshinweis." : "Stories by Harutronic from HaruReader. All texts are in English, with a content warning.",
  };
  const sections = shelf.sections.map((s) => {
    let body;
    if (s.tiles.length) body = `<ul class="grid" role="list">${s.tiles.map((t) => tile(de, t)).join("")}</ul>`;
    else if (s.id === "nils") body = `<p class="empty">${de ? "Noch ist kein Kapitel öffentlich. Geschichten, die ich hier veröffentliche, erscheinen auch im RSS-Feed." : "No chapters are public yet. Stories I publish here will also appear in the RSS feed."}</p>`;
    else body = outside(de, s.fallback?.state, s.fallback?.href || (s.id === "haru" ? HARU_HOME : CARDBOUND_LIBRARY_PAGE), s.id === "haru" ? "Harutronic" : "Card Bound");
    // a source that works but is also shown as tiles keeps a link to the original
    const note = notes[s.id] ? `<p class="sn">${notes[s.id]}</p>` : "";
    return `<section class="shelf-sec" data-shelf="${s.id}" aria-labelledby="sh-${s.id}"><h2 class="sh" id="sh-${s.id}">${heads[s.id]}</h2>${note}${body}</section>`;
  }).join("");
  return `<div class="lib shelf"><div class="shelf-top"><h1 class="shelf-h">${de ? "Bibliothek" : "Library"}</h1>${subb("writing", lang)}</div>${sections}</div>`;
}

/* ---- book pages ---- */
const startLink = (de, base, resume, firstUrl, single) => {
  const r = resume;
  return r ? { url: r.url, label: de ? "Weiterlesen" : "Continue" } : { url: firstUrl, label: single ? (de ? "Lesen" : "Read") : (de ? "Von vorn lesen" : "Start reading") };
};
const back = (de, lang) => `<p class="crumbs"><a href="${href(lang, "/writing")}" data-open="writing">‹ ${de ? "Bibliothek" : "Library"}</a></p>`;

export function cardboundBook(lang, book, progress = {}) {
  const de = lang !== "en";
  const base = (n) => href(lang, `/writing/cardbound/${book.id}/${n}`);
  const done = (n) => (Number(progress[cbKey(book.id, n)]) || 0);
  const cur = book.chapters.find((c) => done(c.n) > 0 && done(c.n) < 100) || (() => { const last = [...book.chapters].reverse().find((c) => done(c.n) >= 100); return last && book.chapters[last.n] ? book.chapters[last.n] : null; })();
  const go = startLink(de, base, cur ? { url: base(cur.n) } : null, base(1), book.chapters.length === 1);
  const rows = book.chapters.map((c) => `<li><a href="${base(c.n)}"><span class="n">${c.n}</span><b>${esc(c.title)}</b>${done(c.n) >= 100 ? `<em>${de ? "gelesen" : "read"}</em>` : done(c.n) > 0 ? `<em>${done(c.n)} %</em>` : "<em></em>"}</a></li>`).join("");
  const when = book.publishedAt ? ` · <time datetime="${dateIso(book.publishedAt)}">${esc(dateLong(book.publishedAt, lang))}</time>` : "";
  return `<div class="lib lbook" data-source="cardbound">${back(de, lang)}<header class="bkh">${coverHtml({ cover: book.cover, plate: !!book.cover, blank: { colour: 0, title: book.title, author: "Card Bound" }, title: book.title })}<div>
<small>${kindName("book", de)} · Card Bound${when}</small><h1>${esc(book.title)}</h1>
<p class="bmeta">${book.chapters.length} ${de ? "Kapitel" : book.chapters.length === 1 ? "chapter" : "chapters"} · ${book.minutes} ${de ? "Min. Lesezeit" : "min read"} · <span lang="en">EN</span></p>
${cwBox(de, book.contentWarning)}${book.summary ? `<p class="sum" lang="en">${esc(book.summary)}</p>` : ""}${englishNote(de)}
<p class="btns"><a class="xpbtn go" href="${go.url}">${go.label}</a></p></div></header>
<h2 class="h3">${de ? "Kapitel" : "Chapters"}</h2><ol class="chs">${rows}</ol>${credit(de, book.originalUrl, "Card Bound")}</div>`;
}

export function haruBook(lang, item, progress = {}, warning = null) {
  const de = lang !== "en";
  const read = href(lang, `/writing/haru/${item.id}/read`);
  const p = Number(progress[haruKey(item.id)]) || 0;
  const go = p > 0 && p < 100 ? { url: read, label: de ? "Weiterlesen" : "Continue" } : { url: read, label: de ? "Lesen" : "Read" };
  return `<div class="lib lbook" data-source="haru">${back(de, lang)}<header class="bkh">${coverHtml({ cover: item.cover, blank: { colour: item.colour ?? 0, title: item.title, author: "Harutronic" }, title: item.title })}<div>
<small>${kindName(item.kind, de)} · Harutronic</small><h1>${esc(item.title)}</h1>
<p class="bmeta">${item.minutes} ${de ? "Min. Lesezeit" : "min read"} · <span lang="en">EN</span>${item.tags?.length ? ` · ${item.tags.map((t) => "#" + esc(t)).join(" ")}` : ""}</p>
${cwBox(de, warning || item.contentWarning)}${item.preview ? `<p class="sum" lang="en">${esc(item.preview)}</p>` : ""}${englishNote(de)}
<p class="btns"><a class="xpbtn go" href="${go.url}">${go.label}</a></p></div></header>${credit(de, item.originalUrl)}</div>`;
}

/* ---- readers ---- */
const FS = (de) => `<button type="button" class="tbtn" data-fs="-1" aria-label="${de ? "Schrift kleiner" : "Smaller text"}">A−</button><button type="button" class="tbtn" data-fs="1" aria-label="${de ? "Schrift größer" : "Larger text"}">A+</button><button type="button" class="tbtn" data-width aria-pressed="false" aria-label="${de ? "Breite Spalte" : "Wide column"}">↔</button><button type="button" class="tbtn" data-paper aria-pressed="false" aria-label="${de ? "Nachtpapier" : "Night paper"}">☾</button>`;
const bar = (de, lang, backUrl, backLabel, title, copyPath) => `<div class="rbar"><a class="tbtn" href="${backUrl}" data-open="writing">‹ ${backLabel}</a><span class="rtitle">${title}</span><span class="sp"></span>${FS(de)}${copyLink(de, "https://nwebnotfound.dev/" + (de ? "de" : "en") + copyPath)}</div>`;

export function cardboundReader(lang, book, n) {
  const de = lang !== "en";
  const i = book.chapters.findIndex((c) => c.n === n), c = book.chapters[i];
  const prev = book.chapters[i - 1], next = book.chapters[i + 1];
  const link = (x) => href(lang, `/writing/cardbound/${book.id}/${x.n}`);
  const total = book.chapters.length, of = `${de ? "Kapitel" : "Chapter"} ${c.n} ${de ? "von" : "of"} ${total}`;
  const list = `<details class="chlist"><summary>${de ? "Kapitel" : "Chapters"} (${of})</summary><ol class="chs">${book.chapters.map((x) => `<li><a href="${link(x)}"${x.n === c.n ? ' aria-current="page"' : ""}><span class="n">${x.n}</span><b>${esc(x.title)}</b></a></li>`).join("")}</ol></details>`;
  const text = c.paragraphs.map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<div class="rd rbook" data-read="${esc(cbKey(book.id, c.n))}" data-lib="cardbound">${bar(de, lang, href(lang, `/writing/cardbound/${book.id}`), de ? "Buch" : "Book", `${esc(book.title)} · ${of}`, `/writing/cardbound/${esc(book.id)}/${c.n}`)}
<div class="prog" aria-hidden="true"><i></i></div><div class="rscroll"><article class="page" lang="en"><p class="kap">${de ? "Kapitel" : "Chapter"} ${c.n}</p><h1>${esc(c.title)}</h1>${cwBox(de, book.contentWarning)}${englishNote(de)}${list}<div class="drop">${text}</div>
${credit(de, book.originalUrl, "Card Bound")}
<nav class="pn2" aria-label="${de ? "Kapitel" : "Chapters"}">${prev ? `<a href="${link(prev)}" data-prev><small>‹ ${de ? "Kapitel" : "Chapter"} ${prev.n}</small>${esc(prev.title)}</a>` : "<span></span>"}${next ? `<a href="${link(next)}" data-next><small>${de ? "Kapitel" : "Chapter"} ${next.n} ›</small>${esc(next.title)}</a>` : `<a href="${href(lang, `/writing/cardbound/${book.id}`)}"><small>${de ? "Ende" : "The end"}</small>${de ? "Zurück zum Buch" : "Back to the book"}</a>`}</nav></article></div></div>`;
}

/** body: the Markdown body of the Haru text. The warning comes before the text, always. */
export function haruReader(lang, item, body, meta = {}) {
  const de = lang !== "en";
  const md = String(body || "").replace(/^\s*#[ \t]+[^\n]*\n+/, "");   // the window shows the title itself
  const warning = meta.contentWarning || item.contentWarning;
  return `<div class="rd rbook" data-read="${esc(haruKey(item.id))}" data-lib="haru">${bar(de, lang, href(lang, `/writing/haru/${item.id}`), de ? "Buch" : "Book", esc(item.title), `/writing/haru/${esc(item.id)}`)}
<div class="prog" aria-hidden="true"><i></i></div><div class="rscroll"><article class="page" lang="en"><p class="kap">${kindName(item.kind, de)} · Harutronic · ${item.minutes} ${de ? "Min. Lesezeit" : "min read"}</p><h1>${esc(item.title)}</h1>${cwBox(de, warning)}${englishNote(de)}<div class="drop">${renderMarkdown(md)}</div>
${credit(de, item.originalUrl)}
<nav class="pn2"><a href="${href(lang, `/writing/haru/${item.id}`)}"><small>${de ? "Ende" : "The end"}</small>${de ? "Zurück zum Buch" : "Back to the book"}</a><a href="${href(lang, "/writing")}" data-open="writing"><small>${de ? "Bibliothek" : "Library"}</small>${de ? "Weitere Bücher" : "More books"}</a></nav></article></div></div>`;
}

/** Not reachable right now (never a 500): the page says so and links the original. */
export function libraryUnreachable(lang, { original, name }) {
  const de = lang !== "en";
  return `<div class="lib lib-empty nz-page" role="status"><header><h1>${de ? "Gerade nicht erreichbar" : "Not reachable right now"}</h1></header>
<p>${de ? `Die Quelle ${esc(name)} antwortet im Moment nicht. Versuch es in ein paar Minuten noch einmal.` : `The source ${esc(name)} is not answering at the moment. Try again in a few minutes.`}</p>
<p><a class="xpbtn" href="${esc(original)}" rel="noopener noreferrer" target="_blank">${de ? "Zum Original" : "Open the original"}</a> <a class="xpbtn" href="${href(lang, "/writing")}" data-open="writing">${de ? "Zur Bibliothek" : "Back to the library"}</a></p></div>`;
}

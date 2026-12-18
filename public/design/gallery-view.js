// Gallery (T-99): the views, shared by the Worker (src/gallery.js renders the no-JS page and the window's first view)
// and the window module (public/design/nwebos-gallery.js renders the next views from the same data, without a
// request). Pure: data in, HTML out. Only public artwork ever reaches `data` (src/gallery.js decides that).
//
// data = { collections: [{ slug, de, en, dde, den, smart, count }], items: [{ c, s, de, en, dde, den, date, artist,
//   pde, pen, tags, links, kind, w, h, feat, wall, dl, t, d, o }] }
// view = { c, s, q, tag }: folder slug, artwork slug, search text, tag.

export const SMART_WALLPAPERS = "wallpapers";

const L = {
  de: {
    app: "Galerie", intro: "Bilder aus Nils’ Projekten: Hintergründe, Pixel-Art und Spielgrafik. Wähle einen Ordner oder öffne ein Bild.",
    folders: "Ordner", featured: "Ausgewählt", favs: "Favoriten", up: "Zur Galerie", upFolder: "Zum Ordner", search: "Suchen", searchPh: "Bilder suchen …",
    allTags: "Alle Stichwörter", tag: "Stichwort", go: "Suchen", reset: "Filter zurücksetzen", results: "Suche", empty: "In diesem Ordner ist noch nichts.",
    noHit: "Kein Bild passt zu dieser Suche.", noFav: "Noch keine Favoriten. Öffne ein Bild und markiere es mit dem Stern.",
    pics: (n) => n === 1 ? "1 Bild" : `${n} Bilder`, inFolders: (n, f) => `${n === 1 ? "1 Bild" : n + " Bilder"} in ${f === 1 ? "1 Ordner" : f + " Ordnern"}`,
    pos: (i, n) => `Bild ${i} von ${n}`, prev: "Vorheriges Bild", next: "Nächstes Bild", zoomIn: "Vergrößern", zoomOut: "Verkleinern", fit: "Einpassen",
    actual: "Originalgröße", show: "Diashow", stop: "Diashow anhalten", full: "Vollbild", info: "Info", fav: "Favorit", favAdd: "Zu Favoriten", favDel: "Aus Favoriten entfernen", share: "Link kopieren",
    wall: "Als Hintergrund", dl: "Herunterladen", viewer: "Bildbetrachter", made: "Erstellt", artist: "Künstler", source: "Herkunft", folder: "Ordner", size: "Größe",
    tags: "Stichwörter", related: "Mehr dazu", kinds: { pixel: "Pixel-Art", illustration: "Illustration", animated: "Animation" }, motion: "Animation ist pausiert (weniger Bewegung). Das Standbild ist zu sehen.",
    play: "Animation zeigen", treeLabel: "Ordner der Galerie", nojs: "Zoom, Diashow und Favoriten brauchen JavaScript. Mit den Links wechselst du die Bilder.",
    more: "Mehr", moreLabel: "Weitere Aktionen", nf: "Bild nicht gefunden", nfText: "Dieses Bild gibt es nicht oder nicht mehr. Vielleicht ist es in einem anderen Ordner.", nfDir: "Ordner nicht gefunden", nfDirText: "Diesen Ordner gibt es nicht oder er ist noch leer.", nfFolder: (f) => `Zum Ordner „${f}“`,
    quote: (q) => `„${q}“`, kind: "Art", fullOff: "Vollbild beenden", none: "Noch leer",
  },
  en: {
    app: "Gallery", intro: "Pictures from Nils’ projects: wallpapers, pixel art and game art. Pick a folder or open a picture.",
    folders: "Folders", featured: "Featured", favs: "Favourites", up: "Back to the gallery", upFolder: "Back to the folder", search: "Search", searchPh: "Search pictures …",
    allTags: "All tags", tag: "Tag", go: "Search", reset: "Reset filters", results: "Search", empty: "Nothing in this folder yet.",
    noHit: "No picture matches this search.", noFav: "No favourites yet. Open a picture and mark it with the star.",
    pics: (n) => n === 1 ? "1 picture" : `${n} pictures`, inFolders: (n, f) => `${n === 1 ? "1 picture" : n + " pictures"} in ${f === 1 ? "1 folder" : f + " folders"}`,
    pos: (i, n) => `Picture ${i} of ${n}`, prev: "Previous picture", next: "Next picture", zoomIn: "Zoom in", zoomOut: "Zoom out", fit: "Fit",
    actual: "Actual size", show: "Slideshow", stop: "Stop slideshow", full: "Full screen", info: "Info", fav: "Favourite", favAdd: "Add to favourites", favDel: "Remove from favourites", share: "Copy link",
    wall: "Set as wallpaper", dl: "Download", viewer: "Picture viewer", made: "Created", artist: "Artist", source: "Source", folder: "Folder", size: "Size",
    tags: "Tags", related: "Related", kinds: { pixel: "Pixel art", illustration: "Illustration", animated: "Animation" }, motion: "Animation paused (reduced motion). You see the still picture.",
    play: "Show the animation", treeLabel: "Gallery folders", nojs: "Zoom, slideshow and favourites need JavaScript. Use the links to change pictures.",
    more: "More", moreLabel: "More actions", nf: "Picture not found", nfText: "This picture does not exist or is no longer here. It may be in another folder.", nfDir: "Folder not found", nfDirText: "This folder does not exist or is still empty.", nfFolder: (f) => `Open the folder “${f}”`,
    quote: (q) => `“${q}”`, kind: "Type", fullOff: "Leave full screen", none: "Empty for now",
  },
};
export const labels = (lang) => L[lang === "en" ? "en" : "de"];

/** Tags are stored as lowercase slugs; known ones have a label per language, others show as written. */
export const TAGS = {
  wallpaper: ["Hintergrund", "Wallpaper"], landscape: ["Landschaft", "Landscape"], "pixel-art": ["Pixel-Art", "Pixel art"],
  nwebos: ["NwebOS", "NwebOS"], icon: ["Symbol", "Icon"], night: ["Nacht", "Night"], day: ["Tag", "Day"], cat: ["Katze", "Cat"],
  "card-bound": ["Card Bound", "Card Bound"], phone: ["Handy", "Phone"], cyberpunk: ["Cyberpunk", "Cyberpunk"], city: ["Stadt", "City"],
  character: ["Figur", "Character"],
};
export const tagLabel = (t, lang) => TAGS[t] ? TAGS[t][lang === "en" ? 1 : 0] : t;

const MONTHS = {
  de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
/** "2026-12-13" → "13. Dezember 2026" / "13 December 2026". */
export function fmtDate(iso, lang) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || "");
  if (!m) return "";
  const month = MONTHS[lang === "en" ? "en" : "de"][Number(m[2]) - 1];
  return month ? lang === "en" ? `${Number(m[3])} ${month} ${m[1]}` : `${Number(m[3])}. ${month} ${m[1]}` : "";
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tx = (o, lang, k = "") => (lang === "en" ? o[(k || "") + "en"] || o[(k || "") + "de"] : o[(k || "") + "de"] || o[(k || "") + "en"]) || "";
export const title = (it, lang) => tx(it, lang);
const descOf = (it, lang) => lang === "en" ? it.den || it.dde || "" : it.dde || it.den || "";
const norm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Address of a gallery view in a language. */
export function galleryHref(lang, c = "", s = "", query = "") {
  const p = "/gallery" + (c ? "/" + c : "") + (c && s ? "/" + s : "");
  return (lang === "en" ? "/en" : "") + p + (query ? "?" + query : "");
}

/** The folders a visitor sees: built-in ones always, placeholders only with something in them. */
export function visibleCollections(data) {
  return data.collections.filter((c) => !c.placeholder || c.count > 0);
}
/** The pictures of a folder, in the folder's order. The Wallpapers folder gathers every picture allowed as wallpaper. */
export function itemsIn(data, slug) {
  const col = data.collections.find((c) => c.slug === slug);
  if (!col) return [];
  if (col.smart !== "wallpaper") return data.items.filter((it) => it.c === slug);
  // Addresses here are the slug alone, so the first piece with a slug wins (the admin refuses a second wallpaper with
  // the same address; this keeps the list, its count and prev/next consistent if one slips through anyway).
  const seen = new Set();
  return data.items.filter((it) => (it.c === slug || it.wall) && !seen.has(it.s) && seen.add(it.s));
}
export function search(data, q, tag) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  return data.items.filter((it) => {
    if (tag && !it.tags.includes(tag)) return false;
    if (!words.length) return true;
    const hay = norm([it.de, it.en, it.dde, it.den, it.artist, ...it.tags, ...it.tags.map((t) => tagLabel(t, "de") + " " + tagLabel(t, "en"))].join(" "));
    return words.every((w) => hay.includes(w));
  });
}
export function allTags(data) {
  return [...new Set(data.items.flatMap((it) => it.tags))].sort();
}

/** What an address shows. type: root | folder | item | search | favs | notfound. `favs` is a list of "c/s" keys (client only). */
export function resolve(data, view, favs = null) {
  const c = view.c || "", s = view.s || "";
  const col = c ? visibleCollections(data).find((x) => x.slug === c) : null;
  if (c && !col) return { type: "notfound" };
  if (s) {
    const list = itemsIn(data, c), i = list.findIndex((it) => it.s === s && (col.smart === "wallpaper" || it.c === c));
    return i < 0 ? { type: "notfound" } : { type: "item", col, list, i, item: list[i] };
  }
  if (col) return { type: "folder", col, list: itemsIn(data, c) };
  if (favs) return { type: "favs", list: data.items.filter((it) => favs.includes(it.c + "/" + it.s)) };
  if (view.q || view.tag) return { type: "search", list: search(data, view.q || "", view.tag || "") };
  return { type: "root", list: data.items.filter((it) => it.feat) };
}

/** The wallpaper value "Set as wallpaper" stores: a built-in paper id or g:/gp: + collection/slug. */
export const wallValue = (it) => !it.wall ? "" : it.wall;

const icon = (sprite, k, size = 16) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="${esc(sprite)}#i-${k}"/></svg>`;
const extOf = (url) => (/\.([a-z0-9]{3,4})(?:\?|$)/i.exec(url || "") || [, "png"])[1].toLowerCase();

/** An AVIF thumbnail behind a <picture> with the WebP copy for browsers without AVIF (it.av / it.fb, src/gallery.js). */
function small(it, img) {
  return it.av && it.av.includes("t") && it.fb ? `<picture><source type="image/avif" srcset="${esc(it.t)}">${img.replace(`src="${esc(it.t)}"`, `src="${esc(it.fb)}"`)}</picture>` : img;
}
/** Phones load the medium copy (Nils' brief: "phones download the medium one"). The viewer is about 375-430 px wide
 *  there, but `sizes` deliberately says 320 px, so even a 3× screen asks for 960 px: about 2.4 device pixels per CSS
 *  pixel, which looks the same as 3 on a phone and saves the 1600 px download. Nothing is scaled up in the file; the
 *  browser just draws 960 px across the screen. Bigger windows load the display copy, and zooming in switches to it
 *  (nwebos-gallery.js). Bigger windows: the stage is at most about three quarters of the screen wide (the info pane
 *  takes the rest), and the window module narrows `sizes` to the measured stage. An AVIF thumbnail never occurs any
 *  more (thumbnails are WebP); small() still covers one. */
export const VIEW_SIZES = "(max-width: 700px) 320px, 75vw";
function bigImg(it, cls, alt) {
  const set = it.m && it.mw ? ` srcset="${esc(it.m)} ${it.mw}w, ${esc(it.d)} ${it.w}w" sizes="${VIEW_SIZES}"` : "";
  const img = (src, srcset) => `<img class="${cls}" src="${esc(src)}"${srcset} alt="${esc(alt)}" width="${it.w}" height="${it.h}" decoding="async" draggable="false" data-gv-hires="${esc(it.d)}">`;
  if (!it.av || !it.fb || !(it.av.includes("d") || it.av.includes("m"))) return img(it.d, set);
  // AVIF: the <source> lists the copies for browsers that read AVIF; the others show the WebP copy.
  return `<picture><source type="image/avif"${set || ` srcset="${esc(it.d)}"`}>${img(it.fb, "")}</picture>`;
}

function thumb(it, lang, href) {
  const px = it.kind === "pixel" ? " px" : "";
  return `<li><a href="${esc(href)}" data-gal-item="${esc(it.c + "/" + it.s)}"><span class="gal-th">${small(it, `<img class="${px.trim()}" src="${esc(it.t)}" alt="" width="${it.w}" height="${it.h}" loading="lazy" decoding="async">`)}</span><span class="gal-cap">${esc(title(it, lang))}</span></a></li>`;
}
function grid(list, lang, folder) {
  return `<ul class="gal-grid">${list.map((it) => thumb(it, lang, galleryHref(lang, folder || it.c, it.s))).join("")}</ul>`;
}

function tree(data, lang, sprite, cur, r) {
  const t = labels(lang), cols = visibleCollections(data);
  const row = (href, ic, name, n, on, extra = "") => `<li${extra}><a href="${esc(href)}"${on ? ' aria-current="page"' : ""}>${icon(sprite, ic)}<span>${esc(name)}</span>${n == null ? "" : `<small>${n}</small>`}</a></li>`;
  return `<nav class="gal-tree" aria-label="${t.treeLabel}"><ul>${row(galleryHref(lang), "gallery", t.app, null, r.type === "root" || r.type === "search")}`
    + cols.map((c) => row(galleryHref(lang, c.slug), c.smart ? "gallery" : "portfolio", tx(c, lang), c.count, cur === c.slug, c.count > 0 ? "" : ' class="gal-none"')).join("")
    + row(galleryHref(lang, "", "", "fav=1"), "star", t.favs, null, r.type === "favs", ` data-gal-favs${r.type === "favs" ? "" : " hidden"}`) + `</ul></nav>`;
}

function finder(data, lang, view) {
  const t = labels(lang), tags = allTags(data);
  return `<form class="gal-find" role="search" action="${esc(galleryHref(lang))}" method="get"><input name="q" type="search" value="${esc(view.q || "")}" placeholder="${t.searchPh}" aria-label="${t.search}" maxlength="80" autocomplete="off" data-gal-q>`
    + `<select name="tag" aria-label="${t.tag}" data-gal-tag><option value="">${t.allTags}</option>${tags.map((g) => `<option value="${esc(g)}"${g === view.tag ? " selected" : ""}>${esc(tagLabel(g, lang))}</option>`).join("")}</select>`
    + `<button class="xpbtn" type="submit">${t.go}</button></form>`;
}

function viewer(r, lang, sprite) {
  const t = labels(lang), it = r.item, n = r.list.length, folder = r.col.slug;
  const prev = n > 1 ? r.list[(r.i - 1 + n) % n] : null, next = n > 1 ? r.list[(r.i + 1) % n] : null;
  const name = title(it, lang), d = descOf(it, lang), prov = lang === "en" ? it.pen || it.pde : it.pde || it.pen;
  const px = it.kind === "pixel" ? " px" : "";
  const img = it.kind === "illustration" ? bigImg(it, "gv-img" + px, name) : `<img class="gv-img${px}" src="${esc(it.d)}" alt="${esc(name)}" width="${it.w}" height="${it.h}" decoding="async" draggable="false">`;
  // Animated work: a reduced-motion setting of the system shows the still thumbnail instead, also without JS.
  const pic = it.kind === "animated" && it.t !== it.d ? `<picture><source media="(prefers-reduced-motion: reduce)" srcset="${esc(it.t)}">${img}</picture>` : img;
  const nav = (o, k, rel, label) => o ? `<a class="xpbtn gv-nav" href="${esc(galleryHref(lang, folder, o.s))}" rel="${rel}" data-gv-${k} aria-label="${label}" title="${label}">${icon(sprite, "c-" + k)}</a>`
    : `<span class="xpbtn gv-nav" aria-disabled="true" title="${label}">${icon(sprite, "c-" + k)}</span>`;
  // JS-only controls carry `hidden` in the page (no dead buttons without JS); the window module shows them. The
  // toolbar is one row at every size: the main controls, then "More" (a <details>, so Download works without JS) with
  // the actions that need a word to be clear on a touch screen, where a tooltip never shows.
  const btn = (attr, ic, label, extra = "", cls = "") => `<button type="button" class="xpbtn${cls}" ${attr} title="${label}" aria-label="${label}" hidden${extra}>${ic ? icon(sprite, ic) : ""}<span>${label}</span></button>`;
  const item = (attr, ic, label, extra = "") => `<button type="button" class="gv-mi" ${attr} hidden${extra}>${icon(sprite, ic)}<span>${label}</span></button>`;
  const dl = it.dl && it.o ? `<a class="gv-mi" href="${esc(it.o)}" download="${esc(it.s + "." + (it.x || extOf(it.o)))}" data-gv-dl>${icon(sprite, "c-down")}<span>${t.dl}</span></a>` : "";
  const tagLinks = it.tags.map((g) => `<a href="${esc(galleryHref(lang, "", "", "tag=" + encodeURIComponent(g)))}" rel="tag">${esc(tagLabel(g, lang))}</a>`).join(", ");
  const rows = [
    it.date && [t.made, `<time datetime="${esc(it.date)}">${esc(fmtDate(it.date, lang))}</time>`],
    it.artist && [t.artist, esc(it.artist)],
    prov && [t.source, esc(prov)],
    [t.folder, `<a href="${esc(galleryHref(lang, it.c))}">${esc(tx(r.home || r.col, lang))}</a>`],
    // Size and type on their own rows: a narrow info pane wrapped "1600 × 681 px ·" with the dot left hanging.
    [t.size, `${it.w}&nbsp;×&nbsp;${it.h}&nbsp;px`],
    t.kinds[it.kind] && [t.kind, t.kinds[it.kind]],
    tagLinks && [t.tags, tagLinks],
  ].filter(Boolean);
  const links = (it.links || []).filter((l) => l && l.href);
  // --gv-ar (height / width) lets the stage keep the picture's shape before the picture or the script arrives.
  const ar = Math.round((it.h / Math.max(1, it.w)) * 10000) / 10000 || 1;
  return `<article class="gv" data-kind="${esc(it.kind)}" data-gv-key="${esc(it.c + "/" + it.s)}" data-gv-paper="${esc(wallValue(it))}" aria-label="${esc(name)}" style="--gv-ar:${ar}">
<div class="gv-stage" data-gv-stage>${pic}</div>
<div class="gv-tools" role="toolbar" aria-label="${t.viewer}"><a class="xpbtn gv-up" href="${esc(galleryHref(lang, folder))}" data-gv-up title="${t.upFolder}" aria-label="${t.upFolder}">${icon(sprite, "c-up")}<span>${t.upFolder}</span></a>`
    + `${nav(prev, "prev", "prev", t.prev)}${nav(next, "next", "next", t.next)}<span class="gv-sep" aria-hidden="true"></span>`
    + btn('data-gv-zoom="out"', "c-minus", t.zoomOut, "", " gv-step") + btn('data-gv-zoom="fit"', "", t.fit) + btn('data-gv-zoom="in"', "c-plus", t.zoomIn, "", " gv-step")
    + btn("data-gv-show", "c-play", t.show, ' aria-pressed="false"') + btn("data-gv-info", "", t.info, ' aria-pressed="true"')
    + btn("data-gv-full", "c-max", t.full, ' aria-pressed="false"', " gv-fullb")
    + `<details class="gv-more"${dl ? "" : " hidden"} data-gv-more><summary class="xpbtn" title="${t.moreLabel}">${t.more}<b aria-hidden="true">▾</b></summary><div class="gv-menu">`
    + item("data-gv-fav", "star", t.favAdd, ' aria-pressed="false"') + item("data-gv-share", "c-ext", t.share) + item("data-gv-full", "c-max", t.full, ' aria-pressed="false"')
    + (it.wall ? item("data-gv-wall", "gallery", t.wall) : "") + dl
    + `</div></details></div>
<aside class="gv-info" data-gv-infopane><h1>${esc(name)}</h1>${d ? `<p class="gv-desc">${esc(d)}</p>` : ""}${it.kind === "animated" ? `<p class="gv-motion">${t.motion}</p>` : ""}
<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
${links.length ? `<h2>${t.related}</h2><ul class="gv-links">${links.map((l) => `<li><a href="${esc(l.href)}"${/^https?:/.test(l.href) ? ' rel="noopener"' : ""}>${esc(lang === "en" ? l.en || l.de : l.de || l.en)}</a></li>`).join("")}</ul>` : ""}
<noscript><p class="gv-nojs">${t.nojs}</p></noscript></aside>
</article>`;
}

/**
 * The whole window content for a view. opts: { sprite, favs } (favs only on the client: the favourites folder).
 * Returns { html, title, status, r }.
 */
export function render(data, lang, view, opts = {}) {
  lang = lang === "en" ? "en" : "de";
  const t = labels(lang), sprite = opts.sprite || "/design/nwebos-icons.svg";
  const r = resolve(data, view, view.fav ? opts.favs || [] : null);
  if (r.type === "item") r.home = data.collections.find((c) => c.slug === r.item.c);
  const cols = visibleCollections(data);
  let main = "", status = "", name = t.app;
  if (r.type === "root") {
    main = `<h1>${t.app}</h1><p class="gal-intro">${t.intro}</p><h2>${t.folders}</h2><ul class="gal-folders">${[...cols.filter((c) => c.count > 0), ...cols.filter((c) => !(c.count > 0))].map((c) => {
      // Built-in folders without pictures yet come last and dimmed: a row of empty frames read as unfinished.
      const first = itemsIn(data, c.slug)[0];
      return `<li${c.count > 0 ? "" : ' class="gal-none"'}><a href="${esc(galleryHref(lang, c.slug))}"><span class="gal-fth">${first ? small(first, `<img class="${first.kind === "pixel" ? "px" : ""}" src="${esc(first.t)}" alt="" loading="lazy" decoding="async">`) : ""}${icon(sprite, c.smart ? "gallery" : "portfolio", 32)}</span><b>${esc(tx(c, lang))}</b><small>${c.count > 0 ? t.pics(c.count) : t.none}</small></a></li>`;
    }).join("")}</ul>${r.list.length ? `<h2>${t.featured}</h2>${grid(r.list, lang)}` : ""}`;
    status = t.inFolders(data.items.length, cols.length);
  } else if (r.type === "folder") {
    name = tx(r.col, lang);
    const d = lang === "en" ? r.col.den || r.col.dde : r.col.dde || r.col.den;
    main = `<h1>${esc(name)}</h1>${d ? `<p class="gal-intro">${esc(d)}</p>` : ""}${r.list.length ? grid(r.list, lang, r.col.slug) : `<p class="gal-empty">${t.empty}</p>`}`;
    status = t.pics(r.list.length);
  } else if (r.type === "search" || r.type === "favs") {
    name = r.type === "favs" ? t.favs : t.results;
    const what = [view.q ? t.quote(esc(view.q)) : "", view.tag ? esc(tagLabel(view.tag, lang)) : ""].filter(Boolean).join(" · ");
    main = `<h1>${name}${r.type === "search" && what ? `: ${what}` : ""}</h1>${r.type === "search" ? `<p><a href="${esc(galleryHref(lang))}" data-gal-reset>${t.reset}</a></p>` : ""}`
      + (r.list.length ? grid(r.list, lang) : `<p class="gal-empty">${r.type === "favs" ? t.noFav : t.noHit}</p>`);
    status = t.pics(r.list.length);
  } else if (r.type === "item") {
    name = title(r.item, lang);
    status = t.pos(r.i + 1, r.list.length);   // the size is in the info pane
  } else {
    // A picture or folder that is not (or no longer) public: the gallery's own 404, with a way back.
    const col = view.c ? cols.find((x) => x.slug === view.c) : null;
    name = col || view.s ? t.nf : t.nfDir;
    main = `<h1>${name}</h1><p class="gal-intro">${col || view.s ? t.nfText : t.nfDirText}</p><p class="gal-nf">${col ? `<a class="xpbtn" href="${esc(galleryHref(lang, col.slug))}">${esc(t.nfFolder(tx(col, lang)))}</a> ` : ""}<a class="xpbtn" href="${esc(galleryHref(lang))}">${t.up}</a></p>`;
    r.nfCol = col;
  }
  const up = r.type === "item" ? galleryHref(lang, r.col.slug) : r.type !== "root" ? galleryHref(lang) : "";
  const upLabel = r.type === "item" ? t.upFolder : t.up;
  const bar = `<div class="gal-bar">${up ? `<a class="xpbtn gal-up" href="${esc(up)}" data-gal-up title="${upLabel}" aria-label="${upLabel}">${icon(sprite, "c-up")}<span>${upLabel}</span></a>` : ""}${finder(data, lang, view)}</div>`;
  const body = r.type === "item" ? viewer(r, lang, sprite)
    : `<div class="gal-body">${tree(data, lang, sprite, r.col?.slug || r.nfCol?.slug || "", r)}<div class="gal-main">${main}</div></div>`;
  const qs = new URLSearchParams([...(view.q ? [["q", view.q]] : []), ...(view.tag ? [["tag", view.tag]] : []), ...(view.fav ? [["fav", "1"]] : [])]).toString();
  const shown = "/gallery" + (view.c ? "/" + view.c : "") + (view.c && view.s ? "/" + view.s : "") + (qs ? "?" + qs : "");
  const html = `<div class="gal" data-gal data-view="${r.type}" data-gal-path="${esc(shown)}">${bar}${body}<p class="gal-status" role="status">${esc(status)}</p></div>`;
  return { html, title: name, status: r.type === "notfound" ? 404 : 200, r };
}

// NwebOS: the new nwebnotfound.dev (mockups/nwebos, approved by Nils 07.11.). Server side of the shell.
//
// Every OS path (/, /about, /portfolio, /chirp; /en/… for English) is one full HTML page: the shell
// (boot, login, desktop, taskbar, start menu) plus the content of every app as plain, server-rendered
// sections in <main id="apps">. Without JS that main is the page (readable, indexable); with JS,
// public/design/nwebos.js turns the sections into windows and opens the one for the current path.
//
// NwebOS is the site (Nils, 07.11.: no old pages behind NwebOS): every page address is a window or the 404 window.
// The old `?nwebos=0` opt-out is gone; a left-over link just goes to the clean address (nwebosChoice).
import { AV } from "./asset-version.js";
import { renderMarkdown } from "./markdown.js";
import { WIKI } from "./mc-hub.js";
import { blogCoverPath } from "./blog-cover.js";
import { SHARE } from "./share.js";
import { badgeNames, FEED_URL, trophy, music, trash, soon, ic2, catName as blogSection } from "./nwebos-apps.js";
import { isProjectHref } from "./admin.js";

export const MAIN_HOST = "nwebnotfound.dev";
export const MC_HOST = "mc.nwebnotfound.dev";
export const OS_COOKIE = "nnf_os";
const GITHUB = "https://github.com/NwebNotFound";
const X = "https://x.com/NwebNotFound";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ic = (k, size = 16, cls = "ic") => `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="/design/nwebos-icons.svg?v=${AV}#i-${k}"/></svg>`;
const mcIcon = (size) => `<img src="/design/server-block.svg?v=${AV}" width="${size}" height="${size}" alt="" loading="lazy" decoding="async">`;
const CARD_BOUND = { k: "cardbound", href: "https://cardbound.nwebnotfound.dev/", de: "Card Bound", en: "Card Bound" };
// publicProjects already filters unpublished rows. The game follows its actual
// destination and status so a draft or an unrelated project cannot launch it.
const playableGame = site => site?.projects?.find(p =>
  p.status === "live" && p.href === CARD_BOUND.href && /^card ?bound$/i.test(p.title_de));
const gameIcon = size => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
<g transform="rotate(-15 15 21)"><rect x="4" y="6" width="23" height="31" rx="2" fill="#5278ab" stroke="#18162d" stroke-width="2"/><rect x="6" y="8" width="19" height="27" fill="none" stroke="#ccedff"/></g>
<rect x="11" y="1" width="27" height="37" rx="3" fill="#f3bd56" stroke="#18162d" stroke-width="2"/>
<rect x="13" y="3" width="23" height="33" fill="#18162d" stroke="#ffe8a6"/>
<image href="/design/desktop/card-bound.png?v=${AV}" x="14" y="4" width="21" height="31" preserveAspectRatio="xMidYMid slice"/></svg>`;
const icon = (k, size) => k === "cardbound" ? gameIcon(size) : k === "minecraft" ? mcIcon(size) : ic(k, size);

/**
 * App modules (docs/nwebos-modules.md): an app with `module: "/design/<file>.js"` gets an empty window whose
 * content a client module fills in; its section holds the no-JS fallback. The shell loads the module on the first
 * open and calls its registered `mount`, or `enhance` when the module uses server-rendered contents.
 *
 * Apps of the desktop. `path` = its own address; `win` = it opens as a window in this PR. The others
 * still lead to their current page (blog, music, writing) or the MC site until the apps PR.
 */
export const APPS = [
  { k: "about", path: "/about", de: "Über mich", en: "About me", w: 492, h: 640, win: true, inline: true },
  { k: "portfolio", path: "/portfolio", de: "Projekte", en: "Projects", w: 640, h: 680, win: true, inline: true },
  { k: "blog", path: "/blog", de: "Blog", en: "Blog", w: 820, h: 600, x: 200, y: 30, win: true },
  { k: "music", path: "/music", de: "Musik", en: "Music", w: 900, h: 646, x: 190, y: 60, win: true, inline: true, module: "/design/nwebos-studio.js" },
  { k: "writing", path: "/writing", de: "Texte", en: "Writing", w: 600, h: 546, x: 300, y: 50, win: true },
  // Gallery (T-99, src/gallery.js): Explorer folders and a picture viewer. /gallery/<folder>[/<picture>] is the same window.
  { k: "gallery", path: "/gallery", re: /^\/gallery\/([a-z0-9][a-z0-9-]{0,39})(?:\/([a-z0-9][a-z0-9-]{0,79}))?$/, de: "Galerie", en: "Gallery", w: 1060, h: 720, x: 120, y: 24, fill: true, win: true, module: "/design/nwebos-gallery.js", keywords: "galerie gallery bilder pictures fotos art kunst artwork wallpaper hintergrund pixel pixel-art illustration" },
  // Chirp (src/chirp.js) replaced the Guestbook icon in this slot and the What’s New window. /guestbook and /changelog
  // redirect to it (worker.js), so old links, feeds and bookmarks land on the matching tab.
  { k: "chirp", path: "/chirp", re: /^\/chirp\/@(nwebos|minecraft|pixelwall|music|blog|writing|cardbound)$/, de: "Chirp", en: "Chirp", w: 580, h: 560, x: 680, y: 24, win: true, keywords: "chirp neuigkeiten news whats new what’s new changelog updates gästebuch guestbook rss feed abonnieren subscribe" },
  { k: "minecraft", path: "", de: "Minecraft-Server", en: "Minecraft server", short: "Minecraft", href: `https://${MC_HOST}/` },
  { k: "trash", path: "/trash", de: "Papierkorb", en: "Recycle bin", w: 560, h: 366, x: 520, y: 220, win: true, inline: true },
  { k: "mines", path: "", de: "Pixelminen", en: "Pixel Mines", w: 300, h: 570, x: 560, y: 60, win: true, inline: true, module: "/design/nwebos-games.js" },
  { k: "five", path: "/five", de: "Fünf", en: "Five", w: 340, h: 642, x: 880, y: 30, win: true, inline: true, module: "/design/nwebos-games.js" },
  { k: "terminal", path: "", de: "Terminal", en: "Terminal", w: 700, h: 586, x: 290, y: 64, win: true, inline: true, module: "/design/nwebos-terminal.js", keywords: "terminal konsole console shell" },
];
/** Windows without a desktop icon: opened from links, the start menu or their address. `re` matches the bare path. */
export const EXTRA = [
  // Blog editor (admin only, the server checks; mockups/nwebos/apps "Editor"): a module window, its client is
  // public/design/nwebos-editor.js on the #106 admin API.
  { k: "blog-edit", icon: "blog", re: /^\/blog\/admin(?:\/([0-9a-f-]{36}|writing\/\d{1,9}))?$/, de: "Editor", en: "Editor", w: 920, h: 606, x: 180, y: 20, module: "/design/nwebos-editor.js" },
  // Verwaltung (mockups/nwebos/apps/admin): admin only, checked by the worker on every request; client
  // public/design/nwebos-admin.js on /api/admin. /admin/<section>[/<id>|/new] opens that view.
  { k: "admin", icon: "admin", re: /^\/admin(?:\/(home|projects|changelog|guestbook|writing|series|studio|gallery)(?:\/(\d{1,9}|new))?)?$/, de: "Verwaltung", en: "Admin", w: 980, h: 666, x: 150, y: 24, module: "/design/nwebos-admin.js" },
  { k: "blog-post", icon: "blog", re: /^\/blog\/([a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?)$/, de: "Beitrag", en: "Post", w: 820, h: 600, x: 200, y: 30 },
  // One news entry as an article (src/nwebos-apps.js newsPost): what an RSS item links to. The worker resolves the ID
  // against the public timeline; percent-encoded slugs name entries without a permanent ID.
  { k: "chirp-post", icon: "chirp", re: /^\/chirp\/post\/((?:[\w.:-]|%[0-9A-Fa-f]{2}){1,240})$/, de: "Chirp-Beitrag", en: "Chirp post", w: 620, h: 600, x: 300, y: 28 },
  { k: "profile", icon: "profile", path: "/profile", de: "Mein Profil", en: "My profile", w: 820, h: 646, x: 260, y: 30 },
  { k: "chapter", icon: "book", re: /^\/writing\/([a-z0-9-]+)\/(\d{1,3})$/, de: "Kapitel", en: "Chapter", w: 640, h: 606, x: 340, y: 20 },
  { k: "text", icon: "writing", de: "Text", en: "Text", w: 640, h: 606, x: 340, y: 20 },   // /writing/<slug> (not a chapter): routed by the worker
  { k: "soon", icon: "soon", path: "/pixelwand", de: "Pixelwand", en: "Pixel wall", keywords: "pixelwand pixel wall canvas malen zeichnen draw paint", w: 460, h: 250, x: 460, y: 200, menu: "no", inline: true },
  { k: "notfound", icon: "warn", de: "Nicht gefunden", en: "Not found", w: 494, h: 296, x: 420, y: 180, menu: "no" },
];
const ADMIN_ONLY = new Set(["admin", "blog-edit"]);
const ALL = [...APPS.filter((a) => a.win), ...EXTRA];
export const OS_PATHS = ["/", ...ALL.filter((a) => a.path).map((a) => a.path)];

const T = {
  de: {
    skip: "Zum Inhalt springen", boot: "Klick oder Taste zum Überspringen",
    loginHint: "Klick auf deinen Namen, um anzufangen.", loginHintT: "Tipp auf deinen Namen, um anzufangen.", offSubT: "(oder einfach tippen, dann geht's weiter)", viaDiscord: "über Discord angemeldet", signIn: "Mit Discord anmelden", signInSub: "Name und Avatar im Gästebuch",
    guest: "Gast", guestSub: "ohne Anmeldung umsehen", loginFoot: "Nach dem Anmelden kannst du Fenster ziehen, schließen und stapeln.",
    search: "Suchen", searchPh: "Suchen: Apps, Blog, Wiki …", noHit: "Nichts gefunden für", newTab: "neuer Tab",
    desktop: "Desktop", openWins: "Offene Fenster", start: "Startmenü", lang: "Sprache", theme: "Tag oder Nacht", sound: "Ton an oder aus",
    logout: "Abmelden", shutdown: "Herunterfahren", aboutOs: "Über NwebOS", trashSoon: "Papierkorb", home: "Startbildschirm",
    offText: "Du kannst die Seite jetzt schließen.", offSub: "(oder einfach klicken, dann geht's weiter)",
    nojs: "NwebOS braucht JavaScript für die Fenster. Alle Inhalte stehen oben als normale Seite.",
    minimize: "Minimieren", maximize: "Maximieren", restoreWin: "Wiederherstellen", close: "Schließen", back: "Zurück", menu: ["Datei", "Bearbeiten", "Ansicht", "Hilfe"],
    signInDiscord: "Anmelden mit Discord", dayTip: "Tag · klicken für Nacht", nightTip: "Nacht · klicken für Tag", sndOn: "Ton an", sndOff: "Ton aus", minimised: "(minimiert)",
    stName: "Nils: ", stSince: "seit", stMore: "Ansehen ›", stClose: "Hinweis schließen", quick: "Schnellmenü: Konto, Tag/Nacht, Ton, Sprache",
    dock: "Taskleiste", dkWins: "Fenster", dkSearch: "Suche",
  },
  en: {
    skip: "Skip to content", boot: "Click or press a key to skip",
    loginHint: "Click your name to begin.", loginHintT: "Tap your name to start.", offSubT: "(or tap, and it starts again)", viaDiscord: "signed in with Discord", signIn: "Sign in with Discord", signInSub: "Name and avatar in the guestbook",
    guest: "Guest", guestSub: "look around without signing in", loginFoot: "Once you're in, drag, close and stack windows.",
    search: "Search", searchPh: "Search: apps, blog, wiki …", noHit: "Nothing found for", newTab: "new tab",
    desktop: "Desktop", openWins: "Open windows", start: "Start menu", lang: "Language", theme: "Day or night", sound: "Sound on or off",
    logout: "Sign out", shutdown: "Shut down", aboutOs: "About NwebOS", trashSoon: "Recycle bin", home: "Home screen",
    offText: "It's now safe to close this page.", offSub: "(or click, and it starts again)",
    nojs: "NwebOS needs JavaScript for its windows. All content is above as a normal page.",
    minimize: "Minimise", maximize: "Maximise", restoreWin: "Restore", close: "Close", back: "Back", menu: ["File", "Edit", "View", "Help"],
    signInDiscord: "Sign in with Discord", dayTip: "Day · click for night", nightTip: "Night · click for day", sndOn: "Sound on", sndOff: "Sound off", minimised: "(minimised)",
    stName: "Nils: ", stSince: "since", stMore: "Take a look ›", stClose: "Close notice", quick: "Quick menu: account, day/night, sound, language",
    dock: "Taskbar", dkWins: "Windows", dkSearch: "Search",
  },
};

const PROJ = {
  de: [["about", "Diese Website", "live", 10, "Mein Zuhause im Netz. Gästebuch, Blog, zweisprachig, selbst gebaut auf Cloudflare Workers.", "/about"],
    ["minecraft", "Minecraft-Server", "live", 10, "Kleiner Vanilla+-Server für Freunde mit eigener Economy, Markt und Wiki.", `https://${MC_HOST}/`],
    ["blog", "Blog", "neu", 8, "Was ich baue, was schiefging und was ich dabei gelernt habe.", "/blog"],
    ["music", "Musik", "bald", 3, "Loops, Beats und Stems aus FL Studio.", "/music"],
    ["writing", "Texte & Roman", "bald", 3, "Eine Geschichte in Kapiteln.", "/writing"],
    ["portfolio", "Pixelwand", "idee", 1, "Eine gemeinsame Leinwand, auf der jeder ein paar Pixel setzt.", "/pixelwand"]],
  en: [["about", "This website", "live", 10, "My home on the web. Guestbook, blog, two languages, built by me on Cloudflare Workers.", "/about"],
    ["minecraft", "Minecraft server", "live", 10, "A small Vanilla+ server for friends with its own economy, market and wiki.", `https://${MC_HOST}/`],
    ["blog", "Blog", "neu", 8, "What I build, what went wrong and what I learned.", "/blog"],
    ["music", "Music", "bald", 3, "Loops, beats and stems from FL Studio.", "/music"],
    ["writing", "Writing & novel", "bald", 3, "A story in chapters.", "/writing"],
    ["portfolio", "Pixel wall", "idee", 1, "A shared canvas where everyone sets a few pixels.", "/pixelwand"]],
};
/* Edit opens the Verwaltung at the window's content (admins only). */
const EDIT_AT = { about: "/admin/home", portfolio: "/admin/projects", chirp: "/admin/changelog", blog: "/blog/admin" };
const STATE_CLASS = { live: "live", neu: "neu", bald: "bald", idee: "Idee", paused: "paused", open: "open" };

/* The Über-mich texts, Steckbrief and XP: D1 site_blocks (Verwaltung) when a row exists, else these (today's texts). */
export const DEFAULT_BLOCKS = {
  "home.hero": {
    de: { eyebrow: "Nils' Ecke im Internet", name: "Nils", lead: "Ich baue Dinge, die mir Spaß machen: Webseiten, einen Minecraft-Server für Freunde, Musik und Geschichten. Hier landet alles, sobald es fertig genug ist." },
    en: { eyebrow: "Nils' corner of the internet", name: "Nils", lead: "I build things I enjoy: websites, a Minecraft server for friends, music and stories. Everything lands here once it's ready enough." },
  },
  "home.facts": {
    de: { rows: [{ icon: "site", k: "Baut", v: "diese Seite und einen MC-Server" }, { icon: "music", k: "Macht", v: "Musik in FL Studio" }, { icon: "text", k: "Schreibt", v: "einen Roman in Kapiteln" }, { icon: "heart", k: "Mag", v: "Pixel-Art, gemütliche Spiele, Sommer" }] },
    en: { rows: [{ icon: "site", k: "Builds", v: "this site and an MC server" }, { icon: "music", k: "Makes", v: "music in FL Studio" }, { icon: "text", k: "Writes", v: "a novel in chapters" }, { icon: "heart", k: "Likes", v: "pixel art, cosy games, summer" }] },
  },
  "home.xp": { "*": { value: 0.64 } },
};
const STATUS_ICON = { music: "tray-phones", work: "terminal", play: "five", away: "tray-moon", star: "star", note: "tray-say" };
const fnv = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0).toString(36); };
/** Nils' optional tray status (site_blocks "home.status"). Absent, empty or expired: null, and nothing is rendered. */
export function ownerStatus(site, lang, now = Date.now()) {
  const s = site?.blocks?.["home.status"]?.[lang];
  if (!s?.text || (s.until && Date.parse(s.until) <= now)) return null;
  return { ...s, ic: STATUS_ICON[s.icon] || "tray-say", key: fnv([lang, s.text, s.icon, s.href, s.since].join("|")) };
}
const block = (site, key, lang) => site?.blocks?.[key]?.[lang] || DEFAULT_BLOCKS[key]?.[lang] || null;
const unmark = (s) => String(s).replace(/\[\[([^\]|]+)\|[1-4]\]\]/g, "$1");   // [[text|n]] marker colours: plain text in this window

function about(lang, site) {
  const de = lang !== "en", L = de ? "de" : "en";
  const hero = block(site, "home.hero", L), facts = block(site, "home.facts", L), more = site?.blocks?.["about.text"]?.[L];
  // Only update the original seed introduction. Handwritten text in the editor wins.
  const lead = hero.lead === DEFAULT_BLOCKS["home.hero"][L].lead && hero.name === "Nils"
    ? (de ? "Auf diesem Desktop sammle ich meine Musik, meine Geschichten und die Projekte, an denen ich gerade bastle." :
      "On this desktop I collect my music, my stories and the projects I’m tinkering with right now.")
    : hero.lead;
  const decor = { site:"portfolio", music:"music", text:"book", heart:"heart", game:"mines", server:"minecraft" };
  const rows = facts.rows.map((r) => {
    const symbol = Object.hasOwn(decor, r.icon) ? decor[r.icon] : "star";
    return `<dt>${icon(symbol, 20)}${esc(r.k)}</dt><dd>${esc(r.v)}</dd>`;
  }).join("");
  const external = `<svg width="12" height="12" aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5 2H2v8h8V7m-5 0 5-5M6 2h4v4"/></svg>`;
  return `<div class="bio"><div class="pad about"><button type="button" class="about-picture" data-studio-cat aria-label="${de ? "Studiokatze streicheln" : "Pet the studio cat"}">${ic("cat", 64, "av")}</button><div><h1>${de ? "Hi, ich bin" : "Hi, I'm"} ${esc(hero.name)}.</h1>
<p>${esc(unmark(lead))}</p>
</div></div>
<dl class="props">${rows}<dt>${ic("profile",20)}${de ? "Im Netz" : "Find me"}</dt><dd class="about-links"><a href="${GITHUB}" target="_blank" rel="noopener">GitHub${external}</a><a href="${X}" target="_blank" rel="noopener">X${external}</a></dd></dl>${more && more.md ? `<div class="pad about-md">${renderMarkdown(more.md)}</div>` : ""}
<div class="about-open"><a class="xpbtn about-projects" href="${href(lang, "/portfolio")}" data-open="portfolio">${ic("portfolio", 20)}${de ? "Meine Projekte" : "My projects"}</a>
<a class="xpbtn about-chirp" href="${href(lang, "/chirp")}" data-open="chirp">${ic("chirp", 20)}Chirp</a>
<a class="xpbtn" href="${href(lang, "/chirp")}?tab=guestbook" data-open="chirp">${ic("guestbook", 20)}${de ? "Gästebuch" : "Guestbook"}</a></div>
${aboutNow(lang, site)}</div>`;
}
/* About me, "what's going on": only what the site already publishes. Projects come from the Projects folder (live and
   in-progress rows), new releases from the public timeline (blog, music, library) when the page has read it (the desktop
   and /about); elsewhere the section points to Chirp. Nothing here is written for Nils. */
const RECENT_ICON = { blog: "blog", music: "music", stories: "writing" };
const RECENT_KIND = { blog: ["Blog", "Blog"], music: ["Musik", "Music"], stories: ["Bibliothek", "Library"] };
function aboutNow(lang, site) {
  const de = lang !== "en", i = de ? 0 : 1;
  const projects = projectRows(site?.projects, lang, false, site?.liveAreas || new Set())
    .filter(([, , status, , , url]) => ["live", "neu", "open"].includes(status) && url !== "/about" && isProjectHref(url)).slice(0, 4);
  const pr = projects.map(([k, t, s, , , url]) => {
    const app = ALL.find((a) => a.path === url), state = (STATUS_LABEL[s] || STATUS_LABEL.idee)[i];
    return `<li><a href="${esc(app ? href(lang, url) : url)}"${app ? ` data-open="${app.k}"` : ` target="_blank" rel="noopener"`}>${icon(k === "portfolio" && url === "/pixelwand" ? "soon" : k, 20)}<span>${esc(t)}</span><em class="st ${STATE_CLASS[s] || "idee"}">${esc(state)}</em></a></li>`;
  }).join("");
  const day = (ms) => new Date(ms).toLocaleDateString(de ? "de-DE" : "en-GB", { timeZone: "Europe/Berlin", day: "numeric", month: "short", year: "numeric" });
  const recent = (site?.recent || []).filter((r) => RECENT_ICON[r.area] && /^\/(?:en\/)?(?:blog\/|music\?|writing\/)/.test(r.href)).slice(0, 4).map((r) =>
    `<li><a href="${esc(r.href)}">${ic(RECENT_ICON[r.area], 20)}<span><b>${esc(r.title)}</b><small>${esc(RECENT_KIND[r.area][i])} · <time datetime="${new Date(r.published_at).toISOString().slice(0, 10)}">${esc(day(r.published_at))}</time></small></span></a></li>`).join("");
  const more = `<a class="lnk about-more" href="${href(lang, "/chirp")}?f=reading" data-open="chirp">${de ? "Alles Neue in Chirp" : "Everything new in Chirp"} ›</a>`;
  if (!pr && !recent) return `<div class="about-now"><p class="about-more-only">${more}</p></div>`;
  return `<div class="about-now">${pr ? `<section><h2>${ic("portfolio", 16)}${de ? "Gerade dran" : "Working on"}</h2><ul class="about-list">${pr}</ul></section>` : ""}
<section><h2>${ic("chirp", 16)}${de ? "Neu erschienen" : "Recently published"}</h2>${recent ? `<ul class="about-list">${recent}</ul>` : ""}<p>${more}</p></section></div>`;
}

/* The public rows come from D1. PROJ is used on a fresh, unseeded database. */
const STATUS_LABEL = { live: ["Live", "Live"], neu: ["In Arbeit", "WIP"], bald: ["Geplant", "Planned"], idee: ["Idee", "Idea"], paused: ["Pausiert", "Paused"], open: ["Geöffnet", "Open"] };
function projectRows(rows, lang, pixelwand, liveAreas = new Set()) {
  const de = lang !== "en", seed = PROJ[de ? "de" : "en"];
  // publicProjects has already applied visibility. A destination only controls whether the row is a link.
  const items = rows ? rows.map((r) => [r.icon, de ? r.title_de : r.title_en || r.title_de, r.status,
    r.progress, de ? r.text_de : r.text_en || r.text_de, r.href, r]) : seed;
  return items.map(([icon, title, status, progress, text, url, row]) => {
    // Authors can point other projects at an app too. Only the original
    // bilingual app card gets automatic availability and no progress bar.
    const i = seed.findIndex(p => p[5] === url), original = seed[i];
    const automatic = original && (!row ||
      (row.icon === original[0] && row.title_de === PROJ.de[i][1] && (!row.title_en || row.title_en === PROJ.en[i][1])
        && status === original[2] && progress === original[3]));
    const id = row?.id;
    if (!automatic && url !== `https://${MC_HOST}/`) return [icon, title, status, progress, text, url, id];
    if (url === `https://${MC_HOST}/`) {
      status = "paused";
      if (text === original[4]) text = de ? "Unser Survival-Server pausiert. Status und Wiki sind weiter erreichbar." : "Our survival server is paused. Check its status or browse the wiki.";
    } else if (url === "/pixelwand" && pixelwand) {
      icon = "soon";
      status = "live";
      if (text === original[4]) text = de ? "Ein Bild aus 128 × 128 Pixeln. Zeichne mit oder skizziere für dich." : "One 128 × 128 canvas. Add a pixel with everyone else or sketch on your own.";
    } else if (status === original[2] && url === "/blog" && title === original[1] && progress === original[3]) {
      status = liveAreas.has("blog") ? "live" : "open";
    } else if (status === original[2] && url === "/music") {
      status = liveAreas.has("music") ? "live" : "open";
      if (text === original[4]) text = de ? "Tracks, Loops und Stems aus FL Studio. Bau hier deinen eigenen Beat." : "Tracks, loops and stems from FL Studio. Make a beat of your own here.";
    } else if (status === original[2] && url === "/writing") {
      status = liveAreas.has("stories") ? "live" : "neu";
    }
    return [icon, title, status, null, text, url, id];
  });
}
/** Project address → its Chirp profile (src/chirp.js HANDLE). */
const PROJECT_NEWS = { "/blog": "blog", "/music": "music", "/writing": "writing", "/about": "nwebos" };
function portfolio(lang, site, pixelwand) {
  const de = lang !== "en", list = projectRows(site?.projects, lang, pixelwand, site?.liveAreas);
  const game = playableGame(site);
  const live = list.filter((p) => p[2] === "live").length;
  const count = de ? `${list.length} ${list.length === 1 ? "Projekt" : "Projekte"}, ${live} live` : `${list.length} ${list.length === 1 ? "project" : "projects"}, ${live} live`;
  // The playable game leads the folder, the rest keeps the order from the Verwaltung.
  const lead = game ? list.filter(p => p[6] === game.id) : [];
  const rows = [...lead, ...list.filter(p => !lead.includes(p))];
  return `<div class="explorer projects">
<div class="project-bar"><div class="project-columns" role="group" aria-label="${de ? "Sortieren" : "Sort"}"><i aria-hidden="true">${de ? "Sortieren" : "Sort by"}</i><span>Name</span><span>Status</span></div>
<nav class="tasks" aria-label="${de ? "Verknüpfungen" : "Shortcuts"}"><a href="${href(lang, "/chirp")}" data-open="chirp">${ic("chirp", 16)}Chirp</a><a href="${href(lang, "/chirp")}?tab=guestbook" data-open="chirp">${ic("guestbook", 16)}${de ? "Gästebuch" : "Guestbook"}</a></nav></div>
<div class="project-catalog">
<ul class="files">${rows.map(([k, t, s, n, d, target, id]) => {
    const start = Number.isSafeInteger(id) ? `<li data-project-id="${id}">` : "<li>";
    if (lead.length && game.id === id) {
      return `${start}<div class="game-lead">${gameIcon(80)}<div><h2><b>${esc(t)}</b></h2>
<p class="game-state"><em class="st live">Playtest</em><span>v0.6.0</span></p><p>${esc(d)}</p></div>
<div class="game-links"><a class="xpbtn go game-launch" href="${CARD_BOUND.href}" target="_blank" rel="noopener noreferrer" title="${de ? "Öffnet in einem neuen Tab" : "Opens in a new tab"}">${ic("c-play", 16)}${de ? "Spielen" : "Play"}</a>
<a class="xpbtn" href="${href(lang, "/chirp")}/@cardbound" data-open="chirp">${de ? "Neuigkeiten" : "What’s new"}</a><a class="xpbtn" href="${FEED_URL.cardbound()}" data-sub="cardbound" aria-label="Card Bound RSS">RSS</a>
<span class="game-detail">${de ? "Zum Spielen mit Discord anmelden." : "Sign in with Discord to play."}</span></div></div></li>`;
    }
    const state = `<em class="st ${STATE_CLASS[s] || STATE_CLASS.idee}">${(STATUS_LABEL[s] || STATUS_LABEL.idee)[de ? 0 : 1]}</em>`;
    // The pixel wall has its own desktop icon. A plain folder would hide which project this is.
    const body = `${icon(target === "/pixelwand" && k === "portfolio" ? "soon" : k, 48)}<span><b>${esc(t)}</b><small>${esc(d)}</small></span><span class="project-state">${state}</span>`;
    // A project with its own Chirp profile links its recent updates there (brief §14: Projects → Chirp).
    const news = Object.hasOwn(PROJECT_NEWS, target) ? `<a class="project-news" href="${href(lang, "/chirp")}/@${PROJECT_NEWS[target]}" data-open="chirp">${ic("chirp", 16)}${de ? "Neuigkeiten in Chirp" : "Updates in Chirp"}</a>` : "";
    if (!isProjectHref(target)) return `${start}<div class="project-note">${body}</div>${news}</li>`;
    const app = ALL.find((a) => a.path === target);
    return `${start}<a href="${esc(app ? href(lang, target) : target)}"${app ? ` data-open="${app.k}"` : ""}>${body}</a>${news}</li>`;
  }).join("")}</ul>${list.length ? "" : `<p class="pad empty">${de ? "Noch keine öffentlichen Projekte." : "No public projects yet."}</p>`}</div>
<p class="project-summary">${ic("portfolio",16)}<span>${count}</span><span role="status" data-sorted></span></p></div>`;
}

const href = (lang, path) => (lang === "en" ? (path === "/" ? "/en" : "/en" + path) : path);
const langHref = (lang, path) => `/${lang === "en" ? "en" : "de"}${path === "/" ? "" : path}`;

/**
 * The full OS page. `app` is the window for this address ("" = desktop only); `content` the server-rendered
 * window contents (Chirp's comes from worker.js with its timeline and guestbook); `sitekey` the Turnstile site key.
 */
/** Search index without the blog (the shell loads /api/blog on the first search): windows, mc wiki, links. */
function searchIndex(lang, admin = false, pixelwand = false, game = null) {
  const t = T[lang], mc = `https://${MC_HOST}`;
  const apps = ALL.filter((a) => (a.path || a.module) && (pixelwand || a.k !== "soon") && (admin || !ADMIN_ONLY.has(a.k)))   /* admin-only windows leave no trace for guests */.map((a) => ({ t: a[lang], d: "App", p: a.path ? href(lang, a.path) : "", ic: a.icon || a.k, kw: a.keywords || a.k, ...(a.path ? {} : { k: a.k }) }));
  return [...apps,
    ...(game ? [{ t: "Card Bound", d: lang === "en" ? "Playtest in a new tab" : "Playtest im neuen Tab",
      url: CARD_BOUND.href, ic: CARD_BOUND.k, kw: "cardbound cards kartenspiel rox amic copper cup" }] : []),
    { t: lang === "en" ? "Achievements" : "Abzeichen", d: "App", p: href(lang, "/profile") + "?tab=badges", ic: "awards", kw: "achievements badges abzeichen erfolge" },
    // Chirp's tabs keep the old names findable: the Guestbook and the feeds are one search away.
    { t: lang === "en" ? "Guestbook" : "Gästebuch", d: "Chirp", p: href(lang, "/chirp") + "?tab=guestbook", ic: "guestbook", kw: "guestbook gästebuch gruss gruß eintrag entry" },
    { t: lang === "en" ? "RSS feeds" : "RSS-Feeds", d: "Chirp", p: href(lang, "/chirp") + "?tab=rss", ic: "chirp", kw: "rss feed abonnieren subscribe atom" },
    { t: lang === "en" ? "Minecraft server" : "Minecraft-Server", d: `${MC_HOST} · ${t.newTab}`, url: `${mc}/`, ic: "minecraft", kw: "minecraft server mc" },
    ...WIKI.map((w) => ({ t: `Wiki: ${w.title}`, d: `${MC_HOST}/wiki · ${t.newTab}`, url: `${mc}/wiki/${w.slug}`, ic: "minecraft", kw: `wiki minecraft ${w.sum || ""}` })),
    { t: "GitHub · NwebNotFound", d: t.newTab, url: GITHUB, ic: "portfolio", kw: "github code" }];
}
export function nwebosPage({ lang = "de", app = "", path: curPath = "", sitekey = "", content: extra = {}, title: winTitle = "", status = 200, oneLang = "", article = null, site = null, admin = false, owner = false, pixelwand = false, profile = null, news = null, gallery = null, doc = false } = {}) {
  lang = lang === "en" ? "en" : "de";
  // `doc`: a published blog post served as a document (like a news article), see blogDocument.
  const blogDoc = doc && app === "blog-post" && article?.status === "published";
  const t = T[lang];
  const cur = ALL.find((a) => a.k === app) || null;
  const curTitle = winTitle || (cur ? cur[lang] : "");
  const title = profile ? `${profile.name} (@${profile.handle}) · Chirp · NwebOS` : cur ? `${curTitle} · NwebOS` : `NwebOS · ${lang === "en" ? "Nils' corner of the internet" : "Nils' Ecke im Internet"}`;
  const path = cur ? curPath || cur.path || "/" : "/";
  // Light windows are always in the page; heavier or dynamic ones only when they are the current window (the shell
  // fetches the others from their address when opened). The current window's section comes first.
  const game = (de, en) => `<p class="nojs-g">${lang === "en" ? en : de}</p>`;
  const musicContent = app === "music" ? music(lang) :
    `<p class="pad" data-studio-load><a href="${langHref(lang, "/music")}">${lang === "en" ? "Open Music" : "Musik öffnen"}</a></p>`;
  const pixelContent = pixelwand ? game("Die Pixelwand braucht JavaScript.", "The pixel wall needs JavaScript.") : soon(lang);
  const content = { about: about(lang, site), portfolio: portfolio(lang, site, pixelwand), music: musicContent, trash: trash(lang), soon: pixelContent,
    mines: game("Pixelminen: ein kleines Minensuch-Spiel. Es braucht JavaScript.", "Pixel Mines: a small minesweeper game. It needs JavaScript."),
    five: game("Fünf: errate das Wort mit fünf Buchstaben. Jeden Tag gibt es zuerst ein Wort des Tages für alle, danach geht es endlos weiter. Das Spiel braucht JavaScript.", "Five: guess the five-letter word. Every day starts with one word of the day for everyone, then it goes on endlessly. The game needs JavaScript."),
    terminal: game("Terminal: eine Browser-Simulation mit erfundenen Dateien. Sie braucht JavaScript.", "Terminal: a browser simulation with fictional files. It needs JavaScript."), ...extra };
  const inl = ALL.filter((a) => a.inline && content[a.k] !== undefined);
  const ordered = cur ? [cur, ...inl.filter((a) => a !== cur)] : inl;
  const sec = (a) => { const isCur = a === cur; const p = isCur ? (profile ? "/chirp" : path) : a.path || ""; const tt = isCur ? curTitle : a[lang];
    const edit = admin && EDIT_AT[a.k];
    const { module, w, h, x, y } = pixelwand && a.k === "soon"
      ? { module: "/design/nwebos-pixelwand-mount.js", w: 1000, h: 640, x: 140, y: 40 } : a;
    // A news article is one entry and nothing else, also for a reader's article view and without JS: the desktop's other
    // windows stay in the page for the shell (it copies their contents into windows) but are hidden.
    // Its own heading is the article's h1, so the no-JS window heading would only repeat it (and read as a second title).
    const asDoc = app === "chirp-post" || blogDoc, aside = asDoc && !isCur ? " hidden" : "", ownHead = asDoc && isCur ? " hidden" : "";
    return `<section class="app"${aside}${isCur && profile ? ` data-sub="/@${profile.handle}"` : ""}${a.k === "admin" && owner ? " data-owner" + (pixelwand === "public" ? " data-pixel-admin" : "") : ""} id="app-${a.k}" data-app="${a.k}" data-path="${esc(p)}"${edit ? ` data-edit="${esc(href(lang, edit))}"` : ""}${module ? ` data-module="${esc(module)}?v=${AV}"` : ""} data-title-de="${esc(isCur && winTitle ? winTitle : a.de)}" data-title-en="${esc(isCur && winTitle ? winTitle : a.en)}" data-w="${w}" data-h="${h}"${x != null ? ` data-x="${x}" data-y="${y}"` : ""}${a.menu ? ` data-menu="${a.menu}"` : ""}${a.fill ? " data-fill" : ""}${a.icon ? ` data-icon="${a.icon}"` : ""} aria-labelledby="h-${a.k}"><h2 class="nojs-h" id="h-${a.k}"${ownHead}>${esc(tt)}</h2>${content[a.k] ?? ""}</section>`; };
  const sections = ordered.filter((a) => content[a.k] !== undefined).map(sec).join("\n");
  // routes the shell may open without a full page load (fetches their section from the address)
  const routes = ALL.filter((a) => a.path).map((a) => [a.k, a.path]);
  const iconHref = (a) => (a.win ? href(lang, a.path) : a.href.startsWith("/") ? href(lang, a.href) : a.href);
  // the Minecraft server is the Block Edition desktop: its icon plays the switch overlay (public/design/nwebos-mc.js)
  const opens = (a) => a === CARD_BOUND ? ` target="_blank" rel="noopener noreferrer" title="Card Bound (${t.newTab})"` :
    a.win ? ` data-open="${a.k}"` : a.k === "minecraft" ? ' data-os-switch="mc"' : "";
  // A long name gets a short desktop label ("Minecraft") so it never wraps; the full name stays in the tooltip, Start menu and search.
  const label = (a) => a.short && a.short !== a[lang] ? `<span title="${esc(a[lang])}">${esc(a.short)}</span>` : `<span>${esc(a[lang])}</span>`;
  const terminalButton = (a, size, attrs = "") => `<li><button type="button"${attrs}${opens(a)}>${icon(a.k, size)}<span>${esc(a[lang])}</span></button></li>`;
  const cardBound = playableGame(site);
  const desktop = [...APPS];
  if (cardBound) desktop.splice(desktop.findIndex(a => a.k === "minecraft"), 0, CARD_BOUND);
  if (pixelwand) desktop.push({ ...EXTRA.find((a) => a.k === "soon"), win: true });
  const dicons = desktop.map((a) => a.k === "terminal" ? terminalButton(a, 40, ' class="dicon" data-de="Terminal" data-en="Terminal"') :
    `<li><a class="dicon" href="${esc(iconHref(a))}"${opens(a)} data-de="${esc(a.de)}" data-en="${esc(a.en)}">${icon(a.k, 40)}${label(a)}</a></li>`).join("")
    + (admin ? `<li><a class="dicon adm" href="${esc(href(lang, "/admin"))}" data-open="admin" data-de="Verwaltung" data-en="Admin">${icon("admin", 40)}<span>${lang === "en" ? "Admin" : "Verwaltung"}</span></a></li>` : "");
  // the phone quick sheet (built by the shell) takes this row first when it exists: admins only
  const admQ = admin ? `<template id="adm-q"><li class="adm-q"><a href="${esc(href(lang, "/admin"))}" data-qopen>${ic("admin", 16)}<b>${lang === "en" ? "Admin" : "Verwaltung"}</b><span class="ad-tag-adm">ADMIN</span><em>›</em></a></li></template>` : "";
  // Chirp sits in the right-hand column (where What's New was), so the program list does not repeat it.
  const progs = desktop.filter((a) => a.k !== "chirp").map((a) => a.k === "terminal" ? terminalButton(a, 24) :
    `<li><a href="${esc(iconHref(a))}"${opens(a)}>${icon(a.k, 24)}<span>${esc(a[lang])}</span></a></li>`).join("");
  const tpl = [...APPS.map((a) => [a.k, a.k]), ...EXTRA.map((a) => [a.k, a.icon])].filter(([k]) => admin || !ADMIN_ONLY.has(k)).map(([k, i]) => `<template id="ic-${k}">${icon(i, 16)}</template>`).join("")
    + (cardBound ? `<template id="ic-cardbound">${gameIcon(16)}</template>` : "");
  const other = lang === "en" ? "de" : "en";
  const alt = (l) => `https://${MAIN_HOST}${href(l, path)}`;
  // Only public posts have share metadata. Keep draft artwork, text and preview tokens out of the head.
  const post = app === "blog-post" && article?.status === "published" ? article : null;
  // A news article (/chirp/post/<id>): { title, desc, card, author, published } from the worker. Its share card is its source's.
  const item = app === "chirp-post" && status === 200 && news ? news : null;
  const cardKey = item && Object.hasOwn(SHARE, item.card) ? item.card : status === 200 && profile ? profile.card : status === 200 && Object.hasOwn(SHARE, app) ? app : "home", card = SHARE[cardKey][lang];
  const story = (app === "chapter" || app === "text") && status === 200 && winTitle;
  const desc = app === "gallery" && status === 200 && gallery?.desc ? gallery.desc : story ? (lang === "en" ? "Writing by Nils" : "Texte von Nils") : post ? post.summary?.trim() || (post.lang === "en" ? "A blog post by Nils." : "Ein Blogbeitrag von Nils.") : item ? item.desc : profile ? profile.bio : card.desc;
  // A gallery picture or folder shares its own picture (src/gallery.js osGallery: public artwork only).
  const pic = app === "gallery" && status === 200 && gallery?.image ? gallery : null;
  const share = pic ? `<meta property="og:type" content="${pic.canonical ? "article" : "website"}"><meta property="og:url" content="${pic.canonical ? `https://${MAIN_HOST}${lang === "en" ? "/en" : ""}${esc(pic.canonical)}` : alt(lang)}">
${pic.published ? `<meta property="article:published_time" content="${esc(pic.published)}">` : ""}<meta property="og:image" content="${/^https:/.test(pic.image) ? "" : `https://${MAIN_HOST}`}${esc(pic.image)}">
${pic.width ? `<meta property="og:image:width" content="${Number(pic.width)}"><meta property="og:image:height" content="${Number(pic.height)}">` : ""}<meta property="og:image:alt" content="${esc(pic.alt)}">
<meta name="twitter:card" content="summary_large_image">` : story ? `<meta property="og:type" content="article"><meta name="author" content="Nils">
<meta property="og:url" content="https://${MAIN_HOST}/${lang === "en" ? "en" : "de"}${esc(path)}">` :
    app !== "blog-post" ? `${item ? `<meta property="og:type" content="article"><meta name="author" content="${esc(item.author)}">
<meta property="article:published_time" content="${esc(item.published)}">` : `<meta property="og:type" content="website">`}<meta property="og:url" content="${alt(oneLang || lang)}">
<meta property="og:image" content="https://${MAIN_HOST}/design/share/${cardKey}-${lang}.jpg?v=${AV}">
<meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(card.head)}. ${esc(card.line)}">
<meta name="twitter:card" content="summary_large_image">` :
    !post ? "" : `<meta property="og:type" content="article"><meta name="author" content="Nils">
${post.published_at ? `<meta property="article:published_time" content="${new Date(post.published_at).toISOString()}">` : ""}
<meta property="og:url" content="https://${MAIN_HOST}/${post.lang === "en" ? "en" : "de"}/blog/${encodeURIComponent(post.slug)}">
<meta property="og:locale" content="${(post.text_lang || post.lang) === "en" ? "en_GB" : "de_DE"}">${post.updated_at ? `<meta property="article:modified_time" content="${new Date(post.updated_at).toISOString()}">` : ""}
<meta property="article:author" content="Nils">${post.category && post.category !== "notizen" ? `<meta property="article:section" content="${esc(blogSection(post.category, post.lang))}">` : ""}${(post.tags || []).map((g) => `<meta property="article:tag" content="${esc(g)}">`).join("")}
${post.cover?.key ? `<meta property="og:image" content="https://${MAIN_HOST}${esc(blogCoverPath(post))}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="${Number(post.cover.width)}"><meta property="og:image:height" content="${Number(post.cover.height)}">
<meta property="og:image:alt" content="${esc(post.cover.alt)}">
<meta name="twitter:card" content="summary_large_image">` : ""}`;
  const DISCORD = '<svg viewBox="0 0 71 55" fill="#fff" aria-hidden="true" focusable="false"><path d="M60.1 4.9A58.5 58.5 0 0045.4.4a40 40 0 00-1.9 3.8 54 54 0 00-16.2 0A40 40 0 0025.4.4 58.4 58.4 0 0010.7 4.9C1.4 18.7-1.1 32.2.1 45.5a59 59 0 0018 9.1 43 43 0 003.8-6.2 38 38 0 01-6-2.9l1.5-1.1a42 42 0 0036 0l1.5 1.1a38 38 0 01-6 2.9 43 43 0 003.8 6.2 58.7 58.7 0 0018-9.1c1.5-15.4-2.5-28.8-10.6-40.6zM23.7 37.3c-3.5 0-6.4-3.2-6.4-7.2s2.8-7.2 6.4-7.2 6.5 3.3 6.4 7.2c0 4-2.8 7.2-6.4 7.2zm23.6 0c-3.5 0-6.4-3.2-6.4-7.2s2.8-7.2 6.4-7.2 6.5 3.3 6.4 7.2c0 4-2.8 7.2-6.4 7.2z"/></svg>';
  const st = ownerStatus(site, lang);   // null when no status is set or it has expired: then no markup at all
  const stLocal = st && st.href && st.href.startsWith("/");
  const stLink = st && st.href ? `<a href="${esc(stLocal ? href(lang, st.href) : st.href)}"${stLocal ? "" : ' target="_blank" rel="noopener"'}>${esc(st.link || t.stMore)}</a>` : "";
  const stBtn = st ? `<button type="button" id="tst" data-status="${st.key}" aria-expanded="false" aria-controls="tstb" aria-label="${esc(t.stName + st.text)}">${ic(st.ic)}</button>` : "";
  const stBalloon = st ? `<div class="balloon" id="tstb" data-status="${st.key}" hidden><p class="bh">${ic(st.ic)}<b>Nils</b>${st.since ? `<time datetime="${esc(st.since)}" data-since></time>` : ""}</p><p class="bt">${esc(st.text)}</p>${stLink}<button type="button" class="bx" aria-label="${t.stClose}"><span aria-hidden="true">×</span></button></div>` : "";
  const trayIc = (k, cls) => ic(k, 16, "ic " + cls);
  const L = { ...t, lang, path, awards: badgeNames(lang), sprite: `/design/nwebos-icons.svg?v=${AV}`, idx: searchIndex(lang, admin, pixelwand, cardBound), home: href(lang, "/"), login: `/auth/discord/login?next=`, logoutUrl: `/auth/discord/logout?next=`, sitekey, routes, status };
  const meta = `<title>${esc(post?.title || story || title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${pic?.canonical ? `https://${MAIN_HOST}${lang === "en" ? "/en" : ""}${esc(pic.canonical)}` : alt(oneLang || lang)}">
${oneLang ? "" : `<link rel="alternate" hreflang="${lang}" href="${alt(lang)}"><link rel="alternate" hreflang="${other}" href="${alt(other)}"><link rel="alternate" hreflang="x-default" href="${alt("de")}">`}
${profile ? `<link rel="alternate" type="application/rss+xml" title="${esc(profile.name)} · Chirp" href="${esc(profile.feed)}">` : ""}<link rel="alternate" type="application/rss+xml" title="Blog · NwebNotFound" href="${FEED_URL.blog(lang)}"><link rel="alternate" type="application/rss+xml" title="${lang === "en" ? "What’s new" : "Neuigkeiten"} · NwebNotFound" href="${lang === "en" ? "/en" : ""}/changelog/feed.xml">${path === "/writing" || path.startsWith("/writing/") ? `<link rel="alternate" type="application/rss+xml" title="NwebNotFound – Texte" href="/writing/feed.xml">` : ""}
<meta name="theme-color" content="#2463d6"><link rel="icon" type="image/x-icon" href="/favicon.ico?v=${AV}">
<link rel="apple-touch-icon" sizes="180x180" href="/design/desktop/cat-180.png?v=${AV}">
<meta property="og:title" content="${esc(app === "blog-post" ? post?.title || "NwebOS" : item ? item.title : app === "gallery" && gallery?.title ? gallery.title : story || title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:site_name" content="NwebOS">${share}`;
  // A news article (/chirp/post/<id>) is what an RSS item opens: a plain document a reader view converts (Safari, Feeeed,
  // Readability), in the NwebOS look, with the ways back to the desktop and Chirp. Not the desktop shell.
  if (item) return newsDocument({ lang, meta, item, path, oneLang, section: sec(cur) });
  // A published blog post is the same kind of page: an article a reader view converts, with a way into the desktop.
  if (blogDoc) return blogDocument({ lang, meta, post, path, section: sec(cur) });
  return `<!doctype html>
<html lang="${lang}" class="no-js nwebos"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${meta}
${pixelwand ? `<link rel="stylesheet" href="/design/nwebos-pixelwand.css?v=${AV}">` : ""}
<script src="/design/summer-theme.js?v=${AV}"></script><link rel="preload" href="/design/fonts/pixelify-sans-latin-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/design/nwebos.css?v=${AV}"><link rel="stylesheet" href="/design/nwebos-apps.css?v=${AV}"><link rel="stylesheet" href="/design/nwebos-polish.css?v=${AV}"><link rel="stylesheet" href="/design/nwebos-library.css?v=${AV}"><link rel="stylesheet" href="/design/nwebos-phone.css?v=${AV}">${admin ? `<link rel="stylesheet" href="/design/nwebos-admin.css?v=${AV}">` : ""}<link rel="stylesheet" href="/design/nwebos-profile.css?v=${AV}">
<link rel="stylesheet" href="/design/nwebos-reading.css?v=${AV}">
<link rel="stylesheet" href="/design/nwebos-play.css?v=${AV}">
<link rel="stylesheet" href="/design/nwebos-secrets.css?v=${AV}">
<link rel="stylesheet" href="/design/nwebos-guestbook.css?v=${AV}">
<link rel="stylesheet" href="/design/nwebos-chirp.css?v=${AV}">
<link rel="stylesheet" href="/design/nwebos-desktop.css?v=${AV}">${app === "gallery" ? `<link rel="stylesheet" href="/design/nwebos-gallery.css?v=${AV}">` : ""}${admin ? `<link rel="stylesheet" href="/design/nwebos-control-panel.css?v=${AV}">` : ""}
<script src="/design/nwebos-achievements.js?v=${AV}" defer></script><script src="/design/nwebos-secrets.js?v=${AV}" defer></script><script src="/design/nwebos-sync.js?v=${AV}" defer></script><script src="/design/nwebos-menus.js?v=${AV}" defer></script><script src="/design/nwebos.js?v=${AV}" defer></script><script src="/design/nwebos-mc.js?v=${AV}" defer></script><script src="/design/nwebos-apps.js?v=${AV}" defer></script></head><body>
<a class="skip" href="#apps">${t.skip}</a>
<div id="boot" class="scr" hidden><div class="bootin"><div class="blogo">${ic("cat", 72)}<span><b>Nweb</b>OS</span></div><div class="bbar"><i></i><i></i><i></i></div><p>${t.boot}</p></div><span class="bcopy">© {{Y}} Nils Weberruß</span></div>
<div id="login" class="scr" hidden role="dialog" aria-modal="true" aria-label="NwebOS"><div class="lgtop"></div><div class="lgmid"><div class="lgl">${ic("cat", 64)}<b><span>Nweb</span>OS</b><p><span class="ptr-m">${t.loginHint}</span><span class="ptr-t">${t.loginHintT}</span></p></div>
<ul class="users"><li data-login-me hidden><button type="button" data-user="me"><img data-me-av src="data:," width="56" height="56" alt=""><span><b data-me-name></b><small>${t.viaDiscord}</small></span></button></li>
<li data-login-discord><a class="ubtn" data-login-link href="/auth/discord/login"><span class="dc">${DISCORD}</span><span><b>${t.signIn}</b><small>${t.signInSub}</small></span></a></li>
<li><button type="button" data-user="gast"><span class="guest">${ic("about", 40)}</span><span><b>${t.guest}</b><small>${t.guestSub}</small></span></button></li></ul></div>
<div class="lgbot"><span>NwebOS</span><span>${t.loginFoot}</span></div></div>
<div id="off" class="scr" hidden><div class="offin">${ic("cat", 56)}<p>${t.offText}</p><small><span class="ptr-m">${t.offSub}</span><span class="ptr-t">${t.offSubT}</span></small></div></div>
<div id="desk" hidden><form class="hsearch" role="search"><div class="fld"><input id="hq" type="search" placeholder="${t.search} …" aria-label="${t.search}" autocomplete="off" enterkeyhint="go" autocapitalize="off" spellcheck="false"><button type="button" class="clr" aria-label="${lang === "en" ? "Clear search" : "Suche leeren"}"><i></i></button></div><button type="button" class="cnl">${lang === "en" ? "Cancel" : "Abbrechen"}</button><ul class="results" id="hres" hidden></ul></form><div class="desktop-scene"><ul class="dicons" aria-label="${t.desktop}">${dicons}</ul><button type="button" data-hill-cat hidden aria-label="${lang === "en" ? "Pet the studio cat" : "Studiokatze streicheln"}"></button><span data-cat-talk role="status"></span></div><div id="wins"></div><p class="search-wink" role="status"></p>
<div id="startm" hidden role="menu" aria-label="${t.start}"><a class="smtop" href="${href(lang, "/profile")}" data-open="profile" title="${lang === "en" ? "My profile" : "Mein Profil"}"><img id="smav" src="data:," width="44" height="44" alt=""><b id="smname">${t.guest}</b><span class="p3sub" data-p3sub>${lang === "en" ? "Sign in ›" : "Anmelden ›"}</span></a>
<div class="smsearch"><input id="smq" type="search" placeholder="${t.searchPh}" aria-label="${t.search}" autocomplete="off"></div><ul class="results" id="smres" hidden></ul>
<div class="smmid"><ul class="progs">${progs}</ul><ul class="side">${admin ? `<li class="adm-sm"><a href="${href(lang, "/admin")}" data-open="admin">${ic("admin", 20)}<span>${lang === "en" ? "Admin" : "Verwaltung"}</span></a></li>` : ""}<li><a href="${href(lang, "/profile")}?tab=badges" data-awards>${trophy(20)}<span>${lang === "en" ? "Achievements" : "Abzeichen"}</span></a></li><li><a href="${href(lang, "/chirp")}" data-open="chirp">${ic("chirp", 20)}<span>Chirp</span></a></li><li><a href="${GITHUB}" target="_blank" rel="noopener">${ic("terminal", 20)}<span>GitHub</span></a></li><li><button type="button" data-egg="about-os">${ic("about", 20)}<span>${lang === "en" ? "Desktop settings" : "Desktop anpassen"}</span></button></li></ul></div>
<div class="smbot"><nav class="lang" data-lang="${lang}" aria-label="${t.lang}"><a href="${esc(langHref("de", path))}" hreflang="de" lang="de"${lang === "de" ? ' aria-current="true"' : ""}>DE</a><a href="${esc(langHref("en", path))}" hreflang="en" lang="en"${lang === "en" ? ' aria-current="true"' : ""}>EN</a></nav><button type="button" data-egg="logout">${t.logout}</button><button type="button" data-egg="shutdown" class="sd">${t.shutdown}</button></div></div>
<footer class="task"><button id="startb" type="button" aria-expanded="false" aria-controls="startm" aria-label="NwebOS – ${t.start}">${ic("cat", 22)}<span>NwebOS</span></button><div id="tbtns" role="tablist" aria-label="${t.openWins}"></div>
<div class="tray"><div class="nfy">${stBtn}<button id="thm" type="button" aria-label="${t.theme}" aria-pressed="false">${trayIc("tray-sun", "t-sun")}${trayIc("tray-moon", "t-moon")}</button><button id="snd" type="button" aria-pressed="true" aria-label="${t.sound}">${trayIc("tray-vol", "s-on")}${trayIc("tray-mute", "s-off")}</button><a class="tacct" href="${esc(href(lang, "/profile"))}" data-open="profile" data-tacct aria-label="${lang === "en" ? "Sign in" : "Anmelden"}" title="${t.signInDiscord}"><span class="tguest">${ic("tray-guest")}</span></a><time id="clock"></time></div></div>
${stBalloon}<div class="mbar" role="toolbar" aria-label="${t.dock}"><button type="button" class="dk" data-home aria-label="Start – ${t.home}">${ic("cat", 32)}<span class="dl">Start</span></button><button type="button" class="dk" data-wins aria-haspopup="dialog" aria-label="${t.dkWins}">${ic("tray-wins", 32)}<b class="dct" data-wcount hidden></b><span class="dl">${t.dkWins}</span></button><button type="button" class="dk msrch" data-msearch>${ic("tray-find", 32)}<span class="dl">${t.dkSearch}</span></button><button type="button" class="dk mme" data-quick aria-haspopup="dialog" aria-label="${t.quick}">${st ? `<span class="mst">${ic(st.ic)}</span>` : ""}<span class="tguest">${ic("tray-guest", 32)}</span><span class="mav"><img alt="" src="data:," width="32" height="32" data-qav></span><time class="dl" data-qclock></time></button><span id="mtitle" hidden>NwebOS</span><time id="mclock" hidden></time></div></footer></div>
<main id="apps">${sections}</main>${tpl}<template id="ic-awards">${trophy()}</template>${admQ}
<script type="application/json" id="os-l">${JSON.stringify(L).replace(/</g, "\\u003c")}</script>
<noscript><p class="nojs-note">${t.nojs}</p></noscript>
</body></html>`;
}

/**
 * The page of one news article (/chirp/post/<id>): a document, not the desktop. One article in a Luna window on the
 * wallpaper, the share metadata of the page plus schema.org NewsArticle, light CSS of its own and no shell script, so
 * reader views (Safari Reader, Feeeed, Mozilla Readability) find the article and a phone shows it at once.
 * The article stays in `#apps > section.app` (data-app="chirp-post"), so the shell can still open it as a window.
 */
function newsDocument({ lang, meta, item, path, oneLang, section }) {
  const url = `https://${MAIN_HOST}${href(oneLang || lang, path)}`;
  const ld = { "@context": "https://schema.org", "@type": "NewsArticle", headline: item.title, description: item.desc, inLanguage: lang,
    image: [`https://${MAIN_HOST}/design/share/${item.card || "chirp"}-${lang}.jpg`], datePublished: item.published, dateModified: item.published,
    author: { "@type": "Organization", name: item.author, ...(item.authorPath ? { url: `https://${MAIN_HOST}${item.authorPath}` } : {}) },
    publisher: { "@type": "Organization", name: "NwebNotFound", url: `https://${MAIN_HOST}/`, logo: { "@type": "ImageObject", url: `https://${MAIN_HOST}/design/desktop/cat-180.png` } },
    mainEntityOfPage: url };
  const chirp = href(lang, "/chirp");
  return articleDocument({ lang, meta, ld, path, section, extra: `<meta property="article:section" content="${esc(item.section || "Chirp")}"><meta property="article:author" content="${esc(item.author)}">`,
    app: { icon: "chirp", name: "Chirp", href: chirp }, desk: `${chirp}?post=${encodeURIComponent(item.id || "")}`,
    rss: { href: `${lang === "en" ? "/en" : ""}/changelog/feed.xml`, de: "Neuigkeiten als RSS", en: "What’s new as RSS" } });
}

/**
 * A published blog post (/blog/<slug>) as a document, the same way: one article with h1, byline, time, cover and body,
 * BlogPosting JSON-LD, and a way into the desktop (`?view=desktop` serves the reader window page, which the shell also
 * fetches). A reader view shows the post like any blog; the language of the text is the language of the page.
 */
function blogDocument({ lang, meta, post, path, section }) {
  const tl = (post.text_lang || post.lang) === "en" ? "en" : "de", url = `https://${MAIN_HOST}${href(post.lang === "en" ? "en" : "de", path)}`;
  const ld = { "@context": "https://schema.org", "@type": "BlogPosting", headline: post.title, description: post.summary || undefined, inLanguage: tl, ...(post.cover?.key ? { image: [`https://${MAIN_HOST}${blogCoverPath(post)}`] } : {}),
    ...(post.published_at ? { datePublished: new Date(post.published_at).toISOString() } : {}),
    ...(post.updated_at || post.published_at ? { dateModified: new Date(post.updated_at || post.published_at).toISOString() } : {}),
    author: { "@type": "Person", name: "Nils", url: `https://${MAIN_HOST}${href(lang, "/about")}` },
    publisher: { "@type": "Organization", name: "NwebNotFound", url: `https://${MAIN_HOST}/`, logo: { "@type": "ImageObject", url: `https://${MAIN_HOST}/design/desktop/cat-180.png` } },
    ...(post.category && post.category !== "notizen" ? { articleSection: blogSection(post.category, post.lang) } : {}), ...(post.tags?.length ? { keywords: post.tags.join(", ") } : {}), mainEntityOfPage: url };
  return articleDocument({ lang, htmlLang: tl, meta, ld, path, section, extra: "",
    app: { icon: "blog", name: "Blog", href: href(lang, "/blog") }, desk: `${href(lang, path)}?view=desktop`,
    rss: { href: href(lang, "/blog/feed.xml"), de: "Blog als RSS", en: "Blog as RSS" } });
}

/** The shared document frame of newsDocument and blogDocument: bar, one Luna window with the article, ways back. */
function articleDocument({ lang, htmlLang = lang, meta, ld, path, section, extra, app, desk, rss }) {
  const en = lang === "en";
  return `<!doctype html>
<html lang="${htmlLang}" class="no-js nwebos ndoc"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${meta}
${extra}
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
<script src="/design/summer-theme.js?v=${AV}"></script><link rel="stylesheet" href="/design/nwebos-article.css?v=${AV}">
</head><body class="ndoc">
<a class="skip" href="#cp-title" lang="${lang}">${en ? "Skip to the article" : "Zum Artikel springen"}</a>
<header class="nd-bar" lang="${lang}"><a class="nd-home" href="${href(lang, "/")}">${ic("cat", 22)}<span><b>Nweb</b>OS</span></a>
<nav class="nd-nav" aria-label="NwebOS"><a href="${app.href}">${ic(app.icon, 16)}<span>${app.name}</span></a><span class="nd-lang"><a href="${esc(langHref("de", path))}" hreflang="de" lang="de"${en ? "" : ' aria-current="true"'}>DE</a><a href="${esc(langHref("en", path))}" hreflang="en" lang="en"${en ? ' aria-current="true"' : ""}>EN</a></span></nav></header>
<div class="nd-win"><div class="nd-tb" aria-hidden="true">${ic(app.icon, 16)}<span>${app.name}</span></div>
<main id="apps" class="nd-main">${section}</main></div>
<footer class="nd-foot" lang="${lang}"><a class="nd-btn" href="${esc(desk)}">${ic("cat", 16)}<span>${en ? "Open in the NwebOS desktop" : "Im NwebOS-Desktop öffnen"}</span></a>
<a class="nd-rss" href="${rss.href}">${rss[lang]}</a></footer>
</body></html>`;
}

/** NwebOS is the only site (Nils 07.11.: no old pages behind NwebOS). A left-over `?nwebos=0|1` goes back to the clean
    address and clears the old opt-out cookie; `on` is always true. */
export function nwebosChoice(url) {
  const q = url.searchParams.get("nwebos");
  return { on: true, setCookie: q === "0" || q === "1" ? `${OS_COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=Lax` : null };
}

/**
 * The window for an OS path: { k, path, m } (m = regex match for dynamic windows), "" for the desktop, or null when the
 * path belongs to no window (assets, APIs, the blog editor, feeds …). Unknown page paths are decided by the worker (404).
 */
export function nwebosRoute(bare) {
  if (bare === "/") return { k: "", path: "/" };
  for (const a of ALL) {
    if (a.path && a.path === bare) return { k: a.k, path: bare };
    const m = a.re && a.re.exec(bare);
    if (m && !(a.k === "blog-post" && ["admin", "feed", "rss"].includes(m[1]))) return { k: a.k, path: bare, m };
  }
  return null;
}
/** Backwards-compatible key lookup (tests, older callers). */
export function nwebosApp(bare) { const r = nwebosRoute(bare); return r ? r.k : null; }

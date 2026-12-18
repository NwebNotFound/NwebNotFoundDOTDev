// Chirp: Nils' publication hub on the NwebOS desktop, one timeline in the style of a 2005 microblog client.
// Official posts (Card Bound news, release notes, blog, music, writing, pixel wall) and visitor posts (the old
// guestbook) share one list. Filters narrow it: All, Following, Games, Music, Reading, Updates, Guestbook. Search,
// Saved and the RSS list are views of their own. Server-rendered and readable without JS: filters and views are
// links (/chirp?f=music, /chirp?tab=search), and the server hides what a filter leaves out.
// Behaviour (filters, hearts, replies, the inline player, live refresh): public/design/nwebos-apps.js and nwebos.js.
//
// Data: the same public timeline as the RSS feeds (changelogDays in nwebos-apps.js). RSS is not built here:
// /changelog/feed.xml keeps its own renderer, so feed GUIDs, links and dates do not change. Visitor posts come from
// the guestbook table and never enter a feed or an announcement.
import { esc, ic, RSSI, TN, TYPES, changelogDays, FEED_URL, NEWS_TOPICS } from "./nwebos-apps.js";
import { CARD_BOUND_FEED } from "./cardbound-news.js";
import { AV } from "./asset-version.js";

/** The filters, in the order of the bar. Following lives in the visitor's browser (nwebos-apps.js). */
export const CHIRP_FILTERS = ["all", "following", "games", "music", "reading", "updates", "guestbook"];
/** Views that replace the timeline. Search and Saved are icons in the bar, RSS lives in the File menu. */
export const CHIRP_VIEWS = ["search", "saved", "rss"];
/** Which filter a source belongs to. */
export const FILTER_OF = { cardbound: "games", music: "music", blog: "reading", stories: "reading", website: "updates", server: "updates", pixelwall: "updates", guestbook: "guestbook" };
/** Profile pages: /chirp/@handle. A fixed table, never taken from the visitor. */
export const HANDLE = { nwebos: "website", minecraft: "server", pixelwall: "pixelwall", music: "music", blog: "blog", writing: "stories", cardbound: "cardbound" };
const HANDLE_OF = Object.fromEntries(Object.entries(HANDLE).map(([h, a]) => [a, h]));
/** The sources a profile shows: one each (the Minecraft server and the pixel wall have accounts of their own, so their names open a profile too). */
const PROFILE_SRC = { website: ["website"], server: ["server"], pixelwall: ["pixelwall"], music: ["music"], blog: ["blog"], stories: ["stories"], cardbound: ["cardbound"] };
/** Each source's own feed shows at most this many entries, so a count of this many means "at least". */
const FEED_CAP = 30;
const MAIN = "https://nwebnotfound.dev";
const CARD_BOUND = "https://cardbound.nwebnotfound.dev";
const href = (lang, p) => (lang === "en" ? "/en" + p : p);

/**
 * What a query asks for: { f, view }. Old addresses keep working: ?tab=changelog is Updates, ?tab=guestbook the
 * Guestbook filter, ?area=cardbound Games and so on.
 */
export function chirpView(params) {
  const tab = params.get("tab"), f = params.get("f"), area = params.get("area");
  const view = CHIRP_VIEWS.includes(tab) ? tab : "";
  const filter = CHIRP_FILTERS.includes(f) ? f
    : tab === "changelog" ? "updates" : tab === "guestbook" ? "guestbook"
    : Object.hasOwn(FILTER_OF, area) ? FILTER_OF[area] : "all";
  return { f: filter, view };
}

/** The entry a permalink names (/chirp?post=blog-my-post, ?post=gb-12). The ID is the same in both languages. */
export function chirpPost(params) {
  const id = params.get("post") || "";
  return /^[\w:.-]{1,160}$/.test(id) ? id : "";
}
/** The search words (?tab=search&q=), trimmed to a sane length. */
export const chirpQuery = params => (params.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 80);
const SEARCH_MAX = 60;

/** Who posts for each source: name, picture. Existing art only. */
const SOURCE = {
  cardbound: { name: "Card Bound", av: () => `<img src="/design/desktop/card-bound.png?v=${AV}" width="44" height="44" alt="" loading="lazy" decoding="async">` },
  website: { name: "NwebOS", av: () => ic("cat", 32) },
  server: { name: ["Minecraft-Server", "Minecraft server"], av: () => ic("terminal", 32) },
  pixelwall: { name: ["Pixelwand", "Pixel Wall"], av: () => ic("soon", 32) },
  blog: { name: "Blog", av: () => ic("blog", 32) },
  music: { name: ["Musik", "Music"], av: () => ic("music", 32) },
  stories: { name: ["Texte", "Writing"], av: () => ic("writing", 32) },
};
const sourceName = (t, L) => { const n = SOURCE[t]?.name ?? TN[t][L]; return Array.isArray(n) ? n[L] : n; };

/**
 * Official profiles above the list when one filter has a home (Games: Card Bound, Updates: NwebOS).
 * Following is a note in the visitor's browser (nwebos-apps.js): no account, no counter, nothing sent.
 */
const PROFILES = {
  cardbound: { f: "games", name: "Card Bound", bio: ["Nils’ Kartenspiel im Browser. Neue Karten, Geschichten und Patch Notes, im englischen Original.", "Nils’ card game in the browser. New cards, stories and patch notes."],
    link: CARD_BOUND, open: ["Spielen", "Play"], feed: () => CARD_BOUND_FEED },
  website: { f: "updates", name: "NwebOS", bio: ["Der Desktop, auf dem du gerade bist. Hier steht, was sich daran ändert.", "The desktop you are on right now. This is what changes on it."],
    link: "https://github.com/NwebNotFound/NwebNotFoundDOTDev", open: ["GitHub", "GitHub"], feed: lang => FEED_URL.topic(lang, "nwebos") },
  server: { f: "updates", name: ["Minecraft-Server", "Minecraft server"], bio: ["Nils’ Minecraft-Server: neue Features, Regeln und Änderungen.", "Nils’ Minecraft server: new features, rules and changes."],
    link: "https://mc.nwebnotfound.dev", open: ["Zum Server", "Open the server"], feed: lang => FEED_URL.follow(lang, ["server"]) },
  pixelwall: { f: "updates", name: ["Pixelwand", "Pixel Wall"], bio: ["Die gemeinsame Pixelwand: Neuigkeiten zur Wand.", "The shared pixel wall: news about the wall."],
    link: "/pixelwand", open: ["Zur Pixelwand", "Open the pixel wall"], feed: lang => FEED_URL.topic(lang, "pixelwall") },
  music: { f: "music", name: ["Musik", "Music"], bio: ["Tracks und Loops von Nils. Hier abspielen oder im Media Player öffnen.", "Tracks and loops by Nils. Play them here or open the Media Player."],
    link: "/music", open: ["Media Player", "Media Player"], feed: lang => FEED_URL.topic(lang, "music") },
  blog: { f: "reading", name: "Blog", bio: ["Nils schreibt über das, woran er gerade baut und was ihn beschäftigt.", "Nils writes about what he is building and what is on his mind."],
    link: "/blog", open: ["Zum Blog", "Open blog"], feed: lang => FEED_URL.blog(lang) },
  stories: { f: "reading", name: ["Texte", "Writing"], bio: ["Geschichten und längere Texte von Nils.", "Stories and longer pieces by Nils."],
    link: "/writing", open: ["Lesen", "Read"], feed: () => FEED_URL.writing() },
};
const profileName = (p, L) => Array.isArray(p.name) ? p.name[L] : p.name;
const PROFILE_AV = { cardbound: null, website: "cat", server: "terminal", pixelwall: "soon", music: "music", blog: "blog", stories: "writing" };
/** The profile's page address: /chirp/@blog, /en/chirp/@blog. */
export const profilePath = (lang, area) => href(lang, "/chirp") + "/@" + HANDLE_OF[area];
/** Head data for a profile page (title, description, share card, own feed), or null for an unknown handle. */
export function profileMeta(handle, lang) {
  const area = Object.hasOwn(HANDLE, handle) ? HANDLE[handle] : "";
  if (!area) return null;
  const p = PROFILES[area], L = lang === "en" ? 1 : 0;
  return { area, handle, name: profileName(p, L), bio: p.bio[L], card: { website: "chirp", server: "chirp", pixelwall: "chirp", cardbound: "chirp", music: "music", blog: "blog", stories: "writing" }[area], feed: p.feed(lang) };
}

/**
 * One profile, the open one or hidden for the window to show. The header is a real profile: banner, picture, name with
 * the mark, handle, bio, numbers, actions and the pinned post. The posts are the timeline below it, not part of this.
 * pin = the pinned row's HTML or "", st = { posts, more, hearts, latest } from chirpNews.
 */
function profileArticle(area, lang, pin, st, shown) {
  const p = PROFILES[area], de = lang !== "en", L = de ? 0 : 1, name = profileName(p, L), handle = HANDLE_OF[area];
  const avatar = area === "cardbound" ? `<img src="/design/desktop/card-bound.png?v=${AV}" width="48" height="48" alt="" loading="lazy" decoding="async">` : ic(PROFILE_AV[area], 48);
  const inside = p.link.startsWith("/");
  const stat = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const parts = (st.posts ? stat(de ? "Beiträge" : "Posts", `${st.posts}${st.more ? "+" : ""}`) : "") + (st.hearts ? stat(de ? "Herzen" : "Hearts", st.hearts) : "") + (st.latest ? stat(de ? "Zuletzt" : "Latest", `<time datetime="${st.latest}">${dayLabel(st.latest, lang)}</time>`) : "");
  const stats = parts ? `<dl class="ch-st">${parts}</dl>` : "";
  // No posts: Card Bound's articles come from its own feed, so an empty list there means "could not load" (and says so with a
  // Retry, which reloads the page and asks again); the number is left out rather than saying 0 next to an error.
  const empty = st.posts ? "" : area === "cardbound"
    ? `<div class="ch-empty ch-pempty ch-retry" role="status"><p>${de ? "Die Artikel konnten gerade nicht geladen werden." : "The articles could not be loaded just now."}</p><p class="ch-retry-a"><a class="xpbtn" href="${profilePath(lang, area)}" data-ch-retry>${de ? "Erneut versuchen" : "Retry"}</a> <a href="${CARD_BOUND}/updates" target="_blank" rel="noopener">${de ? "Zum Card-Bound-Archiv" : "Open the Card Bound updates page"}</a></p></div>`
    : `<p class="ch-empty ch-pempty">${de ? `Hier ist noch nichts von ${esc(name)}. Bald zwitschert’s.` : `Nothing from ${esc(name)} here yet. The bird is warming up.`}</p>`;
  return `<article class="ch-pp p-${area}" id="prof-${area}" data-ch-prof="${area}" tabindex="-1" aria-labelledby="pn-${area}"${shown ? "" : " hidden"}>
<a class="ch-back" href="${href(lang, "/chirp")}" data-ch-back>‹ ${de ? "Zurück zu Chirp" : "Back to Chirp"}</a>
<div class="ch-ban" aria-hidden="true"></div>
<div class="ch-top"><span class="ch-pav">${avatar}</span><div class="ch-who"><h2 class="ch-pn" id="pn-${area}">${chirpName(name, de, { lg: true })}</h2><p class="ch-hd"><span class="sr">${de ? "Benutzername " : "Handle "}</span>@${handle}</p></div><p class="ch-bio">${p.bio[L]}</p><div class="ch-meta">${stats}<div class="ch-pa"><button type="button" class="xpbtn" data-ch-follow="${area}" aria-pressed="false">${L ? "Follow" : "Folgen"}</button><a class="xpbtn" href="${esc(inside ? href(lang, p.link) : p.link)}"${inside ? "" : ' target="_blank" rel="noopener"'}>${p.open[L]}</a><a class="xpbtn" href="${esc(p.feed(lang))}">RSS</a><button type="button" class="xpbtn" data-ch-copy="${MAIN}${profilePath(lang, area)}">${de ? "Link kopieren" : "Copy link"}</button></div></div></div>${pin}${empty}</article>`;
}

/** "16.12.2026" in German, "16 Dec 2026" in English (the old window showed German dates in both). */
export function dayLabel(iso, lang) {
  if (lang !== "en") return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

// Wording of a grouped post. Music counts tracks and loops by their address.
function groupLabel(t, items, de) {
  const n = items.length;
  if (t === "music") {
    const kinds = new Set(items.map(x => /[?&]loop=/.test(x.href || "") ? "loop" : /[?&]track=/.test(x.href || "") ? "track" : ""));
    if (kinds.size === 1 && kinds.has("track")) return de ? `${n} neue Tracks` : `${n} new tracks`;
    if (kinds.size === 1 && kinds.has("loop")) return de ? `${n} neue Loops` : `${n} new loops`;
    return de ? `${n} neue Stücke` : `${n} new releases`;
  }
  if (t === "blog") return de ? `${n} neue Beiträge` : `${n} new posts`;
  if (t === "stories") return de ? `${n} neue Texte` : `${n} new texts`;
  return de ? `${n} Updates` : `${n} updates`;
}

// Small pixel icons for the action row (14 by 14, one colour, drawn on whole pixels).
const ICON = {
  reply: "M5 2v3h5v1h2v6h-2V8H5v3H4v-1H3V9H2V8H1V5h1V4h1V3h1V2z",
  heart: "M2 2h3v1h1v1h2V3h1V2h3v1h1v4h-1v1h-1v1h-1v1h-1v1H8v1H6v-1H5v-1H4V9H3V8H2V7H1V3h1z",
  save: "M3 1h8v13l-4-3-4 3z",
  link: "M1 5h5v2H3v2h3v2H1zM8 5h5v6H8V9h3V7H8zM5 7h4v2H5z",
  search: "M4 1h4v1h1v1h1v5h1v1h1v1h1v2h-2v-1h-1v-1H9V9H8v1H4V9H3V8H2V3h1V2h1zM4 3v5h4V3z",
  play: "M3 1h2v1h2v1h2v1h2v1h1v2h-1v1H9v1H7v1H5v1H3z",
  flag: "M2 1h9v1h1v5H4v6H2z",
  rss: "M1 1h3v1h2v1h2v1h1v1h1v1h1v2h1v2h1v3h-2v-3h-1V8h-1V7H9V6H8V5H6V4H4V3H1zM1 6h3v1h1v1h1v1h1v1h1v3H6v-2H5V9H4V8H1zM1 11h2v2H1z",
};
// The official mark: a pixel seal with a check, instead of the word "official". Screen readers hear the word.
const OK_SEAL = "M4 1h6v1h1v1h1v1h1v6h-1v1h-1v1h-1v1H4v-1H3v-1H2v-1H1V4h1V3h1V2h1z", OK_CHECK = "M10 4h1v1h-1zM9 5h1v1h-1zM10 5h1v1h-1zM8 6h1v1h-1zM9 6h1v1h-1zM3 7h1v1h-1zM7 7h1v1h-1zM8 7h1v1h-1zM3 8h1v1h-1zM4 8h1v1h-1zM6 8h1v1h-1zM7 8h1v1h-1zM4 9h1v1h-1zM5 9h1v1h-1zM6 9h1v1h-1zM5 10h1v1h-1z";
// The seal fills 1..13 of its 14 grid, so the viewBox is cropped to that: the box is the visible mark and CSS can size it
// from the font (public/design/nwebos-chirp.css, .ch-ok).
export const chirpOfficial = de => `<span class="ch-ok" role="img" aria-label="${de ? "offiziell" : "official"}" title="${de ? "Offiziell" : "Official"}"><svg viewBox="1 1 12 12" width="12" height="12" aria-hidden="true" focusable="false"><path class="s" d="${OK_SEAL}"/><path class="c" d="${OK_CHECK}"/></svg></span>`;
/**
 * A name with its official mark: the only place the two are put together (feed rows, grouped posts, search, the profile
 * header). One inline run, so the mark follows the name's font. `link` = { href, label, area } or null for plain text.
 */
export const chirpName = (name, de, { link = null, lg = false } = {}) =>
  `<span class="ch-nm${lg ? " ch-nm--lg" : ""}"><b>${link ? `<a href="${esc(link.href)}" data-ch-prof-go="${link.area}" aria-label="${esc(link.label)}">${esc(name)}</a>` : esc(name)}</b>${chirpOfficial(de)}</span>`;
export const chirpIcon = k => `<svg class="ch-i" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false"><path${k === "search" ? ' fill-rule="evenodd"' : ""} d="${ICON[k]}"/></svg>`;

// Berlin day of a visitor post (stored as UTC "2026-12-16 21:04:05").
const berlinDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
const stamp = t => { const ms = Date.parse(String(t).replace(" ", "T") + "Z"); return Number.isFinite(ms) ? ms : 0; };
const fmtTime = (t, lang) => { const ms = stamp(t); return ms ? new Date(ms).toLocaleTimeString(lang === "en" ? "en-GB" : "de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }) : ""; };
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The timeline from one public read. Returns { home, stamp, latest, search }; home is the feed's HTML.
 * social = { entries, hearts, replies } (chirpSocial in worker.js) or null on a desktop that has not loaded it.
 * A day's official items from one source collapse into one post once there are three or more (flood control).
 */
export function chirpNews(lang, today = new Date(), rows = null, extra = [], pins = null, social = null) {
  const de = lang !== "en", L = de ? 0 : 1;
  const { groups } = changelogDays(lang, today, rows, extra);
  const todayIso = berlinDay.format(today);
  const official = [...groups.values()].flat();
  const byId = new Map(official.filter(x => x.id).map(x => [x.id, x]));
  const hearts = social?.hearts || {}, replyCount = social?.replies || {}, talk = !!social?.ready;
  // Visitor posts join the day they were written. A reply to an official post sits under that post instead.
  const under = new Map(), loose = [];
  for (const e of social?.entries || []) {
    if (e.about && byId.has(e.about)) { if (!under.has(e.about)) under.set(e.about, []); under.get(e.about).push(e); }
    else loose.push(e);
  }
  for (const e of loose) {
    const iso = berlinDay.format(new Date(stamp(e.created_at) || today));
    if (!groups.has(iso)) groups.set(iso, []);
    groups.get(iso).push({ t: "guestbook", visitor: e, at: stamp(e.created_at) });
  }
  // Within a day: newest first where a time is known. Release notes carry no time and keep their order below.
  for (const list of groups.values()) list.sort((a, b) => (b.at ?? b.published_at ?? 0) - (a.at ?? a.published_at ?? 0));
  const days = [...groups.keys()].sort().reverse();
  // A withdrawn or forgotten entry is not in the timeline, so its pin simply does not show.
  const pinned = t => pins?.[t] && official.find(x => x.t === t && x.id === pins[t]);
  const permalink = id => `${href(lang, "/chirp")}?post=${esc(encodeURIComponent(id))}`;
  // The picture and the name open the source's profile page (/chirp/@blog). Sources without a profile keep a plain
  // picture. A real link, so it works without JS and opens in a new tab with a modifier.
  const who = (t, plain = false) => PROFILES[t] && !plain ? `<a class="ch-av" href="${profilePath(lang, t)}" data-ch-prof-go="${t}" tabindex="-1" aria-hidden="true">${SOURCE[t].av()}</a>` : `<span class="ch-av" aria-hidden="true">${SOURCE[t].av()}</span>`;
  const by = (t, plain = false) => `<p class="ch-by">${chirpName(sourceName(t, L), de, { link: PROFILES[t] && !plain ? { href: profilePath(lang, t), area: t, label: `${de ? "Profil" : "Profile"}: ${sourceName(t, L)}` } : null })}</p>`;
  // Heart and reply need an account and the browser; without JS the counts are plain text.
  const acts = (x, label) => {
    if (!x.id) return "";
    const h = hearts[x.id] || 0, r = replyCount[x.id] || 0, name = esc(label);
    const social = talk ? `<button type="button" class="ch-a" data-ch-reply="${esc(x.id)}" aria-label="${de ? "Antworten" : "Reply"}: ${name}">${chirpIcon("reply")}<span>${r || ""}</span></button><button type="button" class="ch-a" data-ch-heart="${esc(x.id)}" data-hearts="${h}" aria-pressed="false" aria-label="${de ? "Herz" : "Heart"}: ${name}${h ? ` · ${h}` : ""}">${chirpIcon("heart")}<span>${h || ""}</span></button>` : "";
    return `<div class="ch-act">${social}<button type="button" class="ch-a" data-ch-save="${esc(x.id)}" aria-pressed="false" aria-label="${de ? "Merken" : "Save"}: ${name}">${chirpIcon("save")}</button><a class="ch-a" href="${permalink(x.id)}" data-ch-link aria-label="${de ? "Link kopieren" : "Copy link"}: ${name}">${chirpIcon("link")}</a></div>`;
  };
  // A reply whose official post has left the timeline: say what kind of post it was, and link a blog post.
  const older = id => {
    const blog = /^blog-([a-z0-9-]+)$/.exec(id);
    if (blog) return `${de ? "Antwort auf einen älteren" : "Replying to an older"} <a href="${esc(href(lang, "/blog/" + blog[1]))}">${de ? "Blogbeitrag" : "blog post"}</a>`;
    const kind = /^music-/.test(id) ? [de ? "einen älteren Song" : "an older song"]
      : /^stories-/.test(id) ? [de ? "eine ältere Geschichte" : "an older story"]
      : /^cardbound:/.test(id) ? [de ? "ein älteres Card-Bound-Update" : "an older Card Bound update"]
      : /^release-/.test(id) ? [de ? "ein älteres Website-Update" : "an older website update"]
      : [de ? "einen älteren Beitrag" : "an older post"];
    return `${de ? "Antwort auf" : "Replying to"} ${kind[0]}`;
  };
  // A visitor post: Discord name and picture, the text, its replies. Same markup as visitorHTML in nwebos.js.
  const visitor = (e, re = false, about = null) => {
    // The pixel profile picture is always underneath: a guest without a Discord picture (or one that fails to load) keeps it.
    const sz = re ? 32 : 44, av = `${ic("profile", sz)}${e.avatar ? `<img src="${esc(e.avatar)}" width="${sz}" height="${sz}" alt="" loading="lazy" decoding="async">` : ""}`;
    const time = `<time datetime="${esc(String(e.created_at).replace(" ", "T"))}Z">${re ? "" : `${dayLabel(berlinDay.format(new Date(stamp(e.created_at))), lang)}, `}${fmtTime(e.created_at, lang)}</time>`;
    const to = about ? `<p class="ch-to">${de ? "Antwort auf" : "Replying to"} <a href="${permalink(about.id)}">${esc(about.title)}</a></p>`
      : e.about && !re ? `<p class="ch-to">${older(e.about)}</p>` : "";
    const h = e.hearts || 0;
    const thread = (e.replies || []).length ? `<ul class="ch-thread">${e.replies.map(r => visitor(r, true)).join("")}</ul>` : "";
    return `<li${re ? "" : ' data-f="guestbook"'} class="ch-row ch-v${re ? " re" : ""}" data-t="guestbook" data-entry="gb-${e.id}" data-gb-id="${e.id}"><span class="ch-av">${av}</span><div class="ch-body"><p class="ch-by"><b>${e.handle ? `<a href="${esc(href(lang, "/u/" + e.handle))}" class="ch-uprof">${esc(e.name)}</a>` : esc(e.name)}</b> ${time}</p>${to}<p class="ch-msg">${esc(e.message)}</p><div class="ch-act"><span class="gb-acts" data-hearts="${h}">${h ? `<span class="ch-a gb-count" role="img" aria-label="${count(h, de ? "Herz" : "heart", de ? "Herzen" : "hearts")}">${chirpIcon("heart")}<span>${h}</span></span>` : ""}</span>${re ? "" : `<button type="button" class="ch-a" data-ch-save="gb-${e.id}" aria-pressed="false" aria-label="${de ? "Merken" : "Save"}: ${esc(e.name)}">${chirpIcon("save")}</button><a class="ch-a" href="${permalink("gb-" + e.id)}" data-ch-link aria-label="${de ? "Link kopieren" : "Copy link"}: ${esc(e.name)}">${chirpIcon("link")}</a>`}</div>${thread}</div></li>`;
  };
  // An official post. Music plays in place; Card Bound shows its cover at three times its native size.
  const row = (x, iso = "", pin = false) => {
    const title = x.href ? `<a href="${esc(x.href)}"${x.game ? ' target="_blank" rel="noopener"' : ""}>${esc(x.title)}</a>` : esc(x.title);
    const number = /^https:\/\/github\.com\/NwebNotFound\/NwebNotFoundDOTDev\/pull\/(\d+)$/i.exec(x.pr || "");
    const link = number ? ` <a class="release-link" href="${esc(x.pr)}" target="_blank" rel="noopener noreferrer" aria-label="GitHub #${number[1]}">#${number[1]} ↗︎</a>` : "";
    // Change types belong to written release notes (also a pixel wall fix), not to publications with a link.
    const type = !x.href && Object.hasOwn(TYPES, x.type) ? `<strong class="cl-type">${TYPES[x.type][L]}</strong> ` : "";
    const en = x.game ? ' lang="en"' : "";
    const text = type || x.text ? `<p${en}>${type}${esc(x.text || "")}</p>` : "";
    // The game's own cover art (cardbound-news.js checks the address). Decorative: the title names the article.
    const cover = x.cover ? `<img class="ch-cover" src="${esc(x.cover)}" width="288" height="240" alt="" loading="lazy" decoding="async">` : "";
    const tune = x.t === "music" && /[?&](track|loop)=([\w-]+)/.exec(x.href || "");
    // A native player: works without JS, loads nothing before Play. nwebos-apps.js dresses it in the desktop's style.
    const player = tune ? `<div class="ch-play" data-ch-play><audio controls preload="none"${tune[1] === "loop" ? " loop" : ""} src="/api/studio/${esc(tune[2])}/0" aria-label="${de ? "Abspielen" : "Play"}: ${esc(x.title)}"></audio></div>` : "";
    const answers = pin ? [] : under.get(x.id) || [];
    const thread = answers.length ? `<ul class="ch-thread">${answers.slice().reverse().map(e => visitor(e, true)).join("")}</ul>` : "";
    const day = iso ? `<small class="ch-day"><time datetime="${esc(iso)}">${dayLabel(iso, lang)}</time></small>` : "";
    // The pinned copy sits in the profile header: same look, but its hearts and replies live on the row in the timeline
    // (one set of buttons per post), so it only points there.
    if (pin) return `<li class="ch-row is-pinned" data-t="${x.t}">${who(x.t, true)}<div class="ch-body"><p class="ch-pinl">${de ? "Angeheftet" : "Pinned"}</p>${by(x.t, true)}<b class="ch-ti"${en}>${title}${link}</b>${text}${day}${cover}${player}${x.id ? `<div class="ch-act"><a class="ch-a ch-ref" href="${permalink(x.id)}" aria-label="${de ? "Im Feed ansehen" : "See in the feed"}: ${esc(x.title)}">${de ? "Im Feed ansehen" : "See in the feed"}</a></div>` : ""}</div></li>`;
    return `<li data-f="${FILTER_OF[x.t]}" class="ch-row" data-t="${x.t}"${x.id ? ` data-entry="${esc(x.id)}"` : ""}>${who(x.t)}<div class="ch-body">${by(x.t)}<b class="ch-ti"${en}>${title}${link}</b>${text}${day}${cover}${player}${acts(x, x.title)}${thread}</div></li>`;
  };
  const counts = { all: 0 };
  // Numbers for the profile headers, from what is already loaded. Each source stops at its newest entries, so a full
  // count says "at least". Hearts are left out until the heart data is there: unknown is never shown as 0.
  const stats = Object.fromEntries(Object.keys(PROFILES).map(a => [a, { posts: 0, more: false, hearts: 0, latest: "" }]));
  const isoOf = new Map();
  for (const iso of days) for (const x of groups.get(iso)) {
    if (x.visitor) continue;
    if (x.id) isoOf.set(x.id, iso);
    for (const a of Object.keys(PROFILES)) if (PROFILE_SRC[a].includes(x.t)) {
      const st = stats[a]; st.posts++; if (!st.latest) st.latest = iso;
      if (talk && x.id) st.hearts += hearts[x.id] || 0;
    }
  }
  for (const a of Object.keys(PROFILES)) stats[a].more = stats[a].posts >= FEED_CAP;
  const list = days.map(iso => {
    const items = groups.get(iso);
    const per = new Map();
    for (const x of items) if (!x.visitor) per.set(x.t, (per.get(x.t) || 0) + 1);
    const done = new Set(), out = [], fs = new Set(), ts = new Set();
    for (const x of items) {
      const f = FILTER_OF[x.t]; fs.add(f); ts.add(x.t); counts.all++; counts[f] = (counts[f] || 0) + 1;
      if (x.visitor) { out.push(visitor(x.visitor)); continue; }
      if (per.get(x.t) < 3) { out.push(row(x)); continue; }
      if (done.has(x.t)) continue;
      done.add(x.t);
      const same = items.filter(y => !y.visitor && y.t === x.t), id = `chg-${lang}-${iso}-${x.t}`;
      const peek = same.slice(0, 3).map(y => y.title).join(" · ") + (same.length > 3 ? " …" : "");
      out.push(`<li data-f="${f}" class="ch-grp" data-t="${x.t}" data-g="${iso}/${x.t}">${who(x.t)}<div class="ch-body">${by(x.t)}<b class="ch-ti">${groupLabel(x.t, same, de)}</b><button type="button" class="ch-gb" aria-expanded="false" aria-controls="${id}"><span>${de ? `Alle ${same.length} zeigen` : `Show all ${same.length}`}</span><small${x.t === "cardbound" ? ' lang="en"' : ""}>${esc(peek)}</small><i class="ch-chev" aria-hidden="true"></i></button><ul class="ch-sub" id="${id}">${same.map(y => row(y)).join("")}</ul></div></li>`);
    }
    return `<li data-ch-fs="${[...fs].join(" ")}" data-ch-ts="${[...ts].join(" ")}"><h3 data-day="${esc(iso)}"><time datetime="${esc(iso)}">${dayLabel(iso, lang)}</time>${iso === todayIso ? ` <i class="today">${de ? "heute" : "today"}</i>` : ""}</h3><ul>${out.join("")}</ul></li>`;
  }).join("");
  const empty = de ? "Hier ist noch nichts. Bald zwitschert’s." : "Nothing here yet. The bird is warming up.";
  const foot = `<p data-f="games" class="hint">${de ? "Alle Artikel zu Card Bound findest du im" : "Every Card Bound article is on the"} <a href="${CARD_BOUND}/updates" target="_blank" rel="noopener">${de ? "Card-Bound-Archiv" : "Card Bound updates page"}</a>.</p><p data-f="updates" class="hint">${de ? "Mehr vom Minecraft-Server auf" : "More from the Minecraft server on"} <a href="https://mc.nwebnotfound.dev/changelog">mc.nwebnotfound.dev</a>.</p>`;
  // The profiles sit hidden in the feed (so live refresh keeps their numbers and pins fresh); a profile page or the
  // window shows one of them and the rows of its sources.
  const pinRow = a => { const x = pinned(a); return x ? `<ul class="ch-pinned">${row(x, isoOf.get(x.id) || "", true)}</ul>` : ""; };
  const heads = Object.keys(PROFILES).map(a => profileArticle(a, lang, pinRow(a), stats[a], false)).join("");
  const ends = Object.keys(PROFILES).map(a => { const p = PROFILES[a], inside = p.link.startsWith("/");
    return `<p class="hint ch-end" data-ch-end="${a}" hidden>${de ? "Das sind die neuesten Beiträge. Mehr gibt es hier:" : "These are the newest posts. There is more here:"} <a href="${esc(inside ? href(lang, p.link) : p.link)}"${inside ? "" : ' target="_blank" rel="noopener"'}>${p.open[L]}</a> · <a href="${esc(p.feed(lang))}">RSS</a></p>`; }).join("");
  const home = `<div class="ch-feed" data-ch-feed="home" data-total="${counts.all}" data-counts="${esc(JSON.stringify(counts))}">${heads}${list ? `<ol class="ch-tl">${list}</ol>` : `<p class="ch-empty">${empty}</p>`}<p class="ch-none" role="status" data-message="${de ? "Hier ist gerade nichts." : "Nothing here right now."}" data-follow="${de ? "Folge einem Profil (Card Bound, NwebOS, Minecraft, Pixelwand, Musik, Blog, Texte), dann landet sein Neues hier." : "Follow a profile (Card Bound, NwebOS, Minecraft, Pixel Wall, Music, Blog, Writing) and its news lands here."}"></p>${foot}${ends}</div>`;
  // Search covers official and visitor posts. Every word has to appear in the name, the title or the text.
  const search = q => {
    const words = q.toLowerCase().split(" ").filter(Boolean), hits = [];
    if (words.length) for (const iso of days) for (const x of groups.get(iso)) {
      const hay = x.visitor ? `${x.visitor.name} ${x.visitor.message}` : `${sourceName(x.t, L)} ${x.title} ${x.text || ""}`;
      if (words.every(w => hay.toLowerCase().includes(w))) hits.push(x.visitor ? visitor(x.visitor) : row(x, iso));
    }
    return hits;
  };
  const latest = days[0] || "";
  const stampHtml = `<small data-ch-stamp>${latest ? `${de ? "Stand" : "Last updated"} <time datetime="${latest}">${dayLabel(latest, lang)}</time>` : de ? "Noch keine Einträge" : "No entries yet"}</small>`;
  return { home, stamp: stampHtml, latest, search };
}

/** The refresh fragment (/api/changelog?view=chirp): the timeline and the stamp. Public, nothing personal. */
export function chirpFragment(lang, today, rows, extra, pins, social) {
  const n = chirpNews(lang, today, rows, extra, pins, social);
  return `<div class="ch-fresh">${n.stamp}${n.home}</div>`;
}

/** The composer above the timeline. Signed out (or without JS): what posting means and the sign-in link. */
function composer(lang) {
  const de = lang !== "en", next = `${MAIN}${de ? "" : "/en"}/chirp`;
  return `<div class="ch-compose" data-gb-compose><div class="ch-signin"><span>${de ? "Schreib Nils etwas. Dein Beitrag und dein Discord-Name sind öffentlich." : "Say hi to Nils. Your post and your Discord name are public."}</span><a class="xpbtn discord" href="/auth/discord/login?next=${encodeURIComponent(next)}">${de ? "Mit Discord anmelden" : "Sign in with Discord"}</a></div></div>`;
}

/** Following tab: the entry to the visitor's own feed. Hidden until the browser knows a followed source (nwebos-apps.js). */
function yourFeed(lang) {
  const de = lang !== "en";
  return `<div class="ch-mine" data-ch-mine hidden><button type="button" class="xpbtn" data-ch-yourfeed aria-haspopup="dialog">${RSSI}<span>${de ? "Dein Feed" : "Your feed"}</span></button><span>${de ? "Alles, dem du folgst, als ein RSS-Feed." : "Everything you follow, as one RSS feed."}</span></div>`;
}

/** The subscription center: only feeds that exist (checked against the routes and the game's feeds.ts). */
export function rssCenter(lang) {
  const de = lang !== "en";
  const row = (name, sub, url, nameLang = "") => {
    const shown = url.replace(/^https:\/\//, "");
    return `<li><span class="ch-fi">${RSSI}</span><div><b${nameLang ? ` lang="${nameLang}"` : ""}>${name}</b><small>${sub}</small><a class="ch-url" href="${esc(url)}" target="_blank" rel="noopener">${esc(shown)}</a></div><button type="button" class="xpbtn ch-copy" data-copy-feed="${esc(url)}" aria-label="${de ? "Link kopieren" : "Copy link"}: ${esc(name.replace(/<[^>]+>/g, ""))}">${de ? "Kopieren" : "Copy"}</button></li>`;
  };
  const site = [
    [de ? "Neuigkeiten (Deutsch)" : "What’s new (German)", de ? "Home und Changelog in einem Feed" : "Home and Changelog in one feed", MAIN + FEED_URL.changelog("de")],
    [de ? "Neuigkeiten (Englisch)" : "What’s new (English)", de ? "Dieselben Einträge auf Englisch" : "The same entries in English", MAIN + FEED_URL.changelog("en")],
    [de ? "Blog (Deutsch)" : "Blog (German)", de ? "Neue Beiträge" : "New posts", MAIN + FEED_URL.blog("de")],
    [de ? "Blog (Englisch)" : "Blog (English)", de ? "Englische Fassung, sonst das Original" : "English version, else the original", MAIN + FEED_URL.blog("en")],
    [de ? "Texte" : "Writing", de ? "Neue Kapitel und Kurztexte" : "New chapters and short texts", MAIN + FEED_URL.writing()],
    // one source each, in the language of the page (the other language has its own address)
    ...Object.entries(NEWS_TOPICS).map(([k, t]) => [t.title[de ? 0 : 1], t.about[de ? 0 : 1], MAIN + FEED_URL.topic(lang, k)]),
  ];
  const topics = [
    ["news", "News", de ? "Ankündigungen" : "Announcements"],
    ["patch-notes", "Patch notes", de ? "Regeln, Balance und Verbesserungen" : "Rules, balance and improvements"],
    ["cards", "Cards", de ? "Neue Karten" : "New cards"],
    ["expansions", "Expansions", de ? "Neue Sammlungen" : "New collections"],
    ["lore", "Lore", de ? "Orte, Leute und Kartenlore" : "Places, people and card lore"],
    ["stories", "Stories", de ? "Abenteuer und Kapitel ohne Spoiler" : "Adventures and chapters, spoiler-free"],
  ];
  const game = [["All updates", de ? "Alles von Card Bound (auf Englisch)" : "Everything from Card Bound", CARD_BOUND_FEED],
    ...topics.map(([k, name, sub]) => [name, sub, `${CARD_BOUND}/feeds/${k}.xml`])];
  return `<div class="ch-rss"><p class="ch-lede">${RSSI}<span>${de ? "Mit RSS landet Neues direkt in deiner Feed-App. Kein Konto, kein Newsletter, jederzeit abbestellbar." : "With RSS, new things land straight in your feed app. No account, no newsletter, unsubscribe any time."}</span></p>
<h3>NwebOS</h3><ul class="ch-feeds">${site.map(r => row(...r)).join("")}</ul>
<h3 lang="en">Card Bound</h3><ul class="ch-feeds">${game.map(r => row(...r, de ? "en" : "")).join("")}</ul>
<p class="hint">${de ? "Beiträge von Besuchern haben mit Absicht keinen Feed: Sie bleiben hier im Fenster." : "Visitor posts have no feed on purpose: they stay here in the window."}</p></div>`;
}

/** The search tab: a plain form, so it works without JS. With JS the list follows the typing (nwebos-apps.js). */
export function searchPane(lang, q, hits) {
  const de = lang !== "en", n = hits.length;
  const status = !q ? (de ? "Durchsucht alle Beiträge." : "Searches every post.")
    : !n ? (de ? "Nichts gefunden. Versuch es mit einem kürzeren Wort." : "Nothing found. Try a shorter word.")
    : de ? `${n} Treffer` : `${n} ${n === 1 ? "result" : "results"}`;
  return `<div class="ch-find"><form role="search" action="${href(lang, "/chirp")}" method="get" data-ch-search><input type="hidden" name="tab" value="search"><label for="ch-q">${de ? "Suchen" : "Search"}</label><input type="search" id="ch-q" name="q" value="${esc(q)}" maxlength="80" autocomplete="off"><button type="submit" class="xpbtn">${de ? "Los" : "Go"}</button></form>
<p class="hint" role="status" data-ch-hits>${status}</p><ul class="ch-list" data-ch-results>${hits.slice(0, SEARCH_MAX).join("")}</ul></div>`;
}

/** The saved tab. The list lives in this browser only; nothing is sent to the server. */
export function savedPane(lang) {
  const de = lang !== "en";
  return `<div class="ch-keep"><p class="hint" data-ch-saved-note>${de ? "Gemerkt wird nur in diesem Browser." : "Saved in this browser only."}<span class="nojs-h"> ${de ? "Dafür braucht es JavaScript." : "This needs JavaScript."}</span></p><ul class="ch-list" data-ch-saved></ul><p class="ch-empty" data-ch-saved-empty>${de ? "Noch nichts gemerkt. Wähl bei einem Beitrag das Lesezeichen." : "Nothing saved yet. Choose the bookmark on any post."}</p></div>`;
}

/** Marks one entry in the timeline HTML and opens its group. Returns null when the entry is not in there. */
function markPost(html, id) {
  const at = html.indexOf(` data-entry="${esc(id)}"`);
  if (at < 0) return null;
  const start = html.lastIndexOf("<li ", at);
  const tag = html.slice(start, at);
  let out = html.slice(0, start) + tag.replace('class="ch-row', 'aria-current="true" class="ch-row is-post') + html.slice(at);
  // Inside a group when an opened <ul class="ch-sub"> before it is not closed yet (threads close their own lists).
  const sub = out.lastIndexOf('<ul class="ch-sub"', start), seg = sub < 0 ? "" : out.slice(sub, start);
  const grp = sub < 0 ? -1 : out.lastIndexOf('class="ch-grp"', sub);
  if (grp >= 0 && (seg.match(/<ul\b/g) || []).length > (seg.match(/<\/ul>/g) || []).length) {
    const head = out.slice(grp, start).replace('class="ch-grp"', 'class="ch-grp open"').replace('aria-expanded="false"', 'aria-expanded="true"');
    out = out.slice(0, grp) + head + out.slice(start);
  }
  return out;
}

/** Applies a filter on the server, so the page is right without JS: other rows and empty days get `hidden`. */
function filtered(html, f) {
  if (f === "all") return html;
  // Following lives in the browser. Without JS the note under the list says how it works.
  const keep = x => f !== "following" && x === f;
  return html.replace(/<(li|p|section) data-f="(\w+)"/g, (m, tag, x) => keep(x) ? m.replace(` data-f=`, ` data-f=`) : `<${tag} hidden data-f="${x}"`)
    .replace(/<li data-ch-fs="([\w ]*)"/g, (m, fs) => fs.split(" ").some(keep) ? m : `<li hidden data-ch-fs="${fs}"`);
}

/** A profile page: only the rows of its sources, the open profile's header and its end note. */
function profiled(html, area) {
  const keep = t => PROFILE_SRC[area].includes(t);
  return html.replace(/<li data-f="(\w+)" (class="ch-(?:row|grp)[^"]*" data-t="(\w+)")/g, (m, f, rest, t) => keep(t) ? m : `<li hidden data-f="${f}" ${rest}`)
    .replace(/<li data-ch-fs="([\w ]*)" data-ch-ts="([\w ]*)"/g, (m, fs, ts) => ts.split(" ").some(keep) ? m : `<li hidden data-ch-fs="${fs}" data-ch-ts="${ts}"`)
    .replace(/<p data-f="(\w+)" class="hint"/g, '<p hidden data-f="$1" class="hint"')
    .replace(new RegExp(`(data-ch-(?:prof|end)="${area}"[^>]*?) hidden>`, "g"), "$1>");
}

/**
 * The whole window. news = chirpNews(...) or null (a desktop that has not loaded the timeline yet), f = the filter,
 * view = search, saved or rss (or "" for the timeline). The filter bar is links, so the no-JS page can switch them.
 */
export function chirp(lang, { news = null, view = { f: "all", view: "" }, post = "", q = "", profile = "" } = {}) {
  const de = lang !== "en";
  let { f, view: v } = view;
  // A profile page is not a filter and not a view: the tab bar marks nothing, the post link and ?tab= are ignored.
  if (!Object.hasOwn(PROFILES, profile)) profile = "";
  if (profile) { f = "all"; v = ""; post = ""; }
  if (!CHIRP_FILTERS.includes(f)) f = "all";
  if (!CHIRP_VIEWS.includes(v)) v = "";
  const names = { all: de ? "Alle" : "All", following: de ? "Gefolgt" : "Following", games: de ? "Spiele" : "Games", music: de ? "Musik" : "Music", reading: de ? "Lesen" : "Reading", updates: "Updates", guestbook: de ? "Gästebuch" : "Guestbook" };
  const n = { ...(news || chirpNews(lang)) };
  let gone = "";
  if (post) {
    const html = markPost(n.home, post);
    if (html) { n.home = html; f = "all"; v = ""; }
    else gone = `<p class="hint ch-gone" role="status">${de ? "Diesen Beitrag gibt es hier nicht mehr. Das hier ist neu:" : "That post is no longer listed here. This is what’s new:"}</p>`;
  }
  const base = href(lang, "/chirp");
  const filter = x => `<a href="${base}${x === "all" ? "" : "?f=" + x}" data-ch-f="${x}"${!v && !profile && x === f ? ' aria-current="page"' : ""}>${names[x]}</a>`;
  const tool = (x, label) => `<a class="ch-tool" href="${base}?tab=${x}" data-ch-view="${x}" title="${label}" aria-label="${label}"${v === x ? ' aria-current="page"' : ""}>${chirpIcon(x === "saved" ? "save" : x)}</a>`;
  // Day anchors (#2026-12-16, the feed's item links) on the timeline.
  const home = n.home.replace(/<h3 data-day="([\d-]+)">/g, '<h3 id="$1" data-day="$1">')
    // Without JS the Following filter has nothing to fill the note with: say how it works.
    .replace(/(<p class="ch-none"[^>]*data-follow="([^"]*)"[^>]*>)<\/p>/, (m, open, text) => f === "following" ? `${open}${text}</p>` : m);
  const pane = (x, html) => `<section class="ch-pane" data-ch-pane="${x}"${(v || "home") === x ? "" : " hidden"}>${html}</section>`;
  return `<div class="chirp" data-chirp data-f="${f}" data-view="${v}"${profile ? ` data-prof="${profile}"` : ""}><header class="ch-head">${ic("chirp", 32)}<div><b>Chirp</b>${n.stamp}</div><span class="ch-tag">${de ? "Neues von Nils" : "News from Nils"}</span></header>
<nav class="ch-tabs" aria-label="Chirp">${CHIRP_FILTERS.map(filter).join("")}<span class="ch-tools">${tool("search", de ? "Suche" : "Search")}${tool("saved", de ? "Gemerkt" : "Saved")}${tool("rss", de ? "Abonnieren (RSS)" : "Subscribe (RSS)")}</span></nav>
${gone}${pane("home", composer(lang) + yourFeed(lang) + (profile ? profiled(home, profile) : filtered(home, f)))}${pane("search", searchPane(lang, q, n.search ? n.search(q) : []))}${pane("saved", savedPane(lang))}${pane("rss", rssCenter(lang))}</div>`;
}

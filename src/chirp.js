// Chirp: Nils' publication hub on the NwebOS desktop. It replaces the What's New window and the standalone
// Guestbook window with one app: Home, Changelog, Guestbook, RSS, Search and Saved. Server-rendered and readable
// without JS: the tabs are links to /chirp?tab=…, so a browser without JS gets each tab as its own page.
// Behaviour (tab keys, grouped rows, copy buttons, live refresh): public/design/nwebos-apps.js and nwebos.js.
//
// Data: the same public timeline as the RSS feeds (changelogDays in nwebos-apps.js), split by area. RSS is not
// built here: /changelog/feed.xml keeps its own renderer, so feed GUIDs, links and dates do not change.
// The guestbook is rendered from its own entries and never enters the timeline or any feed.
import { esc, ic, RSSI, TN, TYPES, changelogDays, FEED_URL, NEWS_TOPICS } from "./nwebos-apps.js";
import { CARD_BOUND_FEED } from "./cardbound-news.js";
import { AV } from "./asset-version.js";

export const CHIRP_TABS = ["home", "changelog", "guestbook", "rss", "search", "saved"];
/** Public publications (Home) and technical website/server notes (Changelog). Every timeline area is in one. */
export const HOME_AREAS = ["cardbound", "blog", "music", "stories", "pixelwall"];
export const LOG_AREAS = ["website", "server"];
const MAIN = "https://nwebnotfound.dev";
const CARD_BOUND = "https://cardbound.nwebnotfound.dev";
const href = (lang, p) => (lang === "en" ? "/en" + p : p);

/** The tab for a query: an explicit ?tab=, else a Changelog area (?area=server) opens Changelog, else Home. */
export function chirpTab(params) {
  const tab = params.get("tab");
  if (CHIRP_TABS.includes(tab)) return tab;
  return LOG_AREAS.includes(params.get("area")) ? "changelog" : "home";
}

/** The entry a permalink names (/chirp?post=blog:my-post). The ID is the feed's own and the same in both languages. */
export function chirpPost(params) {
  const id = params.get("post") || "";
  return /^[\w:.-]{1,160}$/.test(id) ? id : "";
}
/** The search words (?tab=search&q=), trimmed to a sane length. */
export const chirpQuery = params => (params.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 80);
const SEARCH_MAX = 60;

/**
 * Official profiles: the head above the rows when one source is chosen (?area=cardbound, ?area=website).
 * Following is a note in the visitor's browser (nwebos-apps.js): no account, no counter, nothing sent.
 */
const PROFILES = {
  cardbound: { name: "Card Bound", bio: ["Nils’ Kartenspiel im Browser. Neue Karten, Geschichten und Patch Notes, im englischen Original.", "Nils’ card game in the browser. New cards, stories and patch notes."],
    link: CARD_BOUND, open: ["Spielen", "Play"], feed: () => CARD_BOUND_FEED },
  website: { name: "NwebOS", bio: ["Der Desktop, auf dem du gerade bist. Hier steht, was sich daran ändert.", "The desktop you are on right now. This is what changes on it."],
    link: "https://github.com/NwebNotFound/NwebNotFoundDOTDev", open: ["GitHub", "GitHub"], feed: lang => FEED_URL.topic(lang, "nwebos") },
};
/** pin = the entry Nils pinned in the Verwaltung, or undefined. Not a .ch-row: the timeline below keeps the one real row. */
function profileHead(area, lang, pin) {
  const p = PROFILES[area], L = lang === "en" ? 1 : 0;
  const avatar = area === "cardbound" ? `<img src="/design/desktop/card-bound.png?v=${AV}" width="48" height="48" alt="" loading="lazy" decoding="async">` : ic("cat", 48);
  return `<section class="ch-prof p-${area}" data-ch-prof="${area}" aria-label="${L ? "Profile" : "Profil"}: ${p.name}" hidden><span class="ch-ban" aria-hidden="true"></span><span class="ch-av">${avatar}</span>
<div class="ch-who"><b>${p.name}</b> <small>${L ? "official" : "offiziell"}</small><p>${p.bio[L]}</p></div>
<div class="ch-pa"><button type="button" class="xpbtn" data-ch-follow="${area}" aria-pressed="false">${L ? "Follow" : "Folgen"}</button><a class="xpbtn" href="${esc(p.link)}" target="_blank" rel="noopener">${p.open[L]}</a><a class="xpbtn" href="${esc(p.feed(lang))}">RSS</a></div>${pin ? `<div class="ch-pin"><small>${L ? "Pinned" : "Angeheftet"}</small><div${pin.game ? ' lang="en"' : ""}><b><a href="${esc(pin.game ? pin.href : `${href(lang, "/chirp")}?post=${encodeURIComponent(pin.id)}`)}"${pin.game ? ' target="_blank" rel="noopener"' : ""}>${esc(pin.title)}</a></b>${pin.text ? `<p>${esc(pin.text)}</p>` : ""}</div></div>` : ""}</section>`;
}

/** "16.12.2026" in German, "16 Dec 2026" in English (the old window showed German dates in both). */
export function dayLabel(iso, lang) {
  if (lang !== "en") return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

// Wording of a grouped row. Music counts tracks and loops by their address.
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

/**
 * The two timeline tabs from one public read. Returns { home, changelog, stamp, latest } as HTML strings.
 * Home groups a day's items from one source once there are three or more (flood control); RSS stays per item.
 */
export function chirpNews(lang, today = new Date(), rows = null, extra = [], pins = null) {
  const de = lang !== "en", L = de ? 0 : 1;
  const { groups } = changelogDays(lang, today, rows, extra);
  const todayIso = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(today);
  const days = [...groups.keys()].sort().reverse();
  // A withdrawn or forgotten entry is not in the timeline, so its pin simply does not show.
  const pinned = t => pins?.[t] && [...groups.values()].flat().find(x => x.t === t && x.id === pins[t]);
  const tag = t => `<span class="ctag t-${t}">${TN[t][L]}</span>`;
  // Every entry with an ID has its own address. Saving needs the browser, so that button only shows with JS.
  const acts = x => !x.id ? "" : `<span class="ch-act"><button type="button" data-ch-save="${esc(x.id)}" aria-pressed="false" aria-label="${de ? "Merken" : "Save"}: ${esc(x.title)}">${de ? "Merken" : "Save"}</button><a href="${href(lang, "/chirp")}?post=${esc(encodeURIComponent(x.id))}" data-ch-link aria-label="${de ? "Link kopieren" : "Copy link"}: ${esc(x.title)}">Link</a></span>`;
  const row = (x, home, iso = "") => {
    const title = x.href ? `<a href="${esc(x.href)}"${x.game ? ' target="_blank" rel="noopener"' : ""}>${esc(x.title)}</a>` : esc(x.title);
    // Release labels and PR links belong to the technical changelog only.
    const number = !home && /^https:\/\/github\.com\/NwebNotFound\/NwebNotFoundDOTDev\/pull\/(\d+)$/i.exec(x.pr || "");
    const link = number ? ` <a class="release-link" href="${esc(x.pr)}" target="_blank" rel="noopener noreferrer" aria-label="GitHub #${number[1]}">#${number[1]} ↗</a>` : "";
    // Change types belong to written release notes (also a pixel wall fix on Home), not to publications with a link.
    const type = (!home || !x.href) && Object.hasOwn(TYPES, x.type) ? `<strong class="cl-type">${TYPES[x.type][L]}</strong> ` : "";
    const text = type || x.text ? `<p>${type}${esc(x.text || "")}</p>` : "";
    // The game's own cover art (cardbound-news.js checks the address). Decorative: the title names the article.
    const cover = home && x.cover ? `<img class="ch-cover" src="${esc(x.cover)}" width="96" height="80" alt="" loading="lazy" decoding="async">` : "";
    return `<li class="ch-row${cover ? " has-cover" : ""}" data-t="${x.t}"${x.game ? ' lang="en"' : ""}${x.id ? ` data-entry="${esc(x.id)}"` : ""}>${tag(x.t)}<div><b>${title}${link}</b>${text}${iso ? `<small class="ch-day"><time datetime="${esc(iso)}">${dayLabel(iso, lang)}</time></small>` : ""}</div>${cover}${acts(x)}</li>`;
  };
  function feed(kind, areas) {
    const home = kind === "home";
    const counts = { "": 0 };
    const list = days.map(iso => {
      const items = groups.get(iso).filter(x => areas.includes(x.t));
      if (!items.length) return "";
      for (const x of items) { counts[""]++; counts[x.t] = (counts[x.t] || 0) + 1; }
      const per = new Map();
      for (const x of items) per.set(x.t, (per.get(x.t) || 0) + 1);
      const done = new Set();
      const out = [];
      for (const x of items) {
        if (!home || per.get(x.t) < 3) { out.push(row(x, home)); continue; }
        if (done.has(x.t)) continue;
        done.add(x.t);
        const same = items.filter(y => y.t === x.t), id = `chg-${lang}-${iso}-${x.t}`;
        const peek = same.slice(0, 3).map(y => y.title).join(" · ") + (same.length > 3 ? " …" : "");
        out.push(`<li class="ch-grp" data-t="${x.t}" data-g="${iso}/${x.t}"><button type="button" class="ch-gb" aria-expanded="false" aria-controls="${id}">${tag(x.t)}<span><b>${TN[x.t][L]} · ${groupLabel(x.t, same, de)}</b><small${x.t === "cardbound" ? ' lang="en"' : ""}>${esc(peek)}</small></span><i class="ch-chev" aria-hidden="true"></i></button><ul class="ch-sub" id="${id}">${same.map(y => row(y, home)).join("")}</ul></li>`);
      }
      return `<li><h3 data-day="${esc(iso)}"><time datetime="${esc(iso)}">${dayLabel(iso, lang)}</time>${iso === todayIso ? ` <i class="today">${de ? "heute" : "today"}</i>` : ""}</h3><ul>${out.join("")}</ul></li>`;
    }).join("");
    const chip = t => {
      const label = t ? TN[t][L] : de ? "Alle" : "All";
      return `<button type="button" aria-pressed="${!t}" data-chf="${t}" data-count="${counts[t] || 0}">${label}</button>`;
    };
    const present = areas.filter(t => counts[t]);
    const chips = present.length > 1 ? `<div class="ch-chips" role="group" aria-label="${home ? (de ? "Quellen" : "Sources") : (de ? "Bereiche" : "Areas")}">${["", ...present].map(chip).join("")}</div>` : "";
    const empty = home
      ? (de ? "Hier ist noch nichts veröffentlicht. Bald zwitschert’s." : "Nothing published here yet. The bird is warming up.")
      : (de ? "Noch keine Änderungen eingetragen." : "No changes logged yet.");
    const foot = home
      ? !counts.cardbound ? "" : `<p class="hint">${de ? "Alle Artikel zu Card Bound findest du im" : "Every Card Bound article is on the"} <a href="${CARD_BOUND}/updates" target="_blank" rel="noopener">${de ? "Card-Bound-Archiv" : "Card Bound updates page"}</a>.</p>`
      : `<p class="hint">${de ? "Mehr vom Minecraft-Server auf" : "More from the Minecraft server on"} <a href="https://mc.nwebnotfound.dev/changelog">mc.nwebnotfound.dev</a>.</p>`;
    return `<div class="ch-feed" data-ch-feed="${kind}" data-total="${counts[""]}">${chips}${chips ? present.filter(t => Object.hasOwn(PROFILES, t)).map(t => profileHead(t, lang, pinned(t))).join("") : ""}${list ? `<ol class="ch-tl">${list}</ol>` : `<p class="ch-empty">${empty}</p>`}<p class="ch-none" role="status" data-message="${de ? "Keine Einträge aus dieser Quelle." : "No entries from this source."}"></p>${foot}</div>`;
  }
  // Search covers both timeline tabs. Every word has to appear in the title, the text or the source name.
  const search = q => {
    const words = q.toLowerCase().split(" ").filter(Boolean), hits = [];
    if (words.length) for (const iso of days) for (const x of groups.get(iso)) {
      const hay = `${TN[x.t][L]} ${x.title} ${x.text || ""}`.toLowerCase();
      if (words.every(w => hay.includes(w))) hits.push(row(x, HOME_AREAS.includes(x.t), iso));
    }
    return hits;
  };
  const latest = days[0] || "";
  const stamp = `<small data-ch-stamp>${latest ? `${de ? "Stand" : "Last updated"} <time datetime="${latest}">${dayLabel(latest, lang)}</time>` : de ? "Noch keine Einträge" : "No entries yet"}</small>`;
  return { home: feed("home", HOME_AREAS), changelog: feed("changelog", LOG_AREAS), stamp, latest, search };
}

/** The refresh fragment (/api/changelog?view=chirp): both timeline tabs and the stamp, nothing personal. */
export function chirpFragment(lang, today, rows, extra, pins) {
  const n = chirpNews(lang, today, rows, extra, pins);
  return `<div class="ch-fresh">${n.stamp}${n.home}${n.changelog}</div>`;
}

const fmtDate = (t, lang) => { try { return new Date(String(t).replace(" ", "T") + "Z").toLocaleDateString(lang === "en" ? "en-GB" : "de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium" }); } catch { return String(t); } };
const initial = (n) => esc((String(n || "?")[0] || "?").toUpperCase());
export const GB_HELLO = {
  de: "Schön, dass du vorbeischaust – lass mir ein paar Zeilen da, ich lese wirklich jede, Tippfehler inklusive.",
  en: "Glad you dropped by – leave me a few lines, I genuinely read every one, typos included.",
};

/** The guestbook tab: latest entries (server-rendered, no JS needed to read them) and the composer slot. */
export function guestbook(lang, entries = []) {
  const de = lang !== "en";
  const n = entries.length;
  // Replies follow their entry. Same markup as entryHTML in public/design/nwebos.js.
  const msg = (x, to) => `<article class="msg${to ? " re" : ""}"${Number.isSafeInteger(x.id) ? ` data-gb-id="${x.id}"` : ""}${to ? ` aria-label="${esc(de ? `Antwort von ${x.name} auf ${to.name}` : `Reply from ${x.name} to ${to.name}`)}"` : ""}>${x.avatar ? `<img src="${esc(x.avatar)}" width="28" height="28" alt="" loading="lazy" decoding="async">` : `<span class="ini" aria-hidden="true">${initial(x.name)}</span>`}<div><b>${esc(x.name)}</b> <time datetime="${esc(String(x.created_at).replace(" ", "T"))}Z">${esc(fmtDate(x.created_at, lang))}</time><p>${esc(x.message)}</p><div class="gb-acts" data-hearts="${x.hearts || 0}">${x.hearts ? `<span class="gb-heart" role="img" aria-label="${x.hearts} ${de ? (x.hearts === 1 ? "Herz" : "Herzen") : (x.hearts === 1 ? "heart" : "hearts")}">♥\uFE0E ${x.hearts}</span>` : ""}</div></div></article>`;
  const msgs = n
    ? entries.map((x) => msg(x) + (x.replies || []).map((r) => msg(r, x)).join("")).join("")
    : `<p class="sys"><strong>${de ? "Die erste Seite ist noch frei." : "The first page is yours."}</strong>${de ? "Wie bist du auf meinem Desktop gelandet? Schreib den ersten Eintrag." : "How did you end up on my desktop? Be the first to write it down."}</p>`;
  const count = n === 50 ? (de ? "Letzte 50 Einträge" : "Latest 50 entries")
    : de ? `${n} ${n === 1 ? "Eintrag" : "Einträge"}` : `${n} ${n === 1 ? "entry" : "entries"}`;
  const next = `${MAIN}${de ? "" : "/en"}/chirp?tab=guestbook`;
  return `<div class="chat"><div class="buddy">${ic("cat", 26)}<p class="gb-hi">${GB_HELLO[de ? "de" : "en"]}</p><small data-gb-count>${count}</small></div>
<div class="msgs" data-gb-list tabindex="0" role="region" aria-label="${de ? "Gästebuch-Einträge" : "Guestbook entries"}">${msgs}</div>
<div class="gb-form" data-gb-compose><div class="say"><span>${de ? "Dein Eintrag und dein Discord-Name sind öffentlich." : "Your entry and your Discord name will be public."}</span><a class="xpbtn discord" href="/auth/discord/login?next=${encodeURIComponent(next)}">${de ? "Mit Discord anmelden" : "Sign in with Discord"}</a></div></div></div>`;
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
<p class="hint">${de ? "Das Gästebuch hat mit Absicht keinen Feed: Einträge bleiben hier im Fenster." : "The guestbook has no feed on purpose: entries stay here in the window."}</p></div>`;
}

/** The search tab: a plain form, so it works without JS. With JS the list follows the typing (nwebos-apps.js). */
export function searchPane(lang, q, hits) {
  const de = lang !== "en", n = hits.length;
  const status = !q ? (de ? "Durchsucht alles auf Home und im Changelog." : "Searches everything on Home and in the Changelog.")
    : !n ? (de ? "Nichts gefunden. Versuch es mit einem kürzeren Wort." : "Nothing found. Try a shorter word.")
    : de ? `${n} Treffer` : `${n} ${n === 1 ? "result" : "results"}`;
  return `<div class="ch-find"><form role="search" action="${href(lang, "/chirp")}" method="get" data-ch-search><input type="hidden" name="tab" value="search"><label for="ch-q">${de ? "Suchen" : "Search"}</label><input type="search" id="ch-q" name="q" value="${esc(q)}" maxlength="80" autocomplete="off"><button type="submit" class="xpbtn">${de ? "Los" : "Go"}</button></form>
<p class="hint" role="status" data-ch-hits>${status}</p><ul class="ch-list" data-ch-results>${hits.slice(0, SEARCH_MAX).join("")}</ul></div>`;
}

/** The saved tab. The list lives in this browser only; nothing is sent to the server. */
export function savedPane(lang) {
  const de = lang !== "en";
  return `<div class="ch-keep"><p class="hint" data-ch-saved-note>${de ? "Gemerkt wird nur in diesem Browser." : "Saved in this browser only."}<span class="nojs-h"> ${de ? "Dafür braucht es JavaScript." : "This needs JavaScript."}</span></p><ul class="ch-list" data-ch-saved></ul><p class="ch-empty" data-ch-saved-empty>${de ? "Noch nichts gemerkt. Such dir auf Home etwas aus und wähle „Merken“." : "Nothing saved yet. Pick something on Home and choose “Save”."}</p></div>`;
}

/** Marks one entry in the timeline HTML and opens its group. Returns null when the entry is not in there. */
function markPost(html, id) {
  const at = html.indexOf(` data-entry="${esc(id)}"`);
  if (at < 0) return null;
  const start = html.lastIndexOf('<li class="ch-row', at);
  let out = html.slice(0, start) + '<li aria-current="true" class="ch-row is-post' + html.slice(start + '<li class="ch-row'.length);
  const grp = out.lastIndexOf('<li class="ch-grp"', start);
  if (grp >= 0 && out.indexOf("</ul></li>", grp) > start) {
    const head = out.slice(grp, start).replace('class="ch-grp"', 'class="ch-grp open"').replace('aria-expanded="false"', 'aria-expanded="true"');
    out = out.slice(0, grp) + head + out.slice(start);
  }
  return out;
}

/**
 * The whole window. news = chirpNews(...) or null (a desktop that has not loaded the timeline yet), tab = the
 * selected tab. Tabs are links so the no-JS page can switch them; the client turns them into a keyboard tablist.
 */
export function chirp(lang, { news = null, entries = [], tab = "home", area = "", post = "", q = "" } = {}) {
  const de = lang !== "en";
  if (!CHIRP_TABS.includes(tab)) tab = "home";
  const names = { home: "Home", changelog: "Changelog", guestbook: de ? "Gästebuch" : "Guestbook", rss: "RSS", search: de ? "Suche" : "Search", saved: de ? "Gemerkt" : "Saved" };
  const n = { ...(news || chirpNews(lang)) };
  let gone = "";
  if (post) {
    const hit = ["home", "changelog"].find(t => { const html = markPost(n[t], post); if (html) n[t] = html; return html; });
    if (hit) { tab = hit; area = ""; }
    else gone = `<p class="hint ch-gone" role="status">${de ? "Diesen Eintrag gibt es hier nicht mehr. Das hier ist neu:" : "That entry is no longer listed here. This is what’s new:"}</p>`;
  }
  const link = t => {
    const q = t === "home" ? "" : "?tab=" + t;
    return `<a role="tab" id="ch-t-${t}" href="${href(lang, "/chirp")}${q}" data-ch-tab="${t}" aria-controls="ch-p-${t}" aria-selected="${t === tab}"${t === tab ? "" : ' tabindex="-1"'}>${names[t]}</a>`;
  };
  // Day anchors (#2026-12-16, the feed's item links) only in the open tab: a day can be on Home and on Changelog.
  const anchors = (t, html) => t === tab ? html.replace(/<h3 data-day="([\d-]+)">/g, '<h3 id="$1" data-day="$1">') : html;
  const pane = (t, html) => `<section class="ch-pane" id="ch-p-${t}" role="tabpanel" aria-labelledby="ch-t-${t}" data-ch-pane="${t}"${t === tab ? "" : " hidden"}>${anchors(t, html)}</section>`;
  return `<div class="chirp" data-chirp data-tab="${tab}"${area ? ` data-area="${esc(area)}"` : ""}><header class="ch-head">${ic("chirp", 32)}<div><b>Chirp</b>${n.stamp}</div><span class="ch-tag">${de ? "Neues von Nils" : "News from Nils"}</span></header>
<nav class="ch-tabs" role="tablist" aria-label="Chirp">${CHIRP_TABS.map(link).join("")}</nav>
${gone}${pane("home", n.home)}${pane("changelog", n.changelog)}${pane("guestbook", guestbook(lang, entries))}${pane("rss", rssCenter(lang))}${pane("search", searchPane(lang, q, n.search ? n.search(q) : []))}${pane("saved", savedPane(lang))}</div>`;
}

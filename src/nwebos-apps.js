// NwebOS app windows for the main site (mockups/nwebos/apps, final 07.11.): server-rendered contents.
// Markup and classes follow the mockup (public/design/nwebos-apps.css); behaviour is public/design/nwebos-apps.js.
// Every function returns the inner HTML of one window and is readable without JS. Data comes from the blog
// (D1, src/blog.js), the writing content (src/content.js), the mc changelog and the guestbook.
import { AV } from "./asset-version.js";
import { blogCoverPath } from "./blog-cover.js";
import { latestEntries } from "./mc-changelog.js";
import { CARD_BOUND_FEED, isCardBoundPost } from "./cardbound-news.js";
import { SHARE_BYTES } from "./share.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const ic = (k, size = 16, cls = "ic") => `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="/design/nwebos-icons.svg?v=${AV}#i-${k}"/></svg>`;
const href = (lang, p) => (lang === "en" ? (p === "/" ? "/en" : "/en" + p) : p);

export const CATS = [["bauen", "Devlogs", "Devlogs"], ["server", "Server", "Server"], ["musik", "Musik", "Music"]];
export const catName = (k, lang) => { const c = CATS.find((x) => x[0] === k); return c ? c[lang === "en" ? 2 : 1] : k; };
// Preserve existing categories, but new posts have optional, author-defined topics.
const topic = (p) => p.category && p.category !== "notizen" ? p.category : p.tags[0] ? "#" + p.tags[0] : "";
const rxc = (n) => `<span class="rxc">${ic("heart", 12)}${Number(n) || 0}</span>`;
const MONTHS_LONG = { de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"], en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] };
const berlin = (ms) => { const d = new Date(ms); const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(d); const g = (t) => p.find((x) => x.type === t).value; return { d: g("day"), m: +g("month"), y: g("year") }; };
const dateLong = (ms, lang) => { if (lang === "en") return new Date(ms).toLocaleDateString("en-GB", { timeZone: "Europe/Berlin", day: "numeric", month: "short", year: "numeric" }); const b = berlin(ms); return `${b.d}.${String(b.m).padStart(2, "0")}.${b.y}`; };
const minutes = (chars) => Math.max(1, Math.round((Number(chars) || 0) / 6 / 200));

// nwebos.js opens the subscribe sheet. Without JS the link goes straight to the feed.
export const RSSI = '<svg viewBox="0 0 16 16" width="18" height="18" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><rect width="16" height="16" rx="3" fill="#f2a33a"/><rect x="3" y="11" width="2" height="2" fill="#fff"/><path d="M3 7h2v1h1v1h1v1h1v3H6v-2H5v-1H4V9H3zM3 3h4v1h2v1h1v1h1v1h1v2h1v4h-2V9h-1V8h-1V7H9V6H8V5H6V4H3z" fill="#fff"/></svg>';
export const FEED_URL = {
  blog: lang => (lang === "en" ? "/en" : "") + "/blog/feed.xml",
  writing: () => "/writing/feed.xml",
  changelog: lang => (lang === "en" ? "/en" : "") + "/changelog/feed.xml",
  cardbound: () => CARD_BOUND_FEED,
  topic: (lang, topic) => `${lang === "en" ? "/en" : ""}/changelog/${topic}/feed.xml`,
  // Everything a visitor follows in Chirp, in one feed. `areas` is the sorted list (followParam); the address is the whole selection.
  follow: (lang, areas, atom = false) => `${lang === "en" ? "/en" : ""}/chirp/${atom ? "atom" : "feed"}.xml?f=${areas.join(",")}`,
};
// One source of the public timeline as its own feed. The key is part of the address, so it never changes.
export const NEWS_TOPICS = {
  music: { area: "music", title: ["Musik", "Music"], about: ["Neue Tracks und Loops von Nils.", "New tracks and loops by Nils."] },
  pixelwall: { area: "pixelwall", title: ["Pixelwand", "Pixel Wall"], about: ["Neues von der Pixelwand.", "What’s new on the pixel wall."] },
  nwebos: { area: "website", title: ["NwebOS", "NwebOS"], about: ["Änderungen an der Website.", "Changes to the website."] },
};
const subb = (k, lang) => `<a class="subb" href="${FEED_URL[k](lang)}" data-sub="${k}">${RSSI}<span>${lang === "en" ? "Subscribe" : "Abonnieren"}</span></a>`;
// ---------------- Blog: the blog's own Chirp profile (T-100) ----------------
// Nils liked Chirp's look best, so the Blog window is the blog's profile in that style: banner, picture, name with the
// official mark, handle, tagline and numbers; category tabs, the archive and a search field; posts as timeline rows
// (picture, name, date, title, excerpt, cover, tags, actions). The classes and colours are Chirp's own
// (public/design/nwebos-chirp.css), the layout bits live in nwebos-reading.css. Every control works without JavaScript:
// tabs, archive and search are one GET form the server filters; public/design/nwebos-apps.js filters in place.
// A cover is always chosen by the author. Reading it still checks the post's
// current publication state. A private preview never becomes a public image URL.
function blogCover(post, token = "", thumb = false) {
  const c = post.cover;
  if (!c?.key) return "";
  const url = blogCoverPath(post) +
    (token ? "&preview=" + encodeURIComponent(token) : "");
  return `<img class="post-photo" width="${Number(c.width)}" height="${Number(c.height)}" src="${esc(url)}" alt="${esc(thumb ? "" : c.alt)}" decoding="async"${thumb ? ' loading="lazy"' : ""}>`;
}
// A post without a cover gets a small pixel scene in its category's colour in "Read next" (the site's own 16 px icons).
const BLOG_ART = { bauen: "terminal", server: "admin", musik: "music", notizen: "writing" };
const blogArt = (p) => { const k = Object.hasOwn(BLOG_ART, p.category) ? p.category : "notizen"; return `<span class="bart" data-art="${k}" aria-hidden="true">${ic(BLOG_ART[k], 16, "ic bart-ic")}</span>`; };
const thumbOf = (p) => p.cover?.key ? blogCover(p, "", true) : blogArt(p);
export const BLOG_TAGLINE = ["Was ich baue, was schiefging und was ich dabei gelernt habe.", "What I build, what went wrong and what I learned."];
const BLOG_NAME = "Nils’ Blog";
const postDate = (p, lang) => dateLong(p.published_at, lang);
// Chirp's 14 px pixel icons and official mark, drawn the same way as in src/chirp.js (kept here: chirp.js imports this file).
const BICON = {
  heart: "M2 2h3v1h1v1h2V3h1V2h3v1h1v4h-1v1h-1v1h-1v1h-1v1H8v1H6v-1H5v-1H4V9H3V8H2V7H1V3h1z",
  link: "M1 5h5v2H3v2h3v2H1zM8 5h5v6H8V9h3V7H8zM5 7h4v2H5z",
  read: "M3 1h2v1h2v1h2v1h2v1h1v2h-1v1H9v1H7v1H5v1H3z",
  search: "M4 1h4v1h1v1h1v5h1v1h1v1h1v2h-2v-1h-1v-1H9V9H8v1H4V9H3V8H2V3h1V2h1zM4 3v5h4V3z",
};
const bIcon = (k) => `<svg class="ch-i" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false"><path${k === "search" ? ' fill-rule="evenodd"' : ""} d="${BICON[k]}"/></svg>`;
const OK_SEAL = "M4 1h6v1h1v1h1v1h1v6h-1v1h-1v1h-1v1H4v-1H3v-1H2v-1H1V4h1V3h1V2h1z", OK_CHECK = "M10 4h1v1h-1zM9 5h1v1h-1zM10 5h1v1h-1zM8 6h1v1h-1zM9 6h1v1h-1zM3 7h1v1h-1zM7 7h1v1h-1zM8 7h1v1h-1zM3 8h1v1h-1zM4 8h1v1h-1zM6 8h1v1h-1zM7 8h1v1h-1zM4 9h1v1h-1zM5 9h1v1h-1zM6 9h1v1h-1zM5 10h1v1h-1z";
const okMark = (de) => `<span class="ch-ok" role="img" aria-label="${de ? "offiziell" : "official"}" title="${de ? "Offiziell" : "Official"}"><svg viewBox="1 1 12 12" width="12" height="12" aria-hidden="true" focusable="false"><path class="s" d="${OK_SEAL}"/><path class="c" d="${OK_CHECK}"/></svg></span>`;
const nilsName = (de, lg = false) => `<span class="ch-nm${lg ? " ch-nm--lg" : ""}"><b>Nils</b>${okMark(de)}</span>`;
const readTime = (p, de) => `${minutes(p.body_len)} ${de ? "Min. Lesezeit" : "min read"}`;
const COUNT = (n, de) => `${n} ${de ? (n === 1 ? "Beitrag" : "Beiträge") : (n === 1 ? "post" : "posts")}`;

/** The profile header: banner, cat, name, handle, tagline, numbers, Open in Chirp and RSS. */
function blogHead(lang, posts) {
  const de = lang !== "en", L = de ? 0 : 1;
  const latest = posts[0]?.published_at;
  // The window lists at most the 50 newest posts (src/blog.js LIST_CAP): a full list says "at least".
  const st = posts.length ? `<dl class="ch-st"><div><dt>${de ? "Beiträge" : "Posts"}</dt><dd>${posts.length}${posts.length >= 50 ? "+" : ""}</dd></div>${latest ? `<div><dt>${de ? "Zuletzt" : "Latest"}</dt><dd><time datetime="${new Date(latest).toISOString().slice(0, 10)}">${postDate({ published_at: latest }, lang)}</time></dd></div>` : ""}</dl>` : "";
  return `<header class="ch-pp p-blog bl-prof">
<div class="ch-ban" aria-hidden="true"></div>
<div class="ch-top"><span class="ch-pav">${ic("cat", 48)}</span><div class="ch-who"><h1 class="ch-pn"><span class="ch-nm ch-nm--lg"><b>${BLOG_NAME}</b>${okMark(de)}</span></h1><p class="ch-hd"><span class="sr">${de ? "Benutzername " : "Handle "}</span>@blog · ${de ? "von Nils" : "by Nils"}</p></div><p class="ch-bio">${BLOG_TAGLINE[L]}</p><div class="ch-meta">${st}<div class="ch-pa"><a class="xpbtn" href="${href(lang, "/chirp")}/@blog" data-open="chirp">${de ? "In Chirp öffnen" : "Open in Chirp"}</a><a class="xpbtn bl-rss" href="${FEED_URL.blog(lang)}">${RSSI}RSS</a></div></div></div>
</header>`;
}

/** Only published entries, newest first. `params` (topic, tag, month, q) are the list's own address: the server applies
 *  them too, so search and filters also work without JavaScript. */
export function blogList(lang, posts = [], params = {}) {
  const de = lang !== "en", home = href(lang, "/blog");
  const qp = (k) => String(params?.[k] ?? "").slice(0, 100);
  const query = qp("q").trim(), want = { topic: qp("topic"), tag: qp("tag"), month: qp("month") };
  if (!posts.length) return `<div class="bl bl-empty blt">${blogHead(lang, posts)}
    <div class="bl-main">
      <header><h2>${de ? "Noch keine Beiträge" : "No posts yet"}</h2></header>
      ${subb("blog", lang)}
      <p>${de ? "Hier schreibe ich darüber, was ich baue, was schiefgeht und was ich dabei lerne." : "I’ll write here about what I build, what breaks and what I learn along the way."}</p>
      <a class="xpbtn" href="${href(lang, "/chirp")}" data-open="chirp">${ic("chirp", 16)}${de ? "Neuigkeiten in Chirp" : "What’s new in Chirp"}</a>
    </div>
  </div>`;
  const single = posts.length === 1;
  const titles = de ? "Alle Beiträge" : "All posts";
  const topics = new Map(), months = new Map(), tags = new Map();
  const inc = (map, key) => { if (key) map.set(key, (map.get(key) || 0) + 1); };
  let shown = 0;
  const rows = posts.map((p) => {
    const b = berlin(p.published_at), month = `${b.y}-${String(b.m).padStart(2, "0")}`;
    const t = topic(p);
    inc(months, month);
    inc(topics, t);
    for (const tag of p.tags) inc(tags, tag);
    const text = [p.title, p.summary, ...p.tags].join(" ").toLowerCase();
    const cat = t && !t.startsWith("#") ? catName(t, lang) : "";
    // Same rule as filter() in public/design/nwebos-apps.js.
    const match = (!want.topic || t === want.topic) && (!want.month || month === want.month) && (!want.tag || p.tags.includes(want.tag)) && (!query || text.includes(query.toLowerCase()));
    if (match) shown++;
    const link = href(lang, "/blog/" + esc(p.slug)), url = `https://nwebnotfound.dev/${de ? "de" : "en"}/blog/${encodeURIComponent(p.slug)}`;
    const by = `<p class="ch-by journal-date">${nilsName(de)}<span class="ch-hd">@blog</span><span aria-hidden="true">·</span><time datetime="${month}-${b.d}">${postDate(p, lang)}</time><span aria-hidden="true">·</span><span>${readTime(p, de)}</span>${cat ? `<span class="bl-cat">${esc(cat)}</span>` : ""}</p>`;
    const tagLine = p.tags.length ? `<p class="bl-tags">${p.tags.map((tag) => `<a href="${home}?tag=${encodeURIComponent(tag)}" data-tag-go="${esc(tag)}">#${esc(tag)}</a>`).join("")}</p>` : "";
    // The blog's own reactions (the reader's heart, star and sun buttons) as a count; giving one happens in the post.
    const hearts = p.hearts > 0 ? `<span class="ch-a gb-count" role="img" aria-label="${p.hearts} ${de ? (p.hearts === 1 ? "Herz" : "Herzen") : (p.hearts === 1 ? "heart" : "hearts")}">${bIcon("heart")}<span>${Number(p.hearts)}</span></span>` : "";
    const acts = `<div class="ch-act journal-foot"><a class="ch-a bl-go" href="${link}" tabindex="-1">${bIcon("read")}<strong>${de ? "Beitrag lesen" : "Read post"}</strong></a>${hearts}<button type="button" class="ch-a" data-copy="${esc(url)}" aria-label="${de ? "Link kopieren" : "Copy link"}: ${esc(p.title)}">${bIcon("link")}</button></div>`;
    return `<article class="journal-entry ch-row" data-cat="${esc(t)}" data-tags="${esc(JSON.stringify(p.tags))}" data-m="${month}" data-q="${esc(text)}"${match ? "" : " hidden"}>
      <span class="ch-av" aria-hidden="true">${ic("cat", 32)}</span><div class="ch-body">${by}
      <a class="journal-link" href="${link}"><h2 class="ch-ti">${esc(p.title)}</h2>${p.summary ? `<p class="bl-x">${esc(p.summary)}</p>` : ""}${p.cover?.key ? `<span class="bl-pic">${blogCover(p, "", true)}</span>` : ""}</a>
      ${tagLine}${acts}</div>
    </article>`;
  }).join("");
  const name = key => MONTHS_LONG[de ? "de" : "en"][+key.slice(5) - 1] + " " + key.slice(0,4);
  // Preserve old topic/tag/month links without offering a filter that matches everything.
  const options = (values, label, chosen) => [...values].map(([key,n]) =>
    `<option value="${esc(key)}" data-label="${esc(label(key))}" data-count="${n}"${n === posts.length ? " hidden" : ""}${key === chosen ? " selected" : ""}>${esc(label(key))} (${n})</option>`).join("");
  const hasTopics = [...topics.values()].some(n => n < posts.length);
  const extraTags = [...tags].some(([key,n]) => !topics.has("#" + key) && n < posts.length);
  const topicOn = topics.has(want.topic) ? want.topic : "";
  const filtered = !!(topicOn || want.tag || want.month || query);
  const names = [want.month && months.has(want.month) && name(want.month), topicOn && (topicOn.startsWith("#") ? topicOn : catName(topicOn, lang)), want.tag && "#" + want.tag, query && "“" + query + "”"].filter(Boolean);
  return `<div class="bl journal blt${single ? " solo" : ""}${filtered ? " fl" : ""}">${blogHead(lang, posts)}
    <form class="bl-side"${single && !query ? " hidden" : ""} method="get" action="${home}" role="search" aria-label="${de ? "Beiträge filtern" : "Filter posts"}">
      <nav class="cats" aria-label="${de ? "Themen" : "Topics"}">
        <button type="submit" name="topic" value=""${topicOn ? ' aria-pressed="false"' : ' class="on" aria-pressed="true"'} data-cat=""${hasTopics ? "" : " hidden"}>${de ? "Alle" : "All"}</button>
        ${[...topics].map(([key,n]) => `<button type="submit" name="topic" value="${esc(key)}"${key === topicOn ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"'} data-cat="${esc(key)}"${n === posts.length ? " hidden" : ""}>${esc(key.startsWith("#") ? key : catName(key, lang))}</button>`).join("")}
      </nav>
      <div class="bl-find">
        <label class="bsearch">${bIcon("search")}<input type="search" name="q" data-bq maxlength="100" value="${esc(query)}" placeholder="${de ? "Im Blog suchen" : "Search the blog"}" aria-label="${de ? "Beiträge durchsuchen" : "Search posts"}"><kbd>/</kbd></label>
        <label class="bl-arch"${months.size < 2 ? " hidden" : ""}><span>${de ? "Archiv" : "Archive"}</span><select name="month" aria-label="${de ? "Archiv: Monat" : "Archive: month"}" data-month${months.size < 2 ? " hidden" : ""}>
          <option value="">${de ? "Alle Monate" : "All months"}</option>${options(months, name, want.month)}
        </select></label>
        <select name="tag" aria-label="Tag" data-filter-tag${extraTags ? "" : " hidden"}>
          <option value="">${de ? "Alle Tags" : "All tags"}</option>${options(tags, k => "#" + k, want.tag)}
        </select>
        <noscript><button type="submit" class="xpbtn">${de ? "Los" : "Go"}</button></noscript>
      </div>
    </form>
    <div class="bl-main">
      ${subb("blog", lang)}
      <div class="journal-filter"${filtered ? "" : " hidden"}><span role="status"><b data-blog-heading>${filtered ? esc(names.join(" · ")) : titles}</b> <span data-blog-count>${filtered ? COUNT(shown, de) : ""}</span></span>
        ${filtered ? `<a class="lnk" data-clear href="${home}">${de ? "Filter zurücksetzen" : "Reset filters"}</a>` : `<button type="button" class="lnk" data-clear>${de ? "Filter zurücksetzen" : "Reset filters"}</button>`}
      </div>
      <p class="empty nohit"${shown ? " hidden" : ""}>${de ? "Keine passenden Beiträge." : "No matching posts."}</p>
      <div class="bl-tl">${rows}</div>
    </div>
  </div>`;
}

const copyLink = (de, url) => `<button type="button" class="tbtn" data-copy="${esc(url)}" aria-label="${de ? "Link kopieren" : "Copy link"}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M7 6l3-3a3.5 3.5 0 0 1 5 5l-3 3m-1 1-3 3a3.5 3.5 0 0 1-5-5l3-3m0 6 6-6"/></svg><span>${de ? "Link kopieren" : "Copy link"}</span></button>`;
const writingLink = (de, path) => copyLink(de, "https://nwebnotfound.dev/" + (de ? "de" : "en") + "/writing/" + path);

// ---------------- Blog post (reader) ----------------
/** post: { slug, category, tags[], title, summary, html, toc[], published_at, body_len, has_en, lang },
 *  rx: { heart, star, sun, mine: Set }, nav: { older, newer, related: [{ slug, title, summary, category, cover, published_at, body_len }] } */
export function blogPost(lang, post, rx = {}, { signedIn = false, older = null, newer = null, related = [], preview = false, previewToken = "" } = {}) {
  const de = lang !== "en";
  const url = `https://nwebnotfound.dev/${post.lang === "en" ? "en" : "de"}/blog/${encodeURIComponent(post.slug)}`;
  const previewSuffix = preview && previewToken ? "?preview=" + encodeURIComponent(previewToken) : "";
  const other = post.has_en ? `<a class="tbtn" href="${post.lang === "en" ? "/de/blog/" + post.slug : "/en/blog/" + post.slug}${previewSuffix}" hreflang="${post.lang === "en" ? "de" : "en"}">${post.lang === "en" ? "DE" : "EN"}</a>` : "";
  const toc = post.toc.length > 1 ? `<details class="toc" open><summary>${de ? "Inhalt" : "Contents"}</summary><ol>${post.toc.filter((h) => h.level === 2).map((h, n) => `<li><a href="#${h.id}" data-jump="${h.id}"${n === 0 ? ' class="on"' : ""}>${esc(h.text)}</a></li>`).join("")}</ol>${signedIn ? `<p class="saved">${ic("book", 12)} ${de ? "Lesefortschritt gespeichert" : "Reading progress saved"}</p>` : ""}</details>` : "";
  const kinds = [["heart", de ? "Mag ich" : "Like"], ["star", de ? "Gelernt" : "Learned"], ["sun", de ? "Gute Laune" : "Made my day"]];
  const mine = rx.mine || new Set();
  const react = `<footer class="react"><p>${de ? "Hat dir der Beitrag gefallen?" : "Did you like the post?"}</p><div class="rx" role="group" aria-label="${de ? "Reaktionen" : "Reactions"}" data-rx="${esc(post.slug)}">${kinds.map(([k, l]) => `<button type="button" data-react="${k}" aria-pressed="${mine.has(k)}">${ic(k, 18)}<span>${l}</span><em>${Number(rx[k]) || 0}</em></button>`).join("")}</div>
<p class="rxn">${de ? "Reaktionen ohne Kommentare. Antworten gern im" : "Reactions, no comments. Replies welcome in the"} <a class="lnk" href="${href(lang, "/chirp")}?tab=guestbook" data-open="chirp">${de ? "Gästebuch" : "guestbook"}</a>.${signedIn ? "" : ` <small>${de ? "Zum Reagieren mit Discord anmelden." : "Sign in with Discord to react."}</small>`}</p></footer>`;
  const pn = `<nav class="pn2" aria-label="${de ? "Weitere Beiträge" : "More posts"}">${older ? `<a href="${href(lang, "/blog/" + older.slug)}" data-prev><small>‹ ${de ? "Älter" : "Older"}</small>${esc(older.title)}</a>` : ""}${newer ? `<a href="${href(lang, "/blog/" + newer.slug)}" data-next><small>${de ? "Neuer" : "Newer"} ›</small>${esc(newer.title)}</a>` : ""}</nav>`;
  // The author box only states what the site shows elsewhere: who wrote it and where to find more.
  const author = `<aside class="bl-author" aria-label="${de ? "Über den Autor" : "About the author"}">${ic("cat", 40, "ic dav")}<div><p><b>${de ? "Geschrieben von Nils" : "Written by Nils"}</b></p><p class="bl-author-links"><a href="${href(lang, "/about")}" data-open="about">${de ? "Über mich" : "About me"}</a><a href="${href(lang, "/chirp")}/@blog" data-open="chirp">${de ? "Blog in Chirp" : "Blog on Chirp"}</a><a href="${FEED_URL.blog(lang)}" data-sub="blog">RSS</a></p></div></aside>`;
  const rel = related.length ? `<section class="bl-rel" aria-labelledby="rel-${esc(post.slug)}"><h2 id="rel-${esc(post.slug)}">${de ? "Mehr zum Lesen" : "Read next"}</h2><ul>${related.map((r) => `<li><a href="${href(lang, "/blog/" + esc(r.slug))}"><span class="bthumb">${thumbOf(r)}</span><span><b>${esc(r.title)}</b><small>${r.published_at ? postDate(r, lang) + " · " : ""}${minutes(r.body_len)} ${de ? "Min." : "min"}</small></span></a></li>`).join("")}</ul></section>` : "";
  const back = href(lang, "/blog");
  const cat = post.category && post.category !== "notizen" ? catName(post.category, lang) : "";
  // The head of a post looks like a Chirp post: the cat, Nils with the official mark, @blog, the day and the reading time.
  const by = `<div class="bl-by"><span class="ch-av" aria-hidden="true">${ic("cat", 32)}</span><p class="ch-by">${nilsName(de)}<span class="ch-hd">@blog</span><span class="bl-when">${post.published_at ? `<time datetime="${new Date(post.published_at).toISOString().slice(0, 10)}">${dateLong(post.published_at, lang)}</time> · ` : ""}${readTime(post, de)}</span></p></div>`;
  const tags = post.tags.length ? `<p class="bl-tags">${post.tags.map((t) => preview ? `<span>#${esc(t)}</span>` : `<a href="${back}?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join("")}</p>` : "";
  return `<div class="rd blt" data-read="${esc(post.slug)}"><div class="rbar"><a class="tbtn" data-blog-back href="${back}" data-open="blog">‹ ${de ? "Alle Beiträge" : "All posts"}</a><span class="sp"></span>
<button type="button" class="tbtn" data-fs="-1" aria-label="${de ? "Schrift kleiner" : "Smaller text"}">A−</button><button type="button" class="tbtn" data-fs="1" aria-label="${de ? "Schrift größer" : "Larger text"}">A+</button>${other}${preview ? "" : copyLink(de, url)}</div>
<div class="prog" aria-hidden="true"><i></i></div><div class="rscroll"><div class="rgrid">${toc}
<article class="post" lang="${post.lang}">${preview ? `<p class="draftpill" role="status">${de ? "Entwurf · nur mit Link sichtbar" : "Draft · visible with the link only"}</p>` : ""}<p class="crumb2"><a href="${back}">Blog</a>${cat ? ` › <a href="${back}?topic=${esc(post.category)}">${esc(cat)}</a>` : ""}</p>${by}<h1>${esc(post.title)}</h1>${tags}
${blogCover(post, preview ? previewToken : "")}${post.summary ? `<p class="lead">${esc(post.summary)}</p>` : ""}<div class="pbody">${post.html}</div>
${preview ? "" : author}${preview ? "" : react}${preview || !(older || newer) ? "" : pn}${preview ? "" : rel}</article></div></div></div>`;
}

/**
 * A published post as an article document (/blog/<slug> for readers, see blogDocument in nwebos.js): one article with h1,
 * byline, time, cover, lede and body, then tags, the neighbours and the way to all posts. No reader chrome, reactions
 * or progress: those are the desktop window (`blogPost`).
 */
export function blogArticle(lang, post, { older = null, newer = null } = {}) {
  const de = lang !== "en", tl = post.text_lang || post.lang;
  const when = post.published_at ? `<time datetime="${new Date(post.published_at).toISOString()}">${dateLong(post.published_at, lang)}</time>` : "";
  const cat = post.category && post.category !== "notizen" ? `<span class="cp-type">${esc(catName(post.category, lang))}</span>` : "";
  const meta = [`<span class="byline author"><a rel="author" href="${href(lang, "/about")}">Nils</a></span>`, when, cat, `${minutes(post.body_len)} ${de ? "Min. Lesezeit" : "min read"}`].filter(Boolean).join(" · ");
  const c = post.cover;
  const cover = c?.key ? `<figure class="cp-fig"><img src="${esc(blogCoverPath(post))}" width="${Number(c.width)}" height="${Number(c.height)}" alt="${esc(c.alt)}" decoding="async"></figure>` : "";
  const nav = (p, cls, label) => p ? `<a class="${cls}" href="${href(lang, "/blog/" + p.slug)}"><small>${label}</small>${esc(p.title)}</a>` : "";
  const pn = older || newer ? `<nav class="cp-pn" aria-label="${de ? "Weitere Beiträge" : "More posts"}">${nav(older, "prev", "‹ " + (de ? "Älter" : "Older"))}${nav(newer, "next", (de ? "Neuer" : "Newer") + " ›")}</nav>` : "";
  return `<div class="cpost"><article class="cp-art" aria-labelledby="cp-title" lang="${tl}">
<header class="cp-head"><h1 id="cp-title">${esc(post.title)}</h1>
<p class="cp-meta"><span class="cp-av" aria-hidden="true">${ic("cat", 32)}</span><span>${meta}</span></p></header>
<div class="cp-text">${cover}${post.summary ? `<p class="cp-lede">${esc(post.summary)}</p>` : ""}<div class="cp-body">${post.html}</div></div>
${post.tags.length ? `<p class="cp-tags">${post.tags.map((t) => "#" + esc(t)).join(" ")}</p>` : ""}
${pn}<p class="cp-more"><a href="${href(lang, "/blog")}">${de ? "Alle Beiträge" : "All posts"} ›</a></p>
</article></div>`;
}

// ---------------- Changelog ----------------
// Site entries: the merged main-site PRs (real), newest first. Server entries come from the mc changelog.
const SITE_LOG = [
  ["2026-11-07", "blog", "Blog mit Editor", "Blog with an editor", "Beiträge entstehen jetzt im Editor auf der Website, mit Vorschau, Autosave, Suche und RSS.", "Posts are now written in the editor on the website, with preview, autosave, search and RSS."],
  ["2026-11-07", "website", "Saubere Links pro Sprache", "Clean links per language", "Jeder Blog-Beitrag hat eine feste Adresse auf Deutsch und auf Englisch.", "Every blog post has a fixed address in German and in English."],
  ["2026-11-07", "website", "NwebOS-Desktop", "NwebOS desktop", "Die Hauptseite als kleines Betriebssystem: Fenster, Taskleiste, Startmenü.", "The main site as a tiny operating system: windows, taskbar, start menu."],
  ["2026-11-06", "website", "Neue Startseite", "New home page", "Die Hauptseite stellt Nils und seine Projekte vor.", "The main site introduces Nils and his projects."],
  ["2026-11-06", "website", "Schnellere Website", "Faster website", "Styles, Skripte und Bilder werden besser zwischengespeichert.", "Styles, scripts and images are cached better."],
  ["2026-11-06", "website", "Eine Navigation für alles", "One navigation for everything", "Hauptseite und Server-Seite teilen sich dieselbe Leiste.", "The main site and the server site share the same bar."],
];
export const TN = { website: ["Website", "Website"], server: ["Server", "Server"], blog: ["Blog", "Blog"], music: ["Musik", "Music"], stories: ["Texte", "Writing"], pixelwall: ["Pixelwand", "Pixel Wall"], cardbound: ["Card Bound", "Card Bound"] };

/** Sources a visitor can follow into one feed: every source of the public timeline, in sorted order. Visitor posts (the guestbook) never enter a feed. */
export const FOLLOW_AREAS = Object.keys(TN).sort();
/**
 * The ?f= of the followed-sources feed: a comma list of areas. Returns the canonical (sorted, no repeats) list, or
 * null when nothing is named or a name is not a source. The canonical address is the only one the Worker serves,
 * so one selection is one cache entry.
 */
export function followParam(raw) {
  if (typeof raw !== "string" || !raw || raw.length > 120) return null;
  const parts = raw.split(",");
  if (!parts.every(a => FOLLOW_AREAS.includes(a))) return null;
  return FOLLOW_AREAS.filter(a => parts.includes(a));
}
export const TYPES = { new: ["Neu", "New"], improved: ["Verbessert", "Improved"], fixed: ["Behoben", "Fixed"] };

// ---------------- News articles (/chirp/post/<id>) ----------------
// One page per news entry, for RSS readers: a feed item links here instead of the whole timeline. Only the entry itself,
// never other posts, visitor posts or replies. Publications with a page of their own (blog, music, writing, Card Bound)
// keep linking there.
/** Who posts for each source (Chirp shows the same names). */
export const NEWS_SOURCE = { website: "NwebOS", server: ["Minecraft-Server", "Minecraft server"], pixelwall: ["Pixelwand", "Pixel Wall"], blog: "Blog", music: ["Musik", "Music"], stories: ["Texte", "Writing"], cardbound: "Card Bound" };
export const newsSource = (t, lang) => { const n = NEWS_SOURCE[t] ?? TN[t]?.[lang === "en" ? 1 : 0] ?? ""; return Array.isArray(n) ? n[lang === "en" ? 1 : 0] : n; };
/** The share picture of a source (public/design/share/<card>-<lang>.jpg, 1200 × 630). Card Bound brings its own covers. */
export const NEWS_CARD = { website: "chirp", server: "chirp", pixelwall: "chirp", blog: "blog", music: "music", stories: "writing" };
/** The day-and-title slug an entry without a permanent ID is known by (its feed GUID is "changelog:" + this). */
export const newsSlug = (iso, title) => iso + "-" + String(title).toLowerCase().replace(/[^a-z0-9äöüß]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
/** The article address of an entry: its permanent ID (release-980), else its slug (the Minecraft changelog mirror). */
export const newsArticleId = (e) => e.id || newsSlug(e.iso, e.title);
export const newsArticlePath = (lang, id) => (lang === "en" ? "/en" : "") + "/chirp/post/" + encodeURIComponent(id);
/** Paragraphs of a plain release text: one per line, empty lines dropped. */
const paras = (text) => String(text || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
/** A short plain excerpt for a feed reader's grey line: at most `max` characters, cut at a word. */
export function newsExcerpt(text, max = 240) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1), at = cut.lastIndexOf(" ");
  return (at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.–-]+$/, "") + "…";
}
const PR_RE = /^https:\/\/github\.com\/NwebNotFound\/NwebNotFoundDOTDev\/pull\/(\d+)$/i;

/**
 * The entry an article address names, from the same public timeline as Chirp and the feeds (changelogDays), or null.
 * Returns { e } for an entry of this language, { other } with the address in this language when the slug belongs to the
 * other language (entries without a permanent ID are named by their translated title), or null.
 */
export function newsArticle(lang, today, rows, extra, id) {
  const find = (l) => { const { groups } = changelogDays(l, today, rows, extra);
    const all = []; for (const iso of [...groups.keys()].sort().reverse()) for (const e of groups.get(iso)) all.push({ iso, ...e });
    return all; };
  const here = find(lang), hit = here.find((e) => newsArticleId(e) === id);
  if (hit) return { e: hit };
  if (!/^\d{4}-\d\d-\d\d-/.test(id)) return null;
  // A slug from the other language: the same day, source and position among that day's entries without an ID.
  const there = find(lang === "en" ? "de" : "en"), was = there.find((e) => !e.id && newsArticleId(e) === id);
  if (!was) return null;
  const peers = (list) => list.filter((e) => !e.id && e.iso === was.iso && e.t === was.t);
  const same = peers(here)[peers(there).indexOf(was)];
  return same ? { other: newsArticlePath(lang, newsArticleId(same)) } : null;
}

// The story of one entry, as a feed reader and a reader view expect an article: a lede, what happened and when, and what
// the source is. Release notes only store a title and one subline (the PR's "## Changelog" block), so everything here
// comes from real fields (type, source, day, pull request) and from the site's own descriptions of each source
// (the Projects folder and the share cards). Nothing is made up. Facts and source share one paragraph: reader views
// (Readability's isProbablyReaderable, Safari) look for paragraphs of some length, not many short lines.
/** A subline as a sentence: a lower-case first word gets a capital, a missing full stop is added. "iOS", "npm" … stay. */
export function sentence(s) {
  let t = String(s || "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (/^[a-zäöüß]+(?=[\s,;:]|$)/.test(t) && !/^(?:npm|iOS|iPhone|iPad)\b/.test(t)) t = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?…:)"“”’»]$/.test(t) ? t : t + ".";
}
const dayLong = (iso, lang) => { const [y, m, d] = iso.split("-").map(Number); const mo = MONTHS_LONG[lang === "en" ? "en" : "de"][m - 1];
  return lang === "en" ? `${d} ${mo} ${y}` : `${d}. ${mo} ${y}`; };
const KIND = { new: ["Eine neue Funktion", "A new feature"], improved: ["Eine Verbesserung", "An improvement"], fixed: ["Eine Fehlerbehebung", "A fix"] };
const PLACE = { website: ["für NwebOS", "for NwebOS"], server: ["für den Minecraft-Server", "for the Minecraft server"], pixelwall: ["für die Pixelwand", "for the Pixel Wall"],
  blog: ["für den Blog", "for the blog"], music: ["für die Musik-App", "for the Music app"], stories: ["für die Texte", "for Writing"] };
/** What each source is, in Nils' words (src/nwebos.js PROJ, src/share.js). */
export const NEWS_ABOUT = {
  website: ["NwebOS ist mein Zuhause im Netz: ein Desktop mit Gästebuch, Blog, Musik und kleinen Spielen, zweisprachig und selbst gebaut auf Cloudflare Workers.",
    "NwebOS is my home on the web: a desktop with a guestbook, a blog, music and small games, in two languages and built by me on Cloudflare Workers."],
  server: ["Der Minecraft-Server ist ein kleiner Vanilla+-Server für Freunde mit eigener Economy, Markt und Wiki, zu Hause auf mc.nwebnotfound.dev.",
    "The Minecraft server is a small Vanilla+ server for friends with its own economy, market and wiki, at home on mc.nwebnotfound.dev."],
  pixelwall: ["Die Pixelwand ist eine gemeinsame Leinwand auf NwebOS, auf der jeder ein paar Pixel setzt.", "The Pixel Wall is a shared canvas on NwebOS where everyone sets a few pixels."],
  blog: ["Im Blog schreibe ich darüber, was ich baue, was schiefging und was ich dabei gelernt habe.", "In the blog I write about what I build, what went wrong and what I learned."],
  music: ["In der Musik-App hörst du meine Tracks und Loops, lädst freie Stems herunter oder baust im Browser deinen eigenen Beat.",
    "In the Music app you can listen to my tracks and loops, download free stems or make your own beat in the browser."],
  stories: ["Unter Texte stehen meine Geschichten, Kapitel für Kapitel.", "Writing holds my stories, chapter by chapter."],
};
/**
 * { lede: [sentences], facts, about, pr: { url, n } | null } of one release note (an entry without a page of its own).
 * lede: the subline, one sentence per line of text. facts: type, source and day, and the pull request when there is one.
 */
export function newsStory(lang, e) {
  const de = lang !== "en", L = de ? 0 : 1;
  const m = PR_RE.exec(e.pr || ""), pr = m ? { url: e.pr, n: m[1] } : null;
  const lede = paras(e.text).map(sentence);
  const kind = Object.hasOwn(KIND, e.type) ? KIND[e.type][L] : de ? "Eine Änderung" : "A change";
  let facts = `${kind} ${PLACE[e.t]?.[L] || ""}`.trim() + (e.iso ? `, ${de ? "veröffentlicht am" : "released on"} ${dayLong(e.iso, lang)}.` : ".");
  if (pr) facts += de ? ` Den Code dazu findest du in Pull Request #${pr.n} im öffentlichen Repository NwebNotFoundDOTDev auf GitHub.`
    : ` The code is in pull request #${pr.n} in the public NwebNotFoundDOTDev repository on GitHub.`;
  else if (e.mirror) facts += de ? " Sie steht auch im Changelog auf mc.nwebnotfound.dev." : " It is also listed in the changelog on mc.nwebnotfound.dev.";
  return { lede, facts, about: NEWS_ABOUT[e.t]?.[L] || "", pr };
}
/** The facts paragraph as HTML (escaped by `x`), the pull request number linked. */
export const factsHtml = (s, x) => { const t = x(s.facts); return s.pr ? t.replace(`#${s.pr.n}`, `<a href="${x(s.pr.url)}">#${s.pr.n}</a>`) : t; };
/** A clean one-line summary for a reader's grey line and og:description: the lede, else the facts. */
export const newsSummary = (lang, e, max = 240) => { const s = newsStory(lang, e); return newsExcerpt(s.lede.join(" ") || s.facts, max); };
/** The Chirp profile of a source (/chirp/@nwebos …): the byline's link. */
const SOURCE_HANDLE = { website: "nwebos", server: "minecraft", pixelwall: "pixelwall", blog: "blog", music: "music", stories: "writing" };
export const newsAuthorPath = (lang, t) => SOURCE_HANDLE[t] ? `${lang === "en" ? "/en" : ""}/chirp/@${SOURCE_HANDLE[t]}` : "";

/**
 * One news entry as an article (/chirp/post/<id>): byline, title, the source's picture, lede, facts, what the source is,
 * the PR and the ways back. Plain document markup (one article, h1, time, p), so a reader view extracts it whole.
 */
export function newsPost(lang, e) {
  const de = lang !== "en", L = de ? 0 : 1, card = NEWS_CARD[e.t], base = lang === "en" ? "/en" : "";
  const s = newsStory(lang, e), who = newsSource(e.t, lang);
  const day = e.iso ? `<time datetime="${esc(e.iso)}">${dateLong(Date.parse(e.iso + "T12:00:00Z"), lang)}</time>` : "";
  const type = Object.hasOwn(TYPES, e.type) ? `<span class="cp-type">${TYPES[e.type][L]}</span>` : "";
  const author = SOURCE_HANDLE[e.t] ? `<a rel="author" href="${newsAuthorPath(lang, e.t)}">${esc(who)}</a>` : esc(who);
  const meta = [`<span class="byline author">${author}</span>`, day, type].filter(Boolean).join(" · ");
  const chirpLink = `${base}/chirp?post=${encodeURIComponent(newsArticleId(e))}`;
  const alt = card ? `${SHARE_HEAD[card]?.[L] || ""}` : "";
  return `<div class="cpost"><article class="cp-art" aria-labelledby="cp-title">
<header class="cp-head"><h1 id="cp-title">${esc(e.title)}</h1>
<p class="cp-meta"><span class="cp-av" aria-hidden="true">${ic(SOURCE_ICON[e.t] || "chirp", 32)}</span><span>${meta}</span></p></header>
<div class="cp-text">${card ? `<figure class="cp-fig"><img src="/design/share/${card}-${lang}.jpg?v=${AV}" width="1200" height="630" alt="${esc(alt)}" decoding="async"></figure>` : ""}
${s.lede.map((p, i) => `<p${i ? "" : ' class="cp-lede"'}>${esc(p)}</p>`).join("")}
<p class="cp-ctx">${factsHtml(s, esc)}${s.about ? " " + esc(s.about) : ""}</p></div>
${s.pr ? `<p class="cp-pr"><a href="${esc(s.pr.url)}" target="_blank" rel="noopener noreferrer">${de ? "Änderung auf GitHub" : "Change on GitHub"}: #${s.pr.n} ↗︎</a></p>` : ""}
<p class="cp-more"><a href="${esc(chirpLink)}">${de ? "Mehr in Chirp" : "More in Chirp"} ›</a></p>
</article></div>`;
}
const SOURCE_ICON = { website: "cat", server: "terminal", pixelwall: "soon", blog: "blog", music: "music", stories: "writing" };
/** The picture's alt text: the heading drawn on the share card. */
const SHARE_HEAD = { chirp: ["Chirp: Neuigkeiten von der Seite", "Chirp: news from the site"], blog: ["Blog", "Blog"], music: ["Musik", "Music"], writing: ["Texte", "Writing"] };
export function changelogDays(lang, today, rows = null, extra = []) {
  const de = lang !== "en";
  const groups = new Map();
  // one row per change: the mc changelog repeats some website changes of the same day (Design QA #115)
  const key = (x) => String(x).toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
  const add = (iso, t, title, text, more = {}) => {
    if (!Object.hasOwn(TN, t)) return;
    if (!groups.has(iso)) groups.set(iso, []);
    const g = groups.get(iso);
    // Distinct releases may share a title. The legacy Minecraft mirror
    // has no ID, so only it and the fallback log need title matching.
    if (g.some(x => more.id ? x.id === more.id : key(x.title) === key(title))) return;
    g.push({ t, title, text, ...more });
  };
  // Only the public catalog supplies links. A draft never gets copied into the release table.
  for (const e of extra) {
    if (isCardBoundPost(e)) {
      add(e.day, e.area, e.title, e.text, { id:e.id, href:e.href, published_at:e.published_at, game:true, ...(e.cover ? { cover:e.cover } : {}) });
    } else if (e.area !== "cardbound" && /^\/(?:en\/)?(?:blog\/|writing\/|music\?)/.test(e.href)) {
      add(e.day, e.area, e.title, e.text, { id:e.id, href:e.href, published_at:e.published_at, type:"new",
        ...(e.summary ? { summary:e.summary } : {}), ...(e.photo ? { photo:e.photo } : {}) });
    }
  }
  if (rows) for (const r of rows) {
    // When the title is translated, do not mix in a German subline.
    add(r.day, r.area, de ? r.title_de : r.title_en || r.title_de,
      de ? r.text_de : r.title_en ? r.text_en || "" : r.text_de, {
        pr: r.pr_url, id: Number.isSafeInteger(r.id) ? "release-" + r.id : null,
        type: r.change_type, legacy: r.change_type === null,
      });
  }
  else for (const [iso, t, tde, ten, xde, xen] of SITE_LOG) add(iso, t, de ? tde : ten, de ? xde : xen);
  for (const e of latestEntries(24, undefined, lang, { isoDates: true })) {
    if (!e.date) continue;
    add(e.date, /\b(?:website|webseite)\b/i.test(e.title + " " + e.sub) ? "website" : "server", e.title, e.sub, { mirror: true });
  }
  return { groups };
}
export function changelog(lang, today = new Date(), rows = null, extra = []) {
  const de = lang !== "en";
  const { groups } = changelogDays(lang, today, rows, extra);
  const todayIso = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(today);
  // Keep the entire published timeline addressable, including dates linked from the feed.
  const days = [...groups.keys()].sort().reverse();
  const fmt = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
  const counts = { "": 0 };
  for (const group of groups.values()) for (const x of group) {
    counts[""]++;
    counts[x.t] = (counts[x.t] || 0) + 1;
  }
  const filter = t => {
    const label = t ? TN[t][de ? 0 : 1] : de ? "Alle" : "All";
    return `<button type="button"${t ? "" : ' class="on"'} aria-pressed="${!t}" data-clf="${t}" data-count="${counts[t] || 0}" title="${label} (${counts[t] || 0})">${label}</button>`;
  };
  const extras = ["cardbound", "music", "stories", "pixelwall"].filter(t => counts[t]);
  const extraFilters = extras.length < 2 ? extras.map(filter).join("") :
    `<details class="cl-more"><summary data-label="${de ? "Mehr" : "More"}">${de ? "Mehr" : "More"}</summary><div>${extras.map(filter).join("")}</div></details>`;
  const item = x => {
    const title = x.href ? `<a href="${esc(x.href)}">${esc(x.title)}</a>` : esc(x.title);
    const number = /^https:\/\/github\.com\/NwebNotFound\/NwebNotFoundDOTDev\/pull\/(\d+)$/i.exec(x.pr || "");
    const link = number ? ` <a class="release-link" href="${esc(x.pr)}" target="_blank" rel="noopener noreferrer" aria-label="GitHub #${number[1]}">#${number[1]} ↗︎</a>` : "";
    const type = Object.hasOwn(TYPES, x.type) ? `<strong class="cl-type">${TYPES[x.type][de ? 0 : 1]}</strong>` : "";
    const detail = type || x.text ? `<p>${type}${type && x.text ? " " : ""}${esc(x.text || "")}</p>` : "";
    return `<li data-t="${x.t}"${x.game ? ' lang="en"' : ""}${x.id ? ` data-entry="${esc(x.id)}"` : ""}><span class="ctag t-${x.t}">${TN[x.t][de ? 0 : 1]}</span><b>${title}${link}</b>${detail}</li>`;
  };
  return `<div class="cl2"><header class="clh">${ic("changelog", 40)}<div><b>${de ? "Neu auf NwebOS" : "New on NwebOS"}</b><small>${de ? "Stand" : "Last updated"} ${days[0] ? fmt(days[0]) : ""}<span class="cl-count"></span></small></div>
<a class="cl-game-feed" data-sub="cardbound" href="${CARD_BOUND_FEED}" aria-label="${de ? "Nur Card Bound per RSS abonnieren" : "Subscribe to Card Bound only via RSS"}">${RSSI}Card Bound RSS</a></header>
<div>${subb("changelog", lang)}</div>
<div class="seg clf" role="group" aria-label="${de ? "Kategorien" : "Categories"}">${["", "website", "server", "blog"].map(filter).join("")}${extraFilters}</div>
<ol class="tl">${days.map((iso) => `<li><h3 id="${esc(iso)}"><time datetime="${esc(iso)}">${fmt(iso)}</time>${iso === todayIso ? ` <i class="today">${de ? "heute" : "today"}</i>` : ""}</h3><ul>${groups.get(iso).map(item).join("")}</ul></li>`).join("")}</ol>
<p class="cl-empty" role="status" data-message="${de ? "Keine Einträge in dieser Kategorie." : "No entries in this category."}"></p>
<p class="hint">${de ? "Alle Beiträge findest du bei" : "Browse all updates from"} <a href="https://cardbound.nwebnotfound.dev/updates">Card Bound</a> ${de ? "und auf" : "and"} <a href="https://mc.nwebnotfound.dev/changelog">mc.nwebnotfound.dev</a>.</p></div>`;
}

// A14: the changelog as RSS (/changelog/feed.xml, /en/changelog/feed.xml): the same rows as the window, newest 30.
// topic: "" (everything), a key of NEWS_TOPICS (one source) or an array of areas (a visitor's followed sources,
// /chirp/feed.xml?f=). format: "rss" or "atom" (the followed-sources feed has both). Every variant walks the same rows
// with the same identifiers, so an entry has the same GUID in each of them.
const FEED_EPOCH = "2026-01-01T00:00:00Z";
export function changelogFeed(lang, today = new Date(), rows = null, extra = [], topic = "", format = "rss") {
  const follow = Array.isArray(topic) ? topic : null;
  const only = !follow && Object.hasOwn(NEWS_TOPICS, topic) ? NEWS_TOPICS[topic] : null;
  const keep = follow ? new Set(follow) : only ? new Set([only.area]) : null;
  const de = lang !== "en", L = de ? 0 : 1, { groups } = changelogDays(lang, today, rows, extra), SITE = "https://nwebnotfound.dev", page = SITE + (de ? "" : "/en") + "/changelog";
  const atom = format === "atom";
  const x = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
  const items = [];
  for (const iso of [...groups.keys()].sort().reverse()) for (const e of groups.get(iso)) items.push({ iso, ...e });
  const title = x(follow ? (de ? "Dein Feed: " : "Your feed: ") + follow.map(a => TN[a][L]).join(", ") : only ? only.title[L] : de ? "Neuigkeiten" : "What's new").replace("&apos;", "'");
  const link = follow ? `${SITE}${de ? "" : "/en"}/chirp` : only ? `${SITE}${de ? "" : "/en"}/chirp?area=${only.area}` : page;
  const about = follow ? (de ? "Neues aus den Quellen, denen du in Chirp folgst: " : "New things from the sources you follow in Chirp: ") + follow.map(a => TN[a][L]).join(", ") + "."
    : only ? only.about[L] : de ? "Neues von NwebOS, Card Bound und dem Minecraft-Server." : "Updates from NwebOS, Card Bound and the Minecraft server.";
  const self = SITE + (follow ? FEED_URL.follow(lang, follow, atom) : only ? FEED_URL.topic(lang, topic) : FEED_URL.changelog(lang));
  const icon = SITE + "/design/desktop/cat-180.png";
  const seen = new Set();
  const entries = [];
  // A filtered feed walks the whole timeline, so an entry has the same GUID here as in the combined feed.
  for (const e of keep ? items : items.slice(0, 30)) {
    // Keep pre-upgrade subscribers' identifiers. Resolve old title collisions
    // without re-announcing the entire feed, even when titles exceed 60 chars.
    const slug = newsSlug(e.iso, e.title);
    let id = e.id && !e.legacy ? e.id : slug;
    if (seen.has(id)) id = e.id || slug + "-" + seen.size;
    seen.add(id);
    if (keep && !keep.has(e.t)) continue;
    if (entries.length >= 30) break;
    // Publications open their own page (blog post, track, chapter, Card Bound article). Release notes open their own
    // article (/chirp/post/<id>): one entry, readable in a reader's article view, never the whole timeline.
    // GUIDs and dates do not depend on the link.
    const url = e.game ? e.href : e.href ? SITE + e.href : SITE + newsArticlePath(lang, newsArticleId(e));
    const card = NEWS_CARD[e.t];
    // Card Bound covers are pixel art (96 × 80, shown three times as large); their size in bytes is unknown here, so no enclosure.
    const image = e.cover ? { url: e.cover, type: "image/png", width: 288, height: 240, native: false }
      : card ? { url: `${SITE}/design/share/${card}-${lang}.jpg`, type: "image/jpeg", width: 1200, height: 630, length: SHARE_BYTES[`${card}-${lang}`],
        alt: SHARE_HEAD[card]?.[L] || "" } : null;
    entries.push({ e, url, image, guid: e.game ? id : "changelog:" + id, date: new Date(e.published_at || e.iso + "T12:00:00Z") });
  }
  // What a reader shows, like any news site's item: a clean summary sentence (description / summary) and the article
  // itself (content): the picture first, then real paragraphs, and the way to the page. Release notes carry the same
  // story as their article page (newsStory); publications carry their own summary or opening and a link to the page.
  // Plain text and our own fixed markup only; titles stay as they were.
  const by = (e) => newsSource(e.t, lang);
  const excerpt = (e) => e.href ? newsExcerpt(e.summary || e.text) || by(e) : newsSummary(lang, e) || by(e);
  const P = (s) => s ? `<p>${x(s)}</p>` : "";
  const A = (href, label) => `<a href="${x(href)}">${x(label)}</a>`;
  const PUBLISHED = { blog: ["Ein neuer Blogbeitrag von Nils, veröffentlicht am", "A new blog post by Nils, published on"],
    music: ["Neu in der Musik-App, veröffentlicht am", "New in the Music app, published on"], stories: ["Neu bei den Texten, veröffentlicht am", "New in Writing, published on"] };
  const READ = { blog: ["Beitrag lesen", "Read the post"], music: ["In der Musik-App anhören", "Listen in the Music app"], stories: ["Weiterlesen", "Keep reading"] };
  const body = ({ e, url, image }) => {
    const pic = e.photo ? { ...e.photo, url: SITE + e.photo.path } : image;
    const hero = pic ? `<figure><img src="${x(pic.url)}" width="${pic.width}" height="${pic.height}" alt="${x(pic.alt || "")}"></figure>` : "";
    if (e.game) return hero + paras(e.text).map(P).join("") + `<p>${A(url, de ? "Auf Card Bound weiterlesen" : "Read on Card Bound")}</p>`;
    if (e.href) return hero + P(e.summary) + `<p><em>${x(e.text)}</em></p>` + P(PUBLISHED[e.t] && e.iso ? `${PUBLISHED[e.t][L]} ${dayLong(e.iso, lang)}.` : "") + P(NEWS_ABOUT[e.t]?.[L])
      + `<p>${A(url, READ[e.t] ? READ[e.t][L] : de ? "Weiterlesen" : "Read more")}</p>`;
    const s = newsStory(lang, e);
    return hero + s.lede.map(P).join("") + `<p>${factsHtml(s, x)}${s.about ? " " + x(s.about) : ""}</p>`
      + `<p>${A(url, de ? "Auf nwebnotfound.dev lesen" : "Read on nwebnotfound.dev")}`
      + (s.pr ? ` · ${A(s.pr.url, `${de ? "Änderung auf GitHub" : "Change on GitHub"}: #${s.pr.n}`)}` : "")
      + ` · ${A(`${SITE}${de ? "" : "/en"}/chirp?post=${encodeURIComponent(newsArticleId(e))}`, de ? "Mehr in Chirp" : "More in Chirp")}</p>`;
  };
  const media = (image) => { if (!image) return ""; const size = image.native === false ? "" : ` width="${image.width}" height="${image.height}"`;
    return `<media:content url="${x(image.url)}" medium="image" type="${image.type}"${size}/><media:thumbnail url="${x(image.url)}"${size}/>`; };
  if (atom) {
    const stamp = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
    const out = ['<?xml version="1.0" encoding="utf-8"?>', `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xml:lang="${de ? "de" : "en"}">`,
      `<title>${title} – NwebNotFound</title>`, `<subtitle>${x(about)}</subtitle>`, `<id>${x(self)}</id>`,
      `<link rel="alternate" type="text/html" href="${x(link)}"/>`, `<link rel="self" type="application/atom+xml" href="${x(self)}"/>`,
      `<icon>${icon}</icon>`, `<logo>${icon}</logo>`,
      `<updated>${entries.length ? stamp(new Date(Math.max(...entries.map(n => n.date.getTime())))) : FEED_EPOCH}</updated>`];
    for (const n of entries) {
      const { e, url, guid, date, image } = n;
      // An Atom id is an IRI; the RSS GUID is it when it has a scheme (changelog:…), and gets a urn: prefix otherwise.
      out.push("<entry>", `<title>${x(e.title)}</title>`, `<link rel="alternate" type="text/html" href="${x(url)}"/>`,
        `<id>${x(/^[a-z][a-z0-9+.-]*:/i.test(guid) ? guid : "urn:nwebnotfound:" + guid)}</id>`, `<published>${stamp(date)}</published>`, `<updated>${stamp(date)}</updated>`,
        `<author><name>${x(by(e))}</name></author>`,
        `<summary type="text">${x(excerpt(e))}</summary>`, `<content type="html">${x(body(n))}</content>`,
        ...(image?.length ? [`<link rel="enclosure" type="${image.type}" length="${image.length}" href="${x(image.url)}"/>`] : []),
        ...(image ? [media(image)] : []), `<category term="${x(TN[e.t][L])}"/>`, "</entry>");
    }
    out.push("</feed>");
    return out.join("\n") + "\n";
  }
  const out = ['<?xml version="1.0" encoding="utf-8"?>', '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">', "<channel>",
    `<title>${title} – NwebNotFound</title>`, `<link>${x(link)}</link>`, `<description>${x(about)}</description>`, `<language>${de ? "de" : "en"}</language>`,
    `<image><url>${icon}</url><title>${title} – NwebNotFound</title><link>${x(link)}</link></image>`,
    `<atom:link href="${x(self)}" rel="self" type="application/rss+xml"/>`];
  for (const n of entries) {
    const { e, url, guid, date, image } = n;
    out.push("<item>", `<title>${x(e.title)}</title>`, `<link>${x(url)}</link>`, `<guid isPermaLink="false">${x(guid)}</guid>`,
      `<pubDate>${date.toUTCString()}</pubDate>`, `<dc:creator>${x(by(e))}</dc:creator>`, `<description>${x(excerpt(e))}</description>`,
      `<content:encoded>${x(body(n))}</content:encoded>`,
      ...(image?.length ? [`<enclosure url="${x(image.url)}" length="${image.length}" type="${image.type}"/>`] : []),
      ...(image ? [media(image)] : []), `<category>${TN[e.t][L]}</category>`, "</item>");
  }
  out.push("</channel>", "</rss>");
  return out.join("\n") + "\n";
}

// ---------------- Music ----------------
/** Control icons (pixel, currentColor; i-c-* in nwebos-icons.svg). */
export const ic2 = (k) => `<svg class="ic2" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="/design/nwebos-icons.svg?v=${AV}#i-c-${k}"/></svg>`;
function loopLibrary(lang, loops) {
  const de = lang !== "en";
  const any = de ? "Alle" : "All";
  const chips = (name, label, entries) => `<div class="studio-chips" role="group" aria-label="${label}" data-filter="${name}">
  ${[["", any], ...entries].map(([value, text]) => `<button type="button" class="studio-chip" data-value="${esc(value)}" aria-pressed="${!value}">${esc(text)}</button>`).join("")}</div>`;
  const options = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, lang)).map((value) => [value, value]);
  const facet = (name, label, values) => `<details class="studio-facet"><summary>${label}</summary>${chips(name, label, options(values))}</details>`;
  const preview = (cls, label) => `<button type="button" class="xpbtn studio-preview ${cls}" aria-label="${esc(label)}" aria-pressed="false" hidden>${ic2("play")}${ic2("pause")}</button>`;
  return `<section class="studio-library">
<div class="studio-main">
<div class="studio-filters" hidden>
  <input type="search" aria-label="${de ? "Loops suchen" : "Search loops"}" placeholder="${de ? "Titel, Tag, Tonart …" : "Title, tag, key …"}">
  <div class="studio-tempo"><strong>BPM</strong>${chips("bpm", "BPM", [["1", "< 90"], ["2", "90–119"], ["3", "120–139"], ["4", "140+"]])}</div>
  ${facet("key", de ? "Tonart" : "Key", loops.map((loop) => loop.key))}
  ${facet("tag", "Tags", loops.flatMap((loop) => loop.tags))}
</div>
<div class="studio-results">
  <h3>${de ? "Loop-Bibliothek" : "Loop library"}</h3>
  <p class="studio-no-results" role="status" hidden>${de ? "Keine Loops für diese Filter." : "No loops match these filters."}</p>
  <ul>${loops.map(({ id, title, bpm, key, tags }) => `<li data-loop="${id}" data-bpm="${bpm}" data-key="${esc(key)}">
  ${preview("studio-card-play", (de ? "Vorschau: " : "Preview: ") + title)}
  <div class="studio-details"><strong>${esc(title)}</strong><span class="studio-meta">${bpm ? `<span class="studio-bpm">${bpm} BPM</span>` : ""}${key ? `<span class="studio-key">${esc(key)}</span>` : ""}<span class="studio-bars" hidden></span>${tags.map((tag) => `<span data-tag="${esc(tag)}">#${esc(tag)}</span>`).join("")}</span></div>
  <div class="studio-wave" aria-hidden="true" hidden></div>
  <div class="studio-error" hidden><p role="status"></p><button type="button" class="xpbtn studio-retry">${de ? "Nochmal" : "Retry"}</button></div>
</li>`).join("")}</ul>
  <p class="studio-status" role="status"></p>
</div>
</div>
<div class="studio-transport" role="group" aria-label="${de ? "Wiedergabe" : "Playback"}" hidden>
  <button type="button" class="xpbtn studio-restart" aria-label="${de ? "Zum Anfang" : "Restart preview"}">${ic2("prev")}</button>
  ${preview("studio-transport-play", de ? "Vorschau abspielen oder pausieren" : "Play or pause preview")}
  <div class="studio-now"><strong></strong><span class="studio-clock"></span>
    <progress max="1" value="0" aria-label="${de ? "Position der Vorschau" : "Preview position"}"></progress>
  </div>
</div>
</section>`;
}

export function music(lang, { loops = [], items = [], unavailable = false, owner = false } = {}) {
  const de = lang !== "en";
  if (loops.length && !items.length) return loopLibrary(lang, loops);
  const title = de ? "Musikbibliothek" : "Music Library";
  const error = de ? "Die Bibliothek konnte nicht geladen werden." : "The library could not be loaded.";
  const empty = de ? "Noch keine Tracks oder Loops von mir. Bis dahin gehört die Drum Machine dir." : "I haven’t released any tracks or loops yet. The drum machine is yours to play.";
  const upload = owner ? `<a class="xpbtn go" href="${href(lang, "/admin/studio")}">${ic("admin", 16)}${de ? "Studio öffnen" : "Open Studio"}</a>` : "";
  const routes = ["track", "loop"].map(type => {
    const rows = items.filter(item => item.kind === type);
    return rows.length ? `<h2>${type === "track" ? "Tracks" : "Loops"}</h2><ul>${rows.map(item =>
      `<li><a href="${href(lang, "/music")}?${type}=${encodeURIComponent(item.id)}"
        data-release="${esc(item.id)}">${esc(item.title)}</a> · <a href="/api/studio/${esc(item.id)}/0">${de ? "Anhören" : "Listen"}</a></li>`).join("")}</ul>` : "";
  }).join("");
  return `<div class="ml" data-library="${esc(JSON.stringify(items))}"${unavailable ? " data-offline" : ""}>
    <section class="mp music-folder">
      <header>${ic("music", 36)}<h1>${title}</h1>${upload}</header>
      ${routes || `<p class="empty" role="status">${unavailable ? error : empty}</p>`}
      ${!routes ? `<a class="xpbtn" href="${href(lang, "/portfolio")}" data-open="portfolio">${ic("portfolio", 16)}${de ? "Projekte öffnen" : "Browse projects"}</a>` : ""}
    </section>
  </div>`;
}

// ---------------- Writing library + chapter ----------------
/** series: [{ slug, title, chapters: [{ n, title, slug }] }] from src/content.js (published stories) */
/** One filter for the Texte window (Planner 08.11.): f.series = a series slug (that series, no short texts), f.tag = a
 *  tag (chapters and short texts carrying it). Old shared links /writing/series/<s> and /writing?tag=<t> land here. */
export function filterTexte(series, shorts, f = {}) {
  const has = (it) => Array.isArray(it && it.tags) && it.tags.includes(f.tag);
  if (f.series) { series = series.filter((s) => s.slug === f.series); shorts = []; }
  if (f.tag) { series = series.map((s) => ({ ...s, chapters: s.chapters.filter((c) => has(c.item)) })).filter((s) => s.chapters.length); shorts = shorts.filter(has); }
  return { series, shorts };
}
export function writing(lang, allSeries = [], allShorts = [], f = {}) {
  const de = lang !== "en";
  const { series, shorts } = filterTexte(allSeries.filter(s => s.chapters.length), allShorts, f);
  const fs = f.series && allSeries.find((x) => x.slug === f.series);
  const chip = f.series || f.tag ? `<p class="fchip" role="status"><span>${f.series ? `${de ? "Serie" : "Series"}: ${esc(fs ? fs.title : f.series)}` : `#${esc(f.tag)}`}</span><a href="${href(lang, "/writing")}" data-fresh aria-label="${de ? "Filter entfernen" : "Clear filter"}">×</a></p>` : "";
  const books = series.map(s => {
    const link = chapter => href(lang, `/writing/${s.slug}/${chapter.n}`);
    const first = s.chapters[0];
    const start = f.tag ? (de ? `Kapitel ${first.n} lesen` : `Read chapter ${first.n}`) : (de ? "Von vorn lesen" : "Start reading");
    const rows = s.chapters.map(c => `<li><a href="${link(c)}"><span class="n">${c.n}</span><b>${esc(c.title)}</b></a></li>`).join("");
    return `<section class="book-entry" aria-label="${esc(s.title)}">
      <header class="libh"><div class="bkc" aria-hidden="true"></div><div>
        <small>${de ? "Roman" : "Novel"}</small><h2>${esc(s.title)}</h2>
        <p class="btns"><a class="xpbtn go" href="${link(first)}">${start}</a></p>
      </div></header>
      <h3>${de ? "Kapitel" : "Chapters"}</h3><ol class="chs">${rows}</ol>
    </section>`;
  }).join("");
  const sh = shorts.length ? `<h3>${de ? "Kurztexte" : "Short texts"}</h3><ul class="dash">${shorts.map((x) => `<li><a href="${href(lang, "/writing/" + x.slug)}"><b>${esc(x.title)}</b></a></li>`).join("")}</ul>` : "";
  const none = f.tag && !series.length && !shorts.length ? `<p class="empty">${de ? "Nichts mit diesem Stichwort." : "Nothing with this tag."}</p>` : "";
  if (!f.tag && !f.series && !series.length && !shorts.length) return `<div class="lib lib-empty">
    <header><h1>${de ? "Mein Roman" : "My novel"}</h1></header>
    <p>${de ? "Noch ist kein Kapitel öffentlich. Geschichten, die ich hier veröffentliche, erscheinen auch im RSS-Feed." : "No chapters are public yet. Stories I publish here will also appear in the RSS feed."}</p>
    ${subb("writing", lang)}</div>`;
  return `<div class="lib"><div>${subb("writing", lang)}</div>${chip}${none}${books}${sh}</div>`;
}
/* A text from Texte that is not a chapter (/writing/<slug>): the chapter reader without series navigation. item: the
   content index entry ({ title, date, lang, archived, readingMinutes, tags }). Written in another language than the
   window: a note says so. */
export function text(lang, item, html) {
  const de = lang !== "en", other = item.lang && item.lang !== lang;
  return `<div class="rd rbook"><div class="rbar"><a class="tbtn" href="${href(lang, "/writing")}" data-open="writing">‹ ${de ? "Bibliothek" : "Library"}</a><span class="rtitle">${esc(item.title)}</span><span class="sp"></span>
<button type="button" class="tbtn" data-fs="-1" aria-label="${de ? "Schrift kleiner" : "Smaller text"}">A−</button><button type="button" class="tbtn" data-fs="1" aria-label="${de ? "Schrift größer" : "Larger text"}">A+</button>${item.slug ? writingLink(de, encodeURIComponent(item.slug)) : ""}</div>
<div class="prog" aria-hidden="true"><i></i></div><div class="rscroll"><article class="page"${item.lang ? ` lang="${esc(item.lang)}"` : ""}><p class="kap">${item.date ? `<time datetime="${esc(item.date)}">${esc(item.date.split("-").reverse().join("."))}</time> · ` : ""}${Number(item.readingMinutes) || 1} ${de ? "Min. Lesezeit" : "min read"}</p><h1>${esc(item.title)}</h1>
${item.archived ? `<p class="arch" role="note">${de ? "Dieser Text wurde archiviert. Er bleibt über den direkten Link lesbar, wird aber nicht mehr in der Übersicht geführt." : "This text has been archived. It stays readable through the direct link but is no longer listed."}</p>` : ""}${other ? `<p class="arch" role="note" lang="${lang}">${de ? (item.lang === "en" ? "Original auf Englisch." : "Original in einer anderen Sprache.") : item.lang === "de" ? "Original in German." : "Original in another language."}</p>` : ""}<div class="drop">${html}</div></article></div></div>`;
}

/* x (from the old chapter page, now that it is gone): { archived, epub, seriesEpub } — download + print + rights, and the
   archived note. An archived chapter is not exported. Print runs window.print() from nwebos-apps.js (no inline handler). */
export function chapter(lang, ser, item, html, prev, next, x = {}) {
  const de = lang !== "en";
  // An author may release chapter 7 first or take a chapter offline.
  const counted = ser.chapters.every((c, i) => c.n === i + 1);
  const total = counted ? (de ? " von " : " of ") + ser.chapters.length : "";
  const link = (c) => href(lang, `/writing/${ser.slug}/${c.n}`);
  return `<div class="rd rbook" data-read="writing:${esc(ser.slug)}:${item.chapter}"><div class="rbar"><a class="tbtn" href="${href(lang, "/writing")}" data-open="writing">‹ ${de ? "Bibliothek" : "Library"}</a><span class="rtitle">${esc(ser.title)} · ${de ? "Kapitel" : "Chapter"} ${item.chapter}${total}</span><span class="sp"></span>
<button type="button" class="tbtn" data-fs="-1" aria-label="${de ? "Schrift kleiner" : "Smaller text"}">A−</button><button type="button" class="tbtn" data-fs="1" aria-label="${de ? "Schrift größer" : "Larger text"}">A+</button><button type="button" class="tbtn" data-paper aria-pressed="false" aria-label="${de ? "Nachtpapier" : "Night paper"}">${ic("star", 14)}</button>${writingLink(de, encodeURIComponent(ser.slug) + "/" + item.chapter)}</div>
<div class="prog" aria-hidden="true"><i></i></div><div class="rscroll"><article class="page" lang="${x.itemLang === "de" || x.itemLang === "en" ? x.itemLang : lang}"><p class="kap">${de ? "Kapitel" : "Chapter"} ${item.chapter}</p><h1>${esc(item.title)}</h1>${x.itemLang && x.itemLang !== lang ? `<p class="arch" role="note">${de ? (x.itemLang === "en" ? "Original auf Englisch." : "Original in einer anderen Sprache.") : x.itemLang === "de" ? "Original in German." : "Original in another language."}</p>` : ""}${x.archived ? `<p class="arch" role="note">${de ? "Dieses Kapitel wurde archiviert. Es bleibt über den direkten Link lesbar, wird aber nicht mehr in der Übersicht geführt." : "This chapter has been archived. It stays readable through the direct link but is no longer listed."}</p>` : ""}<div class="drop">${html}</div>
${x.epub && !x.archived ? `<p class="rexpb"><button type="button" class="xpbtn" data-rexp aria-haspopup="dialog">${de ? "Herunterladen & drucken" : "Download & print"}</button></p><aside class="rexp" aria-label="${de ? "Herunterladen und drucken" : "Download and print"}"><a class="xpbtn" href="${esc(x.epub)}" download>${de ? "EPUB herunterladen" : "Download EPUB"}</a>${x.seriesEpub ? `<a class="xpbtn" href="${esc(x.seriesEpub)}" download>${de ? "Ganze Serie als EPUB" : "Whole series as EPUB"}</a>` : ""}<button type="button" class="xpbtn" data-print>${de ? "Als PDF drucken" : "Print as PDF"}</button>
<p class="hint">${de ? "Drucken öffnet den Druckdialog – dort „Als PDF speichern“ wählen." : "Print opens the print dialog – choose “Save as PDF” there."}</p><p class="rights">${de ? "© Nils, nur zum persönlichen Lesen." : "© Nils, personal reading only."}</p></aside>` : ""}
<nav class="pn2">${prev ? `<a href="${link(prev)}" data-prev><small>‹ ${de ? "Kapitel" : "Chapter"} ${prev.n}</small>${esc(prev.title)}</a>` : "<span></span>"}${next ? `<a href="${link(next)}" data-next><small>${de ? "Kapitel" : "Chapter"} ${next.n} ›</small>${esc(next.title)}</a>` : `<span><small>${de ? "Nächstes Kapitel" : "Next chapter"} ›</small>${de ? "in Arbeit" : "in progress"}</span>`}</nav></article></div></div>`;
}

// ---------------- Trash, 404, coming soon ----------------
const TRASH = [
  ["blog", "alte-startseite.html", "06.11.2026", "ersetzt durch NwebOS", "replaced by NwebOS",
    "Der Besucherzähler hing drei Jahre bei 67. Gib die Zahl mal in die Desktop-Suche ein.",
    "The visitor counter was stuck at 67 for three years. Try that number in desktop search."],
  ["about", "riesiges-minecraft-banner.png", "06.11.2026", "die Seite soll um Nils gehen", "the site should be about Nils",
    "Ich musste einen zweiten Monitor anschließen, um den rechten Rand zu finden.",
    "Had to plug in a second monitor to find the right edge."],
  ["writing", "lorem-ipsum.txt", "01.11.2026", "war nie echt", "was never real",
    "Mein Latein ist eingerostet. Aber „cat cake.txt“ klingt nach einem Terminal-Befehl.",
    "My Latin’s rusty, but “cat cake.txt” sounds like a Terminal command."],
  ["music", "loop-final-final-2.flp", "21.10.2026", "„final“ war gelogen", "“final” was a lie",
    "Im Outro hört man das Radio aus dem Papierkorb. Mein Terminal empfängt es mit „tune 104.7“.",
    "You can hear the bin’s radio in the outro. Type “tune 104.7” in Terminal to listen."]
];
export function trash(lang) {
  const de = lang !== "en";
  return `<div class="explorer trw"><aside class="tasks"><div class="tp"><b>${de ? "Papierkorb-Aufgaben" : "Recycle bin tasks"}</b><button type="button" class="lnk" data-trash-empty>${ic("trash")}${de ? "Papierkorb leeren" : "Empty the recycle bin"}</button></div>
<div class="tp"><b>Details</b><span data-trash-count>${TRASH.length} ${de ? "Objekte" : "items"}</span></div></aside><div class="trm"><table class="xtbl trt"><thead><tr><th>Name</th><th>${de ? "Gelöscht am" : "Deleted on"}</th><th>${de ? "Grund" : "Reason"}</th></tr></thead><tbody>
${TRASH.map(([k, n, d, gde, gen, noteDE, noteEN]) => `<tr><td><button type="button" data-trash-file="${esc(de ? noteDE : noteEN)}" aria-pressed="false">${ic(k)}${esc(n)}</button></td><td>${d}</td><td>${esc(de ? gde : gen)}</td></tr>`).join("")}</tbody></table>
<div class="trnote"><b>${de ? "Notiz von Nils" : "Note from Nils"}</b><span role="status">${de ? "Wähle eine Datei aus, um die Notiz zu lesen." : "Select a file to read its note."}</span></div>
<div class="tempty" tabindex="-1" hidden>${ic("cat", 48)}<p><b>${de ? "Der Papierkorb ist leer." : "The recycle bin is empty."}</b><br>${de ? "Sauber. Fast zu sauber." : "Clean. Almost too clean."}</p></div>
<div class="trq" hidden role="alertdialog" aria-label="${de ? "Papierkorb leeren" : "Empty the recycle bin"}">${ic("warn", 32)}<p>${de ? `Alle ${TRASH.length} Beispieldateien bis zum nächsten Öffnen ausblenden?` : `Hide all ${TRASH.length} sample files until you reopen the bin?`}</p><p class="btns"><button type="button" class="xpbtn go" data-trash-yes>${de ? "Ja" : "Yes"}</button><button type="button" class="xpbtn" data-trash-no>${de ? "Nein" : "No"}</button></p></div></div></div>`;
}
export function notfound(lang, path) {
  const de = lang !== "en";
  return `<div class="nf">${ic("warn", 48)}<div><b>${de ? "Diese Seite gibt es nicht." : "This page doesn't exist."}</b><p><code>nwebnotfound.dev${esc(path)}</code> ${de ? "wurde nicht gefunden. Passt ja irgendwie zum Namen." : "was not found. Fitting, given the name."}</p>
<p>${de ? "Vielleicht meintest du:" : "Maybe you meant:"}</p><ul class="sug"><li><a href="${href(lang, "/blog")}" data-open="blog">${ic("blog", 16)} Blog</a></li><li><a href="${href(lang, "/portfolio")}" data-open="portfolio">${ic("portfolio", 16)} ${de ? "Projekte" : "Projects"}</a></li><li><a href="${href(lang, "/chirp")}?tab=guestbook" data-open="chirp">${ic("guestbook", 16)} ${de ? "Gästebuch" : "Guestbook"}</a></li></ul>
<p class="btns"><a class="xpbtn go" href="${href(lang, "/")}" data-close>${de ? "Zum Desktop" : "To the desktop"}</a><button type="button" class="xpbtn" data-focus-search>${de ? "Suchen …" : "Search …"}</button></p><p class="hint">${de ? "Fehler 404" : "Error 404"}</p></div></div>`;
}
export function soon(lang) {
  const de = lang !== "en";
  return `<div class="nf soonw">${ic("soon", 48)}<div><b>${de ? "Pixelwand kommt bald." : "The pixel wall is coming soon."}</b><p>${de ? "Eine gemeinsame Leinwand, auf der jeder ein paar Pixel setzt. Noch ist sie nur eine Idee." : "A shared canvas where everyone sets a few pixels. For now it's just an idea."}</p>
<div class="build" aria-label="${de ? "Fortschritt: Idee" : "Progress: idea"}"><i></i></div><p class="hint">${de ? "Status: Idee · steht auf der Liste in" : "Status: idea · on the list in"} <a class="lnk" href="${href(lang, "/portfolio")}" data-open="portfolio">${de ? "Projekte" : "Projects"}</a></p>
<p class="btns"><a class="xpbtn go" href="${href(lang, "/portfolio")}" data-open="portfolio">${de ? "Zu den Projekten" : "To the projects"}</a><button type="button" class="xpbtn" data-closewin>${de ? "Schließen" : "Close"}</button></p></div></div>`;
}

// ---------------- Mein Profil > Öffentlich: the public page's settings (src/public-profile.js, docs/public-profile.md) ----------------
const PUB_FRAMES = [["none", "Ohne", "None"], ["luna", "Luna", "Luna"], ["paper", "Polaroid", "Polaroid"], ["pixel", "Pixel", "Pixel"]];
const PUB_BACKS = [["meadow", "Wiese", "Meadow"], ["studio", "Studio", "Studio"], ["wall", "Desktop", "Desktop"], ["solid", "Blau", "Blue"]];
const PUB_SHOW = [
  ["projects", "Lieblingsprojekte", "Favourite projects", "bis zu drei, unten ausgewählt", "up to three, chosen below"],
  ["music", "Lieblingsmusik", "Favourite music", "bis zu drei Tracks oder Loops", "up to three tracks or loops"],
  ["badges", "Abzeichen", "Achievements", "die du schon hast", "the ones you have earned"],
  ["games", "Fünf und Pixelminen", "Five and Pixel Mines", "gespielt, gewonnen, Serie, Bestzeit", "played, won, streak, best time"],
  ["saved", "Gemerkte Chirp-Beiträge", "Saved Chirp posts", "Blog, Musik und Texte, die zehn neuesten · keine Gästebuch-Einträge · standardmäßig aus", "blog, music and writing, the ten newest · no guestbook entries · off by default"],
  ["cardbound", "Card Bound", "Card Bound", "ein Link zum Spiel oder zu deinem Card-Bound-Profil", "a link to the game or your Card Bound profile"],
];
const PUB_ERR = {
  handle: ["Die Adresse braucht 3 bis 24 Zeichen: a–z, 0–9, - und _, am Anfang und Ende ein Buchstabe oder eine Ziffer.", "The address needs 3 to 24 characters: a–z, 0–9, - and _, starting and ending with a letter or digit."],
  reserved: ["Diese Adresse ist reserviert. Nimm bitte eine andere.", "That address is reserved. Please pick another one."],
  taken: ["Diese Adresse hat schon jemand. Nimm bitte eine andere.", "Someone already has that address. Please pick another one."],
  favourites: ["Höchstens drei Favoriten pro Liste.", "At most three favourites per list."],
  cardbound: ["Das ist kein Card-Bound-Profillink. Kopiere ihn im Spiel unter Profil > Privatsphäre.", "That is not a Card Bound profile link. Copy it in the game under Profile > Privacy."],
  invalid: ["Das hat nicht geklappt. Lade das Profil neu und versuch es noch einmal.", "That didn’t work. Reload the profile and try again."],
  unavailable: ["Öffentliche Profile sind noch nicht eingerichtet.", "Public profiles are not set up yet."],
};
function publicTab(lang, d, avImg) {
  const de = lang !== "en", T = (a, b) => (de ? a : b), L = (a) => a[de ? 0 : 1];
  const pub = d.pub;
  if (!pub) return `<div class="p3-pubv"><p class="p3-mut">${L(PUB_ERR.unavailable)}</p></div>`;
  const set = pub.set, chk = (name, value, on, extra = "") => `<input type="checkbox" name="${name}" value="${esc(value)}"${on ? " checked" : ""}${extra}>`;
  const pagePath = (de ? "" : "/en") + "/u/" + set.handle;
  const note = d.pubNote === "saved" ? `<p class="p3-pubnote ok" role="status">${T("Gespeichert.", "Saved.")}</p>`
    : PUB_ERR[d.pubNote] ? `<p class="p3-pubnote err" role="alert">${L(PUB_ERR[d.pubNote])}</p>` : "";
  const fav = (name, items, chosen, label, empty) => items.length
    ? `<fieldset class="p3-fav" data-p3-fav><legend>${label}</legend>${items.map((x) => `<label>${chk(name, x.id, chosen.includes(x.id))}<span>${esc(x.t)}</span></label>`).join("")}</fieldset>`
    : `<p class="p3-mut">${label}: ${empty}</p>`;
  return `<form class="p3-pubv" method="post" action="/api/profile/public" data-p3-pub data-page="${esc(pagePath)}" novalidate>
<input type="hidden" name="lang" value="${de ? "de" : "en"}">${note}<p class="p3-pubnote" role="status" data-p3-pub-status hidden></p>
<div class="p3-grp"><h4>${T("Öffentliches Profil", "Public profile")}</h4><ul class="p3-list">
<li><label class="p3-row"><span class="ri">${PX(ART.lock, 24)}</span><span><b>${T("Profil öffentlich zeigen", "Show my profile publicly")}</b><small>${T("Aus: Die Adresse antwortet mit „nicht gefunden“.", "Off: the address answers “not found”.")}</small></span>${chk("public", "1", set.public, ' class="p3-cb" data-p3-pub-on')}</label></li>
<li><div class="p3-row p3-handle"><span class="ri">${ic("profile", 24)}</span><span><label for="p3-handle"><b>${T("Adresse", "Address")}</b></label><span class="p3-url"><span aria-hidden="true">nwebnotfound.dev/u/</span><input id="p3-handle" name="handle" value="${esc(set.handle)}" required minlength="3" maxlength="24" pattern="[a-z0-9][a-z0-9_\-]{1,22}[a-z0-9]" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="p3-handle-h"></span><small id="p3-handle-h">${T("3–24 Zeichen: a–z, 0–9, - und _", "3–24 characters: a–z, 0–9, - and _")}</small></span></div></li>
<li><label class="p3-row"><span class="ri">${ic("c-search", 24)}</span><span><b>${T("Suchmaschinen erlauben", "Allow search engines")}</b><small>${T("Aus: Die Seite bittet, nicht in Suchergebnissen zu erscheinen.", "Off: the page asks not to appear in search results.")}</small></span>${chk("idx", "1", set.idx, ' class="p3-cb"')}</label></li>
</ul></div>
<div class="p3-grp"><h4>${T("Was andere sehen", "What others see")}</h4><p class="p3-mut">${T("Immer zu sehen: dein Discord-Name, dein Profilbild und die Adresse. Nie zu sehen: Lesefortschritt, E-Mail, Discord-ID, Card-Bound-Decks und -Handkarten. Ausschalten und Löschen wirken nach spätestens zwei Minuten überall.", "Always shown: your Discord name, your picture and the address. Never shown: reading progress, email, Discord ID, Card Bound decks and hands. Switching off and deleting take effect everywhere within two minutes.")}</p><ul class="p3-list">
${PUB_SHOW.map(([k, dn, en, ds, es]) => `<li><label class="p3-row"><span><b>${de ? dn : en}</b><small>${de ? ds : es}</small></span>${chk("show", k, set.s[k] === 1, ' class="p3-cb"')}</label></li>`).join("")}
</ul></div>
<div class="p3-grp"><h4>${T("Aussehen", "Look")}</h4>
<fieldset class="p3-pick p3-frames"><legend>${T("Rahmen ums Profilbild", "Frame around your picture")}</legend>${PUB_FRAMES.map(([k, dn, en]) => `<label><input type="radio" name="frame" value="${k}"${set.frame === k ? " checked" : ""}><span class="p3-fr up-f-${k}">${avImg("p3-frav", 40)}</span><span>${de ? dn : en}</span></label>`).join("")}</fieldset>
<fieldset class="p3-pick p3-backs"><legend>${T("Hintergrund", "Background")}</legend>${PUB_BACKS.map(([k, dn, en]) => `<label><input type="radio" name="bg" value="${k}"${set.bg === k ? " checked" : ""}><span class="p3-bgs up-bg-${k}" aria-hidden="true"></span><span>${de ? dn : en}</span></label>`).join("")}</fieldset></div>
<div class="p3-grp"><h4>${T("Favoriten", "Favourites")}</h4>
${fav("fp", pub.projects.map((x) => ({ id: x.id, t: de ? x.de : x.en })), set.fp, T("Projekte (bis zu drei)", "Projects (up to three)"), T("noch keine öffentlichen Projekte", "no public projects yet"))}
${fav("fm", pub.music.map((x) => ({ id: x.id, t: x.title })), set.fm, T("Musik (bis zu drei)", "Music (up to three)"), T("noch keine Tracks", "no tracks yet"))}</div>
<div class="p3-grp"><h4>Card Bound</h4><div class="p3-row p3-cbl"><span><label for="p3-cbl"><b>${T("Dein Card-Bound-Profillink (freiwillig)", "Your Card Bound profile link (optional)")}</b></label><input id="p3-cbl" name="cb" type="url" inputmode="url" value="${set.cb ? `https://cardbound.nwebnotfound.dev/#profile/code/${esc(set.cb)}` : ""}" placeholder="https://cardbound.nwebnotfound.dev/#profile/code/…" aria-describedby="p3-cbl-h"><small id="p3-cbl-h">${T("Im Spiel unter Profil > Privatsphäre kopieren. Leer lassen, dann verlinkt die Seite nur das Spiel.", "Copy it in the game under Profile > Privacy. Leave it empty and the page only links to the game.")}</small></span></div></div>
<p class="p3-acts p3-pubacts"><button type="submit" class="xpbtn go">${T("Speichern", "Save")}</button><a class="xpbtn" href="${esc(pagePath)}" data-p3-pub-view target="_blank" rel="noopener"${set.public ? "" : " hidden"}>${T("Öffentliche Seite ansehen ↗︎", "View public page ↗︎")}</a><a class="xpbtn" href="${esc(pagePath)}?preview" data-p3-pub-prev target="_blank" rel="noopener"${set.public ? " hidden" : ""}>${T("Vorschau ↗︎", "Preview ↗︎")}</a><a class="xpbtn" href="${href(lang, "/chirp")}?tab=guestbook" data-open="chirp">${ic("guestbook", 16)}${T("Gästebuch", "Guestbook")}</a></p>
</form>`;
}

// ---------------- Profile (private) ----------------
// ---------------- Mein Profil v3 (mockups/nwebos/apps/profile-v3/notes.md) ----------------
const R3 = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
const PX = (r, n = 16) => `<svg viewBox="0 0 16 16" width="${n}" height="${n}" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${r}</svg>`;
const ART = {
  heart: R3(3, 3, 4, 2, "#e2483d") + R3(9, 3, 4, 2, "#e2483d") + R3(2, 5, 12, 3, "#e2483d") + R3(3, 8, 10, 2, "#e2483d") + R3(5, 10, 6, 2, "#e2483d") + R3(7, 12, 2, 1, "#e2483d") + R3(4, 4, 2, 1, "#fff"),
  book: R3(2, 3, 6, 10, "#1b2238") + R3(8, 3, 6, 10, "#1b2238") + R3(3, 4, 4, 8, "#fff") + R3(9, 4, 4, 8, "#fff") + R3(4, 6, 2, 1, "#7a5fd6") + R3(10, 6, 2, 1, "#7a5fd6") + R3(4, 8, 2, 1, "#7a5fd6") + R3(10, 8, 2, 1, "#7a5fd6"),
  five: R3(1, 4, 3, 3, "#2bb3a3") + R3(5, 4, 3, 3, "#2bb3a3") + R3(9, 4, 3, 3, "#f2a33a") + R3(13, 4, 2, 3, "#2bb3a3") + R3(1, 9, 3, 3, "#2bb3a3") + R3(5, 9, 3, 3, "#2bb3a3") + R3(9, 9, 3, 3, "#2bb3a3") + R3(13, 9, 2, 3, "#2bb3a3"),
  mine: R3(5, 4, 6, 8, "#1b2238") + R3(4, 5, 8, 6, "#1b2238") + R3(7, 2, 2, 12, "#1b2238") + R3(2, 7, 12, 2, "#1b2238") + R3(6, 6, 2, 2, "#fff"),
  pixel: R3(2, 2, 4, 4, "#ff7fb6") + R3(6, 2, 4, 4, "#7ad3ff") + R3(10, 2, 4, 4, "#ffd23f") + R3(2, 6, 4, 4, "#5fbf4f") + R3(6, 6, 4, 4, "#1b2238") + R3(10, 6, 4, 4, "#7a5fd6") + R3(2, 10, 4, 4, "#ffd23f") + R3(6, 10, 4, 4, "#ff8a6b") + R3(10, 10, 4, 4, "#7ad3ff"),
  note: R3(6, 2, 7, 2, "#1b2238") + R3(11, 2, 2, 8, "#1b2238") + R3(6, 2, 2, 10, "#1b2238") + R3(2, 10, 5, 4, "#1b2238") + R3(9, 8, 4, 4, "#1b2238"),
  sun: R3(5, 5, 6, 6, "#1b2238") + R3(6, 6, 4, 4, "#fff6dc") + R3(7, 1, 2, 2, "#1b2238") + R3(7, 13, 2, 2, "#1b2238") + R3(1, 7, 2, 2, "#1b2238") + R3(13, 7, 2, 2, "#1b2238"),
  lock: R3(5, 2, 6, 2, "#d9452f") + R3(4, 4, 2, 3, "#d9452f") + R3(10, 4, 2, 3, "#d9452f") + R3(3, 7, 10, 7, "#d9452f"),
  rss: R3(0, 0, 16, 16, "#f2a33a") + R3(3, 11, 2, 2, "#fff") + R3(3, 7, 2, 1, "#fff") + R3(5, 8, 2, 1, "#fff") + R3(7, 9, 1, 2, "#fff") + R3(8, 11, 1, 2, "#fff") + R3(3, 3, 3, 1, "#fff") + R3(6, 4, 2, 1, "#fff") + R3(8, 5, 2, 1, "#fff") + R3(10, 6, 1, 2, "#fff") + R3(11, 8, 1, 2, "#fff") + R3(12, 10, 1, 3, "#fff"),
  mc: R3(1, 1, 14, 5, "#5fbf4f") + R3(1, 6, 14, 9, "#8a5a2b") + R3(3, 8, 2, 2, "#6b4520") + R3(9, 10, 2, 2, "#6b4520") + R3(12, 7, 2, 2, "#6b4520") + R3(1, 5, 3, 2, "#5fbf4f") + R3(8, 5, 2, 2, "#5fbf4f"),
};
const DISCORD_W = '<svg viewBox="0 0 71 55" width="40" height="40" fill="#fff" aria-hidden="true" focusable="false"><path d="M60.1 4.9A58.5 58.5 0 0045.4.4a40 40 0 00-1.9 3.8 54 54 0 00-16.2 0A40 40 0 0025.4.4 58.4 58.4 0 0010.7 4.9C1.4 18.7-1.1 32.2.1 45.5a59 59 0 0018 9.1 43 43 0 003.8-6.2 38 38 0 01-6-2.9l1.5-1.1a42 42 0 0036 0l1.5 1.1a38 38 0 01-6 2.9 43 43 0 003.8 6.2 58.7 58.7 0 0018-9.1c1.5-15.4-2.5-28.8-10.6-40.6zM23.7 37.3c-3.5 0-6.4-3.2-6.4-7.2s2.8-7.2 6.4-7.2 6.5 3.3 6.4 7.2c0 4-2.8 7.2-6.4 7.2zm23.6 0c-3.5 0-6.4-3.2-6.4-7.2s2.8-7.2 6.4-7.2 6.5 3.3 6.4 7.2c0 4-2.8 7.2-6.4 7.2z"/></svg>';
// One catalog for Start, the guest and signed-in profile, and local notifications.
// The last column gives a clue in place of the exact trigger until discovery.
const BADGE_SET = [
  ["boot", "pc", "#aad5ff", ["Erster Start", "First Boot"], ["Eine App auf dem Desktop öffnen.", "Open a desktop app."]],
  ["manager", "windows", "#94c9ff", ["Fenstermanager", "Window Manager"], ["Bei zwei offenen Apps ein Fenster minimieren, vergrößern oder schließen.", "With two apps open, minimize, maximize or close a window."]],
  ["manual", "prompt", "#83e1c0", ["Handbuch gelesen", "Read the Manual"], ["Im Terminal die Hilfe aufrufen.", "Ask Terminal for help."]],
  ["leseratte", "book", "#b9a8ff", ["Leseratte", "Bookworm"], ["Einen Beitrag bis zum Ende lesen.", "Read a post to the end."]],
  ["gruss", "heart", "#ff9ec7", ["Erster Gruß", "First hello"], ["Mit Discord ins Gästebuch schreiben.", "Sign the guestbook with Discord."]],
  ["wordsmith", "five", "#ffd08d", ["Wortschmied", "Wordsmith"], ["Eine Runde Fünf lösen.", "Solve a round of Five."]],
  ["fuenf5", "cup", "#7fe0d3", ["Fünf am Stück", "Five in a row"], ["Fünf Runden in Folge lösen.", "Solve five rounds in a row."]],
  ["minen", "mine", "#ffd23f", ["Minenräumer", "Minesweeper"], ["Pixelminen gewinnen.", "Win a round of Pixel Mines."]],
  ["pixel", "pixel", "#7ad3ff", ["Pixelkünstler", "Pixel artist"], ["Zehn Pixel auf die Pixelwand setzen.", "Place ten pixels on the Pixel Wall."]],
  ["crate", "disc", "#f7b990", ["Plattenstöberer", "Crate Digger"], ["In Musik einen Loop anhören.", "Preview a loop in Music."]],
  ["ohrwurm", "note", "#ffe27a", ["Ohrwurm", "Earworm"], ["Einen Loop herunterladen.", "Download a loop."]],
  ["producer", "mixer", "#98d2ff", ["Produzent", "Producer"], ["Einen eigenen Beat exportieren.", "Export a beat you made."]],
  ["rabbit", "folder", "#ffdc8d", ["Kaninchenbau", "Rabbit Hole"], ["Sechs Ebenen tief im Infinite Folder.", "Six levels into Infinite Folder."], ["Im Archiv des Terminals führt ein Ordner immer weiter.", "One folder in the Terminal archive keeps going."]],
  ["cake", "cake", "#ffb5cd", ["Kuchenkontrolleur", "Cake Inspector"], ["cake.txt gelesen.", "Read cake.txt."], ["Im Terminal liegt ein verdächtiges Stück Kuchen.", "Inspect a suspicious dessert in Terminal."]],
  ["spin", "spin", "#aad5ff", ["Schleudergang", "Spin Cycle"], ["In der Suche eine Fassrolle ausgelöst.", "Sent Search into a barrel roll."], ["Was passiert, wenn man in der Suche eine Flugfigur eingibt?", "Search might know an aerobatic trick."]],
  ["rainbow", "cat", "#b6c1ff", ["Regenbogenspur", "Rainbow trail"], ["Im Terminal die fliegende Katze gerufen.", "Called the flying cat in Terminal."], ["Beim Leuchtturm wurde eine Katze gesichtet.", "A cat flew past the lighthouse."]],
  ["signal", "radio", "#81dfc7", ["Piratenfunk", "Pirate radio"], ["Radio 404 auf 104.7 empfangen.", "Picked up Radio 404 on 104.7."], ["Im Terminal liegen versteckte Notizen zum Empfang.", "Check the hidden notes in Terminal for a frequency."]],
  ["proof", "paper", "#f8dfa3", ["Beweisstück", "Exhibit P"], ["Den vermeintlichen Beweis für P = NP gelesen.", "Read the alleged proof of P = NP."], ["Jemand hat in den Terminal-Notizen ein Matheproblem gelöst. Angeblich.", "Someone solved a maths problem in the Terminal notes. Allegedly."]],
  ["hope", "calendar", "#ffc699", ["Endlose Wartezeit", "Still Waiting"], ["Im Archiv die Nachricht zu Half-Life 3 gelesen.", "Read the archive’s Half-Life 3 note."], ["Im Terminal-Archiv wartet eine Fortsetzung auf ihren großen Tag.", "A long-awaited sequel is hiding in the Terminal archive."]],
  ["nacht", "moon", "#9aa9ed", ["Nachteule", "Night owl"], ["Das Profil nachts im Nachtmodus geöffnet.", "Opened your profile at night in dark mode."], ["In Berlin ist es dunkel. Im Profil auch?", "It’s dark in Berlin. Is your profile dark too?"]],
];

export const badgeNames = (lang) => Object.fromEntries(BADGE_SET.map(([id,,, names]) => [id, names[lang === "en" ? 1 : 0]]));

// Original 16 × 16 pixel icons. Short single-colour paths keep the sheet light.
const shape = (d, fill = "#172546") => `<path fill="${fill}" d="${d}"/>`;
Object.assign(ART, {
  pc: shape("M1 1h14v11H9v1h3v2H4v-2h3v-1H1Z") + shape("M2 2h12v8H2Z", "#548adb") + shape("M3 9V8h2V7h5v1h3v1Z", "#b6f180") + shape("M4 4h3v1H4Z", "#fff"),
  windows: shape("M1 1h11v9H1Z") + shape("M2 4h9v5H2Z", "#fff") + shape("M4 5h11v9H4Z") + shape("M5 6h9v2H5Z", "#2774d8") + shape("M5 8h9v5H5Z", "#fff") + shape("M12 6h2v2h-2Z", "#d24427"),
  prompt: shape("M1 2h14v12H1Z") + shape("M2 3h12v2H2Z", "#6d9cd6") + shape("M3 6h2v1H3Zm2 1h1v1H5Zm1 1h1v1H6Zm-1 1h1v1H5Zm-2 1h2v1H3Zm5 0h4v1H8Z", "#f0ffd7"),
  cup: shape("M3 1h10v2h2v5h-2v1h-2v1H9v2h3v3H4v-3h3v-2H5V9H3V8H1V3h2Z") + shape("M4 2h8v5h-1v1h-1v1H6V8H5V7H4ZM2 4h1v3H2Zm11 0h1v3h-1ZM5 13h6v1H5Z", "#ffc12e") + shape("M5 3h2v4H6V6H5Z", "#fff9c1"),
  disc: shape("M5 1h6v1h2v1h1v2h1v6h-1v2h-1v1h-2v1H5v-1H3v-1H2v-2H1V5h1V3h1V2h2Z") + shape("M6 5h4v1h1v4h-1v1H6v-1H5V6h1Z", "#69dece") + shape("M7 7h2v2H7Z") + shape("M4 3h2v1H4ZM3 4h1v2H3Zm9 6h1v2h-1Zm-2 2h2v1h-2Z", "#b0c9df"),
  mixer: shape("M1 1h14v14H1Z") + shape("M3 3h2v10H3Zm4 0h2v10H7Zm4 0h2v10h-2Z", "#8ba6d7") + shape("M2 4h4v3H2Zm4 5h4v3H6Zm4-3h4v3h-4Z", "#ffbc42"),
  folder: shape("M1 2h6v2h8v10H1Z") + shape("M2 3h4v2h8v8H2Z", "#ffa72b") + shape("M2 6h12v6H2Z", "#ffe073") + shape("M2 6h12v1H2Z", "#fffbd0"),
  cake: shape("M2 6h5V3h2v3h5v7h1v1H1v-1h1Z") + shape("M3 7h10v6H3Z", "#923f35") + shape("M3 7h10v2H3Zm0 4h10v1H3Z", "#fffbe7") + shape("M7 2h2v2H7Zm1-1h1v1H8Z", "#ff7135"),
  spin: shape("M5 1h6v1h2V1h2v6H9V5h2V4H5v1H4v2H1V5h1V3h1V2h2ZM1 9h6v2H5v1h6v-1h1V9h3v2h-1v2h-1v1h-2v1H5v-1H3v1H1Z", "#1a559a"),
  cat: shape("M2 2h2v1h2v2h4V3h2V2h2v10h-2v2H4v-2H2Z") + shape("M3 7h10v5H3Zm2 5h6v1H5Z", "#fff7e2") + shape("M5 8h1v2H5Zm5 0h1v2h-1Z") + shape("M7 10h2v1H7Z", "#ec5d7b"),
  radio: shape("M11 1h2v1h-2ZM9 2h2v1H9ZM7 3h2v1H7ZM5 4h2v1H5ZM1 5h14v9H1Z") + shape("M2 6h12v2H2Z", "#fff6ac") + shape("M10 6h1v2h-1Z", "#fb4a19") + shape("M3 9h4v1H3Zm0 2h4v1H3Zm7-2h3v3h-3Z", "#acc1e6"),
  paper: shape("M2 1h9v2h2v2h1v10H2Z") + shape("M3 2h7v4h3v8H3Z", "#fff") + shape("M5 5h3v1H5Zm0 3h6v1H5Zm0 3h5v1H5Z", "#4a68af"),
  calendar: shape("M1 3h3V1h2v2h4V1h2v2h3v12H1Z") + shape("M2 4h12v2H2Z", "#e54a36") + shape("M2 6h12v8H2Z", "#fff") + shape("M6 7h4v6H6v-1h3v-1H7v-1h2V8H6Z"),
  moon: shape("M6 1h3v2H7v5h1v1h1v1h5v2h-2v2H5v-1H3v-2H2V5h1V3h1V2h2Z", "#fff3ac") + shape("M11 2h1v2h2v1h-2v2h-1V5H9V4h2Z", "#fff")
});
export const trophy = (size = 16) => PX(ART.cup, size);
/** The badge album for the public profile (src/public-profile.js): id, colour, name in `lang`, pixel art at `n` px. */
export const badgeArt = (lang) => BADGE_SET.map(([id, art, col, name]) => ({ id, col, name: name[lang === "en" ? 1 : 0], svg: (n = 34) => PX(ART[art], n) }));
const day = (ms, de) => { const d = new Date(Number(ms) || 0); return de ? `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.` : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }); };
const mmss = (s) => (s == null ? "–" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
const pctOf = (a, b) => (b ? Math.round((a / b) * 100) + " %" : "–");

/** d (signed in): { user: { name, username, avatar }, gbCount, entries: [{ message, created_at }], reads: [{ title, kind,
 *  pct, href }], link: { mc_name, verified, has_role } | null, prefs, games: { "mines:9x9": row, "five:de": row, … },
 *  badges: [{ badge, earned_at }], session: { created_at, expires_at } } — or null for guests. */
export function profile(lang, d) {
  const de = lang !== "en", L = (pair) => pair[de ? 0 : 1], T = (a, b) => (de ? a : b);
  const got = new Map((d?.badges || []).map((b) => [b.badge, b.earned_at]));
  const nGot = BADGE_SET.filter((b) => got.has(b[0])).length;
  const total = BADGE_SET.length;
  const badgeTab = ["badges", T("Abzeichen", "Achievements"), `${nGot}/${total}`];
  const nav = (tabs) => `<nav class="p3-tabs" role="tablist" aria-label="${T("Profil", "Profile")}">${tabs.map(([k, t, em], i) => `<button type="button" role="tab" data-pane="p3-${k}" aria-selected="${i === 0}"${i === 0 ? ' class="on"' : ""}>${t}${em ? `<em>${em}</em>` : ""}</button>`).join("")}</nav>`;
  const panel = (k, html, on) => `<section class="p3-pane" data-panel="p3-${k}" id="p3-${k}" role="tabpanel"${on ? "" : " hidden"}>${html}</section>`;
  const sticker = (b, small, streak = 0) => {
    const [id, art, col, name, cond, hint] = b, at = got.get(id);
    const icon = `<span class="st">${PX(ART[art], 34)}</span>`;
    if (small) return `<div class="p3-bdg" style="--c:${col}">${icon}<b>${L(name)}</b></div>`;
    const goal = id === "pixel" ? 10 : id === "fuenf5" ? 5 : 0;
    const value = id === "fuenf5" ? Math.min(streak, goal) : id === "pixel" ? Math.min(d?.pixelCount || 0, goal) : 0;
    const bar = goal && !at ? `<span class="p3-goal"><progress max="${goal}" value="${value}" aria-label="${L(name)}"></progress><small>${value} / ${goal}</small></span>` : "";
    const status = at ? T("Erhalten am ", "Earned ") + day(at, de) : T("Gesperrt", "Locked");
    return `<div class="p3-bdg${at ? "" : " lock"}" style="--c:${col}" data-badge="${id}"${at ? ` data-account-date="${Number(at)}"` : ""}>${icon}<div><b>${id === "nacht" && !at ? "???" : L(name)}</b><small data-task="${esc(L(cond))}">${L(at ? cond : hint || cond)}</small>${bar}<small class="p3-earned${at ? "" : " vh"}">${status}</small></div></div>`;
  };
  const album = (streak = 0) => `<header class="p3-album">${trophy(34)}<div><h3>${T("Abzeichen", "Achievements")} <span class="p3-cnt">${nGot} / ${total}</span></h3>
  <progress max="${total}" value="${nGot}" aria-label="${T("Abzeichen", "Achievements")}"></progress></div></header>
  <p class="p3-mut" data-badge-note>${d ? T("Lokale Abzeichen bleiben in diesem Browser. Konto-Abzeichen sind auf allen Geräten verfügbar.", "Local badges stay in this browser. Account badges sync across devices.") : T("Als Gast sammelst du Abzeichen in diesem Browser.", "Guest achievements are saved in this browser.")}</p>
  <div class="p3-badges">${BADGE_SET.map((b) => sticker(b, false, streak)).join("")}</div>`;
  if (!d) {
    const login = `<div class="p3-out"><span class="big">${DISCORD_W}</span><h2>${T("Dein Profil", "Your profile")}</h2><p>${T("Mit Discord kannst du deinen Fortschritt auf anderen Geräten fortsetzen.", "Sign in with Discord to pick up where you left off on another device.")}</p>
<ul><li>${ic("writing", 22)}${T("Lesefortschritt", "Reading progress")}</li><li>${ic("five", 22)}${T("Spielrekorde", "Game records")}</li><li>${trophy(22)}${T("Konto-Abzeichen aus Spielen und Gästebuch", "Game and guestbook badges")}</li><li>${ic("guestbook", 22)}${T("Dein Gästebuch-Eintrag", "Your guestbook entry")}</li></ul>
<a class="xpbtn discord" href="/auth/discord/login?next=${encodeURIComponent(href(lang, "/profile"))}">${T("Mit Discord anmelden", "Sign in with Discord")}</a><p class="small">${T("Discord teilt deine ID, deinen Namen und dein Profilbild. Deine E-Mail bleibt privat.", "Discord shares your ID, name and profile picture. Your email stays private.")}</p></div>`;
    return `<div class="pf p3" data-p3 data-guest>${nav([["over", T("Profil", "Profile")], badgeTab])}${panel("over", login, 1)}${panel("badges", album())}</div>`;
  }
  const av = /^https:\/\//.test(d.user.avatar || "") ? d.user.avatar : "";
  const avImg = (cls, n) => (av ? `<img class="${cls}" src="${esc(av)}" width="${n}" height="${n}" alt="">` : ic("cat", n, "ic " + cls));
  const games = d.games || {}, mines = games["mines:9x9"] || null;
  const fv = ["five:de", "five:en"].map((k) => games[k]).filter(Boolean);
  const five = fv.length ? fv.reduce((a, r) => ({ played: a.played + r.played, won: a.won + r.won, streak: Math.max(a.streak, r.streak), best_streak: Math.max(a.best_streak, r.best_streak), dist: [0, 1, 2, 3, 4, 5].map((i) => (a.dist[i] || 0) + ((r.dist || [])[i] || 0)) }), { played: 0, won: 0, streak: 0, best_streak: 0, dist: [0, 0, 0, 0, 0, 0] }) : null;
  const readDone = (d.reads || []).filter((r) => r.pct >= 100).length;
  const fd = d.fiveDaily || { current: 0, best: 0, today: false, remind: 0 };
  const newest = [...BADGE_SET].filter((b) => got.has(b[0])).sort((a, b) => got.get(b[0]) - got.get(a[0])).slice(0, 3);
  // Fünf can update the open and cached profile counters without replacing a tab. The header and the overview show the
  // day streak (word of the day solved in a row, data-five-daily); the endless streak stays in the Games tab.
  const fvStat = (key, n) => `<span data-five-stat="${key}">${n}</span>`;
  const stat = (n, label) => `<span class="p3-stat"><b>${n}</b>${label}</span>`;
  const badgeStat = stat(`<span data-badge-count>${nGot}</span> / ${total}`, T("Abzeichen", "badges"));
  const head = `<header class="p3-hd">
    <div class="tagst p3-tag">${avImg("dav", 44)}
      <div><b dir="auto">${esc(d.user.name)}</b><span class="p3-priv">${PX(ART.lock, 14)}${T("Nur für dich sichtbar", "Only visible to you")}</span></div>
    </div>
    <div class="p3-facts">${stat(d.gbCount, d.gbCount === 1 ? T("Gruß", "hello") : T("Grüße", "hellos"))}${stat(readDone, T("Texte gelesen", "texts read"))}${badgeStat}${stat(`<span data-five-daily="current">${fd.current}</span>`, T("Tage-Serie", "Day streak"))}</div>
  </header>`;
  const tabBar = nav([["over", T("Übersicht", "Overview")], ["games", T("Spiele", "Games")], badgeTab, ["pub", T("Öffentlich", "Public")], ["set", T("Einstellungen", "Settings")]]);
  const r0 = (d.reads || [])[0];   /* the last post or chapter (newest first) */
  const readCard = r0 ? `<a class="p3-row p3-read" href="${esc(r0.href)}">${ic("blog", 28)}<span><b>${esc(r0.title)}</b><small>${esc(r0.kind)} · ${r0.pct} % ${T("gelesen", "read")}</small><span class="bar" style="--p:${Math.max(0, Math.min(100, r0.pct))}%"></span></span><em>›</em></a>`
    : `<div class="p3-empty">${PX(ART.book, 40)}${T("Noch nichts angefangen.", "Nothing started yet.")}<a class="xpbtn" href="${href(lang, "/blog")}" data-open="blog">${T("Zum Blog", "Go to the blog")}</a></div>`;
  const e = (d.entries || [])[0];
  const gbCard = e ? `<div class="p3-paper paper"><span class="stamp">${esc(de ? String(e.created_at).slice(0, 10).split("-").reverse().join(".") : new Date(String(e.created_at).slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }))}</span><p>${esc(e.message)}</p><small>– ${esc(d.user.name)}</small></div>`
    : `<div class="p3-empty">${PX(ART.heart, 40)}${T("Du hast noch nicht ins Gästebuch geschrieben.", "You haven’t signed the guestbook yet.")}<a class="xpbtn" href="${href(lang, "/chirp")}?tab=guestbook" data-open="chirp">${T("Gästebuch öffnen", "Open the guestbook")}</a></div>`;
  const link = d.link && d.link.verified ? d.link : null;
  const mcCard = link ? `<div class="p3-row">${'<span class="p3-ok">✓</span>'}<span><b>${esc(link.mc_name)}</b><small>${T("verknüpft · Rang, Stats und VIP-Welten auf mc.nwebnotfound.dev", "linked · rank, stats and VIP worlds on mc.nwebnotfound.dev")}</small></span><a class="xpbtn" href="https://mc.nwebnotfound.dev/profile" rel="noopener">${T("Öffnen ↗︎", "Open ↗︎")}</a></div>`
    : `<p class="p3-mut">${T("Noch nicht verknüpft. Auf dem Server <b>/link</b> eingeben, dann im Discord bestätigen.", "Not linked yet. Type <b>/link</b> on the server, then confirm in Discord.")}</p><a class="xpbtn" href="https://mc.nwebnotfound.dev/profile" rel="noopener">${T("Verknüpfen auf mc ↗︎", "Link on mc ↗︎")}</a>`;
  const over = `<div class="p3-grid"><section class="p3-card"><h3>${ic("blog", 22)}${T("Weiterlesen", "Continue reading")}</h3>${readCard}</section>
<section class="p3-card"><h3>${ic("guestbook", 22)}${T("Dein Gästebuch-Eintrag", "Your guestbook entry")}${e ? `<a href="${href(lang, "/chirp")}?tab=guestbook" data-open="chirp">${T("öffnen", "open")}</a>` : ""}</h3>${gbCard}</section>
<section class="p3-card"><h3>${PX(ART.five, 22)}${T("Spiele", "Games")}<a href="#p3-games" data-p3-tab="games">${T("alle Werte", "all stats")}</a></h3><div class="p3-mini"><div><b>${mmss(mines ? mines.best : null)}</b><small>${T("Pixelminen-Bestzeit", "Pixel Mines best")}</small></div><div><b data-five-daily="current">${fd.current}</b><small>${T("Tage-Serie", "Day streak")}</small></div><div><b data-five-stat="rate">${five ? pctOf(five.won, five.played) : "–"}</b><small>${T("Fünf gewonnen", "Five won")}</small></div></div></section>
<section class="p3-card"><h3>${trophy(22)}${T("Abzeichen", "Achievements")} <span class="p3-cnt">${nGot} / ${BADGE_SET.length}</span><a href="#p3-badges" data-p3-tab="badges">${T("alle ansehen", "see all")}</a></h3><div class="p3-strip">${newest.length ? newest.map((b) => sticker(b, 1)).join("") : `<p class="p3-mut">${T("Noch keine – schau mal in den Abzeichen-Tab.", "None yet – have a look at the badges tab.")}</p>`}</div></section>
<section class="p3-card wide"><h3>${PX(ART.mc, 22)}Minecraft</h3>${mcCard}</section></div>`;
  const dist = five ? five.dist : [0, 0, 0, 0, 0, 0], dmax = Math.max(1, ...dist), dtop = dist.indexOf(Math.max(...dist));
  const sync = (t) => `<span class="p3-sync"><i aria-hidden="true"></i>${t}</span>`;
  const gm = (cells) => `<div class="p3-gm">${cells.map(([n, l]) => `<div><b>${n}</b><small>${l}</small></div>`).join("")}</div>`;
  const gamesV = `<div class="p3-grid"><section class="p3-card"><h3>${ic("mines", 22)}${T("Pixelminen", "Pixel Mines")}${sync(T("mit Konto synchronisiert", "synced to your account"))}</h3>${gm([[mines ? mines.played : 0, T("gespielt", "played")], [mines ? mines.won : 0, T("gewonnen", "won")], [mines ? pctOf(mines.won, mines.played) : "–", T("Quote", "win rate")], [mmss(mines ? mines.best : null), T("Bestzeit", "best time")]])}
<div class="p3-play"><span>9 × 9 · 10 ${T("Minen", "mines")}</span><button type="button" class="xpbtn" data-open="mines">${T("Pixelminen spielen", "Play Pixel Mines")}</button></div></section>
<section class="p3-card"><h3>${ic("five", 22)}${T("Fünf", "Five")}${sync(T("synchronisiert", "synced"))}</h3>${gm([[fvStat("played", five ? five.played : 0), T("gespielt", "played")], [fvStat("rate", five ? pctOf(five.won, five.played) : "–"), T("gewonnen", "won")], [fvStat("streak", five ? five.streak : 0), T("Serie", "streak")], [fvStat("best", five ? five.best_streak : 0), T("beste Serie", "best streak")]])}
<p class="p3-cap">${T("Wort des Tages: Tage in Folge gelöst", "Word of the day: days solved in a row")}</p>${gm([[`<span data-five-daily="current">${fd.current}</span>`, T("Tage-Serie", "day streak")], [`<span data-five-daily="best">${fd.best}</span>`, T("beste Tage-Serie", "best day streak")], [fd.today ? "✓" : "–", T("heute gelöst", "solved today")]])}
<p class="p3-cap">${T("Versuche bis zum Wort", "Guesses to solve")}</p><div class="p3-dist" data-five-distribution>${dist.map((n, i) => `<div${n && i === dtop ? ' class="on"' : ""}><span>${i + 1}</span><i style="--w:${Math.max(8, Math.round((n / dmax) * 100))}%">${n}</i></div>`).join("")}</div>
<div class="p3-play"><button type="button" class="xpbtn" data-open="five">${T("Fünf spielen", "Play Five")}</button></div></section>
<section class="p3-card wide p3-merge" data-p3-merge hidden><h3>${T("Auf diesem Gerät gespeichert", "Saved on this device")}</h3><p class="p3-mut" data-p3-merge-text></p><div class="p3-acts"><button type="button" class="xpbtn go" data-p3-merge-yes>${T("Übernehmen", "Add them")}</button><button type="button" class="xpbtn" data-p3-merge-no>${T("Verwerfen", "Discard")}</button></div></section></div>`;
  const badgesV = album(five?.streak || 0);
  const p = d.prefs || {};
  const sw = (key, on, label) => `<button type="button" class="p3s" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-p3-pref="${key}"></button>`;
  const row = (icon, t, sub, end, opt = {}) => { const tag = opt.href ? "a" : "div"; return `<li><${tag} class="p3-row${opt.cls ? " " + opt.cls : ""}"${opt.href ? ` href="${esc(opt.href)}"` : ""}${opt.attrs || ""}><span class="ri">${icon}</span><span><b>${t}</b>${sub ? `<small>${sub}</small>` : ""}</span>${end}</${tag}></li>`; };
  const grp = (h, rows) => `<div class="p3-grp"><h4>${h}</h4><ul class="p3-list">${rows.join("")}</ul></div>`;
  const days = d.session && d.session.expires_at ? Math.max(0, Math.ceil((Date.parse(String(d.session.expires_at).replace(" ", "T") + "Z") - Date.now()) / 864e5)) : null;
  const since = d.session && d.session.created_at ? String(d.session.created_at).slice(0, 10).split("-").reverse().join(".") : "";
  const setV = `<div class="p3-set">${grp(T("Darstellung", "Display"), [
    row(ic("about", 24), T("Sprache", "Language"), "", `<span class="p3-seg" role="group" aria-label="${T("Sprache", "Language")}"><a href="/de/profile?tab=settings" hreflang="de" aria-pressed="${de}" data-p3-lang="de">DE</a><a href="/en/profile?tab=settings" hreflang="en" aria-pressed="${!de}" data-p3-lang="en">EN</a></span>`),
    row(PX(ART.sun, 24), T("Design", "Theme"), T("Automatisch folgt deinem Gerät", "Auto follows your device"), `<span class="p3-seg" role="group" aria-label="${T("Design", "Theme")}">${[["day", T("Tag", "Day")], ["night", T("Nacht", "Night")], ["auto", "Auto"]].map(([k, t]) => `<button type="button" data-p3-theme="${k}" aria-pressed="${(p.theme || "day") === k}">${t}</button>`).join("")}</span>`),
    row(PX(ART.pixel, 24), T("Bewegung reduzieren", "Reduce motion"), T("keine Fenster-, Wolken- und Pop-Animationen", "no window, cloud and pop animations"), sw("reduced_motion", p.reduced_motion === 1, T("Bewegung reduzieren", "Reduce motion"))),
  ])}${grp(T("Fünf", "Five"), [row(ic("five", 24), T("Erinnere mich auf Discord, bevor meine Serie reißt", "Remind me on Discord before my streak breaks"),
    fd.remind === 2 ? T("Pausiert: Cinder konnte dir keine Direktnachricht schicken. Erlaube DMs vom Server und schalte es neu ein.", "Paused: Cinder couldn’t send you a direct message. Allow DMs from the server and switch it on again.")
      : T("Eine Nachricht von Cinder gegen 16 Uhr, wenn das Wort des Tages dann noch offen ist und deine Serie mindestens 2 Tage lang ist", "One message from Cinder around 4 pm (Berlin time) when the word of the day is still open then and your streak is at least 2 days"),
    `<button type="button" class="p3s" role="switch" aria-checked="${fd.remind === 1}" aria-label="${esc(T("Discord-Erinnerung für Fünf", "Discord reminder for Five"))}" data-five-remind></button>`)])}
${grp(T("Ton", "Sound"), [row(PX(ART.note, 24), T("Klänge", "Sounds"), T("Klicks, Start-Jingle, Spiele", "clicks, start jingle, games"), sw("sound", p.sound !== 0, T("Klänge", "Sounds")))])}
${grp(T("Per RSS abonnieren", "Subscribe via RSS"), [
    ["blog", "Blog"], ["changelog", T("Neuigkeiten", "What’s new")], ["cardbound", "Card Bound"], ["writing", T("Texte", "Writing")],
  ].map(([key,title]) => row(PX(ART.rss, 24), title, "", "<em>›</em>", { href: FEED_URL[key](lang), attrs: ` data-sub="${key}" role="button"` })))}
${grp(T("Verbundene Konten", "Connected accounts"), [
    row(avImg("p3-acc", 24), `Discord · @${esc(d.user.username || d.user.name)}`, T("Name und Bild kommen von Discord", "name and picture come from Discord"), `<span class="p3-ok">✓ ${T("verbunden", "connected")}</span>`),
    link ? row(PX(ART.mc, 24), `Minecraft · ${esc(link.mc_name)}`, T("verknüpft · auf mc verwalten", "linked · manage on mc"), "<em>↗︎</em>", { href: "https://mc.nwebnotfound.dev/profile" }) : row(PX(ART.mc, 24), "Minecraft", T("noch nicht verknüpft", "not linked yet"), `<em>${T("Verknüpfen ↗︎", "Link ↗︎")}</em>`, { href: "https://mc.nwebnotfound.dev/profile" }),
  ])}
${grp(T("Sitzung", "Session"), [row(ic("profile", 24), T("Angemeldet auf diesem Gerät", "Signed in on this device"), since ? `${T("seit", "since")} ${since}${days != null ? ` · ${T("läuft ab in", "expires in")} ${days} ${days === 1 ? T("Tag", "day") : T("Tagen", "days")}` : ""}` : "", `<button type="button" class="xpbtn" data-egg="logout">${T("Abmelden", "Sign out")}</button>`)])}
${grp(T("Deine Daten", "Your data"), [
    row(ic("writing", 24), T("Meine Daten herunterladen", "Download my data"), T("alles, was wir über dich speichern, als JSON", "everything we store about you, as JSON"), "<em>↓</em>", { href: "/api/profile/export", attrs: " download" }),
    `<li><button type="button" class="p3-row dz" data-pf-delete><span class="ri">${PX(ART.lock, 24)}</span><span><b>${T("Daten löschen", "Delete my data")}</b><small>${T("Gästebuch, Lesefortschritt, Reaktionen, Spiele, Konto-Abzeichen, Pixel-Zuordnungen, öffentliches Profil und Sitzungen", "guestbook, reading progress, reactions, games, account badges, pixel attribution, public profile and sessions")}</small></span><em>›</em></button></li>`,
  ])}</div>`;
  return `<div class="pf p3" data-p3>${head}${tabBar}${panel("over", over, 1)}${panel("games", gamesV)}${panel("badges", badgesV)}${panel("pub", publicTab(lang, d, avImg))}${panel("set", setV)}</div>`;
}

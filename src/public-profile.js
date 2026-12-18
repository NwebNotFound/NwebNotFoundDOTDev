// Public profile (/u/<handle>, docs/public-profile.md, migration 0037): an optional page for a signed-in visitor.
// Private by default. The owner chooses a handle and, section by section, what a visitor may see (Mein Profil >
// Öffentlich). Never on the page: reading history, e-mail (never stored), the Discord ID (the picture is served
// through /u/<handle>/avatar), private Card Bound decks or hands (the site has none to show).
// Private and unknown handles answer the same 404, so a visitor cannot tell them apart. Public pages are rendered
// without reading the session and kept in the Cache API for two minutes; a save purges this location's copy.
import { AV } from "./asset-version.js";
import { esc, ic, badgeArt } from "./nwebos-apps.js";
import { BADGE_IDS } from "./sync.js";

export const FRAMES = ["none", "luna", "paper", "pixel"];
export const BACKS = ["meadow", "studio", "wall", "solid"];
/** What a visitor may see, in page order. Saved Chirp posts and Card Bound are off until the owner switches them on. */
export const SHOW = ["projects", "music", "badges", "games", "saved", "cardbound"];
export const SHOW_DEFAULT = { projects: 1, music: 1, badges: 1, games: 1, saved: 0, cardbound: 0 };
export const FAV_MAX = 3;
export const SAVED_SHOWN = 10;
export const CACHE_S = 120;
/** What a browser may keep: short, so a page switched off or deleted is gone for a returning visitor within seconds.
 *  The Cache API copy (s-maxage) carries the load; a 404 is never kept by the browser. */
export const BROWSER_S = 10;
export const AVATAR_BROWSER_S = 300;
/** Saved posts a visitor may see: official timeline entries the site can name itself (blog, music, writing). Visitor
 *  posts (gb-<n>), release notes and Card Bound articles are never shown, and the title always comes from the site. */
export const SAVED_OFFICIAL = /^(?:blog|music|stories)-[a-z0-9][a-z0-9-]{0,80}$/;
/** Whether public_profiles exists, as last seen by this isolate (worker.js guestEntries/chirpSocial; a save proves it). */
export const PUB_TABLE = { ok: true, at: 0 };
export const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{1,22}[a-z0-9]$/;
// Addresses that would read like the site speaking, plus the owner's own names (only the owner may take those).
const RESERVED = new Set(["admin", "administrator", "api", "auth", "root", "system", "support", "help", "mod", "moderator", "staff", "official",
  "nwebos", "chirp", "blog", "music", "musik", "writing", "texte", "cardbound", "card-bound", "guestbook", "gaestebuch", "profile", "profil",
  "me", "you", "guest", "gast", "null", "undefined", "anonymous", "everyone", "here", "settings", "about", "portfolio", "projects", "pixelwand", "minecraft",
  "cinder", "luna", "cardbounddev", "cardbound-dev", "nwebnotfounddev", "nwebnotfound-dev", "owner", "team", "security", "abuse", "privacy", "datenschutz", "impressum"]);
export const OWNER_HANDLES = new Set(["nils", "nweb", "nwebnotfound"]);
/** A Card Bound profile link as the game's Privacy dialog copies it (profile-public.ts linkFor): an opt-in share code. */
export const CB_LINK = /^https:\/\/cardbound\.nwebnotfound\.dev\/?#profile\/code\/([A-Za-z0-9_-]{24})$/;
export const CB_HOME = "https://cardbound.nwebnotfound.dev/";

const T2 = (lang) => (de, en) => (lang === "en" ? en : de);
const href = (lang, p) => (lang === "en" ? (p === "/" ? "/en" : "/en" + p) : p);
export const userPath = (lang, handle) => href(lang, "/u/" + handle);

/** A first handle from the Discord username: lower case, only a-z 0-9 _ -, 3 to 24 characters. */
export function suggestHandle(username) {
  let h = String(username || "").toLowerCase().replace(/[^a-z0-9_-]+/g, "").replace(/^[_-]+|[_-]+$/g, "").slice(0, 24).replace(/[_-]+$/, "");
  if (h.length < 3) h = (h || "gast") + "-1";
  return RESERVED.has(h) || OWNER_HANDLES.has(h) ? (h + "-1").slice(0, 24) : h;
}
export const handleOk = (h, owner = false) => typeof h === "string" && HANDLE_RE.test(h) && !RESERVED.has(h) && (owner || !OWNER_HANDLES.has(h));

/** The settings of an account without a row: private, the usual sections, Luna frame on the meadow. */
export const defaults = (username) => ({ public: 0, handle: suggestHandle(username), s: { ...SHOW_DEFAULT }, idx: 0, frame: "luna", bg: "meadow", fp: [], fm: [], cb: "" });

/** A submitted form (application/x-www-form-urlencoded) in the JSON shape. Checkboxes: present = on. */
export function formBody(fd) {
  const s = {}; for (const k of SHOW) s[k] = fd.getAll("show").includes(k);
  return { public: fd.get("public") === "1" || fd.get("public") === "on", handle: fd.get("handle"), show: s, idx: fd.get("idx") === "1" || fd.get("idx") === "on",
    frame: fd.get("frame"), bg: fd.get("bg"), fp: fd.getAll("fp"), fm: fd.getAll("fm"), cb: fd.get("cb") || "" };
}

/** The owner's choice → { v } (clean, canonical) or { error }. Favourites that are no longer public are dropped quietly;
 *  anything else that is off is refused. `projects` and `music` are the ids a visitor can see today. */
export function cleanPublic(b, { projects = [], music = [], owner = false } = {}) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "invalid" };
  const handle = typeof b.handle === "string" ? b.handle.trim().toLowerCase() : "";
  if (!HANDLE_RE.test(handle)) return { error: "handle" };
  if (!handleOk(handle, owner)) return { error: "reserved" };
  const frame = b.frame ?? "luna", bg = b.bg ?? "meadow";
  if (!FRAMES.includes(frame) || !BACKS.includes(bg)) return { error: "invalid" };
  const show = b.show && typeof b.show === "object" ? b.show : {};
  const s = {}; for (const k of SHOW) s[k] = show[k] === true || show[k] === 1 ? 1 : 0;
  const list = (v) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]).map(String);
  const fpIn = list(b.fp), fmIn = list(b.fm);
  if (fpIn.length > FAV_MAX || fmIn.length > FAV_MAX) return { error: "favourites" };
  const pIds = new Set(projects.map(String)), mIds = new Set(music.map(String));
  const fp = [...new Set(fpIn)].filter((x) => pIds.has(x)).map(Number), fm = [...new Set(fmIn)].filter((x) => mIds.has(x));
  const cbRaw = typeof b.cb === "string" ? b.cb.trim() : "";
  const cbm = cbRaw ? CB_LINK.exec(cbRaw) : null;
  if (cbRaw && !cbm) return { error: "cardbound" };
  const v = { public: b.public === true || b.public === 1 ? 1 : 0, handle, s, idx: b.idx === true || b.idx === 1 ? 1 : 0, frame, bg, fp, fm, cb: cbm ? cbm[1] : "" };
  return { v };
}
/** What is stored in public_profiles.json (handle and public have their own columns). */
export const settingsJson = (v) => JSON.stringify({ s: v.s, idx: v.idx, frame: v.frame, bg: v.bg, fp: v.fp, fm: v.fm, cb: v.cb });
/** A row → settings (a damaged json falls back to the defaults, never to "show everything"). */
export function fromRow(row, username) {
  const d = defaults(username);
  if (!row) return d;
  let j = {}; try { j = JSON.parse(row.json) || {}; } catch { /* defaults */ }
  const s = {}; for (const k of SHOW) s[k] = j.s && (j.s[k] === 1 || j.s[k] === 0) ? j.s[k] : SHOW_DEFAULT[k];
  return { public: row.public === 1 ? 1 : 0, handle: row.handle, s, idx: j.idx === 1 ? 1 : 0, frame: FRAMES.includes(j.frame) ? j.frame : d.frame, bg: BACKS.includes(j.bg) ? j.bg : d.bg,
    fp: Array.isArray(j.fp) ? j.fp.filter(Number.isSafeInteger).slice(0, FAV_MAX) : [], fm: Array.isArray(j.fm) ? j.fm.filter((x) => typeof x === "string").slice(0, FAV_MAX) : [],
    cb: typeof j.cb === "string" && /^[A-Za-z0-9_-]{24}$/.test(j.cb) ? j.cb : "" };
}

const mmss = (s) => (s == null ? "–" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
const pct = (a, b) => (b ? Math.round((a / b) * 100) + " %" : "–");

/** The ids of saved Chirp posts in the `chirp` sync row, newest first: only official ones (SAVED_OFFICIAL). The title the
 *  device synced is ignored: it is client text (for a guestbook entry, a stranger's message). */
export function savedIds(syncJson) {
  const c = syncJson && syncJson.c && typeof syncJson.c === "object" ? syncJson.c : {};
  return Object.entries(c).filter(([k, v]) => k.startsWith("s:") && Array.isArray(v) && SAVED_OFFICIAL.test(k.slice(2)))
    .sort((a, b) => (Number(b[1][1]) || 0) - (Number(a[1][1]) || 0)).map(([k]) => k.slice(2));
}
/** Saved ids → what the page lists, named and linked by the site's own public timeline (publicNews events). An id that is
 *  no longer public (withdrawn, hidden, older than the timeline) is left out. At most SAVED_SHOWN. */
export function savedPosts(ids, events) {
  const by = new Map((events || []).filter((e) => e && typeof e.id === "string").map((e) => [e.id, e]));
  return ids.map((id) => by.get(id)).filter((e) => e && e.title && /^\/[a-z]/.test(e.href || "")).slice(0, SAVED_SHOWN).map((e) => ({ id: e.id, title: e.title, href: e.href }));
}
/** Earned badges: the account's and the ones found on a device and synced, earliest date per badge, newest first. */
export function earnedBadges(rows, syncJson) {
  const at = new Map();
  for (const r of rows || []) if (BADGE_IDS.includes(r.badge)) at.set(r.badge, Math.min(at.get(r.badge) ?? Infinity, Number(r.earned_at) || 0));
  const b = syncJson && syncJson.b && typeof syncJson.b === "object" ? syncJson.b : {};
  for (const [id, t] of Object.entries(b)) if (BADGE_IDS.includes(id)) at.set(id, Math.min(at.get(id) ?? Infinity, t > 0 ? t : 0));
  return [...at.entries()].sort((x, y) => y[1] - x[1]).map(([id]) => id);
}
/** game_stats rows → { five, mines } totals (Five adds its two word lists, as the profile window does). */
export function gameTotals(rows) {
  const g = {}; for (const r of rows || []) g[r.game + ":" + r.variant] = r;
  const fv = ["five:de", "five:en"].map((k) => g[k]).filter(Boolean);
  const five = fv.length ? fv.reduce((a, r) => ({ played: a.played + (r.played || 0), won: a.won + (r.won || 0), streak: Math.max(a.streak, r.streak || 0), best_streak: Math.max(a.best_streak, r.best_streak || 0) }), { played: 0, won: 0, streak: 0, best_streak: 0 }) : null;
  const m = g["mines:9x9"];
  return { five, mines: m ? { played: m.played || 0, won: m.won || 0, best: m.best ?? null } : null };
}

/**
 * The page (pure, for the unit test). d = { handle, name, avatar (src or ""), set (fromRow), projects: [{ title, href }],
 * music: [{ title, href }], badges: [id], games: gameTotals(), saved: [{ id, title }] }. `preview`: the owner looking at
 * a page that is still private.
 */
export function renderPage(lang, d, { preview = false } = {}) {
  const T = T2(lang), en = lang === "en", set = d.set, s = set.s;
  const path = "/u/" + d.handle, self = `https://nwebnotfound.dev${userPath(lang, d.handle)}`;
  const name = d.name || "@" + d.handle;
  const title = `${name} · ${T("Profil", "Profile")} · NwebOS`;
  const desc = T(`Das öffentliche Profil von ${name} auf nwebnotfound.dev.`, `${name}’s public profile on nwebnotfound.dev.`);
  const robots = preview || !set.idx ? "noindex" : "index";
  const sec = (k, h, body) => `<section class="up-sec up-s-${k}" aria-labelledby="up-h-${k}"><h2 id="up-h-${k}">${h}</h2>${body}</section>`;
  const parts = [];
  if (s.projects && d.projects.length) parts.push(sec("projects", T("Lieblingsprojekte", "Favourite projects"), `<ul class="up-list">${d.projects.map((p) => `<li>${ic(p.icon || "portfolio", 24)}${p.href ? `<a href="${esc(p.href)}">${esc(p.title)}</a>` : `<span>${esc(p.title)}</span>`}</li>`).join("")}</ul>`));
  if (s.music && d.music.length) parts.push(sec("music", T("Lieblingsmusik", "Favourite music"), `<ul class="up-list">${d.music.map((m) => `<li>${ic("music", 24)}<a href="${esc(m.href)}">${esc(m.title)}</a></li>`).join("")}</ul>`));
  if (s.badges) {
    const art = new Map(badgeArt(lang).map((b) => [b.id, b]));
    const got = d.badges.map((id) => art.get(id)).filter(Boolean);
    parts.push(sec("badges", `${T("Abzeichen", "Achievements")} <span class="up-cnt">${got.length} / ${art.size}</span>`, got.length
      ? `<ul class="up-badges">${got.map((b) => `<li style="--c:${b.col}"><span class="up-st">${b.svg(34)}</span><span>${esc(b.name)}</span></li>`).join("")}</ul>`
      : `<p class="up-mut">${T("Noch keine Abzeichen.", "No achievements yet.")}</p>`));
  }
  if (s.games) {
    const { five, mines } = d.games || {};
    const cell = (n, l) => `<div><dt>${l}</dt><dd>${n}</dd></div>`;
    parts.push(sec("games", T("Spiele", "Games"), `<div class="up-games"><div><h3>${ic("five", 20)}${T("Fünf", "Five")}</h3><dl>${cell(five ? five.played : 0, T("gespielt", "played"))}${cell(five ? pct(five.won, five.played) : "–", T("gewonnen", "won"))}${cell(five ? five.streak : 0, T("Serie", "streak"))}${cell(five ? five.best_streak : 0, T("beste Serie", "best streak"))}</dl></div>
<div><h3>${ic("mines", 20)}${T("Pixelminen", "Pixel Mines")}</h3><dl>${cell(mines ? mines.played : 0, T("gespielt", "played"))}${cell(mines ? mines.won : 0, T("gewonnen", "won"))}${cell(mmss(mines ? mines.best : null), T("Bestzeit", "best time"))}</dl></div></div>`));
  }
  if (s.saved && d.saved.length) parts.push(sec("saved", T("Gemerkt in Chirp", "Saved in Chirp"), `<ul class="up-list up-saved">${d.saved.map((p) => `<li>${ic("chirp", 20)}<a href="${esc(p.href)}">${esc(p.title)}</a></li>`).join("")}</ul>`));
  if (s.cardbound) {
    const own = set.cb ? `${CB_HOME}#profile/code/${set.cb}` : "";
    parts.push(sec("cardbound", "Card Bound", `<p class="up-cb"><img src="/design/desktop/card-bound.png?v=${AV}" width="48" height="48" alt="" loading="lazy" decoding="async"><span>${own
      ? `${T("Die Profilkarte mit Titel und Lieblingskarten zeigt das Spiel selbst.", "The game shows the profile card with title and favourite cards itself.")} <a href="${esc(own)}" rel="noopener">${T("Card-Bound-Profil öffnen", "Open the Card Bound profile")}</a>`
      : `${T("Spielt Card Bound.", "Plays Card Bound.")} <a href="${CB_HOME}" rel="noopener">${T("Card Bound ansehen", "Have a look at Card Bound")}</a>`}</span></p>`));
  }
  const gb = `${href(lang, "/chirp")}?tab=guestbook`;
  const avatar = `<span class="up-av up-f-${esc(set.frame)}">${ic("profile", 96)}${d.avatar ? `<img src="${esc(d.avatar)}" width="96" height="96" alt="">` : ""}</span>`;
  return `<!doctype html>
<html lang="${lang}" class="no-js nwebos ndoc"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><meta name="robots" content="${robots}">
${preview ? "" : `<link rel="canonical" href="${esc(self)}"><link rel="alternate" hreflang="de" href="https://nwebnotfound.dev/u/${esc(d.handle)}"><link rel="alternate" hreflang="en" href="https://nwebnotfound.dev/en/u/${esc(d.handle)}">
<meta property="og:type" content="profile"><meta property="og:title" content="${esc(name)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(self)}"><meta property="profile:username" content="${esc(d.handle)}">`}
<script src="/design/summer-theme.js?v=${AV}"></script><link rel="stylesheet" href="/design/nwebos-article.css?v=${AV}"><link rel="stylesheet" href="/design/nwebos-userpage.css?v=${AV}">
</head><body class="ndoc up">
<a class="skip" href="#up-name">${T("Zum Profil springen", "Skip to the profile")}</a>
<header class="nd-bar"><a class="nd-home" href="${href(lang, "/")}">${ic("cat", 22)}<span><b>Nweb</b>OS</span></a>
<nav class="nd-nav" aria-label="NwebOS"><a href="${href(lang, "/chirp")}">${ic("chirp", 16)}<span>Chirp</span></a><span class="nd-lang"><a href="/de${esc(path)}" hreflang="de" lang="de"${en ? "" : ' aria-current="true"'}>DE</a><a href="/en${esc(path)}" hreflang="en" lang="en"${en ? ' aria-current="true"' : ""}>EN</a></span></nav></header>
<div class="nd-win"><div class="nd-tb" aria-hidden="true">${ic("profile", 16)}<span>${T("Profil", "Profile")}</span></div>
<main id="apps" class="nd-main up-main">${preview ? `<p class="up-prev" role="status">${ic("c-lock", 16)}${T("Vorschau: Diese Seite ist privat. Nur du siehst sie, alle anderen bekommen „nicht gefunden“.", "Preview: this page is private. Only you can see it; everyone else gets “not found”.")}</p>` : ""}
<article class="up-card"><div class="up-cover up-bg-${esc(set.bg)}" aria-hidden="true"></div>
<div class="up-id">${avatar}<div><h1 id="up-name" tabindex="-1" dir="auto">${esc(name)}</h1><p class="up-hd"><span class="sr">${T("Adresse ", "Handle ")}</span>@${esc(d.handle)}</p></div></div>
<p class="up-acts"><a class="nd-btn" href="${gb}">${ic("guestbook", 16)}<span>${T("Ins Gästebuch schreiben", "Write in the guestbook")}</span></a></p>
${parts.join("\n")}
</article></main></div>
<footer class="nd-foot"><a class="nd-btn" href="${href(lang, "/")}">${ic("cat", 16)}<span>${T("Zum NwebOS-Desktop", "Open the NwebOS desktop")}</span></a>
<span class="up-note">${T("Was hier steht, hat die Person selbst freigegeben.", "This person chose what appears here.")}</span></footer>
</body></html>`;
}

/** The same 404 for a private and an unknown handle. */
export function renderMissing(lang, handle) {
  const T = T2(lang), en = lang === "en", path = "/u/" + handle;
  return `<!doctype html>
<html lang="${lang}" class="no-js nwebos ndoc"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${T("Nicht gefunden", "Not found")} · NwebOS</title><meta name="robots" content="noindex">
<script src="/design/summer-theme.js?v=${AV}"></script><link rel="stylesheet" href="/design/nwebos-article.css?v=${AV}"><link rel="stylesheet" href="/design/nwebos-userpage.css?v=${AV}">
</head><body class="ndoc up">
<header class="nd-bar"><a class="nd-home" href="${href(lang, "/")}">${ic("cat", 22)}<span><b>Nweb</b>OS</span></a>
<nav class="nd-nav" aria-label="NwebOS"><span class="nd-lang"><a href="/de${esc(path)}" hreflang="de" lang="de"${en ? "" : ' aria-current="true"'}>DE</a><a href="/en${esc(path)}" hreflang="en" lang="en"${en ? ' aria-current="true"' : ""}>EN</a></span></nav></header>
<div class="nd-win"><div class="nd-tb" aria-hidden="true">${ic("profile", 16)}<span>${T("Profil", "Profile")}</span></div>
<main id="apps" class="nd-main up-main"><div class="up-card up-404">${ic("cat", 64)}<h1>${T("Dieses Profil gibt es hier nicht.", "There is no profile here.")}</h1>
<p>${T("Vielleicht ist die Adresse vertippt, oder das Profil ist privat.", "The address may be misspelt, or the profile is private.")}</p>
<p><a class="nd-btn" href="${href(lang, "/chirp")}?tab=guestbook">${ic("guestbook", 16)}<span>${T("Zum Gästebuch", "Go to the guestbook")}</span></a> <a class="nd-btn" href="${href(lang, "/")}">${ic("cat", 16)}<span>${T("Zum Desktop", "To the desktop")}</span></a></p></div></main></div>
</body></html>`;
}

/** Handlers. deps: { json, html, getUser, MAIN, isOwner(user, env), projects(env) → rows|null, music(env) → items,
 *  news(env, lang) → the public timeline's publications (publicNews) }. */
export function makePublicProfile({ json, html, getUser, MAIN, isOwner, projects, music, news = async () => [] }) {
  const cacheKey = (lang, handle) => new Request(`https://${MAIN}/__public-profile/${lang}/${handle}`);
  const caches_ = () => (typeof caches !== "undefined" && caches.default ? caches.default : null);
  const row = (env, where, v) => env.DB.prepare(`SELECT discord_id, handle, public, name, avatar, json, updated_at FROM public_profiles WHERE ${where} = ?`).bind(v).first();
  const projectRows = async (env) => (await projects(env).catch(() => null)) || [];
  const musicRows = async (env) => (await music(env).catch(() => [])) || [];
  const purge = (ctx, handles) => {
    const c = caches_(); if (!c) return;
    const jobs = []; for (const h of new Set(handles.filter(Boolean))) for (const l of ["de", "en"]) { jobs.push(c.delete(cacheKey(l, h)).catch(() => false)); jobs.push(c.delete(new Request(`https://${MAIN}/__public-profile/avatar/${h}`)).catch(() => false)); }
    const all = Promise.all(jobs);
    if (ctx && ctx.waitUntil) ctx.waitUntil(all);
    return all;
  };
  /** What the page shows: only the parts switched on are read from D1. */
  async function pageData(env, lang, r, set, avatarSrc) {
    const id = r.discord_id, s = set.s, q = (sql) => env.DB.prepare(sql).bind(id).all().then((x) => x.results || []).catch(() => []);
    const needSync = s.saved || s.badges;
    const [prows, items, badges, games, sync] = await Promise.all([
      s.projects && set.fp.length ? projectRows(env) : [], s.music && set.fm.length ? musicRows(env) : [],
      s.badges ? q("SELECT badge, earned_at FROM user_badges WHERE discord_id = ? AND substr(badge, 1, 1) <> '_'") : [],
      s.games ? q("SELECT game, variant, played, won, best, streak, best_streak FROM game_stats WHERE discord_id = ?") : [],
      needSync ? q("SELECT ns, json FROM user_sync WHERE discord_id = ? AND ns IN ('badges', 'chirp')") : [],
    ]);
    const ns = {}; for (const x of sync) { try { ns[x.ns] = JSON.parse(x.json); } catch { /* skipped */ } }
    const ids = s.saved ? savedIds(ns.chirp) : [];
    const saved = ids.length ? savedPosts(ids, await news(env, lang).catch(() => [])) : [];
    const de = lang !== "en";
    const projectsShown = set.fp.map((pid) => prows.find((p) => p.id === pid)).filter(Boolean).map((p) => ({
      title: de ? p.title_de : p.title_en || p.title_de, icon: /^[a-z0-9-]{1,32}$/.test(p.icon || "") ? p.icon : "portfolio",
      href: /^\/[a-z]/.test(p.href || "") ? href(lang, p.href) : /^https:\/\//.test(p.href || "") ? p.href : "" }));
    const musicShown = set.fm.map((mid) => items.find((m) => m.id === mid)).filter(Boolean).map((m) => ({ title: m.title || m.id, href: `${href(lang, "/music")}?${m.kind === "loop" ? "loop" : "track"}=${encodeURIComponent(m.id)}` }));
    return { handle: r.handle, name: r.name, avatar: avatarSrc, set, projects: projectsShown, music: musicShown,
      badges: s.badges ? earnedBadges(badges, ns.badges) : [], games: gameTotals(games), saved };
  }
  const avatarHash = (u) => { let h = 2166136261; for (const c of String(u || "")) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };

  return {
    /** For the profile window: the stored settings (or the defaults) plus the lists to pick favourites from. */
    async settings(env, u) {
      const r = await row(env, "discord_id", String(u.id)).catch(() => undefined);
      if (r === undefined) return null;   // no table yet (migration 0037 not applied): the tab explains and stays read-only
      const [p, m] = await Promise.all([projectRows(env), musicRows(env)]);
      return { set: fromRow(r, u.username), projects: p.map((x) => ({ id: x.id, de: x.title_de, en: x.title_en || x.title_de })), music: m.map((x) => ({ id: x.id, title: x.title || x.id, kind: x.kind })) };
    },

    /** POST /api/profile/public, JSON (the window) or a plain form (303 back to the tab). */
    async save(req, env, ctx) {
      if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
      if (req.headers.get("origin") !== `https://${MAIN}`) return json({ error: "forbidden" }, 403);
      const u = await getUser(req, env).catch(() => null);
      if (!u) return json({ error: "unauthorized" }, 401);
      const form = /application\/x-www-form-urlencoded|multipart\/form-data/.test(req.headers.get("content-type") || "");
      const raw = await req.text().catch(() => "");
      if (raw.length > 8192) return json({ error: "too large" }, 413);
      let b = null;
      if (form) { try { b = formBody(new URLSearchParams(raw)); } catch { b = null; } }
      else { try { b = JSON.parse(raw); } catch { b = null; } }
      const back = (lang, err) => new Response(null, { status: 303, headers: { location: `${href(lang, "/profile")}?tab=public${err ? "&error=" + err : "&saved=1"}`, "cache-control": "no-store" } });
      const lang = form && new URLSearchParams(raw).get("lang") === "en" ? "en" : "de";
      const [p, m] = await Promise.all([projectRows(env), musicRows(env)]);
      const c = cleanPublic(b, { projects: p.map((x) => x.id), music: m.map((x) => x.id), owner: isOwner(u, env) });
      if (c.error) return form ? back(lang, c.error) : json({ error: c.error }, 400);
      const v = c.v, id = String(u.id);
      let before;
      try { before = await row(env, "discord_id", id); }
      catch (e) { if (/no such table/i.test(String(e?.message || e))) return form ? back(lang, "unavailable") : json({ ok: false, unavailable: true }); throw e; }
      const taken = await row(env, "handle", v.handle);
      if (taken && taken.discord_id !== id) return form ? back(lang, "taken") : json({ error: "taken" }, 409);
      const name = String(u.name || u.username || "").slice(0, 64), avatar = String(u.avatar || "").slice(0, 200) || null, text = settingsJson(v);
      try {
        await env.DB.prepare(`INSERT INTO public_profiles (discord_id, handle, public, name, avatar, json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(discord_id) DO UPDATE SET handle = excluded.handle, public = excluded.public, name = excluded.name, avatar = excluded.avatar, json = excluded.json, updated_at = excluded.updated_at`)
          .bind(id, v.handle, v.public, name, avatar, text, Date.now()).run();
      } catch (e) {
        if (/UNIQUE/i.test(String(e?.message || e))) return form ? back(lang, "taken") : json({ error: "taken" }, 409);
        throw e;
      }
      PUB_TABLE.ok = true;
      await purge(ctx, [before?.handle, v.handle]);
      return form ? back(lang, "") : json({ ok: true, handle: v.handle, public: v.public, path: "/u/" + v.handle });
    },

    /** GET /u/<handle> (and /en/u/<handle>). `?preview` lets the signed-in owner see a private page (never cached). */
    async page(req, env, ctx, url, lang, handle, negotiated = false) {
      const headOnly = req.method === "HEAD";
      // An address without /de or /en picks the language from cookie and Accept-Language: say so to every cache.
      const out = (res) => { if (negotiated) res.headers.set("vary", "accept-language, cookie"); return headOnly ? new Response(null, res) : res; };
      const browser = (status) => (status === 200 ? `public, max-age=${BROWSER_S}` : "no-cache");
      if (!HANDLE_RE.test(handle)) return out(html(renderMissing(lang, "x"), 404, { "x-robots-tag": "noindex", "cache-control": "no-cache" }));
      if (url.searchParams.has("preview")) {
        const u = await getUser(req, env).catch(() => null);
        const r = u ? await row(env, "handle", handle).catch(() => null) : null;
        if (!r || r.discord_id !== String(u.id)) return out(html(renderMissing(lang, handle), 404, { "x-robots-tag": "noindex", "cache-control": "private, no-store" }));
        const set = fromRow(r, u.username);
        return out(html(renderPage(lang, await pageData(env, lang, r, set, r.avatar || ""), { preview: !r.public }), 200, { "x-robots-tag": "noindex", "cache-control": "private, no-store" }));
      }
      const c = caches_(), key = cacheKey(lang, handle);
      const hit = c ? await c.match(key).catch(() => null) : null;
      if (hit) { const res = new Response(hit.body, hit); res.headers.set("cache-control", browser(res.status)); return out(res); }
      const r = await row(env, "handle", handle).catch(() => null);
      let res;
      if (!r || r.public !== 1) res = html(renderMissing(lang, handle), 404, { "x-robots-tag": "noindex", "cache-control": "no-cache" });
      else {
        const set = fromRow(r, "");
        const src = r.avatar ? `/u/${r.handle}/avatar?v=${avatarHash(r.avatar)}` : "";
        res = html(renderPage(lang, await pageData(env, lang, r, set, src)), 200, { "cache-control": browser(200), ...(set.idx ? {} : { "x-robots-tag": "noindex" }) });
      }
      if (c) {
        const copy = res.clone(), h = new Headers(copy.headers); h.set("cache-control", `public, s-maxage=${CACHE_S}`);
        const put = c.put(key, new Response(copy.body, { status: copy.status, headers: h })).catch(() => {});
        if (ctx && ctx.waitUntil) ctx.waitUntil(put); else await put;
      }
      return out(res);
    },

    /** GET /u/<handle>/avatar: the Discord picture of a public profile, without the Discord ID in the address. */
    async avatar(req, env, ctx, handle) {
      const none = () => new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-cache" } });
      if (!HANDLE_RE.test(handle)) return none();
      const c = caches_(), key = new Request(`https://${MAIN}/__public-profile/avatar/${handle}`);
      const hit = c ? await c.match(key).catch(() => null) : null;
      if (hit) { const res = new Response(hit.body, hit); res.headers.set("cache-control", `public, max-age=${AVATAR_BROWSER_S}`); return res; }
      const r = await row(env, "handle", handle).catch(() => null);
      if (!r || r.public !== 1 || !/^https:\/\/cdn\.discordapp\.com\/(?:avatars|embed\/avatars)\//.test(r.avatar || "")) return none();
      const up = await fetch(r.avatar, { cf: { cacheTtl: 86400, cacheEverything: true } }).catch(() => null);
      const type = up?.headers.get("content-type") || "";
      if (!up || !up.ok || !/^image\/(png|gif|webp|jpeg)$/.test(type)) return none();
      // The edge copy lives as long as the page's (a profile switched off or deleted stops serving its picture with it);
      // a browser that already showed the picture may keep it a few minutes.
      const res = new Response(up.body, { headers: { "content-type": type, "cache-control": `public, max-age=${AVATAR_BROWSER_S}`, "x-content-type-options": "nosniff" } });
      if (c) {
        const copy = res.clone(), h = new Headers(copy.headers); h.set("cache-control", `public, s-maxage=${CACHE_S}`);
        const put = c.put(key, new Response(copy.body, { headers: h })).catch(() => {}); if (ctx && ctx.waitUntil) ctx.waitUntil(put);
      }
      return res;
    },

    /** After a sign-in: keep the name and picture of an existing row current (0 rows written without one). */
    async refresh(env, ctx, u) {
      const r = await env.DB.prepare("UPDATE public_profiles SET name = ?, avatar = ? WHERE discord_id = ? AND (name IS NOT ? OR avatar IS NOT ?) RETURNING handle")
        .bind(String(u.name || "").slice(0, 64), u.avatar || null, String(u.id), String(u.name || "").slice(0, 64), u.avatar || null).first().catch(() => null);
      if (r?.handle) await purge(ctx, [r.handle]);
    },

    /** The profile deletion: the row goes, and this location's cached page with it. */
    async remove(env, ctx, id) {
      const r = await env.DB.prepare("DELETE FROM public_profiles WHERE discord_id = ? RETURNING handle").bind(String(id)).first().catch(() => null);
      if (r?.handle) await purge(ctx, [r.handle]);
    },
  };
}

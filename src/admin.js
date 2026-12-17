// NwebOS Verwaltung (mockups/nwebos/apps/admin/notes.md), data side: the one admin check (blog editor, Verwaltung,
// pencils), the JSON router /api/admin/<section>[/<id>[/<action>]] and the public site data (texts, projects, news)
// read from D1 behind a 60 s cache. The windows keep today's texts in code as the fallback while a table is empty.

/** Admin = Discord session + verified mc link + rank "admin" on that uuid (same rule as /vip). */
import { purgeWriting } from "./writing.js";
import { versionStatements, dropVersions } from "./text-versions.js";
import { cleanShelf } from "./library-shelf.js";

export async function isAdmin(req, env, getUser) {
  const u = await getUser(req, env).catch(() => null);
  if (!u) return { err: 401 };
  try {
    const link = await env.DB.prepare("SELECT mc_uuid, verified FROM mc_links WHERE discord_id = ?").bind(String(u.id)).first();
    const uuid = String(link?.mc_uuid || "").toLowerCase().replace(/-/g, "");
    if (!link || !link.verified || !/^[0-9a-f]{32}$/.test(uuid)) return { err: 403 };
    const r = await env.DB.prepare("SELECT rank FROM mc_player_ranks WHERE lower(replace(uuid, '-', '')) = ?").bind(uuid).first();
    return String(r?.rank || "").toLowerCase() === "admin" ? { user: u } : { err: 403 };
  } catch { return { err: 403 }; }
}

// ---------------- validation (pure) ----------------
const str = (v, max, { req = false, nul = false } = {}) => {
  if (v == null || v === "") return req ? undefined : nul ? null : "";
  if (typeof v !== "string") return undefined;
  const s = v.replace(/\r\n?/g, "\n").trim();
  if (req && !s) return undefined;
  return s.length <= max ? (s || (nul ? null : "")) : undefined;
};
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : undefined);

/** Text blocks: key -> languages it exists in + its shape. */
export const BLOCKS = {
  "home.hero": { langs: ["de", "en"], clean: (d) => { const o = { eyebrow: str(d.eyebrow, 80), name: str(d.name, 40, { req: true }), lead: str(d.lead, 600, { req: true }) }; return Object.values(o).includes(undefined) ? null : o; } },
  "home.facts": { langs: ["de", "en"], clean: (d) => {
    if (!Array.isArray(d.rows) || d.rows.length > 8) return null;
    const rows = d.rows.map((r) => r && typeof r === "object" ? { icon: /^[a-z0-9-]{1,24}$/.test(r.icon || "") ? r.icon : "heart", k: str(r.k, 24, { req: true }), v: str(r.v, 80, { req: true }) } : null);
    return rows.every((r) => r && r.k !== undefined && r.v !== undefined) ? { rows } : null;
  } },
  "home.xp": { langs: ["*"], clean: (d) => (typeof d.value === "number" && d.value >= 0 && d.value <= 1 ? { value: Math.round(d.value * 100) / 100 } : null) },
  "about.text": { langs: ["de", "en"], clean: (d) => { const md = str(d.md, 8000); return md === undefined ? null : { md }; } },
  // Nils' optional tray status (public, escaped text, project links only). No row = no status. Form: the Home editor in the Verwaltung.
  "home.status": { langs: ["de", "en"], clean: (d) => {
    const iso = (v) => (v == null || v === "" ? "" : typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : undefined);
    const o = { text: str(d.text, 80, { req: true }),
      icon: ["music", "work", "play", "away", "star", "note"].includes(d.icon) ? d.icon : "note",
      href: d.href == null || d.href === "" ? "" : isProjectHref(d.href) ? d.href : undefined,
      link: str(d.link, 30), since: iso(d.since), until: iso(d.until) };
    return Object.values(o).includes(undefined) ? null : o; } },
  // The Bibliothek shelf (/writing): categories with titles in both languages, a rule for what goes in, show/hide. No row = the default shelf.
  "library.shelf": { langs: ["*"], clean: cleanShelf },
  // One pinned entry per official Chirp profile, by the entry's public id. Empty = nothing pinned.
  "chirp.pins": { langs: ["*"], clean: (d) => {
    const pin = (v, re) => (v == null || v === "" ? "" : typeof v === "string" && v.length <= 160 && re.test(v) ? v : undefined);
    const o = { website: pin(d.website, /^release-\d{1,9}$/), cardbound: pin(d.cardbound, /^cardbound:[\w:./-]+$/) };
    return Object.values(o).includes(undefined) ? null : o; } },
};
export function cleanBlock(key, lang, data) {
  const b = BLOCKS[key];
  if (!b || !b.langs.includes(lang) || !data || typeof data !== "object" || Array.isArray(data)) return null;
  return b.clean(data);
}

export const PROJECT_STATUS = ["live", "neu", "bald", "idee"];
export const NEWS_AREAS = ["website", "server", "blog", "music", "stories", "pixelwall"];
const HREF = /^(?:\/(?!\/)[a-z0-9/_-]*|https:\/\/[a-z0-9.-]+(?:\/[\w./%?=&#-]*)?)$/i;
export const isProjectHref = (value) => typeof value === "string" && value.length <= 200 && HREF.test(value);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const okDay = (s) => DAY.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;

/** One project (full row after merging a PATCH into the current one). */
export function cleanProject(b) {
  const o = {
    status: PROJECT_STATUS.includes(b.status) ? b.status : undefined,
    progress: int(b.progress, 0, 10),
    href: b.href == null || b.href === "" ? "" : isProjectHref(b.href) ? b.href : undefined,
    icon: typeof b.icon === "string" && /^[a-z0-9-]{1,24}$/.test(b.icon) ? b.icon : b.icon == null ? "about" : undefined,
    title_de: str(b.title_de, 60, { req: true }), title_en: str(b.title_en, 60, { nul: true }),
    text_de: str(b.text_de, 300), text_en: str(b.text_en, 300, { nul: true }),
    sort: b.sort == null ? 0 : int(b.sort, 0, 9999),
    published: b.published === undefined ? 0 : int(b.published, 0, 1),
  };
  const bad = Object.keys(o).filter((k) => o[k] === undefined);
  return bad.length ? { err: bad } : { val: o };
}
/** One site news entry. */
export function cleanNews(b) {
  const o = {
    day: typeof b.day === "string" && okDay(b.day) ? b.day : undefined,
    area: NEWS_AREAS.includes(b.area) ? b.area : undefined,
    change_type: ["", "new", "improved", "fixed"].includes(b.change_type ?? "") ? b.change_type ?? "" : undefined,
    title_de: str(b.title_de, 80, { req: true }), title_en: str(b.title_en, 80, { nul: true }),
    text_de: str(b.text_de, 300), text_en: str(b.text_en, 300, { nul: true }),
    status: b.status == null ? "draft" : ["draft", "live"].includes(b.status) ? b.status : undefined,
    sort: b.sort == null ? 0 : int(b.sort, 0, 9999),
  };
  const bad = Object.keys(o).filter((k) => o[k] === undefined);
  return bad.length ? { err: bad } : { val: o };
}

/* Texte & Kapitel (PR C, migration 0021). A series groups chapters; an item is a chapter (kind story) or a short text. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const slugOk = (v) => (typeof v === "string" && v.length <= 80 && SLUG.test(v) ? v : undefined);
export function cleanSeries(b) {
  const o = { slug: slugOk(b.slug), title_de: str(b.title_de, 80, { req: true }), title_en: str(b.title_en, 80, { nul: true }),
    status: b.status == null ? "live" : ["draft", "live"].includes(b.status) ? b.status : undefined, sort: b.sort == null ? 0 : int(b.sort, 0, 9999) };
  const bad = Object.keys(o).filter((k) => o[k] === undefined);
  return bad.length ? { err: bad } : { val: o };
}
export const WRITING_BODY_MAX = 150000;
// Unlike short labels, indentation and trailing spaces are significant in Markdown.
function writingBody(value, optional = false) {
  if (value == null || value === "") return optional ? null : "";
  if (typeof value !== "string") return undefined;
  const body = value.replace(/\r\n?/g, "\n");
  return body.length <= WRITING_BODY_MAX ? body : undefined;
}
export function cleanWriting(b) {
  const kind = ["story", "short"].includes(b.kind) ? b.kind : b.kind == null ? "story" : undefined;
  const tags = b.tags == null ? "[]" : (() => { let a = b.tags; if (typeof a === "string") { try { a = JSON.parse(a); } catch { return undefined; } }
    return Array.isArray(a) && a.length <= 8 && a.every((t) => typeof t === "string" && t.trim() && t.length <= 30) ? JSON.stringify([...new Set(a.map((t) => t.trim()))]) : undefined; })();
  const o = {
    series_id: kind === "story" ? int(b.series_id, 1, 1e9) : b.series_id == null ? null : undefined,
    kind, chapter: kind === "story" ? int(b.chapter, 1, 999) : b.chapter == null ? null : undefined,
    slug: slugOk(b.slug), title_de: str(b.title_de, 120, { req: true }), title_en: str(b.title_en, 120, { nul: true }),
    body_de: writingBody(b.body_de), body_en: writingBody(b.body_en, true), tags,
    status: b.status == null ? "draft" : ["draft", "live", "archived"].includes(b.status) ? b.status : undefined,
    published_at: b.published_at == null ? null : int(b.published_at, 0, 4e12),
  };
  const bad = Object.keys(o).filter((k) => o[k] === undefined);
  if (o.status === "live" && o.body_de !== undefined && !o.body_de.trim()) bad.push("body_de");
  return bad.length ? { err: bad } : { val: o };
}

// ---------------- public site data (60 s cache, purged by every admin write in this isolate) ----------------
let SITE = null;
export const SITE_TTL_MS = 60000;
const BERLIN_DAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
export function purgeSite(section) {
  SITE = null;
  if (section === "series" || section === "writing") purgeWriting(true);
}
/** { blocks: { key: { lang: data } }, changelog: live rows | null }. Missing data uses the code fallback. */
/** `now` drives the cache; `clock` is the real time that decides which days are public (tests pass both). */
export function siteData(env, now = Date.now(), refresh = false, clock = Date.now()) {
  if (!refresh && SITE && now - SITE.at < SITE_TTL_MS) return SITE.p;
  const p = env.DB.batch([
    env.DB.prepare("SELECT key, lang, json FROM site_blocks"),
    env.DB.prepare("SELECT id, day, area, title_de, title_en, text_de, text_en, status, pr_url, change_type FROM changelog WHERE status = 'live' ORDER BY day DESC, sort, id DESC LIMIT 200"),
  ]).then(async ([b, cl]) => {
    const blocks = {};
    for (const r of b.results || []) { try { (blocks[r.key] ||= {})[r.lang] = JSON.parse(r.json); } catch { /* skip a broken row */ } }
    const live = (cl.results || []).filter(r => r.status === "live");
    // Publication guard: a live row dated after today (Europe/Berlin) stays off the site, the mc changelog and
    // RSS until that day. It still counts as a managed table, so the bundled fallback list never reappears.
    const today = BERLIN_DAY.format(clock);
    const news = live.filter(r => String(r.day) <= today);
    // A genuinely new installation still has the bundled release list. Once
    // the owner empties it, do not bring those releases back as a fallback.
    const managed = live.length || await env.DB.prepare("SELECT 1 FROM admin_log WHERE section = 'changelog' AND action IN ('withdraw', 'delete') LIMIT 1").first();
    return { blocks, changelog: managed ? news : null };
  // A failed read is not remembered: the next request tries again instead of serving the fallback for a minute.
  }).catch(() => { if (SITE?.p === p) SITE = null; return { blocks: {}, changelog: null }; });
  SITE = { at: now, p };
  return p;
}

// Do not cache visibility in a Worker isolate. Read presence and public rows in the same D1 batch
// so the initial seed fallback never turns an existing draft-only catalog into a public list.
export async function publicProjects(env) {
  try {
    const [rows, presence] = await env.DB.batch([
      env.DB.prepare("SELECT id, sort, status, progress, href, icon, title_de, title_en, text_de, text_en FROM projects WHERE published = 1 ORDER BY sort, id"),
      env.DB.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM projects) THEN 1 ELSE EXISTS(SELECT 1 FROM admin_log WHERE section = 'projects' AND action = 'delete') END AS configured"),
    ]);
    return presence.results[0].configured ? rows.results : null;
  } catch {
    return [];   // A storage error must not bring back withdrawn cards from the seed.
  }
}

// ---------------- the router ----------------
const SECTIONS = {
  projects: { table: "projects", cols: ["sort", "status", "progress", "href", "icon", "title_de", "title_en", "text_de", "text_en", "published"], clean: cleanProject, order: "sort, id" },
  series: { table: "writing_series", cols: ["slug", "title_de", "title_en", "status", "sort"], clean: cleanSeries, order: "sort, id" },
  // a text goes live with a first-publication date (the feeds and the "date" of the item)
  writing: { publish: true, table: "writing_items", cols: ["series_id", "kind", "chapter", "slug", "title_de", "title_en", "body_de", "body_en", "tags", "status", "published_at"], clean: cleanWriting,
    order: "series_id, chapter, id", max: 2 * WRITING_BODY_MAX + 8000, stamp: (v, now) => { if (v.status !== "draft" && !v.published_at) v.published_at = now; } },
  changelog: { publish: true, touch: "edited = 1", table: "changelog", cols: ["day", "area", "change_type", "title_de", "title_en", "text_de", "text_en", "status", "sort"], clean: cleanNews, order: "day DESC, sort, id" },
};
const ROUTE = /^\/api\/admin\/(overview|home|projects|changelog|guestbook|series|writing)(?:\/([a-z0-9.]{1,40}))?(?:\/(publish|withdraw|hide|unhide|keep|reorder))?$/;
export const ADMIN_RATE = { max: 120, windowMs: 60000 };
const MAX_BODY = 32000;

/* D1 budget (Planner 08.11.): saves write only their own row and only when the content changed; admin_log gets a row
   only for publish / withdraw / hide / unhide / delete (no autosave rows); every write goes through logWrites. */
export function makeAdmin({ json, getUser, MAIN, defaults = {}, logWrites = (src, r) => r }) {
  const hits = new Map();   // per admin, per isolate: a guard against runaway scripts, not a quota
  const limited = (id, now) => {
    const h = hits.get(id);
    if (!h || now - h.start >= ADMIN_RATE.windowMs) { hits.set(id, { start: now, n: 1 }); return false; }
    return ++h.n > ADMIN_RATE.max;
  };
  const priv = { "cache-control": "private, no-store", "x-robots-tag": "noindex" };
  const out = (o, s = 200) => json(o, s, priv);
  const originOk = (req) => { const o = req.headers.get("origin"); if (!o) return false; try { return new URL(o).hostname === MAIN; } catch { return false; } };
  async function body(req, max = MAX_BODY) {
    if (!/^application\/json\b/i.test(req.headers.get("content-type") || "")) return { err: out({ error: "json_expected" }, 415) };
    const t = await req.text();
    if (t.length > max) return { err: out({ error: "too_large" }, 413) };
    try { const b = JSON.parse(t); return b && typeof b === "object" && !Array.isArray(b) ? { b } : { err: out({ error: "invalid_json" }, 400) }; } catch { return { err: out({ error: "invalid_json" }, 400) }; }
  }
  const log = (env, who, section, item, action, before, now, afterUpdate = false) => env.DB.prepare(
    "INSERT INTO admin_log (at, discord_id, section, item, action, before_json) SELECT ?, ?, ?, ?, ?, ?" + (afterUpdate ? " WHERE changes() > 0" : ""))
    .bind(now, String(who.id), section, String(item), action, before == null ? null : JSON.stringify(before));

  async function home(req, env, who, key, now) {
    if (req.method === "GET" && !key) {
      const { results } = await env.DB.prepare("SELECT key, lang, json, version, updated_at FROM site_blocks").all();
      const blocks = {};
      for (const k of Object.keys(BLOCKS)) { blocks[k] = {}; for (const l of BLOCKS[k].langs) blocks[k][l] = null; }
      for (const r of results || []) if (blocks[r.key]) { try { blocks[r.key][r.lang] = { data: JSON.parse(r.json), version: r.version, updated_at: r.updated_at }; } catch { /* broken row: editor starts from the default */ } }
      return out({ blocks, defaults: defaults.blocks || {} });
    }
    if (req.method !== "PATCH" || !key) return out({ error: "method_not_allowed" }, 405);
    const r = await body(req); if (r.err) return r.err;
    const lang = String(r.b.lang || ""), version = r.b.version;
    const data = cleanBlock(key, lang, r.b.data);
    if (!data) return out({ error: "invalid", key, lang }, 400);
    if (!Number.isInteger(version) || version < 0) return out({ error: "version_required" }, 400);
    const cur = await env.DB.prepare("SELECT json, version FROM site_blocks WHERE key = ? AND lang = ?").bind(key, lang).first();
    if ((cur ? cur.version : 0) !== version) return out({ error: "conflict", version: cur ? cur.version : 0, data: cur ? JSON.parse(cur.json) : null }, 409);
    const j = JSON.stringify(data);
    if (cur && cur.json === j) return out({ ok: true, key, lang, version, unchanged: true });   // autosave of the same text: no write
    const w = cur
      ? env.DB.prepare("UPDATE site_blocks SET json = ?, version = version + 1, updated_at = ? WHERE key = ? AND lang = ? AND version = ?").bind(j, now, key, lang, version)
      : env.DB.prepare("INSERT OR IGNORE INTO site_blocks (key, lang, json, version, updated_at) VALUES (?, ?, ?, 1, ?)").bind(key, lang, j, now);
    const res = logWrites("admin-home", await w.run());
    if (!res.meta?.changes) return out({ error: "conflict" }, 409);   // lost a race between the read and the write
    purgeSite();
    return out({ ok: true, key, lang, version: version + 1, updated_at: now });
  }

  /* a taken slug or chapter number is a field problem, not a 500 */
  const uniq = (run) => run().catch((e) => { const m = String(e?.message || ""); if (!/UNIQUE constraint failed/i.test(m)) throw e; return [{ dup: out({ error: "invalid", fields: [/chapter|series_id/.test(m) ? "chapter" : "slug"], taken: true }, 400) }]; });
  // The reader hides a whole private series, including its previously live chapters.
  const refProblem = async (env, name, v) => {
    if (name !== "writing" || v.series_id == null) return null;
    const series = await env.DB.prepare("SELECT status FROM writing_series WHERE id = ?").bind(v.series_id).first();
    if (!series) return out({ error: "invalid", fields: ["series_id"] }, 400);
    if (v.status === "live" && series.status !== "live") return out({ error: "private_series" }, 409);
    return null;
  };

  /* Chapter order of one series (the editor's drag and drop). { from: [ids as the editor saw them], order: [ids as wanted] }:
     chapter numbers become 1..n in that order. The unique (series_id, chapter) index is checked row by row, so the chapters that
     move first step out of the way (+1000, above the 999 limit) and then take their number, all in ONE batch (a D1
     transaction). The last statement fails on purpose when the result is not exactly the wanted order (a chapter was added,
     moved or deleted after the editor looked), which rolls the whole batch back: 409, nothing half done. A reorder renumbers
     the public addresses (/writing/<series>/<n>) of the chapters it moves and forgets the reading progress of the series. */
  async function reorder(req, env, who, series, now) {
    const r = await body(req); if (r.err) return r.err;
    const ids = (a) => Array.isArray(a) && a.length >= 2 && a.length <= 999 && a.every((n) => Number.isInteger(n) && n > 0) && new Set(a).size === a.length;
    const { order, from } = r.b;
    if (!ids(order) || !ids(from) || order.length !== from.length) return out({ error: "invalid", fields: ["order"] }, 400);
    const { results } = await env.DB.prepare("SELECT id, chapter FROM writing_items WHERE series_id = ? ORDER BY chapter, id").bind(series.id).all();
    const have = results || [];
    if (have.length !== from.length || have.some((x, i) => x.id !== from[i]) || !order.every((x) => from.includes(x))) return out({ error: "conflict" }, 409);
    const moved = order.filter((id, i) => have.find((x) => x.id === id).chapter !== i + 1);
    if (!moved.length) return out({ ok: true, unchanged: true, items: have.map((x) => ({ id: x.id, chapter: x.chapter })) });
    const all = JSON.stringify(order), some = JSON.stringify(moved);
    const num = "(SELECT j.key + 1 FROM json_each(?) AS j WHERE j.value = writing_items.id)";
    const statements = [
      env.DB.prepare("UPDATE writing_items SET chapter = chapter + 1000 WHERE series_id = ? AND id IN (SELECT value FROM json_each(?))").bind(series.id, some),
      env.DB.prepare(`UPDATE writing_items SET chapter = ${num}, version = version + 1, updated_at = ? WHERE series_id = ? AND id IN (SELECT value FROM json_each(?))`).bind(all, now, series.id, some),
      env.DB.prepare("DELETE FROM blog_reads WHERE post_id LIKE ?").bind(`writing:${series.slug}:%`),
      log(env, who, "series", series.id, "reorder", have, now),
      env.DB.prepare("SELECT json(CASE WHEN EXISTS (SELECT 1 FROM json_each(?) AS j LEFT JOIN writing_items AS w ON w.id = j.value AND w.series_id = ? WHERE w.id IS NULL OR w.chapter <> j.key + 1) OR (SELECT COUNT(*) FROM writing_items WHERE series_id = ?) <> ? THEN 'x' ELSE '{}' END)").bind(all, series.id, series.id, order.length),
    ];
    try { logWrites("admin-writing", await env.DB.batch(statements)); } catch (e) {
      if (/malformed JSON|UNIQUE constraint failed/i.test(String(e?.message || ""))) return out({ error: "conflict" }, 409);
      throw e;
    }
    purgeSite("writing");
    const rows = await env.DB.prepare("SELECT id, chapter, version, updated_at FROM writing_items WHERE series_id = ? ORDER BY chapter").bind(series.id).all();
    return out({ ok: true, moved: moved.length, items: rows.results || [] });
  }

  async function table(req, env, who, name, id, action, now) {
    const S = SECTIONS[name];
    const one = (x) => env.DB.prepare(`SELECT * FROM ${S.table} WHERE id = ?`).bind(x).first();
    if (id && !/^\d{1,9}$/.test(id)) return out({ error: "not_found" }, 404);
    if (req.method === "GET") {
      if (action) return out({ error: "method_not_allowed" }, 405);
      if (id) { const row = await one(+id); return row ? out({ item: row }) : out({ error: "not_found" }, 404); }
      // ?brief=1 (the editor's list): a text's rows without their bodies, so a long book costs no payload
      const cols = name === "writing" && new URL(req.url).searchParams.get("brief") === "1" ? "id, series_id, kind, chapter, slug, title_de, title_en, tags, status, published_at, version, updated_at" : "*";
      const { results } = await env.DB.prepare(`SELECT ${cols} FROM ${S.table} ORDER BY ${S.order} LIMIT 500`).all();
      if (!results?.length && (name === "changelog" || name === "projects")) {
        const managed = await env.DB.prepare("SELECT 1 FROM admin_log WHERE section = ? AND action = 'delete' LIMIT 1").bind(name).first();
        return out({ items: [], configured: !!managed });
      }
      return out({ items: results || [] });
    }
    if (req.method === "POST" && !id) {   // create
      const r = await body(req, S.max); if (r.err) return r.err;
      const c = S.clean(r.b); if (c.err) return out({ error: "invalid", fields: c.err }, 400);
      if (S.stamp) S.stamp(c.val, now);
      const ref = await refProblem(env, name, c.val); if (ref) return ref;
      if (name === "projects" && r.b.sort == null) c.val.sort = ((await env.DB.prepare("SELECT MAX(sort) AS m FROM projects").first())?.m ?? 0) + 1;
      const checkSeries = name === "writing" && c.val.series_id != null && c.val.status === "live";
      const values = S.cols.map(() => "?").join(", ") + ", 1, ?";
      const insert = checkSeries ? `SELECT ${values} WHERE EXISTS (SELECT 1 FROM writing_series WHERE id = ? AND status = 'live')` : `VALUES (${values})`;
      const [ins] = logWrites("admin-" + name, await uniq(() => env.DB.batch([
        env.DB.prepare(`INSERT INTO ${S.table} (${S.cols.join(", ")}, version, updated_at) ${insert} RETURNING *`)
          .bind(...S.cols.map((k) => c.val[k]), now, ...(checkSeries ? [c.val.series_id] : []))
      ])));
      if (ins.dup) return ins.dup;
      if (checkSeries && !ins.results.length) return out({ error: "private_series" }, 409);
      const row = ins.results[0];
      if (S.publish && row.status === "live") logWrites("admin-" + name, await log(env, who, name, row.id, "publish", null, now).run());   // created straight to live
      purgeSite(name);
      return out({ ok: true, item: row }, 201);
    }
    if (!id) return out({ error: "method_not_allowed" }, 405);
    const cur = await one(+id);
    if (!cur) return out({ error: "not_found" }, 404);
    if (action === "reorder") return name === "series" && req.method === "POST" ? reorder(req, env, who, cur, now) : out({ error: "method_not_allowed" }, 405);
    if (req.method === "DELETE" && !action) {
      const r = await body(req); if (r.err) return r.err;
      if (!Number.isInteger(r.b.version)) return out({ error: "version_required" }, 400);
      if (r.b.version !== cur.version) return out({ error: "conflict" }, 409);
      // Check the revision and the absence of chapters in the write itself,
      // and only log a deletion if this transaction actually removed the row.
      const guard = name === "series" ? " AND NOT EXISTS (SELECT 1 FROM writing_items WHERE series_id = writing_series.id)" : "";
      const statements = [
        env.DB.prepare(`DELETE FROM ${S.table} WHERE id = ? AND version = ?${guard}`).bind(+id, cur.version),
        log(env, who, name, id, "delete", cur, now, true),
      ];
      if (name === "writing" && cur.kind === "story") {
        // A D1 number bound directly into a concatenation can become "4.0".
        statements.push(env.DB.prepare("DELETE FROM blog_reads WHERE changes() > 0 AND post_id = (SELECT 'writing:' || slug || ':' || ? FROM writing_series WHERE id = ?)").bind(String(cur.chapter), cur.series_id));
      }
      if (name === "writing") statements.push(dropVersions(env, "writing", id, "writing_items"));
      const [res] = logWrites("admin-" + name, await env.DB.batch(statements));
      if (!res.meta?.changes) {
        if (name === "series" && await env.DB.prepare("SELECT 1 FROM writing_items WHERE series_id = ? LIMIT 1").bind(+id).first()) return out({ error: "not_empty" }, 409);
        return out({ error: "conflict" }, 409);
      }
      purgeSite(name);
      return out({ ok: true, deleted: 1 });
    }
    let patch;
    if (req.method === "POST" && action && S.publish && (action === "publish" || action === "withdraw")) {
      const r = await body(req); if (r.err) return r.err;
      patch = { status: action === "publish" ? "live" : "draft", version: r.b.version };
    } else if (req.method === "PATCH" && !action) {
      const r = await body(req, S.max); if (r.err) return r.err;
      patch = r.b;
    } else return out({ error: "method_not_allowed" }, 405);
    if (!Number.isInteger(patch.version)) return out({ error: "version_required" }, 400);
    if (patch.version !== cur.version) return out({ error: "conflict", item: cur }, 409);
    const merged = {}; for (const k of S.cols) merged[k] = Object.prototype.hasOwnProperty.call(patch, k) ? patch[k] : cur[k];
    const c = S.clean(merged); if (c.err) return out({ error: "invalid", fields: c.err }, 400);
    if (S.stamp) S.stamp(c.val, now);
    const ref = await refProblem(env, name, c.val); if (ref) return ref;
    if (S.cols.every((k) => c.val[k] === cur[k])) return out({ ok: true, item: cur, unchanged: true });   // nothing to write
    // The inline series switch must never revive another chapter. Only the
    // separate series editor can restore a series with prior publications.
    const emptyOnly = name === "series" && patch.onlyDrafts === true && c.val.status === "live";
    const guard = emptyOnly ? " AND NOT EXISTS (SELECT 1 FROM writing_items WHERE series_id = writing_series.id AND status <> 'draft')" :
      name === "writing" && c.val.series_id != null && c.val.status === "live"
        ? " AND EXISTS (SELECT 1 FROM writing_series WHERE id = ? AND status = 'live')" : "";
    const extra = guard && !emptyOnly ? [c.val.series_id] : [];
    const upd = env.DB.prepare(`UPDATE ${S.table} SET ${S.cols.map((k) => `${k} = ?`).join(", ")}${S.touch ? ", " + S.touch : ""}, version = version + 1, updated_at = ? WHERE id = ? AND version = ?${guard}`).bind(...S.cols.map((k) => c.val[k]), now, +id, cur.version, ...extra);
    const vis = S.publish && c.val.status !== cur.status ? (c.val.status === "live" ? "publish" : "withdraw") : null;   // going live or offline is logged however it is sent
    // A text keeps what this save replaces (history, migration 0034): same batch, same revision and the same series guard,
    // so a save the guard refuses keeps nothing. `snapshot` is a restore.
    const kept = name === "writing" ? versionStatements(env, "writing", id, { table: "writing_items", where: "id = ? AND version = ?" + guard, args: [+id, cur.version, ...extra] }, cur, c.val, now, patch.snapshot === true) : { before: [], after: [] };
    const [res] = logWrites("admin-" + name, await uniq(async () => {
      const done = await env.DB.batch([...kept.before, upd, ...(vis ? [log(env, who, name, id, vis, cur, now, true)] : []), ...kept.after]);
      return done.slice(kept.before.length);
    }));
    if (res.dup) return res.dup;
    if (!res.meta?.changes) {
      const current = await one(+id);
      if (guard && current?.version === cur.version) return out({ error: emptyOnly ? "series_has_publications" : "private_series" }, 409);
      return out({ error: "conflict", item: current }, 409);
    }
    purgeSite(name);
    return out({ ok: true, item: { ...cur, ...c.val, version: cur.version + 1, updated_at: now } });
  }

  async function guestbook(req, env, who, id, action, url, now) {
    if (req.method === "GET" && !id) {
      const f = url.searchParams.get("filter") || "new";
      const where = { new: "hidden = 0 AND created_at >= datetime('now', '-7 days')", all: "1 = 1", reported: "reported = 1", hidden: "hidden = 1" }[f];
      if (!where) return out({ error: "invalid_filter" }, 400);
      const [list, cnt] = await env.DB.batch([
        env.DB.prepare(`SELECT id, name, message, created_at, discord_id, hidden, reported, parent_id, (SELECT p.name FROM entries p WHERE p.id = entries.parent_id) AS reply_to FROM entries WHERE ${where} ORDER BY id DESC LIMIT 200`),
        env.DB.prepare("SELECT SUM(hidden = 0 AND created_at >= datetime('now', '-7 days')) AS new, SUM(reported = 1) AS reported, SUM(hidden = 1) AS hidden, COUNT(*) AS all_ FROM entries"),
      ]);
      const c = cnt.results?.[0] || {};
      return out({ items: list.results || [], counts: { new: c.new || 0, reported: c.reported || 0, hidden: c.hidden || 0, all: c.all_ || 0 } });
    }
    if (!id || !/^\d{1,9}$/.test(id)) return out({ error: "not_found" }, 404);
    const cur = await env.DB.prepare("SELECT id, name, message, created_at, discord_id, avatar, hidden, reported FROM entries WHERE id = ?").bind(+id).first();
    if (!cur) return out({ error: "not_found" }, 404);
    if (req.method === "POST" && (action === "hide" || action === "unhide")) {
      const h = action === "hide" ? 1 : 0;
      if (cur.hidden === h) return out({ ok: true, unchanged: true });
      logWrites("admin-guestbook", await env.DB.batch([env.DB.prepare("UPDATE entries SET hidden = ?, reported = CASE WHEN ? = 1 AND reported = 1 THEN 0 ELSE reported END WHERE id = ?").bind(h, h, +id), log(env, who, "guestbook", id, action, { hidden: cur.hidden, reported: cur.reported }, now)]));
      return out({ ok: true, hidden: h });
    }
    // Checked and kept: the flag goes away and cannot be raised again for this entry.
    if (req.method === "POST" && action === "keep") {
      if (cur.reported !== 1) return out({ ok: true, unchanged: true });
      logWrites("admin-guestbook", await env.DB.batch([env.DB.prepare("UPDATE entries SET reported = 2 WHERE id = ?").bind(+id), log(env, who, "guestbook", id, "keep", { hidden: cur.hidden, reported: cur.reported }, now)]));
      return out({ ok: true });
    }
    if (req.method === "DELETE" && !action) {
      logWrites("admin-guestbook", await env.DB.batch([env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(+id), log(env, who, "guestbook", id, "delete", { id: cur.id, created_at: cur.created_at, hidden: cur.hidden, reported: cur.reported }, now)]));
      return out({ ok: true });
    }
    return out({ error: "method_not_allowed" }, 405);
  }

  /** The overview tiles (open work per section) and the three most recently edited items. Reads only. */
  async function overview(env) {
    const q = (sql) => env.DB.prepare(sql);
    const [pr, cl, gb, bl, rec] = await env.DB.batch([
      q("SELECT COUNT(*) AS n FROM projects"),
      q("SELECT COUNT(*) AS n, SUM(status = 'draft') AS drafts FROM changelog"),
      q("SELECT SUM(hidden = 0 AND created_at >= datetime('now', '-7 days')) AS new, SUM(reported = 1) AS reported FROM entries"),
      q("SELECT SUM(status = 'draft') AS drafts, SUM(status = 'published') AS live FROM blog_posts"),
      q(`SELECT * FROM (SELECT 'home' AS section, key || ':' || lang AS id, key AS title, NULL AS title_en, 'live' AS status, updated_at FROM site_blocks
          UNION ALL SELECT 'projects', id, title_de, title_en, CASE WHEN published = 1 THEN 'live' ELSE 'draft' END, updated_at FROM projects
          UNION ALL SELECT 'changelog', id, title_de, title_en, status, updated_at FROM changelog
          UNION ALL SELECT 'blog', id, title_de, title_en, status, updated_at FROM blog_posts) ORDER BY updated_at DESC LIMIT 3`),
    ]);
    const one = (r) => r.results?.[0] || {};
    /* Texte (migration 0021) on its own, so the overview still works before that migration */
    const wr = await env.DB.batch([
      q(`SELECT (SELECT COUNT(*) FROM writing_series) AS series, SUM(w.status = 'live' AND (w.kind = 'short' OR s.status = 'live')) AS live,
        SUM(w.status = 'draft') AS drafts FROM writing_items AS w LEFT JOIN writing_series AS s ON s.id = w.series_id`),
      q(`SELECT 'writing' AS section, w.id, w.title_de AS title, w.title_en, w.updated_at,
        CASE WHEN w.status = 'live' AND w.kind = 'story' AND s.status IS NOT 'live' THEN 'hidden' ELSE w.status END AS status
        FROM writing_items AS w LEFT JOIN writing_series AS s ON s.id = w.series_id ORDER BY w.updated_at DESC LIMIT 3`),
    ]).catch(() => null);
    const recent = [...(rec.results || []), ...(wr ? wr[1].results || [] : [])].sort((a, b) => b.updated_at - a.updated_at).slice(0, 3);
    return out({
      writing: wr ? { series: one(wr[0]).series || 0, live: one(wr[0]).live || 0, drafts: one(wr[0]).drafts || 0 } : { series: 0, live: 0, drafts: 0 },
      projects: one(pr).n || 0, changelog: { all: one(cl).n || 0, drafts: one(cl).drafts || 0 },
      guestbook: { new: one(gb).new || 0, reported: one(gb).reported || 0 }, blog: { drafts: one(bl).drafts || 0, live: one(bl).live || 0 },
      recent,
    });
  }

  return {
    isAdmin: (req, env) => isAdmin(req, env, getUser),
    /** /api/admin/*: null when the path is not ours. Anyone but an admin gets a 404 (the route doesn't reveal itself). */
    async api(p, req, env, url, now = Date.now()) {
      if (!p.startsWith("/api/admin/") && p !== "/api/admin") return null;
      const m = ROUTE.exec(p);
      const a = await isAdmin(req, env, getUser);
      if (a.err || !m) return out({ error: "not_found" }, 404);
      if (req.method !== "GET") {
        if (!originOk(req)) return out({ error: "bad_origin" }, 403);
        if (limited(String(a.user.id), now)) return out({ error: "rate_limited" }, 429);
      }
      const [, section, id, action] = m;
      try {
        if (section === "overview") return id || action || req.method !== "GET" ? out({ error: "not_found" }, 404) : await overview(env);
        if (section === "home") return action ? out({ error: "not_found" }, 404) : await home(req, env, a.user, id, now);
        if (section === "guestbook") return await guestbook(req, env, a.user, id, action, url, now);
        return await table(req, env, a.user, section, id, action, now);
      } catch (e) {
        if (/no such (table|column)/i.test(String(e?.message))) return out({ error: "migration_missing" }, 503);
        throw e;
      }
    },
  };
}

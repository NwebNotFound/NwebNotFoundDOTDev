// Texte & Kapitel from D1 (migration 0021, Verwaltung PR C). The windows, the old shared links, the reading-progress
// check and the feeds all read one index in the same shape as the build-time one (src/content.js toIndex), so the
// renderers stay as they are. While D1 has no published row (status live or archived) the built index is used, which
// keeps the site byte-identical until the first text is published in the Verwaltung.
import { renderMarkdown } from "./markdown.js";
import { countWords, readingTimeMinutes, byNewest } from "./content.js";
import { buildFeeds } from "./feed.js";
import { makeT } from "./i18n/index.js";

export const WRITING_TTL_MS = 60000;
const SITE = "nwebnotfound.dev";   // must match `SITE` in scripts/build-content.mjs (absolute feed links)

const day = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(ms));
const tagsOf = (s) => { try { const a = JSON.parse(s || "[]"); return Array.isArray(a) ? a.filter((x) => typeof x === "string") : []; } catch { return []; } };

/** D1 rows -> index items for one reading language (pure; tests call it directly). EN fields are used per field when
 *  the reader wants English and they exist; `lang` says which language the text really is in. */
export function toItems(series, items, lang = "de") {
  const en = lang === "en";
  const byId = new Map(series.map((s) => [s.id, s]));
  return items.filter((r) => (r.status === "live" || r.status === "archived") && (r.series_id == null || byId.get(r.series_id)?.status === "live")).map((r) => {   // a draft series hides its chapters
    const se = r.series_id != null ? byId.get(r.series_id) : null;
    const story = r.kind === "story" && se && r.chapter;
    const body = en && r.body_en ? r.body_en : r.body_de;
    const pub = r.published_at || r.updated_at;
    let html;
    return {
      slug: r.slug, kind: story ? "story" : "blog", title: en && r.title_en ? r.title_en : r.title_de,
      date: day(pub), updated: r.updated_at && day(r.updated_at) > day(pub) ? day(r.updated_at) : null,
      tags: tagsOf(r.tags), draft: false, archived: r.status === "archived", lang: en && r.body_en ? "en" : "de",
      summary: null, cover: null, series: story ? se.slug : null, seriesTitle: story ? (en && se.title_en ? se.title_en : se.title_de) : null,
      chapter: story ? r.chapter : null, wordCount: countWords(body), readingMinutes: readingTimeMinutes(body), d1: true,
      get html() { if (html === undefined) html = renderMarkdown(body); return html; },   // rendered on first use only
    };
  }).sort(byNewest);
}

export const FAIL_RETRY_MS = 5000;
// An edit clears only the isolate that handled it. Other isolates must check
// visibility and versions in D1 before returning cached prose or an RSS 304.
// A warm read needs just the IDs and versions, never the chapter bodies.
// Even if every published chapter is now inside a private series, D1 still
// owns the catalog. Keep a version marker in that case so we never switch
// back to a build-time copy of the same (now hidden) story. Only fetch the
// prose of visible chapters. toItems also checks the live parent.
const VISIBLE = "(i.series_id IS NULL OR s.status = 'live')";
const FROM = ` FROM writing_items AS i LEFT JOIN writing_series AS s ON s.id = i.series_id
  WHERE i.status IN ('live', 'archived')
  ORDER BY ${VISIBLE} DESC, i.id LIMIT 2000`;
const PUBLIC_FIELDS = ["kind","chapter","slug","title_de","title_en","body_de","body_en","tags","status","published_at","updated_at"]
  .map(k => `CASE WHEN ${VISIBLE} THEN i.${k} END AS ${k}`).join(", ");
const COLUMNS = "i.id, i.version, s.version AS parent_version";
const revision = rows => rows.map(r => [r.id, r.version, r.parent_version].join(".")).join(",");
let current = null, last = null, retryAt = 0, generation = 0;
export function purgeWriting(all = false) {
  generation++;
  current = null;
  retryAt = 0;
  if (all) last = null;
}

async function snapshot(env, now) {
  if (now < retryAt) return last;
  const before = current, seq = generation;
  try {
    if (before) {
      const check = await env.DB.prepare("SELECT " + COLUMNS + FROM).all();
      if (seq !== generation) return snapshot(env, now);
      if (revision(check.results) !== before.rev) {
        purgeWriting(true); // Never fall back to a known obsolete version.
        return snapshot(env, now);
      }
      if (now - before.at < WRITING_TTL_MS) return before;
    }
    const [s, i] = await env.DB.batch([
      env.DB.prepare("SELECT id, slug, title_de, title_en, status, sort FROM writing_series WHERE status = 'live' ORDER BY sort, id"),
      env.DB.prepare("SELECT " + COLUMNS + ", i.series_id, " + PUBLIC_FIELDS + FROM),
    ]);
    // A publish/withdraw can finish while a read is in flight.
    if (seq !== generation) return snapshot(env, now);
    const data = { at: now, series: s.results, items: i.results, rev: revision(i.results), by: {} };
    current = last = data;
    return data;
  } catch {
    if (seq !== generation) return snapshot(env, now);
    retryAt = now + FAIL_RETRY_MS;
    return last;
  }
}

function index(data, lang) {
  const key = lang === "en" ? "en" : "de";
  return data.by[key] ??= toItems(data.series, data.items, key);
}

/** Share the current D1 publication across both languages and the feeds. */
export async function writingIndex(env, lang, fallback, now = Date.now()) {
  const data = await snapshot(env, now);
  return data?.items.length ? index(data, lang) : fallback;
}

export async function writingFeeds(env, fallback, now = Date.now()) {
  const data = await snapshot(env, now);
  if (!data?.items.length) return fallback;
  if (!data.feeds) {
    const writing = index(data, "de"), grouped = new Map();
    for (const w of writing) if (w.kind === "story") { if (!grouped.has(w.series)) grouped.set(w.series, []); grouped.get(w.series).push(w); }
    const series = [...grouped].map(([slug, ch]) => { const o = ch.slice().sort((a, b) => a.chapter - b.chapter); return { slug, title: o[0].seriesTitle || slug, chapters: o.map((c) => c.slug), count: o.length }; });
    data.feeds = buildFeeds({ writing, series, site: SITE, t: makeT });
  }
  return data.feeds;
}

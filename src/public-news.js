// Changelog and RSS read current, public publications directly. A withdrawal
// must disappear on the next request, including from the English feed.
import { PART } from "../public/design/studio-format.js";
import { RESERVED_SLUGS, SQL_WHITESPACE } from "./blog.js";
import { blogCoverPath } from "./blog-cover.js";

const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
const perSource = 30; // One source may supply all 30 entries in the RSS feed.
const pathPart = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
const title = value => typeof value === "string" ? value.trim() : "";

// Keep full posts, raw media metadata, preview tokens and account fields in D1.
// The author's own summary and cover reach readers (a feed item reads like the post's teaser); the body never does.
const blog = `SELECT slug, title_de, title_en, published_at, length(body_de) AS de_len,
    CASE WHEN trim(body_en, ${SQL_WHITESPACE}) <> '' THEN length(body_en) END AS en_len,
    summary_de, summary_en, c.cover_key, c.width AS cover_w, c.height AS cover_h, c.alt AS cover_alt
  FROM blog_posts LEFT JOIN blog_covers AS c ON c.post_id = blog_posts.id
  WHERE status = 'published' AND published_at BETWEEN 1 AND ?
    AND trim(body_de, ${SQL_WHITESPACE}) <> ''
  ORDER BY published_at DESC, slug LIMIT ${perSource}`;

// Same publication and upload-completion check as releases() in studio-api.js.
// For archived releases only the retained preview parts belong in local storage.
const music = `SELECT id, kind, published_at, json_extract(meta, '$.title') AS title,
    json_extract(meta, '$.bpm') AS bpm
  FROM studio_items WHERE state = 'live' AND kind IN ('track','loop') AND published_at BETWEEN 1 AND ?
    AND json_valid(meta) AND json_valid(files) AND json_array_length(files) > 0
    AND NOT EXISTS (SELECT 1 FROM json_each(studio_items.files) AS f
      WHERE f.type <> 'object' OR json_type(f.value, '$.parts') IS NOT 'array'
        OR coalesce(json_extract(f.value, '$.kept'), json_extract(f.value, '$.bytes'), 0) <= 0
        OR json_array_length(f.value, '$.parts') IS NOT
          ((coalesce(json_extract(f.value, '$.kept'), json_extract(f.value, '$.bytes')) + ${PART - 1}) / ${PART}))
  ORDER BY published_at DESC, id LIMIT ${perSource}`;

const writing = `SELECT w.slug, w.kind, w.chapter, w.title_de, w.title_en, w.published_at,
    s.slug AS series, s.title_de AS series_de, s.title_en AS series_en,
    trim(w.body_de, ${SQL_WHITESPACE}) <> '' AS has_de,
    trim(w.body_en, ${SQL_WHITESPACE}) <> '' AS has_en
  FROM writing_items AS w LEFT JOIN writing_series AS s ON w.series_id = s.id
  WHERE w.status = 'live' AND w.published_at BETWEEN 1 AND ?
    AND ((w.kind = 'story' AND s.status = 'live' AND w.chapter BETWEEN 1 AND 999)
      OR (w.kind = 'short' AND w.series_id IS NULL AND w.chapter IS NULL))
  ORDER BY w.published_at DESC, w.slug LIMIT ${perSource}`;

// Without blog_covers (before migration 0028) the posts still reach the feed, only without their cover.
const blogNoCover = blog.replace(/, c\.cover_key[^\r\n]*\r?\n/, "\n").replace(/ LEFT JOIN blog_covers AS c ON [^\r\n]*/, "");

async function rows(db, sql, now) {
  try {
    return (await db.prepare(sql).bind(now).all()).results;
  } catch (e) {
    if (sql === blog && /no such table: (?:main\.)?blog_covers\b/i.test(e.message)) return rows(db, blogNoCover, now);
    // Older databases may have only some of the publication tables.
    if (/no such table: (?:main\.)?(?:blog_posts|studio_items|writing_items|writing_series)\b/i.test(e.message)) return [];
    throw e;
  }
}

export async function publicNews(env, lang) {
  if (!env?.DB) return [];
  const en = lang === "en", base = en ? "/en" : "", now = Date.now();
  const [posts, releases, items] = await Promise.all([
    rows(env.DB, blog, now), env.STUDIO_AUDIO ? rows(env.DB, music, now) : [], rows(env.DB, writing, now)
  ]);
  const events = [];
  function add(row, area, name, text, path, more = null) {
    const { published_at } = row;
    if (!name || !Number.isSafeInteger(published_at)) return;
    events.push({ day: day.format(published_at), area, title: name, text, href: base + path,
      id: area + "-" + (row.slug || row.id), published_at, ...more });
  }
  for (const p of posts) {
    if (!pathPart.test(p.slug) || RESERVED_SLUGS.includes(p.slug)) continue;
    const translated = en && title(p.title_en) && p.en_len;
    const minutes = Math.max(1, Math.round((translated ? p.en_len : p.de_len) / 1200));
    const text = en ? minutes + " min read" + (translated ? "" : ", in German") : minutes + " Min. Lesezeit";
    // For feeds: the summary of the language shown and the cover (served by /api/blog/cover while the post is public).
    const summary = title(translated ? p.summary_en : p.summary_de).replace(/\s+/g, " ").slice(0, 400);
    const photo = p.cover_key && p.cover_w > 0 && p.cover_h > 0 ? { path: blogCoverPath({ slug: p.slug, cover: { key: p.cover_key } }),
      width: p.cover_w, height: p.cover_h, alt: title(p.cover_alt) } : null;
    add(p, "blog", title(translated ? p.title_en : p.title_de), text, "/blog/" + p.slug, { ...(summary && { summary }), ...(photo && { photo }) });
  }
  for (const r of releases) {
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(r.id)) continue;
    const type = r.kind === "track" ? "Track" : "Loop";
    const bpm = Number.isFinite(r.bpm) && r.bpm >= 1 && r.bpm <= 999 ? ", " + r.bpm + " BPM" : "";
    add(r, "music", title(r.title), type + bpm, "/music?" + r.kind + "=" + r.id);
  }
  for (const w of items) {
    if (!pathPart.test(w.slug) || !(w.has_de || en && w.has_en)) continue;
    const name = en && title(w.title_en) || title(w.title_de);
    const language = en && !w.has_en ? ", in German" : "";
    if (w.kind === "short") {
      add(w, "stories", name, (en ? "Short read" : "Kurztext") + language, "/writing/" + w.slug);
    } else {
      const series = en && title(w.series_en) || title(w.series_de);
      if (!series || !pathPart.test(w.series) || !Number.isInteger(w.chapter)) continue;
      const text = series + (en ? ", Chapter " : ", Kapitel ") + w.chapter + language;
      add(w, "stories", name, text, "/writing/" + w.series + "/" + w.chapter);
    }
  }
  return events.sort((a, b) => b.published_at - a.published_at || a.id.localeCompare(b.id));
}

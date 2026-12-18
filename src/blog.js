// Blog (roadmap Phase 4), back end: storage in D1 (migrations/0016_blog.sql), public posts API,
// admin-only editor API, server-side Markdown rendering and RSS. The pages are deliberately plain:
// the UI gets redone after the design-language reset (Nils, 07.11.).
//
// Safety:
//   - Markdown is rendered with src/markdown.js: raw HTML is escaped, links are limited to
//     http(s)/mailto/relative, images only from /content-assets/. Titles, summaries and tags are
//     always escaped on output.
//   - Every editor route checks the admin server-side (verified mc_links row + rank "admin", the
//     same rule as the VIP panel) and fails closed. Writes need the site's own Origin.
//     Post data is JSON, the optional cover is a bounded JPEG (migration 0028).
//   - Drafts are only readable by the admin or with the post's secret preview token.
import { renderMarkdown, escapeHtml as esc, htmlToText } from "./markdown.js";
import { xmlEscape, cdata, rfc822Time, feedEtag, matchesEtag } from "./feed.js";
import { AV } from "./asset-version.js";
import { isAdmin, WRITING_BODY_MAX } from "./admin.js";
import { changeCover, blogCoverPath } from "./blog-cover.js";
import { putContentImage, serveContentImage } from "./content-image.js";
import { versionStatements, dropVersions, versionsApi } from "./text-versions.js";

export const CATEGORIES = ["bauen", "server", "musik", "notizen"];
export const STATUSES = ["draft", "published", "withdrawn"];
export const LIMITS = { slug: 80, title: 140, summary: 400, body: 100_000, tags: 8, tag: 32, query: 60, request: 300_000 };
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
// Slugs that are routes of their own under /blog/ (editor, feed); a post may never take them.
export const RESERVED_SLUGS = ["admin", "feed", "feed-xml", "rss"];
const slugOk = (x) => SLUG.test(x) && !RESERVED_SLUGS.includes(x);
const ID = /^[0-9a-f-]{36}$/;
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
const CAT_LABEL = { bauen: "Devlogs", server: "Server", musik: "Musik", notizen: "Notizen" };
const CAT_LABEL_EN = { bauen: "Devlogs", server: "Server", musik: "Music", notizen: "Notes" };

/** "Über Häuser & Bäume" -> "ueber-haeuser-baeume" (max 80 chars, may be empty). */
export function slugify(s) {
  return String(s ?? "")
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, LIMITS.slug).replace(/-+$/g, "");
}

const str = (v, max) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n") : v == null ? "" : null)?.slice(0, max + 1) ?? null;

/**
 * Validate an editor payload. Only known fields are taken; everything is length-checked.
 * Returns `{ post }` with the fields that were present, or `{ error }`.
 */
export function cleanPost(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "invalid_body" };
  const out = {};
  for (const [k, max] of [["title_de", LIMITS.title], ["summary_de", LIMITS.summary], ["body_de", LIMITS.body], ["title_en", LIMITS.title], ["summary_en", LIMITS.summary], ["body_en", LIMITS.body]]) {
    if (!(k in b)) continue;
    const v = str(b[k], max);
    if (v === null) return { error: `${k}: text expected` };
    if (v.length > max) return { error: `${k}: max ${max} characters` };
    out[k] = k.startsWith("body") ? v : v.trim();
  }
  if ("slug" in b) {
    const s = String(b.slug ?? "").trim().toLowerCase();
    if (!SLUG.test(s)) return { error: "slug: a-z, 0-9 and -, 1-80 characters" };
    if (RESERVED_SLUGS.includes(s)) return { error: `slug: "${s}" is reserved` };
    out.slug = s;
  }
  if ("category" in b) {
    if (!CATEGORIES.includes(b.category)) return { error: `category: one of ${CATEGORIES.join("|")}` };
    out.category = b.category;
  }
  if ("tags" in b) {
    if (!Array.isArray(b.tags) || b.tags.length > LIMITS.tags) return { error: `tags: up to ${LIMITS.tags}` };
    const tags = [];
    for (const t of b.tags) {
      const v = typeof t === "string" ? t.trim().toLowerCase().replace(/\s+/g, " ") : "";
      if (!v || v.length > LIMITS.tag || /[<>"'&,]/.test(v)) return { error: `tags: 1-${LIMITS.tag} characters, no <>"'&,` };
      if (!tags.includes(v)) tags.push(v);
    }
    out.tags = tags;
  }
  return { post: out };
}

/** Why a post can't be published yet, or null. */
export function publishProblem(p) {
  if (!p.title_de) return "title_de missing";
  if (!p.body_de || !p.body_de.trim()) return "body_de missing";
  if (!slugOk(p.slug || "")) return "slug invalid";
  if (!CATEGORIES.includes(p.category)) return "category invalid";
  return null;
}

/** Render Markdown to safe HTML; h2-h4 get stable ids, collected as table of contents. */
export function renderBody(md) {
  const html = renderMarkdown(md);
  const toc = [], seen = new Map();
  const out = html.replace(/<h([2-4])>([\s\S]*?)<\/h\1>/g, (_, level, inner) => {
    const text = htmlToText(inner);
    const base = "h-" + (slugify(text) || "abschnitt");
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    const id = n === 1 ? base : `${base}-${n}`;
    toc.push({ level: Number(level), id, text });
    return `<h${level} id="${id}">${inner}</h${level}>`;
  });
  return { html: out, toc };
}

const parseTags = (s) => { try { const a = JSON.parse(s || "[]"); return Array.isArray(a) ? a.filter((x) => typeof x === "string") : []; } catch { return []; } };
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => "\\" + c);

// Words only one of the two languages uses (no "die", "in", "was", "an"), to tell which language the served text is
// really in. A German-field body can hold English text (and the other way round): the feed's dc:language and the
// page's lang attribute follow the text, not the column.
const EN_WORDS = new Set("the and of to that you with are this but have your they what for not from will would about can it its his her been".split(" "));
const DE_WORDS = new Set("der die das und nicht ich ein eine mit für auf ist wir auch sich dass wenn aber oder von zu den dem sind war wird noch nur mir mich".split(" "));
/** "de" or "en" for a text, or `fallback` when it is too short or not clear. Markup, code fences and links are ignored. */
export function detectLang(text, fallback = "de") {
  const words = String(text || "").replace(/```[\s\S]*?```|<[^>]*>|https?:\/\/\S+/g, " ").slice(0, 6000).toLowerCase().match(/[a-zäöüß']+/g) || [];
  let en = 0, de = 0;
  for (const w of words) { if (EN_WORDS.has(w)) en++; else if (DE_WORDS.has(w)) de++; }
  if (en + de < 12) return fallback;
  return en >= de * 2 ? "en" : de >= en * 2 ? "de" : fallback;
}

/** The time of a post: first publication, else creation (stable when the post is edited), else the last change (never nothing for a published post). */
export const postTime = (row) => Number(row.published_at) > 0 ? Number(row.published_at) : Number(row.created_at) > 0 ? Number(row.created_at) : Number(row.updated_at) > 0 ? Number(row.updated_at) : null;

/** A post in the reader's language: EN only when it has an EN title and body, else DE. */
export function localized(row, lang) {
  const en = lang === "en" && !!row.title_en && !!(row.body_en || "").trim();
  const body = en ? row.body_en : row.body_de;
  return {
    slug: row.slug, category: row.category, tags: parseTags(row.tags), status: row.status, cover: row.cover ?? null,
    lang: en ? "en" : "de", has_en: !!row.title_en && !!(row.body_en || "").trim(),
    title: en ? row.title_en : row.title_de,
    summary: (en ? row.summary_en : row.summary_de) || "",
    body,
    text_lang: (body || "").length >= 200 ? detectLang(body, en ? "en" : "de") : en ? "en" : "de",
    published_at: row.status === "published" ? postTime(row) : row.published_at || null, updated_at: row.updated_at,
  };
}

// No JPEG bytes in list, editor or reader queries. The list only needs lengths
// and an English-body flag to select the same language as the full post.
const POST_ROWS = "blog_posts AS p LEFT JOIN blog_covers AS c ON c.post_id = p.id";
const COVER_COLS = "c.cover_key, c.alt AS cover_alt, c.width AS cover_width, c.height AS cover_height";
// SQLite's trim defaults to ASCII spaces. Keep translation checks in the list
// and news consistent with String.trim() in localized(), including pasted NBSP.
export const SQL_WHITESPACE = "char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)";
const LIST_COLS = `id, length(body_de) AS de_len, length(body_en) AS en_len, slug, status, category, tags,
  title_de, summary_de, title_en, summary_en, published_at, updated_at,
  CASE WHEN trim(body_en, ${SQL_WHITESPACE}) <> '' THEN 'x' ELSE '' END AS body_en`;
function withCover({ cover_key: key, cover_alt: alt, cover_width: width, cover_height: height, ...post }) {
  return { ...post, cover: key ? { key, alt, width, height } : null };
}
const fmtDate = (ms, lang) => (ms ? new Date(ms).toLocaleDateString(lang === "en" ? "en-GB" : "de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium" }) : "");

/** Up to three other published posts for "Read next": same category (except Notizen) and shared tags first, then the
 *  newest. `all` is the published list (newest first, no bodies). */
export function relatedPosts(row, all, lang, n = 3) {
  const tags = new Set(parseTags(row.tags));
  const score = (r) => (r.category === row.category && r.category !== "notizen" ? 2 : 0) + parseTags(r.tags).filter((x) => tags.has(x)).length;
  const others = all.filter((r) => r.slug !== row.slug).map((r, i) => ({ r, s: score(r), i }));
  const pick = [...others.filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i), ...others.filter((x) => x.s === 0)].slice(0, n);
  return pick.map(({ r }) => { const p = localized({ ...r, body_de: "" }, lang); return { slug: p.slug, title: p.title, summary: p.summary, category: p.category, tags: p.tags, cover: p.cover, published_at: p.published_at, body_len: p.lang === "en" ? r.en_len : r.de_len }; });
}

/** Most reading-progress rows one user can have (every post and chapter they open; Gatekeeper #115). */
export const READS_CAP = 500;

export function makeBlog({ json, getUser, html, sitePage, rand, safeEq, MAIN, notFound, chapterExists = () => false, onReadEnd = async () => {} }) {
  const SITE = `https://${MAIN}`;
  // ---- admin check (fails closed) ----
  const admin = (req, env) => isAdmin(req, env, getUser);   // shared with the Verwaltung (src/admin.js)
  const originOk = (req) => { const o = req.headers.get("origin"); if (!o) return false; try { return new URL(o).hostname === MAIN; } catch { return false; } };
  async function readJson(req) {
    if (!/^application\/json\b/i.test(req.headers.get("content-type") || "")) return { err: [415, "json_expected"] };
    const t = await req.text();
    if (t.length > LIMITS.request) return { err: [413, "too_large"] };
    try { return { body: JSON.parse(t) }; } catch { return { err: [400, "invalid_json"] }; }
  }
  const deny = (s, e) => json({ error: e }, s);

  // ---- reads ----
  const LIST_CAP = 50;
  // Newest posts "Read next" picks from (same category and shared tags first).
  const RELATED_POOL = 12;
  const olderThan = (env, at) => env.DB.prepare("SELECT slug, title_de, title_en FROM blog_posts WHERE status='published' AND published_at < ? ORDER BY published_at DESC LIMIT 1").bind(at).first().catch(() => null);
  async function listPublished(env, { q = "", cat = "" } = {}) {
    let sql = `SELECT ${LIST_COLS}, ${COVER_COLS} FROM ${POST_ROWS} WHERE p.status = 'published'`;
    const args = [];
    if (CATEGORIES.includes(cat)) { sql += " AND category = ?"; args.push(cat); }
    const terms = String(q).trim().toLowerCase().slice(0, LIMITS.query).split(/\s+/).filter(Boolean).slice(0, 5);
    for (const t of terms) {
      const like = `%${likeEscape(t)}%`;
      sql += " AND (lower(title_de) LIKE ? ESCAPE '\\' OR lower(coalesce(title_en, '')) LIKE ? ESCAPE '\\' OR lower(tags) LIKE ? ESCAPE '\\')";
      args.push(like, like, like);
    }
    sql += ` ORDER BY published_at DESC LIMIT ${LIST_CAP}`;
    const { results } = await env.DB.prepare(sql).bind(...args).all();
    return results.map(withCover);
  }
  async function bySlug(env, slug) {
    if (!SLUG.test(slug)) return null;
    const row = await env.DB.prepare(`SELECT p.*, ${COVER_COLS} FROM ${POST_ROWS} WHERE p.slug = ?`).bind(slug).first();
    return row && withCover(row);
  }
  // Posts and covers have identical visibility rules, including after withdrawal.
  async function access(req, env, row, preview) {
    if (!row) return null;
    if (row.status === "published") return { row, priv: false };
    if (preview && TOKEN.test(preview) && row.preview_token && safeEq(preview, row.preview_token)) return { row, priv: true };
    if ((await admin(req, env)).user) return { row, priv: true };
    return null;
  }
  async function readable(req, env, slug, preview) {
    return access(req, env, await bySlug(env, slug), preview);
  }
  async function coverImage(req, env, slug, url) {
    const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
    const head = req.method === "HEAD";
    const missing = () => head ? new Response(null, {status: 404, headers}) : json({ error: "not_found" }, 404, headers);
    if (req.method !== "GET" && !head) return json({ error: "method_not_allowed" }, 405, headers);
    const key = url.searchParams.get("v");
    if (!slugOk(slug) || !key || !ID.test(key)) return missing();
    // Read the current version and its permissions in one snapshot. A key
    // identifies an image version and never grants access to a private post.
    const row = await env.DB.prepare(`SELECT p.status, p.preview_token, ${head ? "NULL AS jpeg" : "c.jpeg"}
      FROM blog_posts AS p JOIN blog_covers AS c ON c.post_id = p.id
      WHERE p.slug = ? AND c.cover_key = ?`).bind(slug, key).first();
    if (!await access(req, env, row, url.searchParams.get("preview"))) return missing();
    return new Response(head ? null : new Uint8Array(row.jpeg), { headers: { ...headers, "content-type": "image/jpeg" } });
  }
  // A draft opened with its preview link: the pictures in the text carry the token too, or they would not load.
  const tokenImages = (h, tok) => tok && TOKEN.test(tok) ? h.replace(/(src="\/api\/img\/[0-9a-f]{64})"/g, `$1?preview=${tok}"`) : h;
  const postJson = (row, lang, tok) => { const p = localized(row, lang); const r = renderBody(p.body); delete p.body; return { ...p, html: row.status === "published" ? r.html : tokenImages(r.html, tok), toc: r.toc }; };

  // ---- editor writes ----
  const now = () => Date.now();
  async function create(req, env, a) {
    const r = await readJson(req); if (r.err) return deny(...r.err);
    const c = cleanPost(r.body); if (c.error) return deny(400, c.error);
    const p = c.post;
    const title = p.title_de || "";
    let slug = p.slug || slugify(title) || "entwurf-" + now().toString(36);
    if (RESERVED_SLUGS.includes(slug)) slug = (slug + "-1").slice(0, LIMITS.slug);   // a post titled "Admin" gets admin-1
    const id = crypto.randomUUID(), t = now(), token = rand(24);
    try {
      await env.DB.prepare("INSERT INTO blog_posts (id, slug, status, category, tags, title_de, summary_de, body_de, title_en, summary_en, body_en, preview_token, author_id, created_at, updated_at) VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, slug, p.category || "notizen", JSON.stringify(p.tags || []), title, p.summary_de || "", p.body_de || "", p.title_en || null, p.summary_en || null, p.body_en || null, token, String(a.user.id), t, t).run();
    } catch (e) {
      if (/UNIQUE/i.test(String(e?.message || e))) return deny(409, "slug_taken");
      throw e;
    }
    return json({ id, slug, status: "draft", updated_at: t, preview_token: token }, 201);
  }
  // Save / autosave. `base` is the updated_at the editor loaded: a stale tab gets 409 instead of
  // silently overwriting newer text.
  async function save(req, env, id) {
    const r = await readJson(req); if (r.err) return deny(...r.err);
    const c = cleanPost(r.body); if (c.error) return deny(400, c.error);
    const base = Number(r.body.base);
    if (!Number.isSafeInteger(base)) return deny(400, "base: updated_at expected");
    const cur = await env.DB.prepare("SELECT status, updated_at, slug, category, title_de, body_de, title_en, body_en FROM blog_posts WHERE id = ?").bind(id).first();
    if (!cur) return deny(404, "not_found");
    if (cur.updated_at !== base) return json({ error: "conflict", updated_at: cur.updated_at }, 409);
    const p = c.post;
    if (cur.status === "published") { const prob = publishProblem({ ...cur, ...p }); if (prob) return deny(400, "published post: " + prob); }
    const keys = Object.keys(p);
    const t = Math.max(now(), base + 1);
    const sets = keys.map((k) => `${k} = ?`).concat("updated_at = ?").join(", ");
    const vals = keys.map((k) => (k === "tags" ? JSON.stringify(p[k]) : k.endsWith("_en") && p[k] === "" ? null : p[k]));
    try {
      // The text this save replaces is kept first (history, migration 0034), in the same batch and at the same revision.
      const kept = versionStatements(env, "post", id, { table: "blog_posts", where: "id = ? AND updated_at = ?", args: [id, base] }, cur, p, t, r.body.snapshot === true);
      const upd = env.DB.prepare(`UPDATE blog_posts SET ${sets} WHERE id = ? AND updated_at = ?`).bind(...vals, t, id, base);
      const res = kept.before.length ? (await env.DB.batch([...kept.before, upd, ...kept.after]))[kept.before.length] : await upd.run();
      if (!res?.meta?.changes) { const now2 = await env.DB.prepare("SELECT updated_at FROM blog_posts WHERE id = ?").bind(id).first(); return json({ error: "conflict", updated_at: now2?.updated_at ?? null }, 409); }
    } catch (e) {
      if (/UNIQUE/i.test(String(e?.message || e))) return deny(409, "slug_taken");
      throw e;
    }
    return json({ ok: true, updated_at: t });
  }
  async function setStatus(req, env, id) {
    const r = await readJson(req); if (r.err) return deny(...r.err);
    const status = r.body?.status, base = Number(r.body?.base);
    if (!STATUSES.includes(status)) return deny(400, `status: one of ${STATUSES.join("|")}`);
    // Like save(): only against the version the editor has, so a stale tab can't publish or withdraw.
    if (!Number.isSafeInteger(base)) return deny(400, "base: updated_at expected");
    const cur = await env.DB.prepare("SELECT * FROM blog_posts WHERE id = ?").bind(id).first();
    if (!cur) return deny(404, "not_found");
    if (cur.updated_at !== base) return json({ error: "conflict", updated_at: cur.updated_at }, 409);
    if (status === "published") { const prob = publishProblem(cur); if (prob) return deny(400, prob); }
    const t = Math.max(now(), base + 1);
    const res = await env.DB.prepare("UPDATE blog_posts SET status = ?, published_at = CASE WHEN ? = 'published' THEN coalesce(published_at, ?) ELSE published_at END, updated_at = ? WHERE id = ? AND updated_at = ?").bind(status, status, t, t, id, base).run();
    if (!res?.meta?.changes) return json({ error: "conflict" }, 409);
    return json({ ok: true, status, updated_at: t });
  }
  async function deletePost(req, env, id) {
    const r = await readJson(req); if (r.err) return deny(...r.err);
    const { base, confirm } = r.body || {};
    if (confirm !== id || !Number.isSafeInteger(base)) return deny(400, "confirmation_required");
    // Reactions use the UUID, reading progress uses the slug and covers cascade.
    // Every statement in this D1 transaction checks the SAME revision. A stale
    // editor must not remove any part of a newer post, even if its slug changed.
    const match = "FROM blog_posts WHERE id = ? AND updated_at = ?";
    const [,, removed] = await env.DB.batch([
      env.DB.prepare(`DELETE FROM blog_reactions WHERE post_id = (SELECT id ${match})`).bind(id, base),
      env.DB.prepare(`DELETE FROM blog_reads WHERE post_id = (SELECT 'blog:' || slug ${match})`).bind(id, base),
      env.DB.prepare(`DELETE ${match}`).bind(id, base),
      dropVersions(env, "post", id, "blog_posts"),
    ]);
    if (!removed.meta?.changes) {
      const current = await env.DB.prepare("SELECT updated_at FROM blog_posts WHERE id = ?").bind(id).first();
      return current ? deny(409, "conflict") : deny(404, "not_found");
    }
    return json({ ok: true, deleted: id });
  }
  async function rotateToken(env, id) {
    const token = rand(24);
    const res = await env.DB.prepare("UPDATE blog_posts SET preview_token = ? WHERE id = ?").bind(token, id).run();
    return res?.meta?.changes ? json({ preview_token: token }) : deny(404, "not_found");
  }

  // ---- API router: /api/blog… ----
  async function api(p, req, env, url) {
    if (p === "/api/blog/react" || p === "/api/blog/progress") return readerApi(p, req, env);
    if (p.startsWith("/api/blog/cover/")) return coverImage(req, env, p.slice("/api/blog/cover/".length), url);
    if (p === "/api/blog" || p.startsWith("/api/blog/post/")) {
      if (req.method !== "GET") return deny(405, "method_not_allowed");
      const lang = url.searchParams.get("lang") === "en" ? "en" : "de";
      if (p === "/api/blog") {
        const rows = await listPublished(env, { q: url.searchParams.get("q") || "", cat: url.searchParams.get("cat") || "" });
        return json({ posts: rows.map((r) => localized({ ...r, body_de: "" }, lang)).map(({ body, ...x }) => x) });
      }
      const got = await readable(req, env, p.slice("/api/blog/post/".length), url.searchParams.get("preview"));
      if (!got) return deny(404, "not_found");
      return json(postJson(got.row, lang, url.searchParams.get("preview")), 200, got.priv ? { "cache-control": "private, no-store" } : {});
    }
    if (!p.startsWith("/api/blog/admin")) return null;
    const a = await admin(req, env);
    if (a.err) return deny(a.err, a.err === 401 ? "login_required" : "admin_only");
    if (req.method !== "GET" && !originOk(req)) return deny(403, "bad_origin");
    const rest = p.slice("/api/blog/admin".length);
    if (rest === "/posts") {
      if (req.method === "GET") {
        const { results } = await env.DB.prepare("SELECT id, slug, status, category, tags, title_de, title_en, published_at, updated_at FROM blog_posts ORDER BY updated_at DESC LIMIT 200").all();
        return json({ posts: (results || []).map((r) => ({ ...r, tags: parseTags(r.tags) })) });   // tags for the editor's list search
      }
      if (req.method === "POST") return create(req, env, a);
      return deny(405, "method_not_allowed");
    }
    if (rest === "/render") {
      if (req.method !== "POST") return deny(405, "method_not_allowed");
      const r = await readJson(req); if (r.err) return deny(...r.err);
      const md = typeof r.body?.md === "string" ? r.body.md : "";
      // The writing editor accepts longer texts and uses the plain chapter
      // renderer. Never show a truncated preview as if it were the full draft.
      const writing = r.body?.kind === "writing";
      if (md.length > (writing ? WRITING_BODY_MAX : LIMITS.body)) return deny(413, "too_large");
      return json(writing ? { html: renderMarkdown(md) } : renderBody(md), 200, { "cache-control": "private, no-store" });
    }
    if (rest === "/images") {
      // One picture for the post or the text the editor has open: ?post=<uuid> or ?item=<id>.
      if (req.method !== "PUT") return deny(405, "method_not_allowed");
      const post = url.searchParams.get("post"), item = url.searchParams.get("item");
      if (post && !item && ID.test(post)) return putContentImage(req, env, { post }, json);
      if (item && !post && /^[1-9][0-9]{0,8}$/.test(item)) return putContentImage(req, env, { item: Number(item) }, json);
      return deny(400, "owner_expected");
    }
    if (rest === "/versions" || rest.startsWith("/versions/")) return versionsApi(rest, req, env, url, json, deny);
    const m = /^\/posts\/([0-9a-f-]{36})(\/status|\/preview-token|\/cover)?$/.exec(rest);
    if (!m || !ID.test(m[1])) return deny(404, "not_found");
    const [, id, sub] = m;
    if (!sub && req.method === "GET") {
      const row = await env.DB.prepare(`SELECT p.*, ${COVER_COLS} FROM ${POST_ROWS} WHERE p.id = ?`).bind(id).first();
      return row ? json({ ...withCover(row), tags: parseTags(row.tags) }) : deny(404, "not_found");
    }
    if (sub === "/cover" && (req.method === "PUT" || req.method === "DELETE")) return changeCover(req, env, id, json);
    if (!sub && req.method === "PUT") return save(req, env, id);
    if (!sub && req.method === "DELETE") return deletePost(req, env, id);
    if (sub === "/status" && req.method === "POST") return setStatus(req, env, id);
    if (sub === "/preview-token" && req.method === "POST") return rotateToken(env, id);
    return deny(405, "method_not_allowed");
  }

  // ---- pages (minimal markup; restyled after the design reset) ----
  const href = (lang, path) => (lang === "en" ? "/en" + path : path);
  const T = (lang) => (lang === "en"
    ? { list: "Blog", search: "Search", searchLabel: "Search title or tags", all: "All", none: "No posts yet.", noHits: "No posts match.", cats: "Categories", toc: "Contents", reply: "Reply in the guestbook", back: "All posts", draft: "Preview (not published)", other: "Deutsch", rss: "RSS feed" }
    : { list: "Blog", search: "Suchen", searchLabel: "Titel oder Tags suchen", all: "Alle", none: "Noch keine Beiträge.", noHits: "Keine passenden Beiträge.", cats: "Kategorien", toc: "Inhalt", reply: "Im Gästebuch antworten", back: "Alle Beiträge", draft: "Vorschau (nicht veröffentlicht)", other: "English", rss: "RSS-Feed" });
  const catLabel = (c, lang) => (lang === "en" ? CAT_LABEL_EN : CAT_LABEL)[c] || c;
  // Self-referencing canonical per language; hreflang de/en/x-default only where both languages exist (x-default = the German URL).
  const langMeta = (bare, lang, both) => {
    const u = (l) => `${SITE}${l === "en" ? "/en" : ""}${bare}`;
    return { canonicalTo: u(lang), hreflangs: both ? [{ hreflang: "de", href: u("de") }, { hreflang: "en", href: u("en") }, { hreflang: "x-default", href: u("de") }] : [] };
  };
  const rssLink = lang => `<link rel="alternate" type="application/rss+xml" title="Blog · NwebNotFound" href="${href(lang, "/blog/feed.xml")}">`;

  async function listPage(req, env, url, lang) {
    const t = T(lang), q = String(url.searchParams.get("q") || "").slice(0, LIMITS.query), cat = url.searchParams.get("cat") || "";
    const rows = await listPublished(env, { q, cat });
    const cats = [["", t.all], ...CATEGORIES.map((c) => [c, catLabel(c, lang)])].map(([c, l]) => `<a href="${href(lang, "/blog")}${c ? "?cat=" + c : ""}"${c === cat || (!c && !CATEGORIES.includes(cat)) ? ' aria-current="page"' : ""}>${esc(l)}</a>`).join(" · ");
    const items = rows.map((r) => localized({ ...r, body_de: "" }, lang)).map((p) => `<li><article><h2><a href="${href(lang, "/blog/" + p.slug)}">${esc(p.title)}</a></h2><p><small>${esc(catLabel(p.category, lang))} · <time datetime="${new Date(p.published_at).toISOString()}">${esc(fmtDate(p.published_at, lang))}</time>${p.tags.length ? " · " + p.tags.map(esc).join(", ") : ""}</small></p>${p.summary ? `<p>${esc(p.summary)}</p>` : ""}</article></li>`).join("");
    const body = `<div class="blog"><h1>${t.list}</h1><form role="search" method="get" action="${href(lang, "/blog")}"><label>${t.searchLabel} <input type="search" name="q" value="${esc(q)}" maxlength="${LIMITS.query}"></label>${CATEGORIES.includes(cat) ? `<input type="hidden" name="cat" value="${cat}">` : ""} <button type="submit">${t.search}</button></form><nav aria-label="${t.cats}"><p>${cats}</p></nav>${items ? `<ul class="blog-list">${items}</ul>` : `<p>${q || CATEGORIES.includes(cat) ? t.noHits : t.none}</p>`}<p><a href="${href(lang, "/blog/feed.xml")}">${t.rss}</a></p></div>`;
    return html(sitePage({ lang, bare: "/blog", title: "Blog · NwebNotFound", desc: lang === "en" ? "Posts by Nils." : "Beiträge von Nils.", body, head: rssLink(lang), ...langMeta("/blog", lang, true) }));
  }

  async function postPage(req, env, url, lang, slug) {
    const got = await readable(req, env, slug, url.searchParams.get("preview"));
    if (!got) return notFound(false, req);
    const p = postJson(got.row, lang, url.searchParams.get("preview")), t = T(p.lang);
    const toc = p.toc.length > 1 ? `<nav class="blog-toc" aria-label="${t.toc}"><h2>${t.toc}</h2><ol>${p.toc.map((h) => `<li class="l${h.level}"><a href="#${h.id}">${esc(h.text)}</a></li>`).join("")}</ol></nav>` : "";
    const keep = got.priv && url.searchParams.get("preview") ? "?preview=" + encodeURIComponent(url.searchParams.get("preview")) : "";
    const other = p.has_en ? `<p><a href="${p.lang === "en" ? "/de/blog/" + p.slug : "/en/blog/" + p.slug}${keep}" hreflang="${p.lang === "en" ? "de" : "en"}">${p.lang === "en" ? "Deutsch" : "English"}</a></p>` : "";
    const when = p.published_at ? `<time datetime="${new Date(p.published_at).toISOString()}">${esc(fmtDate(p.published_at, p.lang))}</time> · ` : "";
    const body = `<div class="blog"><article class="blog-post" lang="${p.lang}">${got.priv && p.status !== "published" ? `<p role="status"><strong>${t.draft}</strong></p>` : ""}<p><a href="${href(lang, "/blog")}">← ${t.back}</a></p><h1>${esc(p.title)}</h1><p><small>${when}${esc(catLabel(p.category, p.lang))}${p.tags.length ? " · " + p.tags.map(esc).join(", ") : ""}</small></p>${other}${toc}<div class="blog-body">${p.html}</div><p><a href="/chirp?tab=guestbook">${t.reply}</a></p></article></div>`;
    const head = (got.priv ? `<meta name="robots" content="noindex">` : "") + rssLink(lang);
    return html(sitePage({ lang: p.lang, bare: "/blog/" + p.slug, title: `${p.title} · Blog · NwebNotFound`, desc: p.summary || htmlToText(p.html).slice(0, 160), body, head, ...langMeta("/blog/" + p.slug, p.lang, p.has_en && !got.priv) }), 200, got.priv ? { "cache-control": "private, no-store" } : {});
  }

  // The unprefixed subscription always stays German, regardless of the reader's
  // cookies. Keep its original GUIDs. Only public, current assets enter RSS.
  async function feed(req, env, lang) {
    if (!["GET", "HEAD"].includes(req.method)) return new Response(null, {status: 405, headers: { Allow: "GET, HEAD" }});
    const { results } = await env.DB.prepare(`SELECT p.slug, p.title_de, p.title_en, p.body_de, p.body_en,
      p.tags, p.category, p.status, p.published_at, p.updated_at, p.created_at, ${COVER_COLS} FROM ${POST_ROWS}
      WHERE p.status='published' ORDER BY coalesce(p.published_at, p.created_at) DESC, p.id DESC LIMIT 30`).all();
    const base = SITE + href(lang, "/blog");
    const lines = ['<?xml version="1.0" encoding="utf-8"?>',
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">', "<channel>",
      "<title>Blog · NwebNotFound</title>", `<link>${base}</link>`,
      `<description>${lang === "en" ? "Posts by Nils." : "Beiträge von Nils."}</description>`, `<language>${lang}</language>`,
      `<atom:link href="${base}/feed.xml" rel="self" type="application/rss+xml"/>`];
    for (const row of results) {
      const p = localized(withCover(row), lang);
      const u = xmlEscape(base + "/" + p.slug);
      const picture = p.cover ? `<p><img src="${esc(SITE + blogCoverPath(p))}" alt="${esc(p.cover.alt)}"></p>` : "";
      lines.push("<item>", `<title>${xmlEscape(p.title)}</title>`, `<link>${u}</link>`, `<guid isPermaLink="true">${u}</guid>`,
        ...(rfc822Time(p.published_at) ? [`<pubDate>${rfc822Time(p.published_at)}</pubDate>`] : []), "<dc:creator>Nils</dc:creator>", `<dc:language>${p.text_lang}</dc:language>`,
        `<description>${cdata(picture + renderBody(p.body).html)}</description>`,
        ...[...(p.category === "notizen" ? [] : [catLabel(p.category, p.lang)]), ...p.tags].map(tag => `<category>${xmlEscape(tag)}</category>`), "</item>");
    }
    const xml = [...lines, "</channel>", "</rss>", ""].join("\n");
    const etag = feedEtag(xml);
    const headers = { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, no-cache", etag };
    if (matchesEtag(req.headers.get("if-none-match"), etag)) return new Response(null, { status: 304, headers });
    return new Response(req.method === "HEAD" ? null : xml, { headers });
  }

  /** Pages under /blog (bare path, language already split off). Returns null for other paths. */
  async function page(bare, req, env, url, lang) {
    if (bare === "/blog") return listPage(req, env, url, lang);
    if (bare === "/blog/feed.xml") return feed(req, env, url.pathname.startsWith("/en/") ? "en" : "de");
    if (bare === "/blog/admin" || bare.startsWith("/blog/admin/")) return notFound(false, req);   // the editor is the NwebOS window (src/worker.js); a non-GET or an unknown id ends here
    if (bare.startsWith("/blog/")) return postPage(req, env, url, lang, bare.slice(6));
    return null;
  }

  // ---- NwebOS windows (src/nwebos-apps.js): data, reactions, reading progress ----
  const KINDS = ["heart", "star", "sun"];
  async function hearts(env, ids) {
    if (!ids.length) return {};
    const { results } = await env.DB.prepare(`SELECT post_id, COUNT(*) AS n FROM blog_reactions WHERE kind = 'heart' AND post_id IN (${ids.map(() => "?").join(",")}) GROUP BY post_id`).bind(...ids).all();
    return Object.fromEntries((results || []).map((r) => [r.post_id, r.n]));
  }
  async function reactions(env, id, uid) {
    const { results } = await env.DB.prepare("SELECT kind, COUNT(*) AS n FROM blog_reactions WHERE post_id = ? GROUP BY kind").bind(id).all();
    const out = { heart: 0, star: 0, sun: 0, mine: new Set() };
    for (const r of results || []) out[r.kind] = r.n;
    if (uid) { const { results: m } = await env.DB.prepare("SELECT kind FROM blog_reactions WHERE post_id = ? AND discord_id = ?").bind(id, String(uid)).all(); for (const r of m || []) out.mine.add(r.kind); }
    return out;
  }
  const os = {
    /** Published posts for the Blog window: [{ slug, category, tags, title, summary, published_at, body_len, hearts }]. */
    async list(env, lang) {
      const rows = await listPublished(env);
      const h = await hearts(env, rows.map((r) => r.id)).catch(() => ({}));
      return rows.map((r) => {
        const post = localized({ ...r, body_de: "" }, lang);
        return { ...post, body_len: post.lang === "en" ? r.en_len : r.de_len, hearts: h[r.id] || 0 };
      });
    },
    /** One post for the reader window, or null (unknown, or a draft without the right token). */
    async post(req, env, slug, preview, lang) {
      const got = await readable(req, env, slug, preview);
      if (!got) return null;
      const u = await getUser(req, env).catch(() => null);
      const p = postJson(got.row, lang, preview);
      const rx = got.priv ? { heart: 0, star: 0, sun: 0, mine: new Set() } : await reactions(env, got.row.id, u && u.id).catch(() => ({ heart: 0, star: 0, sun: 0, mine: new Set() }));
      let older = null, newer = null, related = [];
      if (!got.priv && got.row.published_at) {
        // Two index lookups (one row each) for Older/Newer and one short newest-first read for "Read next":
        // about RELATED_POOL rows per view instead of the whole 50-post list (Cloudflare free tier).
        const at = got.row.published_at;
        [older, newer, related] = await Promise.all([
          olderThan(env, at),
          env.DB.prepare("SELECT slug, title_de, title_en FROM blog_posts WHERE status='published' AND published_at > ? ORDER BY published_at ASC LIMIT 1").bind(at).first().catch(() => null),
          env.DB.prepare(`SELECT ${LIST_COLS}, ${COVER_COLS} FROM ${POST_ROWS} WHERE p.status = 'published' AND p.slug <> ? ORDER BY published_at DESC LIMIT ${RELATED_POOL}`).bind(got.row.slug).all()
            .then(({ results }) => relatedPosts(got.row, results.map(withCover), lang)).catch(() => []),
        ]);
      }
      const t = (r) => r && { slug: r.slug, title: lang === "en" && r.title_en ? r.title_en : r.title_de };
      const body = p.lang === "en" ? got.row.body_en : got.row.body_de;
      return { post: { ...p, body_len: (body || "").length }, rx, older: t(older), newer: t(newer), related, priv: got.priv, signedIn: !!u };
    },
    /** The signed-in reader's progress, newest first: [{ key, pct }]. */
    async reads(env, uid, limit = 6) {
      const { results } = await env.DB.prepare("SELECT post_id, pct FROM blog_reads WHERE discord_id = ? ORDER BY updated_at DESC LIMIT ?").bind(String(uid), limit).all();
      return results || [];
    },
    async titles(env, slugs) {
      if (!slugs.length) return {};
      const { results } = await env.DB.prepare(`SELECT slug, title_de, title_en FROM blog_posts WHERE status='published' AND slug IN (${slugs.map(() => "?").join(",")})`).bind(...slugs).all();
      return Object.fromEntries((results || []).map((r) => [r.slug, r]));
    },
  };
  // POST /api/blog/react { slug, kind }: toggle one reaction (signed in, one per kind and account). POST /api/blog/progress
  // { key, pct }: "blog:<slug>" or "writing:<series>:<n>", 0..100, highest value kept. Both need the site's Origin and JSON.
  async function readerApi(p, req, env) {
    if (req.method !== "POST") return deny(405, "method_not_allowed");
    if (!originOk(req)) return deny(403, "bad_origin");
    const u = await getUser(req, env).catch(() => null);
    if (!u) return deny(401, "login_required");
    const r = await readJson(req); if (r.err) return deny(...r.err);
    if (p === "/api/blog/react") {
      const slug = String(r.body?.slug || ""), kind = String(r.body?.kind || "");
      if (!KINDS.includes(kind)) return deny(400, "kind: heart|star|sun");
      const row = await bySlug(env, slug);
      if (!row || row.status !== "published") return deny(404, "not_found");
      const had = await env.DB.prepare("SELECT 1 FROM blog_reactions WHERE post_id=? AND discord_id=? AND kind=?").bind(row.id, String(u.id), kind).first();
      if (had) await env.DB.prepare("DELETE FROM blog_reactions WHERE post_id=? AND discord_id=? AND kind=?").bind(row.id, String(u.id), kind).run();
      else await env.DB.prepare("INSERT OR IGNORE INTO blog_reactions (post_id, discord_id, kind, created_at) SELECT id, ?, ?, ? FROM blog_posts WHERE id = ? AND status = 'published'").bind(String(u.id), kind, Date.now(), row.id).run();
      const rx = await reactions(env, row.id, u.id);
      // `on` from the stored state: before migration 0017 an INSERT OR IGNORE of "sun" is dropped by the CHECK
      return json({ ok: true, on: rx.mine.has(kind), counts: { heart: rx.heart, star: rx.star, sun: rx.sun } });
    }
    const key = String(r.body?.key || ""), pct = Math.round(Number(r.body?.pct));
    if (!/^(?:blog:[a-z0-9-]{1,80}|writing:[a-z0-9-]{1,80}:\d{1,3})$/.test(key) || !(pct >= 0 && pct <= 100)) return deny(400, "invalid");
    // only for something that exists: a published post or a chapter in content/ (no free-form keys)
    const post = key.startsWith("blog:") ? await bySlug(env, key.slice(5)) : null;
    if (key.startsWith("blog:")) { if (post?.status !== "published") return deny(404, "not_found"); }
    else { const [, s, n] = key.split(":"); if (!(await chapterExists(env, s, Number(n)))) return deny(404, "not_found"); }
    const known = await env.DB.prepare("SELECT 1 FROM blog_reads WHERE discord_id = ? AND post_id = ?").bind(String(u.id), key).first();
    if (!known) {
      const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM blog_reads WHERE discord_id = ?").bind(String(u.id)).first();
      if ((c?.n || 0) >= READS_CAP) return deny(429, "too_many_reads");
    }
    // A read already in flight must not recreate progress after deletion or slug reuse.
    const values = post ? "SELECT ?, ?, ?, ? FROM blog_posts WHERE id = ? AND slug = ? AND status = 'published'" : "VALUES (?, ?, ?, ?)";
    const saved = await env.DB.prepare(`INSERT INTO blog_reads (discord_id, post_id, pct, updated_at) ${values} ON CONFLICT(discord_id, post_id) DO UPDATE SET pct = MAX(pct, excluded.pct), updated_at = excluded.updated_at`)
      .bind(String(u.id), key, pct, Date.now(), ...(post ? [post.id, post.slug] : [])).run();
    if (post && !saved.meta?.changes) return deny(404, "not_found");
    const first = pct >= 100 && await onReadEnd(env, u.id).catch(() => false);
    return json({ ok: true, ...(first ? { unlocked: ["leseratte"] } : {}) });
  }

  const image = async (req, env, key) => serveContentImage(req, env, key, json, async (r, e, k) => {
    const tok = new URL(r.url).searchParams.get("preview");
    if (tok && TOKEN.test(tok)) {
      const { results } = await e.DB.prepare("SELECT p.preview_token AS t FROM content_images AS i JOIN blog_posts AS p ON p.id = i.post_id WHERE i.key = ?").bind(k).all();
      if ((results || []).some((x) => x.t && safeEq(tok, x.t))) return true;
    }
    return !!(await admin(r, e)).user;
  });
  return { api, page, admin, os, readerApi, image };
}

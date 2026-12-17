// Pictures inside blog posts, short texts and chapters (migration 0033). Same model as blog covers
// (src/blog-cover.js): the editor recompresses to JPEG on a canvas, this module checks the upload on its own
// (container, size, dimensions, never the browser's word for it) and stores the bytes in D1.
//
// Public serving follows the owner: a picture is only served to everyone while the post is published or the
// text is live/archived (in a live or missing series). Otherwise only a signed-in admin gets it. The key is the
// SHA-256 of the bytes, so a public picture can be cached forever; a private one is never cached.
import { jpegFrame } from "./blog-cover.js";

export const IMAGE_MAX_BYTES = 384 * 1024;
export const IMAGE_MAX_WIDTH = 1600, IMAGE_MAX_HEIGHT = 2400;
export const IMAGES_PER_OWNER = 60;
const KEY = /^[0-9a-f]{64}$/;
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

export const contentImagePath = (key) => "/api/img/" + key;

async function readJpeg(req) {
  if (!/^image\/jpeg(?:\s*;|$)/i.test(req.headers.get("content-type") || "")) return { error: "jpeg_expected", status: 415 };
  const tooLarge = { error: "too_large", status: 413 };
  if (Number(req.headers.get("content-length")) > IMAGE_MAX_BYTES) return tooLarge;
  let alt;
  try { alt = decodeURIComponent(req.headers.get("x-image-alt") || ""); }
  catch { return { error: "invalid_alt" }; }
  if (/[\x00-\x1f\x7f]/.test(alt) || Array.from(alt).length > 160) return { error: "invalid_alt" };
  if (!req.body) return { error: "invalid_jpeg" };
  const reader = req.body.getReader(), buffer = new Uint8Array(IMAGE_MAX_BYTES);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.byteLength > IMAGE_MAX_BYTES) { await reader.cancel(); return tooLarge; }
    buffer.set(value, length);
    length += value.byteLength;
  }
  const bytes = buffer.subarray(0, length), frame = jpegFrame(bytes);
  if (!frame) return { error: "invalid_jpeg" };
  const { width, height } = frame;
  if (!width || !height || width > IMAGE_MAX_WIDTH || height > IMAGE_MAX_HEIGHT) return { error: "invalid_dimensions" };
  return { alt: alt.trim(), width, height, bytes: buffer.slice(0, length), key: hex(await crypto.subtle.digest("SHA-256", bytes)) };
}

/**
 * PUT a picture for one owner: `{ post: uuid }` or `{ item: number }`. The caller has already checked the admin
 * and the Origin. Returns the Markdown-ready path; the same bytes under the same owner are stored once.
 */
export async function putContentImage(req, env, owner, json) {
  const value = await readJpeg(req);
  if (value.error) return json({ error: value.error }, value.status || 400);
  const db = env.DB, column = owner.post ? "post_id" : "item_id", id = owner.post ?? owner.item;
  const table = owner.post ? "blog_posts" : "writing_items";
  const state = await db.prepare(`SELECT (SELECT COUNT(*) FROM content_images WHERE ${column} = ?1) AS n,
      (SELECT COUNT(*) FROM content_images WHERE ${column} = ?1 AND key = ?2) AS same
    FROM ${table} WHERE id = ?1`).bind(id, value.key).first();
  if (!state) return json({ error: "not_found" }, 404);
  if (!state.same && state.n >= IMAGES_PER_OWNER) return json({ error: "too_many" }, 409);
  if (!state.same) {
    const saved = await db.prepare(`INSERT OR IGNORE INTO content_images (key, ${column}, alt, width, height, jpeg, created_at)
        SELECT ?, id, ?, ?, ?, ?, ? FROM ${table} WHERE id = ?`)
      .bind(value.key, value.alt, value.width, value.height, value.bytes.buffer, Date.now(), id).run();
    if (!saved.meta?.changes && !(await db.prepare(`SELECT 1 AS x FROM content_images WHERE ${column} = ? AND key = ?`).bind(id, value.key).first())) {
      return json({ error: "not_found" }, 404);
    }
  }
  return json({ key: value.key, url: contentImagePath(value.key), alt: value.alt, width: value.width, height: value.height });
}

const PUBLIC_OWNER = `(p.status = 'published' OR (w.status IN ('live', 'archived') AND (w.series_id IS NULL OR s.status = 'live')))`;
const FROM = `content_images AS i LEFT JOIN blog_posts AS p ON p.id = i.post_id
  LEFT JOIN writing_items AS w ON w.id = i.item_id LEFT JOIN writing_series AS s ON s.id = w.series_id`;

/** GET/HEAD /api/img/<key>. `mayPreview(req, env, key)` resolves to true for a signed-in admin, or for the secret preview
    token of a draft post that holds this picture (`?preview=`, like the cover). */
export async function serveContentImage(req, env, key, json, mayPreview) {
  const base = { "x-content-type-options": "nosniff" };
  const head = req.method === "HEAD";
  const missing = () => head ? new Response(null, { status: 404, headers: { ...base, "cache-control": "private, no-store" } })
    : json({ error: "not_found" }, 404, { ...base, "cache-control": "private, no-store" });
  if (req.method !== "GET" && !head) return json({ error: "method_not_allowed" }, 405, { ...base, "cache-control": "private, no-store" });
  if (!KEY.test(key)) return missing();
  // A browser that already holds this picture asks with If-None-Match: answer 304 before the BLOB is read.
  const revalidate = req.headers.get("if-none-match") === `"${key}"`;
  const cols = head || revalidate ? "NULL AS jpeg" : "i.jpeg";
  let row = await env.DB.prepare(`SELECT ${cols} FROM ${FROM} WHERE i.key = ? AND ${PUBLIC_OWNER} LIMIT 1`).bind(key).first();
  // One day, not a year: a post that is withdrawn later should not stay in browsers for long. The 304 path above keeps
  // the daily revalidation cheap (no BLOB read).
  let cache = "public, max-age=86400";
  if (row && revalidate) return new Response(null, { status: 304, headers: { ...base, "cache-control": cache, etag: `"${key}"` } });
  if (!row) {
    // Not public anywhere: only the admin or a draft's preview link may see the picture, and it is never cached.
    if (!(await mayPreview(req, env, key))) return missing();
    row = await env.DB.prepare(`SELECT ${cols} FROM content_images AS i WHERE i.key = ? LIMIT 1`).bind(key).first();
    if (!row) return missing();
    cache = "private, no-store";
  }
  return new Response(head ? null : new Uint8Array(row.jpeg), { headers: { ...base, "content-type": "image/jpeg", "cache-control": cache, ...(cache.startsWith("public") ? { etag: `"${key}"` } : {}) } });
}

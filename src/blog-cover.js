// The editor re-encodes photos on a canvas. Check the actual upload independently
// of the browser's MIME, dimensions and Content-Length before writing to D1.
export function blogCoverPath(post) {
  return "/api/blog/cover/" + encodeURIComponent(post.slug) + "?v=" + encodeURIComponent(post.cover.key);
}
const MAX_BYTES = 384 * 1024;
const MAX_WIDTH = 1440, MAX_HEIGHT = 960;

// Walk the JPEG marker stream, including stuffed bytes and restart markers in
// entropy-coded scans. This checks the container; browsers decode the pixels.
export function jpegFrame(bytes) {
  const u16 = i => (bytes[i] << 8) | bytes[i + 1];
  if (u16(0) !== 0xffd8) return null;
  let at = 2, frame, quant = false, huffman = false, scanned = false;
  while (at < bytes.length) {
    if (bytes[at++] !== 0xff) return null;
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++];
    if (marker === 0xd9) return scanned && at === bytes.length ? frame : null;
    const size = u16(at), end = at + size;
    if (size < 2 || end > bytes.length) return null;
    at += 2;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const components = bytes[at + 5];
      if (frame || bytes[at] !== 8 || ![1, 3, 4].includes(components) || size !== 8 + 3 * components) return null;
      frame = { width: u16(at + 3), height: u16(at + 1), components };
    } else if (marker === 0xdb) {
      // One or more 64-entry quantization tables (8 or 16 bits per entry).
      if (at === end) return null;
      while (at < end) {
        const table = bytes[at++];
        if (table & 0xec) return null;
        at += table & 0x10 ? 128 : 64;
      }
      if (at !== end) return null;
      quant = true;
    } else if (marker === 0xc4) {
      if (at === end) return null;
      while (at < end) {
        if (at + 17 > end || (bytes[at++] & 0xec)) return null;
        let symbols = 0;
        for (let i = 0; i < 16; i++) symbols += bytes[at++];
        if (!symbols || symbols > 256) return null;
        at += symbols;
      }
      if (at !== end) return null;
      huffman = true;
    } else if (marker === 0xda) {
      const count = bytes[at];
      if (!frame || !quant || !huffman || !count || count > frame.components || size !== 6 + 2 * count) return null;
      at = end;
      let data = false;
      while (at < bytes.length) {
        if (bytes[at] !== 0xff) { data = true; at++; continue; }
        const next = bytes[at + 1];
        if (next === 0) { data = true; at += 2; continue; }
        if (next >= 0xd0 && next <= 0xd7) { at += 2; continue; }
        break;
      }
      if (!data) return null;
      scanned = true;
      continue;
    } else if (!(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe && !(marker === 0xdd && size === 4)) {
      return null;
    }
    at = end;
  }
  return null;
}

async function upload(req) {
  if (!/^image\/jpeg(?:\s*;|$)/i.test(req.headers.get("content-type") || "")) return { error: "jpeg_expected", status: 415 };
  const tooLarge = { error: "too_large", status: 413 };
  if (Number(req.headers.get("content-length")) > MAX_BYTES) return tooLarge;
  let alt;
  try { alt = decodeURIComponent(req.headers.get("x-cover-alt") || ""); }
  catch { return { error: "invalid_alt" }; }
  if (/[\x00-\x1f\x7f]/.test(alt) || Array.from(alt).length > 160) return { error: "invalid_alt" };
  if (!req.body) return { error: "invalid_jpeg" };
  const reader = req.body.getReader(), buffer = new Uint8Array(MAX_BYTES);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.byteLength > MAX_BYTES) { await reader.cancel(); return tooLarge; }
    buffer.set(value, length);
    length += value.byteLength;
  }
  const frame = jpegFrame(buffer.subarray(0, length));
  if (!frame) return { error: "invalid_jpeg" };
  const { width, height } = frame;
  if (!width || !height || width > MAX_WIDTH || height > MAX_HEIGHT) return { error: "invalid_dimensions" };
  return { cover: { key: crypto.randomUUID(), alt: alt.trim(), width, height }, jpeg: buffer.buffer.slice(0, length) };
}

// Called only after the editor's admin and Origin checks. A D1 batch is atomic:
// both statements check the *old* post version, even if two uploads choose the
// same next millisecond. A stale writer can neither replace nor delete bytes.
export async function changeCover(req, env, id, json) {
  const match = /^(?:"([0-9]+)"|([0-9]+))$/.exec(req.headers.get("if-match") || "");
  const base = match && Number(match[1] || match[2]);
  if (!Number.isSafeInteger(base) || base >= Number.MAX_SAFE_INTEGER) return json({ error: "base: updated_at expected" }, 400);
  const value = req.method === "PUT" ? await upload(req) : { cover: null };
  if (value.error) return json({ error: value.error }, value.status || 400);
  const { cover } = value, db = env.DB;
  const updated_at = Math.max(Date.now(), base + 1);
  const write = cover
    ? db.prepare(`INSERT INTO blog_covers (post_id, cover_key, alt, width, height, jpeg)
        SELECT id, ?, ?, ?, ?, ? FROM blog_posts WHERE id = ? AND updated_at = ?
        ON CONFLICT(post_id) DO UPDATE SET cover_key = excluded.cover_key, alt = excluded.alt,
          width = excluded.width, height = excluded.height, jpeg = excluded.jpeg`)
        .bind(cover.key, cover.alt, cover.width, cover.height, value.jpeg, id, base)
    : db.prepare("DELETE FROM blog_covers WHERE post_id = (SELECT id FROM blog_posts WHERE id = ? AND updated_at = ?)").bind(id, base);
  const [, post] = await db.batch([
    write,
    db.prepare("UPDATE blog_posts SET updated_at = ? WHERE id = ? AND updated_at = ?").bind(updated_at, id, base),
  ]);
  if (!post.meta.changes) {
    const current = await db.prepare("SELECT updated_at FROM blog_posts WHERE id = ?").bind(id).first();
    return current ? json({ error: "conflict", updated_at: current.updated_at }, 409) : json({ error: "not_found" }, 404);
  }
  return json({ updated_at, cover });
}

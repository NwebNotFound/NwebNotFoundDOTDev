// Version history for blog posts, short texts and chapters (migration 0034).
//
// A save that changes a language's title or text first keeps the text it replaces, in the same D1 batch and only if
// the row is still at the revision the editor saw (a lost race therefore leaves no stray version). To keep D1 writes
// low a language gets at most one snapshot every VERSION_GAP ms, so a run of autosaves is one step back, not
// fifty; a restore asks for a snapshot (`force`) so the text it replaces can always be brought back. Only the newest
// VERSION_KEEP snapshots per item and language are kept. Admin only: the list and a single version are read through
// /api/blog/admin/versions, which sits behind the same admin and Origin checks as the rest of the editor API.
export const VERSION_KEEP = 30;
export const VERSION_GAP = 5 * 60 * 1000;
const LANGS = ["de", "en"];

// The same word rule as the editor's counter: whitespace-separated, bare Markdown markers do not count.
export const countWords = (text) => (String(text || "").match(/\S+/g) || []).filter((w) => !/^([#*>-]+|\d+\.)$/.test(w)).length;

/* The statements that keep the text a save replaces. `from` is the table and the revision test of the row, e.g.
   { table: "blog_posts", where: "id = ? AND updated_at = ?", args: [id, base] }. `cur` is the row as read, `next`
   maps the saved fields (title_de, body_de, ...) and may leave a language out. Returns { before, after }: run `before`, then the row's own UPDATE, then `after` (the pruning), in one batch. */
export function versionStatements(env, kind, itemId, from, cur, next, now, force = false) {
  const before = [], after = [];
  for (const lang of LANGS) {
    const t = "title_" + lang, b = "body_" + lang;
    const oldTitle = cur[t] || "", oldBody = cur[b] || "";
    const newTitle = t in next ? next[t] || "" : oldTitle, newBody = b in next ? next[b] || "" : oldBody;
    if (!oldBody.trim() || (oldTitle === newTitle && oldBody === newBody)) continue;   // nothing worth keeping, or no change
    // A save that drops most of the text (a chapter pasted and half of it deleted by mistake) is kept at once.
    const shrunk = newBody.length < oldBody.length * 0.6 && oldBody.length >= 200, forced = force || shrunk;
    const gap = forced ? "" : " AND NOT EXISTS (SELECT 1 FROM text_versions WHERE kind = ? AND item_id = ? AND lang = ? AND saved_at > ?)";
    const args = [kind, String(itemId), lang, now, ...from.args, ...(forced ? [] : [kind, String(itemId), lang, now - VERSION_GAP])];
    before.push(env.DB.prepare(`INSERT INTO text_versions (kind, item_id, lang, title, body, saved_at) SELECT ?, ?, ?, coalesce(${t}, ''), coalesce(${b}, ''), ? FROM ${from.table} WHERE ${from.where}${gap}`).bind(...args));
    after.push(env.DB.prepare("DELETE FROM text_versions WHERE kind = ? AND item_id = ? AND lang = ? AND id NOT IN (SELECT id FROM text_versions WHERE kind = ? AND item_id = ? AND lang = ? ORDER BY id DESC LIMIT ?)")
      .bind(kind, String(itemId), lang, kind, String(itemId), lang, VERSION_KEEP));
  }
  return { before, after };
}

// Deleting the owner deletes its versions. Run after the owner's own DELETE in the same batch.
export const dropVersions = (env, kind, itemId, table) =>
  env.DB.prepare(`DELETE FROM text_versions WHERE kind = ? AND item_id = ? AND NOT EXISTS (SELECT 1 FROM ${table} WHERE id = ?)`).bind(kind, String(itemId), table === "writing_items" ? Number(itemId) : String(itemId));

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// GET /api/blog/admin/versions?post=<uuid>|item=<id>  ->  { versions: [{ id, lang, title, saved_at, words }] }, newest first
// GET /api/blog/admin/versions/<id>                   ->  { id, lang, title, body, saved_at, words }
export async function versionsApi(rest, req, env, url, json, deny) {
  if (req.method !== "GET") return deny(405, "method_not_allowed");
  const one = /^\/versions\/([1-9][0-9]{0,11})$/.exec(rest);
  if (one) {
    const row = await env.DB.prepare("SELECT id, lang, title, body, saved_at FROM text_versions WHERE id = ?").bind(Number(one[1])).first();
    return row ? json({ ...row, words: countWords(row.body) }, 200, { "cache-control": "private, no-store" }) : deny(404, "not_found");
  }
  if (rest !== "/versions") return deny(404, "not_found");
  const post = url.searchParams.get("post"), item = url.searchParams.get("item");
  let kind, id;
  if (post && !item && ID.test(post)) { kind = "post"; id = post; }
  else if (item && !post && /^[1-9][0-9]{0,8}$/.test(item)) { kind = "writing"; id = item; }
  else return deny(400, "owner_expected");
  const { results } = await env.DB.prepare("SELECT id, lang, title, body, saved_at FROM text_versions WHERE kind = ? AND item_id = ? ORDER BY id DESC LIMIT ?").bind(kind, id, VERSION_KEEP * LANGS.length).all();
  return json({ versions: (results || []).map((r) => ({ id: r.id, lang: r.lang, title: r.title, saved_at: r.saved_at, words: countWords(r.body) })) }, 200, { "cache-control": "private, no-store" });
}

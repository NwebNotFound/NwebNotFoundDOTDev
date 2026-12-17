-- Version history for blog posts, short texts and chapters. Additive only.
-- Every save that changes the title or text of a language first keeps the text it replaces (src/text-versions.js),
-- at most one snapshot per item and language every five minutes, and only the newest 30 per item and language.
-- `kind` is 'post' (item_id = blog_posts.id) or 'writing' (item_id = writing_items.id as text). There is no foreign
-- key because the owner is in one of two tables; deleting a post or a text deletes its versions in the same batch.
-- Versions are only ever read by an admin (GET /api/blog/admin/versions). A restore is an ordinary save.
CREATE TABLE IF NOT EXISTS text_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('post', 'writing')),
  item_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('de', 'en')),
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  saved_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS text_versions_item ON text_versions (kind, item_id, lang, id);

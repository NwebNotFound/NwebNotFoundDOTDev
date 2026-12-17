-- Pictures inside blog posts, short texts and chapters. Additive only.
-- Same rule as blog_covers (0028): the browser recompresses to JPEG, the Worker validates the container and size,
-- the bytes live in their own table so post and text queries never read them.
-- `key` is the SHA-256 of the JPEG (64 hex characters): the same bytes under one owner are stored once, and the key
-- is a safe immutable cache key. A picture is public only while its owner is public (post published, text live or
-- archived in a live or missing series); the key never grants access to a draft. Deleting the owner deletes its pictures.
CREATE TABLE IF NOT EXISTS content_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL CHECK (length(key) = 64),
  post_id TEXT REFERENCES blog_posts(id) ON DELETE CASCADE,
  item_id INTEGER REFERENCES writing_items(id) ON DELETE CASCADE,
  alt TEXT NOT NULL DEFAULT '' CHECK (length(alt) <= 160),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 1600),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 2400),
  jpeg BLOB NOT NULL CHECK (typeof(jpeg) = 'blob' AND length(jpeg) BETWEEN 1 AND 393216),
  created_at INTEGER NOT NULL,
  CHECK ((post_id IS NULL) <> (item_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS content_images_post ON content_images (post_id, key) WHERE post_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS content_images_item ON content_images (item_id, key) WHERE item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS content_images_key ON content_images (key);

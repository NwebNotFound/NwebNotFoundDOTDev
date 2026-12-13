-- One optional JPEG per post. Keep bytes out of the post and metadata queries.
CREATE TABLE IF NOT EXISTS blog_covers (
  post_id TEXT PRIMARY KEY NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
  cover_key TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '' CHECK (length(alt) <= 160),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 1440),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 960),
  jpeg BLOB NOT NULL CHECK (typeof(jpeg) = 'blob' AND length(jpeg) BETWEEN 1 AND 393216)
);

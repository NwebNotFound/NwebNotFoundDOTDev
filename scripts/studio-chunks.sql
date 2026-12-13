-- Run on each dedicated STUDIO_n database only. Never on the main site DB.
CREATE TABLE IF NOT EXISTS studio_chunks (
  object TEXT NOT NULL,
  part INTEGER NOT NULL,
  content BLOB NOT NULL,
  PRIMARY KEY (object, part)
) STRICT, WITHOUT ROWID;

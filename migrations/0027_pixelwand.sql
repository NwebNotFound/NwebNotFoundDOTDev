-- Shared 128x128 Pixel Wall. History survives account deletion without actor links.
-- An actor key is a random per-member pseudonym. Only the private lookup contains Discord IDs.
CREATE TABLE IF NOT EXISTS pixelwand_members (
  discord_id TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  total INTEGER NOT NULL DEFAULT 0,
  blocked_until INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE IF NOT EXISTS pixel_log (
  id INTEGER PRIMARY KEY,
  user_id TEXT,
  request_id TEXT,
  x INTEGER NOT NULL CHECK (x BETWEEN 0 AND 127),
  y INTEGER NOT NULL CHECK (y BETWEEN 0 AND 127),
  color INTEGER CHECK (color BETWEEN 0 AND 15),
  prev_color INTEGER CHECK (prev_color BETWEEN 0 AND 15),
  placed_at INTEGER NOT NULL,
  restore_through INTEGER,
  replaces_id INTEGER REFERENCES pixel_log (id),
  correction_generation TEXT UNIQUE,
  CHECK (
    (restore_through IS NULL AND replaces_id IS NULL AND correction_generation IS NULL AND color IS NOT NULL)
    OR (restore_through >= 0 AND restore_through IS NOT NULL AND replaces_id IS NOT NULL
      AND restore_through < replaces_id AND correction_generation IS NOT NULL)
  ),
  UNIQUE (user_id, request_id)
) STRICT;

CREATE INDEX IF NOT EXISTS pixel_log_user_time ON pixel_log (user_id, placed_at DESC) WHERE restore_through IS NULL;
CREATE INDEX IF NOT EXISTS pixel_log_cell_history ON pixel_log (x, y, id DESC);

CREATE TABLE IF NOT EXISTS pixelwand_board (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation TEXT NOT NULL,
  frozen INTEGER NOT NULL DEFAULT 0 CHECK (frozen IN (0,1))
) STRICT;

INSERT OR IGNORE INTO pixelwand_board (id, generation) VALUES (1, lower(hex(randomblob(16))));

CREATE TABLE IF NOT EXISTS pixels (
  x INTEGER NOT NULL CHECK (x BETWEEN 0 AND 127),
  y INTEGER NOT NULL CHECK (y BETWEEN 0 AND 127),
  color INTEGER NOT NULL CHECK (color BETWEEN 0 AND 15),
  user_id TEXT,
  placed_at INTEGER NOT NULL,
  placement_id INTEGER NOT NULL REFERENCES pixel_log (id),
  PRIMARY KEY (x, y)
) STRICT;

-- Short-lived admission keys are separate from both placement tables.
CREATE TABLE IF NOT EXISTS pixelwand_admission (
  attempt_id TEXT PRIMARY KEY NOT NULL,
  network_key TEXT NOT NULL,
  placed_at INTEGER NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS pixelwand_admission_network_time ON pixelwand_admission (network_key, placed_at DESC);
CREATE INDEX IF NOT EXISTS pixelwand_admission_expiry ON pixelwand_admission (placed_at);

-- A grant follows the Discord session and is revoked when it is deleted.
CREATE TABLE IF NOT EXISTS pixelwand_verified_sessions (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions (id) ON DELETE CASCADE
) STRICT;

-- Short-lived Siteverify replay claims. Keep no raw token or session/account ID here.
CREATE TABLE IF NOT EXISTS pixelwand_turnstile_tokens (
  digest TEXT PRIMARY KEY NOT NULL,
  claim TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS pixelwand_turnstile_expiry ON pixelwand_turnstile_tokens (expires_at);

CREATE INDEX IF NOT EXISTS pixel_log_links ON pixel_log (placed_at) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS pixels_links ON pixels (placed_at) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS pixels_actor ON pixels (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS pixels_recent ON pixels (placement_id DESC);

CREATE TABLE IF NOT EXISTS pixelwand_reports (
  placement_id INTEGER NOT NULL REFERENCES pixel_log (id),
  actor TEXT NOT NULL REFERENCES pixelwand_members (actor) ON DELETE CASCADE,
  sent_at INTEGER NOT NULL,
  reviewed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (placement_id, actor)
) STRICT;
CREATE INDEX IF NOT EXISTS pixelwand_reports_actor ON pixelwand_reports (actor, sent_at DESC);
CREATE INDEX IF NOT EXISTS pixelwand_reports_open ON pixelwand_reports (reviewed, sent_at);

-- Bounded moderation trail, with no network or account fields.
CREATE TABLE IF NOT EXISTS pixelwand_actions (
  id INTEGER PRIMARY KEY,
  action TEXT NOT NULL,
  at INTEGER NOT NULL,
  placement_id INTEGER,
  generation TEXT NOT NULL UNIQUE
) STRICT;
CREATE INDEX IF NOT EXISTS pixelwand_actions_expiry ON pixelwand_actions (at);

-- Recovery snapshots contain only palette indexes, blank = 255.
CREATE TABLE IF NOT EXISTS pixelwand_backups (
  at INTEGER PRIMARY KEY,
  cursor INTEGER NOT NULL,
  pixels BLOB NOT NULL CHECK (length(pixels) = 16384)
) STRICT;

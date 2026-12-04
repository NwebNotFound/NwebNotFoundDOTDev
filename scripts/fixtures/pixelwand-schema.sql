-- Candidate Pixelwand schema applied only by the local D1 test.
-- Leave it outside migrations/ until a public release explicitly approves D1 changes.

CREATE TABLE pixel_log (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  x INTEGER NOT NULL CHECK (x BETWEEN 0 AND 127),
  y INTEGER NOT NULL CHECK (y BETWEEN 0 AND 127),
  color INTEGER NOT NULL CHECK (color BETWEEN 0 AND 15),
  prev_color INTEGER CHECK (prev_color BETWEEN 0 AND 15),
  placed_at INTEGER NOT NULL,
  UNIQUE (user_id, request_id)
) STRICT;

CREATE INDEX pixel_log_user_time ON pixel_log (user_id, placed_at DESC);

CREATE TABLE pixels (
  x INTEGER NOT NULL CHECK (x BETWEEN 0 AND 127),
  y INTEGER NOT NULL CHECK (y BETWEEN 0 AND 127),
  color INTEGER NOT NULL CHECK (color BETWEEN 0 AND 15),
  user_id TEXT NOT NULL,
  placed_at INTEGER NOT NULL,
  placement_id INTEGER NOT NULL REFERENCES pixel_log (id),
  PRIMARY KEY (x, y)
) STRICT;

-- Short-lived admission keys are separate from both placement tables.
CREATE TABLE pixelwand_admission (
  attempt_id TEXT PRIMARY KEY NOT NULL,
  network_key TEXT NOT NULL,
  placed_at INTEGER NOT NULL
) STRICT;

CREATE INDEX pixelwand_admission_network_time ON pixelwand_admission (network_key, placed_at DESC);
CREATE INDEX pixelwand_admission_expiry ON pixelwand_admission (placed_at);

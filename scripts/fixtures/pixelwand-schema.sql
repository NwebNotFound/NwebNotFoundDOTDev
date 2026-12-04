-- Candidate Pixelwand schema applied only by the local D1 test.
-- Leave it outside migrations/ until a public release explicitly approves D1 changes.

CREATE TABLE pixel_log (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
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

CREATE INDEX pixel_log_user_time ON pixel_log (user_id, placed_at DESC) WHERE restore_through IS NULL;
CREATE INDEX pixel_log_cell_history ON pixel_log (x, y, id DESC);

CREATE TABLE pixelwand_board (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation TEXT NOT NULL
) STRICT;

INSERT INTO pixelwand_board VALUES (1, lower(hex(randomblob(16))));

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

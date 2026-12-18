-- Fünf: word of the day + daily streak + opt-in Discord reminder (T-101, src/five-daily.js, docs/five-daily.md).
-- Additive only: two new tables, nothing existing changes. Apply by hand (no d1_migrations table in production):
--   npx wrangler d1 execute DB --remote --file migrations/0036_five_daily.sql   (only with Nils' go, after a backup)
-- The Worker tolerates the tables being missing (signed-in players then play the daily like guests).

-- One row per player, Berlin day and language: the submitted guesses of that day's word ("WORD1,WORD2,…").
-- Rows older than two days are deleted by the hourly cron at 04:xx Berlin.
CREATE TABLE IF NOT EXISTS five_daily (
  discord_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  lang TEXT NOT NULL,
  guesses TEXT NOT NULL DEFAULT '',
  solved INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, day, lang)
);

-- The daily streak per player: days in a row with a SOLVED word of the day (DE or EN). last_day = day number of the
-- last solved daily. remind: 0 off, 1 on (opt-in), 2 paused because Cinder could not DM the player. reminded_day =
-- the day a reminder was last handed to Cinder (at most one per day). stop = random token of the stop link.
CREATE TABLE IF NOT EXISTS five_streak (
  discord_id TEXT PRIMARY KEY,
  current INTEGER NOT NULL DEFAULT 0,
  best INTEGER NOT NULL DEFAULT 0,
  last_day INTEGER,
  lang TEXT,
  remind INTEGER NOT NULL DEFAULT 0,
  reminded_day INTEGER,
  stop TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS five_streak_remind ON five_streak (remind, last_day);
CREATE UNIQUE INDEX IF NOT EXISTS five_streak_stop ON five_streak (stop);

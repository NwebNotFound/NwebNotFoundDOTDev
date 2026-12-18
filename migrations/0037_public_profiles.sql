-- Public profile (/u/<handle>, src/public-profile.js, docs/public-profile.md). Additive only.
-- One row per account that opened the "Public" tab of Mein Profil and saved it. Private by default (`public` = 0):
-- /u/<handle> answers 404 until the owner switches it on. `json` holds what the owner chose to show (validated and
-- re-serialised by src/public-profile.js, at most 4 KB). `name` and `avatar` are a copy of the Discord display name
-- and picture at the last save or sign-in, so the page renders without a session; the picture is served through
-- /u/<handle>/avatar, so the Discord ID inside the CDN address never reaches a visitor. user_sync could not hold this:
-- it is keyed by account, and a page needs the lookup by handle (the UNIQUE index below).
-- Part of the data export, removed by the profile deletion.
CREATE TABLE IF NOT EXISTS public_profiles (
  discord_id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE CHECK (length(handle) BETWEEN 3 AND 24),
  public INTEGER NOT NULL DEFAULT 0 CHECK (public IN (0, 1)),
  name TEXT NOT NULL DEFAULT '' CHECK (length(name) <= 64),
  avatar TEXT CHECK (avatar IS NULL OR length(avatar) <= 200),
  json TEXT NOT NULL CHECK (length(json) <= 4096),
  updated_at INTEGER NOT NULL
) STRICT;

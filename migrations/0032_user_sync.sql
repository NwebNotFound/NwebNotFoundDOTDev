-- Cross-device sync for signed-in visitors (achievements found on this device, Chirp follows and saved posts, wallpaper).
-- Additive only. One row per account and namespace ('badges', 'chirp', 'desk'); `json` is validated by src/sync.js,
-- at most 8 KB, and `rev` is the optimistic-lock counter. Read through /api/me?sync=1, written by POST /api/profile/sync,
-- part of the data export and removed by the profile deletion. Never holds drafts, admin keys or window layout.
CREATE TABLE IF NOT EXISTS user_sync (
  discord_id TEXT NOT NULL,
  ns TEXT NOT NULL,
  json TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, ns)
) STRICT;

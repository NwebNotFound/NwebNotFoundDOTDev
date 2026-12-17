-- Chirp timeline: hearts and replies on official posts (release notes, Card Bound news, blog, music, writing).
-- Additive only. A reply to an official post is an ordinary top-level guestbook entry that names the post in `about`,
-- so reporting, hiding, the flood guard, the export and account deletion already cover it.
ALTER TABLE entries ADD COLUMN about TEXT;
CREATE INDEX IF NOT EXISTS entries_about ON entries (about) WHERE about IS NOT NULL;
CREATE TABLE IF NOT EXISTS post_hearts (
  post_id TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, discord_id)
) STRICT;
CREATE INDEX IF NOT EXISTS post_hearts_owner ON post_hearts (discord_id);

-- Local fixture only, outside the automatically applied release migrations.
-- A grant follows the Discord session and is revoked when it is deleted.
CREATE TABLE pixelwand_verified_sessions (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions (id) ON DELETE CASCADE
) STRICT;

-- Short-lived Siteverify replay claims. Keep no raw token or session/account ID here.
CREATE TABLE pixelwand_turnstile_tokens (
  digest TEXT PRIMARY KEY NOT NULL,
  claim TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX pixelwand_turnstile_expiry ON pixelwand_turnstile_tokens (expires_at);

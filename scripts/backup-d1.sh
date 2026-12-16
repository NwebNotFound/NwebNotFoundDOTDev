#!/usr/bin/env bash
# Writes a full SQL export of the site's D1 database to backups/ (git-ignored: it holds guestbook entries, sessions and
# profile data, so it never leaves this machine). Read-only for the data, but the export briefly blocks the database,
# so run it at a quiet moment. Restore steps and D1 Time Travel: docs/BACKUP.md.
#
# Usage: scripts/backup-d1.sh --remote            production (needs the owner's go-ahead, like every --remote command)
#        scripts/backup-d1.sh --local             the default local dev database (.wrangler/state)
set -euo pipefail
cd "$(dirname "$0")/.."
[ "$#" -ge 1 ] || { echo "usage: scripts/backup-d1.sh --remote | --local" >&2; exit 2; }
mkdir -p backups
out="backups/d1-$(date -u +%Y%m%d-%H%M%S).sql"
npx wrangler d1 export "${D1_DB:-DB}" "$@" --output "$out"
# An export that lost its tables is worse than none: check the ones every restore needs before calling it a backup.
for table in entries sessions site_blocks projects changelog blog_posts; do
  grep -q "CREATE TABLE \(IF NOT EXISTS \)\?\"\?$table\"\?" "$out" || { echo "ERROR: $out has no table $table" >&2; exit 1; }
done
echo "Backup written: $out ($(wc -c < "$out") bytes, $(grep -c '^INSERT INTO' "$out") rows)"

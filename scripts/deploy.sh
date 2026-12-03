#!/usr/bin/env bash
# Deploy mit Cache-Busting: Hash über alle versionierten Assets (public/mc, public/design, public/vendor)
# -> src/asset-version.js. public/_headers cached diese CSS/JS als immutable, darum muss jede Änderung
# an einer dieser Dateien die Version ändern.
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/sync-changelog.mjs || echo "WARN: Changelog-Sync fehlgeschlagen, nutze gebündelte Version"
# Inhalte (content/writing) vor dem Deploy bauen. Anders als der Changelog ist das rein lokal und
# deterministisch: eine ungültige Front-Matter-Datei bricht den Deploy ab (set -e), statt alte
# Inhalte stillschweigend weiter auszuliefern.
node scripts/build-content.mjs
AV=$(find public/mc public/design public/vendor -type f -print0 | sort -z | xargs -0 sha1sum | sha1sum | cut -c1-10)
echo "export const AV = \"$AV\";" > src/asset-version.js
echo "Asset-Version $AV"
# Vor dem Deploy prüfen, ob die Live-D1 alle Migrationen hat (sonst scheitert z. B. jedes Gebot/jede
# Bestellung am fehlenden ip_hash). Bewusst nur Prüfen statt `d1 migrations apply`: Begründung in
# scripts/schema-check.sh. Notfalls überspringen mit SKIP_SCHEMA_CHECK=1.
if [ "${SKIP_SCHEMA_CHECK:-0}" != "1" ]; then scripts/schema-check.sh --remote; else echo "WARN: Schema-Check übersprungen (SKIP_SCHEMA_CHECK=1)"; fi
# Only the standard production deploy targets the default Worker and D1 binding.
# Extra Wrangler arguments can select another target or a dry run.
deployed_head=""
if [ "$#" -eq 0 ] && [ "${SKIP_CHANGELOG_PUBLISH:-0}" != "1" ]; then
  deployed_head=$(git rev-parse --verify HEAD)
fi
npx wrangler deploy "$@"
if [ -n "$deployed_head" ]; then
  if ! node scripts/publish-changelog.mjs --remote --deployed-head "$deployed_head"; then
    echo "ERROR: Worker-Deploy war erfolgreich, Changelog-Publish ist fehlgeschlagen." >&2
    exit 1
  fi
else
  echo "WARN: Changelog-Publish übersprungen (Wrangler-Argumente oder SKIP_CHANGELOG_PUBLISH=1)"
fi

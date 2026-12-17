# nwebnotfound-site

[NwebOS](https://nwebnotfound.dev) ist Nils’ persönlicher Desktop für Musik, Texte und Projekte. Die deutsche und die englische Oberfläche laufen im selben Cloudflare Worker wie die eigenständige [Block Edition](https://mc.nwebnotfound.dev).

## Schreiben und veröffentlichen
- Im [Editor](https://nwebnotfound.dev/blog/admin) entstehen Blogbeiträge, Kurztexte und Kapitel ([docs/editor.md](docs/editor.md)); Beiträge haben ein optionales Titelbild. [Blog, Chirp und RSS](docs/blog-and-news.md) erklärt Vorschau, Veröffentlichung, Gästebuch und Feeds.
- Unter [Texte & Kapitel](https://nwebnotfound.dev/admin/writing) lassen sich Kurztexte und Serien bearbeiten. Du kannst [in Obsidian schreiben, Markdown-Dateien hochladen und Änderungen vergleichen](docs/markdown-files.md).
- Im [Studio](https://nwebnotfound.dev/admin/studio) bleiben Projekte und neue Audiodateien zunächst privat. Die [Studio-Anleitung](docs/studio.md) beschreibt Uploads, Hörproben, Stems und das optionale Archiv.

## Struktur
- `src/index.js` und `src/worker.js` bilden den Einstieg für den Worker und das Routing.
- `src/nwebos.js` und `src/nwebos-apps.js` liefern den Desktop und die Fenster. Das Verhalten im Browser und die Gestaltung liegen unter `public/design/`.
- `src/i18n/` enthält die Sprachwahl und Übersetzungen. `/de/…` und `/en/…` wählen die Sprache direkt.
- `wrangler.jsonc` definiert die Bindungen. `schema.sql` enthält das D1-Schema für neue lokale Datenbanken.

## Lokal entwickeln
```bash
npx wrangler dev
```
Für das Captcha lokal eine `.dev.vars` anlegen (wird nicht committet): `TURNSTILE_SECRET=...`

## Tests

`node scripts/e2e.mjs` startet einen eigenen lokalen Worker. Für den GitHub-Durchlauf mit Chromium und WebKit werden Node 22, Python 3.12, Playwright und Wrangler verwendet. Die genauen Versionen stehen im [Workflow](.github/workflows/e2e.yml).

```bash
python -m playwright install chromium webkit
E2E_WEBKIT=1 node scripts/e2e.mjs
node scripts/skin-sql.mjs
```

`E2E_BROWSER=0 node scripts/e2e.mjs` führt die schnelle Variante ohne Browser aus.

## Deployen

Aus einem geprüften Checkout von `main` mit vollständiger Git-Historie zuerst die Vorschau ausführen, dann die Veröffentlichung.

```bash
bash scripts/deploy.sh --dry-run
bash scripts/deploy.sh
```

Das Skript baut die Inhalte, prüft das Schema und veröffentlicht nach dem erfolgreichen Produktions-Deploy die deutschen und englischen Neuigkeiten. Ein direkter Aufruf von `wrangler deploy` überspringt diese Schritte. Die Vorschau veröffentlicht nichts.

## D1-Migrationen (Produktion)
Neue Tabellen und Spalten liegen als Datei in `migrations/NNNN_name.sql` und stehen ebenfalls in `schema.sql` (frische e2e-DB).

- **Additive Migrationen** (`CREATE TABLE IF NOT EXISTS`, neue Spalte/Index) spielt der CF Deployer selbst ein, **vor** `bash scripts/deploy.sh`. Niemand muss auf Nils warten.
- **Zerstörerische Migrationen** (`DROP`, Tabelle neu aufbauen, Daten umschreiben) nur mit ausdrücklichem Ja von Nils.
- In Produktion gibt es noch keine `d1_migrations`-Tabelle. `wrangler d1 migrations apply` würde deshalb **alle** Migrationen noch einmal ausführen und darf gegen Produktion **nie** laufen. Solange der Eintrag fehlt, nur die neue Datei einspielen:
  ```bash
  npx wrangler d1 execute nwebnotfound-guestbook --remote --file migrations/<NNNN>_<name>.sql
  ```
  Ergebnis prüfen, zum Beispiel mit `npx wrangler d1 execute nwebnotfound-guestbook --remote --command "SELECT name FROM sqlite_master WHERE type='table'"`.

## Secrets
Das Turnstile-Secret liegt **nicht** im Repo. Setzen mit:
```bash
npx wrangler secret put TURNSTILE_SECRET
```
Der Sitekey in `worker.js` ist öffentlich und darf im Code stehen.

## Phase 1 (Redesign, mc.nwebnotfound.dev, Discord-Login)
- Hosts: `nwebnotfound.dev` (Portfolio, Chirp mit Neuigkeiten, Gästebuch und RSS-Übersicht), `mc.nwebnotfound.dev` (Minecraft-Bereich, Worker Custom Domain; SRV `_minecraft._tcp.mc` bleibt unberührt). `/minecraft` → 301 auf mc.
- Auth: `/auth/discord/login|callback|logout`, `/api/me`. Secrets: `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `SESSION_SECRET`. Redirect-URI: `https://nwebnotfound.dev/auth/discord/callback`.
- MC-Daten: `POST /api/mc-ingest` (Header `x-ingest-token: <MC_INGEST_TOKEN>`), `GET /api/mc-data` (nur frisch < 5 Min).

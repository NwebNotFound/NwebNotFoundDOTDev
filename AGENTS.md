# Working on nwebnotfound.dev (NwebOS)

Guidance for every agent and collaborator (Claude Code reads it through `CLAUDE.md`, Codex reads it directly). Keep it short and current. Product direction and the long backlog live in the owner's private handoff, not here.

## What this is

NwebOS is Nils' personal desktop from an alternate 2005: Windows XP Luna feel, original pixel art, German and English, his humour. One Cloudflare Worker serves `nwebnotfound.dev` and `mc.nwebnotfound.dev` (Block Edition) with D1 and one Durable Object. No build step. Card Bound is a separate private repository and Worker on `cardbound.nwebnotfound.dev`.

## Before you change anything

- Read `README.md` (German), `DESIGN.md` sections 0-8 and the doc for the area you touch in `docs/`. Shared sign-in: `docs/AUTHENTICATION.md`. Chirp, RSS and announcements: `docs/blog-and-news.md`.
- `git status --short` first. Preserve local work. Branch from `main`, focused commits, no force pushes.
- Never deploy, run `--remote` D1 commands, change secrets or Cloudflare settings without Nils' explicit go-ahead in the current conversation. `bash scripts/deploy.sh` is the only supported deploy path.
- D1 migrations: additive only without a separate yes. Production has no `d1_migrations` table, so never run `wrangler d1 migrations apply` against it (see README).
- Stay on free infrastructure. No paid APIs, no new bindings without a cost note.

## Product rules that are easy to break

- Each app has its own purpose and visual rhythm inside one recognisable OS. Avoid dashboard looks, rounded-card piles, gradients, glows and badge clutter. Leave space for the wallpaper.
- Every visible string exists in German and English, in the same voice. Dates follow the UI language.
- Keep old URLs, RSS GUIDs, dates and deep links working. Redirect or alias, never drop.
- Guestbook messages, drafts and future-dated items never reach a feed or an announcement.
- Public pages work without JavaScript. Keyboard, focus rings, reduced motion and phone layouts are part of "done".
- Window commands and shortcuts live in one menu definition per app (`public/design/nwebos-menus.js`, `docs/nwebos-menus.md`). Add a key there, not as a stray listener, so the menu row, the F1 list and the phone sheet show it.
- PRs keep the `## Changelog` block from `.github/pull_request_template.md` (or `none`). Visitors read it in Chirp after deployment.

## Commands

| Purpose | Command |
|---|---|
| Fast unit checks | `node scripts/nwebos-unit.mjs`, `node scripts/changelog-unit.mjs`, `node scripts/handoff-unit.mjs`, `node scripts/i18n-check.mjs` |
| Full local suite (starts its own wrangler + D1, Chromium) | `node scripts/e2e.mjs` (set `E2E_PORT` if 8799 is taken; `E2E_BROWSER=0` skips browsers) |
| Local site | `npx wrangler@4.156.2 dev` after loading `schema.sql` into a local D1 (see README) |
| Database backup (production: only with a go-ahead) | `bash scripts/backup-d1.sh --remote`, restore steps in `docs/BACKUP.md` |
| Icons | edit `scripts/nwebos-icons.json`, then `node scripts/build-nwebos-icons.mjs` |

Tooling: Node 22, Python 3.12 with `playwright==1.64.1`, wrangler 4.156.2 via `npx` (not installed globally on Nils' PC).

## Status vocabulary

Say exactly what is true: proposed, implemented, tested (name the test), visually reviewed (name the sizes), release-ready, blocked or deferred. Record which checks used a real service, a local fixture or a mock.

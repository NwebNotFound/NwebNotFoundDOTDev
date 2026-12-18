# Fünf: word of the day, day streak, Discord reminder (T-101)

Code: `src/five-daily.js` (server), `public/design/nwebos-games.js` (client, "Fünf"), migration `migrations/0036_five_daily.sql`. Cinder side: `cinder/reminders.ts` in the Card Bound repository.

## What players see

- Opening Fünf (`/five`, `/en/five`, desktop icon) starts with **Wort des Tages #N** / **Word of the day #N**: one word per Berlin day and language for everyone. #1 is 18 Dec 2026. The DE and EN words differ.
- **Endlos** / **Endless** leaves the daily for the endless mode (random words, as before). Fünf remembers that for the rest of the day; the link "‹ Wort des Tages #N" brings it back. Once today's daily in a language is finished, Fünf opens straight in endless with that link (✓ solved, ✗ missed).
- After the daily: the result, the **day streak** (current and best), its definition, a countdown to the next word, **Ergebnis teilen** / **Share result** (an emoji grid without letters plus the link; Web Share on phones, the clipboard elsewhere) and **Endlos weiterspielen**.
- The day streak counts **days in a row on which the word of the day was solved**, in German or English. Playing and missing does not count, and solving both languages on one day counts once. The streak stays alive until a whole Berlin day passes without a solve.
- Solving the daily also unlocks **Wortschmied / Wordsmith** (the existing "solve a round of Five" badge).
- Signed in, after a streak of at least 3 days the result panel asks **"Erinnere mich auf Discord, bevor meine Serie reißt"** / **"Remind me on Discord before my streak breaks"**. The same switch is in Profile > Settings > Fünf. The profile's Games tab shows the day streak.

## How the answer stays secret

The page never receives today's answer. `GET /api/five/daily` returns the day number, the date, the time of the next word and (signed in) the player's rounds; `POST /api/five/daily/guess` returns only the marks of the guess. The answer comes back only when the round is over (solved, or six misses). The browser checks a guess against the public word list first, so a typo costs no request.

The schedule is secret-free but not readable at a glance: each language walks through its whole `[solutions]` list in an order reshuffled every cycle (Fisher-Yates driven by a small PRNG seeded with `fuenf:<lang>:<cycle>:<list length>`). No word repeats within a cycle (1500 days per language with the current lists). The site's code is public, so anyone who reads `src/five-daily.js` can compute future words; the game itself never carries them. **Changing a `[solutions]` list reshuffles the remaining schedule** (and can change today's word): only edit the lists right after midnight, or not at all.

## Guests and accounts

| | Guest | Signed in |
|---|---|---|
| Today's rounds | this browser (`nwebos.five.daily`). Every guess sends the earlier guesses along; the server checks them (listed words, not the answer, at most five) and stores nothing. | `five_daily`, one row per player, day and language |
| Day streak | this browser (`nwebos.five.daily.streak`) | `five_streak` |
| After signing in | — | Fünf sends the guest streak and today's guest rounds once to `POST /api/five/daily/merge` and deletes the local streak. Today's rounds are replayed and checked like guesses; a streak can never be longer than the word of the day exists (the day number). |

Deleting the profile deletes both tables' rows; the data export lists them (without the stop token).

## The reminder

- **Who:** signed-in players who opted in (`five_streak.remind = 1`), whose streak is at least 2 days (`FIVE_REMIND_MIN_STREAK`), and who have not solved today's word (their last solved day is yesterday).
- **When:** the existing hourly cron (`23 * * * *`, no new trigger) at 21:23 Berlin, about 2.5 hours before midnight, and again at 22:23 for anyone the first run did not reach (`FIVE_REMIND_HOURS`, default `21,22`). Outside those hours the cron does no reminder query at all. At most 20 players per run.
- **At most one a day:** the day is written to `five_streak.reminded_day` before Cinder is called, so retries and overlapping runs never send twice; a failed call is not retried that day.
- **Cinder:** the website calls `POST /internal/five-reminder` on the Cinder Worker through the service binding `CINDER` with the header `X-Cinder-Secret`. Cinder opens a DM and sends one message in the player's language (profile language, otherwise the language of the last solved daily) with two link buttons: play (`/five`) and stop (`/five/stop?t=<token>`).
- **Stop link:** `GET /five/stop?t=…` only asks (link previews and scanners open links); its button POSTs the token and turns the reminder off. The token is random per player and says nothing about the account.
- **DMs closed:** Discord refuses DMs when the player has DMs from server members off or shares no server with Cinder. Cinder answers "closed", the website sets `remind = 2` (paused), and the profile says so; switching it on again resets it.
- **Off by default at runtime:** without the `CINDER` binding or without the `CINDER_SECRET` secret the cron skips reminders entirely.

## Setup for Nils (when releasing)

Nothing here costs money: a service binding call is free and not a public request; D1 stays within the free tier (a guest costs no query, a signed-in player one read per open and one or two writes per guess; the cron reads at most 20 rows twice an evening and deletes old rounds once a night).

1. **Backup**, then apply the migration by hand (production has no `d1_migrations` table):
   `bash scripts/backup-d1.sh --remote`
   `npx wrangler d1 execute DB --remote --file migrations/0036_five_daily.sql`
   `scripts/schema-check.sh` now expects both tables, so `deploy.sh` stops until the migration is in.
2. **Cinder first** (Card Bound repo, `cinder/`): deploy `hangout-cinder` with `cinder/wrangler.jsonc` as described in `cinder/README.md`. It already has `INTERNAL_SECRET` (used by the game's membership check).
3. **Website secret:** `npx wrangler secret put CINDER_SECRET` with the same value as Cinder's `INTERNAL_SECRET`. Without it the game and the streak work, only the reminder stays off.
4. **Website deploy** with `bash scripts/deploy.sh`. `wrangler.jsonc` declares the binding `CINDER` → `hangout-cinder`; Wrangler needs that Worker to exist in the account (it does).
5. **Check:** opt in with your own account and a streak ≥ 2 that is unsolved today, and look at `npx wrangler tail` around 21:23 Berlin for `five reminders {"day":…,"sent":1,…}`. Use the stop link once.

To change the time or the minimum streak without code, set the plain vars `FIVE_REMIND_HOURS` (e.g. `21,22`) or `FIVE_REMIND_MIN_STREAK` (e.g. `3`).

## Tests

- `node scripts/five-daily-unit.mjs`: calendar and DST, schedule (no repeats, deterministic), grading with double letters, streak rules, all handlers on a local D1 copy (guest, account, merge, opt-in, stop page, missing tables) and the cron with a mock Cinder (hours, eligibility, once a day, closed DMs, no binding).
- `scripts/five-daily-ui.py` (in `node scripts/e2e.mjs`): the daily in a real browser at 1280 and 390, DE and EN, guest and signed in, share text, reopening, merge, reminder prompt and the profile switch. The harness hands the script today's answers.
- Card Bound: `node --test checks/five-reminder.cjs` (mock Discord).
- Checks of the endless mode mark the daily as skipped in their browser (`FIVE_ENDLESS_INIT` in `scripts/browser_routes.py`).

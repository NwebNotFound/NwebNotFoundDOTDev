# Fünf: word of the day, day streak, Discord reminder (T-101)

Code: `src/five-daily.js` (server), `public/design/nwebos-games.js` (client, "Fünf"), migration `migrations/0036_five_daily.sql`. Cinder side: `cinder/reminders.ts` in the Card Bound repository.

## What players see

- Opening Fünf (`/five`, `/en/five`, desktop icon) starts with **Wort des Tages #N** / **Word of the day #N**: one word per Berlin day and language for everyone. #1 is the day in `EPOCH_DATE` at the top of `src/five-daily.js` (the launch day, 19 Dec 2026; `EPOCH5` in `public/design/nwebos-games.js` must match). Never change it again (it renumbers every day and breaks running streaks). Days before it count as #1 too, so a deploy the evening before already shows #1 and that round carries into the launch day. The DE and EN words differ.
- **Endlos** / **Endless** leaves the daily for the endless mode (random words, as before). Fünf remembers that for the rest of the day; the link "‹ Wort des Tages #N" brings it back. Once today's daily in a language is finished, Fünf opens straight in endless with that link (✓ solved, ✗ missed).
- After the daily: the result, the **day streak** (current and best), its definition, a countdown to the next word, **Ergebnis teilen** / **Share result** (an emoji grid without letters plus the link; Web Share on phones, the clipboard elsewhere) and **Endlos weiterspielen**.
- The day streak counts **days in a row on which the word of the day was solved**, in German or English. Playing and missing does not count, and solving both languages on one day counts once. The streak stays alive until a whole Berlin day passes without a solve.
- Solving the daily also unlocks **Wortschmied / Wordsmith** (the existing "solve a round of Five" badge).
- The Discord reminder is a switch in **Profile > Settings > Fünf**: **"Erinnere mich auf Discord, bevor meine Serie reißt"** / **"Remind me on Discord before my streak breaks"**, styled like the other settings rows. The game itself never asks (Nils, Q-52: no checkbox or prompt in the game). The profile header and the overview show the **Tage-Serie / Day streak** (the daily solved in a row); the endless streak (**Serie / streak**) stays in the Games tab, next to the day streak.
- Once a daily is over, the header says **Gelöst / Solved** or **Nicht gelöst / Not solved** instead of the guess counter, and the streak shows only in the result panel.

## How the answer stays secret

The page never receives today's answer. `GET /api/five/daily` returns the day number, the date, the time of the next word and (signed in) the player's rounds; `POST /api/five/daily/guess` returns only the marks of the guess. The answer comes back only when the round is over (solved, or six misses). The browser checks a guess against the public word list first, so a typo costs no request.

Guests have no server state, so their round and their day streak travel as **signed tokens** (`<value>.<HMAC-SHA-256>`, key derived from `SESSION_SECRET` with its own label, no new secret): each guess returns the round token for the next one, and a solve returns the next streak token. A browser cannot claim guesses it never made or a streak it never earned, so the answer is never one request away. What stays possible, as in any word-of-the-day game: someone can burn six real guesses in a second browser to see the word, then solve it elsewhere. Without `SESSION_SECRET` guests cannot play the daily (they get endless).

The schedule is secret-free but not readable at a glance: each language walks through its whole `[daily]` list in an order reshuffled every cycle (Fisher-Yates driven by a small PRNG seeded with `fuenf:<lang>:<cycle>:<list length>`). No word repeats within a cycle (453 days in German, 466 in English with the current lists). The site's code is public, so anyone who reads `src/five-daily.js` can compute future words; the game itself never carries them. **Changing a `[daily]` list reshuffles the remaining schedule** (and can change today's word): only edit it right after midnight, or not at all. `[solutions]` and `[allowed]` can change freely (they only feed endless mode and the guess check), as long as every `[daily]` word stays a valid guess.

## The daily word list

The word of the day comes only from the `[daily]` section at the end of `public/design/fuenf-words-<lang>.txt`, not from `[solutions]`. `[solutions]` is a news-frequency list: fine for endless mode, but it contains names (KLAUS, MESSI), English words and brands in German (PRINT, APPLE), abbreviations (GROKO) and news topics (war, crime, disease, politics, religion). A word of the day is the same for everyone and gets shared, so `[daily]` is curated by hand. The rule for adding a word:

- a common, pleasant, everyday word that any player of that language knows: nouns, verbs, adjectives, preferably the base form (APFEL, LESEN, MUTIG; not EINEM, IHREN, WURDE or plurals like BÄUME);
- no proper names, places, countries or cities, brands, abbreviations; in German no English words, except loans that are plain German now (SPORT, MUSIK, HOTEL, PIZZA);
- nothing about death, violence or weapons, illness, religion or ethnicity, politics, sex, drugs or alcohol, and no word with a common rude second meaning;
- every `[daily]` word must also be a valid guess (in `[solutions]` or `[allowed]`); the client ignores `[daily]`, so it never adds guesses.

`node scripts/five-daily-unit.mjs` checks that each list has at least 365 words, five letters, no duplicates, only valid guesses, and none of a sample blocklist (PRINT, APPLE, KLAUS, JUDEN, HAMAS, MESSI, HÖCKE and more). Current size: 453 German, 466 English words, so the first cycle lasts more than a year in both languages.

## Guests and accounts

| | Guest | Signed in |
|---|---|---|
| Today's rounds | this browser (`nwebos.five.daily`), with the round token the Worker signed after the last guess. The server stores nothing. | `five_daily`, one row per player, day and language |
| Day streak | this browser (`nwebos.five.daily.streak`), as the streak token the Worker signed at the last solve | `five_streak` (written in the same D1 batch as the solving round) |
| After signing in | — | Fünf sends the signed streak and today's signed round tokens once to `POST /api/five/daily/merge` and deletes the local streak. Unsigned claims count for nothing; a round token only counts for today and its language. |

Deleting the profile deletes both tables' rows; the data export lists them (without the stop token).

## The reminder

- **Who:** signed-in players who opted in (`five_streak.remind = 1`), whose streak is at least 2 days (`FIVE_REMIND_MIN_STREAK`), and who have not solved today's word (their last solved day is yesterday).
- **When:** the existing hourly cron (`23 * * * *`, no new trigger) at 16:23 Berlin (Nils, Q-52: "around 16:00, not later"; `FIVE_REMIND_HOURS`, default `16`). Outside that hour the cron does no reminder query at all. At most 20 players per run, the longest streaks first.
- **At most one a day:** the day is written to `five_streak.reminded_day` before Cinder is called, so overlapping runs never send twice. A failed call (Cinder or Discord down) clears that mark again; with the default single hour nothing sends later that day (a later DM would break the "not later than 16:00" rule), but an extra hour in `FIVE_REMIND_HOURS` would retry it, and Cinder drops a repeat for the same player and day.
- **Cinder:** the website calls `POST /internal/five-reminder` on the Cinder Worker through the service binding `CINDER` with the header `X-Cinder-Secret`, which must equal Cinder's own `FIVE_SECRET` (separate from the `INTERNAL_SECRET` of the game's membership check, so neither caller can use the other's endpoint). Cinder opens a DM and sends one message in the player's language (profile language, otherwise the language of the last solved daily) with two link buttons: play (`/five`) and stop (`/five/stop?t=<token>`).
- **Stop link:** `GET /five/stop?t=…` only asks (link previews and scanners open links); its button POSTs the token and turns the reminder off. The token is random per player and says nothing about the account.
- **DMs closed:** Discord refuses DMs when the player has DMs from server members off or shares no server with Cinder. Cinder answers "closed", the website sets `remind = 2` (paused), and the profile says so; switching it on again resets it.
- **Off by default at runtime:** without the `CINDER` binding or without the `CINDER_SECRET` secret the cron skips reminders entirely.

## Setup for Nils (when releasing)

Nothing here costs money: a service binding call is free and not a public request; D1 stays within the free tier (a guest costs no query, a signed-in player one read per open and one or two writes per guess; the cron reads at most 20 rows once an afternoon and deletes old rounds once a night).

1. **Backup**, then apply the migration by hand (production has no `d1_migrations` table):
   `bash scripts/backup-d1.sh --remote`
   `npx wrangler d1 execute DB --remote --file migrations/0036_five_daily.sql`
   `scripts/schema-check.sh` now expects both tables, so `deploy.sh` stops until the migration is in.
2. **Cinder first** (Card Bound repo, `cinder/`): make a new random value (32+ characters), set it on Cinder with `npx wrangler secret put FIVE_SECRET -c cinder/wrangler.jsonc`, then deploy `hangout-cinder` as described in `cinder/README.md`.
3. **Website secret:** `npx wrangler secret put CINDER_SECRET` with the same value as Cinder's `FIVE_SECRET`. Without it the game and the streak work, only the reminder stays off.
4. **Website deploy** with `bash scripts/deploy.sh`. `wrangler.jsonc` declares the binding `CINDER` → `hangout-cinder`; Wrangler needs that Worker to exist in the account (it does).
5. **Check:** opt in with your own account and a streak ≥ 2 that is unsolved today, and look at `npx wrangler tail` around 16:23 Berlin for `five reminders {"day":…,"sent":1,…}`. Use the stop link once.

To change the time or the minimum streak without code, set the plain vars `FIVE_REMIND_HOURS` (e.g. `15,16`) or `FIVE_REMIND_MIN_STREAK` (e.g. `3`).

## Tests

- `node scripts/five-daily-unit.mjs`: calendar and DST, schedule (no repeats, deterministic), the curated `[daily]` lists, grading with double letters, streak rules, all handlers on a local D1 copy (guest tokens incl. forged and replayed ones, account, merge, opt-in, stop page, missing tables) and the cron with a mock Cinder (16:xx only, eligibility, once a day, closed DMs, a failed call cleared for a retry hour, no binding).
- `scripts/five-daily-ui.py` (in `node scripts/e2e.mjs`): the daily in a real browser at 1280 and 390, DE and EN, guest and signed in, share text, reopening, merge of a signed guest streak, no prompt in the game, focus kept when the on-screen keyboard hides, and the profile switch. The harness hands the script today's answers and signed guest streaks.
- Card Bound: `node --test checks/five-reminder.cjs` (mock Discord).
- Checks of the endless mode mark the daily as skipped in their browser (`FIVE_ENDLESS_INIT` in `scripts/browser_routes.py`).

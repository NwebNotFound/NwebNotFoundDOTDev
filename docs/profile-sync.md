# What follows your account to other devices

Plain language first, details below. Code: `src/sync.js` (what the server accepts), `src/profile-v3.js` (`sync`, `syncRead`, the export), `public/design/nwebos-sync.js` (the client), migration `migrations/0032_user_sync.sql`.

## What you get

Signed in with Discord, these follow you to every device you sign in on:

| What | Where it is kept | Rule when two devices disagree |
|---|---|---|
| Theme, sound, boot animation, reduced motion | `user_prefs` (since profile v3) | The account wins. Every change is saved at once. |
| Language | `user_prefs.lang` | See "Language" below. |
| Game stats (Five, Pixel Mines), the badges the server awards (first hello, five in a row, Pixel Wall, ...) | `game_stats`, `user_badges` (since profile v3) | Unchanged. Every finished round is saved by the server. |
| Five word of the day: today's rounds and the day streak (T-101) | `five_daily`, `five_streak` (migration 0036, `src/five-daily.js`) | Not a sync namespace: the server grades every daily guess and keeps the round, so every device sees the same board. A guest keeps it in this browser (`nwebos.five.daily`, `nwebos.five.daily.streak`); after sign-in Five sends it once to `POST /api/five/daily/merge` and removes the local streak. See `docs/five-daily.md`. |
| Badges found on a device (Terminal secrets, Studio B, Music, "First boot", ...), and their progress | `user_sync`, namespace `badges` | Union. The earliest date wins, progress takes the larger value, the Studio B bits add up. |
| Chirp follows and saved posts | `user_sync`, namespace `chirp` | The newer change wins per source or post. Unfollowing and unsaving travel too. |
| Wallpaper (a desktop paper or a Gallery picture) | `user_sync`, namespace `desk`, key `w` | The newer choice wins. |
| Favourite Gallery pictures | `user_sync`, namespace `desk`, keys `g:<folder>/<slug>` (1, or null once removed) | The newer change wins per picture. At most 200 favourites and 40 removals; the newest are kept if 8 KB comes first. |
| An unfinished round of Five or Pixel Mines | `user_sync`, namespace `games` | The newest move wins per game. A round finished (or abandoned with New game) on one device is cleared on the others. |

**Not synced, on purpose:** the window layout (which windows are open, where, how big). Screens differ between a phone and a desktop, so each device keeps its own. Also never synced: drafts, admin keys, `nwebos.user`, `nwebos.loggedout`, Pixel Wand sketches, anything from the private reader or admin.

## Unfinished game rounds

Five and Pixel Mines keep the round in progress in `localStorage` (`nwebos.games.resume`) for everyone, guests included, so closing the window or reloading the page picks up where it stopped, with the note "Weiter, wo du aufgehört hast." / "Picking up where you left off." and New game still at hand.
- **What is kept.** Five: the word list language, the submitted guesses (letters typed but not entered stay in the tab) and the scrambled word. Pixel Mines: the size, the scrambled board (mines, open squares, flags) and the elapsed seconds. Five saves after each entered guess, Pixel Mines 0.4 s after the last move and when the window closes or the tab is hidden.
- **Shape.** `{ c: { five: [state | null, at], mines: [state | null, at] } }`. `at` is the time of the move; `null` means the round ended. `five` = `{ g: [1-5 guesses], n, v: "de" | "en", w }`, `mines` = `{ b: 81 hex digits, n, s: 0-999, v: "9x9" }`. `n` is a number from 1 to 2^31-1 that scrambles `w` and `b`. That is not encryption (the code is public), only a guard against reading the answer at a glance in devtools or storage. The server checks the shape strictly (`src/sync.js` `GAME_STATES`), and the client applies the same check before it uploads anything, so a damaged save can never stop sync for the page. Restoring checks again: 10 mines, no open mine, no flag on an open square; otherwise the save is dropped.
- **Fair play.** The mine layout only rebuilds the board; no mine is shown. A finished round is cleared at once (before its score is sent), so it can neither be reopened nor counted twice on this device. The empty cell travels, so a round finished on device B is cleared on device A at A's next load (a game window that is already open then switches too). Two devices playing the same round at the same moment before either syncs could each finish it; the server's stats count what each device sends.
- **Requests.** No request per move: a move only marks the namespace for the usual debounced write (5 s, plus the `keepalive` flush when the tab is hidden). A session typically writes the `games` row a few times.

**Guests** keep everything in this browser only, exactly as before. Nothing is sent. When a guest signs in, what the device has is merged into the account once (below).

## Language

The language is the address (`/de`, `/en`) plus the cookie `nnf_lang`, which a visit to either sets. Only a language **picked** on this device counts as its own choice: a click on a Deutsch/English switch (`a[hreflang]`, `[data-p3-lang]`) stores `nwebos.langpick`. Opening an `/en` or `/de` address, for example a shared link, sets the cookie but never changes the account's language.
- The account has no language yet: this device's picked language is saved (a cookie from a mere visit is not).
- This device switched language since it last agreed with the account: the new choice is saved.
- Otherwise the device adopts the account's language by setting its cookie. The page that is open stays as it is; the next visit without `/de` or `/en` opens in the account's language. There is no redirect and no reload.

## Settings on first sign-in

For each setting the account has not stored (no row at all, or an empty field), this device's explicit choice is saved. Explicit means the visitor set it: a theme in `summer-theme`, sound muted, boot animation off, reduced motion on or off, a language cookie. A device that never changed anything uploads nothing. Where the account already has a value, the account wins, as before.

## How it works

- **No extra request on page load.** The first `/api/me` of a page is asked as `/api/me?sync=1`; the answer carries `sync: { badges: { rev, json }, chirp: {...}, desk: {...}, games: {...} }`. Later checks (every foreground, at most once a minute) are plain `/api/me`. Only an account change in a running tab asks once more.
- **Writes** are `POST /api/profile/sync` with `{ ns, rev, json }`. Same-origin owner guard as the other profile writes (foreign `Origin`: 403, no session: 401). The server accepts only the four namespaces, only keys from fixed lists or strict patterns (badge ids, Chirp sources, wallpapers or `g:`/`gp:` Gallery wallpapers, `g:<folder>/<slug>` favourites, `s:<post id>`, `five`, `mines`), and at most 8 KB per namespace (413). It stores its own canonical re-serialisation, never the request text.
- **Debounced.** A change is sent about 5 seconds later, and once more with `keepalive` when the page is hidden or closed. There is no polling. A payload that equals what the server already has is not sent; the server also skips the write when the stored text is identical.
- **Conflicts.** `rev` is a counter. A write with an old `rev` gets `409` with the current row; the client merges (rules above) and retries once, without another read. Two tabs or a lost response therefore cannot double-apply: every merge rule is idempotent (union, earliest date, maximum, newest stamp), so applying the same data twice changes nothing.
- **First sign-in on a device.** A device that has never synced a namespace merges what it has with the account's row. For "newest wins" values the device's stamp is 0, so the account's value wins a clash; values only the device has are added and uploaded once. An account without a row for a namespace gets one only if the device has something to put in it. Signing in with a different account on the same device starts over as a new device (the device's discoveries are then added to that account too).
- **Language.** The account language is adopted only by a device that has no explicit language choice of its own (no `nnf_lang` cookie); a device that chose one keeps it and does not overwrite the account unless it switched after last agreeing with it.
- **Seen marker.** A followed source stores the newest entry seen. Entry ids cannot be ordered, so the most recently changed marker wins; a device that moves its marker later can move another device's marker back, and an unread dot may reappear there.
- **Chirp details.** Post ids are slugs, which cannot be ordered, so "newest" uses the time a change was made on a device, not the id. Saved posts store id and title (60 characters) only; at most 200 posts and 40 removals, and the newest are kept if the 8 KB limit comes first (roughly 80 posts with long titles). A post saved on another device shows in the Saved list with its title and no link until it appears in the timeline.
- **Export and deletion.** `GET /api/profile/export` includes a `sync` list (namespace, revision, time, content). `POST /api/profile/delete` removes the `user_sync` rows with the rest. The optional public page (`/u/<handle>`, [public-profile.md](public-profile.md)) reads the `chirp` row only when its owner shows saved posts, and the `badges` row only when they show achievements.

## Cost per signed-in session

Cloudflare free tier in mind (workers, D1 rows read and written):
- Load: 0 extra requests. `/api/me?sync=1` reads at most 4 more rows (one query on the primary key prefix).
- Writes: one `POST /api/profile/sync` per namespace that changed, each 1 read and at most 1 row written (0 when nothing changed). A typical session writes 0 to 3 rows. A conflict adds one request.
- Pages that stay open do not poll.

## Rollback

The migration only adds a table. The previous Worker ignores it. The new client sends nothing if the route is missing (a failed request is ignored), and `/api/me` without `?sync=1` is unchanged.

**Worker before the migration.** If this code is live and `user_sync` does not exist yet, nothing breaks and nothing is logged as an error. `/api/me?sync=1` answers `sync: { off: true }`, and `POST /api/profile/sync` answers `200 { ok: false, unavailable: true }`. The client then stops for the rest of the page: no further sync requests, no retries (it does the same after any other answer that is not `ok` or a conflict, for example a missing route). Language and the other settings, which live in `user_prefs`, keep working. Checked by `scripts/nwebos-unit.mjs` (handler and client) and by the "Sync: ohne Tabelle" check in `scripts/e2e.mjs` (the table is renamed away for three requests).

## Tests

`scripts/nwebos-unit.mjs` (shape rules, merge rules, two simulated devices against the real handler with an in-memory table), `scripts/e2e.mjs` ("Sync: ..." checks next to the profile v3 checks: write, read through `/api/me?sync=1`, conflict, no-op, size limit, foreign origin, export, deletion). The two-device run uses a fake table, so a real browser pass with two profiles is still to do.

**Browser scripts are devices.** Every Playwright context is a new device, and the scripts share a few signed-in accounts. A signed-in context uploads its explicit choices (language cookie, theme, mute) and adopts what the account holds, so one context's leftovers reach the next. `scripts/e2e.mjs` therefore clears `user_sync` and `user_prefs.lang` before each browser script (`freshDevice`) and puts the owner's theme on `auto` for the style guard. A script that opens several contexts of one account and needs a fixed language gives those contexts an explicit `nnf_lang` cookie (a device with a choice of its own keeps it). Fixtures that answer `/api/me` match `/api/me?sync=1` too.

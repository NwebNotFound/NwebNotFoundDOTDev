# Public profile (/u/&lt;handle&gt;)

Plain language first, details below. Code: `src/public-profile.js` (rules, page, handlers), `src/nwebos-apps.js` `publicTab` (the settings), `public/design/nwebos-apps.js` `initPublicForm` (saving in place), `public/design/nwebos-userpage.css` (the page), migration `migrations/0037_public_profiles.sql`.

## What a visitor gets

A signed-in visitor can give themselves a public page at `nwebnotfound.dev/u/<handle>` (English: `/en/u/<handle>`). It is **off until they switch it on** in Mein Profil > Öffentlich / Public. While it is off, or for a handle nobody has, the address answers the same 404 page ("There is no profile here … or the profile is private"), never 403, so nobody can tell a private profile from a missing one.

| Section | Default | Where it comes from |
|---|---|---|
| Discord name and picture, the handle | always | copied from the Discord sign-in at each save and sign-in |
| Avatar frame (none, Luna, Polaroid, Pixel) | Luna | CSS only, no new art |
| Background (meadow, studio, desktop, blue) | meadow | the desktop's own wallpapers, day and night |
| Favourite projects (up to 3) | on, empty until chosen | public rows of the Projects folder |
| Favourite music (up to 3) | on, empty until chosen | released tracks and loops |
| Achievements | on | account badges plus badges found on a device and synced |
| Five and Pixel Mines | on | `game_stats` |
| Saved Chirp posts (10 newest) | **off** | the ids in `user_sync` namespace `chirp`; only official blog, music and writing posts that are still public, named and linked by the site's own timeline (`publicNews`). The title a device synced is never shown, and saved guestbook entries (other visitors' messages), release notes and Card Bound articles are left out |
| Card Bound | **off** | a link to the game, or to the player's own Card Bound share link if they paste it |
| Search engines | **off** (`noindex`) | the page asks not to be indexed unless allowed |

**Never on the page:** reading progress, e-mail (the site never stores one), the Discord ID (the picture is served through `/u/<handle>/avatar`, so the CDN address that contains the ID never reaches a visitor), Card Bound decks or hands, guestbook drafts, anything from the admin.

**Favourite artwork** is not offered yet: the Gallery is not on `main`. When it lands, a fourth favourites list can use its public items the same way.

## Cross-app links (brief §14)

| From | To | State |
|---|---|---|
| Public profile | Chirp guestbook | new: "Write in the guestbook" button |
| Guestbook / Chirp visitor post | the author's public profile | new: the name links to `/u/<handle>` while that profile is public |
| Mein Profil > Öffentlich | guestbook, the public page, a private preview | new |
| Projects | Chirp updates | new per project with a Chirp profile (Blog, Music, Writing, this website); Card Bound already had "What's new" |
| About me | guestbook | existed (Guestbook button) |
| Chirp music / chapter / blog items | Music player (`/music?track=`), library (`/writing/<series>/<n>`), blog (`/blog/<slug>`) | existed (the title links open the window) |

`/u/…` addresses are pages, not desktop windows: the shell's link routing leaves them alone (`osPath` in `public/design/nwebos.js`).

## Card Bound

Card Bound has no public, read-only, cacheable endpoint the site could call for a linked account today. Its shared profile (`POST /api/shared-profile` with a share code, `profile-public.ts`) needs a session on the game and a code from the owner. So the page only links: to the game, or, if the owner pasted it, to their Card Bound share link (`https://cardbound.nwebnotfound.dev/#profile/code/<24 characters>`, only the code is stored).

To show a summary (level, title, favourite cards, collection completion) on this page, Card Bound would need something like `GET /api/public-profile/<share code>` that returns the same `SharedProfile` the share dialog previews (name, title, frame, avatar card, showcase card ids, no deck, hand, history or account id), answers 404 for a revoked or unknown code, and sends `cache-control: public, max-age=300`. The site would then fetch it server-side on a cache miss of the page. Not built; the Card Bound repository was not changed.

## How it works

- **Storage.** One row per account in `public_profiles` (migration 0037, additive): `handle` (UNIQUE, the page lookup), `public` (0/1), `name` and `avatar` (the Discord snapshot), `json` (what to show, validated and re-serialised, at most 4 KB). `user_sync` could not hold it: it is keyed by account and has no lookup by handle.
- **Writes.** `POST /api/profile/public`, JSON from the window or a plain form (no JS: 303 back to `/profile?tab=public&saved=1` or `&error=<code>`). Same-origin guard as the other profile writes (foreign or missing `Origin` 403, no session 401, GET 405). Errors: `handle`, `reserved`, `taken` (409), `favourites`, `cardbound`, `invalid` (400). The owner's names (`nils`, `nweb`, `nwebnotfound`) are reserved for the site owner; site words and the site's characters (`cinder`, `luna`, `cardbounddev`, …) for no one.
- **Handles.** 3 to 24 characters, `a-z 0-9 - _`, starting and ending with a letter or digit. The first suggestion is the Discord username cleaned up. Changing the handle frees the old one at once (it answers 404). `/u/Lena` 301s to `/u/lena` (the query, e.g. `?preview`, is kept). A freed handle can be taken by someone else; there is no hold period yet.
- **Reads.** `GET /u/<handle>` never reads the session (one exception: `?preview`, below). A cache miss costs one indexed row plus only the rows of the sections that are switched on (badges, game stats, two sync rows, projects, releases, and the public timeline only when saved posts are shown).
- **Caching.** The rendered page (and the 404) is kept in the Cache API for 120 s per language (`s-maxage`). Browsers get `public, max-age=10` for a page and `no-cache` for a 404, also when the answer comes from the Cache API, so publishing shows at once and a returning visitor sees a page switched off within seconds. The unprefixed `/u/<handle>` picks its language from cookie and `Accept-Language` and says so (`vary: accept-language, cookie`). A save, a name/picture change at sign-in and the deletion purge this location's copy at once. Other Cloudflare locations may show the old page (and picture) for up to two minutes, so switching a profile off or deleting it takes at most that long everywhere.
- **Preview.** `/u/<handle>?preview` shows the owner their own page while it is private (`private, no-store`, `noindex`); for everyone else it is the same 404.
- **Picture.** `/u/<handle>/avatar` serves the Discord CDN picture of a public profile; 404 otherwise. Our copy lives as long as the page's (120 s, purged with it); browsers may keep it for five minutes.
- **Export and deletion.** `GET /api/profile/export` includes `public_profile` (handle, public, name, settings). `POST /api/profile/delete` removes the row.

## Cost (free tier)

No polling, no cron. A page view is one Worker request; a cache hit reads nothing from D1. A cache miss reads 1 to about 30 rows. A save writes one row. The guestbook query gains one primary-key lookup per entry (like the hearts count beside it). Before migration 0037 the missing table is noticed once per isolate, not on every request.

## Rollback

The migration only adds a table. Without it (Worker shipped first): the Public tab says public profiles are not set up yet, saving answers `200 { ok: false, unavailable: true }`, `/u/…` is 404, and Chirp and the guestbook fall back to queries without profile links. Checked by the "ohne Tabelle (vor Migration 0037)" step in `scripts/e2e.mjs`.

## Tests

`scripts/public-profile-unit.mjs` (rules, page, escaping, privacy, the tab, the cross-app links; run by `scripts/nwebos-unit.mjs`), HTTP checks "Öffentliches Profil: …" in `scripts/e2e.mjs`, the browser script `scripts/nwebos-public-profile-ui.py` (settings tab, page DE/EN at 1280 and 390 day/night, 404, no JS, keyboard, reduced motion, guestbook link).

# Shared account across NwebNotFound

One Discord account, one sign-in on nwebnotfound.dev, recognised by connected apps. Card Bound is the first connected app. This file is the single description of the architecture. Card Bound's [hosting notes](https://github.com/NwebNotFound/CardBound/blob/main/docs/HOSTING.md) link here.

Status: **live since 16 December 2026.** The one-time key setup below is done; the steps stay here for a key rotation.

## Who owns what

| Piece | Where | Holds |
|---|---|---|
| Discord OAuth with the client secret | Website Worker, `/auth/discord/*` | `DISCORD_CLIENT_SECRET`, `SESSION_SECRET` |
| Website session | D1 `sessions`, cookie `nnf_session` | Discord ID, display name, avatar |
| Ticket signing | Website Worker, `src/handoff.js` | `HANDOFF_SIGNING_KEY` (Ed25519 private key, secret) |
| Ticket checking | Card Bound, `nweb-login.ts` | `NWEB_HANDOFF_KEY` (public key, not secret), `NWEB_ORIGIN` |
| Game session | Card Bound hall, cookie `__Host-cardbound_member` | Hash of a random token, owner `discord:<id>` |
| Discord Activity | Card Bound, Embedded App SDK + PKCE | Separate 6-hour session, no cookie, unchanged |

The account key everywhere is the Discord user ID. Nothing is matched by name or email, so no two accounts can be merged by accident and every existing save keeps its owner.

## The flow

1. A visitor opens Card Bound without a game session. Once per tab the game asks quietly: `/auth/nweb?silent=1` stores a single-use state bound to this browser and sends it to `https://nwebnotfound.dev/auth/handoff?app=cardbound&state=…&silent=1`.
2. Signed in on the website: the website answers with a 60-second ticket `{v, iss, aud, sub, name, st, iat, exp, jti}` signed with Ed25519, sent to the fixed address `https://cardbound.nwebnotfound.dev/auth/nweb/callback`.
3. The game consumes its state first (so a ticket works once and only in the browser that asked), checks signature, issuer, audience, state, time and the Discord ID format, then creates its normal host-only session for `discord:<id>`. The existing save opens.
4. Signed out on the website: the quiet check returns `handoff=none` and the game shows its usual front door, with no message and no second attempt in that tab.
5. **Sign in with Discord** in the game goes the same way without `silent`. If the website has no session, the website runs its normal Discord login (`prompt=none`, one consent at most) and then continues to the game. The visitor ends up signed in on both.

Return addresses come from a fixed list in `src/handoff.js`, never from the request. The website never starts a Discord prompt on its own.

## What the player experiences

- Website first, then the game: the game opens signed in. Two invisible redirects, no prompt.
- Game first: one Discord sign-in, then signed in on both.
- Refresh, new tab, other device: each host keeps its own 30-day session. If the game session expires while the website one is valid, the next visit renews it quietly.
- Signing out of the game pauses the quiet check in that browser until the player deliberately signs in again. Signing out of the website does not sign the game out (see limits).
- A different account is never swapped in silently. An existing game session always wins until the player signs out.
- Invitation links keep their `#table/…` fragment through the quiet check.
- The Discord Activity never uses this flow. Optional presence stays a separate choice after login.

## Production setup (one time, owner only)

**Live since 16 Dec 2026** (website version 6dc14ecb, game 95e969d0). The private key exists only as the website secret; the matching public key is in the game's `edge/wrangler.jsonc`. Repeat these steps only to rotate (see Rollback for the order).

1. Generate a key pair on a trusted machine, never in CI logs:
   ```powershell
   node -e "const k=require('node:crypto').generateKeyPairSync('ed25519');console.log('private',k.privateKey.export({format:'der',type:'pkcs8'}).toString('base64url'));console.log('public',k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url'))"
   ```
2. Website: `npx wrangler secret put HANDOFF_SIGNING_KEY` and paste the private value. Deploy the website as usual. `/auth/handoff` answers `handoff=unavailable` until the secret exists, so the order does not matter.
3. Card Bound: add `NWEB_ORIGIN = "https://nwebnotfound.dev"` and `NWEB_HANDOFF_KEY = "<public value>"` to `vars` in `edge/wrangler.jsonc` (both public), rebuild and deploy through the reviewed release process.
4. Check: sign in on nwebnotfound.dev, open cardbound.nwebnotfound.dev in the same browser, expect your own save without a prompt. Then a private window: the front door, no loop.

No new Cloudflare resources, bindings, tables or paid features are involved. Each sign-in costs two extra Worker requests.

## Rollback

- Remove `NWEB_ORIGIN` or `NWEB_HANDOFF_KEY` from the game: it returns to its own Discord login immediately. Existing game sessions stay valid.
- Delete `HANDOFF_SIGNING_KEY` from the website: the game falls back to direct Discord on a click and shows the front door on the quiet check.
- Rotate the key in this order, so no sign-in fails in between: (1) generate a new pair; (2) set the game's `NWEB_HANDOFF_KEY` to `new,old` (comma-separated) and deploy the game; (3) put the new private key on the website; (4) later, drop the old key from the game. Old tickets expire within a minute. If the keys ever disagree anyway, a deliberate sign-in in the game falls back to Discord directly and a background check stays quiet: nobody is locked out.
- A Discord sign-in that started in the game and is cancelled or fails on Discord returns to the game (through the handoff with `silent=1`), not to the NwebOS desktop.

## Security notes

- The game never sees the website cookie as a credential: the edge forwards only `cardbound_*` cookies to the hall.
- A ticket carries the Discord ID and display name only. No Discord token, website session or email.
- Replay: the state is deleted before the ticket is checked, and the ticket must repeat it. Copying the callback URL to another browser fails because the start cookie is host-only.
- Clock skew: tickets live 60 seconds, the game accepts at most 30 seconds of future issue time and refuses lifetimes over 2 minutes.

## What follows the account to other devices

Settings, game stats, badges, Chirp follows and saved posts, and the wallpaper follow a signed-in account across devices. The window layout stays on each device. See [profile-sync.md](profile-sync.md). An optional public page at `/u/<handle>` (private by default) is described in [public-profile.md](public-profile.md).

## Known limits and follow-ups

- **Sign out everywhere** is not built. Website and game sessions end separately. A cascade needs a POST from the game to the website logout and a reverse ticket. Deferred.
- `nnf_session` is set for `.nwebnotfound.dev` because `mc.` relies on it. Narrowing it to the apex needs the same ticket approach for `mc.` first.
- The website's Discord login always returns to the production address, so the interactive website login cannot be completed on localhost. Local tests seed website sessions instead (as `scripts/e2e.mjs` does).
- Not yet verified against the live Discord application: that the shared application accepts the website's confidential exchange and the game's PKCE exchange side by side (both work today separately).

## Tests

| Test | What it proves | Uses |
|---|---|---|
| `website/scripts/handoff-unit.mjs` | Ticket shape and signature, quiet and interactive branches, refusals | Local key pair |
| `cardbound/checks/nweb-login.cjs` | Existing save opens, single use, browser binding, ten forged or stale tickets, fallbacks, Activity separation | Local key pair, in-memory SQLite |
| `review/sso/sso_journeys.py` (outside the repos) | Real website Worker and real game server in Chromium: both journeys, refresh, second device, expiry both ways, sign-out pause, account switching, invite fragment | Local wrangler + D1, disposable game data, seeded sessions, Discord stubbed |

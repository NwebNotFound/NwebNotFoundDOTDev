# Releasing the Pixel Wall

The app opens at `/pixelwand`, `/de/pixelwand` and `/en/pixelwand`. It uses a single board on the main website. The sketchpad saves a separate 128 × 128 drawing to the current browser. Saving a PNG or editing that sketch makes no placement request.

## Modes and configuration

| `PIXELWAND_MODE` | Behavior |
| --- | --- |
| Unset, `disabled` or an unknown value, including `write` | The fallback page remains and the API returns 404. |
| `read-only` | Anonymous reads work. Placement, reporting and moderation return 403. |
| `frozen` | Anonymous reads work. All write routes return 423. |
| `public` | Eligible signed visitors can paint and report. The designated owner can moderate. Missing required bindings reduce this to read-only. |

1. Check the target database, record a recovery point and validate the additive migration on a local copy. Apply `migrations/0027_pixelwand.sql` once to the existing main D1 binding `DB`. The project keeps its migration history manually. Use `scripts/schema-check.sh` to check columns. Verify a single row with `id=1` in `pixelwand_board` and a 32-character generation. Applying 0027 again preserves the board and any existing pause.
2. Keep the existing Discord client settings, signing secret and Turnstile secret. Set `PIXELWAND_OWNER_DISCORD_ID` to the verified owner account and a separate high-entropy `PIXELWAND_NETWORK_PEPPER` secret. Use at least 32 random bytes, encoded as hex or base64. Neither value belongs in the client or in a committed config. Confirm that Turnstile accepts `nwebnotfound.dev` and the `pixelwand` action. Check direct edge routing and avoid Pseudo IPv4 overwriting client addresses. Invalid or absent edge metadata rejects submissions.
3. Run the tests below, then deploy the selected mode. For a live smoke check, load the German and English pages as a guest. Read `/api/pixelwand` and a diff using the returned generation and cursor. Check that the board is visible, the sketchpad stays private and the shared canvas exposes no names or IDs. Do not send live test placements, reports or moderation requests.
4. Watch the Worker for 5xx responses, challenge errors, D1 usage and open reports. A first recovery snapshot is due at the next successful hourly maintenance run. The public UI and API both report the actual board state.

For an incident, use **Pause wall** in the moderator panel first. The D1 admission check also covers requests already waiting for verification. After the pause, use `read-only` or `frozen` for a deployment-level write stop, or `disabled` to remove reads too. Keep the additive schema when reverting application code. Keep maintenance running so expired data continues to be scrubbed. To rotate the network secret, pause admissions through one full 60-second cooldown and deploy the replacement before reopening.

## Verification

- `node scripts/pixelwand-d1.mjs` applies 0027 to disposable local D1. It checks races, replay and cooldown, signed sessions, trusted network metadata, anonymous reads, correction, moderation, retention, recovery and the tenth-placement badge.
- `node scripts/pixelwand-source-unit.mjs` checks request IDs and retries for transport failures.
- `node scripts/e2e.mjs` runs the broader suite. The general UI scenarios explicitly use the disabled fallback. The Pixel Wall integration harness launches a separate key-protected loopback Worker to exercise disabled, read-only, frozen and public modes. It uses signed synthetic accounts and a local Siteverify response, without contacting Discord or Turnstile.
- For focused browser work, start a local preview with `--var MC_INGEST_TOKEN:e2e-token --var PIXELWAND_MODE:disabled` and its own local database, then run `python scripts/pixelwand-ui.py http://127.0.0.1:8797` and `node scripts/pixelwand-integration.mjs http://127.0.0.1:8797` with the preview port. Set `PYTHON` if the integration harness should use a different Python executable.

See [placement and retention](pixelwand-placement-contract.md) and [moderation and recovery](pixelwand-moderation-contract.md).

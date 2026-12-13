# Moderating and recovering the Pixel Wall

Only the signed Discord account specified by `PIXELWAND_OWNER_DISCORD_ID` can use the moderation endpoints. Minecraft rank alone grants no rights here. Open **Pixel wall** directly or through the owner’s Admin window. On a narrow display, open **Details**, then **Moderation**. Every write goes through the canonical main site with a live session, same-origin check and an explicit confirmation.

## Reviewing the board

- Select a square or choose one of the open reports to center it. Reports show the current visible placement and how many visitors flagged it. Dismissing a report marks that placement reviewed. A later repaint never inherits the flag.
- **Pause wall** stops new placements at the database transaction boundary. People can still view the drawing and report visible cells. The owner can repair it and select **Resume wall**. A deployment-level frozen mode additionally stops moderator writes.
- **Undo pixel** restores the preceding color, including blank. **Clear pixel** removes a colored square. A corrective event rotates the board generation, records the previous color and target event, and preserves undo history.
- **Block for 24h** temporarily removes the selected artist’s posting access. The panel lists active blocks for early release. The blocked member sees when access returns. No actor key, Discord name or account ID is exposed in the review UI.
- **Undo their last hour** removes only still-visible work by the selected artist in the last 60 minutes. Newer work by others stays intact. A selected artist can only be identified while their private history link exists.
- To restore an area, select a square, mark the first corner, select the opposite corner and choose a backup. The maximum is 16 × 16. The recorded sequence is the historical boundary. **Undo group** reverses the most recent group while protecting later edits. No action overwrites a different board generation or an unreviewed newer selection.

## Recovery

Hourly maintenance records a 16 KiB row-major palette snapshot in the first run of each six-hour interval, retaining the newest 14. The backup includes the matching cursor and no identity data. These copies live in the main database and support checking a reconstruction. Area repairs use the event log at the chosen backup cursor. They require intact history.

For suspected corruption, pause admissions and preserve a separate copy of the active database. Rehearse on an isolated copy. If only `pixels` is damaged, reconstruct the projection from the latest event at each coordinate, skipping null colors, and assign a new generation in the same transaction. Compare the reconstructed colors at a known cursor against the matching backup and verify a restart. `node scripts/pixelwand-d1.mjs` checks a simulated lost cell, a failed rebuild with rollback, a full rebuild and a restart without touching the live database.

If the event log is damaged, stop reads and writes, recover history into an isolated database and reconcile newer records, deletions and expirations before switching traffic. Keep a rollback copy, confirm authorization for any destructive production restore and assign a fresh generation before reopening reads. Verify the public snapshot and diff without placing test pixels, then resume admissions.

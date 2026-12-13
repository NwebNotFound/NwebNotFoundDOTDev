import { readPixelSnapshot } from "./pixelwand-store.js";

// Remove account associations without making holes in the shared drawing or undo history.
export function forgetPixelMember(db, id) {
  const who = "(SELECT actor FROM pixelwand_members WHERE discord_id = ?)";
  return [
    db.prepare(`UPDATE pixel_log SET user_id = NULL, request_id = NULL, placed_at = placed_at / 60000 * 60000 WHERE user_id = ${who}`).bind(id),
    db.prepare(`UPDATE pixels SET user_id = NULL, placed_at = placed_at / 60000 * 60000 WHERE user_id = ${who}`).bind(id),
    // Reports cascade. Verified sessions cascade with the site's session deletion.
    db.prepare("DELETE FROM pixelwand_members WHERE discord_id = ?").bind(id),
  ];
}

export async function maintainPixelwand(db, now = Date.now()) {
  const cutoff = now - 7 * 86400_000;
  const slot = now - now % (6 * 3600_000);
  const statements = [
    db.prepare("DELETE FROM pixelwand_admission WHERE placed_at <= ?").bind(now - 60_000),
    db.prepare("DELETE FROM pixelwand_turnstile_tokens WHERE expires_at <= unixepoch()"),
    db.prepare("DELETE FROM pixelwand_reports WHERE sent_at < ?").bind(Math.floor(cutoff / 1000)),
    db.prepare("DELETE FROM pixelwand_actions WHERE at < ?").bind(cutoff),
    db.prepare("UPDATE pixelwand_members SET blocked_until = 0 WHERE blocked_until > 0 AND blocked_until <= ?").bind(now),
    db.prepare("UPDATE pixel_log SET user_id = NULL, request_id = NULL, placed_at = placed_at / 60000 * 60000 WHERE placed_at < ? AND user_id IS NOT NULL").bind(cutoff),
    db.prepare("UPDATE pixels SET user_id = NULL, placed_at = placed_at / 60000 * 60000 WHERE placed_at < ? AND user_id IS NOT NULL").bind(cutoff),
    db.prepare(`DELETE FROM pixelwand_members WHERE total = 0 AND blocked_until < ? AND created_at < ?
      AND NOT EXISTS (SELECT 1 FROM pixelwand_reports WHERE actor = pixelwand_members.actor)
      AND NOT EXISTS (SELECT 1 FROM pixel_log WHERE user_id = pixelwand_members.actor)`).bind(now, cutoff),
  ];
  if (!await db.prepare("SELECT 1 FROM pixelwand_backups WHERE at >= ?").bind(slot).first()) {
    const { cursor, pixels } = await readPixelSnapshot(db);
    statements.push(
      db.prepare("INSERT OR IGNORE INTO pixelwand_backups (at,cursor,pixels) VALUES (?,?,?)").bind(now, cursor, pixels.buffer),
      db.prepare("DELETE FROM pixelwand_backups WHERE at IN (SELECT at FROM pixelwand_backups ORDER BY at DESC LIMIT -1 OFFSET 14)"),
    );
  }
  await db.batch(statements);
}

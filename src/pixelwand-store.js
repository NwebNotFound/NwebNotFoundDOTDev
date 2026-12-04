const COOLDOWN_MS = 60_000;
const NETWORK_LIMIT = 3;
// Use D1's clock inside the transaction so independently queued requests use the same time source.
const DB_NOW = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const isIntInRange = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

/**
 * Internal persistence only. An eventual caller must authenticate and admit an eligible
 * Discord session (including Turnstile and moderation), and derive networkKey on the server
 * using a keyed digest of the trusted client IP. Never accept these two IDs from the request body.
 * Retries reuse their requestId. Times in this contract are Unix milliseconds.
 */
export async function placePixel(db, actor, pixel) {
  const { userId, networkKey } = actor ?? {};
  const { requestId, x, y, color } = pixel ?? {};
  if (typeof userId !== "string" || !/^\d{17,20}$/.test(userId) ||
      typeof networkKey !== "string" || !/^[a-f0-9]{64}$/.test(networkKey) ||
      typeof requestId !== "string" || !UUID.test(requestId) ||
      !isIntInRange(x, 127) || !isIntInRange(y, 127) || !isIntInRange(color, 15)) {
    return { status: "invalid" };
  }

  const key = requestId.toLowerCase();
  const attempt = crypto.randomUUID();
  const results = await db.batch([
    db.prepare(`DELETE FROM pixelwand_admission WHERE placed_at <= ${DB_NOW} - ?`).bind(COOLDOWN_MS),

    // A row exists for this attempt only if both limits allow a new placement.
    db.prepare(`INSERT INTO pixelwand_admission (attempt_id, network_key, placed_at)
      SELECT ?, ?, now FROM (SELECT ${DB_NOW} AS now)
      WHERE NOT EXISTS (SELECT 1 FROM pixel_log WHERE user_id = ? AND request_id = ?)
        AND NOT EXISTS (SELECT 1 FROM pixel_log WHERE user_id = ? AND placed_at > now - ?)
        AND (SELECT COUNT(*) FROM pixelwand_admission WHERE network_key = ? AND placed_at > now - ?) < ?`)
      .bind(attempt, networkKey, userId, key, userId, COOLDOWN_MS, networkKey, COOLDOWN_MS, NETWORK_LIMIT),

    db.prepare(`INSERT INTO pixel_log (user_id, request_id, x, y, color, prev_color, placed_at)
      SELECT ?, ?, ?, ?, ?, (SELECT color FROM pixels WHERE x = ? AND y = ?), placed_at
      FROM pixelwand_admission WHERE attempt_id = ?`)
      .bind(userId, key, x, y, color, x, y, attempt),

    db.prepare(`INSERT INTO pixels (x, y, color, user_id, placed_at, placement_id)
      SELECT x, y, color, user_id, placed_at, id FROM pixel_log
      WHERE user_id = ? AND request_id = ?
        AND EXISTS (SELECT 1 FROM pixelwand_admission WHERE attempt_id = ?)
      ON CONFLICT (x, y) DO UPDATE SET
        color = excluded.color, user_id = excluded.user_id,
        placed_at = excluded.placed_at, placement_id = excluded.placement_id`)
      .bind(userId, key, attempt),

    db.prepare(`WITH clock(now) AS (SELECT ${DB_NOW})
      SELECT clock.now, l.id, l.x, l.y, l.color,
        EXISTS (SELECT 1 FROM pixelwand_admission WHERE attempt_id = ?) AS admitted,
        (SELECT placed_at + ? FROM pixel_log WHERE user_id = ? ORDER BY placed_at DESC LIMIT 1) AS account_next,
        (SELECT placed_at + ? FROM pixelwand_admission WHERE network_key = ? AND placed_at > clock.now - ?
          ORDER BY placed_at DESC LIMIT 1 OFFSET ?) AS network_next
      FROM clock LEFT JOIN pixel_log l ON l.user_id = ? AND l.request_id = ?`)
      .bind(attempt, COOLDOWN_MS, userId, COOLDOWN_MS, networkKey, COOLDOWN_MS, NETWORK_LIMIT - 1, userId, key),
  ]);

  const row = results.at(-1).results[0];
  const timing = { now: row.now, next_at: Math.max(row.now, row.account_next ?? 0, row.network_next ?? 0) };
  if (row.id === null) return { status: "cooldown", ...timing };
  if (row.x !== x || row.y !== y || row.color !== color) return { status: "conflict" };
  return { status: row.admitted ? "placed" : "replayed", placementId: row.id, ...timing };
}

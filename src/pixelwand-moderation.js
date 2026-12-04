import { getUser } from "./discord-session.js";
import { validPixelRequest } from "./pixelwand-store.js";

const ORIGIN = "https://nwebnotfound.dev";
const ACTIVE_SESSION = `EXISTS (SELECT 1 FROM sessions WHERE id = ? AND discord_id = ?
  AND expires_at > datetime('now'))`;

/** Dormant owner-only correction of one cell to its state at a historical cursor. */
export async function correctPixel(req, env, input) {
  if (req.method !== "POST" || new URL(req.url).origin !== ORIGIN || req.headers.get("Origin") !== ORIGIN) {
    return { status: "forbidden" };
  }
  const ownerId = env.PIXELWAND_OWNER_DISCORD_ID;
  if (typeof ownerId !== "string" || !/^[1-9]\d{16,19}$/.test(ownerId)) return { status: "unavailable" };
  const user = await getUser(req, env);
  if (!user || user.id !== ownerId) return { status: "forbidden" };

  const { requestId, x, y, generation, expectedId, through } = input ?? {};
  if (!validPixelRequest(input ?? {}) || typeof generation !== "string" || !/^[a-f0-9]{32}$/.test(generation) ||
      !Number.isSafeInteger(expectedId) || !Number.isSafeInteger(through) || through < 0 || through >= expectedId) {
    return { status: "invalid" };
  }

  const { DB: db } = env;
  const key = requestId.toLowerCase();
  const nextGeneration = crypto.randomUUID().replaceAll("-", "");
  const results = await db.batch([
    // Recheck the session, review generation and latest cell event inside the transaction.
    // A blank cell can still have a latest event, so check the log rather than the projection.
    db.prepare(`WITH target(color) AS (
        SELECT (SELECT color FROM pixel_log WHERE x = ? AND y = ? AND id <= ? ORDER BY id DESC LIMIT 1)
      )
      INSERT INTO pixel_log (user_id, request_id, x, y, color, prev_color, placed_at,
        restore_through, replaces_id, correction_generation)
      SELECT ?, ?, current.x, current.y, target.color, current.color, CAST(unixepoch('subsec') * 1000 AS INTEGER),
        ?, current.id, ?
      FROM pixel_log current CROSS JOIN target JOIN pixelwand_board board ON board.id = 1
      WHERE board.generation = ? AND current.x = ? AND current.y = ?
        AND current.id = (SELECT id FROM pixel_log WHERE x = ? AND y = ? ORDER BY id DESC LIMIT 1)
        AND current.id = ? AND current.color IS NOT target.color AND ${ACTIVE_SESSION}
        AND NOT EXISTS (SELECT 1 FROM pixel_log WHERE user_id = ? AND request_id = ?)`)
      .bind(x, y, through, ownerId, key, through, nextGeneration, generation, x, y, x, y, expectedId,
        user.sid, ownerId, ownerId, key),
    db.prepare(`INSERT INTO pixels (x, y, color, user_id, placed_at, placement_id)
      SELECT x, y, color, user_id, placed_at, id FROM pixel_log WHERE correction_generation = ? AND color IS NOT NULL
      ON CONFLICT (x, y) DO UPDATE SET color = excluded.color, user_id = excluded.user_id,
        placed_at = excluded.placed_at, placement_id = excluded.placement_id`).bind(nextGeneration),
    db.prepare(`DELETE FROM pixels WHERE x = ? AND y = ?
      AND EXISTS (SELECT 1 FROM pixel_log WHERE correction_generation = ? AND color IS NULL)`).bind(x, y, nextGeneration),
    db.prepare(`UPDATE pixelwand_board SET generation = ? WHERE id = 1
      AND EXISTS (SELECT 1 FROM pixel_log WHERE correction_generation = ?)`).bind(nextGeneration, nextGeneration),
    db.prepare(`SELECT ${ACTIVE_SESSION} AS allowed, id, x, y, restore_through, replaces_id, correction_generation
      FROM (SELECT 1) LEFT JOIN pixel_log ON user_id = ? AND request_id = ?`).bind(user.sid, ownerId, ownerId, key),
  ]);
  const row = results.at(-1).results[0];
  if (!row.allowed) return { status: "forbidden" };
  if (row.id === null) return { status: "no_correction" };
  if (row.x !== x || row.y !== y || row.restore_through !== through || row.replaces_id !== expectedId) {
    return { status: "conflict" };
  }
  return { status: row.correction_generation === nextGeneration ? "corrected" : "replayed", correctionId: row.id };
}

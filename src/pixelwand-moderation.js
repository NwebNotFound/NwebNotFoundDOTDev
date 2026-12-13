import { getUser } from "./discord-session.js";
import { LIVE_SESSION as ACTIVE_SESSION, pixelActor, validBoardView, validPixelRequest } from "./pixelwand-store.js";

const ORIGIN = "https://nwebnotfound.dev";
const now = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";

/** Owner-only correction of one cell to its state at a historical cursor. */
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
  const actor = await pixelActor(db, ownerId, user.sid);
  if (!actor) return { status: "forbidden" };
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
      .bind(x, y, through, actor, key, through, nextGeneration, generation, x, y, x, y, expectedId,
        user.sid, ownerId, actor, key),
    db.prepare(`INSERT INTO pixels (x, y, color, user_id, placed_at, placement_id)
      SELECT x, y, color, user_id, placed_at, id FROM pixel_log WHERE correction_generation = ? AND color IS NOT NULL
      ON CONFLICT (x, y) DO UPDATE SET color = excluded.color, user_id = excluded.user_id,
        placed_at = excluded.placed_at, placement_id = excluded.placement_id`).bind(nextGeneration),
    db.prepare(`DELETE FROM pixels WHERE x = ? AND y = ?
      AND EXISTS (SELECT 1 FROM pixel_log WHERE correction_generation = ? AND color IS NULL)`).bind(x, y, nextGeneration),
    db.prepare(`UPDATE pixelwand_board SET generation = ? WHERE id = 1
      AND EXISTS (SELECT 1 FROM pixel_log WHERE correction_generation = ?)`).bind(nextGeneration, nextGeneration),
    db.prepare(`INSERT INTO pixelwand_actions (action, at, placement_id, generation)
      SELECT 'correct', placed_at, replaces_id, correction_generation FROM pixel_log WHERE correction_generation = ?`).bind(nextGeneration),
    db.prepare(`UPDATE pixelwand_reports SET reviewed = 1 WHERE placement_id = ?
      AND EXISTS (SELECT 1 FROM pixelwand_actions WHERE generation = ?)`).bind(expectedId, nextGeneration),
    db.prepare(`SELECT ${ACTIVE_SESSION} AS allowed, id, x, y, restore_through, replaces_id, correction_generation
      FROM (SELECT 1) LEFT JOIN pixel_log ON user_id = ? AND request_id = ?`).bind(user.sid, ownerId, actor, key),
  ]);
  const row = results.at(-1).results[0];
  if (!row.allowed) return { status: "forbidden" };
  if (row.id === null) return { status: "no_correction" };
  if (row.x !== x || row.y !== y || row.restore_through !== through || row.replaces_id !== expectedId) {
    return { status: "conflict" };
  }
  return { status: row.correction_generation === nextGeneration ? "corrected" : "replayed", correctionId: row.id };
}

async function moderator(req, env) {
  if (new URL(req.url).origin !== ORIGIN || (req.method === "POST" && req.headers.get("Origin") !== ORIGIN)) return null;
  const user = await getUser(req, env);
  return user && user.id === env.PIXELWAND_OWNER_DISCORD_ID ? user : null;
}

// A moderator sees coordinates, selections and actions, never a list of account IDs.
export async function reviewPixels(req, env, x, y) {
  const user = await moderator(req, env);
  if (!user || req.method !== "GET") return { status: "forbidden" };
  if (![x, y].every(n => Number.isInteger(n) && n >= 0 && n < 128)) return { status: "invalid" };
  const db = env.DB;
  const [board, cell, queue, backups, history, blocks] = await db.batch([
    db.prepare(`SELECT generation, frozen, (SELECT COALESCE(MAX(id), 0) FROM pixel_log) AS cursor,
      (SELECT COUNT(DISTINCT r.placement_id) FROM pixelwand_reports r JOIN pixels p ON p.placement_id = r.placement_id
        WHERE r.reviewed = 0) AS reports FROM pixelwand_board WHERE id = 1 AND ${ACTIVE_SESSION}`).bind(user.sid, user.id),
    db.prepare(`SELECT l.id AS expectedId, l.x, l.y, l.color AS c, l.prev_color AS prev, l.placed_at,
      COALESCE(m.discord_id <> ?, 0) AS canBlock, COALESCE(m.blocked_until, 0) AS blockedUntil
      FROM pixel_log l LEFT JOIN pixelwand_members m ON m.actor = l.user_id
      WHERE l.x = ? AND l.y = ? ORDER BY l.id DESC LIMIT 1`).bind(user.id, x, y),
    db.prepare(`SELECT p.x, p.y, p.color AS c, p.placement_id AS expectedId, COUNT(*) AS hits
      FROM pixelwand_reports r JOIN pixels p ON p.placement_id = r.placement_id
      WHERE r.reviewed = 0 GROUP BY r.placement_id ORDER BY MIN(r.sent_at) LIMIT 20`),
    db.prepare("SELECT at, cursor FROM pixelwand_backups ORDER BY at DESC LIMIT 14"),
    db.prepare("SELECT action, at FROM pixelwand_actions ORDER BY id DESC LIMIT 6"),
    db.prepare(`SELECT l.x, l.y, l.id AS expectedId, m.blocked_until AS until FROM pixelwand_members m
      JOIN pixel_log l ON l.id = (SELECT MAX(id) FROM pixel_log WHERE user_id = m.actor AND restore_through IS NULL)
      WHERE m.blocked_until > ${now} ORDER BY m.blocked_until DESC LIMIT 20`),
  ]);
  if (!board.results.length) return { status: "forbidden" };
  return { status: "ok", ...board.results[0], cell: cell.results[0] ?? null, queue: queue.results,
    backups: backups.results, history: history.results, blocks: blocks.results };
}

// Only touch the latest event in each affected cell. An account rewind stops at
// the last different author's color, protecting later work by other people.
// A rectangle reset replays the board's log at one of the recorded backup cursors.
function correctGroup(db, input, generation, statements) {
  const { action, x, y, x2, y2, backupAt, expectedId } = input;
  const rewind = action === "rewind", undo = action === "undo";
  const condition = rewind
    ? `l.user_id = (SELECT user_id FROM pixel_log WHERE id = ?) AND l.restore_through IS NULL
       AND l.placed_at >= ${now} - 3600000`
    : undo ? "l.correction_generation >= ? || ':' AND l.correction_generation < ? || ';'"
    : "l.x BETWEEN min(?,?) AND max(?,?) AND l.y BETWEEN min(?,?) AND max(?,?)";
  const scope = rewind ? [expectedId] : undo ? [input.generation, input.generation] : [x, x2, x, x2, y, y2, y, y2];
  const through = rewind
    ? `(SELECT COALESCE(MAX(id),0) FROM pixel_log
        WHERE x = l.x AND y = l.y AND id < l.id AND (user_id IS NOT l.user_id OR placed_at < ${now} - 3600000))`
    : undo ? "l.id - 1" : "(SELECT cursor FROM pixelwand_backups WHERE at = ?)";
  const args = rewind || undo ? [] : [backupAt];
  statements.push(
    db.prepare(`WITH affected AS (
        SELECT l.id, l.x, l.y, l.color, ${through} AS boundary FROM pixel_log l
        WHERE ${condition} AND l.id = (SELECT MAX(id) FROM pixel_log WHERE x = l.x AND y = l.y)
          AND EXISTS (SELECT 1 FROM pixelwand_actions WHERE generation = ?)
      ), colors AS (
        SELECT *, (SELECT color FROM pixel_log WHERE x = a.x AND y = a.y AND id <= a.boundary ORDER BY id DESC LIMIT 1) AS prior
        FROM affected a WHERE a.boundary < a.id
      )
      INSERT INTO pixel_log (x,y,color,prev_color,placed_at,restore_through,replaces_id,correction_generation)
        SELECT x, y, prior, color, ${now}, boundary, id, ? || ':' || id FROM colors WHERE color IS NOT prior`)
      .bind(...args, ...scope, generation, generation),
    db.prepare(`INSERT INTO pixels (x, y, color, user_id, placed_at, placement_id)
      SELECT x, y, color, NULL, placed_at, id FROM pixel_log
      WHERE correction_generation >= ? || ':' AND correction_generation < ? || ';' AND color IS NOT NULL
      ON CONFLICT (x,y) DO UPDATE SET color=excluded.color, user_id=NULL, placed_at=excluded.placed_at, placement_id=excluded.placement_id`)
      .bind(generation, generation),
    db.prepare(`DELETE FROM pixels WHERE placement_id IN (SELECT replaces_id FROM pixel_log
      WHERE correction_generation >= ? || ':' AND correction_generation < ? || ';' AND color IS NULL)`)
      .bind(generation, generation),
  );
}

export async function managePixels(req, env, input) {
  const user = await moderator(req, env);
  if (!user || req.method !== "POST") return { status: "forbidden" };
  if (!validBoardView(input) || !validPixelRequest(input)) return { status: "invalid" };
  const { action, expectedId, x, y, x2, y2, backupAt } = input;
  const cell = ["block", "unblock", "dismiss", "rewind"].includes(action);
  const freeze = action === "freeze" || action === "unfreeze";
  if (cell && (!Number.isSafeInteger(expectedId) || expectedId < 1)) return { status: "invalid" };
  if (!cell && !freeze && action !== "restore" && action !== "undo") return { status: "invalid" };
  if (action === "restore" && (!validPixelRequest({ requestId: input.requestId, x: x2, y: y2 }) ||
      !Number.isSafeInteger(backupAt) || Math.abs(x2 - x) >= 16 || Math.abs(y2 - y) >= 16)) return { status: "invalid" };

  const generation = crypto.randomUUID().replaceAll("-", "");
  const db = env.DB;
  // The audit row is also the admission token for this exact atomic operation.
  const tests = ["generation = ?", ACTIVE_SESSION];
  const conditions = [input.generation, user.sid, user.id];
  if (cell) {
    tests.push("EXISTS (SELECT 1 FROM pixel_log WHERE id = ? AND x = ? AND y = ?)");
    conditions.push(expectedId, x, y);
    if (action !== "unblock") {
      tests.push("(SELECT MAX(id) FROM pixel_log WHERE x = ? AND y = ?) = ?");
      conditions.push(x, y, expectedId);
    }
    if (action !== "dismiss") {
      tests.push(`EXISTS (SELECT 1 FROM pixel_log l JOIN pixelwand_members m ON l.user_id = m.actor
        WHERE l.id = ? AND m.discord_id <> ?)`);
      conditions.push(expectedId, user.id);
    }
  }
  if (freeze) {
    tests.push("frozen = ?");
    conditions.push(action === "freeze" ? 0 : 1);
  }
  if (action === "restore") {
    tests.push("EXISTS (SELECT 1 FROM pixelwand_backups WHERE at = ?)");
    conditions.push(backupAt);
  }
  if (action === "undo") {
    tests.push("EXISTS (SELECT 1 FROM pixelwand_actions WHERE generation = ? AND action IN ('restore','rewind'))");
    conditions.push(input.generation);
  }
  if (["rewind", "restore", "undo"].includes(action)) {
    tests.push("(SELECT COALESCE(MAX(id), 0) FROM pixel_log) = ?");
    conditions.push(input.cursor);
  }
  const statements = [
    db.prepare(`INSERT INTO pixelwand_actions (action, at, placement_id, generation)
      SELECT ?, ${now}, ?, ? FROM pixelwand_board WHERE id = 1 AND ${tests.join(" AND ")}`)
      .bind(action, cell ? expectedId : null, generation, ...conditions),
  ];
  const admitted = "EXISTS (SELECT 1 FROM pixelwand_actions WHERE generation = ?)";
  if (action === "dismiss") {
    statements.push(db.prepare(`UPDATE pixelwand_reports SET reviewed = 1 WHERE placement_id = ? AND ${admitted}`)
      .bind(expectedId, generation));
  } else if (action === "block" || action === "unblock") {
    statements.push(db.prepare(`UPDATE pixelwand_members SET blocked_until = ${action === "block" ? now + " + 86400000" : "0"}
      WHERE actor = (SELECT user_id FROM pixel_log WHERE id = ?) AND ${admitted}`).bind(expectedId, generation));
  } else if (!freeze) {
    correctGroup(db, input, generation, statements);
  }
  statements.push(db.prepare(`UPDATE pixelwand_board SET generation = ?, frozen = COALESCE(?, frozen)
    WHERE id = 1 AND ${admitted}`).bind(generation, freeze ? Number(action === "freeze") : null, generation));
  const results = await db.batch(statements);
  if (!results[0].meta.changes) return { status: "stale" };
  return { status: "updated", changed: freeze ? 1 : results[1].meta.changes };
}

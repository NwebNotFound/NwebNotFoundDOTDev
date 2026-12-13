const COOLDOWN_MS = 60_000;
const NETWORK_LIMIT = 3;
export const PIXELWAND_SIZE = 128;
export const EMPTY_PIXEL = 255;
const MAX_COLOR = 15;
const MAX_DIFF_LIMIT = 512;
// Use D1's clock inside the transaction so independently queued requests use the same time source.
const DB_NOW = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const isIntInRange = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
const VERIFIED_SESSION = `EXISTS (SELECT 1 FROM pixelwand_verified_sessions v JOIN sessions s ON s.id = v.session_id
  WHERE s.id = ? AND s.discord_id = ? AND s.expires_at > datetime('now'))`;

export function validPixelRequest({ requestId, x, y } = {}) {
  return typeof requestId === "string" && UUID.test(requestId) &&
    isIntInRange(x, PIXELWAND_SIZE - 1) && isIntInRange(y, PIXELWAND_SIZE - 1);
}

export function validPixelIntent(pixel = {}) {
  return validPixelRequest(pixel) && isIntInRange(pixel.color, MAX_COLOR);
}

export async function hasVerifiedPixelSession(db, sessionId, userId) {
  const { allowed } = await db.prepare(`SELECT ${VERIFIED_SESSION} AS allowed`).bind(sessionId, userId).first();
  return allowed === 1;
}

export const LIVE_SESSION = `EXISTS (SELECT 1 FROM sessions WHERE id = ? AND discord_id = ?
  AND expires_at > datetime('now'))`;

// Account IDs never enter public artwork or the event log. Creation is idempotent
// across tabs. The transaction that acts on this key rechecks the live session.
export async function pixelActor(db, discordId, sid) {
  const guard = sid === undefined ? "1" : LIVE_SESSION;
  const args = sid === undefined ? [] : [sid, discordId];
  const [, lookup] = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO pixelwand_members (discord_id, actor)
      SELECT ?, lower(hex(randomblob(16))) WHERE ${guard}`).bind(discordId, ...args),
    db.prepare("SELECT actor FROM pixelwand_members WHERE discord_id = ?").bind(discordId),
  ]);
  return lookup.results[0]?.actor;
}

export function validBoardView(data) {
  return typeof data?.generation === "string" && /^[a-f0-9]{32}$/.test(data.generation) &&
    Number.isSafeInteger(data.cursor) && data.cursor >= 0;
}

/**
 * Internal persistence only. The caller must authenticate and admit an eligible
 * Discord session (including Turnstile and moderation), and derive networkKey on the server
 * using a keyed digest of the trusted client IP. Never accept these two IDs from the request body.
 * A public placement caller must use the eligibility boundary, including the session guard below.
 * Omitting sessionId is reserved for the isolated persistence fixture. Retries reuse the requestId.
 */
export async function placePixel(db, actor, pixel) {
  const { userId: discordId, networkKey, sessionId } = actor ?? {};
  const { requestId, x, y, color } = pixel ?? {};
  if (typeof discordId !== "string" || !/^\d{17,20}$/.test(discordId) ||
      typeof networkKey !== "string" || !/^[a-f0-9]{64}$/.test(networkKey) ||
      !validPixelIntent(pixel ?? {}) || (sessionId !== undefined && (typeof sessionId !== "string" || !sessionId))) {
    return { status: "invalid" };
  }

  const userId = await pixelActor(db, discordId, sessionId);
  if (!userId) return { status: "unauthorized" };
  // Check again in the write transaction in case logout or expiry followed Siteverify.
  const sessionGuard = sessionId === undefined ? "1" : VERIFIED_SESSION;
  const sessionParams = sessionId === undefined ? [] : [sessionId, discordId];
  // Public clients include the last applied cursor. Refuse to paint over a change
  // they have not seen, but accept retries of the same already committed UUID.
  const current = !pixel.view ? "1" : `EXISTS (SELECT 1 FROM pixelwand_board WHERE id = 1 AND generation = ?)
    AND ? <= (SELECT COALESCE(MAX(id), 0) FROM pixel_log)
    AND NOT EXISTS (SELECT 1 FROM pixel_log WHERE x = ? AND y = ? AND id > ?)
    AND NOT EXISTS (SELECT 1 FROM pixels WHERE x = ? AND y = ? AND color = ?)`;
  const viewArgs = !pixel.view ? [] : [pixel.view.generation, pixel.view.cursor, x, y, pixel.view.cursor, x, y, color];
  const key = requestId.toLowerCase();
  const attempt = crypto.randomUUID();
  const results = await db.batch([
    db.prepare(`DELETE FROM pixelwand_admission WHERE placed_at <= ${DB_NOW} - ?`).bind(COOLDOWN_MS),

    // A row exists for this attempt only if both limits allow a new placement.
    db.prepare(`INSERT INTO pixelwand_admission (attempt_id, network_key, placed_at)
      SELECT ?, ?, now FROM (SELECT ${DB_NOW} AS now)
      WHERE ${sessionGuard} AND ${current}
        AND EXISTS (SELECT 1 FROM pixelwand_board WHERE id = 1 AND frozen = 0)
        AND EXISTS (SELECT 1 FROM pixelwand_members WHERE actor = ? AND blocked_until <= now)
        AND NOT EXISTS (SELECT 1 FROM pixel_log WHERE user_id = ? AND request_id = ?)
        AND NOT EXISTS (SELECT 1 FROM pixel_log WHERE user_id = ? AND restore_through IS NULL AND placed_at > now - ?)
        AND (SELECT COUNT(*) FROM pixelwand_admission WHERE network_key = ? AND placed_at > now - ?) < ?`)
      .bind(attempt, networkKey, ...sessionParams, ...viewArgs, userId, userId, key, userId, COOLDOWN_MS, networkKey, COOLDOWN_MS, NETWORK_LIMIT),

    db.prepare(`INSERT INTO pixel_log (user_id, request_id, x, y, color, prev_color, placed_at)
      SELECT ?, ?, ?, ?, ?, (SELECT color FROM pixels WHERE x = ? AND y = ?), placed_at
      FROM pixelwand_admission WHERE attempt_id = ?`)
      .bind(userId, key, x, y, color, x, y, attempt),

    db.prepare(`INSERT INTO pixels (x, y, color, user_id, placed_at, placement_id)
      SELECT x, y, color, user_id, placed_at, id FROM pixel_log
      WHERE user_id = ? AND request_id = ? AND restore_through IS NULL
        AND EXISTS (SELECT 1 FROM pixelwand_admission WHERE attempt_id = ?)
      ON CONFLICT (x, y) DO UPDATE SET
        color = excluded.color, user_id = excluded.user_id,
        placed_at = excluded.placed_at, placement_id = excluded.placement_id`)
      .bind(userId, key, attempt),

    db.prepare(`UPDATE pixelwand_members SET total = total + 1 WHERE actor = ?
      AND EXISTS (SELECT 1 FROM pixelwand_admission WHERE attempt_id = ?)`).bind(userId, attempt),
    db.prepare(`INSERT OR IGNORE INTO user_badges (discord_id, badge, earned_at)
      SELECT discord_id, 'pixel', ${DB_NOW} FROM pixelwand_members WHERE actor = ? AND total = 10
        AND EXISTS (SELECT 1 FROM pixelwand_admission WHERE attempt_id = ?)`).bind(userId, attempt),

    db.prepare(`WITH clock(now) AS (SELECT ${DB_NOW})
      SELECT clock.now, l.id, l.x, l.y, l.color, l.restore_through, ${sessionGuard} AS allowed,
        (${current}) AS current_view, m.total, m.blocked_until, board.frozen,
        EXISTS (SELECT 1 FROM pixelwand_admission WHERE attempt_id = ?) AS admitted,
        (SELECT placed_at + ? FROM pixel_log WHERE user_id = ? AND restore_through IS NULL ORDER BY placed_at DESC LIMIT 1) AS account_next,
        (SELECT placed_at + ? FROM pixelwand_admission WHERE network_key = ? AND placed_at > clock.now - ?
          ORDER BY placed_at DESC LIMIT 1 OFFSET ?) AS network_next
      FROM clock JOIN pixelwand_board board ON board.id = 1
        LEFT JOIN pixelwand_members m ON m.actor = ?
        LEFT JOIN pixel_log l ON l.user_id = ? AND l.request_id = ?`)
      .bind(...sessionParams, ...viewArgs, attempt, COOLDOWN_MS, userId, COOLDOWN_MS, networkKey, COOLDOWN_MS, NETWORK_LIMIT - 1, userId, userId, key),
  ]);

  const row = results.at(-1).results[0];
  if (!row.allowed || row.total === null) return { status: "unauthorized" };
  if (row.id === null && row.frozen) return { status: "frozen" };
  if (row.id === null && row.blocked_until > row.now) return { status: "blocked", until: row.blocked_until };
  if (row.id === null && !row.current_view) return { status: "stale" };
  const timing = { total: row.total, now: row.now, next_at: Math.max(row.now, row.account_next ?? 0, row.network_next ?? 0) };
  if (row.id === null) return { status: "cooldown", ...timing,
    scope: row.network_next > Math.max(row.now, row.account_next ?? 0) ? "network" : "account" };
  if (row.restore_through !== null || row.x !== x || row.y !== y || row.color !== color) return { status: "conflict" };
  return { status: row.admitted ? "placed" : "replayed", placementId: row.id, ...timing };
}

/** A row-major 16 KiB board (255 = blank) and the matching placement sequence. */
export async function readPixelSnapshot(db, withState = false) {
  // Capture the board and its watermark in one read while placements may be committing.
  const { generation, cursor, cells, frozen, recent } = await db.prepare(`SELECT
    (SELECT COALESCE(MAX(id), 0) FROM pixel_log) AS cursor,
    generation, frozen,
    (SELECT json_group_array(json_object('x',x,'y',y,'c',color,'placed_at',placed_at / 60000 * 60000))
      FROM (SELECT x,y,color,placed_at FROM pixels ORDER BY placement_id DESC LIMIT 6)) AS recent,
    (SELECT json_group_array(json_array(x, y, color)) FROM pixels) AS cells
    FROM pixelwand_board WHERE id = 1`).first();
  const pixels = new Uint8Array(PIXELWAND_SIZE ** 2).fill(EMPTY_PIXEL);
  for (const [x, y, color] of JSON.parse(cells)) pixels[y * PIXELWAND_SIZE + x] = color;
  return { generation, cursor, pixels, ...(withState ? { frozen, recent: JSON.parse(recent) } : {}) };
}

/** Positions and colors in placement order. Keep `through` fixed while paging. */
export async function readPixelDiff(db, { generation, after = 0, through = null, limit = 128, withState = false } = {}) {
  if (!Number.isSafeInteger(after) || after < 0 ||
      (through !== null && (!Number.isSafeInteger(through) || through < after)) ||
      !isIntInRange(limit, MAX_DIFF_LIMIT) || limit === 0) throw new RangeError("Invalid Pixelwand diff range");
  if (typeof generation !== "string" || !/^[a-f0-9]{32}$/.test(generation)) return { status: "resync" };

  // The next page is bounded by the first page's watermark. New writes belong to the next poll.
  const row = await db.prepare(`WITH log_head(head) AS (SELECT COALESCE(MAX(id), 0) FROM pixel_log),
    boundary AS (SELECT head, COALESCE(?, head) AS through, generation, frozen FROM log_head
      JOIN pixelwand_board ON id = 1)
    SELECT head, through, generation, frozen, (SELECT json_group_array(json_array(id, x, y, color)) FROM (
      SELECT id, x, y, color FROM pixel_log WHERE id > ? AND id <= boundary.through
        AND boundary.through <= boundary.head AND boundary.generation = ? ORDER BY id LIMIT ?
    )) AS entries FROM boundary`).bind(through, after, generation, limit + 1).first();
  if (!row || generation !== row.generation || after > row.head || row.through > row.head) return { status: "resync" };

  const page = JSON.parse(row.entries);
  const hasMore = page.length > limit;
  if (hasMore) page.pop();
  const cursor = hasMore ? page.at(-1)[0] : row.through;
  const changes = page.map(([, x, y, c]) => ({ x, y, c: c ?? EMPTY_PIXEL }));
  return { status: "ok", generation, cursor, through: row.through, hasMore, changes, ...(withState ? { frozen: row.frozen } : {}) };
}

/** The current pixel, with minute-level time and anonymous attribution by default. */
export async function readPixelAttribution(db, x, y) {
  if (!isIntInRange(x, PIXELWAND_SIZE - 1) || !isIntInRange(y, PIXELWAND_SIZE - 1)) {
    throw new RangeError("Invalid Pixelwand coordinates");
  }
  const pixel = await db.prepare("SELECT color AS c, placed_at FROM pixels WHERE x = ? AND y = ?").bind(x, y).first();
  if (!pixel) return null;
  return { x, y, c: pixel.c, placed_at: Math.floor(pixel.placed_at / 60_000) * 60_000, attribution: "anonymous" };
}

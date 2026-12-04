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

/**
 * Internal persistence only. An eventual caller must authenticate and admit an eligible
 * Discord session (including Turnstile and moderation), and derive networkKey on the server
 * using a keyed digest of the trusted client IP. Never accept these two IDs from the request body.
 * A public placement caller must use the eligibility boundary, including the session guard below.
 * Omitting sessionId is reserved for the isolated persistence fixture. Retries reuse the requestId.
 */
export async function placePixel(db, actor, pixel) {
  const { userId, networkKey, sessionId } = actor ?? {};
  const { requestId, x, y, color } = pixel ?? {};
  if (typeof userId !== "string" || !/^\d{17,20}$/.test(userId) ||
      typeof networkKey !== "string" || !/^[a-f0-9]{64}$/.test(networkKey) ||
      !validPixelIntent(pixel ?? {}) || (sessionId !== undefined && (typeof sessionId !== "string" || !sessionId))) {
    return { status: "invalid" };
  }

  // Check again in the write transaction in case logout or expiry followed Siteverify.
  const sessionGuard = sessionId === undefined ? "1" : VERIFIED_SESSION;
  const sessionParams = sessionId === undefined ? [] : [sessionId, userId];
  const key = requestId.toLowerCase();
  const attempt = crypto.randomUUID();
  const results = await db.batch([
    db.prepare(`DELETE FROM pixelwand_admission WHERE placed_at <= ${DB_NOW} - ?`).bind(COOLDOWN_MS),

    // A row exists for this attempt only if both limits allow a new placement.
    db.prepare(`INSERT INTO pixelwand_admission (attempt_id, network_key, placed_at)
      SELECT ?, ?, now FROM (SELECT ${DB_NOW} AS now)
      WHERE ${sessionGuard} AND NOT EXISTS (SELECT 1 FROM pixel_log WHERE user_id = ? AND request_id = ?)
        AND NOT EXISTS (SELECT 1 FROM pixel_log WHERE user_id = ? AND restore_through IS NULL AND placed_at > now - ?)
        AND (SELECT COUNT(*) FROM pixelwand_admission WHERE network_key = ? AND placed_at > now - ?) < ?`)
      .bind(attempt, networkKey, ...sessionParams, userId, key, userId, COOLDOWN_MS, networkKey, COOLDOWN_MS, NETWORK_LIMIT),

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

    db.prepare(`WITH clock(now) AS (SELECT ${DB_NOW})
      SELECT clock.now, l.id, l.x, l.y, l.color, l.restore_through, ${sessionGuard} AS allowed,
        EXISTS (SELECT 1 FROM pixelwand_admission WHERE attempt_id = ?) AS admitted,
        (SELECT placed_at + ? FROM pixel_log WHERE user_id = ? AND restore_through IS NULL ORDER BY placed_at DESC LIMIT 1) AS account_next,
        (SELECT placed_at + ? FROM pixelwand_admission WHERE network_key = ? AND placed_at > clock.now - ?
          ORDER BY placed_at DESC LIMIT 1 OFFSET ?) AS network_next
      FROM clock LEFT JOIN pixel_log l ON l.user_id = ? AND l.request_id = ?`)
      .bind(...sessionParams, attempt, COOLDOWN_MS, userId, COOLDOWN_MS, networkKey, COOLDOWN_MS, NETWORK_LIMIT - 1, userId, key),
  ]);

  const row = results.at(-1).results[0];
  if (!row.allowed) return { status: "unauthorized" };
  const timing = { now: row.now, next_at: Math.max(row.now, row.account_next ?? 0, row.network_next ?? 0) };
  if (row.id === null) return { status: "cooldown", ...timing };
  if (row.restore_through !== null || row.x !== x || row.y !== y || row.color !== color) return { status: "conflict" };
  return { status: row.admitted ? "placed" : "replayed", placementId: row.id, ...timing };
}

/** A row-major 16 KiB board (255 = blank) and the matching placement sequence. */
export async function readPixelSnapshot(db) {
  // Capture the board and its watermark in one read while placements may be committing.
  const { generation, cursor, cells } = await db.prepare(`SELECT
    (SELECT COALESCE(MAX(id), 0) FROM pixel_log) AS cursor,
    generation, (SELECT json_group_array(json_array(x, y, color)) FROM pixels) AS cells
    FROM pixelwand_board WHERE id = 1`).first();
  const pixels = new Uint8Array(PIXELWAND_SIZE ** 2).fill(EMPTY_PIXEL);
  for (const [x, y, color] of JSON.parse(cells)) pixels[y * PIXELWAND_SIZE + x] = color;
  return { generation, cursor, pixels };
}

/** Positions and colors in placement order. Keep `through` fixed while paging. */
export async function readPixelDiff(db, { generation, after = 0, through = null, limit = 128 } = {}) {
  if (!Number.isSafeInteger(after) || after < 0 ||
      (through !== null && (!Number.isSafeInteger(through) || through < after)) ||
      !isIntInRange(limit, MAX_DIFF_LIMIT) || limit === 0) throw new RangeError("Invalid Pixelwand diff range");
  if (typeof generation !== "string" || !/^[a-f0-9]{32}$/.test(generation)) return { status: "resync" };

  // The next page is bounded by the first page's watermark. New writes belong to the next poll.
  const row = await db.prepare(`WITH log_head(head) AS (SELECT COALESCE(MAX(id), 0) FROM pixel_log),
    boundary AS (SELECT head, COALESCE(?, head) AS through, generation FROM log_head
      JOIN pixelwand_board ON id = 1)
    SELECT head, through, generation, (SELECT json_group_array(json_array(id, x, y, color)) FROM (
      SELECT id, x, y, color FROM pixel_log WHERE id > ? AND id <= boundary.through
        AND boundary.through <= boundary.head AND boundary.generation = ? ORDER BY id LIMIT ?
    )) AS entries FROM boundary`).bind(through, after, generation, limit + 1).first();
  if (!row || generation !== row.generation || after > row.head || row.through > row.head) return { status: "resync" };

  const page = JSON.parse(row.entries);
  const hasMore = page.length > limit;
  if (hasMore) page.pop();
  const cursor = hasMore ? page.at(-1)[0] : row.through;
  const changes = page.map(([, x, y, c]) => ({ x, y, c: c ?? EMPTY_PIXEL }));
  return { status: "ok", generation, cursor, through: row.through, hasMore, changes };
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

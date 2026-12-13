import { authReady, getUser } from "./discord-session.js";
import { hashIp } from "./ip-hash.js";
import { hasVerifiedPixelSession, LIVE_SESSION, pixelActor, placePixel, validBoardView, validPixelIntent, validPixelRequest } from "./pixelwand-store.js";
import { verifyTurnstile } from "./turnstile.js";

const HOST = "nwebnotfound.dev";
const ORIGIN = "https://" + HOST;
const DISCORD_EPOCH = 1_420_070_400_000n;
const MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const TURNSTILE_TTL_SEC = 300;
const CF_WORKER_IP = "2a06:98c0:3600::103";

function accountIsOldEnough(id) {
  if (typeof id !== "string" || !/^[1-9]\d{16,19}$/.test(id)) return false;
  const snowflake = BigInt(id);
  if (snowflake > 0xffff_ffff_ffff_ffffn) return false;
  const created = Number((snowflake >> 22n) + DISCORD_EPOCH);
  return created <= Date.now() - MIN_AGE_MS;
}

function trustedClientIp(req) {
  // Direct Cloudflare requests only. Worker subrequests can carry altered addresses.
  if (!req.cf?.colo || req.headers.has("CF-Worker")) return null;
  const value = req.headers.get("CF-Connecting-IP") ?? "";
  if (value.length > 45) return null;
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) {
    const octets = value.split(".");
    if (+octets[0] < 240 && octets.every((n) => String(+n) === n && +n <= 255) && value !== "0.0.0.0") return value;
    return null;
  }
  if (!value.includes(":") || !/^[\da-f:.]+$/i.test(value)) return null;
  try {
    const ip = new URL("https://[" + value + "]/").hostname.slice(1, -1);
    if (ip === "::" || ip === CF_WORKER_IP) return null;
    const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(ip);
    if (!mapped) return ip;
    const hi = parseInt(mapped[1], 16), lo = parseInt(mapped[2], 16);
    const v4 = [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
    return v4 === "0.0.0.0" || (hi >> 8) >= 240 ? null : v4;
  } catch { return null; }
}

async function rememberVerification(db, user, token) {
  const sha = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const digest = Array.from(new Uint8Array(sha), (b) => b.toString(16).padStart(2, "0")).join("");
  const claim = crypto.randomUUID();
  await db.batch([
    db.prepare("DELETE FROM pixelwand_turnstile_tokens WHERE expires_at <= unixepoch()"),
    db.prepare(`INSERT INTO pixelwand_turnstile_tokens (digest, claim, expires_at)
      SELECT ?, ?, unixepoch() + ? FROM sessions
      WHERE id = ? AND discord_id = ? AND expires_at > datetime('now')
      ON CONFLICT (digest) DO NOTHING`).bind(digest, claim, TURNSTILE_TTL_SEC, user.sid, user.id),
    db.prepare(`INSERT INTO pixelwand_verified_sessions (session_id)
      SELECT ? FROM pixelwand_turnstile_tokens WHERE digest = ? AND claim = ?
      ON CONFLICT (session_id) DO NOTHING`).bind(user.sid, digest, claim),
  ]);
  return hasVerifiedPixelSession(db, user.sid, user.id);
}

export function pixelWritesConfigured(env) {
  return authReady(env) && !!env.TURNSTILE_SECRET && accountIsOldEnough(env.PIXELWAND_OWNER_DISCORD_ID) &&
    typeof env.PIXELWAND_NETWORK_PEPPER === "string" && env.PIXELWAND_NETWORK_PEPPER.length >= 32;
}

// Only the viewer gets this data. It is never joined into a public snapshot or diff.
export async function pixelAccount(req, env) {
  const user = await getUser(req, env);
  if (!user?.sid) return { signed: false };
  const stats = await env.DB.prepare(`SELECT CAST(unixepoch('subsec') * 1000 AS INTEGER) AS now,
    COALESCE(m.total, 0) AS total, COALESCE(m.blocked_until, 0) AS blocked_until,
    EXISTS (SELECT 1 FROM pixelwand_verified_sessions WHERE session_id = ?) AS verified,
    COALESCE((SELECT MAX(placed_at) FROM pixel_log WHERE user_id = m.actor AND restore_through IS NULL), 0) + 60000 AS next_at
    FROM (SELECT 1) LEFT JOIN pixelwand_members m ON m.discord_id = ? WHERE ${LIVE_SESSION}`)
    .bind(user.sid, user.id, user.sid, user.id).first();
  if (!stats) return { signed: false };
  return { signed: true, owner: user.id === env.PIXELWAND_OWNER_DISCORD_ID, eligible: accountIsOldEnough(user.id),
    ...stats, verified: !!stats.verified };
}

async function admit(req, env, body, { fetcher, report = false } = {}) {
  if (req.method !== "POST" || new URL(req.url).origin !== ORIGIN || req.headers.get("Origin") !== ORIGIN) {
    return { status: "denied" };
  }
  const pixel = { requestId: body?.requestId, x: body?.x, y: body?.y, color: body?.c };
  if (report ? !validPixelRequest(pixel) : !validPixelIntent(pixel)) return { status: "invalid" };
  if (env.PIXELWAND_MODE === "public" || report) {
    if (!validBoardView(body)) return { status: "invalid" };
    pixel.view = { generation: body.generation, cursor: body.cursor };
  }

  try {
    const user = await getUser(req, env);
    if (!user?.sid) return { status: "unauthorized" };
    if (!accountIsOldEnough(user.id)) return { status: "ineligible" };
    const ip = trustedClientIp(req);
    const pepper = env.PIXELWAND_NETWORK_PEPPER;
    if (!ip || typeof pepper !== "string" || pepper.length < 32 || !env.TURNSTILE_SECRET) return { status: "unavailable" };
    const networkKey = await hashIp({ IP_HASH_PEPPER: pepper }, ip);
    if (!networkKey) return { status: "unavailable" };

    if (!(await hasVerifiedPixelSession(env.DB, user.sid, user.id))) {
      const token = body?.turnstile;
      if (typeof token !== "string" || !token || token.length > 2048 ||
          !(await verifyTurnstile(env, token, { hosts: [HOST], action: "pixelwand", fetcher })) ||
          !(await rememberVerification(env.DB, user, token))) return { status: "challenge" };
    }
    if (report) return await reportPixel(env.DB, user, pixel);
    return await placePixel(env.DB, { userId: user.id, sessionId: user.sid, networkKey }, pixel);
  } catch { return { status: "unavailable" }; }
}

export function placeEligiblePixel(req, env, body, options) {
  return admit(req, env, body, options);
}

export function reportEligiblePixel(req, env, body, options) {
  return admit(req, env, body, { ...options, report: true });
}

async function reportPixel(db, user, { x, y, view }) {
  const actor = await pixelActor(db, user.id, user.sid);
  if (!actor) return { status: "unauthorized" };
  // No free text, public notification or name. One flag per placement per member.
  const result = await db.prepare(`INSERT OR IGNORE INTO pixelwand_reports (placement_id, actor, sent_at)
    SELECT p.placement_id, m.actor, unixepoch() FROM pixels p, pixelwand_board b, pixelwand_members m
    WHERE p.x = ? AND p.y = ? AND p.placement_id <= ? AND ? <= (SELECT MAX(id) FROM pixel_log)
      AND b.id = 1 AND b.generation = ? AND m.actor = ? AND m.blocked_until <= unixepoch() * 1000
      AND ${LIVE_SESSION}
      AND NOT EXISTS (SELECT 1 FROM pixelwand_reports WHERE actor = m.actor AND sent_at > unixepoch() - 60)`)
    .bind(x, y, view.cursor, view.cursor, view.generation, actor, user.sid, user.id).run();
  if (result.meta.changes) return { status: "reported" };
  const existing = await db.prepare(`SELECT 1 FROM pixelwand_reports r JOIN pixels p ON p.placement_id = r.placement_id
    WHERE p.x = ? AND p.y = ? AND r.actor = ?`).bind(x, y, actor).first();
  if (existing) return { status: "reported" };
  const recent = await db.prepare("SELECT 1 FROM pixelwand_reports WHERE actor = ? AND sent_at > unixepoch() - 60")
    .bind(actor).first();
  return { status: recent ? "slow_down" : "stale" };
}

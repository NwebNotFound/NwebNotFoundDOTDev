import { getUser } from "./discord-session.js";
import { hashIp } from "./ip-hash.js";
import { hasVerifiedPixelSession, placePixel, validPixelIntent } from "./pixelwand-store.js";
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
  // For a future direct Cloudflare route only. Worker subrequests can carry altered addresses.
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

/**
 * Dormant service boundary for a future direct main-site POST. No Worker handler calls it.
 * A release also needs moderation and a reviewed Cloudflare ingress/secret configuration.
 */
export async function placeEligiblePixel(req, env, body, { fetcher } = {}) {
  if (req.method !== "POST" || new URL(req.url).origin !== ORIGIN || req.headers.get("Origin") !== ORIGIN) {
    return { status: "denied" };
  }
  const pixel = { requestId: body?.requestId, x: body?.x, y: body?.y, color: body?.c };
  if (!validPixelIntent(pixel)) return { status: "invalid" };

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
    return await placePixel(env.DB, { userId: user.id, sessionId: user.sid, networkKey }, pixel);
  } catch { return { status: "unavailable" }; }
}

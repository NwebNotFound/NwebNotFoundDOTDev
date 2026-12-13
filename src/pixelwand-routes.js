import { EMPTY_PIXEL, PIXELWAND_SIZE, readPixelAttribution, readPixelDiff, readPixelSnapshot } from "./pixelwand-store.js";
import { pixelAccount, pixelWritesConfigured, placeEligiblePixel, reportEligiblePixel } from "./pixelwand-eligibility.js";
import { correctPixel, managePixels, reviewPixels } from "./pixelwand-moderation.js";

const ROOT = "/api/pixelwand";
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const codes = { ok: 200, placed: 200, replayed: 200, reported: 200, corrected: 200, updated: 200,
  cooldown: 429, slow_down: 429, conflict: 409, stale: 409, no_correction: 409, frozen: 423, denied: 403,
  blocked: 403, forbidden: 403, ineligible: 403, challenge: 403, unauthorized: 401, invalid: 400, unavailable: 503 };
const respond = result => json(result, codes[result.status] ?? 503);

export function pixelwandMode(env) {
  const mode = env.PIXELWAND_MODE;
  if (mode === "public") return pixelWritesConfigured(env) ? mode : "read-only";
  return mode === "read-only" || mode === "frozen" ? mode : "disabled";
}

function integer(query, name, fallback) {
  const value = query.get(name);
  if (value === null && fallback !== undefined) return fallback;
  if (value === null || !/^\d{1,16}$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new RangeError("Invalid Pixelwand query");
  }
  return Number(value);
}

const actions = new Map([
  ["/place", placeEligiblePixel], ["/report", reportEligiblePixel],
  ["/admin/correct", correctPixel], ["/admin/manage", managePixels],
]);

async function readAction(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") ?? "")) return null;
  if (!req.body || Number(req.headers.get("content-length")) > 4096) return null;
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let total = 0, text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 4096) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const parsed = JSON.parse(text + decoder.decode());
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

// The production Worker never provides options. The isolated harness can inject a
// Siteverify transport here, without accepting test tokens or headers on the site.
export async function pixelwandResponse(req, env, url, path, options) {
  const mode = pixelwandMode(env);
  if (mode === "disabled") return null;
  const route = path.slice(ROOT.length);
  try {
    if (actions.has(route)) {
      if (req.method !== "POST") return json({ status: "not_found" }, 404);
      if (mode !== "public") return json({ status: mode === "frozen" ? "frozen" : "read_only" }, mode === "frozen" ? 423 : 403);
      if (url.origin !== "https://nwebnotfound.dev" || req.headers.get("origin") !== url.origin) return respond({ status: "denied" });
      const body = await readAction(req);
      if (!body) return respond({ status: "invalid" });
      return respond(await actions.get(route)(req, env, body, options));
    }
    const privateRoute = mode === "public" && (route === "/me" || route === "/admin/review");
    if (!privateRoute && !["", "/diff", "/pixel"].includes(route)) return json({ status: "not_found" }, 404);
    if (req.method !== "GET") return json({ status: "method_not_allowed" }, 405);
    const query = url.searchParams;
    if (route === "/me") return json(await pixelAccount(req, env));
    if (route === "/admin/review") return respond(await reviewPixels(req, env, integer(query, "x", 64), integer(query, "y", 64)));
    if (route === "/pixel") return json(await readPixelAttribution(env.DB, integer(query, "x"), integer(query, "y")));
    if (route === "/diff") {
      const { frozen, ...result } = await readPixelDiff(env.DB, {
        generation: query.get("generation"), after: integer(query, "after", 0), withState: mode === "public",
        through: integer(query, "through", null), limit: integer(query, "limit", 128),
      });
      return json({ ...result, mode, ...(mode === "public" ? { paused: !!frozen } : {}) }, result.status === "resync" ? 409 : 200);
    }
    const snapshot = await readPixelSnapshot(env.DB, mode === "public");
    const pixels = [];
    for (const [i, c] of snapshot.pixels.entries()) {
      if (c !== EMPTY_PIXEL) pixels.push({ x: i % PIXELWAND_SIZE, y: Math.floor(i / PIXELWAND_SIZE), c });
    }
    const state = mode === "public" ? { paused: !!snapshot.frozen, recent: snapshot.recent } : {};
    return json({ generation: snapshot.generation, cursor: snapshot.cursor, pixels, mode, ...state });
  } catch (error) {
    if (error instanceof RangeError) return respond({ status: "invalid" });
    return respond({ status: "unavailable" });
  }
}

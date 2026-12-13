import { pixelwandResponse } from "../../src/pixelwand-routes.js";
import { getUser } from "../../src/discord-session.js";
import { placeEligiblePixel } from "../../src/pixelwand-eligibility.js";
import { correctPixel } from "../../src/pixelwand-moderation.js";
import { EMPTY_PIXEL, PIXELWAND_SIZE, readPixelAttribution, readPixelDiff, readPixelSnapshot } from "../../src/pixelwand-store.js";
import { SITEVERIFY_URL } from "../../src/turnstile.js";
import website from "../../src/worker.js";

const origin = "https://nwebnotfound.dev";
const prefix = "/__pixelwand_fixture__/";
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function fixtureSiteverify(url, { method, body }) {
  if (url !== SITEVERIFY_URL || method !== "POST" || body.has("remoteip")) throw new Error("Unexpected Siteverify input");
  return Response.json({ success: ["fixture-pass", "fixture-pass-owner", "fixture-pass-public"].includes(body.get("response")),
    hostname: "nwebnotfound.dev", action: "pixelwand" });
}

export default {
  async fetch(incoming, env, ctx) {
    const url = new URL(incoming.url);
    if (url.hostname !== "127.0.0.1" || !env.PIXELWAND_FIXTURE_KEY ||
        incoming.headers.get("X-Pixelwand-Fixture-Key") !== env.PIXELWAND_FIXTURE_KEY) return json({}, 404);
    if (!url.pathname.startsWith(prefix)) {
      // Exercise the real website entry point. The mode override exists only in this guarded test Worker.
      const host = incoming.headers.get("X-Pixelwand-Fixture-Host") === "mc" ? "mc.nwebnotfound.dev" : "nwebnotfound.dev";
      const mode = incoming.headers.get("X-Pixelwand-Fixture-Mode");
      const mainRequest = new Request("https://" + host + url.pathname + url.search, incoming);
      mainRequest.headers.set("Host", host);
      mainRequest.headers.delete("X-Pixelwand-Fixture-Key");
      mainRequest.headers.delete("X-Pixelwand-Fixture-Mode");
      mainRequest.headers.delete("X-Pixelwand-Fixture-Host");
      const application = { ...env, PIXELWAND_MODE: mode };
      if (mode === "public" && host === "nwebnotfound.dev" && ["/api/pixelwand/place", "/api/pixelwand/report"].includes(url.pathname)) {
        // Only this loopback/key-gated harness supplies edge metadata and a Siteverify transport.
        mainRequest.headers.set("CF-Connecting-IP", "192.0.2.90");
        Object.defineProperty(mainRequest, "cf", { value: { colo: "LCL" } });
        return pixelwandResponse(mainRequest, application, new URL(mainRequest.url), url.pathname, { fetcher: fixtureSiteverify });
      }
      return website.fetch(mainRequest, application, ctx);
    }
    const action = url.pathname.slice(prefix.length);
    const req = new Request(origin + url.pathname + url.search, incoming);
    if (req.method === "GET") {
      if (action === "snapshot") {
        const { generation, cursor, pixels } = await readPixelSnapshot(env.DB);
        const user = await getUser(req, env);
        const now = Date.now();
        const nextAt = user ? await env.DB.prepare(`SELECT MAX(placed_at) + 60000 AS next_at FROM pixel_log
          WHERE user_id = (SELECT actor FROM pixelwand_members WHERE discord_id = ?) AND restore_through IS NULL`).bind(user.id).first("next_at") : null;
        const cells = [];
        for (const [i, c] of pixels.entries()) {
          if (c !== EMPTY_PIXEL) cells.push({ x: i % PIXELWAND_SIZE, y: Math.floor(i / PIXELWAND_SIZE), c });
        }
        return json({ generation, cursor, pixels: cells, now, next_at: Math.max(now, nextAt ?? now) });
      }
      if (action === "diff") {
        const result = await readPixelDiff(env.DB, {
          generation: url.searchParams.get("generation"), after: Number(url.searchParams.get("after")),
        });
        return json(result, result.status === "resync" ? 409 : 200);
      }
      if (action === "attribution") {
        return json(await readPixelAttribution(env.DB, Number(url.searchParams.get("x")), Number(url.searchParams.get("y"))));
      }
    }
    if (req.method === "POST") {
      if (action === "place") {
        // Only this fixture substitutes ingress metadata. Browser-supplied forwarding data is ignored.
        req.headers.set("CF-Connecting-IP", "192.0.2.24");
        Object.defineProperty(req, "cf", { value: { colo: "LCL" } });
        const result = await placeEligiblePixel(req, env, await req.json(), { fetcher: fixtureSiteverify });
        const code = {
          placed: 200, replayed: 200, cooldown: 429, challenge: 403, denied: 403, ineligible: 403,
          unauthorized: 401, invalid: 400, conflict: 409, unavailable: 503,
        }[result.status];
        return json(result, code);
      }
      if (action === "correct") {
        const result = await correctPixel(req, env, await req.json());
        const code = { corrected: 200, replayed: 200, forbidden: 403, invalid: 400,
          conflict: 409, no_correction: 409, unavailable: 503 }[result.status];
        return json(result, code);
      }
    }
    return json({}, 404);
  },
};

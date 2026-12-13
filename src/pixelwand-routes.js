import { EMPTY_PIXEL, PIXELWAND_SIZE, readPixelAttribution, readPixelDiff, readPixelSnapshot } from "./pixelwand-store.js";

const ROOT = "/api/pixelwand";
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export function pixelwandMode(env) {
  const mode = env.PIXELWAND_MODE;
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

export async function pixelwandResponse(req, env, url, path) {
  const mode = pixelwandMode(env);
  if (mode === "disabled") return null; // Preserve the site's existing API 404.
  switch (path) {
    case ROOT:
    case ROOT + "/diff":
    case ROOT + "/pixel":
      if (req.method !== "GET") return json({ status: "method_not_allowed" }, 405);
      break;
    case ROOT + "/place":
    case ROOT + "/admin/correct":
      if (req.method !== "POST") return json({ status: "not_found" }, 404);
      // Neither exposed mode can touch the write service, including for the owner.
      return json({ status: mode === "frozen" ? "frozen" : "read_only" }, mode === "frozen" ? 423 : 403);
    default:
      return json({ status: "not_found" }, 404);
  }
  try {
    const query = url.searchParams;
    if (path === ROOT + "/pixel") {
      return json(await readPixelAttribution(env.DB, integer(query, "x"), integer(query, "y")));
    }
    if (path === ROOT + "/diff") {
      const result = await readPixelDiff(env.DB, {
        generation: query.get("generation"), after: integer(query, "after", 0),
        through: integer(query, "through", null), limit: integer(query, "limit", 128),
      });
      return json({ ...result, mode }, result.status === "resync" ? 409 : 200);
    }
    const snapshot = await readPixelSnapshot(env.DB);
    const pixels = [];
    for (const [i, c] of snapshot.pixels.entries()) {
      if (c !== EMPTY_PIXEL) pixels.push({ x: i % PIXELWAND_SIZE, y: Math.floor(i / PIXELWAND_SIZE), c });
    }
    return json({ generation: snapshot.generation, cursor: snapshot.cursor, pixels, mode });
  } catch (error) {
    if (error instanceof RangeError) return json({ status: "invalid" }, 400);
    return json({ status: "unavailable" }, 503);
  }
}

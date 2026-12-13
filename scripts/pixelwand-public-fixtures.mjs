import assert from "node:assert/strict";
import { sign } from "../src/discord-session.js";
import { pixelwandMode, pixelwandResponse } from "../src/pixelwand-routes.js";
import { forgetPixelMember, maintainPixelwand } from "../src/pixelwand-maintenance.js";
import { readPixelSnapshot } from "../src/pixelwand-store.js";

// Run after the dense-board and recovery fixtures, on their disposable local DB only.
export async function checkPublicWall(db) {
  const env = {
    DB: db, DISCORD_CLIENT_ID: "fixture", DISCORD_CLIENT_SECRET: "fixture", SESSION_SECRET: "fixture",
    PIXELWAND_OWNER_DISCORD_ID: "100000000000000091", PIXELWAND_MODE: "public",
    PIXELWAND_NETWORK_PEPPER: "integration-only-never-a-real-network-key", TURNSTILE_SECRET: "fixture",
  };
  assert.equal(pixelwandMode({ ...env, PIXELWAND_OWNER_DISCORD_ID: "" }), "read-only");
  assert.equal(pixelwandMode({ ...env, PIXELWAND_NETWORK_PEPPER: "" }), "read-only");
  assert.equal(pixelwandMode({ ...env, TURNSTILE_SECRET: "" }), "read-only");
  const member = "100000000000001011", flagger = "100000000000001012";
  await db.prepare(`INSERT INTO sessions (id, discord_id, username, expires_at) VALUES
    ('wall-author', ?, 'fixture', datetime('now', '+1 day')), ('wall-flag', ?, 'fixture', datetime('now', '+1 day'))`)
    .bind(member, flagger).run();
  const origin = "https://nwebnotfound.dev";
  const call = async (sid, path, body, expected = 200, headers = {}) => {
    const url = new URL(origin + "/api/pixelwand" + path);
    const req = new Request(url, {
      method: body ? "POST" : "GET",
      headers: { cookie: sid ? "nnf_session=" + await sign(env, sid) : "", Origin: origin,
        "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.40", ...headers },
      body: body && JSON.stringify(body),
    });
    Object.defineProperty(req, "cf", { value: { colo: "LCL" } });
    const res = await pixelwandResponse(req, env, url, url.pathname, {
      fetcher: async (_, { body }) => Response.json({
        success: body.get("response") === sid, hostname: "nwebnotfound.dev", action: "pixelwand",
      }),
    });
    assert.equal(res.headers.get("cache-control"), "no-store");
    const result = await res.json();
    assert.equal(res.status, expected, path + " / " + result.status);
    return result;
  };
  const author = "wall-author", owner = "pixelwand-owner";
  const draft = (view, x = 89, y = 90, c = 4) => ({ x, y, c, requestId: crypto.randomUUID(),
    cursor: view.cursor, generation: view.generation, turnstile: author });
  const review = () => call(owner, "/admin/review?x=89&y=90");
  const manage = async (action, opts = {}, code = 200) => {
    const r = await review();
    return call(owner, "/admin/manage", { ...draft(r), expectedId: r.cell.expectedId, action, ...opts }, code);
  };
  const view = await call(null, "");
  const first = draft(view);
  assert.equal(view.mode, "public");
  assert(!JSON.stringify(view).match(/user_id|username|fixture|discord|_key|session|actor/));
  assert.deepEqual(await call(null, "/me"), { signed: false });
  assert.equal((await call(author, "/me")).verified, false);
  assert.equal((await call(null, "/place", first, 401)).status, "unauthorized");
  await call(author, "/place", first, 403, { Origin: "https://bad.invalid" });
  await call(author, "/place", first, 400, { "Content-Type": "text/plain" });
  await call(author, "/place", { ...first, data: "x".repeat(4097) }, 400);
  await call(author, "/place", { ...first, cursor: null }, 400);
  await call(author, "/place", { ...first, c: 16 }, 400);
  await call(author, "/admin/review", null, 403);
  await call(author, "/admin/manage", { ...first, action: "freeze" }, 403);
  await call(author, "/admin/correct", first, 403);
  await maintainPixelwand(db);
  const old = (await review()).backups[0];
  const saved = await db.prepare("SELECT pixels FROM pixelwand_backups WHERE at = ?").bind(old.at).first("pixels");
  assert.deepEqual(new Uint8Array(saved), (await readPixelSnapshot(db)).pixels);
  const placed = await call(author, "/place", first);
  assert.equal(placed.total, 1);
  assert.equal((await call(author, "/place", first)).status, "replayed");
  assert.equal((await call(author, "/me")).total, 1);
  assert.equal((await call(author, "/me")).verified, true);
  assert.equal((await call(author, "/place", draft(view, 91), 429)).status, "cooldown");
  const after = await review();
  assert.equal(after.cell.c, 4);
  assert.equal((await call("wall-flag", "/place", { ...draft(view), turnstile: "wall-flag" }, 409)).status, "stale");
  assert.equal((await call("wall-flag", "/report", draft(after))).status, "reported");
  assert.equal((await review()).reports, 1);
  assert.equal((await review()).queue[0].x, 89);
  await manage("dismiss");
  assert.equal((await review()).reports, 0);
  await manage("freeze");
  assert.equal((await call(author, "/place", draft(await review(), 92), 423)).status, "frozen");
  assert.equal((await call(null, "")).paused, true);
  await manage("unfreeze");
  await manage("block");
  assert.equal((await call(author, "/place", draft(await review(), 92), 403)).status, "blocked");
  assert.equal((await review()).blocks.length, 1);
  await manage("unblock");
  assert.equal((await review()).blocks.length, 0);
  assert.equal((await manage("rewind")).changed, 1);
  assert.equal((await review()).cell.c, 15);
  assert.equal((await manage("undo")).changed, 1);
  assert.equal((await review()).cell.c, 4);
  await manage("restore", { x2: 127, y2: 127, backupAt: old.at }, 400);
  await manage("restore", { x2: 90, y2: 90, backupAt: old.at, generation: after.generation }, 409);
  assert.equal((await manage("restore", { x2: 90, y2: 90, backupAt: old.at })).changed, 1);
  assert.equal((await review()).cell.c, 15);
  await manage("undo");
  assert.equal((await review()).cell.c, 4);
  assert.equal((await call(author, "/me")).total, 1);
  // Advance only synthetic timestamps. A duplicate request or correction does not earn progress.
  const key = await db.prepare("SELECT actor FROM pixelwand_members WHERE discord_id = ?").bind(member).first("actor");
  assert(key && key !== member);
  const badge = () => db.prepare("SELECT COUNT(*) AS n FROM user_badges WHERE badge = 'pixel' AND discord_id = ?").bind(member).first("n");
  for (let i = 2; i <= 10; i++) {
    await db.batch([
      db.prepare("UPDATE pixel_log SET placed_at = placed_at - 61000 WHERE user_id = ?").bind(key),
      db.prepare("UPDATE pixelwand_admission SET placed_at = placed_at - 61000"),
    ]);
    const intent = draft(await review(), 90 + i);
    assert.equal((await call(author, "/place", intent)).total, i);
    assert.equal((await call(author, "/place", intent)).total, i);
    assert.equal(await badge(), i === 10 ? 1 : 0);
  }
  const before = await readPixelSnapshot(db);
  await db.batch(forgetPixelMember(db, member));
  for (const table of ["pixels", "pixel_log"]) {
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM " + table + " WHERE user_id = ?").bind(key).first("n"), 0);
  }
  assert.deepEqual(await readPixelSnapshot(db), before);
  const future = Date.now() + 8 * 86400_000;
  for (let i = 0; i < 15; i++) await maintainPixelwand(db, future + i * 6 * 3600_000);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixelwand_backups").first("n"), 14);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixel_log WHERE user_id IS NOT NULL OR request_id IS NOT NULL").first("n"), 0);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixelwand_actions").first("n"), 0);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixelwand_reports").first("n"), 0);
  assert.deepEqual(await readPixelSnapshot(db), before);
  console.log("PASS Pixel Wall public routes, stale views, reports, freeze, blocks, grouped undo, backups, account deletion, expiry and badge");
}

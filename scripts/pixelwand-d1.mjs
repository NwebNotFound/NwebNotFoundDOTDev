import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EMPTY_PIXEL, PIXELWAND_SIZE, placePixel, readPixelAttribution, readPixelDiff, readPixelSnapshot } from "../src/pixelwand-store.js";
import { checkPublicWall } from "./pixelwand-public-fixtures.mjs";
import { checkPlacementEligibility } from "./pixelwand-eligibility-fixtures.mjs";
import { checkModeration, checkRecoveredBoard } from "./pixelwand-moderation-fixtures.mjs";

const require = createRequire(import.meta.url);
let wrangler;
try {
  wrangler = require.resolve("wrangler");
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
  // The e2e workflow already installs Wrangler globally.
  const globalModules = execSync("npm root -g", { encoding: "utf8" }).trim();
  wrangler = require.resolve(path.join(globalModules, "wrangler"));
}
const { getPlatformProxy } = await import(pathToFileURL(wrangler));
const configPath = fileURLToPath(new URL("./fixtures/pixelwand-wrangler.jsonc", import.meta.url));
const schema = readFileSync(new URL("../migrations/0027_pixelwand.sql", import.meta.url), "utf8");
const scratch = fileURLToPath(new URL("../.wrangler/", import.meta.url));
mkdirSync(scratch, { recursive: true });
const scratchRoot = realpathSync(scratch);
const persist = mkdtempSync(path.join(scratchRoot, "pixelwand-d1-"));
const start = () => getPlatformProxy({ configPath, persist: { path: persist }, remoteBindings: false });
const member = (n, digest = n) => ({
  userId: String(100_000_000_000_000_000n + BigInt(n)),
  networkKey: String(digest).padStart(64, "0"),
});
const intent = (x, y, color) => ({ requestId: crypto.randomUUID(), x, y, color });
const rows = async (db, sql) => (await db.prepare(sql).all()).results;
const at = (snapshot, x, y) => snapshot.pixels[y * PIXELWAND_SIZE + x];

async function checkReadPaging(db) {
  const { cursor: start, generation } = await readPixelSnapshot(db);
  const first = start + 5, second = start + 9;
  const time = 1_767_234_567_890;
  const { userId } = member(40);
  // Two committed writes to the same cell share a timestamp and have gaps in their IDs.
  await db.batch([
    db.prepare(`INSERT INTO pixel_log (id, user_id, request_id, x, y, color, prev_color, placed_at)
      VALUES (?, ?, 'first', 40, 40, 3, NULL, ?), (?, ?, 'second', 40, 40, 4, 3, ?)`)
      .bind(first, userId, time, second, userId, time),
    db.prepare(`INSERT INTO pixels (x, y, color, user_id, placed_at, placement_id) VALUES (40, 40, 4, ?, ?, ?)`)
      .bind(userId, time, second),
    db.prepare(`INSERT INTO sessions (id, discord_id, username, global_name, avatar, expires_at)
      VALUES ('private-fixture', ?, 'private-user', 'private-name', 'private-avatar', datetime('now', '+1 day'))`).bind(userId),
  ]);
  const snapshot = await readPixelSnapshot(db);
  assert.deepEqual(Object.keys(snapshot), ["generation", "cursor", "pixels"]);
  assert.equal(snapshot.cursor, second);
  assert.equal(at(snapshot, 40, 40), 4);
  assert.deepEqual(await readPixelAttribution(db, 40, 40), {
    x: 40, y: 40, c: 4, placed_at: 1_767_234_540_000, attribution: "anonymous",
  });
  assert.equal(await readPixelAttribution(db, 42, 40), null);
  assert.deepEqual(await readPixelDiff(db, { generation, after: start, through: start + 2 }), {
    status: "ok", generation, cursor: start + 2, through: start + 2, hasMore: false, changes: [],
  });
  const page = await readPixelDiff(db, { generation, after: start, limit: 1 });
  assert.deepEqual(page, {
    status: "ok", generation, cursor: first, through: second, hasMore: true, changes: [{ x: 40, y: 40, c: 3 }],
  });

  const [racingSnapshot, late] = await Promise.all([
    readPixelSnapshot(db), placePixel(db, member(41), intent(41, 40, 8)),
  ]);
  assert.equal(late.status, "placed");
  if (racingSnapshot.cursor === second) assert.equal(at(racingSnapshot, 41, 40), EMPTY_PIXEL);
  else {
    assert.equal(racingSnapshot.cursor, late.placementId);
    assert.equal(at(racingSnapshot, 41, 40), 8);
  }
  const last = await readPixelDiff(db, { generation, after: page.cursor, through: page.through, limit: 1 });
  assert.deepEqual(last, {
    status: "ok", generation, cursor: second, through: second, hasMore: false, changes: [{ x: 40, y: 40, c: 4 }],
  });
  assert.deepEqual(await readPixelDiff(db, { generation, after: last.cursor }), {
    status: "ok", generation, cursor: late.placementId, through: late.placementId, hasMore: false, changes: [{ x: 41, y: 40, c: 8 }],
  });
  assert.deepEqual(await readPixelDiff(db, { generation, after: late.placementId + 1 }), { status: "resync" });
  assert.deepEqual(await readPixelDiff(db, { generation, after: second, through: late.placementId + 1 }), { status: "resync" });
  return { page, last, snapshot: await readPixelSnapshot(db) };
}

async function checkDenseSnapshot(db) {
  await db.batch([
    db.prepare(`WITH RECURSIVE axis(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM axis WHERE i < 127)
      INSERT INTO pixel_log (user_id, request_id, x, y, color, placed_at)
      SELECT ?, 'fill-' || a.i || '-' || b.i, a.i, b.i, 15, 1767234567890 FROM axis a CROSS JOIN axis b
      WHERE NOT EXISTS (SELECT 1 FROM pixels WHERE x=a.i AND y=b.i)`).bind(member(50).userId),
    db.prepare(`INSERT INTO pixels (x,y,color,user_id,placed_at,placement_id)
      SELECT x,y,color,user_id,placed_at,id FROM pixel_log WHERE user_id = ?`).bind(member(50).userId),
  ]);
  const snapshot = await readPixelSnapshot(db);
  assert.equal(snapshot.pixels.length, 16_384);
  assert(snapshot.pixels.every((c) => c < 16));
  assert.equal(at(snapshot, 40, 40), 4);
  assert.equal(at(snapshot, 42, 40), 15);
  assert(snapshot.cursor > 16_384);
  const page = await readPixelDiff(db, { generation: snapshot.generation, limit: 512 });
  assert.equal(page.changes.length, 512);
  assert.equal(page.hasMore, true);
  assert.equal(page.through, snapshot.cursor);
}

let platform;
try {
  platform = await start();
  let db = platform.env.DB;
  await db.prepare("CREATE TABLE unrelated_fixture (message TEXT NOT NULL)").run();
  await db.prepare("INSERT INTO unrelated_fixture VALUES ('untouched')").run();
  const sessionSchema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8")
    .match(/CREATE TABLE IF NOT EXISTS sessions \([^;]+;/)[0];
  await db.prepare(sessionSchema).run();
  const badgeSchema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8")
    .match(/CREATE TABLE IF NOT EXISTS user_badges \([^;]+;/)[0];
  await db.prepare(badgeSchema).run();
  await db.batch(schema.split(";").filter((sql) => sql.trim()).map((sql) => db.prepare(sql)));

  const empty = await readPixelSnapshot(db);
  assert.equal(empty.cursor, 0);
  assert.equal(empty.pixels.length, 16_384);
  assert(empty.pixels.every((c) => c === EMPTY_PIXEL));
  assert.deepEqual(await readPixelDiff(db, { generation: empty.generation }),
    { status: "ok", generation: empty.generation, cursor: 0, through: 0, hasMore: false, changes: [] });
  assert.deepEqual(await readPixelDiff(db), { status: "resync" });
  assert.equal(await readPixelAttribution(db, 0, 0), null);
  for (const range of [{ after: -1 }, { after: "0" }, { after: 2, through: 1 }, { through: 1.5 },
    { after: Number.MAX_SAFE_INTEGER + 1 }, { limit: 0 }, { limit: 513 }]) {
    await assert.rejects(readPixelDiff(db, range), RangeError);
  }
  await assert.rejects(readPixelAttribution(db, 128, 0), RangeError);

  const firstUser = member(1);
  const a = intent(0, 0, 0);
  const b = intent(1, 0, 15);
  const twins = await Promise.all([
    placePixel(db, firstUser, a), placePixel(db, firstUser, { ...a, requestId: a.requestId.toUpperCase() }),
  ]);
  assert.deepEqual(twins.map(({ status }) => status).sort(), ["placed", "replayed"]);
  assert.equal(twins[0].placementId, twins[1].placementId);
  const competing = await placePixel(db, firstUser, b);
  assert.equal(competing.status, "cooldown");
  assert.equal(competing.next_at, twins[0].next_at);
  assert(competing.next_at > competing.now);
  assert.deepEqual(await placePixel(db, firstUser, { ...a, color: 3 }), { status: "conflict" });
  assert.equal((await rows(db, "SELECT id FROM pixel_log")).length, 1);
  assert.equal((await rows(db, "SELECT attempt_id FROM pixelwand_admission")).length, 1);

  const distinct = await Promise.all([
    placePixel(db, member(10), intent(0, 3, 5)), placePixel(db, member(10), intent(1, 3, 6)),
  ]);
  assert.deepEqual(distinct.map(({ status }) => status).sort(), ["cooldown", "placed"]);

  const sameCell = await Promise.all([
    placePixel(db, member(2), intent(0, 0, 7)),
    placePixel(db, member(3), intent(0, 0, 15)),
  ]);
  assert(sameCell.every(({ status }) => status === "placed"));
  const chain = await rows(db, "SELECT id, color, prev_color, user_id, placed_at FROM pixel_log WHERE x=0 AND y=0 ORDER BY id");
  assert.equal(chain.length, 3);
  assert.deepEqual(chain.map((row) => row.prev_color), [null, chain[0].color, chain[1].color]);
  const last = chain.at(-1);
  assert.deepEqual(await rows(db, "SELECT color, user_id, placed_at, placement_id FROM pixels WHERE x=0 AND y=0"), [
    { color: last.color, user_id: last.user_id, placed_at: last.placed_at, placement_id: last.id },
  ]);

  const actors = [4, 5, 6, 7].map((n) => member(n, 100));
  const attempts = actors.map((_, n) => intent(n, 8, 2));
  const network = await Promise.all(actors.map((member, n) => placePixel(db, member, attempts[n])));
  assert.deepEqual(network.map(({ status }) => status).sort(), ["cooldown", "placed", "placed", "placed"]);
  const denied = network.findIndex(({ status }) => status === "cooldown");
  const oldest = (await rows(db, "SELECT placed_at FROM pixels WHERE y=8 ORDER BY placed_at LIMIT 1"))[0].placed_at;
  assert.equal(network[denied].next_at, oldest + 60_000);
  assert.equal((await placePixel(db, member(8), intent(127, 127, 15))).status, "placed");

  // A database error at the projection write rolls back the admission and history insert.
  await db.prepare(`CREATE TRIGGER fixture_fail_pixel BEFORE INSERT ON pixels
    WHEN NEW.x=9 AND NEW.y=9 BEGIN SELECT RAISE(ABORT, 'fixture projection denied'); END`).run();
  const failedIntent = intent(9, 9, 8);
  const count = async (table) => (await rows(db, `SELECT COUNT(*) AS count FROM ${table}`))[0].count;
  const before = await Promise.all(["pixels", "pixel_log", "pixelwand_admission"].map(count));
  await assert.rejects(placePixel(db, member(9), failedIntent), /fixture projection denied/);
  assert.deepEqual(await Promise.all(["pixels", "pixel_log", "pixelwand_admission"].map(count)), before);
  await db.prepare("DROP TRIGGER fixture_fail_pixel").run();
  const recovered = await placePixel(db, member(9), failedIntent);
  assert.equal(recovered.status, "placed");

  for (const [actor, pixel] of [
    [null, a], [{ ...firstUser, networkKey: "192.0.2.1" }, a], [firstUser, { ...a, x: -1 }],
    [firstUser, { ...a, y: 128 }], [firstUser, { ...a, color: 16 }], [firstUser, { ...a, color: 1.4 }],
    [firstUser, { ...a, requestId: "bad" }], [firstUser, { ...a, x: "0" }],
  ]) assert.deepEqual(await placePixel(db, actor, pixel), { status: "invalid" });
  assert.equal(await count("pixel_log"), before[1] + 1);
  assert(!("network_key" in chain[0]));
  for (const table of ["pixel_log", "pixels"]) {
    assert(!(await rows(db, `PRAGMA table_info(${table})`)).some(({ name }) => name === "network_key"));
  }

  // Backdate only synthetic fixtures so expiry is deterministic without a minute-long wait.
  for (const table of ["pixel_log", "pixels", "pixelwand_admission"]) {
    await db.prepare(`UPDATE ${table} SET placed_at = placed_at - 61_000`).run();
  }
  assert.equal((await placePixel(db, actors[denied], attempts[denied])).status, "placed");
  assert.equal(await count("pixelwand_admission"), 1);
  assert.equal((await placePixel(db, firstUser, a)).status, "replayed");
  assert.equal((await placePixel(db, firstUser, b)).status, "placed");
  assert.equal(await count("pixelwand_admission"), 2);
  assert.equal((await rows(db, "SELECT message FROM unrelated_fixture"))[0].message, "untouched");

  const readEvidence = await checkReadPaging(db);

  await platform.dispose();
  platform = null;
  platform = await start();
  db = platform.env.DB;
  assert.deepEqual(await rows(db, "SELECT x,y,color,placement_id FROM pixels WHERE x=9 AND y=9"),
    [{ x: 9, y: 9, color: 8, placement_id: recovered.placementId }]);
  assert.deepEqual(await rows(db, "SELECT color,prev_color FROM pixel_log WHERE x=9 AND y=9"),
    [{ color: 8, prev_color: null }]);
  assert.equal((await placePixel(db, member(9), failedIntent)).status, "replayed");
  console.log("PASS Pixelwand local D1: concurrent account/network limits, retries, history chain, rollback, expiry, reopen and unrelated data");
  assert.deepEqual(await readPixelSnapshot(db), readEvidence.snapshot);
  assert.deepEqual(await readPixelDiff(db, {
    generation: readEvidence.page.generation, after: readEvidence.page.cursor, through: readEvidence.page.through,
  }), readEvidence.last);
  await checkPlacementEligibility(db);
  await checkDenseSnapshot(db);
  console.log("PASS Pixelwand local D1 reads: empty/full snapshot, concurrent watermark, gaps and tied times, bounded pages, anonymous attribution and reopen");
  const recovery = await checkModeration(db);
  await platform.dispose();
  platform = null;
  platform = await start();
  await checkRecoveredBoard(platform.env.DB, recovery);
  await checkPublicWall(platform.env.DB);
} finally {
  try {
    await platform?.dispose();
  } finally {
    if (path.dirname(realpathSync(persist)) === scratchRoot) rmSync(persist, { recursive: true, force: true });
  }
}

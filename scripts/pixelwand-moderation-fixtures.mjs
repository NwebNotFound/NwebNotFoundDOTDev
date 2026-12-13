import assert from "node:assert/strict";
import { sign } from "../src/discord-session.js";
import { correctPixel } from "../src/pixelwand-moderation.js";
import { EMPTY_PIXEL, placePixel, readPixelAttribution, readPixelDiff, readPixelSnapshot } from "../src/pixelwand-store.js";

const origin = "https://nwebnotfound.dev";
const ownerId = "100000000000000091";
const visitorId = "100000000000000092";
const latestAt = (db, x, y) => db.prepare("SELECT id FROM pixel_log WHERE x = ? AND y = ? ORDER BY id DESC LIMIT 1").bind(x, y).first("id");
const log = (db) => db.prepare("SELECT * FROM pixel_log ORDER BY id").all().then(({ results }) => results);

// Only called with the disposable D1 proxy in pixelwand-d1.mjs.
function rebuildFixtureProjection(db) {
  return db.batch([
    db.prepare("DELETE FROM pixels"),
    db.prepare(`INSERT INTO pixels (x, y, color, user_id, placed_at, placement_id)
      SELECT x, y, color, user_id, placed_at, id FROM pixel_log
      WHERE id IN (SELECT MAX(id) FROM pixel_log GROUP BY x, y) AND color IS NOT NULL`),
    db.prepare("UPDATE pixelwand_board SET generation = lower(hex(randomblob(16))) WHERE id = 1"),
  ]);
}

export async function checkModeration(db) {
  const env = {
    DB: db, DISCORD_CLIENT_ID: "fixture", DISCORD_CLIENT_SECRET: "fixture", SESSION_SECRET: "fixture",
    PIXELWAND_OWNER_DISCORD_ID: ownerId,
  };
  await db.batch([
    db.prepare(`INSERT INTO sessions (id, discord_id, username, expires_at) VALUES
      ('pixelwand-owner', ?, 'fixture', datetime('now', '+1 day')),
      ('pixelwand-visitor', ?, 'fixture', datetime('now', '+1 day')),
      ('pixelwand-expired-owner', ?, 'fixture', datetime('now', '-1 day'))`).bind(ownerId, visitorId, ownerId),
  ]);
  const request = async (sid, referrer = origin, method = "POST") => {
    const headers = { origin: referrer };
    if (sid) headers.cookie = `nnf_session=${await sign(env, sid)}`;
    return new Request(origin + "/local-only", { method, headers });
  };
  const ownerRequest = await request("pixelwand-owner");
  const x = 42, y = 40;
  const through = await latestAt(db, x, y);
  const paint = await placePixel(db, { userId: visitorId, networkKey: "a".repeat(64) },
    { x, y, color: 2, requestId: crypto.randomUUID() });
  assert.equal(paint.status, "placed");
  const before = await readPixelSnapshot(db);
  const priorPage = await readPixelDiff(db, { generation: before.generation, after: 0, limit: 1 });
  assert(priorPage.hasMore);
  const input = {
    x, y, through, requestId: crypto.randomUUID(), generation: before.generation, expectedId: paint.placementId,
  };
  const originalHistory = await log(db);
  for (const denied of [
    await request(), await request("pixelwand-visitor"), await request("pixelwand-expired-owner"),
    await request("pixelwand-owner", "https://example.test"), await request("pixelwand-owner", origin, "GET"),
    new Request(origin + "/local-only", { method: "POST", headers: { origin, cookie: "nnf_session=pixelwand-owner.bad" } }),
  ]) assert.deepEqual(await correctPixel(denied, env, input), { status: "forbidden" });
  assert.deepEqual(await correctPixel(ownerRequest, { ...env, PIXELWAND_OWNER_DISCORD_ID: undefined }, input),
    { status: "unavailable" });
  assert.deepEqual(await correctPixel(ownerRequest, env, { ...input, through: -1 }), { status: "invalid" });
  assert.deepEqual(await correctPixel(ownerRequest, env, { ...input, expectedId: paint.placementId + 1 }),
    { status: "no_correction" });
  // Simulate logout after the session read and before the atomic batch.
  const revokingDb = {
    prepare: db.prepare.bind(db),
    batch: async (statements) => {
      await db.prepare("UPDATE sessions SET expires_at = datetime('now', '-1 day') WHERE id = 'pixelwand-owner'").run();
      return db.batch(statements);
    },
  };
  assert.deepEqual(await correctPixel(ownerRequest, { ...env, DB: revokingDb }, input), { status: "forbidden" });
  await db.prepare("UPDATE sessions SET expires_at = datetime('now', '+1 day') WHERE id = 'pixelwand-owner'").run();
  assert.deepEqual(await log(db), originalHistory);
  assert.deepEqual(await readPixelSnapshot(db), before);

  // A generation write failure must also roll back changes to the projection and log.
  await db.prepare(`CREATE TRIGGER fixture_fail_generation BEFORE UPDATE ON pixelwand_board
    BEGIN SELECT RAISE(ABORT, 'fixture generation write denied'); END`).run();
  await assert.rejects(correctPixel(ownerRequest, env, input), /fixture generation write denied/);
  assert.deepEqual(await readPixelSnapshot(db), before);
  assert.deepEqual(await log(db), originalHistory);
  await db.prepare("DROP TRIGGER fixture_fail_generation").run();
  const [applied, retry, competitor] = await Promise.all([
    correctPixel(ownerRequest, env, input), correctPixel(ownerRequest, env, input),
    correctPixel(ownerRequest, env, { ...input, expectedId: through, through: 0, requestId: crypto.randomUUID() }),
  ]);
  assert.deepEqual([applied.status, retry.status].sort(), ["corrected", "replayed"]);
  assert.equal(applied.correctionId, retry.correctionId);
  assert.equal(competitor.status, "no_correction");
  const corrected = await readPixelSnapshot(db);
  assert.notEqual(corrected.generation, before.generation);
  assert.deepEqual(await readPixelDiff(db, {
    generation: priorPage.generation, after: priorPage.cursor, through: priorPage.through,
  }), { status: "resync" });
  assert.equal((await readPixelAttribution(db, x, y)).c, 15);
  const [correction] = (await log(db)).slice(originalHistory.length);
  const actor = await db.prepare("SELECT actor FROM pixelwand_members WHERE discord_id = ?").bind(ownerId).first("actor");
  assert.notEqual(actor, ownerId);
  assert.deepEqual(correction, {
    id: applied.correctionId, x, y, color: 15, prev_color: 2, user_id: actor, request_id: input.requestId,
    restore_through: through, replaces_id: paint.placementId, placed_at: correction.placed_at,
    correction_generation: corrected.generation,
  });
  assert.deepEqual(await correctPixel(ownerRequest, env, { ...input, through: 0 }), { status: "conflict" });
  const owner = { userId: ownerId, networkKey: "b".repeat(64) };
  assert.equal((await placePixel(db, owner, { x, y, color: 15, requestId: input.requestId })).status, "conflict");
  assert.equal((await placePixel(db, owner, { x: 43, y, color: 1, requestId: crypto.randomUUID() })).status, "placed");

  // Restore to blank while retaining both the colored placement and later correction in the log.
  const blanking = await correctPixel(ownerRequest, env, {
    ...input, through: 0, requestId: crypto.randomUUID(), generation: corrected.generation, expectedId: correction.id,
  });
  assert.equal(blanking.status, "corrected");
  assert.equal(await readPixelAttribution(db, x, y), null);
  const afterBlanking = await readPixelSnapshot(db);
  const delta = await readPixelDiff(db, { generation: afterBlanking.generation, after: blanking.correctionId - 1 });
  assert.deepEqual(delta.changes, [{ x, y, c: EMPTY_PIXEL }]);

  const raceInput = {
    x: 44, y, through: 0, requestId: crypto.randomUUID(), generation: afterBlanking.generation,
    expectedId: await latestAt(db, 44, y),
  };
  const [moderated, painted] = await Promise.all([
    correctPixel(ownerRequest, env, raceInput),
    placePixel(db, { userId: "100000000000000093", networkKey: "c".repeat(64) },
      { x: 44, y, color: 3, requestId: crypto.randomUUID() }),
  ]);
  assert.equal(painted.status, "placed");
  assert.equal((await readPixelAttribution(db, 44, y)).c, 3);
  if (moderated.status === "corrected") {
    assert(moderated.correctionId < painted.placementId);
  } else {
    assert.equal(moderated.status, "no_correction");
  }
  const preRecovery = await readPixelSnapshot(db);
  const history = await log(db);
  const admission = await db.prepare("SELECT COUNT(*) AS n FROM pixelwand_admission").first("n");
  const unrelated = await db.prepare("SELECT message FROM unrelated_fixture").first("message");
  // Simulate a lost projection on a disposable board with full history.
  await db.prepare("DELETE FROM pixels WHERE x = 43 AND y = 40").run();
  assert.equal(await readPixelAttribution(db, 43, 40), null);
  await db.prepare(`CREATE TRIGGER fixture_fail_rebuild BEFORE INSERT ON pixels
    WHEN NEW.x = 43 AND NEW.y = 40 BEGIN SELECT RAISE(ABORT, 'fixture rebuild denied'); END`).run();
  const damaged = await readPixelSnapshot(db);
  await assert.rejects(rebuildFixtureProjection(db), /fixture rebuild denied/);
  assert.deepEqual(await readPixelSnapshot(db), damaged);
  await db.prepare("DROP TRIGGER fixture_fail_rebuild").run();
  await rebuildFixtureProjection(db);
  const snapshot = await readPixelSnapshot(db);
  assert.deepEqual(snapshot.pixels, preRecovery.pixels);
  assert.equal(snapshot.cursor, preRecovery.cursor);
  assert.notEqual(snapshot.generation, preRecovery.generation);
  assert.deepEqual(await readPixelDiff(db, { generation: preRecovery.generation, after: preRecovery.cursor }),
    { status: "resync" });
  return { snapshot, history, admission, unrelated };
}

export async function checkRecoveredBoard(db, expected) {
  assert.deepEqual(await readPixelSnapshot(db), expected.snapshot);
  assert.deepEqual(await log(db), expected.history);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixelwand_admission").first("n"), expected.admission);
  assert.equal(await db.prepare("SELECT message FROM unrelated_fixture").first("message"), expected.unrelated);
  console.log("PASS Pixelwand local D1 moderation and recovery: owner scope, stale reviews, concurrent retries, rollback, blank cells, cursor invalidation and restart");
}

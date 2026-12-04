import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sign } from "../src/discord-session.js";
import { hashIp } from "../src/ip-hash.js";
import { placeEligiblePixel } from "../src/pixelwand-eligibility.js";
import { placePixel } from "../src/pixelwand-store.js";
import { SITEVERIFY_URL } from "../src/turnstile.js";

const ORIGIN = "https://nwebnotfound.dev";
const DAY = 86_400_000;
const snowflake = (created, serial) => String(((BigInt(created) - 1_420_070_400_000n) << 22n) | BigInt(serial));

export async function checkPlacementEligibility(db) {
  const schema = readFileSync(new URL("./fixtures/pixelwand-eligibility-schema.sql", import.meta.url), "utf8");
  await db.batch(schema.split(";").filter((sql) => sql.trim()).map((sql) => db.prepare(sql)));

  const env = {
    DB: db, SESSION_SECRET: "fixture-signing-value", DISCORD_CLIENT_ID: "fixture-client",
    DISCORD_CLIENT_SECRET: "fixture-client-value", TURNSTILE_SECRET: "fixture-verifier-value",
    PIXELWAND_NETWORK_PEPPER: "pixelwand-fixture-only-network-pepper",
  };
  const time = Date.now();
  const accounts = {};
  async function session(name, serial, age = 8 * DAY, expiry = "+1 day") {
    const id = "pixel-session-" + name;
    const userId = snowflake(time - age, serial);
    await db.prepare(`INSERT INTO sessions (id, discord_id, username, expires_at)
      VALUES (?, ?, 'fixture-user', datetime('now', ?))`).bind(id, userId, expiry).run();
    const cookie = "nnf_session=" + await sign(env, id);
    accounts[name] = { id, userId, cookie };
  }
  await session("adult", 101, 7 * DAY);
  await session("young", 102, 6 * DAY);
  await session("expired", 103, 9 * DAY, "-1 second");
  await session("other", 104);
  await session("three", 105);
  await session("four", 106);
  await session("revoke", 107);
  await session("rollback", 108);
  await session("fresh", 109);

  function request(name, options = {}) {
    const { ip = "192.0.2.24", colo = "LCL", origin = ORIGIN, ...extra } = options;
    const req = new Request(ORIGIN + "/api/pixelwand/place", {
      method: "POST",
      headers: { Origin: origin, Cookie: accounts[name]?.cookie ?? "", "CF-Connecting-IP": ip, ...extra },
    });
    if (colo) Object.defineProperty(req, "cf", { value: { colo } });
    return req;
  }
  const input = (turnstile = "accepted", x = 70, y = 71) => ({ requestId: crypto.randomUUID(), x, y, c: 6, turnstile });
  let calls = 0;
  async function fetcher(url, { method, body }) {
    assert.equal(url, SITEVERIFY_URL);
    assert.equal(method, "POST");
    assert.equal(body.get("secret"), env.TURNSTILE_SECRET);
    assert.equal(body.has("remoteip"), false);
    calls++;
    const token = body.get("response");
    if (token === "offline") throw new Error("fixture provider unavailable");
    if (token === "revoke-during-verify") await db.prepare("DELETE FROM sessions WHERE id = ?").bind(accounts.revoke.id).run();
    return Response.json({
      success: token !== "expired" && token !== "denied",
      hostname: token === "wrong-site" ? "example.invalid" : "nwebnotfound.dev",
      action: token === "wrong-action" ? "guestbook" : "pixelwand",
    }, { status: token === "http-failure" ? 503 : 200 });
  }
  const place = (req, body = input(), options = env) => placeEligiblePixel(req, options, body, { fetcher });
  const result = async (...args) => (await place(...args)).status;
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first("n");
  const baseline = await count("pixel_log");

  assert.equal(await result(request("missing")), "unauthorized");
  assert.equal(await result(request("expired")), "unauthorized");
  assert.equal(await result(request("adult", { Cookie: accounts.adult.cookie + "tampered" })), "unauthorized");
  assert.equal(await result(request("young")), "ineligible");
  assert.equal(await result(request("adult", { origin: "https://mc.nwebnotfound.dev" })), "denied");
  assert.equal(await result(request("adult", { colo: "" })), "unavailable");
  assert.equal(await result(request("adult", { ip: "", "X-Forwarded-For": "192.0.2.24" })), "unavailable");
  assert.equal(await result(request("adult", { ip: "192.0.2.024" })), "unavailable");
  assert.equal(await result(request("adult", { ip: "240.0.2.24" })), "unavailable");
  assert.equal(await result(request("adult", { ip: "2a06:98c0:3600:0:0:0:0:103" })), "unavailable");
  assert.equal(await result(request("adult", { "CF-Worker": "example.invalid" })), "unavailable");
  assert.equal(await result(request("adult"), input(), { ...env, PIXELWAND_NETWORK_PEPPER: "" }), "unavailable");
  assert.equal(await result(request("adult"), input(), { ...env, TURNSTILE_SECRET: "" }), "unavailable");
  assert.equal(await result(request("adult"), { ...input(), c: 16 }), "invalid");
  assert.equal(calls, 0);

  const first = input("shared-token");
  for (const token of ["", "expired", "denied", "wrong-site", "wrong-action", "offline", "http-failure"]) {
    assert.equal(await result(request("adult"), { ...first, turnstile: token }), "challenge", token);
  }
  assert.equal(await count("pixel_log"), baseline);
  assert.equal(await count("pixelwand_verified_sessions"), 0);
  assert.equal(await count("pixelwand_turnstile_tokens"), 0);

  // The fake verifier deliberately returns success twice for the same token; D1 still grants one session.
  const second = input("shared-token");
  const crossSession = await Promise.all([place(request("adult"), first), place(request("other"), second)]);
  assert.deepEqual(crossSession.map(({ status }) => status).sort(), ["challenge", "placed"]);
  const adultWon = crossSession[0].status === "placed";
  const winner = adultWon ? "adult" : "other", loser = adultWon ? "other" : "adult";
  const replay = adultWon ? first : second;
  assert.equal(await result(request(loser), input("shared-token")), "challenge");
  assert.equal(await count("pixelwand_verified_sessions"), 1);
  assert.equal(await count("pixelwand_turnstile_tokens"), 1);
  assert.equal(await count("pixel_log"), baseline + 1);
  const oldCalls = calls;
  assert.equal(await result(request(winner), input("", 71, 71)), "cooldown");
  assert.equal(calls, oldCalls, "the verified session bypasses a second captcha");

  assert.equal(await result(request(winner), { ...replay, turnstile: undefined }), "replayed");
  assert.equal(calls, oldCalls);
  assert.equal(await result(request(winner), { ...replay, c: 5 }), "conflict");
  assert.equal(await result(request(loser), input("loser-unique")), "placed");
  assert.equal(await result(request("three", { ip: "::ffff:c000:218", "X-Forwarded-For": "203.0.113.8" }),
    { ...input("third"), accountId: "ignored", networkKey: "ignored" }), "placed");
  assert.equal(await result(request("four", { "X-Forwarded-For": "203.0.113.9" }), input("fourth")), "cooldown");
  assert.equal(await count("pixel_log"), baseline + 3);
  const networkKey = await hashIp({ IP_HASH_PEPPER: env.PIXELWAND_NETWORK_PEPPER }, "192.0.2.24");
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixelwand_admission WHERE network_key = ?")
    .bind(networkKey).first("n"), 3);
  assert.equal(await result(request("four", { ip: "192.0.2.25" }), input("")), "placed");

  assert.equal(await result(request("revoke", { ip: "192.0.2.30" }), input("revoke-during-verify")), "challenge");
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixel_log WHERE user_id = ?").bind(accounts.revoke.userId).first("n"), 0);

  // Failed placement rolls back the admission while preserving the already solved challenge.
  await db.prepare(`CREATE TRIGGER eligibility_fixture_fail BEFORE INSERT ON pixels
    WHEN NEW.x=73 AND NEW.y=73 BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END`).run();
  const rollback = input("write-failure-token", 73, 73);
  const admissions = await count("pixelwand_admission");
  assert.equal(await result(request("rollback", { ip: "192.0.2.26" }), rollback), "unavailable");
  assert.equal(await count("pixel_log"), baseline + 4);
  assert.equal(await count("pixelwand_admission"), admissions);
  await db.prepare("DROP TRIGGER eligibility_fixture_fail").run();
  assert.equal(await result(request("rollback", { ip: "192.0.2.26" }), { ...rollback, turnstile: undefined }), "placed");

  await db.prepare("UPDATE sessions SET expires_at = datetime('now', '-1 second') WHERE id = ?").bind(accounts.rollback.id).run();
  const actor = { userId: accounts.rollback.userId, sessionId: accounts.rollback.id, networkKey: "a".repeat(64) };
  assert.deepEqual(await placePixel(db, actor, { ...rollback, color: rollback.c }), { status: "unauthorized" });
  assert.equal(await count("pixel_log"), baseline + 5);
  await db.prepare("DELETE FROM sessions WHERE id = ?").bind(accounts.rollback.id).run();
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixelwand_verified_sessions WHERE session_id = ?")
    .bind(accounts.rollback.id).first("n"), 0);

  const used = await db.prepare("SELECT digest, expires_at FROM pixelwand_turnstile_tokens").all();
  assert(used.results.every(({ digest, expires_at }) => /^[a-f0-9]{64}$/.test(digest) && expires_at > time / 1000));
  await db.prepare("UPDATE pixelwand_turnstile_tokens SET expires_at = unixepoch() - 1").run();
  assert.equal(await result(request("fresh", { ip: "192.0.2.28" }), input("fresh-token")), "placed");
  assert.equal(await count("pixelwand_turnstile_tokens"), 1);
  console.log("PASS Pixelwand eligibility: signed and expired sessions, age, platform network, Siteverify errors/replay, accepted-only cooldown and retry");
}

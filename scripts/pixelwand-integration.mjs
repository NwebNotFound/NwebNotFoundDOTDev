// Start an isolated fixture Worker alongside the real local website Worker.
import assert from "node:assert/strict";
import { execSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sign } from "../src/discord-session.js";

const base = new URL(process.argv[2]);
assert.equal(base.protocol, "http:");
assert.equal(base.hostname, "127.0.0.1", "Run against the loopback website preview only");

const require = createRequire(import.meta.url);
let wrangler;
try {
  wrangler = require.resolve("wrangler");
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
  const globalModules = execSync("npm root -g", { encoding: "utf8" }).trim();
  wrangler = require.resolve(path.join(globalModules, "wrangler"));
}
process.env.WRANGLER_SEND_METRICS = "false";
const { getPlatformProxy, unstable_dev } = await import(pathToFileURL(wrangler));
const fixture = {
  SESSION_SECRET: crypto.randomUUID(), DISCORD_CLIENT_ID: "fixture-client", DISCORD_CLIENT_SECRET: "fixture-secret",
  TURNSTILE_SECRET: "fixture-token", PIXELWAND_NETWORK_PEPPER: "pixelwand-integration-fixture-only-pepper",
  PIXELWAND_FIXTURE_KEY: crypto.randomUUID(), PIXELWAND_OWNER_DISCORD_ID: "100000000000000091",
};
const scratch = realpathSync(tmpdir());
const persist = mkdtempSync(path.join(scratch, "pixelwand-integration-"));
const config = fileURLToPath(new URL("./fixtures/pixelwand-wrangler.jsonc", import.meta.url));
// Wrangler dev adds v3 to persistTo. The platform proxy takes that path directly.
const proxy = () => getPlatformProxy({
  configPath: config, persist: { path: path.join(persist, "v3") }, remoteBindings: false,
});
let platform, worker;
try {
  platform = await proxy();
  const sessions = readFileSync(new URL("../schema.sql", import.meta.url), "utf8")
    .match(/CREATE TABLE IF NOT EXISTS sessions \([^;]+;/)[0];
  const schema = ["pixelwand-schema.sql", "pixelwand-eligibility-schema.sql"]
    .map((file) => readFileSync(new URL("./fixtures/" + file, import.meta.url), "utf8")).join("\n");
  await platform.env.DB.batch((sessions + "\n" + schema).split(";").filter((sql) => sql.trim())
    .map((sql) => platform.env.DB.prepare(sql)));
  await platform.env.DB.prepare(`INSERT INTO sessions (id, discord_id, username, global_name, avatar, expires_at) VALUES
    ('fixture-member', '100000000000000092', 'private-user-fixture', 'private-name-fixture', 'private-avatar-fixture', datetime('now', '+1 day')),
    ('fixture-owner', ?, 'fixture-owner', NULL, NULL, datetime('now', '+1 day'))`)
    .bind(fixture.PIXELWAND_OWNER_DISCORD_ID).run();
  await platform.dispose();
  platform = null;
  const script = fileURLToPath(new URL("./fixtures/pixelwand-integration-worker.mjs", import.meta.url));
  worker = await unstable_dev(script, {
    config, ip: "127.0.0.1", port: 0, local: true, persistTo: persist, vars: fixture, logLevel: "error",
    experimental: { forceLocal: true, disableDevRegistry: true, disableExperimentalWarning: true },
  });
  const fixtureBase = new URL(`http://127.0.0.1:${worker.port}`);
  // The key stays outside the browser page. Only the interception layer can call the fixture Worker.
  const denied = await fetch(new URL("/__pixelwand_fixture__/snapshot", fixtureBase));
  assert.equal(denied.status, 404);
  const browser = spawn(process.env.PYTHON || "python3", [
    fileURLToPath(new URL("./pixelwand-integration-ui.py", import.meta.url)), base.origin, fixtureBase.origin,
  ], {
    stdio: "inherit",
    env: { ...process.env, PYTHONIOENCODING: "utf-8", PIXELWAND_FIXTURE_KEY: fixture.PIXELWAND_FIXTURE_KEY,
      PIXELWAND_MEMBER_COOKIE: await sign(fixture, "fixture-member"), PIXELWAND_OWNER_COOKIE: await sign(fixture, "fixture-owner") },
  });
  const [code] = await once(browser, "exit");
  assert.equal(code, 0, "Integrated Pixelwand browser scenario failed");
  await worker.stop();
  worker = null;
  platform = await proxy();
  const db = platform.env.DB;
  const rows = (await db.prepare("SELECT x, y, color, prev_color, restore_through FROM pixel_log ORDER BY id").all()).results;
  assert.deepEqual(rows, [
    { x: 65, y: 64, color: 4, prev_color: null, restore_through: null },
    { x: 65, y: 64, color: null, prev_color: 4, restore_through: 0 },
    { x: 60, y: 61, color: 4, prev_color: null, restore_through: null },
    { x: 60, y: 61, color: null, prev_color: 4, restore_through: 2 },
  ]);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixels").first("n"), 0);
} finally {
  try {
    await worker?.stop();
    await platform?.dispose();
  } finally {
    if (path.dirname(realpathSync(persist)) === scratch) rmSync(persist, { recursive: true, force: true });
  }
}

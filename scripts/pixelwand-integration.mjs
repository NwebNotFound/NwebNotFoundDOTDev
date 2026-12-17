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
  const websiteSchema = readFileSync(new URL("../schema.sql", import.meta.url), "utf8").replace(/--[^\n]*/g, "");
  const existing = ["sessions", "user_badges", "entries", "blog_reads", "blog_reactions", "user_prefs", "game_stats",
    "mc_links", "mc_player_ranks", "projects", "blog_posts", "blog_covers", "site_blocks", "changelog", "user_sync"]
    .map(name => websiteSchema.match(new RegExp("CREATE TABLE IF NOT EXISTS " + name + " \\([^;]+;"))[0]).join("\n");
  const schema = existing + "\nALTER TABLE entries ADD COLUMN discord_id TEXT;\nALTER TABLE entries ADD COLUMN avatar TEXT;\n" +
    "ALTER TABLE entries ADD COLUMN hidden INTEGER DEFAULT 0;\nALTER TABLE entries ADD COLUMN reported INTEGER DEFAULT 0;\n" +
    ["0027_pixelwand", "0030_guestbook_replies"].map(name => readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8").replace(/--[^\n]*/g, "")).join("\n");
  await platform.env.DB.batch(schema.split(";").filter((sql) => sql.trim())
    .map((sql) => platform.env.DB.prepare(sql)));
  await platform.env.DB.prepare(`INSERT INTO sessions (id, discord_id, username, global_name, avatar, expires_at) VALUES
    ('fixture-public', '100000000000000099', 'private-wall-user', NULL, NULL, datetime('now', '+1 day')),
    ('fixture-member', '100000000000000092', 'private-user-fixture', 'private-name-fixture', 'private-avatar-fixture', datetime('now', '+1 day')),
    ('fixture-owner', ?, 'fixture-owner', NULL, NULL, datetime('now', '+1 day'))`)
    .bind(fixture.PIXELWAND_OWNER_DISCORD_ID).run();
  const mc = "0".repeat(32);
  await platform.env.DB.batch([
    platform.env.DB.prepare(`INSERT INTO mc_links (discord_id, mc_uuid, mc_name, verified, updated_at)
      VALUES (?, ?, 'fixture', 1, 0)`).bind(fixture.PIXELWAND_OWNER_DISCORD_ID, mc),
    platform.env.DB.prepare(`INSERT INTO mc_player_ranks (uuid, name, rank, color, weight, updated_at)
      VALUES (?, 'fixture', 'admin', '', 0, 0)`).bind(mc),
  ]);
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
      PIXELWAND_PUBLIC_COOKIE: await sign(fixture, "fixture-public"),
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
    { x: 65, y: 64, color: 4, prev_color: null, restore_through: null },
    { x: 65, y: 64, color: null, prev_color: 4, restore_through: 4 },
  ]);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixels").first("n"), 0);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pixelwand_members WHERE discord_id = '100000000000000099'").first("n"), 0);
  assert.equal(await db.prepare("SELECT user_id FROM pixel_log WHERE id = 5").first("user_id"), null);
  assert.equal(await db.prepare("SELECT request_id FROM pixel_log WHERE id = 5").first("request_id"), null);
} finally {
  try {
    await worker?.stop();
    await platform?.dispose();
  } finally {
    if (path.dirname(realpathSync(persist)) === scratch) rmSync(persist, { recursive: true, force: true });
  }
}

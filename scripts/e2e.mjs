#!/usr/bin/env node
// End-to-End-Test gegen lokales `wrangler dev` + lokale D1 (frische DB unter .wrangler/e2e). Aufruf: node scripts/e2e.mjs
import { spawn, spawnSync, execSync } from "node:child_process";
import { webcrypto as C } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { normInv, inventorySlotMap, renderInventoryCard } from "../src/mc-inventory.js";
import { faceRgba, skinOk, skinResponse, renderHead, encodePng, fetchRetry, RETRY_MS, resolveSkin, DEFAULT_SKINS, validSkinUrl } from "../src/mc-head.js";
import "./vip-unit.mjs";
import "./content-unit.mjs";
import "./markdown-unit.mjs";
import "./feed-unit.mjs";
import "./topic-feed-unit.mjs";
import "./follow-feed-unit.mjs";
import "./epub-unit.mjs";
import "./worker-robust-unit.mjs";
import "./dos-unit.mjs";
import "./queue-unit.mjs";
import "./gallery-unit.mjs";
import "./gallery-admin-unit.mjs";
import "./gallery-encode-unit.mjs";
import "./nwebos-unit.mjs";
import "./five-daily-unit.mjs";
import "./handoff-unit.mjs";
import "./blog-unit.mjs";
import { checkBlogCovers } from "./blog-cover-test.mjs";
import { checkContentImages } from "./content-image-test.mjs";
import { checkTextVersions } from "./text-versions-test.mjs";
import "./draft-file-test.mjs";
import "./editor-text-test.mjs";
import "./studio-timing-unit.mjs";
import "./admin-unit.mjs";
import "./writing-unit.mjs";
import "./changelog-unit.mjs";
import "./public-news-test.mjs";
import { checkWellFormed } from "./xml-check.mjs";
import { CONTENT } from "../src/generated/content.js";
import { writing as osWritingWin } from "../src/nwebos-apps.js";
import { MC_APPS, mcAppFor } from "../src/nwebos-mc.js";
// `new URL(...).pathname` keeps the leading slash on Windows ("/C:/…"), which every fs call then
// resolved to "C:\C:\…" — the suite could not start there. fileURLToPath gives the native path.
// Every request in this file (req() and the direct ones): one retry when the dev server reset a reused keep-alive
// socket ("fetch failed", ECONNRESET / UND_ERR_SOCKET, the #113/#115 CI flake); a reset there arrives before the
// request is handled. Shadows the global fetch for this module only.
const fetch = (url, opts) => globalThis.fetch(url, opts).catch((e) => { if (["ECONNRESET", "UND_ERR_SOCKET"].includes(e?.cause?.code)) return globalThis.fetch(url, opts); throw e; });
const ROOT = fileURLToPath(new URL("..", import.meta.url)), PORT = +(process.env.E2E_PORT || 8799), BASE = `http://127.0.0.1:${PORT}`, HOST = "mc.nwebnotfound.dev", TOK = "e2e-token", SECRET = "e2e-secret";
const PERSIST = ROOT + ".wrangler/e2e", DV = ROOT + ".dev.vars";
// Windows: spawn("npx") is ENOENT and spawn("npx.cmd") throws EINVAL on Node >= 18.20 (the cmd.exe
// shell-escape fix), so a local Windows run died before the first request. Run the npm CLI's npx
// entry with the current node binary, and end the server with taskkill — process.kill(-pid) only
// works on POSIX. Linux/macOS keep the old path.
const NPX = (() => {
  if (process.platform !== "win32") return { cmd: "npx", args: [], opts: {} };
  const cli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js");
  if (fs.existsSync(cli)) return { cmd: process.execPath, args: [cli], opts: {} };
  return { cmd: "npx", args: [], opts: { shell: true } };
})();
// Synchronous on purpose: it also runs in the "exit" handler, where an async spawn("taskkill") never ran, so a failed
// or interrupted run left wrangler/workerd alive and .wrangler/e2e locked for the next one.
const killTree = (child) => {
  if (!child || child.exitCode != null) return;
  try { if (process.platform === "win32") spawnSync("taskkill", ["/F", "/T", "/PID", String(child.pid)], { stdio: "ignore" }); else process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ }
};
let pass = 0, fail = 0; const ok = (c, m, extra = "") => { if (c) pass++; else fail++; console.log((c ? "  ✓ " : "  ✗ ") + m + (c ? "" : "  " + extra)); };
// Fixture SQL goes straight to the local D1 file (node:sqlite; WAL, so the running dev server sees it at once).
// Each `npx wrangler d1 execute` took 1-2 s and there are 120+ of them; the wrangler path stays as a fallback.
let sqliteDb = null;
const localDb = async () => {
  if (sqliteDb !== null) return sqliteDb;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const dir = path.join(PERSIST, "v3", "d1", "miniflare-D1DatabaseObject");
    // Several bindings live here. Directory order cannot identify the site's database.
    sqliteDb = false;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".sqlite") || file === "metadata.sqlite") continue;
      const candidate = new DatabaseSync(path.join(dir, file));
      if (candidate.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sessions'").get()) {
        sqliteDb = candidate;
        break;
      }
      candidate.close();
    }
  } catch { sqliteDb = false; }
  return sqliteDb;
};
const sqlCli = (q) => execSync(`npx wrangler d1 execute DB --local --persist-to ${PERSIST} --json --command ${JSON.stringify(q)}`, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }).toString();
const sql = (q) => { if (sqliteDb) { sqliteDb.exec(q); return ""; } return sqlCli(q); };
const sqlRows = (q) => (sqliteDb ? sqliteDb.prepare(q).all().map((r) => ({ ...r })) : JSON.parse(sqlCli(q))[0].results);
// Browser checks (Playwright, python): skipped with E2E_BROWSER=0 (the fast CI job). Arguments as an array, no shell:
// cmd.exe kept the single quotes around the cookie, so on Windows the scripts ran signed out.
const BROWSER = process.env.E2E_BROWSER !== "0";
// Set E2E_WEBKIT=1 with Playwright's chromium and webkit installed. Each suite
// still runs in Chromium, including the stricter user-gesture audio checks.
const phoneSuites = new Set([
  "scripts/nwebos-admin-mobile-ui.py", "scripts/nwebos-startup-ui.py", "scripts/nwebos-touch-ui.py",
  "scripts/studio-ui.py", "scripts/fuenf-ui.py", "scripts/game-resume-ui.py", "scripts/draft-import-ui.py",
]);
// E2E_ONLY=chirp,phone runs only the browser scripts whose path contains one of the words (every HTTP check still runs).
const ONLY = (process.env.E2E_ONLY || "").split(",").map(s => s.trim()).filter(Boolean);
const enginesFor = script => !BROWSER || (ONLY.length && !ONLY.some(w => script.includes(w))) ? [] :
  process.env.E2E_WEBKIT === "1" && phoneSuites.has(script) ? ["chromium", "webkit"] : ["chromium"];
// The browser scripts share a few signed-in accounts and a persistent database, and every script starts a fresh browser
// (no cookies, no localStorage). Since cross-device sync a signed-in browser adopts what the account stored: its language
// (the cookie nnf_lang, so an unprefixed address opens in English after an earlier script visited /en) and the
// `user_sync` rows (wallpaper, follows, saved posts, badges). That is the product working as designed, but it makes one
// script's leftovers decide how the next one renders. A script is a new device, so it starts without them.
// Settings the profile scripts check on purpose (theme, sound, ...) are left alone.
const freshDevice = () => { try { sql("DELETE FROM user_sync; UPDATE user_prefs SET lang = NULL;"); } catch { /* the table is created before the first browser script */ } };
const pyFor = (engine, label, script, ...args) => {
  freshDevice();
  const env = { ...process.env, PYTHONIOENCODING: "utf-8", NWEBOS_TEST_ENGINE: engine };
  delete env.WEBKIT_EXECUTABLE_PATH;
  if (engine === "webkit") {
    if (env.E2E_WEBKIT_EXECUTABLE) env.WEBKIT_EXECUTABLE_PATH = env.E2E_WEBKIT_EXECUTABLE;
    if (env.E2E_SCREENS_DIR) {
      env.E2E_SCREENS_DIR = path.join(env.E2E_SCREENS_DIR, "webkit");
      fs.mkdirSync(env.E2E_SCREENS_DIR, { recursive: true });
    }
  }
  const start = Date.now();
  const title = `${engine} · ${script}`;
  console.log((env.GITHUB_ACTIONS ? "::group::" : "\n") + title);
  const r = spawnSync(env.PYTHON || "python3", [script, ...args], { cwd: ROOT, stdio: "inherit", env });
  console.log(`${title} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
  if (env.GITHUB_ACTIONS) console.log("::endgroup::");
  if (r.status === 0) pass++;
  else {
    fail++;
    console.log(`  ✗ ${title} — ${label}`);
    if (env.GITHUB_ACTIONS) console.log(`::error file=${script},title=${engine}::${label}`);
  }
};
const py = (label, script, ...args) => {
  for (const engine of enginesFor(script)) pyFor(engine, label, script, ...args);
};
const b64u = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function cookieFor(sid) { const k = await C.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return "nnf_session=" + encodeURIComponent(sid + "." + b64u(await C.subtle.sign("HMAC", k, new TextEncoder().encode(sid)))); }
// Main-site pages are NwebOS windows (no opt-out since fix/nwebos-no-optout); `os` is kept as a no-op for old call sites.
const req = async (path, { method = "GET", body, token, cookie, origin, ip = "10.0.0.1", headers = {}, host = HOST, testHost, os = false } = {}) => {
  const h = { host, "cf-connecting-ip": ip, ...headers };
  if (testHost) h["x-nnf-test-host"] = testHost;
  if (body) h["content-type"] = "application/json";
  if (token) h["x-ingest-token"] = token;
  if (cookie) h.cookie = cookie;
  if (origin) h.origin = origin;
  // one retry when the pooled keep-alive socket was already closed by wrangler (long browser runs in between with no
  // requests from here; CI: "fetch failed", cause write EPIPE). The request never left, so nothing runs twice.
  const go = () => fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const r = await go().catch((e) => (/EPIPE|ECONNRESET|ECONNABORTED|UND_ERR_SOCKET|other side closed/.test(String(e?.cause?.code || e?.cause?.message || e?.cause)) ? go() : Promise.reject(e))); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t, h: r.headers };
};
const TS_OK = "XXXX.DUMMY.TOKEN.XXXX"; // Turnstile test secret: every token passes
const U1 = "11111111-2222-3333-4444-555555555555", U2 = "0f3c2a1b-4d5e-6f70-8192-a3b4c5d6e7f8", D1 = "100000000000000001", D2 = "100000000000000002", O = "https://" + HOST;
const now = Date.now(), H = 3600, HR0 = Math.floor(now / 1000 / H) * H, RESET = new Date((HR0 - 28 * H) * 1000).toISOString();

// The account's saved palette wins over localStorage. Follow the emulated
// phone's color scheme during this matrix, then restore the fixture's choice.
function phoneGuard(label, cookie) {
  if (!BROWSER) return;
  // No stored theme counts too: since cross-device sync the first browser of the matrix would upload its theme to the
  // account and every later one (the other scheme) would adopt it. "auto" follows each context's color scheme instead.
  const row = sqlRows(`SELECT theme FROM user_prefs WHERE discord_id='${D1}'`)[0], theme = row?.theme ?? null;
  const fixed = theme !== "auto";
  if (fixed) sql(`INSERT INTO user_prefs (discord_id, theme, updated_at) VALUES ('${D1}', 'auto', 0) ON CONFLICT(discord_id) DO UPDATE SET theme='auto'`);
  try { py(label, "scripts/nwebos-guard-ui.py", BASE, cookie); }
  finally { if (fixed) sql(row ? `UPDATE user_prefs SET theme=${theme === null ? "NULL" : `'${theme}'`} WHERE discord_id='${D1}'` : `DELETE FROM user_prefs WHERE discord_id='${D1}'`); }
}

// Rang-Badges im hellen Theme: Kontrast >= 4.5:1 gegen Badge-Hintergrund
{ const css = fs.readFileSync(ROOT + "public/mc/profile.css", "utf8"), L = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }, CR = (a, b) => (Math.max(L(a), L(b)) + 0.05) / (Math.min(L(a), L(b)) + 0.05);
  const bg = (css.match(/html:not\(\.mc\) \.pk-run \.pk-rk\{[^}]*background:(#[0-9a-f]{6})/i) || [])[1], cols = [...css.matchAll(/html:not\(\.mc\) \.pk-run \.pk-rk(?:\.p\d)?\{color:(#[0-9a-f]{6})/gi)].map((m) => m[1]);
  ok(bg && cols.length === 4 && cols.every((c) => CR(c, bg) >= 4.5), "Rang-Badges hell: Kontrast >= 4.5:1", JSON.stringify(cols.map((c) => [c, bg && CR(c, bg).toFixed(2)]))); }
// --- Setup
// A server already on the port would answer instead of ours (stale wrangler from another run): stop, don't test it.
if (await globalThis.fetch(BASE + "/", { headers: { host: HOST }, signal: AbortSignal.timeout(1500) }).then(() => true, () => false)) {
  console.log(`Port ${PORT} ist schon belegt (anderer wrangler dev?). Beenden oder E2E_PORT setzen.`); process.exit(2);
}
fs.rmSync(PERSIST, { recursive: true, force: true });
const hadDV = fs.existsSync(DV); if (hadDV) fs.copyFileSync(DV, DV + ".e2e-bak");
fs.writeFileSync(DV, `MC_INGEST_TOKEN=${TOK}\nSESSION_SECRET=${SECRET}\nPIXELWAND_OWNER_DISCORD_ID=${D1}\nDISCORD_CLIENT_ID=1\nDISCORD_CLIENT_SECRET=x\nTURNSTILE_SECRET=1x0000000000000000000000000000000AA\nFEEDBACK_ADMIN_TOKEN=e2e-admin\nCHANGELOG_TOKEN=e2e-changelog\nPRICE_RESET_AT=${RESET}\n`);
console.log("Schema …"); execSync(`npx wrangler d1 execute DB --local --persist-to ${PERSIST} --file schema.sql`, { cwd: ROOT, stdio: "ignore" });
{ let okS = true; try { execSync(`bash scripts/schema-check.sh --local --persist-to ${PERSIST}`, { cwd: ROOT, stdio: "ignore" }); } catch { okS = false; } ok(okS, "schema.sql erfüllt scripts/schema-check.sh (deploy.sh-Vorabprüfung)"); }
console.log((await localDb()) ? "Fixture-SQL: node:sqlite direkt auf die lokale D1" : "Fixture-SQL: wrangler d1 execute (node:sqlite fehlt)");
// wrangler's output goes to a file, not a pipe: py() runs the browser scripts with spawnSync, which stops this
// process from draining a pipe; on Linux node writes to a full pipe synchronously, so wrangler stalled once the
// browser tests had logged ~64 KB (CI: "fetch failed" right after the long admin UI run).
fs.mkdirSync(ROOT + ".wrangler", { recursive: true });
const WD_LOG = ROOT + ".wrangler/e2e-wrangler.log", wdFd = fs.openSync(WD_LOG, "w");
const wd = spawn(NPX.cmd, [...NPX.args, "wrangler", "dev", "--var", "PIXELWAND_MODE:disabled", "--port", String(PORT), "--ip", "127.0.0.1", "--local-upstream", HOST, "--persist-to", PERSIST], { cwd: ROOT, stdio: ["ignore", wdFd, wdFd], detached: process.platform !== "win32", ...NPX.opts });
const wdTail = () => { try { return fs.readFileSync(WD_LOG, "utf8").slice(-2000); } catch { return ""; } };
// Writing fixtures (phase 3a/3b): the committed src/generated/{content,feeds}.js carry Nils' real
// content (currently none). For the e2e run we build the index *and* the feeds from
// scripts/fixtures/content so the writing routes and the feeds have something to render; the
// original files are restored on exit.
const GENERATED = ["src/generated/content.js", "src/generated/feeds.js"].map((rel) => ROOT + rel);
const hadGenerated = GENERATED.map((file) => fs.existsSync(file));
GENERATED.forEach((file, i) => { if (hadGenerated[i]) fs.copyFileSync(file, file + ".e2e-bak"); });
const cleanup = () => { killTree(wd); fs.rmSync(DV, { force: true }); if (hadDV) fs.renameSync(DV + ".e2e-bak", DV); GENERATED.forEach((file, i) => { if (hadGenerated[i]) { try { fs.renameSync(file + ".e2e-bak", file); } catch {} } }); };
process.on("exit", () => { try { if (sqliteDb) sqliteDb.close(); } catch { /* closed */ } cleanup(); });
for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129], ["SIGBREAK", 149]]) process.on(sig, () => process.exit(code));
process.on("uncaughtException", (e) => { console.log("Fehler:", e?.stack || e); process.exit(1); });
execSync("node scripts/build-content.mjs --fixtures", { cwd: ROOT, stdio: "ignore" });
for (let i = 0; i < 60; i++) { try { await fetch(BASE + "/", { headers: { host: HOST } }); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }

try {
  sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('s1','${D1}','nils','Nils',datetime('now','+1 day')),('s2','${D2}','seller','Seller',datetime('now','+1 day'))`);
  const c1 = await cookieFor("s1"), c2 = await cookieFor("s2");
  // Gallery (T-99, migration 0035): local fixtures only. One public pixel piece (wallpaper + download allowed) and a
  // draft, a future scheduled and a withdrawn piece that must never show. Seeded before any request reads the gallery
  // (src/gallery.js keeps its list for 30 s per Worker instance).
  {
    const T = { testHost: "nwebnotfound.dev" };
    const png = (f) => fs.readFileSync(ROOT + f).toString("hex");
    const K = (n) => n.repeat(64);
    sql(`INSERT OR REPLACE INTO gallery_images (key, mime, width, height, bytes, created_at) VALUES
      ('${K("a")}', 'image/png', 8, 8, X'${png("public/mc/heads/creeper.png")}', 1), ('${K("b")}', 'image/png', 8, 8, X'${png("public/mc/heads/zombie.png")}', 1),
      ('${K("c")}', 'image/png', 8, 8, X'${png("public/mc/heads/pig.png")}', 1), ('${K("d")}', 'image/png', 8, 8, X'${png("public/mc/heads/cow.png")}', 1)`);
    const later = Date.now() + 864e5;
    sql(`DELETE FROM gallery_artworks WHERE slug LIKE 'e2e-%';
      INSERT INTO gallery_artworks (collection, slug, title_de, title_en, desc_de, desc_en, created_on, artist, tags, kind, width, height, status, publish_at, sort, featured, wallpaper_ok, download_ok, thumb_key, display_key, original_key, created_at, updated_at) VALUES
      ('cyberpunk', 'e2e-neon', 'E2E Neonkopf', 'E2E neon head', 'Ein Testbild aus der lokalen Datenbank.', 'A test picture from the local database.', '2026-12-01', 'E2E', 'cyberpunk,pixel-art', 'pixel', 8, 8, 'published', NULL, 1, 1, 1, 1, '${K("a")}', '${K("a")}', '${K("a")}', 1, 1),
      ('cyberpunk', 'e2e-draft', 'E2E Entwurf geheim', 'E2E secret draft', '', '', NULL, '', 'cyberpunk', 'pixel', 8, 8, 'draft', NULL, 2, 1, 1, 1, '${K("b")}', '${K("b")}', '${K("b")}', 1, 1),
      ('cyberpunk', 'e2e-later', 'E2E Später geheim', 'E2E secret later', '', '', NULL, '', 'cyberpunk', 'pixel', 8, 8, 'scheduled', ${later}, 3, 1, 1, 1, '${K("c")}', '${K("c")}', '${K("c")}', 1, 1),
      ('cyberpunk', 'e2e-gone', 'E2E Zurückgezogen geheim', 'E2E secret withdrawn', '', '', NULL, '', 'cyberpunk', 'pixel', 8, 8, 'withdrawn', NULL, 4, 1, 1, 1, '${K("d")}', '${K("d")}', '${K("d")}', 1, 1)`);
    const [root, en, folder, item, itemEn, draft, later2, gone, placeholder, junk, img, imgDraft, imgLater, imgGone, wall, wallDraft, wallBuiltin, home, feed] = await Promise.all([
      "/gallery", "/en/gallery", "/gallery/cyberpunk", "/gallery/cyberpunk/e2e-neon", "/en/gallery/wallpapers/e2e-neon", "/gallery/cyberpunk/e2e-draft", "/gallery/cyberpunk/e2e-later",
      "/gallery/cyberpunk/e2e-gone", "/gallery/my-cardbound", "/gallery/nwebos/meadow-day/x", `/api/gallery/img/${K("a")}`, `/api/gallery/img/${K("b")}`, `/api/gallery/img/${K("c")}`,
      `/api/gallery/img/${K("d")}`, "/api/gallery/wall/cyberpunk/e2e-neon", "/api/gallery/wall/cyberpunk/e2e-draft", "/api/gallery/wall/nwebos/nwebos-cat", "/", "/changelog/feed.xml",
    ].map((p) => req(p, T)));
    const secret = /e2e-(draft|later|gone)|Entwurf geheim|Später geheim|Zurückgezogen geheim|E2E secret/;
    ok(root.s === 200 && root.t.includes('data-app="gallery"') && root.t.includes('class="gal"') && root.t.includes("e2e-neon") && root.t.includes('href="/gallery/nwebos"') && !secret.test(root.t),
      "Galerie: /gallery 200, Ordner, öffentliches Bild, keine Entwürfe/geplanten/zurückgezogenen (auch nicht im JSON)", `${root.s}`);
    ok(en.s === 200 && en.t.includes("Pictures from Nils") && en.t.includes('href="/en/gallery/nwebos"') && !secret.test(en.t), "Galerie: /en/gallery auf Englisch", `${en.s}`);
    ok(folder.s === 200 && folder.t.includes("E2E Neonkopf") && folder.t.includes("<title>Cyberpunk · Galerie · NwebOS</title>") && !secret.test(folder.t), "Galerie: Ordner /gallery/cyberpunk", `${folder.s}`);
    ok(item.s === 200 && item.t.includes('class="gv-img px"') && item.t.includes("1. Dezember 2026") && item.t.includes(`download="e2e-neon.png"`) && item.t.includes(`og:image" content="https://nwebnotfound.dev/api/gallery/img/${K("a")}"`) && !secret.test(item.t),
      "Galerie: Bildseite mit Pixel-Darstellung, Datum DE, Download, og:image", `${item.s}`);
    ok(itemEn.s === 200 && itemEn.t.includes("1 December 2026") && itemEn.t.includes('<link rel="canonical" href="https://nwebnotfound.dev/en/gallery/cyberpunk/e2e-neon">'), "Galerie: Hintergründe-Ordner zeigt das Bild, canonical zeigt auf seinen Ordner", `${itemEn.s}`);
    ok([draft, later2, gone, placeholder, junk].every((r) => r.s === 404 && !secret.test(r.t.replace(/\/gallery\/cyberpunk\/e2e-\w+/g, ""))), "Galerie: Entwurf, geplant, zurückgezogen, leerer Platzhalter, falsche Adresse → 404", [draft.s, later2.s, gone.s, placeholder.s, junk.s].join(" "));
    ok([draft, later2, gone].every((r) => r.t.includes('data-view="notfound"') && r.t.includes('class="gal-nf"><a class="xpbtn" href="/gallery/cyberpunk"')) && placeholder.t.includes('data-view="notfound"') && junk.t.includes('data-app="notfound"'),
      "Galerie: ein fehlendes Bild ist das 404 der Galerie mit dem Weg zum Ordner, eine falsche Adresse das 404-Fenster");
    ok(img.s === 200 && img.h.get("content-type") === "image/png" && /^public, max-age=3600$/.test(img.h.get("cache-control") || "") && [imgDraft, imgLater, imgGone].every((r) => r.s === 404), "Galerie: Bilddateien nur für öffentliche Bilder, gecacht", [img.s, imgDraft.s, imgLater.s, imgGone.s].join(" "));
    ok(wall.s === 302 && wall.h.get("location") === `/api/gallery/img/${K("a")}` && wallDraft.s === 404 && wallBuiltin.s === 404, "Galerie: Hintergrund nur für erlaubte, öffentliche Bilder", [wall.s, wallDraft.s, wallBuiltin.s].join(" "));
    ok(home.s === 200 && home.t.includes('data-open="gallery"') && !secret.test(home.t) && !secret.test(feed.t), "Galerie: Desktop-Symbol; nichts Unveröffentlichtes auf dem Desktop oder im Feed");
  }

  console.log("0) Parkour leer");
  execSync("node scripts/pixelwand-d1.mjs", { cwd: ROOT, stdio: "inherit" });
  execSync("node scripts/pixelwand-source-unit.mjs", { cwd: ROOT, stdio: "inherit" });
  ok(true, "Pixelwand: lokaler D1-Schreibtest");
  execSync("node --test scripts/satchel-editor-test.mjs", { cwd: ROOT, stdio: "inherit" });
  ok(true, "Satchel: local editor model");
  {
    const [editor, fixture, submit] = await Promise.all([
      req("/gacha/editor", { testHost: "mc.nwebnotfound.dev" }), req("/editor/main.mjs", { testHost: "mc.nwebnotfound.dev" }),
      req("/api/mc-gacha/admin", { method: "POST", testHost: "mc.nwebnotfound.dev", body: {} }),
    ]);
    ok([editor, fixture, submit].every(r => r.s === 404), "Satchel: fixture editor and proposal routes absent from the Worker");
  }
  {
    const [de, en, snapshot, diff, pixel, write] = await Promise.all([
      req("/pixelwand", { testHost: "nwebnotfound.dev" }), req("/en/pixelwand", { testHost: "nwebnotfound.dev" }),
      req("/api/pixelwand", { testHost: "nwebnotfound.dev" }), req("/api/pixelwand/diff?since=0", { testHost: "nwebnotfound.dev" }),
      req("/api/pixelwand/pixel?x=0&y=0", { testHost: "nwebnotfound.dev" }),
      req("/api/pixelwand/place", { method: "POST", testHost: "nwebnotfound.dev", body: { x: 0, y: 0, c: 0 } }),
    ]);
    ok(de.s === 200 && en.s === 200 && de.t.includes('class="nf soonw"') && en.t.includes('class="nf soonw"') &&
      [snapshot, diff, pixel, write].every((r) => r.s === 404), "Pixelwand im abgeschalteten Modus: DE/EN-Platzhalter, keine Lese- oder Schreibrouten",
      `${de.s} ${en.s} ${snapshot.s} ${diff.s} ${pixel.s} ${write.s}`);
  }
  { const g = fs.readFileSync(ROOT + "src/generated/changelog.js", "utf8"); ok(g.includes("Für Spieler") && !/## Admin|creepy_ro|PR #\d|v_economy_daily|--profile/.test(g), "Gebündelter Changelog enthält nur den Spieler-Teil"); }
  { const r = await req("/changelog"); ok(r.s === 200 && r.t.includes("Changelog.") && r.t.includes("Stack für Stack") && r.t.includes("/mc/changelog.css"), "GET /changelog → 200 mit Spieler-Einträgen", r.t.slice(0, 200));
    ok(!r.t.includes("creepy_ro") && !r.t.includes("PR #28") && !r.t.includes("Website PR #23") && !/<h[1-4][^>]*>\s*Admin\s*</.test(r.t), "Changelog zeigt keinen Admin-Teil (das Wort Admin im Spielertext ist erlaubt: Rang)");
    const body = r.t.slice(r.t.indexOf('id="changelog"')); ok(!/<script|<style| style=/.test(body.slice(0, body.indexOf("</section>"))), "Changelog-Inhalt ohne Inline-Script/-Style");
    { const m = await req("/changelog", { testHost: "nwebnotfound.dev" }), c = await req("/chirp", { testHost: "nwebnotfound.dev" });
      ok(m.s === 301 && m.h.get("location") === "/chirp" && c.s === 200 && c.t.includes('data-app="chirp"') && !c.t.includes("/mc/changelog.css"), "Hauptdomain /changelog → 301 Chirp, nicht die MC-Seite", `${m.s} ${m.h.get("location")} ${c.s}`); } }
    // Chirp profiles are pages (/chirp/@handle): one address each, old ?area= links and case/slash variants are 301s, an unknown handle is a 404 window.
    { const T = { testHost: "nwebnotfound.dev" }, g = async (p) => req(p, T);
      const [nb, nbEn, mu, wr, cb, nw, up, slash, post, srv, unknown, upper] = await Promise.all(["/chirp/@blog", "/en/chirp/@blog", "/chirp/@music", "/chirp/@writing", "/chirp/@cardbound", "/chirp/@nwebos", "/chirp/@Blog", "/chirp/@blog/", "/chirp?area=blog&post=blog-x", "/chirp?area=server", "/chirp/@nobody", "/en/chirp/@MUSIC"].map(g));
      ok([nb, nbEn, mu, wr, cb, nw].every((r) => r.s === 200 && r.t.includes('data-app="chirp"') && r.t.includes('data-path="') && !r.t.includes('data-path="/chirp/@')), "Chirp-Profile: 200, Fenster chirp, data-path bleibt /chirp", [nb.s, nbEn.s, mu.s, wr.s, cb.s, nw.s].join(" "));
      ok(nb.t.includes('data-sub="/@blog"') && nb.t.includes("<title>Blog (@blog) · Chirp · NwebOS</title>") && nb.t.includes('href="https://nwebnotfound.dev/chirp/@blog"') && nb.t.includes("/design/share/blog-de.jpg") && nb.t.includes('href="/blog/feed.xml"'), "Chirp-Profil @blog: Titel, canonical, Teilen-Bild und Feed im Kopf");
      ok(nbEn.t.includes("<title>Blog (@blog) · Chirp · NwebOS</title>") && nbEn.t.includes('hreflang="de" href="https://nwebnotfound.dev/chirp/@blog"') && nbEn.t.includes('rel="canonical" href="https://nwebnotfound.dev/en/chirp/@blog"') && nbEn.t.includes("Nils writes about"), "Chirp-Profil EN: Beschreibung, canonical und hreflang");
      ok(wr.t.includes("Texte (@writing)") && wr.t.includes("/design/share/writing-de.jpg") && mu.t.includes("/design/share/music-de.jpg") && cb.t.includes("/design/share/chirp-de.jpg"), "Chirp-Profile: Teilen-Bilder je Profil");
      ok(up.s === 301 && up.h.get("location") === "/chirp/@blog" && slash.s === 301 && slash.h.get("location") === "/chirp/@blog" && upper.s === 301 && upper.h.get("location") === "/en/chirp/@music", "Chirp-Profil: Gross-/Kleinschreibung und Schrägstrich → 301 auf die eine Adresse", `${up.h.get("location")} ${slash.h.get("location")} ${upper.h.get("location")}`);
      const area = await Promise.all([["/chirp?area=website", "/chirp/@nwebos"], ["/en/chirp?area=cardbound", "/en/chirp/@cardbound"], ["/chirp?area=music&x=1", "/chirp/@music?x=1"], ["/en/chirp?area=stories", "/en/chirp/@writing"], ["/de/chirp?area=blog", "/de/chirp/@blog"]].map(async ([from, to]) => [await g(from), to]));
      ok(area.every(([r, to]) => r.s === 301 && r.h.get("location") === to), "Chirp: ?area= der Profile → 301 auf /chirp/@handle", area.map(([r]) => r.h.get("location")).join(" "));
      ok(post.s === 200 && srv.s === 200, "Chirp: ?post= gewinnt vor ?area=, ?area=server bleibt ein Filter", `${post.s} ${srv.s}`);
      ok(unknown.s === 404 && unknown.t.includes("data-app=\"notfound\""), "Chirp: unbekanntes Profil → 404-Fenster", String(unknown.s));
      const feed = await g("/api/changelog?lang=de&view=chirp"); ok(feed.s === 200 && (feed.t.match(/<article class="ch-pp[^>]*? hidden>/g) || []).length === 7 && !feed.t.includes('class="ch-prof'), "Chirp-Fragment: sieben versteckte Profile, keine Karten");
      // T-102: the picture and the name of every official row are real links to a profile that exists (All, Search, a profile page, both languages, no JS).
      { const pages = ["/chirp", "/en/chirp", "/chirp?tab=search&q=e", "/en/chirp?tab=search&q=e", "/chirp/@nwebos", "/en/chirp/@pixelwall", "/chirp/@minecraft", "/chirp/@music"];
        const bad = [], targets = new Set(); let rows = 0;
        for (const path of pages) {
          const r = await g(path), body = r.t.replace(/<article class="ch-pp[^>]*>.*?<\/article>/gs, ""), lis = body.match(/<li (?:hidden )?(?:data-f="\w+" )?class="ch-(?:row|grp)[^"]*" data-t="(?!guestbook)\w+"[^>]*>.*?<div class="ch-body">.*?<\/p>/gs) || [];
          for (const li of lis) {
            if (/ hidden /.test(li.slice(0, 40))) continue;
            rows++;
            const av = /<a class="ch-av" href="([^"]+)"/.exec(li), nm = /<p class="ch-by"><span class="ch-nm"><b><a href="([^"]+)"/.exec(li);
            if (!av || !nm || av[1] !== nm[1] || !/\/chirp\/@[a-z]+$/.test(av[1])) bad.push(path + " " + li.slice(0, 90)); else targets.add(av[1]);
          }
        }
        const codes = await Promise.all([...targets].map(async t => [t, (await g(t)).s]));
        ok(!bad.length && rows > 10 && targets.size >= 3 && codes.every(([, c]) => c === 200), "Chirp: Bild und Name jeder offiziellen Zeile (Alle, Suche, Profil, DE/EN) sind Links auf ein vorhandenes Profil", `${rows} Zeilen, ${[...targets].join(" ")} ${codes.filter(([, c]) => c !== 200).join(" ")} ${bad.slice(0, 3).join(" | ")}`); }
    }
  { const r = await req("/api/mc-parkour"); ok(r.s === 200 && r.j && Object.keys(r.j.courses).length === 0, "Parkour-API leer → courses {}", r.t); const pg = await req("/parkour"); ok(pg.s === 200 && pg.t.includes("/api/mc-parkour") && pg.t.includes("Noch keine Zeiten"), "GET /parkour leer → 200 mit Leerzustand"); }
  console.log("1) Ingest");
  ok((await req("/api/mc-ingest", { method: "POST", body: {} })).s === 401, "Ingest ohne Token → 401");
  ok((await req("/api/mc-ingest", { method: "POST", body: {}, token: "falsch" })).s === 401, "Ingest falscher Token → 401");
  const hr = Math.floor(now / 1000 / H) * H;
  const payload = {
    links: [{ discord_id: D1, mc_name: "Nils", mc_uuid: U1.replace(/-/g, ""), has_role: true, verified: true }, { discord_id: D2, mc_name: "Seller", mc_uuid: U2, has_role: true, verified: true }],
    market: [
      { item: "diamond", buy_price: 11, sell_price: 2, base_price: 10, volume_24h_cp: 500, trades_24h: 3, change_24h_pct: 0 },
      { item: "elytra", buy_price: null, sell_price: 3750, locked: true },
      { item: "netherite_block", buy_price: 0, sell_price: 16875 },
      { item: "beacon", buy_price: 18000, sell_price: null, buy_enabled: true, sell_enabled: false },
      { item: "dirt", buy_price: 0.1, sell_price: 0.01 },
      { item: "dragon_egg", buy_price: null, sell_price: null, buy_enabled: false, sell_enabled: false },
      { item: "copper_ingot", buy_price: 2.4, sell_price: 1, base_price: 2, volume_24h_cp: 900, trades_24h: 5, change_24h_pct: -97.6 },
      { item: "shulker_box", buy_price: 50, sell_price: 30, base_price: 50, volume_24h_cp: 100, trades_24h: 1, change_24h_pct: 4900 },
    ],
    v_market_history: [
      { item: "diamond", ts: hr - 26 * H, price: 10, volume: 4 }, { item: "diamond", hour_ts: (hr - 1 * H) * 1000, avg_price: 11, min: 10.5, max: 11.5, qty: 2 },
      // Preis-Reset (PRICE_RESET_AT = hr-28h): Kupfer 100 → (Reset) 2 → 2,4; alter Punkt bleibt in der Historie, zählt aber nicht für %
      { item: "copper_ingot", ts: hr - 40 * H, price: 100, volume: 1 }, { item: "copper_ingot", ts: hr - 27 * H, price: 2, volume: 3 }, { item: "copper_ingot", ts: hr - 1 * H, price: 2.4, volume: 3 },
    ],
    shops: [{ id: "s1", owner_uuid: U2, owner_name: "Seller", name: "Seller-Shop", items: [{ listing_id: "L1", item: "diamond", price: 1500, stock: 10, mode: "sell" }, { listing_id: "L2", item: "dirt", price: null, stock: 5 }] },
            { id: "s2", owner_uuid: U1, owner_name: "Nils", name: "Mein Shop", items: [{ listing_id: "L3", item: "oak_log", price: 100, stock: 64 }] }],
    v_auctions: [
      { id: "a1", item: "diamond", menge: 16, seller: U2, min_price: 5000, current_bid: null, current_bidder: null, bid_count: 0, ends_at: now + 36e5, status: "active", created_at: Math.floor(now / 1000), min_next_bid: null },
      { id: "a2", item: "minecraft:elytra", menge: 1, seller: U2, min_price: 10000, current_bid: 20000, current_bidder: U2, bid_count: 2, ends_at: now + 36e5, status: "ACTIVE", created_at: now, source_last_bid: "game", min_next_bid: 21500 },
      { id: "a3", item: "beacon", menge: 1, seller: U2, min_price: 10000, current_bid: 20000, current_bidder: U2, bid_count: 1, ends_at: now + 36e5, status: "active", created_at: now, min_next_bid: null },
      { id: "a4", item: "oak_log", menge: 64, seller: U1, min_price: 100, bid_count: 0, ends_at: now + 36e5, status: "active", created_at: now },
      { id: "a5", item: "dirt", menge: 1, seller: U2, min_price: 100, bid_count: 0, ends_at: now - 1000, status: "sold", created_at: now - 9e6 },
    ],
    v_auction_bids: [{ id: 1, auction_id: "a2", bidder: U2, amount: 20000, created_at: Math.floor(now / 1000), source: "game" }, { id: 2, auction_id: "a2", bidder: "99999999-8888-7777-6666-555555555555", amount: 15000, created_at: now - 6e4, source: "web" }],
    v_leaderboards: [
      { category: "cp", uuid: U1, value: 1500, rank: 1 }, { category: "cp", player: U2, score: 1200, rank: 2 }, { stat: "playtime", player_uuid: U2, name: "Seller", value: 3600 },
      { key: "kills", uuid: U1, value: 5, period: "weekly" }, { category: "cp", uuid: "99999999-8888-7777-6666-555555555555", value: 1 },
    ],
    v_player_stats_ext: [{ uuid: U1, name: "Nils", inv: '[{"id":"minecraft:diamond_sword","amount":1,"slot":0},{"type":"OAK_LOG","qty":32,"slot":9},{"item":"abandoned_camp_map","slot":40},{"item":"air","slot":5}]', abholfach: [{ material: "diamond", count: 2 }, "minecraft:bread"], cp: 900, playtime_s: 7200, deaths: 3, mined: '{"minecraft:stone":120,"dirt":5}', killed: { zombie: 12, creeper: 3 }, distance_m: { walk: 15300, sprint: 820 }, fished: 4 }, { player: U2, stat: "cp", value: 1200 }, { player: U2, stat: "deaths", value: 1 }],
  };
  const ing = await req("/api/mc-ingest", { method: "POST", body: payload, token: TOK });
  ok(ing.s === 200 && ing.j?.ok, "Ingest mit Token → 200", ing.t.slice(0, 200));
  ok(ing.j?.auctions === 5 && ing.j?.shops === 2 && ing.j?.market === 8, "Zählung auctions/shops/market", JSON.stringify(ing.j));
  ok(ing.j?.views?.leaderboards >= 3 && ing.j?.players_stats === 2, "Views: Leaderboards + Player-Stats erkannt", JSON.stringify(ing.j));
  ok(ing.j?.market_history === 5, "v_market_history: 5 Punkte", JSON.stringify(ing.j));
  { // D1 write budget (08.11.): a resync with recomputed averages rewrites no closed hour (> 2 h old); the current hour still updates
    const before = sqlRows(`SELECT avg_price FROM mc_market_history WHERE item='diamond' AND hour_ts=${hr - 26 * H}`)[0]?.avg_price;
    const re = await req("/api/mc-ingest", { method: "POST", body: { v_market_history: [{ item: "diamond", ts: hr - 26 * H, price: 99, volume: 4 }, { item: "diamond", ts: hr, price: 12, volume: 1 }, { item: "diamond", ts: hr - 30 * H, price: 7, volume: 1 }] }, token: TOK });
    const r = (h) => sqlRows(`SELECT avg_price FROM mc_market_history WHERE item='diamond' AND hour_ts=${h}`)[0]?.avg_price;
    ok(re.s === 200 && r(hr - 26 * H) === before && r(hr) === 12 && r(hr - 30 * H) === 7, "Markt-Historie: abgeschlossene Stunde nicht neu geschrieben, aktuelle aktualisiert, fehlende eingefügt", `${before} ${r(hr - 26 * H)} ${r(hr)} ${r(hr - 30 * H)}`);
    sql(`DELETE FROM mc_market_history WHERE item='diamond' AND hour_ts IN (${hr}, ${hr - 30 * H})`);   // keep the fixture as before for the checks below
  }
  { // D1 write budget: the same push again rewrites nothing (snapshot, links, player stats, market keep their updated_at)
    const stamp = () => JSON.stringify([sqlRows("SELECT updated_at FROM mc_snapshot"), sqlRows("SELECT discord_id, updated_at FROM mc_links ORDER BY discord_id"), sqlRows("SELECT mc_uuid, updated_at FROM mc_player_stats ORDER BY mc_uuid"), sqlRows("SELECT item, updated_at FROM mc_market ORDER BY item")]);
    const s0 = stamp(); await new Promise((r) => setTimeout(r, 20));
    const again = await req("/api/mc-ingest", { method: "POST", body: payload, token: TOK });
    ok(again.s === 200 && stamp() === s0, "Gleicher Push noch einmal: nichts neu geschrieben (updated_at unverändert)", again.s);
  }  { // Gatekeeper #126: the heartbeat is per part — a servers push that changes every time must not keep an unchanged
    // leaderboards push from refreshing leaderboards_at (readers drop a part whose *_at is older than 5 min)
    const lbAt = () => Number(sqlRows("SELECT json_extract(data, '$.leaderboards_at') AS t FROM mc_snapshot")[0]?.t);
    const old = Date.now() - 400000;
    sql(`UPDATE mc_snapshot SET data = json_set(data, '$.leaderboards_at', ${old})`);
    await req("/api/mc-ingest", { method: "POST", body: { servers: { survival: { online: true, players: 3 } } }, token: TOK });   // servers change → row updated_at is fresh
    const lb = await req("/api/mc-ingest", { method: "POST", body: { v_leaderboards: payload.v_leaderboards }, token: TOK });        // leaderboards unchanged
    ok(lb.s === 200 && lbAt() > old + 300000, "Snapshot-Heartbeat je Teil: unveränderte Bestenliste frischt leaderboards_at auf, obwohl servers frisch ist", `${lb.s} ${lbAt() - old}`);
    const t1 = lbAt(); await req("/api/mc-ingest", { method: "POST", body: { v_leaderboards: payload.v_leaderboards }, token: TOK });
    ok(lbAt() === t1, "…und innerhalb des Heartbeats schreibt derselbe Push nichts");
  }


  console.log("2) Markt");
  const m = (await req("/api/mc-market")).j, by = Object.fromEntries(m.items.map((x) => [x.item, x]));
  ok(by.elytra.buy_locked === 1 && by.netherite_block.buy_locked === 1, "locked/buy_price 0 → buy_locked");
  ok(by.beacon.sell_locked === 1 && by.beacon.buy_locked === 0, "sell_enabled:false → sell_locked");
  ok(by.dragon_egg && by.dragon_egg.buy_locked === 1 && by.dragon_egg.sell_locked === 1, "beide Preise null → trotzdem übernommen, gesperrt");
  ok(by.diamond.hist_pct === 1 && Math.abs(by.diamond.change_24h_pct - 10) < 0.01, "%-Änderung aus Historie (10 → 11 = +10 %)", JSON.stringify(by.diamond));
  ok(!by.dirt.hist_pct && !by.dirt.has_hist, "ohne Historie: kein hist_pct (UI zeigt —)");
  ok(m.price_reset_at === RESET, "price_reset_at aus PRICE_RESET_AT", m.price_reset_at);
  ok(by.copper_ingot.hist_pct === 1 && Math.abs(by.copper_ingot.change_24h_pct - 20) < 0.01, "Preis-Reset: % nur ab Stichtag (2 → 2,4 = +20 %, kein −98 %-Crash)", JSON.stringify(by.copper_ingot));
  ok(m.spark.copper_ingot?.length === 3 && m.spark_reset?.copper_ingot === 1, "Preis-Reset: Sparkline behält alte Punkte + Reset-Index", JSON.stringify([m.spark.copper_ingot, m.spark_reset]));
  ok(!m.spark_reset?.diamond, "Diamant: kein Reset-Marker (alle Punkte nach Stichtag)");
  const mc = (await req("/api/mc-market/copper_ingot")).j; ok(mc.history.length === 3 && mc.price_reset_at === RESET && mc.item.change_24h_pct === 20, "Item-API: volle Historie + Reset-Zeit", JSON.stringify(mc).slice(0, 300));
  // Ingest-Feld price_reset_at hat Vorrang vor env; null löscht wieder
  const R2 = new Date((HR0 - 2 * H) * 1000).toISOString();
  const ir = await req("/api/mc-ingest", { method: "POST", body: { price_reset_at: R2 }, token: TOK }); ok(ir.s === 200 && ir.j.price_reset_at === R2 && sqlRows("SELECT value FROM mc_meta WHERE key='price_reset_at'")[0]?.value === R2, "Ingest price_reset_at → mc_meta gespeichert", ir.t);
  const m2 = (await req("/api/mc-market")).j, cu2 = m2.items.find((x) => x.item === "copper_ingot");
  ok(m2.price_reset_at === R2 && m2.spark_reset.copper_ingot === 2 && cu2.reset_new === 1 && cu2.change_24h_pct === 0 && !cu2.hist_pct, "Ingest-Reset vor env: <24h nach Reset keine %-Änderung ('neu')", JSON.stringify([m2.price_reset_at, m2.spark_reset, cu2]));
  ok((await req("/api/mc-ingest", { method: "POST", body: { price_reset_at: "kaputt" }, token: TOK })).j.price_reset_at === "invalid" && (await req("/api/mc-market")).j.price_reset_at === R2, "ungültiges price_reset_at wird ignoriert");
  ok((await req("/api/mc-ingest", { method: "POST", body: { price_reset_at: null }, token: TOK })).j.price_reset_at === null && (await req("/api/mc-market")).j.price_reset_at === RESET, "price_reset_at: null → zurück auf env PRICE_RESET_AT");
  const mi = (await req("/api/mc-market/diamond")).j; ok(mi.history.length === 2 && mi.item.hist_pct === 1, "Item-API: Historie + hist_pct");


  console.log("3) Bestenlisten + Stats");
  const lb = (await req("/api/mc-leaderboards")).j;
  const cp = lb.total?.lists?.money; ok(cp?.[0]?.name === "Nils" && cp[1].name === "Seller", "cp→money, nach rank, Namen aus mc_links", JSON.stringify(lb.total?.lists));
  ok(cp?.length === 2, "unbekannte UUID ohne Namen wird übersprungen");
  ok(lb.total.lists.playtime?.[0]?.name === "Seller", "stat/name-Spalten akzeptiert");
  ok(lb.weekly?.lists?.kills?.[0]?.value === 5, "period weekly → Wochenliste", JSON.stringify(lb.weekly));
  const ps = sqlRows("SELECT mc_uuid, stats, details FROM mc_player_stats ORDER BY mc_uuid");
  const p1 = ps.find((r) => r.mc_uuid === U1), p2 = ps.find((r) => r.mc_uuid === U2);
  ok(p1 && JSON.parse(p1.stats).cp === 900 && JSON.parse(p1.details || "{}").mined?.stone === 120, "Player-Stats breit + mined-JSON → details", p1 && p1.stats + " " + p1.details);
  ok(p2 && JSON.parse(p2.stats).deaths === 1, "Player-Stats lang (stat/value)", p2 && p2.stats);

  console.log("4) Auktionen + Gebote");
  const au = (await req("/api/mc-auctions")).j.auctions, A = Object.fromEntries(au.map((x) => [x.id, x]));
  ok(A.a1.min_next === 5000, "keine Gebote, min_next_bid null → min_price", A.a1.min_next);
  ok(A.a2.min_next === 21500, "min_next_bid gesetzt → genutzt");
  ok(A.a3.min_next === 21000, "Gebote, min_next_bid null → höchstes + max(100, 5 %)", A.a3.min_next);
  ok(A.a5.status === "ended" && A.a1.seller_name === "Seller" && A.a1.amount === 16, "Status sold→ended, Name aus mc_links, menge");
  ok(A.a1.created_at === Math.floor(now / 1000) * 1000, "created_at Sekunden → ms");
  const d2 = (await req("/api/mc-auctions/a2")).j.auction; ok(d2.bids.length === 2 && d2.bids[0].name === "Seller" && d2.bids[1].name === "99999999…", "Gebotsverlauf mit Namen / Kurz-UUID", JSON.stringify(d2.bids));
  ok((await req("/api/mc-bid", { method: "POST", body: { auction_id: "a1", amount: 5000 }, origin: O })).s === 401, "Gebot ohne Session → 401");
  ok((await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a1", amount: 5000 }, cookie: c1, origin: "https://evil.example" })).s === 403, "falscher Origin → 403");
  ok((await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a1", amount: 5000 }, cookie: c1 })).s === 403, "kein Origin → 403");
  // Nils, 06.11.: Turnstile is required for every web buy and bid, like bank_buy (audit #88).
  ok((await req("/api/mc-bid", { method: "POST", body: { auction_id: "a1", amount: 5000 }, cookie: c1, origin: O })).s === 403, "Gebot ohne Turnstile-Token → 403");
  ok((await req("/api/mc-shop-order", { method: "POST", body: { listing_id: "L1", qty: 1 }, cookie: c1, origin: O })).s === 403, "Shop-Kauf ohne Turnstile-Token → 403");
  ok((await req("/api/mc-bid", { method: "POST", token: TOK, body: { discord_id: D2, auction_id: "a4", amount: 1 } })).s !== 403, "Bot-Gebot braucht keinen Turnstile-Token (Ingest-Token)");
  let r = await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a1", amount: 4999 }, cookie: c1, origin: O }); ok(r.s === 409 && r.j.min_next === 5000, "unter min_price → 409");
  r = await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a1", amount: 5000, bidder_uuid: U2 }, cookie: c1, origin: O }); ok(r.s === 202, "Gebot = min_price → 202", r.t);
  const bidId = r.j?.request_id;
  ok(sqlRows(`SELECT bidder_uuid FROM mc_bids_pending WHERE id='${bidId}'`)[0]?.bidder_uuid === U1, "bidder_uuid serverseitig aus mc_links (Client-UUID ignoriert)");
  r = await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a1", amount: 5000 }, cookie: c1, origin: O }); ok(r.s === 409 && r.j.min_next === 5001, "eigenes offenes Gebot hebt Minimum");
  ok((await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a2", amount: 21499 }, cookie: c1, origin: O })).s === 409, "a2 21499 < min_next_bid → 409");
  ok((await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a2", amount: 21500 }, cookie: c1, origin: O })).s === 202, "a2 21500 → 202");
  ok((await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a3", amount: 20999 }, cookie: c1, origin: O })).s === 409, "a3 20999 → 409");
  ok((await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a4", amount: 500 }, cookie: c1, origin: O })).s === 403, "eigene Auktion → 403");
  ok((await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a5", amount: 500 }, cookie: c1, origin: O })).s === 409, "beendete Auktion → 409");
  ok((await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a1", amount: 50.5 }, cookie: c1, origin: O })).s === 400, "Kommabetrag → 400");

  console.log("5) Shop-Bestellungen");
  ok((await req("/api/mc-shop-order", { method: "POST", body: { turnstile: TS_OK, listing_id: "L1", qty: 11 }, cookie: c1, origin: O })).s === 409, "Menge > Lager → 409");
  ok((await req("/api/mc-shop-order", { method: "POST", body: { turnstile: TS_OK, listing_id: "L2", qty: 1 }, cookie: c1, origin: O })).s === 404, "Angebot mit Preis null wird verworfen → 404");
  ok((await req("/api/mc-shop-order", { method: "POST", body: { turnstile: TS_OK, listing_id: "L3", qty: 1 }, cookie: c1, origin: O })).s === 403, "eigener Shop → 403");
  r = await req("/api/mc-shop-order", { method: "POST", body: { turnstile: TS_OK, listing_id: "L1", qty: 2 }, cookie: c1, origin: O }); ok(r.s === 202 && r.j.total === 3000, "Bestellung per listing_id → 202, total 3000", r.t);
  const ordId = r.j?.request_id;
  { const row = sqlRows(`SELECT type, shop_id, listing_id FROM mc_shop_orders_pending WHERE id='${ordId}'`)[0]; ok(row && row.type === "shop" && row.shop_id === "s1" && row.listing_id === "L1" && /^[0-9a-f-]{36}$/.test(ordId), "Shop-Order unverändert: type shop, shop_id/listing_id gesetzt, request_id serverseitig", JSON.stringify(row)); }
  { const pz = (await req("/api/mc-shop-orders/pending", { token: TOK })).j.items.find((x) => x.request_id === ordId || x.id === ordId); ok(pz && pz.type === "shop" && pz.shop_id === "s1", "Shop-Order in /pending wie bisher (+type)", JSON.stringify(pz)); }
  r = await req("/api/mc-shop-order", { method: "POST", body: { turnstile: TS_OK, shop_id: "s1", item: "diamond", qty: 1 }, cookie: c1, origin: O }); ok(r.s === 202, "Legacy shop_id+item → 202 (4. Aktion)");
  r = await req("/api/mc-bid", { method: "POST", body: { turnstile: TS_OK, auction_id: "a3", amount: 21000 }, cookie: c1, origin: O }); ok(r.s === 202, "a3 21000 → 202 (5. Aktion)", r.t);
  r = await req("/api/mc-shop-order", { method: "POST", body: { turnstile: TS_OK, listing_id: "L1", qty: 1 }, cookie: c1, origin: O }); ok(r.s === 429, "6. Aktion in 1 min → 429 Rate-Limit", r.s);
  r = await req("/api/mc-shop-order", { method: "POST", body: { turnstile: TS_OK, listing_id: "L1", qty: 1 }, cookie: c2, origin: O, ip: "10.0.0.1" }); ok(r.s === 403, "anderer User, eigener Shop → 403 (nicht vom Limit des ersten Users betroffen)", r.s);

  console.log("6) Bot: pending + ack");
  ok((await req("/api/mc-bids/pending")).s === 401, "pending ohne Token → 401");
  const pb = (await req("/api/mc-bids/pending", { token: TOK })).j; ok(pb.items.length === 3 && pb.items.every((x) => x.idem_key && x.bidder_uuid === U1), "3 offene Gebote mit idem_key", JSON.stringify(pb.items));
  const po = (await req("/api/mc-shop-orders/pending", { token: TOK })).j; ok(po.items.length === 2 && po.items[0].listing_id === "L1" && po.items[0].max_unit_price_cent === 1500 && po.items[0].uuid === U1, "Bestellungen mit listing_id/uuid/max_unit_price_cent", JSON.stringify(po.items[0]));
  const other = pb.items.find((x) => x.auction_id === "a2").id, third = pb.items.find((x) => x.auction_id === "a3").id;
  r = await req("/api/mc-bids/ack", { method: "POST", token: TOK, body: { acks: [{ id: bidId, status: "accepted" }, { id: other, status: "rejected", reason: "OUTBID" }, { id: third, status: "accepted" }, { id: "x", status: "bogus" }] } }); ok(r.j?.updated === 3, "Gebote ack OK/ERR (ungültige ignoriert)", r.t);
  r = await req("/api/mc-shop-orders/ack", { method: "POST", token: TOK, body: { acks: [{ id: ordId, status: "rejected", reason: "PRICE_CHANGED" }] } }); ok(r.j?.updated === 1, "Bestellung ack ERR");
  r = await req("/api/mc-bids/ack", { method: "POST", token: TOK, body: { acks: [{ id: bidId, status: "rejected" }] } }); ok(r.j?.updated === 0, "doppeltes ack ändert nichts");
  ok((await req("/api/mc-bids/pending", { token: TOK })).j.items.length === 0, "nach ack keine offenen Gebote");
  console.log("6c) Abholungen");
  ok((await req("/api/mc-abholungen")).j.logged_in === false, "Abholungen ohne Login → logged_in false");
  let ab = (await req("/api/mc-abholungen", { cookie: c1 })).j;
  ok(ab.linked && ab.orders.length === 2 && ab.orders.some((o) => o.status === "rejected" && o.stage === "failed"), "Abholungen: Bestellungen mit Stufen", JSON.stringify(ab.orders));
  ok(ab.pickup.length === 2 && ab.pickup[0].item === "diamond" && ab.pickup[0].count === 2 && ab.pickup[1].item === "bread", "Abholfach flexibel gemappt", JSON.stringify(ab.pickup));
  const openO = ab.orders.find((o) => o.stage === "pending").id;
  r = await req("/api/mc-shop-orders/ack", { method: "POST", token: TOK, body: { acks: [{ id: openO, status: "ready" }] } }); ok(r.j?.updated === 1, "ack 'ready' → abholbereit");
  ok((await req("/api/mc-abholungen", { cookie: c1 })).j.orders.find((o) => o.id === openO).stage === "ready", "Stufe ready");
  r = await req("/api/mc-shop-orders/ack", { method: "POST", token: TOK, body: { acks: [{ id: openO, status: "collected" }] } }); ok(r.j?.updated === 1, "ack 'collected'");
  r = await req("/api/mc-shop-orders/ack", { method: "POST", token: TOK, body: { acks: [{ id: openO, status: "ready" }] } }); ok(r.j?.updated === 0, "abgeholt ist final");
  r = await req("/api/mc-shop-orders/ack", { method: "POST", token: TOK, body: { acks: [{ id: openO, status: "accepted" }] } }); ok(r.j?.updated === 0, "accepted nur aus pending");
  const pf = (await req("/api/profile", { cookie: c1 })).j.minecraft?.stats?.inventory || [];
  ok(pf.length === 3 && pf[0].item === "diamond_sword" && pf[1].item === "oak_log" && pf[1].count === 32 && pf[1].slot === 9, "Inventar flexibel normalisiert (id/type/amount/qty, air raus)", JSON.stringify(pf));
  ok((await req("/profile", { cookie: c1 })).t.includes("/mc/inventory.js"), "Profil lädt Inventar-Renderer");
  const invHtml = renderInventoryCard(pf);
  ok((invHtml.match(/class="ivs/g) || []).length >= 41 && invHtml.includes("iv-pane") && invHtml.includes("iv-arm"), "Inventar-HTML: volles Layout (41+ Slots)", invHtml.slice(0, 120));
  const legacy = normInv([{ item: "bread", count: 5 }, { item: "diamond", count: 1 }]);
  ok(inventorySlotMap(legacy)[0]?.item === "bread" && inventorySlotMap(legacy)[1]?.item === "diamond", "Legacy-Inventar ohne slot → Hotbar 0,1", JSON.stringify(legacy));
  const mixed = normInv([{ item: "bread", slot: 0 }, { item: "diamond", count: 1 }, { item: "oak_log", slot: 9 }]);
  const mm = inventorySlotMap(mixed);
  ok(mm[0]?.item === "bread" && mm[1]?.item === "diamond" && mm[9]?.item === "oak_log", "Gemischtes Inventar: slotted zuerst, Rest in freie Slots", JSON.stringify(mm));
  const mainProf = await req("/profile", { cookie: c1, testHost: "nwebnotfound.dev" });
  ok(mainProf.s === 200 && mainProf.t.includes('data-app="profile"') && mainProf.t.includes('class="tagst p3-tag"') && mainProf.h.get("x-robots-tag") === "noindex" && /private/.test(mainProf.h.get("cache-control") || ""), "Hauptdomain-Profil (privat): Profil-Fenster mit Namensschild, noindex, private no-store");
  ok(!/inventory\.js|pbal|Kontostand|Inventar/.test(mainProf.t) && mainProf.t.includes("https://mc.nwebnotfound.dev/profile"), "Hauptdomain-Profil: keine Minecraft-Stats/Inventar, nur Textlink zum MC-Profil");
  ok(!mainProf.t.includes("bearbeiten") && !/seit \d+\. \w+ \d{4} da/.test(mainProf.t), "Profil: kein totes bearbeiten-Link, kein Sitzungsdatum als Mitglied-seit");
  { const anon = await req("/profile", { testHost: "nwebnotfound.dev" }); ok(anon.s === 200 && anon.t.includes('data-app="profile"') && !anon.t.includes('class="tagst"') && anon.t.includes("/auth/discord/login?next=") && /private/.test(anon.h.get("cache-control") || ""), "Profil ohne Login: Fenster ohne Daten, Discord-Login-Link, private"); }
  { const noOrigin = await req("/api/profile/delete", { method: "POST", cookie: c2, testHost: "nwebnotfound.dev", body: {} }); const anonDel = await req("/api/profile/delete", { method: "POST", testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: {} });
    ok(noOrigin.s === 403 && anonDel.s === 401, "Profil löschen: ohne Origin 403, ohne Login 401"); }
  { const DD = "999000111222333444"; sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('sdel','${DD}','deleter','Deleter',datetime('now','+1 day'))`); sql(`INSERT INTO entries (name, message, discord_id) VALUES ('Deleter','zum-loeschen-e2e','${DD}')`);
    const cd = await cookieFor("sdel"); const pg = await req("/profile", { cookie: cd, testHost: "nwebnotfound.dev" });
    ok(pg.s === 200 && pg.t.includes("zum-loeschen-e2e") && pg.t.includes("<b>1</b>Gruß"), "Profil zeigt eigenen Gästebucheintrag und Zähler");
    const noConfirm = await req("/api/profile/delete", { method: "POST", cookie: cd, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: {} });
    const stillThere = await req("/api/profile", { cookie: cd, testHost: "nwebnotfound.dev" });
    ok(noConfirm.s === 400 && stillThere.j?.user?.id === DD, "Profil löschen: ohne ausdrückliche Bestätigung 400, nichts gelöscht");
    // profile v3 (migration 0018): game runs, badges, settings, merge, export — then the delete removes them too
    { const P = (path, body, o = {}) => req(path, { method: "POST", cookie: cd, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body, ...o });
      const five = []; for (const g of [3, 2, 4, 1, 5]) five.push(await P("/api/profile/games/run", { game: "five", variant: "de", won: true, guesses: g }));
      const lost = await P("/api/profile/games/run", { game: "five", variant: "de", won: false });
      const mine = await P("/api/profile/games/run", { game: "mines", variant: "9x9", won: true, time_s: 95 }), mine2 = await P("/api/profile/games/run", { game: "mines", variant: "9x9", won: true, time_s: 120 });
      const bad = await P("/api/profile/games/run", { game: "five", variant: "fr", won: true }), noOrigin = await P("/api/profile/games/run", { game: "five", variant: "de", won: true, guesses: 1 }, { origin: null }), anon = await req("/api/profile/games/run", { method: "POST", testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: { game: "five", variant: "de", won: true, guesses: 1 } });
      const score = (cookie) => req("/api/profile/games/five", { cookie, testHost: "nwebnotfound.dev" });
      const stale = await P("/api/profile/games/run", { game: "five", variant: "de", won: true, player: D2, guesses: 4 });
      const runs = await score(cd), personal = runs.j?.games?.["five:de"];
      ok(stale.s === 409 && runs.s === 200 && runs.j.user.id === DD && personal?.played === 6 && personal.won === 5 &&
        personal.streak === 0 && personal.best_streak === 5 && personal.dist.join() === "1,1,1,1,1,0" &&
        Object.keys(runs.j.games).length === 1 && runs.h.get("cache-control")?.includes("no-store"),
        "Five restores the signed-in score without accepting a game played on a different account");
      ok((await score()).s === 401 && (await score(c2)).j?.user?.id === D2 &&
        (await P("/api/profile/games/five", {})).s === 405, "Five stats require a session and stay within the current account");
      const st = sqlRows(`SELECT game, variant, played, won, best, streak, best_streak, dist FROM game_stats WHERE discord_id='${DD}' ORDER BY game`);
      const bd = sqlRows(`SELECT badge FROM user_badges WHERE discord_id='${DD}' ORDER BY badge`).map((r) => r.badge);
      ok(five.every((r) => r.s === 200) && lost.s === 200 && mine.s === 200 && st.length === 2 && st[0].game === "five" && st[0].played === 6 && st[0].won === 5 && st[0].streak === 0 && st[0].best_streak === 5 && st[0].dist === "[1,1,1,1,1,0]"
        && st[1].best === 95 && st[1].played === 2 && mine2.j?.stats?.best === 95, "Profil v3: Spielrunden zählen (Fünf-Serie, Verteilung, Pixelminen-Bestzeit)", JSON.stringify(st));
      ok(bd.filter((b) => b !== "gruss").join(",") === "fuenf5,minen,wordsmith" &&
        JSON.stringify(five[4].j?.badges) === '["fuenf5"]' && [mine, mine2].every((r) => JSON.stringify(r.j?.badges) === '["minen"]'),
      "Profil v3: Wortschmied sowie bestehende Fünf- und Pixelminen-Abzeichen", bd.join(","));
      ok(JSON.stringify(five[0].j?.unlocked) === '["wordsmith"]' && five.slice(1, 4).every((r) => !r.j?.unlocked) && !lost.j?.unlocked &&
        JSON.stringify(five[4].j?.unlocked) === '["fuenf5"]' && JSON.stringify(mine.j?.unlocked) === '["minen"]' && !mine2.j?.unlocked,
        "Nur der erste Sieg, die erste Fünfer-Serie und der erste Pixelminen-Sieg melden jeweils ihr eigenes Abzeichen");
      ok(bad.s === 400 && noOrigin.s === 403 && anon.s === 401, "Profil v3: falsche Runde 400, ohne Origin 403, ohne Login 401", `${bad.s} ${noOrigin.s} ${anon.s}`);
      const pr = await P("/api/profile/prefs", { theme: "night", sound: false, lang: "xx" }), pr2 = await P("/api/profile/prefs", { reduced_motion: true });
      ok(pr.s === 200 && pr2.j?.prefs?.theme === "night" && pr2.j?.prefs?.sound === 0 && pr2.j?.prefs?.reduced_motion === 1 && pr2.j?.prefs?.lang === null, "Profil v3: Einstellungen gespeichert, ungültige Werte ignoriert, Teil-Updates behalten den Rest", JSON.stringify(pr2.j));
      const meP = await req("/api/me", { cookie: cd, testHost: "nwebnotfound.dev" });
      ok(meP.j?.user?.prefs?.theme === "night", "Profil v3: /api/me liefert die gespeicherten Einstellungen (Server gewinnt beim Laden)");
      // cross-device sync (migration 0032): write, read with /api/me?sync=1, conflict, limits, owner guard
      const SY = (ns, rev, j, o = {}) => P("/api/profile/sync", { ns, rev, json: j }, o);
      const sy1 = await SY("badges", 0, { b: { manager: 1700000000000, wordsmith: -1 }, p: { fuenf5: 3 }, s: 5 });
      const syMe = await req("/api/me?sync=1", { cookie: cd, testHost: "nwebnotfound.dev" }), syPlain = await req("/api/me", { cookie: cd, testHost: "nwebnotfound.dev" });
      ok(sy1.s === 200 && sy1.j?.rev === 1 && syMe.j?.sync?.badges?.rev === 1 && syMe.j.sync.badges.json?.s === 5 && syMe.j.sync.badges.json.b?.manager === 1700000000000 && syMe.j.sync.badges.json.p?.fuenf5 === 3,
        "Sync: Abzeichen gespeichert, /api/me?sync=1 liefert sie mit Revision", JSON.stringify(syMe.j?.sync));
      ok(syPlain.j && !("sync" in syPlain.j) && syPlain.j.user?.prefs?.theme === "night" && (await req("/api/me?sync=1", { testHost: "nwebnotfound.dev" })).j?.user === null && !("sync" in ((await req("/api/me?sync=1", { testHost: "nwebnotfound.dev" })).j || {})),
        "Sync: ohne ?sync=1 und ohne Login kommt nichts Zusätzliches zurück");
      ok(JSON.stringify((await req("/api/me?sync=1", { cookie: c2, testHost: "nwebnotfound.dev" })).j?.sync) === "{}", "Sync: ein anderes Konto sieht nichts davon");
      const syStale = await SY("badges", 0, { b: { spin: 5 } }), syBad = await SY("badges", 1, { b: { spin: 5 } }), syFresh = await SY("badges", 2, { b: { manager: 1700000000000, wordsmith: -1, spin: 5 }, p: { fuenf5: 3 }, s: 5 });
      ok(syStale.s === 409 && syStale.j?.rev === 1 && syStale.j?.json?.s === 5 && syBad.s === 200 && syBad.j?.rev === 2 && syFresh.s === 200 && syFresh.j?.rev === 3,
        "Sync: veraltete Revision 409 mit dem aktuellen Stand, sonst Revision +1", JSON.stringify([syStale.s, syBad.j, syFresh.j]));
      const syAgain = await SY("badges", 3, { s: 5, p: { fuenf5: 3 }, b: { spin: 5, wordsmith: -1, manager: 1700000000000 } });
      ok(syAgain.s === 200 && syAgain.j?.rev === 3 && syAgain.j?.unchanged === true && sqlRows(`SELECT rev FROM user_sync WHERE discord_id='${DD}' AND ns='badges'`)[0].rev === 3,
        "Sync: unveränderter Inhalt schreibt nichts (gleiche Revision)");
      const big = { c: Object.fromEntries(Array.from({ length: 150 }, (_, i) => ["s:post-" + i, ["T".repeat(60), 1 + i]])) };
      const syBig = await SY("chirp", 0, big), syTop = await P("/api/profile/sync", "x".repeat(40000));
      const rejects = [await SY("badges", 3, { b: { hax: 1 } }), await SY("badges", 3, { x: 1 }), await SY("nope", 0, {}), await SY("desk", 0, { c: { w: ["mars", 1] } }), await SY("chirp", 0, { c: { "s:a b": ["x", 1] } }), await SY("badges", -1, {}), await SY("badges", "3", {}), await P("/api/profile/sync", { ns: "badges", rev: 3 })];
      ok(syBig.s === 413 && syTop.s === 413 && rejects.every((r) => r.s === 400) && sqlRows(`SELECT ns FROM user_sync WHERE discord_id='${DD}'`).length === 1,
        "Sync: über 8 KB 413, unbekannte Schlüssel, Namensräume oder Werte 400, nichts gespeichert", JSON.stringify([syBig.s, syTop.s, rejects.map((r) => r.s)]));
      const syChirp = await SY("chirp", 0, { c: { "f:blog": ["blog-1", 10], "s:blog-a": ["Titel", 20], "s:gb-3": [null, 5] } }), syDesk = await SY("desk", 0, { c: { w: ["studio", 7] } });
      const syAll = await req("/api/me?sync=1", { cookie: cd, testHost: "nwebnotfound.dev" });
      ok(syChirp.s === 200 && syDesk.s === 200 && Object.keys(syAll.j?.sync || {}).sort().join() === "badges,chirp,desk" && syAll.j.sync.chirp.json.c["s:blog-a"][0] === "Titel" && syAll.j.sync.desk.json.c.w[0] === "studio",
        "Sync: Chirp (Folgen, Gemerktes, gelöscht) und Hintergrund gespeichert und gelesen");
      const syForeign = await SY("desk", 1, { c: { w: ["solid", 9] } }, { origin: "https://evil.example" }), syNone = await SY("desk", 1, { c: { w: ["solid", 9] } }, { origin: null });
      const syAnon = await req("/api/profile/sync", { method: "POST", testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: { ns: "desk", rev: 0, json: { c: {} } } }), syGet = await req("/api/profile/sync", { cookie: cd, testHost: "nwebnotfound.dev" });
      ok(syForeign.s === 403 && syNone.s === 403 && syAnon.s === 401 && syGet.s === 405 && sqlRows(`SELECT rev FROM user_sync WHERE discord_id='${DD}' AND ns='desk'`)[0].rev === 1,
        "Sync: fremde Herkunft 403, ohne Origin 403, ohne Login 401, GET 405, Stand unverändert", `${syForeign.s} ${syNone.s} ${syAnon.s} ${syGet.s}`);
      // The Worker can ship before migration 0032: without the table both routes answer calmly (no 500, no unhandled error), the data export still works.
      sql("ALTER TABLE user_sync RENAME TO user_sync_held");
      let syGone, syGoneMe, syGoneEx;
      try { syGone = await SY("desk", 0, { c: { w: ["solid", 9] } }); syGoneMe = await req("/api/me?sync=1", { cookie: cd, testHost: "nwebnotfound.dev" }); syGoneEx = await req("/api/profile/export", { cookie: cd, testHost: "nwebnotfound.dev" }); }
      finally { sql("ALTER TABLE user_sync_held RENAME TO user_sync"); }
      ok(syGone.s === 200 && syGone.j?.ok === false && syGone.j?.unavailable === true && syGoneMe.s === 200 && syGoneMe.j?.user?.id === DD && JSON.stringify(syGoneMe.j?.sync) === '{"off":true}' && syGoneEx.s === 200,
        "Sync: ohne Tabelle (Worker vor Migration 0032) 200 unavailable, /api/me?sync=1 meldet off, Export läuft", JSON.stringify([syGone.s, syGone.j, syGoneMe.j?.sync, syGoneEx.s]));
      const mg = await P("/api/profile/games/merge", { stats: { mines: { played: 3, won: 1, best: 80 }, five: { played: 2, won: 2, best: 7 } } });
      const st2 = sqlRows(`SELECT game, played, best, best_streak FROM game_stats WHERE discord_id='${DD}' ORDER BY game`);
      ok(mg.s === 200 && st2[0].played === 8 && st2[0].best_streak === 7 && st2[1].played === 5 && st2[1].best === 80, "Profil v3: lokale Werte zusammenführen (Summe gespielt, bester Wert)", JSON.stringify(st2));
      const mgAgain = await P("/api/profile/games/merge", { stats: { mines: { played: 3, won: 1, best: 80 }, five: { played: 2, won: 9, best: 7 } } });
      const st3 = sqlRows(`SELECT game, played, won, best, best_streak FROM game_stats WHERE discord_id='${DD}' ORDER BY game`);
      ok(mgAgain.s === 409 && JSON.stringify(st3.map(({ game, played, best, best_streak }) => ({ game, played, best, best_streak }))) === JSON.stringify(st2) && st3.every((r) => r.won <= r.played), "Profil v3: zweites Zusammenführen (Wiederholung) 409, nichts doppelt gezählt, gewonnen ≤ gespielt", `${mgAgain.s} ${JSON.stringify(st3)}`);
      const meB = await req("/api/profile", { cookie: cd, testHost: "nwebnotfound.dev" });
      ok(!JSON.stringify(meB.j).includes("_merged"), "Profil v3: interne Markierung erscheint nicht als Abzeichen");
      const ex = await req("/api/profile/export", { cookie: cd, testHost: "nwebnotfound.dev" });
      ok(ex.s === 200 && /attachment/.test(ex.h.get("content-disposition") || "") && ex.j?.games?.length === 2 && ex.j?.prefs?.theme === "night" && ex.j?.sync?.length === 3 && ex.j.sync.find((s) => s.ns === "badges")?.json?.s === 5 && !ex.t.includes("sdel") && !ex.t.includes("_merged") && ex.j?.guestbook?.[0]?.message === "zum-loeschen-e2e", "Profil v3: Export als JSON-Download, ohne Sitzungs-ID", ex.t.slice(0, 160));
      // unfinished game rounds (namespace "games"): a valid round is stored canonically, a malformed one is refused
      const gF = { w: "0a1b2c3d4e", v: "en", n: 7, g: ["TRAIN"] }, syG = await SY("games", 0, { c: { five: [gF, 5], mines: [null, 4] } });
      const syGBad = [await SY("games", 1, { c: { five: [{ ...gF, w: "CLOUD" }, 6] } }), await SY("games", 1, { c: { chess: [null, 1] } }), await SY("games", 1, { c: { mines: [{ v: "9x9", n: 1, s: 5, b: "x" }, 1] } })];
      const syGMe = await req("/api/me?sync=1", { cookie: cd, testHost: "nwebnotfound.dev" });
      ok(syG.s === 200 && syG.j?.rev === 1 && syGMe.j?.sync?.games?.json?.c?.five?.[0]?.g?.[0] === "TRAIN" && syGMe.j.sync.games.json.c.mines?.[0] === null && syGBad.every((r) => r.s === 400) && sqlRows(`SELECT rev FROM user_sync WHERE discord_id='${DD}' AND ns='games'`)[0].rev === 1,
        "Sync: offene Spielrunden (games) gespeichert und gelesen, fehlerhafte Runden 400", JSON.stringify([syG.s, syGBad.map((r) => r.s)]));
      const win = await req("/profile", { testHost: "nwebnotfound.dev", os: true, cookie: cd + "; nnf_os=1" });
      ok(win.t.includes('data-p3') && win.t.includes('<span class="p3-stat"><b>1</b>Gruß</span>') && win.t.includes("Minenräumer") && win.t.includes('data-pf-delete') && win.t.includes('href="/api/profile/export"'), "Profil v3: Fenster mit Kennzahlen, Abzeichen, Export und Löschen", win.s);
      ok(sqlRows(`SELECT badge FROM user_badges WHERE discord_id='${DD}' AND badge='gruss'`).length === 1, "Profil v3: Erster Gruß beim Öffnen nachgetragen (Eintrag von vor v3)");
      // Fünf word of the day (T-101, migration 0036): no answer in GET, a server-graded guess, opt-in, export without the stop token, stop page
      const H5 = { cookie: cd, testHost: "nwebnotfound.dev" }, P5 = { ...H5, method: "POST", origin: "https://nwebnotfound.dev" };
      const fd = await req("/api/five/daily", H5);
      const fg = await req("/api/five/daily/guess", { ...P5, body: { lang: "de", day: fd.j?.day, guess: "SONNE" } });
      const fgBad = await req("/api/five/daily/guess", { ...P5, body: { lang: "de", day: fd.j?.day, guess: "QQQQQ" } });
      const fgGuest = await req("/api/five/daily/guess", { testHost: "nwebnotfound.dev", method: "POST", origin: "https://nwebnotfound.dev", body: { lang: "en", day: fd.j?.day, guess: "CLOUD" } });
      const fr = await req("/api/five/remind", { ...P5, body: { on: true } });
      const fx = await req("/api/profile/export", H5);
      const tok = sqlRows(`SELECT stop FROM five_streak WHERE discord_id='${DD}'`)[0]?.stop || "";
      const fs1 = await req("/five/stop?t=" + tok, { testHost: "nwebnotfound.dev" }), fiveWin = await req("/five", { testHost: "nwebnotfound.dev", os: true });
      ok(fd.s === 200 && fd.j?.signed === true && fd.j?.state?.de === null && !("answer" in (fd.j?.state || {})) && fg.s === 200 && /^[tos]{5}$/.test(fg.j?.mark || "") && fg.j?.state?.guesses?.[0] === "SONNE"
        && fgBad.s === 422 && fgGuest.s === 200 && sqlRows(`SELECT COUNT(*) AS n FROM five_daily WHERE discord_id='${DD}'`)[0].n === 1 && fr.j?.remind === 1
        && ex.s === 200 && fx.j?.five_daily?.rounds?.length === 1 && tok.length >= 16 && !fx.t.includes(tok) && fs1.s === 200 && fs1.t.includes('method="post"') && !fs1.t.includes(DD)
        && fiveWin.s === 200 && fiveWin.t.includes('data-app="five"') && fiveWin.t.includes("Wort des Tages"),
        "Fünf: Wort des Tages (GET ohne Lösung, Server prüft, Gast zustandslos, Erinnerung, Export ohne Stopp-Token, Stopp-Seite, /five)", JSON.stringify([fd.s, fd.j?.signed, fg.s, fgBad.s, fgGuest.s, fr.s, fs1.s, fiveWin.s])); }
    const del = await req("/api/profile/delete", { method: "POST", cookie: cd, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: { confirm: "delete" } });
    const after = await req("/api/guestbook", { testHost: "nwebnotfound.dev" }); const me2 = await req("/api/profile", { cookie: cd, testHost: "nwebnotfound.dev" });
    ok(del.s === 200 && !JSON.stringify(after.j).includes("zum-loeschen-e2e") && me2.j?.user === null, "Profil löschen: Einträge und Sitzung entfernt");
    ok(["user_prefs", "game_stats", "user_badges", "user_sync", "five_daily", "five_streak"].every((t) => sqlRows(`SELECT COUNT(*) AS n FROM ${t} WHERE discord_id='${DD}'`)[0].n === 0), "Profil löschen: auch Einstellungen, Spiele, Abzeichen und der Gerätesync entfernt"); }
  {
    const DID = "999000111222335001", importedID = "999000111222335002";
    sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES
      ('sword','${DID}','wordsmith','Wordsmith',datetime('now','+1 day')),
      ('swordimport','${importedID}','wordimport','Word Import',datetime('now','+1 day'))`);
    const cookie = await cookieFor("sword"), importedCookie = await cookieFor("swordimport");
    const P = (path, body, session = cookie) => req(path, { method: "POST", cookie: session, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body });
    const five = (variant, won, guesses) => P("/api/profile/games/run", { game: "five", variant, won, guesses });
    const loss = await five("de", false, null);
    const malformed = await five("en", true, null);
    const stored = (id) => sqlRows(`SELECT earned_at FROM user_badges WHERE discord_id='${id}' AND badge='wordsmith'`);
    const ineligible = stored(DID).length === 0;
    const simultaneous = await Promise.all([five("de", true, 3), five("en", true, 2)]);
    const first = stored(DID);
    const again = await five("en", true, 2);
    ok(loss.s === 200 && malformed.s === 200 && ineligible &&
      simultaneous.every((r) => r.s === 200) && simultaneous.flatMap((r) => r.j?.unlocked || []).join(",") === "wordsmith" &&
      first.length === 1 && again.s === 200 && !again.j?.unlocked && JSON.stringify(stored(DID)) === JSON.stringify(first),
    "Wortschmied: parallele DE/EN-Siege und Wiederholung vergeben das Abzeichen nur einmal");

    const imported = await P("/api/profile/games/merge", { variant: "en", stats: { five: { played: 2, won: 1 } } }, importedCookie);
    const earned = stored(importedID);
    const reimported = await P("/api/profile/games/merge", { variant: "de", stats: { five: { played: 3, won: 3 } } }, importedCookie);
    const de = await req("/de/profile", { cookie: importedCookie, testHost: "nwebnotfound.dev" });
    const en = await req("/en/profile", { cookie: importedCookie, testHost: "nwebnotfound.dev" });
    ok(imported.s === 200 && !imported.j?.unlocked && earned.length === 1 && reimported.s === 409 &&
      JSON.stringify(stored(importedID)) === JSON.stringify(earned) && de.t.includes("Wortschmied") && en.t.includes("Wordsmith"),
    "Wortschmied: freiwilliger Gast-Import übernimmt einen Sieg ohne neue Benachrichtigung, DE/EN-Profil");
  }
  // Isolation: A can neither delete nor view B's data, even when B's id is supplied in body or query.
  { const DA = "999000111222333555", DB_ = "999000111222333666"; const TOK_B = "b-privat-e2e", TOK_A = "a-privat-e2e";
    sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('siA','${DA}','usera','User A',datetime('now','+1 day')),('siB','${DB_}','userb','User B',datetime('now','+1 day'))`);
    sql(`INSERT INTO entries (name, message, discord_id) VALUES ('User A','${TOK_A}','${DA}'),('User B','${TOK_B}','${DB_}')`);
    const cA = await cookieFor("siA"), cB = await cookieFor("siB");
    const viewA = await req("/api/profile?discord_id=" + DB_, { cookie: cA, testHost: "nwebnotfound.dev" });
    ok(viewA.j?.user?.id === DA && JSON.stringify(viewA.j).includes(TOK_A) && !JSON.stringify(viewA.j).includes(TOK_B) && !JSON.stringify(viewA.j).includes(DB_), "ansehen (/api/profile): nur die Daten des Sitzungsinhabers, ?discord_id wird ignoriert");
    const pageA = await req("/profile?discord_id=" + DB_, { cookie: cA, testHost: "nwebnotfound.dev" });
    { const at = pageA.t.indexOf('id="app-profile"'), nx = pageA.t.indexOf('<section class="app"', at + 1), sec = pageA.t.slice(at, nx < 0 ? undefined : nx);   // up to the next window: Chirp (guestbook tab) on the same page is public
      ok(pageA.s === 200 && sec.includes(TOK_A) && !sec.includes(TOK_B), "Profil-Fenster: nur eigene Einträge"); }
    const delA = await req("/api/profile/delete?discord_id=" + DB_, { method: "POST", cookie: cA, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: { confirm: "delete", discord_id: DB_, id: DB_, target: DB_, user: DB_ } });
    const gbAfter = await req("/api/guestbook", { testHost: "nwebnotfound.dev" }); const viewB = await req("/api/profile", { cookie: cB, testHost: "nwebnotfound.dev" });
    const pageB = await req("/profile?discord_id=" + DA, { cookie: cB, testHost: "nwebnotfound.dev" });
    const aGone = await req("/api/profile", { cookie: cA, testHost: "nwebnotfound.dev" });
    const db = sqlRows(`SELECT (SELECT COUNT(*) FROM sessions WHERE id='siA') AS sa, (SELECT COUNT(*) FROM sessions WHERE id='siB') AS sb, (SELECT COUNT(*) FROM entries WHERE discord_id='${DA}') AS ea, (SELECT COUNT(*) FROM entries WHERE discord_id='${DB_}') AS eb, (SELECT COUNT(*) FROM entries WHERE message='${TOK_B}') AS ebm`)[0];
    ok(delA.s === 200 && db.sa === 0 && db.ea === 0 && aGone.j?.user === null, "Benutzer A löscht nur sich selbst: eigene Sitzung + Einträge sind weg, untergeschobene Ziel-ID wird ignoriert");
    ok(!JSON.stringify(gbAfter.j).includes(TOK_A) && JSON.stringify(gbAfter.j).includes(TOK_B) && db.sb === 1 && db.eb === 1 && db.ebm === 1 && viewB.j?.user?.id === DB_ && pageB.s === 200 && pageB.t.includes(TOK_B), "Benutzer B bleibt erreichbar: Eintrag, Sitzung und Profil unverändert"); }
  ok((await req("/mc/inventory.js", { testHost: "nwebnotfound.dev" })).s === 200 && (await req("/mc/inventory.js")).s === 200, "/mc/inventory.js auf Haupt- und MC-Host");
  ok(!JSON.stringify((await req("/api/mc-players/Nils")).j).includes("diamond_sword"), "Inventar/Abholfach nicht öffentlich");
  const mine = (await req("/api/mc-auctions/a1", { cookie: c1 })).j; ok(mine.mine[0]?.status === "accepted" && mine.viewer.can_bid === true, "Auktionsseite zeigt eigenes Gebot 'accepted'");
  const mine2 = (await req("/api/mc-auctions/a2", { cookie: c1 })).j; ok(mine2.mine[0]?.status === "rejected" && mine2.mine[0]?.reason === "OUTBID", "abgelehntes Gebot mit Grund");
  const own = (await req("/api/mc-auctions/a1", { cookie: c2 })).j; ok(own.viewer.own === true && own.viewer.can_bid === false, "Verkäufer sieht eigene Auktion, kein Bieten");
  r = await req("/api/mc-bid", { method: "POST", token: TOK, body: { discord_id: D2, auction_id: "a4", amount: 100 } }); ok(r.s === 202, "Bot-Gebot im Auftrag (Token + discord_id) → 202", r.t);
  ok((await req("/api/mc-bid", { method: "POST", token: "falsch", body: { discord_id: D2, auction_id: "a3", amount: 30000 } })).s === 401, "Bot-Gebot falscher Token → 401");

  console.log("6b) Spielersuche");
  sql(`INSERT INTO mc_links (discord_id, mc_name, mc_uuid, has_role, verified, updated_at) VALUES ('100000000000000009','Versteckt','aaaaaaaa-0000-0000-0000-00000000c0de',1,0,0)`);
  const pl = (await req("/api/mc-players")).j?.players || [];
  ok(pl.some((x) => x.name === "Nils") && pl.some((x) => x.name === "Seller"), "Spielerliste enthält verknüpfte Spieler", JSON.stringify(pl));
  ok(!pl.some((x) => x.name === "Versteckt"), "Unbestätigte Verknüpfung nicht öffentlich");
  ok((await req("/api/mc-players?q=nls")).j.players[0]?.name === "Nils", "Fuzzy: 'nls' → Nils");
  ok((await req("/api/mc-players?q=Selr")).j.players[0]?.name === "Seller", "Fuzzy: Tippfehler 'Selr' → Seller");
  ok((await req("/api/mc-players?q=zzzzqq")).j.players.length === 0, "Fuzzy: kein Treffer → leer");
  const pn = (await req("/api/mc-players/nils")).j;
  ok(pn?.name === "Nils" && pn.stats && !pn.details && pn.viewer.logged_in === false, "Spielerseite öffentlich ohne Details", JSON.stringify(pn));
  const pd = (await req("/api/mc-players/Nils", { cookie: c1 })).j;
  ok(pd?.details && pd.viewer.logged_in === true, "Details nur mit Discord-Login", JSON.stringify(pd));
  ok(pd?.details?.extra?.killed?.zombie === 12 && pd.details.extra.distance_m?.walk === 15300, "Details enthalten Mob-Kills + Distanzen", JSON.stringify(pd?.details));
  ok((await req("/spieler/Nils", { cookie: c1 })).t.includes("Gefischt"), "Spieler-Details: Zähler nur in kvl (z. B. Gefischt)");
  ok((await req("/api/mc-players/Versteckt")).s === 404, "Unbestätigter Spieler → 404");
  sql(`UPDATE mc_player_stats SET stats = json_set(stats, '$.inventory', json('[{"item":"diamond_sword","count":1}]'), '$.pickup', json('[{"item":"diamond","count":2}]'), '$.secret_note', 'x') WHERE mc_uuid = '${U1}'`);
  sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('s3','100000000000000009','versteckt','Versteckt',datetime('now','+1 day'))`);
  const c3 = await cookieFor("s3");
  const fo = await req("/api/mc-players/Nils", { cookie: c2 });
  ok(fo.j?.details && fo.j.viewer.can_details === true && !/inventory|pickup|diamond_sword|secret_note/.test(fo.t), "eingeloggt, fremdes Profil: Details ohne Inventar/Pickup", fo.t.slice(0, 300));
  ok(fo.j?.details?.all && Object.values(fo.j.details.all).every((v) => typeof v === "number"), "details.all nur numerische Whitelist-Stats");
  const nr = (await req("/api/mc-players/Nils", { cookie: c3 })).j;
  ok(nr && !nr.details && nr.viewer.logged_in === true && nr.viewer.can_details === false, "eingeloggt ohne Rolle/Verifizierung → keine Details", JSON.stringify(nr));
  ok((await req("/spieler/bad%3Cname")).s === 404, "Ungültiger Name → 404");
  ok((await req("/spieler/Nils")).t.includes("/api/mc-players/") && !(await req("/spieler/Nils")).t.includes("<script>alert"), "Spielerseite lädt API");

  console.log("6d) Feedback");
  const fb = (body, o = {}) => req("/api/feedback", { method: "POST", body, cookie: c1, origin: O, ...o });
  const good = { category: "bug", text: "Beschreibung mit genug Text c0de", location: "Spawn", token: "XXXX.DUMMY.TOKEN.XXXX" };
  for (const h of [HOST]) { const pg = await req("/feedback", { testHost: h }); ok(pg.s === 200 && pg.t.includes("/api/feedback") && pg.t.includes("challenges.cloudflare.com/turnstile") && /\/bundle\/mc\.css\?v=/.test(pg.t), "GET /feedback auf " + h + " → 200 (MC-Design)", pg.s); }
  { const r = await req("/feedback", { testHost: "nwebnotfound.dev" }); ok(r.s === 301 && /^(https:\/\/mc\.nwebnotfound\.dev|http:\/\/127\.0\.0\.1:\d+)\/feedback$/.test(r.h.get("location") || ""), "Hauptdomain: /feedback → 301 auf mc.nwebnotfound.dev/feedback", r.s + " " + r.h.get("location")); }
  // Login-Gate
  ok((await req("/api/feedback")).j.logged_in === false, "Login-Gate: GET ohne Login → logged_in false (Seite zeigt Login-Button)");
  ok((await req("/feedback")).t.includes("/auth/discord/login"), "Seite enthält Discord-Login-Button");
  ok((await fb(good, { cookie: undefined })).s === 401, "Login-Gate: POST ohne Login → 401");
  // Rollen-Gate (s3 = eingeloggt, aber kein verifizierter Link/keine Rolle)
  ok((await fb(good, { cookie: c3 })).s === 403, "Rollen-Gate: ohne Link/Rolle → 403");
  const g3 = (await req("/api/feedback", { cookie: c3 })).j; ok(g3.logged_in && g3.can === false, "Rollen-Gate: GET can=false", JSON.stringify(g3));
  sql(`UPDATE mc_links SET has_role = 0 WHERE discord_id = '${D2}'`);
  ok((await fb(good, { cookie: c2 })).s === 403, "Rollen-Gate: verknüpft, Rolle entzogen → 403");
  sql(`UPDATE mc_links SET has_role = 1 WHERE discord_id = '${D2}'`);
  ok((await fb(good, { origin: "https://evil.example" })).s === 403, "Falscher Origin → 403");
  ok((await fb({ ...good, category: "x" })).s === 400 && (await fb({ ...good, text: "kurz" })).s === 400, "Validierung Kategorie/Text → 400");
  // Turnstile
  ok((await fb({ ...good, token: "" })).s === 403, "Turnstile: ohne Token → 403");
  for (let i = 0; i < 2; i++) { const r2 = await fb({ ...good, category: ["bug", "other"][i], text: good.text + " " + i }); ok(r2.s === 201, "Feedback " + (i + 1) + " → 201 (Turnstile ok)", r2.t); }
  ok((await fb({ ...good, text: "x".repeat(2500) })).s === 201, "Feedback 3 mit Überlänge → 201 (wird gekürzt)");
  // Rate-Limit (3/Tag): der lange Text war Nr. 3 → gekürzt gespeichert
  ok((await fb(good)).s === 429, "Rate-Limit: 4. Feedback am Tag → 429");
  ok((await fb(good, { cookie: c2, ip: "10.9.9.9" })).s === 201, "Rate-Limit pro Discord-ID (anderer Account ok)");
  const fm = (await req("/api/feedback", { cookie: c1 })).j; ok(fm.can && fm.remaining === 0 && fm.mine.length === 3, "GET: eigene Einreichungen + Rest 0", JSON.stringify(fm));
  const row = sqlRows(`SELECT * FROM feedback WHERE discord_id = '${D1}' ORDER BY id`);
  ok(row.length === 3 && row[0].mc_name === "Nils" && row[0].mc_uuid && row[0].category === "bug" && row[1].category === "other" && row[2].text.length === 2000, "D1: Felder gespeichert, Text auf 2000 gekürzt", JSON.stringify(row[0]));
  ok(!JSON.stringify(sqlRows("SELECT * FROM feedback")).includes("10.0.0") && !Object.keys(row[0]).some((k) => /ip/i.test(k)), "Keine IP gespeichert");
  // Admin
  ok((await req("/api/feedback/admin")).s === 401 && (await req("/api/feedback/admin", { headers: { authorization: "Bearer falsch" } })).s === 401, "Admin ohne/mit falschem Bearer → 401");
  ok((await req("/api/feedback/admin/1", { method: "PATCH", body: { status: "done" } })).s === 401, "Admin PATCH ohne Bearer → 401");
  ok((await req("/api/feedback/admin", { cookie: c1 })).s === 401, "Admin mit Session statt Bearer → 401");
  const AH = { authorization: "Bearer e2e-admin" };
  const al = await req("/api/feedback/admin?status=open", { headers: AH }); ok(al.s === 200 && al.j.items.length === 4 && al.j.items.some((x) => x.mc_name === "Nils") && !("discord_id" in al.j.items[0]), "Admin GET → 200, Liste ohne Discord-ID", al.t.slice(0, 200));
  ok((await req("/api/feedback/admin?category=other", { headers: AH })).j.items.length === 1, "Admin GET Filter Kategorie");
  const fid = al.j.items[0].id;
  ok((await req("/api/feedback/admin/" + fid, { method: "PATCH", body: { status: "done" }, headers: AH })).s === 200, "Admin PATCH status done → 200");
  ok((await req("/api/feedback/admin/" + fid, { method: "PATCH", body: { status: "kaputt" }, headers: AH })).s === 400, "Admin PATCH ungültiger Status → 400");
  ok((await req("/api/feedback/admin/99999", { method: "PATCH", body: { status: "done" }, headers: AH })).s === 404, "Admin PATCH unbekannt → 404");
  ok((await req("/api/feedback/admin?status=done", { headers: AH })).j.items.length === 1, "Admin GET Filter done");
  console.log("9) UX-Batch: Bank-Direktkauf, Bestellungen, Icons, Navigation");
  const U9 = "33333333-4444-5555-6666-777777777777", D9 = "100000000000000033";
  sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('s9','${D9}','buyer','Buyer',datetime('now','+1 day'))`); const c9 = await cookieFor("s9");
  ok((await req("/api/mc-ingest", { method: "POST", token: TOK, body: { links: [{ discord_id: D9, mc_name: "Buyer", mc_uuid: U9, has_role: true, verified: true }] } })).s === 200, "Link für Käufer");
  const pend0 = (await req("/api/mc-shop-orders/pending", { token: TOK })).j.items;
  ok(pend0.every((x) => x.type === "shop"), "pending (alt, ohne ?types) liefert nur type=shop", JSON.stringify(pend0.map((x) => x.type)));
  const BB = (body, o = {}) => req("/api/mc-shop-order", { method: "POST", body: { type: "bank_buy", turnstile: "XXXX.DUMMY.TOKEN.XXXX", ...body }, cookie: c9, origin: O, ip: "10.0.0.33", ...o });
  ok((await BB({ item: "diamond", amount: 1, turnstile: undefined })).s === 403, "bank_buy Website ohne Turnstile-Token → 403");
  ok((await BB({ item: "diamond", amount: 1 }, { cookie: undefined })).s === 401, "bank_buy ohne Login → 401");
  ok((await BB({ item: "diamond", amount: 1 }, { origin: "https://evil.example" })).s === 403, "bank_buy fremde Origin → 403");
  ok((await BB({ item: "diamond", amount: 0 })).s === 400, "bank_buy Menge 0 → 400");
  ok((await BB({ item: "diamond", amount: 2305 })).s === 400, "bank_buy Menge 2305 → 400");
  ok((await BB({ item: "diamond", amount: 1.5 })).s === 400, "bank_buy Menge 1,5 → 400");
  ok((await BB({ item: "DIA MOND", amount: 1 })).s === 400, "bank_buy ungültiges Item → 400");
  ok((await BB({ item: "unobtainium", amount: 1 })).s === 404, "bank_buy unbekanntes Item → 404");
  ok((await BB({ item: "elytra", amount: 1 })).s === 409, "bank_buy gesperrtes Item → 409");
  ok((await BB({ item: "diamond", amount: 1, mc_uuid: U1 })).s === 403, "bank_buy fremde mc_uuid → 403");
  ok((await req("/api/mc-shop-order", { method: "POST", body: { turnstile: TS_OK, type: "kaputt", item: "diamond", qty: 1 }, cookie: c9, origin: O, ip: "10.0.0.33" })).s === 400, "unbekannter type → 400");
  const RID1 = "web-" + "a".repeat(20);
  r = await BB({ item: "diamond", amount: 3, mc_uuid: U9, request_id: RID1 }); ok(r.s === 202 && r.j.request_id === RID1 && r.j.unit_price === 1100 && r.j.total === 3300 && r.j.type === "bank_buy", "bank_buy Website → 202, Preis aus Markt (11 CP = 1100 Cent)", r.t);
  r = await BB({ item: "diamond", amount: 3, request_id: RID1 }); ok(r.s === 200 && r.j.duplicate === true, "gleiche request_id → idempotent 200, keine zweite Zeile", r.t);
  ok((await BB({ item: "diamond", amount: 4, request_id: RID1 })).s === 409, "gleiche request_id, andere Menge → 409");
  ok((await BB({ item: "diamond", amount: 1, request_id: "x" })).s === 400, "zu kurze request_id → 400");
  ok(sqlRows(`SELECT COUNT(*) AS n FROM mc_shop_orders_pending WHERE id='${RID1}'`)[0].n === 1, "genau 1 Zeile für request_id");
  const RID2 = "bot-" + "b".repeat(20);
  r = await req("/api/mc-shop-order", { method: "POST", token: TOK, body: { type: "bank_buy", item: "diamond", amount: 2, mc_uuid: U9, request_id: RID2, discord_id: D9 } }); ok(r.s === 202 && r.j.request_id === RID2, "bank_buy Bot (Ingest-Token + discord_id) → 202", r.t);
  ok((await req("/api/mc-shop-order", { method: "POST", token: TOK, body: { type: "bank_buy", item: "diamond", amount: 2, mc_uuid: U1, request_id: "bot-" + "c".repeat(20), discord_id: D9 } })).s === 403, "Bot: mc_uuid passt nicht zu discord_id → 403");
  ok((await req("/api/mc-shop-order", { method: "POST", token: "falsch", body: { type: "bank_buy", item: "diamond", amount: 2, discord_id: D9 } })).s === 401, "Bot falscher Token → 401");
  const rowB = sqlRows(`SELECT shop_id, listing_id, type, buyer_uuid, source FROM mc_shop_orders_pending WHERE id='${RID2}'`)[0];
  ok(rowB.shop_id === null && rowB.listing_id === null && rowB.type === "bank_buy" && rowB.buyer_uuid === U9 && rowB.source === "discord", "DB: shop_id/listing_id NULL, type bank_buy, UUID aus mc_links", JSON.stringify(rowB));
  ok(!(await req("/api/mc-shop-orders/pending", { token: TOK })).j.items.some((x) => x.type === "bank_buy"), "pending ohne ?types: bank_buy unsichtbar für alte Konsumenten");
  const pbb = (await req("/api/mc-shop-orders/pending?types=shop,bank_buy", { token: TOK })).j.items.filter((x) => x.type === "bank_buy");
  ok(pbb.length === 2 && pbb[0].amount === 3 && pbb[0].mc_uuid === U9 && pbb[0].request_id === RID1 && pbb[0].item === "diamond", "pending ?types=shop,bank_buy liefert bank_buy {item, amount, mc_uuid, request_id, type}", JSON.stringify(pbb[0]));
  ok((await req("/api/mc-shop-orders/ack", { method: "POST", token: TOK, body: { acks: [{ id: RID1, status: "collected" }, { id: RID2, status: "rejected", reason: "LIMIT" }] } })).j.updated === 2, "ack bank_buy über dieselbe Ack-Route");
  let bo = (await req("/api/mc-bestellungen", { cookie: c9 })).j;
  ok(bo.can === true && bo.orders.length === 2 && bo.orders.every((o) => o.type === "bank_buy" && o.hideable), "Bestellungen: zusammengelegte Liste mit type + hideable", JSON.stringify(bo).slice(0, 300));
  ok(Array.isArray((await req("/api/mc-abholungen", { cookie: c9 })).j.pickup), "alte Route /api/mc-abholungen liefert weiter pickup");
  ok((await req("/api/mc-orders/hide", { method: "POST", body: { id: RID1 }, cookie: c9 })).s === 403, "Ausblenden ohne Origin → 403");
  ok((await req("/api/mc-orders/hide", { method: "POST", body: { id: RID1 }, origin: O })).s === 401, "Ausblenden ohne Login → 401");
  ok((await req("/api/mc-orders/hide", { method: "POST", body: { id: RID1 }, cookie: c1, origin: O })).j.hidden === 0, "fremde Bestellung ausblenden → 0");
  const openD1 = sqlRows(`SELECT id FROM mc_shop_orders_pending WHERE discord_id='${D1}' AND status='pending' LIMIT 1`)[0];
  if (openD1) ok((await req("/api/mc-orders/hide", { method: "POST", body: { id: openD1.id }, cookie: c1, origin: O })).j.hidden === 0, "offene Bestellung nicht ausblendbar");
  ok((await req("/api/mc-orders/hide", { method: "POST", body: { ids: [RID1, RID2] }, cookie: c9, origin: O })).j.hidden === 2, "erledigt + abgelehnt ausblenden → 2");
  bo = (await req("/api/mc-bestellungen", { cookie: c9 })).j; ok(bo.orders.length === 0, "ausgeblendete fehlen in der Liste");
  ok(sqlRows(`SELECT COUNT(*) AS n FROM mc_shop_orders_pending WHERE id IN ('${RID1}','${RID2}')`)[0].n === 2, "nichts gelöscht (Soft-Hide)");
  console.log("9b) Icons (1.21.11)");
  { const r = await fetch(BASE + "/mc-icon/v2/cinnabar", { headers: { host: HOST } }); ok(r.status === 200 && /image\/png/.test(r.headers.get("content-type") || ""), "Icon v2/cinnabar: 200 image/png (selbst gehostet)"); }
  ok((await fetch(BASE + "/mc-icon/v2/%E0%A4%A", { headers: { host: HOST }, redirect: "manual" })).status === 404, "Icon: kaputtes %-Encoding → 404 statt 500");

  const IC = async (id) => (await fetch(BASE + "/mc-icon/v2/" + id, { headers: { host: HOST }, redirect: "manual" })).headers.get("location") || "";
  ok(/@1\.21\.11\/.*item\/diamond_spear\.png$/.test(await IC("diamond_spear")), "diamond_spear → echte Speer-Textur (kein Dreizack)");
  ok(/item\/acacia_hanging_sign\.png$/.test(await IC("acacia_hanging_sign")), "acacia_hanging_sign → eigene Textur");
  ok(/item\/creeper_spawn_egg\.png$/.test(await IC("creeper_spawn_egg")), "Spawn-Ei → eigenes Ei");
  { const w = 64, h = 32, d = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) d.set([0, 0, 0, 255], i * 4); for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) d.set([200, 150, 100, 255], (y * w + x) * 4);
    ok(faceRgba({ w, h, data: d }, 8)[0] === 200, "Legacy-Skin 64x32: deckende Hut-Fläche wird ignoriert (Notch-Hack)");
  { // Skins: Mojang 502 einmal → Retry; mc-heads-Ersatz nur kurz cachen (Joni81/Nani_San123 bekamen 6 h Steve)
    const px = async (v) => encodePng(64, 64, new Uint8Array(64 * 64 * 4).fill(v)), REAL = await px(200), MH = await px(50);
    const TX = "https://textures.minecraft.net/texture/abc123", tex = btoa(JSON.stringify({ textures: { SKIN: { url: TX.replace("https", "http"), metadata: { model: "slim" } } } }));
    const mk = (fail) => { const n = {}; return [n, async (u) => { n[u] = (n[u] || 0) + 1; const J = (o) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
      if (/lookup\/name|users\/profiles/.test(u)) return n[u] <= fail ? new Response("bad gateway", { status: 502 }) : J({ id: "5629bc24db844c65b73d40b038fa5906", name: "Nani_San123" });
      if (/sessionserver/.test(u)) return J({ properties: [{ name: "textures", value: tex }] });
      if (u === TX) return new Response(REAL); if (/mc-heads\.net/.test(u)) return new Response(MH); return new Response(null, { status: 404 }); }]; };
    const rq = new Request("https://mc.nwebnotfound.dev/mc-skin/Nani_San123");
    let [n, f] = mk(1); let r = await skinResponse(rq, "/mc-skin/Nani_San123", null, null, f); let b = new Uint8Array(await r.arrayBuffer());
    ok(r.status === 200 && b.length === REAL.length && b.every((x, k) => x === REAL[k]) && /max-age=21600/.test(r.headers.get("cache-control")) && !Object.keys(n).some((u) => /mc-heads/.test(u)), "Skin: Mojang-502 → Retry → echter Mojang-Skin (6 h)");
    [n, f] = mk(9); r = await skinResponse(rq, "/mc-skin/Nani_San123", null, null, f); b = new Uint8Array(await r.arrayBuffer());
    ok(r.status === 200 && b.every((x, k) => x === MH[k]) && /max-age=600/.test(r.headers.get("cache-control")), "Skin: Mojang down → mc-heads-Ersatz nur 10 min gecacht");
    [n, f] = mk(9); const h = await renderHead("Joni81", 64, f); ok(h && h.fallback === true, "Kopf: mc-heads-Ersatz gilt als Fallback (kurzer Cache)");
    [n, f] = mk(0); const h2 = await renderHead("Joni81", 64, f); ok(h2 && h2.fallback === false, "Kopf: Mojang-Skin → langer Cache"); }
  { // Quellen-Reihenfolge: ingest skin_url > Mojang per UUID > minotar (nur wenn Mojang nichts) > mc-heads > Steve
    const px = async (v) => encodePng(64, 64, new Uint8Array(64 * 64 * 4).fill(v)), ING = await px(10), MJ = await px(20), MT = await px(30), MH = await px(40), DEF = await px(60);
    const UID = "5629bc24-db84-4c65-b73d-40b038fa5906", U = UID.replace(/-/g, ""), ITX = "https://textures.minecraft.net/texture/feedbeef00112233", MTX = "https://textures.minecraft.net/texture/abc123abc123abc1";
    const tex = btoa(JSON.stringify({ textures: { SKIN: { url: MTX } } }));
    const db = (stats, links = {}) => ({ prepare: () => ({ bind: (...a) => ({ first: async () => (a.includes("nani_san123") || a.includes(U) ? { mc_name: "Nani_San123", mc_uuid: UID, stats: stats == null ? null : JSON.stringify(stats), ...links } : null) }) }) });
    const up = (o = {}) => { const n = []; return [n, async (u) => { n.push(u); const J = (x) => new Response(JSON.stringify(x));
      if (u === ITX) return new Response(ING); if (/lookup\/name|users\/profiles/.test(u)) return J({ id: U });
      if (/sessionserver/.test(u)) return o.mj === "down" ? new Response("", { status: 502 }) : o.mj === "none" ? new Response(null, { status: 204 }) : J({ properties: [{ name: "textures", value: tex }] });
      if (u === MTX) return o.mtx404 ? new Response("", { status: 404 }) : new Response(MJ); if (/minotar\.net/.test(u)) return new Response(o.mt || MT); if (/mc-heads\.net\/skin\/MHF_Steve/.test(u)) return new Response(DEF); if (/mc-heads/.test(u)) return o.mh === false ? new Response("", { status: 404 }) : new Response(MH); return new Response("", { status: 404 }); }]; };
    const same = (x, y) => x && x.b && new Uint8Array(x.b).length === y.length && new Uint8Array(x.b).every((v, i) => v === y[i]);
    RETRY_MS.v = 0;
    let [n, f] = up(); let k = await resolveSkin("Nani_San123", { DB: db({ skin_url: ITX }) }, f);
    ok(same(k, ING) && k.real && k.src === "ingest" && !n.some((u) => /mojang|minotar|mc-heads/.test(u)), "Skin a) skin_url aus Ingest → echt, ohne Mojang", n);
    [n, f] = up(); k = await resolveSkin("Nani_San123", { DB: db({ skin_url: "https://evil.example/texture/abc" }, { skin_url: "http://textures.minecraft.net/texture/zz" }) }, f);
    ok(same(k, MJ) && k.src === "mojang" && !validSkinUrl("https://textures.minecraft.net.evil/texture/aa") && validSkinUrl("http://textures.minecraft.net/texture/abcdef0123456789") === "https://textures.minecraft.net/texture/abcdef0123456789", "Skin: ungültige skin_url ignoriert, nur textures.minecraft.net");
    [n, f] = up(); k = await resolveSkin("Nani_San123", { DB: db(null) }, f);
    ok(same(k, MJ) && k.real && n.some((u) => u.endsWith("/profile/" + U)) && !n.some((u) => /lookup\/name|users\/profiles|minotar/.test(u)), "Skin b) Mojang per UUID aus mc_links, kein Name-Lookup, kein minotar", n);
    [n, f] = up({ mj: "down" }); k = await resolveSkin("Nani_San123", { DB: db(null) }, f);
    ok(same(k, MT) && k.real && k.src === "minotar" && n.some((u) => u === "https://minotar.net/skin/" + U), "Skin c) Mojang 502 → minotar per UUID, echt", n);
    [n, f] = up({ mtx404: true }); k = await resolveSkin("Nani_San123", { DB: db(null) }, f);
    ok(same(k, MT) && k.real && k.src === "minotar" && n.includes(MTX) && n.some((u) => u === "https://minotar.net/skin/" + U), "Skin c) Mojang-Textur-URL 404 → minotar trotzdem probiert, echt", n);
    { const H = [...new Uint8Array(await crypto.subtle.digest("SHA-1", new Uint8Array(64 * 64 * 4).fill(30)))].map((x) => x.toString(16).padStart(2, "0")).join(""); DEFAULT_SKINS.add(H);
      [n, f] = up({ mj: "none" }); k = await resolveSkin("Nani_San123", { DB: db(null) }, f); DEFAULT_SKINS.delete(H);
      ok(same(k, MH) && !k.real && k.src === "mc-heads", "Skin c) minotar-Default-Skin zählt nicht als echt → mc-heads-Fallback"); }
    { // Ingest → D1 → Resolver: lange skin_url (>40 Zeichen) wird vollständig gespeichert und als Quelle a) genutzt
      const IU = "0f0f0f0f-1111-4222-8333-444444444444", LTX = "https://textures.minecraft.net/texture/" + "ab".repeat(32), BAD = "https://evil.example/texture/" + "cd".repeat(20);
      const r = await req("/api/mc-ingest", { method: "POST", token: TOK, body: { players_stats: { [IU]: { skin_url: LTX, kills: 1 }, "0f0f0f0f-1111-4222-8333-555555555555": { skin_url: BAD } } } });
      const st = JSON.parse(sqlRows(`SELECT stats FROM mc_player_stats WHERE mc_uuid='${IU}'`)[0]?.stats || "{}"), st2 = JSON.parse(sqlRows("SELECT stats FROM mc_player_stats WHERE mc_uuid='0f0f0f0f-1111-4222-8333-555555555555'")[0]?.stats || "{}");
      ok(r.s === 200 && st.skin_url === LTX && st2.skin_url === undefined, "Ingest: skin_url vollständig gespeichert, ungültige verworfen", JSON.stringify([st, st2]));
      const idb = { prepare: () => ({ bind: () => ({ first: async () => ({ mc_name: "Ingest1", mc_uuid: IU, stats: JSON.stringify(st) }) }) }) };
      const nn = []; const kk = await resolveSkin("Ingest1", idb && { DB: idb }, async (u) => { nn.push(u); return u === LTX ? new Response(ING) : new Response("", { status: 404 }); });
      ok(same(kk, ING) && kk.src === "ingest" && kk.real && nn[0] === LTX, "Ingest→Resolver: gespeicherte skin_url ist Quelle a)", nn); }
    [n, f] = up({ mj: "down", mt: new Uint8Array([1, 2, 3]), mh: false }); k = await resolveSkin("Nani_San123", { DB: db(null) }, f);
    ok(same(k, DEF) && !k.real && k.src === "steve", "Skin e) alles kaputt → Steve, kein echter Skin");
    [n, f] = up({ mj: "down", mt: new Uint8Array([1]) }); let r = await skinResponse(new Request("https://mc.nwebnotfound.dev/mc-skin/Nani_San123"), "/mc-skin/Nani_San123", null, { DB: db(null) }, f);
    ok(r.headers.get("cache-control") === "public, max-age=600" && r.headers.get("x-skin-source") === "mc-heads", "Skin d) mc-heads-Fallback → max-age=600");
    [n, f] = up(); r = await skinResponse(new Request("https://mc.nwebnotfound.dev/mc-skin/Nani_San123"), "/mc-skin/Nani_San123", null, { DB: db({ skin_url: ITX }) }, f);
    ok(r.headers.get("cache-control") === "public, max-age=21600" && r.headers.get("x-skin-source") === "ingest", "Skin a) echt → max-age=21600");
    [n, f] = up(); k = await resolveSkin("Joni81", { DB: { prepare: () => { throw new Error("no such column: skin_url"); } } }, f);
    ok(same(k, MJ) && k.src === "mojang", "Skin: D1-Fehler/fehlende Spalte wird toleriert (Name-Lookup)");
    [n, f] = up(); const hd = await renderHead("Nani_San123", 64, f, { DB: db({ skin_url: ITX }) }); ok(hd && !hd.fallback && hd.src === "ingest", "Kopf nutzt dieselbe Quellen-Reihenfolge");
    RETRY_MS.v = 250; }
  { // Retry begrenzt: 5xx → genau 2 Calls mit Backoff, 429+Retry-After → 1 Call (Mojang und mc-heads)
    for (const u of ["https://api.mojang.com/users/profiles/minecraft/x", "https://mc-heads.net/skin/x"]) {
      let c = 0; const t0 = Date.now(); let r = await fetchRetry(async () => { c++; return new Response("", { status: 503 }); }, u);
      ok(c === 2 && r.status === 503 && Date.now() - t0 >= 200, "Retry " + new URL(u).host + ": 5xx → 2 Calls mit Backoff");
      c = 0; r = await fetchRetry(async () => { c++; return new Response("", { status: 429, headers: { "retry-after": "30" } }); }, u);
      ok(c === 1 && r.status === 429, "Retry " + new URL(u).host + ": 429 + Retry-After → 1 Call"); }
    const per = {}; let c = 0; RETRY_MS.v = 0; await skinResponse(new Request("https://mc.nwebnotfound.dev/mc-skin/Joni81"), "/mc-skin/Joni81", null, null, async (u) => { c++; per[u] = (per[u] || 0) + 1; return new Response("", { status: 500 }); }); RETRY_MS.v = 250;
    ok(Object.values(per).every((x) => x === 2), "Skin: alle Upstreams 5xx → höchstens 2 Calls pro URL (" + c + ")"); }
  { const P = (f) => fs.readFileSync(ROOT + f, "utf8"); // Client-URLs versioniert, damit Browser-Caches mit altem Steve-Ersatz umgangen werden
    ok(P("public/mc/player3d.js").includes("+'?v=3'") && !/\/mc-head\/[^"'\n]{0,60}'\/'\+\(head\|\|64\)\+'"/.test(P("public/mc/player3d.js")) && ["src/mc-players.js", "src/mc-parkour.js", "public/mc/home.js", "public/mc/shops.js", "public/mc/shop.js", "public/mc/auction.js"].every((f) => P(f).includes("?v=5")), "Skin/Kopf-URLs im Client versioniert (?v=3 / ?v=5)"); }
    ok(skinOk({ w: 64, h: 64 }) && skinOk({ w: 64, h: 32 }) && skinOk({ w: 256, h: 256 }) && !skinOk({ w: 100, h: 100 }) && !skinOk({ w: 64, h: 48 }), "Skin-Formate inkl. HD erkannt"); }
  ok(/mc-heads\.net\/head\/MHF_Zombie/.test(await IC("zombie_head")) && /MHF_WSkeleton/.test(await IC("wither_skeleton_skull")) && /MHF_Creeper/.test(await IC("creeper_wall_head")), "Mob-Köpfe → Kopf statt Block/Papier");
  const iau = JSON.parse(execSync("node scripts/icon-audit.mjs --json", { cwd: ROOT }).toString());
  ok(iau.placeholder.length === 0 && iau.approx.length === 0, "icon-audit: 0 Platzhalter, 0 falsche Icons", JSON.stringify({ p: iau.placeholder, a: iau.approx }).slice(0, 300));
  console.log("9c) Navigation, Theme, Seiten");
  const home = (await req("/")).t; ok(!/<ul class="u-links">[^]*?href="\/profile"[^]*?<\/ul>/.test(home), "kein doppelter Profil-Tab in der Nav");
  // The account slot of the unified nav is filled by the external /design/unav.js (no inline script).
  { const port = await req("/portfolio", { testHost: "nwebnotfound.dev" }); const os = fs.readFileSync(ROOT + "public/design/nwebos.js", "utf8");
    ok(port.s === 200 && port.t.includes('class="no-js nwebos"') && !port.t.includes("/design/unav.js") && os.includes(String.raw`/^https:\/\//.test(u.avatar || "") ? u.avatar : GUEST_AV`), "Hauptdomain: NwebOS statt Portfolio-Chip; Avatar nur https (Regel 10)"); }
  ok(home.includes('<a href="/bestellungen">') && home.includes('"url":"/bestellungen"'), "Block Edition: Startmenü und Suche verlinken die Bestellungen (früher das Konto-Menü)");
  for (const p of ["/bestellungen", "/abholungen"]) { const x = await req(p); ok(x.s === 200 && x.t.includes("/mc/orders.js"), p + " → 200, gemeinsame Liste"); }
  ok((await req("/markt/diamond")).t.includes('id="bbuy"'), "Item-Seite hat Bank-Kauf");
  const css = fs.readFileSync(ROOT + "public/mc/ds.css", "utf8");
  ok(/--hl-bg:/.test(css) && /--hl-ring:/.test(css), "ds.css: gemeinsames Hover-Token");
  ok(!/\.menu[^{]*\{[^}]*#(120d1f|2d1d5a)/.test(css.slice(css.indexOf("Profil-Dropdown im MC-Theme"))), "Dropdown ohne Lila");
  console.log("6c) Todesursachen");
  {
    const U3 = "33333333-4444-4555-8666-777777777777";
    const r = await req("/api/mc-ingest", { method: "POST", token: TOK, body: { v_player_stats_ext: [{ uuid: U3, name: "Tod1", deaths: 3, deaths_by: { fall: 1, "minecraft:player": 1, some_unknown_cause: 1, ENTITY_EXPLOSION: 2, "bad key!": 5 } }] } });
    const row = sqlRows(`SELECT details FROM mc_player_stats WHERE mc_uuid='${U3}'`)[0], db = row && JSON.parse(row.details || "{}").deaths_by;
    ok(r.s === 200 && db && db.fall === 1 && db.player === 1 && db.some_unknown_cause === 1 && db.entity_explosion === 2 && !("bad key!" in db), "deaths_by: unbekannte/DamageCause-Keys gespeichert, nur ungültige verworfen", row && row.details);
  }
  {
    const U4 = "44444444-4444-4555-8666-777777777777";
    const r = await req("/api/mc-ingest", { method: "POST", token: TOK, body: { v_player_stats_ext: [{ uuid: U4, name: "Tod2", deaths: 4, deaths_entity: { "minecraft:zombie": 2 }, deaths_by: { fall: 1, zombie: 1 } }] } });
    const row = sqlRows(`SELECT details FROM mc_player_stats WHERE mc_uuid='${U4}'`)[0], d = row && JSON.parse(row.details || "{}");
    ok(r.s === 200 && d && d.deaths_entity && d.deaths_entity.zombie === 2 && d.deaths_by && d.deaths_by.zombie === 1 && d.deaths_by.fall === 1, "deaths_entity und deaths_by bleiben getrennte Keys", row && row.details);
  }
  console.log("6d) Todesursachen zusammenfassen");
  {
    const dbIn = { explosion: 1, block_explosion: 2, entity_explosion: 3, fire: 4, fire_tick: 1, fall: 2 };
    for (const [path, mapName, lab] of [["/spieler/Nils", "MN", "k=>MN[k]||k"], ["/profile", "DB", "k=>DB[k]||k"]]) {
      const h = (await req(path, { cookie: c1 })).t || "";
      const mg = (h.match(/const MG=\(o,L\)=>\{.*?return r\};/) || [])[0], mp = (h.match(new RegExp("const " + mapName + "=\\{[^}]*\\};")) || [])[0];
      let out = null; try { out = new Function(mp + mg + "return MG(" + JSON.stringify(dbIn) + "," + lab + ")")(); } catch (e) { out = String(e); }
      ok(out && out.explosion === 6 && out.fire === 5 && out.fall === 2 && Object.keys(out).length === 3, "deaths_by gleiche Namen zusammengefasst (" + path + ")", JSON.stringify(out) + " mg=" + !!mg + " map=" + !!mp);
    }
  }
  console.log("6b) Parkour");
  {
    const PU = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, ing = (parkour) => req("/api/mc-ingest", { method: "POST", token: TOK, body: { parkour } });
    const e0 = (o = {}) => ({ course: "test", mc_uuid: PU(1), mc_name: "Nils", time_ms: 42123, set_at: "2026-10-30T11:00:00.000Z", ...o });
    ok((await req("/api/mc-ingest", { method: "POST", body: { parkour: [e0()] } })).s === 401, "Parkour-Ingest ohne Token → 401");
    let r = await ing([e0(), e0({ course: "tést" }), e0({ course: "a/b" }), e0({ course: "x".repeat(33) }), e0({ time_ms: 0 }), e0({ time_ms: -5 }), e0({ time_ms: 1.5 }), e0({ time_ms: "100" }), e0({ time_ms: 86400001 }), e0({ mc_uuid: "kaputt" }), e0({ mc_name: "<b>x</b>" }), e0({ set_at: "gestern" }), e0({ set_at: "2099-01-01T00:00:00Z" })]);
    ok(r.s === 200 && r.j.parkour === 1 && r.j.parkour_rejected === 12, "Validierung: 1 gültig, 12 abgelehnt", r.t);
    ok(sqlRows("SELECT COUNT(*) n FROM mc_parkour")[0].n === 1, "Nur gültiger Eintrag gespeichert");
    r = await ing([e0({ mc_uuid: PU(1).replace(/-/g, "").toUpperCase(), time_ms: 50000, set_at: "2026-10-30T12:00:00Z" })]);
    let row = sqlRows(`SELECT * FROM mc_parkour WHERE mc_uuid='${PU(1)}'`); ok(r.s === 200 && row.length === 1 && row[0].time_ms === 42123 && row[0].set_at === "2026-10-30T11:00:00.000Z", "Schlechtere Zeit überschreibt nicht (UUID normalisiert)", JSON.stringify(row));
    await ing([e0({ time_ms: 40000, set_at: "2026-10-30T12:30:00Z" })]); row = sqlRows(`SELECT * FROM mc_parkour WHERE mc_uuid='${PU(1)}'`); ok(row[0].time_ms === 40000 && row[0].set_at === "2026-10-30T12:30:00.000Z", "Bessere Zeit ersetzt", JSON.stringify(row));
    await ing([e0({ time_ms: 39000 }), e0({ time_ms: 45000 })]); ok(sqlRows(`SELECT time_ms FROM mc_parkour WHERE mc_uuid='${PU(1)}'`)[0].time_ms === 39000, "Duplikat im Payload: beste zählt");
    ok((await req("/api/mc-ingest", { method: "POST", token: TOK, body: { servers: {} } })).j.parkour === undefined && sqlRows("SELECT COUNT(*) n FROM mc_parkour")[0].n === 1, "Feld fehlt → keine Änderung");
    ok((await ing("kaputt")).j.parkour_rejected === 1, "parkour kein Array → abgelehnt, kein Fehler");
    const many = Array.from({ length: 12 }, (_, i) => e0({ mc_uuid: PU(10 + i), mc_name: "Spieler" + i, time_ms: 60000 + ((i * 7919) % 12) * 1000 + i }));
    many.push(e0({ course: "nether_run", mc_uuid: PU(2), mc_name: "Seller", time_ms: 61234, set_at: undefined }));
    r = await ing(many); ok(r.j.parkour === 13, "13 Einträge (Spieler ohne set_at ok)", r.t);
    const api = (await req("/api/mc-parkour")).j, L = api.courses.test;
    ok(L.length === 10 && L.every((x, i) => x.rank === i + 1 && (i === 0 || L[i - 1].time_ms <= x.time_ms)) && L[0].mc_name === "Nils" && L[0].time_ms === 39000, "Top 10 aufsteigend sortiert, max 10", JSON.stringify(L.map((x) => x.time_ms)));
    ok(api.courses.nether_run?.length === 1 && api.courses.nether_run[0].mc_uuid === PU(2), "Zweiter Kurs separat");
    const pg = await req("/parkour"); ok(pg.s === 200 && /\/bundle\/mc\.css\?v=/.test(pg.t) && pg.t.includes('href="/parkour"'), "GET /parkour → 200, im MC-Nav");
    ok(api.course_names?.test === "Test" && L[0].course_name === "Test" && api.course_icons?.test === "paper" && L[0].course_icon === "paper", "Ohne course_name/icon → Fallback hübsche Kurs-ID + paper", JSON.stringify(api.course_names));
    r = await ing([e0({ course: "cave_rush", mc_uuid: PU(3), mc_name: "Cave", time_ms: 30000, course_name: "  Cave\u0000  Rush  " }), e0({ course: "kurs1", mc_uuid: PU(4), time_ms: 31000, course_name: "<img src=x onerror=alert(1)>" }), e0({ course: "lang", mc_uuid: PU(5), time_ms: 32000, course_name: "x".repeat(60) }), e0({ course: "leer", mc_uuid: PU(6), time_ms: 33000, course_name: "   " }), e0({ course: "zahl", mc_uuid: PU(7), time_ms: 34000, course_name: 5 })]);
    ok(r.j.parkour === 5 && r.j.parkour_rejected === 0 && r.j.parkour_course_names === 3, "course_name optional, ungültig → Zeit zählt trotzdem", r.t);
    let cn = Object.fromEntries(sqlRows("SELECT course, course_name FROM mc_parkour_courses").map((x) => [x.course, x.course_name]));
    ok(cn.cave_rush === "Cave Rush" && cn.lang === "x".repeat(48) && !("leer" in cn) && !("zahl" in cn), "course_name getrimmt, Steuerzeichen raus, max 48", JSON.stringify(cn));
    await ing([e0({ course: "cave_rush", mc_uuid: PU(3), time_ms: 35000, course_name: "Cave Rush II" })]);
    let a2 = (await req("/api/mc-parkour")).j;
    ok(a2.course_names.cave_rush === "Cave Rush II" && a2.courses.cave_rush[0].course_name === "Cave Rush II" && a2.courses.cave_rush[0].time_ms === 30000 && a2.course_names.kurs1 === "<img src=x onerror=alert(1)>" && a2.course_names.leer === "Leer", "API: course_name aktualisierbar, Fallback hübsche ID, Rohtext (Escape erst beim Rendern)", JSON.stringify(a2.course_names));
    r = await ing([e0({ course: "Cave Rush", mc_uuid: PU(8), time_ms: 29000 }), e0({ course: " cave-rush ", mc_uuid: PU(9), time_ms: 28000 }), e0({ course: "CAVE_RUSH", mc_uuid: PU(8), time_ms: 27000 })]);
    a2 = (await req("/api/mc-parkour")).j;
    ok(r.j.parkour === 2 && Object.keys(a2.courses).filter((k) => k.includes("cave")).join() === "cave_rush" && a2.courses.cave_rush[0].time_ms === 27000 && a2.courses.cave_rush.length === 3, "Kurs-ID normalisiert: 'Cave Rush'/'cave-rush'/'CAVE_RUSH' → cave_rush", JSON.stringify(Object.keys(a2.courses)));
    r = await ing([e0({ course: "cave  rush", mc_uuid: PU(30), time_ms: 50000 }), e0({ course: "_cave_rush_", mc_uuid: PU(31), time_ms: 51000 })]);
    a2 = (await req("/api/mc-parkour")).j;
    ok(r.j.parkour === 2 && r.j.parkour_rejected === 0 && Object.keys(a2.courses).filter((k) => k.includes("cave")).join() === "cave_rush" && a2.courses.cave_rush.length === 5, "'cave  rush' und '_cave_rush_' → cave_rush", JSON.stringify(Object.keys(a2.courses)));
    ok(a2.courses.kurs1?.length === 1 && a2.courses.test.length === 10, "Alte IDs (kurs1, test) funktionieren weiter");
    // course_icon
    r = await ing([e0({ course: "icon_ok", mc_uuid: PU(40), time_ms: 60000, course_icon: "golden_boots" }), e0({ course: "icon_mc", mc_uuid: PU(41), time_ms: 60000, course_icon: " minecraft:GOLDEN_BOOTS " }), e0({ course: "icon_bad", mc_uuid: PU(42), time_ms: 60000, course_icon: "bad icon!" }), e0({ course: "icon_none", mc_uuid: PU(43), time_ms: 60000 })]);
    let ic = Object.fromEntries(sqlRows("SELECT course, course_icon, course_name FROM mc_parkour_courses WHERE course LIKE 'icon_%'").map((x) => [x.course, x]));
    ok(r.j.parkour === 4 && r.j.parkour_rejected === 0, "course_icon optional, Zeiten zählen", r.t);
    ok(ic.icon_ok?.course_icon === "golden_boots", "course_icon gültig gespeichert", JSON.stringify(ic));
    ok(ic.icon_mc?.course_icon === "golden_boots", "minecraft:GOLDEN_BOOTS → golden_boots", JSON.stringify(ic));
    ok(ic.icon_bad?.course_icon == null, "Ungültiges Icon 'bad icon!' bei neuem Kurs → nichts gespeichert (Anzeige paper)", JSON.stringify(ic));
    ok(!("icon_none" in ic), "Ohne Icon/Name → kein Kurs-Eintrag", JSON.stringify(ic));
    a2 = (await req("/api/mc-parkour")).j;
    ok(a2.course_icons.icon_ok === "golden_boots" && a2.course_icons.icon_bad === "paper" && a2.course_icons.icon_none === "paper" && a2.courses.icon_mc[0].course_icon === "golden_boots" && a2.course_names.icon_ok === "Icon Ok" && !Object.values(a2.course_names).some((n) => n.includes("_")), "API: course_icons + Fallback-Namen ohne Unterstrich", JSON.stringify(a2.course_names));
    await ing([e0({ course: "icon_ok", mc_uuid: PU(40), time_ms: 59000, course_name: "Icon Kurs" })]);
    ic = sqlRows("SELECT course_icon, course_name FROM mc_parkour_courses WHERE course='icon_ok'")[0];
    ok(ic.course_icon === "golden_boots" && ic.course_name === "Icon Kurs", "Nur Name gesendet → Icon bleibt", JSON.stringify(ic));
    r = await ing([e0({ course: "icon_ok", mc_uuid: PU(40), time_ms: 59000, course_icon: "bad icon!" })]);
    ic = sqlRows("SELECT course_icon FROM mc_parkour_courses WHERE course='icon_ok'")[0];
    ok(r.j?.parkour === 1 && ic.course_icon === "golden_boots", "Ungültiges Icon 'bad icon!' → gespeichertes golden_boots bleibt", JSON.stringify(ic) + r.t);
    await ing([e0({ course: "cave_rush", mc_uuid: PU(3), time_ms: 35000, course_icon: "feather" })]);
    ok((await req("/api/mc-parkour")).j.course_names.cave_rush === "Cave Rush II", "Nur Icon gesendet → Name bleibt");
    await ing([e0({ course: "house_climb", mc_uuid: PU(50), mc_name: "Kai", time_ms: 7896, course_name: "house_climb", course_icon: "paper" })]);
    let hc = (await req("/api/mc-parkour")).j;
    ok(hc.course_names.house_climb === "House Climb" && hc.courses.house_climb[0].course_name === "House Climb" && hc.course_icons.house_climb === "ladder" && hc.courses.house_climb[0].course_icon === "ladder", "house_climb: Slug und paper → House Climb + Leiter", JSON.stringify({ n: hc.course_names.house_climb, i: hc.course_icons.house_climb }));
    let raw = sqlRows("SELECT course_name, course_icon FROM mc_parkour_courses WHERE course='house_climb'")[0];
    ok(raw.course_name === "house_climb" && raw.course_icon === "paper", "house_climb: Rohdaten bleiben Slug und paper", JSON.stringify(raw));
    await ing([e0({ course: "house_climb", mc_uuid: PU(50), time_ms: 7000, course_icon: "oak_stairs" })]);
    ok((await req("/api/mc-parkour")).j.course_icons.house_climb === "oak_stairs", "house_climb: echtes Icon schlägt den Leiter-Fallback");
    await ing([e0({ course: "house_climb", mc_uuid: PU(50), time_ms: 7000, course_icon: "paper" })]);
    ok((await req("/api/mc-parkour")).j.course_icons.house_climb === "ladder" && (await req("/api/mc-parkour")).j.course_names.house_climb === "House Climb", "house_climb: paper wieder → Leiter, Name bleibt House Climb");
    { const q = await req("/parkour?course=cave_rush"); ok(q.s === 200 && q.t.includes("/api/mc-parkour") && !q.t.includes("onerror=alert"), "GET /parkour?course=… → 200, Name nicht im Server-HTML"); }
    { const m = await req("/parkour", { testHost: "nwebnotfound.dev" }); ok(!(m.s === 200 && m.t.includes("/api/mc-parkour")), "/parkour nur auf mc-Domain", m.s); }
  }
  console.log("7) Seiten");
  for (const p of ["/", "/markt", "/markt/diamond", "/markt/elytra", "/markt/copper_ingot", "/shops", "/shops/s1", "/auktionen", "/auktionen/a1", "/leaderboards", "/spieler", "/spieler/Nils", "/profile", "/wiki", "/wiki/befehle", "/parkour", "/vip"]) { const x = await req(p); ok(x.s === 200 && /\/bundle\/mc\.css\?v=/.test(x.t), "GET " + p + " → 200", x.s); }
  ok((await req("/bestenlisten")).s === 301, "/bestenlisten → 301 /leaderboards");
  ok((await req("/markt")).t.includes('autocomplete="off"'), "Suchfeld ohne Autofill");
  console.log("7b) Hub: Shell, Sprache, Weiterleitungen");
  {
    const hub = (path, opt = {}) => req(path, { testHost: "nwebnotfound.dev", ...opt });
    const extUrls = (html) => [...html.matchAll(/(?:href|src)="(https?:\/\/[^"]+)"/g)].map((m) => m[1])
      .filter((u) => !/^https:\/\/(github\.com\/NwebNotFound|x\.com\/NwebNotFound|mc\.nwebnotfound\.dev|nwebnotfound\.dev)(\/|$)/.test(u));
    const home = await hub("/", { headers: { "accept-language": "de-DE,de;q=0.9,en;q=0.8" } });
    ok(home.s === 200 && /<html lang="de" class="no-js nwebos">/.test(home.t), "GET / → 200, NwebOS, <html lang=de> aus Accept-Language", home.s);
    ok(home.t.includes('src="/design/summer-theme.js?v=') && home.t.indexOf("summer-theme.js") < home.t.indexOf("/design/nwebos.css?v="), "NwebOS lädt das Themeskript vor dem Stylesheet (Nacht ohne Aufblitzen)");
    ok(home.t.includes('<a class="skip" href="#apps">') && home.t.includes('<main id="apps">'), "Skip-Link und Hauptbereich vorhanden");
    ok(home.t.includes('hreflang="de"') && home.t.includes('hreflang="en"') && home.t.includes('hreflang="x-default" href="https://nwebnotfound.dev/"'), "hreflang de/en/x-default gesetzt");
    { const ext = extUrls(home.t).filter((u) => !/^https:\/\/cdn\.discordapp\.com\/(avatars|embed\/avatars)\//.test(u));   // Discord avatars of guestbook entries (rule 10)
      ok(ext.length === 0, "keine fremden Requests (kein CDN, kein Tracker, keine externen Schriften; nur Discord-Avatare)", ext.slice(0, 3).join(" ")); }
    const en = await hub("/", { headers: { "accept-language": "en-GB,en;q=0.9" } });
    ok(/<html lang="en" class="no-js nwebos">/.test(en.t) && en.t.includes("What’s new"), "Accept-Language en → englische Oberfläche");
    ok(en.t.includes('<a href="/de" hreflang="de" lang="de">DE</a>') && en.t.includes('<a href="/en" hreflang="en" lang="en" aria-current="true">EN</a>'), "Sprachumschalter verlinkt beide Sprachen und markiert die aktuelle");
    const bare = await hub("/");
    ok(/<html lang="de"/.test(bare.t), "ohne Accept-Language → Deutsch als Standard");
    ok(bare.s === 200, "/ leitet nicht um (kein Redirect-Loop)", bare.s);
    ok(/<html lang="en"/.test((await hub("/", { cookie: "nnf_lang=en", headers: { "accept-language": "de-DE,de;q=0.9" } })).t), "Cookie nnf_lang=en schlägt Accept-Language");
    const deAbout = await hub("/de/about"), enAbout = await hub("/en/about");
    ok(deAbout.s === 200 && /<html lang="de"/.test(deAbout.t) && deAbout.t.includes('data-app="about"'), "/de/about → 200, deutsch, Über-mich-Fenster", deAbout.s);
    ok(enAbout.s === 200 && /<html lang="en"/.test(enAbout.t) && enAbout.t.includes("placeholder"), "/en/about → 200, englisch");
    ok((deAbout.h.get("set-cookie") || "").includes("nnf_lang=de") && (enAbout.h.get("set-cookie") || "").includes("nnf_lang=en"), "Sprachpräfix setzt das Cookie nnf_lang", deAbout.h.get("set-cookie"));
    ok((await hub("/en")).s === 200 && /<html lang="en"/.test((await hub("/en")).t), "/en (ohne Schluss-Slash) → 200, englisch");
    // Windows answer under both prefixes (no more 302 to an old page); an unknown prefixed path goes to its bare 404.
    for (const p of ["/de/chirp", "/en/chirp", "/en/portfolio"]) {
      const r = await hub(p);
      ok(r.s === 200 && r.t.includes(`<html lang="${p.slice(1, 3)}" class="no-js nwebos">`) && (r.h.get("set-cookie") || "").includes(`nnf_lang=${p.slice(1, 3)}`), `${p} → 200 Fenster in der Sprache, merkt sie sich`, `${r.s} ${r.h.get("set-cookie")}`);
    }
    for (const p of ["/de/unbekannt"]) {
      const r = await hub(p), want = p.slice(3);
      ok(r.s === 302 && (r.h.get("location") || "") === `https://nwebnotfound.dev${want}` && /no-store/.test(r.h.get("cache-control") || ""), `${p} → 302 no-store ${want} (Hub-fremde Route ohne Präfix, nie aus dem Cache)`, `${r.s} ${r.h.get("location")} ${r.h.get("cache-control")}`);
      ok((r.h.get("set-cookie") || "").includes(`nnf_lang=${p.slice(1, 3)}`), `${p} merkt sich die Sprache (DE/EN-Schalter bleibt auf der Seite)`, r.h.get("set-cookie"));
    }
    for (const p of ["/", "/about", "/music", "/writing"]) {
      const r = await hub(p);
      ok(r.s === 200 && r.t.includes("/design/nwebos.css?v="), `NwebOS-Route ${p} → 200`, r.s);
    }
    // Rezensionen wurden am 04.11.2026 entfernt: die Route liefert die normale 404-Seite, die
    // Sprachvarianten laufen über den üblichen 302 (no-store) auf den präfixlosen Pfad.
    {
      const gone = await hub("/reviews");
      const goneDe = await hub("/de/reviews");
      const goneEn = await hub("/en/reviews");
      ok(gone.s === 404 && gone.t.includes("Fehler 404") && !gone.t.includes("sm-root"), "/reviews → normale 404-Seite", gone.s);
      ok(goneDe.s === 302 && (goneDe.h.get("location") || "") === "https://nwebnotfound.dev/reviews", "/de/reviews → 302 auf /reviews", goneDe.s);
      ok(goneEn.s === 302 && (goneEn.h.get("location") || "") === "https://nwebnotfound.dev/reviews", "/en/reviews → 302 auf /reviews", goneEn.s);
      ok(!gone.t.includes("Rezensionen") && !(await hub("/")).t.includes("Rezensionen") && !(await hub("/about")).t.includes("Rezensionen"), "nirgends mehr ein Rezensionen-Link");
    }
    const soon = await hub("/en/music");
    ok(soon.s === 200 && soon.t.includes('<html lang="en"') && soon.t.includes('data-app="music"'), "/en/music → 200, Musik-Fenster auf Englisch");
    ok(!/>[^<]*(undefined|\{[a-z_]+\})[^<]*</.test(deAbout.t) && !/>[^<]*(undefined|\{[a-z_]+\})[^<]*</.test(soon.t), "keine Rohkeys oder {Platzhalter} im sichtbaren Text");
    const port = await hub("/portfolio");
    ok(port.s === 200 && port.t.includes('data-app="portfolio"') && !port.t.includes('id="projekte"'), "/portfolio → 200, Projekte-Fenster (keine alte Seite)");
    { const gb = await hub("/chirp?tab=guestbook"); ok(gb.s === 200 && gb.t.includes('data-app="chirp"') && gb.t.includes('<div class="chirp" data-chirp data-f="guestbook" data-view="">') && /<a href="\/chirp\?f=guestbook" data-ch-f="guestbook" aria-current="page">/.test(gb.t) && !gb.t.includes("u-bar"), "/chirp?tab=guestbook → 200, Chirp mit Gästebuch-Filter (keine alte Seite)"); }
    // Chirp: every old address lands on the right tab with one permanent redirect; query and language stay.
    for (const [from, to] of [["/changelog", "/chirp"], ["/de/changelog", "/de/chirp"], ["/en/changelog", "/en/chirp"], ["/changelog?area=cardbound", "/chirp?area=cardbound"],
      ["/en/changelog?area=server", "/en/chirp?area=server"], ["/guestbook", "/chirp?tab=guestbook"], ["/de/guestbook", "/de/chirp?tab=guestbook"], ["/en/guestbook", "/en/chirp?tab=guestbook"],
      ["/guestbook?login=failed", "/chirp?login=failed&tab=guestbook"]]) {
      const r = await hub(from);
      ok(r.s === 301 && r.h.get("location") === to, `Chirp: ${from} → 301 ${to}`, `${r.s} ${r.h.get("location")}`);
    }
    // One timeline: the address picks the filter (links, aria-current) or a tool view; the server hides the rest without JavaScript.
    for (const [path, f, view] of [["/chirp", "all", ""], ["/en/chirp?tab=changelog", "updates", ""], ["/chirp?area=server", "updates", ""], ["/en/chirp?area=pixelwall", "updates", ""],
      ["/chirp?f=music", "music", ""], ["/de/chirp?tab=guestbook", "guestbook", ""], ["/chirp?f=following", "following", ""], ["/chirp?f=nope", "all", ""], ["/en/chirp?tab=rss", "all", "rss"], ["/chirp?tab=search&q=blog", "all", "search"], ["/en/chirp?tab=saved", "all", "saved"]]) {
      const r = await hub(path), lang = path.startsWith("/en") ? "/en" : path.startsWith("/de") ? "/de" : "";
      const cur = [...r.t.matchAll(/<a [^>]*data-ch-f="(\w+)"[^>]*aria-current="page"/g)].map((m) => m[1]), tools = [...r.t.matchAll(/<a class="ch-tool"[^>]*data-ch-view="(\w+)"[^>]*aria-current="page"/g)].map((m) => m[1]);
      const open = [...r.t.matchAll(/<section class="ch-pane" data-ch-pane="(\w+)">/g)].map((m) => m[1]), shut = [...r.t.matchAll(/<section class="ch-pane" data-ch-pane="(\w+)" hidden>/g)].map((m) => m[1]);
      const want = view || "home";
      ok(r.s === 200 && r.t.includes(`<div class="chirp" data-chirp data-f="${f}" data-view="${view}">`) && (view ? cur.length === 0 && tools.join() === view : cur.join() === f && tools.length === 0) && open.join() === want && shut.length === 3 && !shut.includes(want),
        `Chirp: ${path} → ${view ? "Ansicht " + view : "Filter " + f} ohne JavaScript`, `${r.s} filter=${cur} tool=${tools} open=${open} shut=${shut}`);
    }
    { const r = await hub("/en/chirp?f=games"), nav = r.t.match(/<nav class="ch-tabs" aria-label="Chirp">([\s\S]*?)<\/nav>/)?.[1] || "";
      const links = [...nav.matchAll(/<a href="([^"]*)" data-ch-f="(\w+)"/g)].map((m) => m[2] + "=" + m[1]), tools = [...nav.matchAll(/<a class="ch-tool" href="([^"]*)"[^>]*data-ch-view="(\w+)"[^>]*aria-label="([^"]+)"/g)].map((m) => m[2] + "=" + m[1] + "|" + m[3]);
      ok(links.join() === "all=/en/chirp,following=/en/chirp?f=following,games=/en/chirp?f=games,music=/en/chirp?f=music,reading=/en/chirp?f=reading,updates=/en/chirp?f=updates,guestbook=/en/chirp?f=guestbook" && tools.join() === "search=/en/chirp?tab=search|Search,saved=/en/chirp?tab=saved|Saved,rss=/en/chirp?tab=rss|Subscribe (RSS)" && !/role="tab"|data-ch-tab|aria-selected/.test(r.t),
        "Chirp: Filter und Werkzeuge sind gewöhnliche Links (Sprache bleibt), keine Tab-Rollen mehr", links.join() + " " + tools.join()); }
    // The server applies the filter: other rows and empty days get the hidden attribute, the chosen ones stay.
    { const shown = (t, f) => [...t.matchAll(/<li data-f="(\w+)"/g)].map((m) => m[1]).filter((x) => !f || x === f).length, cut = (t) => [...t.matchAll(/<li hidden data-f="(\w+)"/g)].map((m) => m[1]);
      const all = await hub("/chirp"), upd = await hub("/chirp?f=updates"), gb = await hub("/chirp?f=guestbook"), fol = await hub("/chirp?f=following");
      ok(shown(all.t) > 0 && cut(all.t).length === 0 && shown(upd.t) > 0 && shown(upd.t) === shown(upd.t, "updates") && cut(upd.t).every((x) => x !== "updates") && shown(gb.t) === shown(gb.t, "guestbook") && cut(gb.t).length > 0 && shown(fol.t) === 0 && cut(fol.t).length === cut(all.t).length + shown(all.t),
        "Chirp: der Filter gilt auch ohne JavaScript (andere Zeilen hidden, Gefolgt leer bis JS)", `all=${shown(all.t)}/${cut(all.t).length} upd=${shown(upd.t)} gb=${shown(gb.t)} fol=${shown(fol.t)}`);
      const dayHidden = (t) => [...t.matchAll(/<li hidden data-ch-fs="([\w ]*)"[^>]*>/g)].length;
      ok(dayHidden(all.t) === 0 && dayHidden(gb.t) > 0, "Chirp: Tage ohne Zeile des Filters sind ohne JavaScript ausgeblendet", `${dayHidden(all.t)} ${dayHidden(gb.t)}`); }
    // A permalink shows the row on All, marked, whatever the filter says.
    { const r = await hub("/chirp?f=music&post=gb-9999999");
      ok(r.s === 200 && r.t.includes("ch-gone") && r.t.includes('data-f="music"'), "Chirp: Permalink auf einen fehlenden Beitrag → 200 mit Hinweis statt Fehler", r.s); }
    { const rss = await hub("/en/chirp?tab=rss"), urls = [...rss.t.matchAll(/data-copy-feed="([^"]+)"/g)].map((m) => m[1]);
      ok(urls.length === 15 && urls.includes("https://nwebnotfound.dev/en/changelog/nwebos/feed.xml") && urls.includes("https://nwebnotfound.dev/en/changelog/feed.xml") && urls.includes("https://cardbound.nwebnotfound.dev/feeds/patch-notes.xml") && !urls.some((u) => /guestbook/.test(u)), "Chirp RSS: 15 bestehende Feeds, keiner fürs Gästebuch", urls.join(" "));
      for (const u of urls.filter((u) => u.startsWith("https://nwebnotfound.dev/"))) { const f = await hub(u.slice("https://nwebnotfound.dev".length)); ok(f.s === 200 && /application\/rss\+xml/.test(f.h.get("content-type") || "") && checkWellFormed(f.t).ok && f.t.includes(`<atom:link href="${u}" rel="self"`), `Chirp RSS: ${u} existiert, ist wohlgeformt und nennt sich selbst`, f.s); }
      ok((await hub("/changelog/guestbook/feed.xml")).s === 404 && (await hub("/changelog/constructor/feed.xml")).s === 404 && !(await req("/changelog/music/feed.xml")).t.includes("<rss"), "Themen-Feeds: nur bekannte Themen, nur auf der Hauptdomain"); }
    // Your feed (T-86): what a visitor follows in Chirp as one feed. One canonical address per selection, the other feeds' rows.
    { const items = (t) => t.split("<item>").slice(1), fld = (i, n) => new RegExp(`<${n}[^>]*>([^<]*)</${n}>`).exec(i)?.[1];
      const ids = (t) => items(t).map((i) => fld(i, "guid") + "|" + fld(i, "pubDate") + "|" + fld(i, "title"));
      const mine = await hub("/chirp/feed.xml?f=music,pixelwall"), cond = await hub("/chirp/feed.xml?f=music,pixelwall", { headers: { "if-none-match": mine.h.get("etag") || "x" } });
      // the site's own rows exist in the local database (music and pixel wall may be empty here)
      const rows2 = await hub("/chirp/feed.xml?f=pixelwall,website"), topicW = await hub("/changelog/nwebos/feed.xml"), topicP = await hub("/changelog/pixelwall/feed.xml");
      const union = new Set([...ids(topicW.t), ...ids(topicP.t)]);
      ok(items(rows2.t).length > 0 && items(rows2.t).length === Math.min(30, union.size) && ids(rows2.t).every((k) => union.has(k)) && new Set(ids(rows2.t)).size === items(rows2.t).length, "Dein Feed: dieselben Einträge, GUIDs und Daten wie die Themen-Feeds NwebOS und Pixelwand", `${items(rows2.t).length} vs ${union.size}`);
      ok(mine.s === 200 && /^application\/rss\+xml; charset=utf-8$/.test(mine.h.get("content-type") || "") && checkWellFormed(mine.t).ok && /no-cache/.test(mine.h.get("cache-control") || "") && !/no-store|private|max-age/.test(mine.h.get("cache-control") || "")
        && !!mine.h.get("etag") && mine.t.includes('<atom:link href="https://nwebnotfound.dev/chirp/feed.xml?f=music,pixelwall" rel="self" type="application/rss+xml"/>') && mine.t.includes("<title>Dein Feed: Musik, Pixelwand – NwebNotFound</title>") && cond.s === 304,
        "Dein Feed: RSS, wohlgeformt, Selbstlink, ETag (304), Cache-Control", `${mine.s} ${mine.h.get("content-type")} ${mine.h.get("cache-control")} ${cond.s}`);
      const en = await hub("/en/chirp/feed.xml?f=music"), atom = await hub("/chirp/atom.xml?f=pixelwall,website"), atomEn = await hub("/en/chirp/atom.xml?f=music");
      ok(en.s === 200 && en.t.includes("<language>en</language>") && en.t.includes("<title>Your feed: Music – NwebNotFound</title>") && en.t.includes("https://nwebnotfound.dev/en/chirp/feed.xml?f=music") && /<link>https:\/\/nwebnotfound\.dev\/en\/chirp<\/link>/.test(en.t), "Dein Feed: englische Fassung unter /en/", en.s);
      ok(atom.s === 200 && /^application\/atom\+xml; charset=utf-8$/.test(atom.h.get("content-type") || "") && checkWellFormed(atom.t).ok && atom.t.includes('<link rel="self" type="application/atom+xml" href="https://nwebnotfound.dev/chirp/atom.xml?f=pixelwall,website"/>')
        && atom.t.split("<entry>").length - 1 === items(rows2.t).length && atom.t.split("<entry>").length > 1 && atomEn.s === 200 && atomEn.t.includes('xml:lang="en"'), "Dein Feed: Atom mit denselben Einträgen, wohlgeformt (DE/EN)", `${atom.s} ${atom.h.get("content-type")}`);
      const canon = async (path, to) => { const r = await hub(path); return r.s === 301 && r.h.get("location") === to; };
      ok(await canon("/chirp/feed.xml?f=pixelwall,music", "/chirp/feed.xml?f=music,pixelwall") && await canon("/chirp/feed.xml?f=music,music", "/chirp/feed.xml?f=music") && await canon("/chirp/feed.xml?f=music%2Cpixelwall", "/chirp/feed.xml?f=music,pixelwall")
        && await canon("/chirp/feed.xml?f=music&utm_source=x", "/chirp/feed.xml?f=music") && await canon("/de/chirp/feed.xml?f=music", "/chirp/feed.xml?f=music") && await canon("/en/chirp/atom.xml?f=music,blog,music", "/en/chirp/atom.xml?f=blog,music"),
        "Dein Feed: nur die kanonische Adresse (sortiert, ohne Wiederholung, ohne Zusatzparameter, ohne /de/) wird ausgeliefert, alles andere 301");
      const bad = await Promise.all(["/chirp/feed.xml", "/chirp/feed.xml?f=", "/chirp/feed.xml?f=guestbook", "/chirp/feed.xml?f=music,guestbook", "/chirp/feed.xml?f=constructor", "/chirp/feed.xml?f=Music", "/en/chirp/atom.xml?f=%3Cscript%3E", "/chirp/feed.xml?f=" + "music,".repeat(60)].map((u) => hub(u)));
      ok(bad.every((r) => r.s === 400 && /text\/plain/.test(r.h.get("content-type") || "") && /no-store/.test(r.h.get("cache-control") || "")), "Dein Feed: unbekannte Quelle, Gästebuch und leere Auswahl → 400 ohne Cache", bad.map((r) => r.s).join());
      const head = await hub("/chirp/feed.xml?f=music", { method: "HEAD" }), post = await hub("/chirp/feed.xml?f=music", { method: "POST" }), mc = await req("/chirp/feed.xml?f=music");
      ok(head.s === 200 && head.t === "" && post.s === 405 && mc.s !== 200, "Dein Feed: HEAD ohne Inhalt, POST 405, nicht auf mc.", `${head.s} ${post.s} ${mc.s}`);
      const all = await hub("/chirp/feed.xml?f=blog,cardbound,music,pixelwall,server,stories,website");
      ok(all.s === 200 && items(all.t).length <= 30 && !/<category>(?:G[aä]stebuch|Guestbook)</.test(all.t) && !all.t.includes("e2e-ausblenden"), "Dein Feed: höchstens 30 Einträge, nie Gästebuch", `${items(all.t).length}`); }
    const mcHome = await req("/");
    ok(mcHome.s === 200 && mcHome.t.includes("Kein offizielles Minecraft-Produkt") && !mcHome.t.includes("sm-root") && mcHome.t.includes('data-app="status"'), "mc.nwebnotfound.dev / = Block Edition, Status-Fenster mit Rechtshinweis (kein Hub-Theme, Regression)");
  }
  console.log("7b2) NwebOS Block Edition (mc.*)");
  {
    // every mc address is a page load whose own window holds the old page body (data-live), with the shell around it
    for (const p of [...MC_APPS.map((a) => a.path), "/bestellungen", "/wiki/regeln", "/spieler/Steve"]) {
      const r = await req(p), k = mcAppFor(p).k;
      ok([200, 404].includes(r.s) && r.t.includes('class="no-js nwebos edb mc"') && r.t.includes(`data-app="${k}"`) && r.t.includes(" data-live ") && r.t.includes('data-os-nav="page"')
        && r.t.includes("Kein offizielles Minecraft-Produkt") && r.t.includes('href="https://nwebnotfound.dev/" data-os-switch="main"') && !r.t.includes("{{UNAV") && (r.t.match(/<main[ >]/g) || []).length === 1,
        `Block Edition ${p}: Fenster ${k} mit Seiteninhalt, Rechtshinweis, Hauptseite-Wechsel`, String(r.s));
    }
    { const v = await req("/vip"); ok(v.t.includes('<meta property="og:title" content="VIP · NwebNotFound MC">') && /<meta property="og:description" content="[^"]+">/.test(v.t), "Block Edition: og:title/og:description bleiben (Link-Vorschau)"); }
    ok(mcAppFor("/wiki/x").k === "wiki" && mcAppFor("/abholungen").k === "konto" && mcAppFor("/wikiz") === null, "mcAppFor: Unterseiten gehören zu ihrer App");
    const main = await req("/", { testHost: "nwebnotfound.dev" });
    ok(main.t.includes('data-os-switch="mc"') && main.t.includes("/design/nwebos-mc.js"), "Hauptseite: Minecraft-Server-Icon wechselt zur Block Edition (Übergang)");
  }
  console.log("7c) Hub: Writing (Fixture-Build)");
  {
    const hub = (path, opt = {}) => req(path, { testHost: "nwebnotfound.dev", ...opt });
    // The committed index (no real content yet) must render the writing empty state. `CONTENT` was
    // imported before the fixture build overwrote the file, so this is the committed state.
    const committed = CONTENT.writing.filter((w) => !w.draft && !w.archived).length;
    if (committed === 0) {   // the Texte window's empty state (no real content yet)
      const empty = osWritingWin("de", [], []);
      ok(empty.includes("lib-empty") && empty.includes("Roman") && empty.includes("/writing/feed.xml") && !empty.includes("class=\"chs\""), "Leerzustand Texte-Fenster (committed build, kein Inhalt)");
    }
    ok((await hub("/writing/does-not-exist")).s === 404, "unbekannter Text → 404-Fenster");

    const list = await hub("/writing");
    // Texte window (NwebOS only since fix/nwebos-no-optout): the series with its chapters, short texts below; no
    // kind/tag filters any more (Planner default), drafts never.
    ok(list.s === 200 && list.t.includes('data-app="writing"') && list.t.includes("TEST FIXTURE Chapter one") && list.t.includes("TEST FIXTURE Hello world"), "GET /writing → 200, Texte-Fenster mit Serie und Kurztexten", list.s);
    ok(list.t.includes("TEST FIXTURE English post") && !list.t.includes("TEST FIXTURE Draft post"), "Texte: kein draft");
    const en = await hub("/en/writing");
    ok(en.s === 200 && /<html lang="en"/.test(en.t) && en.t.includes("Short texts"), "/en/writing → englische Oberfläche", en.s);

    const post = await hub("/writing/test-fixture-hello");
    ok(post.s === 200 && post.t.includes('data-app="text"') && post.t.includes("TEST FIXTURE Hello world") && post.t.includes('<article class="page"') && post.t.includes("Min. Lesezeit"), "Text → 200 im Text-Fenster mit Reader und Lesezeit", post.s);
    ok(post.t.includes("<h2>Eine Zwischenüberschrift</h2>") && post.t.includes("<ul><li>erster Punkt</li>") && post.t.includes("<pre><code"), "Markdown ist vorgerendert (h2, Liste, Codeblock)");
    ok(post.t.includes('<article class="page" lang="de">'), "Text: Reader-Sprache");
    ok(!post.t.includes("Original auf") && !post.t.includes("Original in"), "deutscher Text, deutsche Hülle → kein Original-Hinweis");
    const enPostDe = await hub("/de/writing/test-fixture-english");
    ok(enPostDe.s === 200 && enPostDe.t.includes("Original auf Englisch."), "englischer Text in deutscher Hülle → Hinweis", enPostDe.s);
    ok(!(await hub("/en/writing/test-fixture-english")).t.includes('<p class="arch" role="note" lang='), "englischer Text in englischer Hülle → kein Hinweis-Banner");
    ok((await hub("/writing/test-fixture-draft")).s === 404, "draft ist auch über den direkten Link nicht erreichbar");
    const arch0 = await hub("/writing/test-fixture-chapter-3"), arch = await hub("/writing/test-fixture-serie/3");
    ok(arch0.s === 302 && arch0.h.get("location") === "/writing/test-fixture-serie/3" && arch.s === 200 && arch.t.includes("wurde archiviert"), "archived: direkter Link führt zum Kapitel-Fenster + Hinweis", `${arch0.s} ${arch0.h.get("location")} ${arch.s}`);

    // Planner 08.11.: shared series/tag links open the Texte window pre-filtered, with a clearable chip (one filter)
    const series = await hub("/writing/series/test-fixture-serie");
    ok(series.s === 200 && series.t.includes('data-app="writing"') && series.t.includes('<p class="fchip" role="status"><span>Serie: Test Fixture Series</span><a href="/writing"') && series.t.includes("Chapter three (archived)") && !series.t.includes("TEST FIXTURE Hello world"), "Serien-Link → Texte-Fenster gefiltert auf die Serie, Chip zum Entfernen, inkl. archiviertem Kapitel", series.s);
    ok((await hub("/writing/series/gibt-es-nicht")).s === 404, "unbekannte Serie → 404-Fenster");
    const tagged = await hub("/writing?tag=fixtures"), notag = await hub("/writing?tag=kein-treffer");
    ok(tagged.s === 200 && tagged.t.includes("<span>#fixtures</span>") && tagged.t.includes("TEST FIXTURE Hello world") && notag.t.includes("Nichts mit diesem Stichwort."), "?tag= → Texte-Fenster gefiltert, Chip; ohne Treffer erklärt", tagged.s);
    ok((await hub("/writing?tag=%3Cscript%3E")).t.includes("<span>#&lt;script&gt;</span>"), "Tag im Chip ist escaped");
    const ch2 = await hub("/writing/test-fixture-serie/2");
    ok(ch2.s === 200 && ch2.t.includes('href="/writing/test-fixture-serie/1"') && ch2.t.includes('href="/writing/test-fixture-serie/3"'), "Kapitel: Vorheriges/Nächstes", ch2.s);
    { const r = await hub("/de/writing/test-fixture-chapter-2"); ok(r.s === 302 && r.h.get("location") === "/de/writing/test-fixture-serie/2", "/de/writing/<kapitel-slug> → 302 Kapitel-Fenster, Präfix bleibt", `${r.s} ${r.h.get("location")}`); }

    const unsafe = await hub("/writing/test-fixture-unsafe");
    ok(unsafe.s === 200 && unsafe.t.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"), "unsafe: Rohes HTML ist escaped", unsafe.s);
    ok(!/<script(?![^>]*\ssrc=)(?![^>]*type="application\/json")/i.test(unsafe.t) && !/<img[^>]*\son[a-z]+\s*=/i.test(unsafe.t), "unsafe: kein Live-Script, kein Event-Handler");
    ok(!/href="javascript:/i.test(unsafe.t) && !/href="data:/i.test(unsafe.t), "unsafe: kein javascript:-/data:-Link");
    ok(unsafe.t.includes('<img src="/content-assets/placeholder.svg"'), "unsafe: erlaubtes lokales Bild wird gerendert");
    ok(!/evil\.example/.test(unsafe.t), "unsafe: externes Bild wird verworfen");
    ok(!(await req("/writing")).t.includes("TEST FIXTURE"), "Writing erscheint nicht auf mc.nwebnotfound.dev");
  }
  console.log("7d) Hub: Feeds (Fixture-Build)");
  {
    const hub = (path, opt = {}) => req(path, { testHost: "nwebnotfound.dev", ...opt });
    const rss = await hub("/writing/feed.xml");
    ok(rss.s === 200 && (rss.h.get("content-type") || "") === "application/rss+xml; charset=utf-8", "GET /writing/feed.xml → 200 mit RSS-Content-Type", `${rss.s} ${rss.h.get("content-type")}`);
    ok(rss.t.startsWith('<?xml version="1.0" encoding="utf-8"?>') && rss.t.includes('<rss version="2.0"'), "RSS 2.0 mit XML-Deklaration");
    ok(checkWellFormed(rss.t).ok, "RSS ist wohlgeformtes XML", JSON.stringify(checkWellFormed(rss.t).errors));
    ok(rss.t.includes("TEST FIXTURE Hello world") && rss.t.includes("TEST FIXTURE Chapter one"), "Feed enthält veröffentlichte Blog- und Story-Einträge");
    ok(!rss.t.includes("TEST FIXTURE Draft post") && !rss.t.includes("TEST FIXTURE Chapter three"), "Feed ohne draft und ohne archived");
    ok(rss.t.includes('<guid isPermaLink="true">https://nwebnotfound.dev/de/writing/test-fixture-hello</guid>'), "GUID ist der stabile Permalink");
    ok(rss.t.includes("<lastBuildDate>Sat, 07 Nov 2026 00:00:00 GMT</lastBuildDate>") || /<lastBuildDate>[A-Z][a-z]{2}, \d\d [A-Z][a-z]{2} \d{4} 00:00:00 GMT<\/lastBuildDate>/.test(rss.t), "lastBuildDate ist RFC 822");
    ok(rss.h.get("cache-control") === "public, max-age=300" && !!rss.h.get("etag") && !!rss.h.get("last-modified"), "Cache-Control, ETag und Last-Modified gesetzt", `${rss.h.get("cache-control")} ${rss.h.get("etag")} ${rss.h.get("last-modified")}`);
    const cached = await hub("/writing/feed.xml", { headers: { "if-none-match": rss.h.get("etag") } });
    ok(cached.s === 304 && !cached.t, "If-None-Match mit dem ETag → 304 ohne Body", `${cached.s} ${cached.t.slice(0, 40)}`);
    ok((await hub("/writing/feed.xml", { headers: { "if-none-match": '"veraltet"' } })).s === 200, "fremder ETag → 200");

    const atom = await hub("/writing/atom.xml");
    ok(atom.s === 200 && (atom.h.get("content-type") || "") === "application/atom+xml; charset=utf-8", "GET /writing/atom.xml → 200 mit Atom-Content-Type", `${atom.s} ${atom.h.get("content-type")}`);
    ok(atom.t.includes('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="de">') && atom.t.includes("<updated>") && checkWellFormed(atom.t).ok, "Atom 1.0, xml:lang, updated, wohlgeformt");
    ok(atom.t.includes('<content type="html">') && atom.t.includes("&lt;p&gt;"), "Atom liefert escaped HTML als content");

    const blogFeed = await hub("/writing/blog/feed.xml");
    ok(blogFeed.s === 200 && blogFeed.t.includes("TEST FIXTURE Hello world") && !blogFeed.t.includes("TEST FIXTURE Chapter one"), "Blog-Feed enthält nur Blog-Beiträge", blogFeed.s);
    ok(blogFeed.t.includes("TEST FIXTURE English post") && blogFeed.t.includes('<link>https://nwebnotfound.dev/en/writing/test-fixture-english</link>'), "englischer Beitrag verlinkt seine Sprach-URL");
    const storyFeed = await hub("/writing/stories/feed.xml");
    ok(storyFeed.s === 200 && storyFeed.t.includes("Chapter one") && !storyFeed.t.includes("TEST FIXTURE Hello world") && !storyFeed.t.includes("Chapter three"), "Story-Feed: nur nicht-archivierte Kapitel", storyFeed.s);
    ok(storyFeed.t.includes("<![CDATA[") && storyFeed.t.includes("Weiterlesen"), "Story-Eintrag: Auszug plus Link (kein Volltext)");
    const seriesFeed = await hub("/writing/series/test-fixture-serie/feed.xml");
    ok(seriesFeed.s === 200 && seriesFeed.t.includes("Chapter two") && seriesFeed.t.includes("Serie: Test Fixture Series"), "Serien-Feed mit Serientitel", seriesFeed.s);
    ok((await hub("/writing/series/test-fixture-serie/atom.xml")).s === 200, "Serie hat auch einen Atom-Feed");
    ok((await hub("/de/writing/feed.xml")).s === 200 && (await hub("/en/writing/feed.xml")).s === 200, "Sprachpräfix liefert denselben Feed (301 vermieden)");
    ok((await hub("/writing/series/test-fixture-serie/feed.xml", { headers: { "if-none-match": "*" } })).s === 304, "If-None-Match: * → 304");
    ok((await hub("/writing/notes/feed.xml")).s === 404 && (await hub("/writing/unbekannt/feed.xml")).s === 404, "unbekannter Feed → 404");
    ok(!(await req("/writing/feed.xml")).t.includes("<rss"), "kein Feed auf mc.nwebnotfound.dev");

    // Feed links on the pages: the NwebOS head and the Abonnieren pills (#123); the old list footnote and the per-page
    // series/story links went with the old pages.
    ok(!/utm_|feedburner|feedproxy/i.test(rss.t), "Feed ohne Tracking-Parameter und ohne Drittanbieter-Dienst");
  }
  console.log("7e) Hub: Export (EPUB + Druckansicht)");
  {
    const hub = (path, opt = {}) => req(path, { testHost: "nwebnotfound.dev", ...opt });
    const asset = (path) => fetch(BASE + path, { headers: { host: "nwebnotfound.dev" }, redirect: "manual" });
    const chapter = await hub("/writing/test-fixture-serie/2");
    ok(chapter.t.includes('href="/downloads/story-test-fixture-chapter-2.epub"') && chapter.t.includes("EPUB herunterladen"), "Kapitel-Fenster: EPUB-Download-Button", chapter.s);
    ok(chapter.t.includes('href="/downloads/series-test-fixture-serie.epub"'), "Kapitel: Serien-EPUB verlinkt");
    ok(chapter.t.includes('<button type="button" class="xpbtn" data-rexp aria-haspopup="dialog">Herunterladen &amp; drucken</button>') || chapter.t.includes('data-rexp aria-haspopup="dialog">Herunterladen & drucken</button>'), "Kapitel: auf dem Handy ein Knopf für EPUB/Druck als Sheet");
    ok(chapter.t.includes("data-print") && chapter.t.includes('src="/design/nwebos-apps.js?v='), "Kapitel: Druck-Button, gedruckt wird aus dem externen nwebos-apps.js");
    ok(chapter.t.includes("© Nils, nur zum persönlichen Lesen."), "Kapitel: Rechte-Zeile auf der Seite");
    ok(!/onclick=/.test(chapter.t) && !/<script(?![^>]*\ssrc=)(?![^>]*type="application\/json")/i.test(chapter.t), "Kapitel: kein Inline-Handler, kein Inline-Skript (nur JSON-Daten)");
    const blog = await hub("/writing/test-fixture-hello");
    ok(!blog.t.includes("/downloads/") && !blog.t.includes("data-print"), "Text (Blog-Art): kein Download, kein Druck-Button (Entscheidung Nils)");
    ok(!(await hub("/writing/test-fixture-serie/3")).t.includes("/downloads/"), "archiviertes Kapitel: kein Download (wird nicht exportiert)");
    const list = await hub("/writing");
    ok(!list.t.includes("/downloads/") && !list.t.includes("data-print"), "Texte-Fenster: keine Download-/Druck-Buttons");
    ok((await hub("/en/writing/test-fixture-serie/2")).t.includes("Download EPUB"), "/en: englischer Button-Text");

    const dl = await asset("/downloads/story-test-fixture-chapter-2.epub");
    const bytes = new Uint8Array(await dl.arrayBuffer());
    const decoder = new TextDecoder();
    ok(dl.status === 200 && bytes.length > 200, "GET /downloads/story-…epub → 200 mit Inhalt", `${dl.status} ${bytes.length}`);
    ok(bytes[0] === 0x50 && bytes[1] === 0x4b, "die Datei ist ein ZIP (PK-Signatur)");
    ok(decoder.decode(bytes.subarray(30, 38)) === "mimetype" && decoder.decode(bytes.subarray(38, 58)) === "application/epub+zip", "mimetype ist der erste Eintrag und ungepackt");
    ok((await asset("/downloads/story-test-fixture-hello.epub")).status === 404, "ein Blog-Slug hat keinen Export (404)");
    ok((await asset("/downloads/story-test-fixture-chapter-3.epub")).status === 404, "ein archiviertes Kapitel hat keinen Export (404)");
    ok((await asset("/downloads/series-test-fixture-serie.epub")).status === 200, "Serien-EPUB ist abrufbar");
    // Static assets from public/ are served by the asset layer for every hostname of this Worker
    // (that is how /design/*, /content-assets/* and /mc/* already behave), so the exports are no
    // exception. No download page is rendered by the Worker on either host.
    ok((await fetch(BASE + "/downloads/story-test-fixture-chapter-2.epub", { headers: { host: HOST }, redirect: "manual" })).status === 200, "Export ist ein statisches Asset (wie die übrigen public/-Dateien auch auf mc. erreichbar)");
    ok((await fetch(BASE + "/design/summer.css", { headers: { host: HOST }, redirect: "manual" })).status === 200, "… was für public/-Assets schon immer gilt (Kontrollprobe)");
    const css = await asset("/design/summer.css");
    const cssText = await css.text();
    ok(css.status === 200 && cssText.includes("@media print") && cssText.includes("page-break-before") && cssText.includes(".sm-export"), "Druck- und Export-CSS sind im Bundle");
    ok((await asset("/design/summer-print.js")).status === 200, "der Druck-Helfer ist ausgeliefert");
  }
  console.log("8) UI (Chromium 390/1440)");
  { // Live-Ticks: erster Ingest legt je Item einen Tick an; gleicher Preis → kein neuer; Preisänderung → neuer Tick
    const t0 = (await req("/api/mc-market/diamond")).j; ok(Array.isArray(t0.ticks) && t0.ticks.length >= 1, "Item-API: Live-Ticks vorhanden", JSON.stringify(t0.ticks));
    const cur = t0.item; await new Promise((r) => setTimeout(r, 1100));
    const all = (await req("/api/mc-market")).j.items; const mk = (bp) => ({ market: all.map((x) => ({ item: x.item, buy_price: x.item === "diamond" ? bp : (x.buy_locked ? 0 : x.buy_price), sell_price: x.sell_locked ? 0 : x.sell_price, base_price: x.base_price, volume_24h_qty: x.volume_24h_qty, volume_24h_cp: x.volume_24h_cp, trades_24h: x.trades_24h, change_24h_pct: x.change_24h_pct })) });
    await req("/api/mc-ingest", { method: "POST", body: mk(cur.buy_price), token: TOK });
    ok(sqlRows("SELECT COUNT(*) AS n FROM mc_price_ticks WHERE item='diamond'")[0]?.n === t0.ticks.length, "unveränderter Preis → kein neuer Tick");
    await req("/api/mc-ingest", { method: "POST", body: mk(cur.buy_price + 1), token: TOK });
    const t1 = (await req("/api/mc-market/diamond")).j; ok(t1.ticks.length === t0.ticks.length + 1 && t1.ticks.at(-1)[1] === cur.buy_price + 1 && t1.item.buy_price === cur.buy_price + 1, "Preisänderung → neuer Tick + Live-Preis", JSON.stringify(t1.ticks));
    const ch = (await req("/api/mc-market/diamond")); ok(/max-age=5\b/.test(ch.h?.get?.("cache-control") || "max-age=5"), "Item-API Cache 5 s");
    const mob = async (k) => (await fetch(BASE + "/mc-mob/" + k, { headers: { host: HOST }, redirect: "manual" })).headers.get("location") || "";
    ok((await mob("creeper")) === "/mc/heads/creeper.png" && (await mob("minecraft:zombie")) === "/mc/heads/zombie.png", "Mob-Icon: Creeper/Zombie → eigener Kopf");
    ok((await mob("phantom")) === "/mc-icon/v2/phantom_spawn_egg" && (await mob("fall")) === "/mc-icon/v2/feather" && (await mob("..%2Fx")) === "/mc-icon/v2/bone", "Mob-Icon: Spawn-Ei / Ursache / ungültig → Fallback");
    const hp = await fetch(BASE + "/mc/heads/creeper.png", { headers: { host: HOST } }); ok(hp.status === 200 && /image\/png/.test(hp.headers.get("content-type") || ""), "Kopf-PNG selbst gehostet");
  }
  { // Runtime performance (roadmap C2): no main-thread animations, fonts preloaded, Turnstile on demand.
    const css = ["public/design/summer.css", "public/mc/theme-v2.css", "public/mc/ds.css", "public/design/unav.css", "public/mc/profile.css"].map((f) => fs.readFileSync(ROOT + f, "utf8")).join(" ");
    const kf = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
    const slow = kf.filter((m) => [...m[2].matchAll(/([a-z-]+)\s*:/g)].some((p) => !["transform", "opacity"].includes(p[1]))).map((m) => m[1]);
    ok(kf.length > 20 && slow.length === 0, "Keyframes animieren nur transform/opacity (kein box-shadow etc. pro Frame)", slow.join(","));
    const osGb = await fetch(BASE + "/chirp?tab=guestbook", { headers: { "x-nnf-test-host": "nwebnotfound.dev" } }).then((r) => r.text());
    ok(osGb.includes('class="no-js nwebos"') && !/<script[^>]+turnstile\/v0\/api\.js/.test(osGb) && /render=explicit/.test(fs.readFileSync(ROOT + "public/design/nwebos.js", "utf8")), "NwebOS-Gästebuch: Turnstile erst beim Formular (nwebos.js, kein api.js im Kopf)");
    const mi = await fetch(BASE + "/markt/diamond", { headers: { host: HOST } }).then((r) => r.text());
    ok(!/<script[^>]+turnstile\/v0\/api\.js/.test(mi), "Markt-Item: kein Turnstile-Skript beim Laden");
    const FONTS = ["pixelify-sans-latin-400", "pixelify-sans-latin-700", "nunito-latin-400", "nunito-latin-700"];
    for (const [h, path] of [[HOST, "/wiki"], [HOST, "/"], [HOST, "/vip"]]) {
      const t = await fetch(BASE + path, { headers: { "x-nnf-test-host": h } }).then((r) => r.text());
      ok(FONTS.every((f) => t.includes(`href="/design/fonts/${f}.woff2" as="font"`)) && !/Monocraft[^"]*\.woff2" as="font"/.test(t), `${h}${path}: die vier genutzten Schriften vorgeladen, kein ungenutztes Monocraft`);
    }
  }
  { // Performance: one bundled stylesheet on mc., immutable only for the current version, HTML revalidated.
    const { AV } = await import("../src/asset-version.js");
    const page = await fetch(BASE + "/wiki", { headers: { host: HOST } }); const html = await page.text();
    ok(html.includes(`/bundle/mc.css?v=${AV}`) && !/\/mc\/(ds|theme-v2)\.css|\/design\/(minecraft|unav)\.css/.test(html), "mc.: ein CSS-Bundle statt minecraft/ds/theme-v2/unav");
    ok(!/immutable/.test(page.headers.get("cache-control") || ""), "mc.: HTML bleibt revalidiert", page.headers.get("cache-control"));
    const b = await fetch(BASE + `/bundle/mc.css?v=${AV}`, { headers: { host: HOST } }); const css = await b.text();
    const parts = ["public/design/minecraft.css", "public/mc/ds.css", "public/mc/theme-v2.css", "public/design/unav.css"].map((f) => fs.readFileSync(ROOT + f, "utf8").replaceAll("\r\n", "\n"));
    const all = css.replaceAll("\r\n", "\n");
    let at = 0; const inOrder = parts.every((x) => { const i = all.indexOf(x, at); if (i < 0) return false; at = i + x.length; return true; });
    ok(b.status === 200 && /text\/css/.test(b.headers.get("content-type") || "") && inOrder, "Bundle: alle vier Teile vollständig, in Kaskaden-Reihenfolge");
    ok(/immutable/.test(b.headers.get("cache-control") || ""), "Bundle mit aktueller Version: immutable", b.headers.get("cache-control"));
    ok(!/immutable/.test((await fetch(BASE + "/bundle/mc.css?v=alt", { headers: { host: HOST } })).headers.get("cache-control") || ""), "Bundle mit fremder Version: nicht immutable");
    ok(/immutable/.test((await fetch(BASE + `/mc/common.js?v=${AV}`, { headers: { host: HOST } })).headers.get("cache-control") || ""), "versioniertes JS: immutable");
    { const pv = await fetch(BASE + "/design/summer-preview", { headers: { host: "nwebnotfound.dev" } }); const t = await pv.text(); const links = [...t.matchAll(/(?:src|href)="(\/design\/[^"]+\.(?:css|js)[^"]*)"/g)].map((m) => m[1]);
      ok(pv.status === 200 && links.length >= 3 && links.every((l) => l.endsWith(`?v=${AV}`)) && !/immutable/.test(pv.headers.get("cache-control") || ""), "Design-Vorschau: statisches HTML bekommt ?v=AV, HTML selbst revalidiert", links.join(" ")); }
    ok(/loading="lazy"/.test(html.match(/<img[^>]*textures\/block\/grass_block_side\.png[^>]*>/)?.[0] || "") && !/<img[^>]*\/mc-icon\/v2\/grass_block/.test(html), "Nav-Icons laden lazy, direkt von der Textur (kein /mc-icon-Umweg)");
  }
  { const r = await fetch(BASE + "/", { headers: { host: HOST } }); const c = r.headers.get("content-security-policy") || ""; ok(/challenges\.cloudflare\.com/.test(c) && /mc-heads\.net/.test(c) && /cdn\.discordapp\.com/.test(c) && /form-action 'self' https:\/\/nwebnotfound\.dev (https:\/\/mc\.nwebnotfound\.dev|http:\/\/127\.0\.0\.1:\d+) /.test(c) && !r.headers.get("content-security-policy-report-only"), "CSP wird erzwungen (inkl. form-action für den Logout-POST)", c);
    ok(r.headers.get("strict-transport-security") === "max-age=31536000; includeSubDomains", "HSTS gesetzt", r.headers.get("strict-transport-security")); }
  console.log("E) economy_daily");
  { const ED = (rows) => req("/api/mc-ingest", { method: "POST", token: TOK, body: { economy_daily: rows } });
    const e0 = await req("/api/mc-economy"); ok(e0.s === 200 && Array.isArray(e0.j?.days) && e0.j.days.length === 0, "Economy-API leer → days []", e0.t);
    ok((await req("/api/mc-ingest", { method: "POST", body: { economy_daily: [] } })).s === 401, "economy_daily ohne Token → 401");
    const bad = [
      ["kein Array", { day: "2026-10-01", money_supply_cp: 1 }],
      ["Datum falsch", [{ day: "2026-13-01", money_supply_cp: 1 }]],
      ["Datum 30.02.", [{ day: "2026-02-30", money_supply_cp: 1 }]],
      ["Datum-Format", [{ day: "2026-1-01", money_supply_cp: 1 }]],
      ["Supply Float", [{ day: "2026-10-01", money_supply_cp: 1.5 }]],
      ["Supply null", [{ day: "2026-10-01", money_supply_cp: null }]],
      ["Supply String", [{ day: "2026-10-01", money_supply_cp: "5" }]],
      ["minted String", [{ day: "2026-10-01", money_supply_cp: 1, minted_cp: "1" }]],
      ["net Float", [{ day: "2026-10-01", money_supply_cp: 1, net_cp: 0.5 }]],
      ["nicht aufsteigend", [{ day: "2026-10-02", money_supply_cp: 1 }, { day: "2026-10-01", money_supply_cp: 1 }]],
      ["doppelter Tag", [{ day: "2026-10-01", money_supply_cp: 1 }, { day: "2026-10-01", money_supply_cp: 2 }]],
      ["91 Zeilen", Array.from({ length: 91 }, (_, i) => ({ day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), money_supply_cp: i }))],
    ];
    for (const [m, rows] of bad) { const r = await ED(rows); ok(r.s === 400 && r.j?.error, "economy_daily " + m + " → 400", r.s + " " + r.t); }
    ok(sqlRows("SELECT COUNT(*) AS n FROM mc_economy_daily")[0].n === 0, "economy_daily: nach 400 nichts geschrieben");
    { const r = await ED([{ day: "2026-01-01", money_supply_cp: 5, foo: "x", extra: { a: 1 } }]); ok(r.s === 200 && r.j?.economy_daily === 1, "economy_daily unbekannte Felder ignoriert → 200", r.t);
      ok(JSON.stringify(sqlRows("SELECT * FROM mc_economy_daily WHERE day='2026-01-01'").map(({ updated_at, ...x }) => x)) === JSON.stringify([{ day: "2026-01-01", money_supply_cp: 5, minted_cp: null, burned_cp: null, net_cp: null }]), "economy_daily: nur bekannte Felder gespeichert");
      sql("DELETE FROM mc_economy_daily"); }
    const rows = Array.from({ length: 90 }, (_, i) => ({ day: new Date(Date.UTC(2026, 7, 3 + i)).toISOString().slice(0, 10), money_supply_cp: 100000 + Math.floor(i / 7) * 5000, minted_cp: null, burned_cp: null, net_cp: null }));
    const r1 = await ED(rows); ok(r1.s === 200 && r1.j?.economy_daily === 90, "economy_daily 90 Zeilen → 200", r1.t);
    const r2 = await ED([{ day: rows[89].day, money_supply_cp: 777777, minted_cp: 1200, burned_cp: 300, net_cp: -900 }]); ok(r2.s === 200 && r2.j?.economy_daily === 1, "economy_daily Upsert letzter Tag → 200", r2.t);
    ok(sqlRows("SELECT COUNT(*) AS n FROM mc_economy_daily")[0].n === 90, "economy_daily: Upsert ohne Duplikat");
    const e1 = await req("/api/mc-economy"), dd = e1.j?.days || [];
    ok(e1.s === 200 && dd.length === 90 && dd[0].day === rows[0].day && dd[89].day === rows[89].day, "Economy-API: 90 Tage, älteste zuerst", e1.t.slice(0, 200));
    ok(dd[89].money_supply_cp === 777777 && dd[89].net_cp === -900 && dd[0].minted_cp === null && dd[0].burned_cp === null && dd[0].net_cp === null, "Economy-API: Upsert-Werte und null erhalten");
    const pg = await req("/markt"); ok(pg.s === 200 && pg.t.includes('id="econ"') && pg.t.includes("/mc/economy.js") && pg.t.includes("/mc/economy.css"), "GET /markt bindet Economy-Block extern ein");
    const js = await req("/mc/economy.js"); ok(js.s === 200 && !/style=|\.style\./.test(js.t), "economy.js ohne Inline-Styles");
  }
  console.log("F) player_ranks");
  { const PR = (rows, extra = {}) => req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: rows, ...extra } });
    const R1 = { uuid: U1, name: "Nils", rank: "admin", color: "&c", weight: 100 }, R2 = { uuid: U2.replace(/-/g, "").toUpperCase(), name: "Seller", rank: "vip", color: "&6", weight: 40 };
    ok((await req("/api/mc-ingest", { method: "POST", body: { player_ranks: [] } })).s === 401, "player_ranks ohne Token → 401");
    const bad = [["kein Array", { a: 1 }], ["Rang unbekannt", [{ ...R1, rank: "owner" }]], ["Farbe ungültig", [{ ...R1, color: "#ff0000" }]], ["Farbe Format-Code", [{ ...R1, color: "&l" }]], ["Weight kein Int", [{ ...R1, weight: 1.5 }]], ["Weight String", [{ ...R1, weight: "100" }]], ["UUID ungültig", [{ ...R1, uuid: "xyz" }]], ["Name ungültig", [{ ...R1, name: "<b>" }]], ["UUID doppelt", [R1, { ...R1, name: "Nils2" }]], ["kein Objekt", [5]]];
    for (const [m, rows] of bad) { const r = await PR(rows); ok(r.s === 200 && r.j?.player_ranks === 0 && r.j?.player_ranks_dropped === true, "player_ranks " + m + " → verworfen, 200", r.s + " " + r.t); }
    ok(sqlRows("SELECT COUNT(*) AS n FROM mc_player_ranks")[0].n === 0, "player_ranks: ungültig → nichts geschrieben");
    { const r = await PR([{ ...R1, rank: "owner" }], { economy_daily: [{ day: "2026-02-01", money_supply_cp: 42 }] });
      ok(r.s === 200 && r.j?.economy_daily === 1 && sqlRows("SELECT money_supply_cp AS m FROM mc_economy_daily WHERE day='2026-02-01'")[0]?.m === 42, "ungültige player_ranks: Rest (economy) wird trotzdem gespeichert", r.t);
      sql("DELETE FROM mc_economy_daily WHERE day='2026-02-01'"); }
    const r1 = await PR([R1, R2, { uuid: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", name: "Gast", rank: "player", color: "&7", weight: 0, secret: "x" }]);
    ok(r1.s === 200 && r1.j?.player_ranks === 3, "player_ranks 3 Zeilen (inkl. unbekanntes Feld) → 200", r1.t);
    ok(sqlRows("SELECT rank FROM mc_player_ranks WHERE name='Gast'")[0]?.rank === "default", "player_ranks: player → default");
    ok(sqlRows("SELECT uuid FROM mc_player_ranks WHERE name='Seller'")[0]?.uuid === U2.replace(/-/g, ""), "player_ranks: UUID normalisiert");
    const r2 = await PR([{ ...R1 }, { ...R2, rank: "mvp", color: "&d", weight: 60 }]);
    ok(r2.s === 200 && sqlRows("SELECT COUNT(*) AS n FROM mc_player_ranks")[0].n === 2, "player_ranks Snapshot entfernt fehlende UUIDs", r2.t);
    ok(sqlRows("SELECT rank FROM mc_player_ranks WHERE name='Seller'")[0]?.rank === "mvp", "player_ranks Upsert ändert Rang");
    { const r = await PR([]); ok(r.s === 200 && sqlRows("SELECT COUNT(*) AS n FROM mc_player_ranks")[0].n === 2, "player_ranks [] ignoriert, nichts gelöscht", r.t); }
    { const r = await PR([{ ...R1, weight: "x" }]); ok(r.s === 200 && sqlRows("SELECT COUNT(*) AS n FROM mc_player_ranks")[0].n === 2, "ungültige player_ranks löschen nichts", r.t); }
    const L = (await req("/api/mc-players")).j?.players || [], n = L.find((x) => x.name === "Nils"), s = L.find((x) => x.name === "Seller");
    ok(n?.rank?.rank === "admin" && n.rank.color === "c" && s?.rank?.rank === "mvp" && s.rank.color === "d", "Spieler-API liefert Rang + Farbe", JSON.stringify(L).slice(0, 300));
    ok(!JSON.stringify(L).includes("weight"), "Spieler-API ohne weight/interne Felder");
    const one = await req("/api/mc-players/Seller"); ok(one.s === 200 && one.j?.rank?.rank === "mvp", "Spieler-Detail-API liefert Rang", one.t.slice(0, 200));
    await PR([{ ...R2, rank: "default", color: "&7", weight: 0 }]);
    ok((await req("/api/mc-players/Seller")).j?.rank === null && (await req("/api/mc-players/Nils")).j?.rank === null, "default/kein Eintrag → kein Badge");
    for (const pth of ["/spieler", "/spieler/Nils"]) { const pg = await req(pth); ok(pg.s === 200 && pg.t.includes("/mc/ranks.css") && pg.t.includes("rk rk-"), pth + " bindet Rang-Badges extern ein", String(pg.s)); }
    const css = await req("/mc/ranks.css"); ok(css.s === 200 && css.t.includes(".rk-c") && css.t.includes(".rk-a") && css.t.includes(".rk-d") && css.t.includes(".rk-6"), "ranks.css mit Rangfarben");
    sql("DELETE FROM mc_player_ranks"); }
  console.log("G) pvp_stats");
  { const PV = (rows, extra = {}) => req("/api/mc-ingest", { method: "POST", token: TOK, body: { pvp_stats: rows, ...extra } });
    const A = { uuid: U1, name: "Nils", wins: 10, losses: 2, draws: 1, matches: 13, winrate_pct: 77, favorite_kit: "<img src=x onerror=alert(1)>" };
    const B = { uuid: U2, name: "Seller", wins: 10, losses: 1, draws: 0, matches: 11, winrate_pct: 91, favorite_kit: null };
    const C = { uuid: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", name: "Gast", wins: 1, losses: 0, draws: 0, matches: 1, winrate_pct: 100, extra: "x" };
    ok((await req("/api/mc-ingest", { method: "POST", body: { pvp_stats: [] } })).s === 401, "pvp_stats ohne Token → 401");
    { const r = await req("/api/mc-pvp"); ok(r.s === 200 && Array.isArray(r.j?.players) && r.j.players.length === 0, "PvP-API leer → []", r.t); }
    const bad = [["kein Array", { a: 1 }], ["wins negativ", [{ ...A, wins: -1 }]], ["matches kein Int", [{ ...A, matches: 1.5 }]], ["winrate > 100", [{ ...A, winrate_pct: 101 }]], ["winrate 100.1", [{ ...A, winrate_pct: 100.1 }]], ["winrate -1", [{ ...A, winrate_pct: -1 }]], ["winrate String", [{ ...A, winrate_pct: "50" }]], ["Kit zu lang", [{ ...A, favorite_kit: "x".repeat(33) }]], ["Kit Zahl", [{ ...A, favorite_kit: 5 }]], ["UUID doppelt", [A, { ...A, name: "X" }]], ["Name ungültig", [{ ...A, name: "a b" }]]];
    for (const [m, rows] of bad) { const r = await PV(rows); ok(r.s === 200 && r.j?.pvp_stats === 0 && r.j?.pvp_stats_dropped === true, "pvp_stats " + m + " → verworfen, 200", r.s + " " + r.t); }
    ok(sqlRows("SELECT COUNT(*) AS n FROM mc_pvp_stats")[0].n === 0, "pvp_stats: ungültig → nichts geschrieben");
    { const r = await PV([{ ...A, wins: -5 }], { economy_daily: [{ day: "2026-03-01", money_supply_cp: 7 }] }); ok(r.s === 200 && r.j?.economy_daily === 1, "ungültige pvp_stats: Rest wird gespeichert", r.t); sql("DELETE FROM mc_economy_daily WHERE day='2026-03-01'"); }
    const r1 = await PV([A, B, C]); ok(r1.s === 200 && r1.j?.pvp_stats === 3, "pvp_stats 3 Zeilen (unbekanntes Feld ignoriert) → 200", r1.t);
    { const r = await PV([]); ok(r.s === 200 && sqlRows("SELECT COUNT(*) AS n FROM mc_pvp_stats")[0].n === 3, "pvp_stats [] ignoriert, nichts gelöscht", r.t); }
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U2, name: "Seller", rank: "vip", color: "&6", weight: 40 }] } });
    const a = await req("/api/mc-pvp"), L = a.j?.players || [];
    ok(a.s === 200 && L.map((x) => x.name).join() === "Seller,Nils,Gast", "PvP-API sortiert nach Siegen, dann Quote", a.t.slice(0, 300));
    ok(JSON.stringify(Object.keys(L[0]).sort()) === JSON.stringify(["draws", "favorite_kit", "losses", "matches", "name", "rank", "uuid", "winrate_pct", "wins"]), "PvP-API nur öffentliche Felder (kein weight/updated_at)", Object.keys(L[0] || {}).join());
    ok(L[0].rank?.rank === "vip" && L[0].rank.color === "6" && L[1].rank === null, "PvP-API mit Rang-Badge aus mc_player_ranks");
    ok(L[1].favorite_kit === A.favorite_kit && L[0].favorite_kit === null && L[2].favorite_kit === null, "favorite_kit gespeichert / null");
    { const r = await req("/api/mc-pvp/nils"); ok(r.s === 200 && r.j?.wins === 10 && r.j?.name === "Nils", "PvP-Spieler-API → 200"); ok((await req("/api/mc-pvp/Niemand")).s === 404, "PvP-Spieler-API unbekannt → 404"); }
    { const r = await PV([{ ...A, winrate_pct: 71.4 }, { ...B, winrate_pct: 99.5 }, C]); const w = Object.fromEntries(sqlRows("SELECT name, winrate_pct FROM mc_pvp_stats").map((x) => [x.name, x.winrate_pct]));
      ok(r.s === 200 && r.j?.pvp_stats === 3 && w.Nils === 71 && w.Seller === 100, "winrate_pct Float gerundet (71.4→71, 99.5→100)", r.t + " " + JSON.stringify(w)); }
    { await PV([{ ...C, wins: 1, losses: 1, matches: 2, winrate_pct: null }]); const g = ((await req("/api/mc-pvp")).j.players || []).find((x) => x.name === "Gast");
      ok(g?.winrate_pct === 50 && sqlRows("SELECT winrate_pct FROM mc_pvp_stats WHERE name='Gast'")[0]?.winrate_pct == null, "API: fehlende Quote 1/2 → 50, DB bleibt null", JSON.stringify(g)); }
    await PV([B]); ok(sqlRows("SELECT COUNT(*) AS n FROM mc_pvp_stats")[0].n === 1, "pvp_stats Snapshot entfernt fehlende UUIDs");
    await PV([A, B, C]);
    { const pg = await req("/pvp"); const sec = pg.t.slice(pg.t.indexOf('id="pvp"'));
      ok(pg.s === 200 && pg.t.includes("/mc/pvp.js") && pg.t.includes("/mc/pvp.css") && pg.t.includes("/mc/ranks.css"), "GET /pvp bindet JS/CSS extern ein", String(pg.s));
      ok(!/<script>|<style| style=/.test(sec.slice(0, sec.indexOf("</section>"))), "/pvp-Inhalt ohne Inline-Script/-Style");
      ok(pg.t.includes('href="/pvp"'), "PvP in der MC-Navigation"); }
    { const pg = await req("/spieler/Nils"); ok(pg.s === 200 && pg.t.includes('id="pvp-pl"') && pg.t.includes('data-name="Nils"') && pg.t.includes("/mc/pvp.js"), "Spielerseite hat PvP-Block (extern)"); }
    { const js = await req("/mc/pvp.js"); ok(js.s === 200 && js.t.includes("E(p.favorite_kit)") && !js.t.includes(">Unent.") && !js.t.includes("['Unentschieden'") && js.t.includes("ohne Unentschieden") && !js.t.includes("p.matches<5") && js.t.includes("Siege / Kämpfe") && !/style=|\.style\./.test(js.t), "pvp.js: keine Unentschieden-Spalte, Quote auch unter 5 Kämpfen, Kit escaped"); }
    { const p3 = fs.readFileSync(ROOT + "public/mc/player3d.js", "utf8"); ok(p3.includes("pointermove") && p3.includes("head.rotation.y") && p3.includes("head.rotation.x") && p3.includes("(tx-cx)*.08") && p3.includes("visibilitychange") && p3.includes("IntersectionObserver") && !p3.includes("house_climb") && !p3.includes("Math.round"), "Profil-3D: Kopf folgt der Maus, Loop pausiert offscreen, keine Kurs-/Quote-Kopie"); }
    { const it = fs.readFileSync(ROOT + "public/mc/item.js", "utf8"); ok(it.includes("function mono") && it.includes("3600000") && it.includes("const med") && !it.includes("'H'+") && !it.includes("1.67"), "Preisverlauf: Stunden-Median, keine Preis-Band-Löschung, keine Stufenlinie"); }
    { const lb = await req("/leaderboards"); ok(lb.s === 200 && lb.t.includes("Survival-Kills") && lb.t.includes("['pvp','PvP']") && !lb.t.includes("K/D") && lb.t.includes(">Survival<") && lb.t.includes(">Arena<") && lb.t.includes("nicht die PvP-Arena"), "Bestenlisten: Survival-Kills, PvP-Tab, kein K/D"); }
    sql("DELETE FROM mc_pvp_stats"); sql("DELETE FROM mc_player_ranks"); }
  console.log("H) VIP-Panel");
  { const noPriv = (j) => j && j.access === false && !("stats" in j) && !("worlds" in j) && !("player" in j) && !JSON.stringify(j).includes("diamond_sword") && !JSON.stringify(j).includes("weight");
    const anon = await req("/api/mc-vip"); ok(anon.s === 200 && anon.j?.reason === "login" && noPriv(anon.j) && anon.j.catalog?.length === 2, "VIP-API ohne Session → Übersicht, keine Stats", anon.t.slice(0, 180));
    ok((await req("/api/mc-vip", { method: "POST", body: {}, cookie: c1 })).s === 405, "POST /api/mc-vip → 405");
    const raw = await fetch(BASE + "/api/mc-vip", { headers: { host: HOST, cookie: c1 } });
    ok(/private/.test(raw.headers.get("cache-control") || "") && /no-store/.test(raw.headers.get("cache-control") || ""), "VIP-API Cache private, no-store", raw.headers.get("cache-control"));
    const none = await req("/api/mc-vip", { cookie: c1 }); ok(none.j?.reason === "rank" && noPriv(none.j) && !none.j.own_rank, "verknüpft ohne Rangzeile → kein Panel", none.t.slice(0, 160));
    sql(`UPDATE mc_links SET verified = 0 WHERE discord_id = '${D1}'`);
    ok((await req("/api/mc-vip", { cookie: c1 })).j?.reason === "link" && noPriv((await req("/api/mc-vip", { cookie: c1 })).j), "VIP-API: unverified → link, keine Stats");
    sql(`UPDATE mc_links SET verified = 1, has_role = 0 WHERE discord_id = '${D1}'`);
    ok((await req("/api/mc-vip", { cookie: c1 })).j?.reason === "link", "VIP-API: ohne Server-Rolle → link");
    sql(`UPDATE mc_links SET has_role = 1 WHERE discord_id = '${D1}'`);
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U1, name: "Nils", rank: "admin", color: "&c", weight: 100 }, { uuid: U2, name: "Seller", rank: "builder", color: "&a", weight: 80 }] } });
    const adm = await req("/api/mc-vip", { cookie: c1 });
    ok(adm.j?.access === true && adm.j?.admin === true && adm.j?.player?.rank === "admin" && adm.j.player.color === "c" && !("uuid" in (adm.j.player || {})) && adm.j?.catalog?.length === 3 && adm.j.catalog[2].rank === "admin" && adm.j.catalog[2].yours === true && adm.j?.worlds?.placeholder === true, "Admin sieht das Panel samt Admin-Karte", adm.t.slice(0, 240));
    ok(Array.isArray(adm.j?.admin_log?.entries) && adm.j.admin_log.entries.length === 0 && !JSON.stringify(adm.j).includes("weight") && !JSON.stringify(adm.j).includes("secretvip"), "Admin: leeres Protokoll, keine internen Felder", adm.t.slice(0, 240));
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U1, name: "Nils", rank: "admin", color: "&c", weight: 100 }, { uuid: U2, name: "Seller", rank: "default", color: "&7", weight: 0 }] } });
    { const dflt = await req("/api/mc-vip", { cookie: c2 });
      ok(dflt.j?.access === false && dflt.j?.reason === "rank" && dflt.j?.own_rank?.rank === "default" && !("admin" in dflt.j) && !("admin_log" in dflt.j) && !("worlds" in dflt.j), "default bleibt gesperrt, kein Protokoll", dflt.t.slice(0, 200)); }
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U1, name: "Nils", rank: "admin", color: "&c", weight: 100 }, { uuid: U2, name: "Seller", rank: "builder", color: "&a", weight: 80 }] } });
    { const bld = await req("/api/mc-vip", { cookie: c2 });
      ok(bld.j?.access === false && bld.j?.reason === "rank" && bld.j?.own_rank?.rank === "builder" && bld.j.own_rank.color === "a" && noPriv(bld.j) && !("admin" in bld.j) && !("admin_log" in bld.j), "Builder bleibt gesperrt, kein Protokoll", bld.t.slice(0, 200)); }
    sql(`UPDATE mc_player_stats SET stats = json_set(stats, '$.skin_url', 'https://textures.minecraft.net/texture/secretvip') WHERE mc_uuid = '${U1}'`);
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U1, name: "Nils", rank: "vip", color: "&6", weight: 40 }, { uuid: U2, name: "Seller", rank: "mvp", color: "&d", weight: 60 }] } });
    const vip = await req("/api/mc-vip", { cookie: c1 });
    ok(vip.j?.access === true && vip.j.player?.name === "Nils" && vip.j.player.rank === "vip" && vip.j.player.color === "6" && !("uuid" in (vip.j.player || {})) && vip.j.profile === "/profile", "VIP: eigener Rang, kein uuid", JSON.stringify(vip.j?.player));
    ok(vip.j?.admin === false && !("admin_log" in vip.j), "VIP ohne Admin-Flag und ohne Protokoll", JSON.stringify(Object.keys(vip.j || {})));
    ok(vip.j?.stats?.money === 900 && vip.j.stats.playtime === 7200 && vip.j.stats.deaths === 3 && vip.j.stats.money !== 1200 && !("inventory" in (vip.j.stats || {})) && !JSON.stringify(vip.j).includes("diamond_sword") && !JSON.stringify(vip.j).includes("secretvip") && !JSON.stringify(vip.j).includes("weight"), "VIP-Stats kurz, ohne Inventar/Skin/weight", JSON.stringify(vip.j?.stats));
    ok(vip.j?.catalog?.[0]?.yours === true && vip.j.catalog[1].yours === false && vip.j.catalog[1].perks.some((p) => p.id === "higher") && vip.j.worlds?.placeholder === true, "VIP-Katalog markiert den eigenen Rang, Welten noch Platzhalter");
    const mvp = await req("/api/mc-vip", { cookie: c2 });
    ok(mvp.j?.access === true && mvp.j.player?.rank === "mvp" && mvp.j.player.color === "d" && mvp.j.stats?.money === 1200 && mvp.j.stats.money !== 900 && mvp.j.catalog?.[1]?.yours === true, "MVP sieht nur eigene Stats", JSON.stringify(mvp.j?.stats));
    const up = U2.toUpperCase();
    const ingU = await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: up, name: "Seller", rank: "mvp", color: "&d", weight: 60 }, { uuid: U1, name: "Nils", rank: "vip", color: "&6", weight: 40 }] } });
    ok(ingU.s === 200 && ingU.j?.player_ranks === 2 && sqlRows("SELECT uuid FROM mc_player_ranks WHERE name='Seller'")[0]?.uuid === U2.replace(/-/g, ""), "Ranks-Ingest: UUID mit Bindestrichen und Großbuchstaben wird kleingeschrieben ohne Bindestriche gespeichert", ingU.t);
    sql(`UPDATE mc_player_ranks SET uuid = '${up}', color = '&z' WHERE name = 'Seller'`);
    sql(`UPDATE mc_links SET mc_uuid = '${up}' WHERE discord_id = '${D2}'`);
    const mix = await req("/api/mc-vip", { cookie: c2 });
    ok(mix.j?.access === true && mix.j.player?.rank === "mvp" && mix.j.player.color === "d" && mix.j.stats?.money === 1200, "normU trifft Rang trotz Bindestrichen/Großbuchstaben, ungültige Farbe → &d", JSON.stringify({ p: mix.j?.player, s: mix.j?.stats }));
    sql(`UPDATE mc_links SET mc_uuid = '${U2}' WHERE discord_id = '${D2}'`);
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { servers: { lobby: { online: true, players: ["Nils"], max: 20, tps: 20 }, survival: { online: true, players: ["A"], max: 40, tps: 19 }, vipwelt: { online: true, players: ["Seller", "<script>"], max: 4, tps: 19.96 }, vip_1: { online: true, players: ["Nils", "not a name"], max: 8, tps: 20 }, "vip-2": { online: false, players: [], max: 8, tps: 18.2 }, vip_4: { online: true, players: ["Gast"], max: 4, tps: 20 } } } });
    const live = await req("/api/mc-vip", { cookie: c1 });
    const ids = (live.j?.worlds?.slots || []).map((s) => s.id);
    ok(live.j?.worlds?.placeholder === false && ids.join() === "vipwelt,vip_1,vip-2" && live.j.worlds.slots[0].players === 1 && live.j.worlds.slots[1].online === true && live.j.worlds.slots[2].online === false && !JSON.stringify(live.j.worlds).includes("<script>") && !JSON.stringify(live.j.worlds).includes("lobby") && !JSON.stringify(live.j.worlds).includes("survival") && !ids.includes("vip_4"), "VIP-Welten: max 3, Lobby/Survival raus, Namen gefiltert", JSON.stringify(live.j?.worlds));
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { servers: {} } });
    sql("DELETE FROM mc_player_ranks");
    sql(`UPDATE mc_player_stats SET stats = json_remove(stats, '$.skin_url') WHERE mc_uuid = '${U1}'`);
    const pg = await req("/vip"); const sec = pg.t.slice(pg.t.indexOf('id="vip"'));
    { const comm = (pg.t.split('data-g="community"')[1] || "").split("</li>")[0], icon = pg.t.includes('<a class="dicon" href="/vip">');
      ok(pg.s === 200 && pg.t.includes("/mc/vip.js") && pg.t.includes("/mc/vip.css") && pg.t.includes("/mc/ranks.css") && icon && pg.t.includes('data-app="vip"') && !comm.includes('href="/vip"'), "GET /vip bindet Panel ein, im VIP-Panel-Fenster, Desktop-Icon", String(pg.s)); }
    ok(!/<script|<style| style=/.test(sec.slice(0, sec.indexOf("</section>"))), "/vip-Inhalt ohne Inline-Script/-Style");
    { const m = await req("/vip", { testHost: "nwebnotfound.dev" }); ok(!(m.s === 200 && m.t.includes('id="vip"')), "/vip nur auf mc-Domain", String(m.s)); }
    { const js = await req("/mc/vip.js"); ok(js.s === 200 && js.t.includes("E(p.title)") && js.t.includes("E(s.label)") && js.t.includes('href="/profile"') && js.t.includes("encodeURIComponent(rel)") && !js.t.includes("location.href") && !/style=|\.style\./.test(js.t), "vip.js escaped, Login-next relativ, keine Inline-Styles"); }
    { const bye = async (next) => { const r = await fetch(BASE + "/auth/discord/logout?next=" + encodeURIComponent(next), { headers: { host: HOST, "x-nnf-test-host": "nwebnotfound.dev" }, redirect: "manual" }); return r.headers.get("location") || ""; };
      const evil = await bye("https://evil.com"), proto = await bye("//evil.com"), bs = await bye("/\\evil.com"), info = await bye("https://evil.com@mc.nwebnotfound.dev/vip");
      ok(evil === "https://nwebnotfound.dev/" && proto === "https://nwebnotfound.dev/" && !bs.includes("evil.com") && info === "https://nwebnotfound.dev/", "next=https://evil.com, //evil.com, Backslash und Userinfo bleiben auf der Seite", JSON.stringify({ evil, proto, bs, info }));
      const name = await bye("/spieler/Nils"), under = await bye("/spieler/a_b");
      ok(name === "https://nwebnotfound.dev/spieler/Nils" && under === "https://nwebnotfound.dev/spieler/a_b", "next /spieler/Nils und /spieler/a_b bleiben erhalten", JSON.stringify({ name, under }));
      const rel = await bye("/vip"), abs = await bye("https://mc.nwebnotfound.dev/vip");
      const vipLoc = (loc) => { try { const u = new URL(loc); return u.pathname === "/vip" && (u.hostname === "mc.nwebnotfound.dev" || u.hostname === "127.0.0.1") && !loc.includes("evil"); } catch { return false; } };
      ok(vipLoc(rel) && vipLoc(abs), "relativer und absoluter next auf /vip ist erlaubt", JSON.stringify({ rel, abs }));
      ok((await bye("https://nwebnotfound.dev.evil.com/vip")) === "https://nwebnotfound.dev/", "Host muss nwebnotfound.dev oder Subdomain davon sein"); }
    { // Logout nur per POST mit eigener Origin (CSRF, #83)
      sql(`INSERT INTO sessions (id, discord_id, username, expires_at) VALUES ('slo', '100000000000000001', 'Nils', datetime('now', '+1 day'))`);
      const ck = await cookieFor("slo"), has = () => sqlRows("SELECT id FROM sessions WHERE id = 'slo'").length === 1, NX = "?next=" + encodeURIComponent("https://mc.nwebnotfound.dev/vip");
      const g = await req("/auth/discord/logout" + NX, { cookie: ck, testHost: "nwebnotfound.dev" });
      ok(g.s === 302 && g.h.get("location") === "/?logout=1" && has(), "GET-Logout meldet nicht ab, führt zum NwebOS-Abmelde-Sheet (A8)", `${g.s} ${g.h.get("location")}`);
      ok(!g.t.includes("{{"), "Logout-Seite ohne unersetzte {{…}}-Marker");
      const ev = await req("/auth/discord/logout" + NX, { method: "POST", cookie: ck, origin: "https://evil.example", testHost: "nwebnotfound.dev" });
      const no = await req("/auth/discord/logout" + NX, { method: "POST", cookie: ck, testHost: "nwebnotfound.dev" });
      ok(ev.s === 403 && no.s === 403 && has(), "POST-Logout mit fremder/ohne Origin → 403, Session bleibt", ev.s + "/" + no.s);
      ok(!ev.t.includes("{{"), "Abmelden-fehlgeschlagen-Seite ohne {{…}}-Marker");
      const po = await req("/auth/discord/logout" + NX, { method: "POST", cookie: ck, origin: "https://mc.nwebnotfound.dev", testHost: "nwebnotfound.dev" });
      ok(po.s === 303 && /^(https:\/\/mc\.nwebnotfound\.dev|http:\/\/127\.0\.0\.1:\d+)\/vip$/.test(po.h.get("location") || "") && /nnf_session=;.*Max-Age=0/.test(po.h.get("set-cookie") || "") && !has(), "POST-Logout von mc. → 303, Cookie gelöscht, Session weg", po.s + " " + po.h.get("location"));
      // The shared nav (#73) carries the handler in its external script (CSP: no inline handler).
      const pg = await req("/", { cookie: ck }); const unavJs = fs.readFileSync(ROOT + "public/design/unav.js", "utf8");
      ok(/<script src="\/design\/unav\.js\?v=/.test(pg.t) && unavJs.includes(`closest('a[href*="/auth/discord/logout"]')`) && unavJs.includes('f.method = "post"'), "Konto-Menü: Abmelden-Link sendet POST-Formular (unav.js)"); }
  }
  // Ingest: null bleibt NULL (nicht 0), online pro Spieler wird gespeichert (Dict- und View-Form)
  { const nm = sqlRows(`SELECT mc_name FROM mc_links WHERE mc_uuid = '${U1}'`)[0]?.mc_name, bak = sqlRows(`SELECT stats, updated_at FROM mc_player_stats WHERE mc_uuid = '${U1}'`)[0];
    const pad = Object.fromEntries(Array.from({ length: 30 }, (_, i) => ["s" + i, i]));
    let r = await req("/api/mc-ingest", { method: "POST", token: TOK, body: { players_stats: { [U1]: { playtime: 5, ...pad, team: null, team_color: null, last_seen: null, online: true } } } });
    let s = JSON.parse(sqlRows(`SELECT stats FROM mc_player_stats WHERE mc_uuid = '${U1}'`)[0].stats);
    ok(r.s === 200 && s.team === null && s.team_color === null && s.last_seen === null && s.online === true && s.playtime === 5, "Ingest: null → null statt 0, online=true gespeichert (auch bei >24 Feldern)", JSON.stringify(s));
    const a = await req("/api/mc-players/" + nm); ok(a.j?.online === true && a.j?.team === undefined && a.j?.last_seen === undefined, "API: online=true, kein Team/last_seen aus null", a.t.slice(0, 300));
    r = await req("/api/mc-ingest", { method: "POST", token: TOK, body: { v_player_stats_ext: [{ uuid: U1, name: nm, playtime: 6, team: null, team_color: null, last_seen: null, online: false }] } });
    s = JSON.parse(sqlRows(`SELECT stats FROM mc_player_stats WHERE mc_uuid = '${U1}'`)[0].stats);
    ok(r.s === 200 && s.team === null && s.last_seen === null && s.online === false && s.playtime === 6, "Ingest (View-Form): null bleibt null, online=false gespeichert", JSON.stringify(s));
    r = await req("/api/mc-ingest", { method: "POST", token: TOK, body: { players_stats: { [U1]: { playtime: 7, online: "1", team: "" } } } });
    s = JSON.parse(sqlRows(`SELECT stats FROM mc_player_stats WHERE mc_uuid = '${U1}'`)[0].stats);
    ok(s.online === true && s.team === null, "Ingest: online '1' → true, leerer String → null", JSON.stringify(s));
    // null-Stats: nicht als 0 in Leaderboards, keine 'null'/NaN, Sortierung stimmt
    const lbBak = sqlRows("SELECT kind, data, updated_at FROM mc_leaderboards"), snBak = sqlRows("SELECT data, updated_at FROM mc_snapshot WHERE id = 1")[0];
    r = await req("/api/mc-ingest", { method: "POST", token: TOK, body: { leaderboards: { kills: [{ name: "A", value: null }, { name: "B", value: 3 }, { name: "C", value: "" }, { name: "D", value: 9 }] } } });
    let lb = await req("/api/mc-leaderboards"); const kl = lb.j?.total?.lists?.kills;
    ok(r.s === 200 && JSON.stringify(kl) === JSON.stringify([{ name: "D", value: 9 }, { name: "B", value: 3 }]) && !/null|NaN/.test(JSON.stringify(kl)), "Leaderboard (Dict): null/leer verworfen, Sortierung ok", JSON.stringify(kl));
    r = await req("/api/mc-ingest", { method: "POST", token: TOK, body: { v_leaderboards: [{ category: "deaths", name: "A", value: null }, { category: "deaths", name: "B", value: 2 }, { category: "deaths", name: "D", value: 5 }] } });
    lb = await req("/api/mc-leaderboards"); const dl = lb.j?.total?.lists?.deaths;
    ok(r.s === 200 && JSON.stringify(dl) === JSON.stringify([{ name: "D", value: 5 }, { name: "B", value: 2 }]), "Leaderboard (View): null-Zeile verworfen statt 0", JSON.stringify(dl));
    const pa = await req("/api/mc-players"); ok(pa.s === 200 && !/NaN|"null"/.test(pa.t), "Spielerliste ohne NaN/'null' bei null-Stats");
    sql("DELETE FROM mc_leaderboards"); for (const x of lbBak) sql(`INSERT INTO mc_leaderboards (kind, data, updated_at) VALUES ('${x.kind}', '${x.data.replace(/'/g, "''")}', ${x.updated_at})`);
    if (snBak) sql(`UPDATE mc_snapshot SET data = '${snBak.data.replace(/'/g, "''")}', updated_at = ${snBak.updated_at} WHERE id = 1`);
    if (bak) sql(`UPDATE mc_player_stats SET stats = '${bak.stats.replace(/'/g, "''")}', updated_at = ${bak.updated_at} WHERE mc_uuid = '${U1}'`); }
  console.log("I) VIP-Queue");
  { const WID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", WID2 = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff", WID3 = "cccccccc-dddd-4eee-8fff-000000000000", OR = "https://" + HOST;
    const post = (path, body, opt = {}) => req(path, { method: opt.method || "POST", body, cookie: opt.cookie, token: opt.token, origin: opt.origin === undefined ? OR : opt.origin, ip: opt.ip });
    const ack = (acks) => post("/api/mc-vip-commands/ack", { acks }, { token: TOK, origin: null, cookie: null });
    const cmd = (rid) => sqlRows(`SELECT status, reason, ip, ip_hash FROM mc_vip_commands WHERE request_id='${rid}'`)[0];
    // Payloads wörtlich aus docs/vip-api.md (mc-stack 956683c).
    const CWORLD = (o = {}) => ({ id: WID, owner_uuid: U1, owner_name: "Nils", name: "Insel", type: "normal", status: "running", visibility: "friends", slot: "vipworld-2", player_limit: 10, players: 2, invites: [{ uuid: U2, name: "Seller", role: "trusted", added_at: 1793503000000 }], addons: ["keep-inventory"], created_at: 1793500000000, last_started_at: 1793501000000, ...o });
    const CLOG = (o = {}) => ({ at: 1793504000000, admin_uuid: U2, admin_name: "Seller", owner_uuid: U1, owner_name: "Nils", world_id: WID, action: "set_visibility", detail: "private", ...o });
    ok((await post("/api/mc-vip-worlds", { vip_worlds: [] })).s === 401, "VIP-Sync ohne Token → 401");
    const sync = await post("/api/mc-vip-worlds", { synced_at: 1793502000000, vip_worlds: [CWORLD({ info: "Hallo\n§cWelt\u200b  ", invites: [{ uuid: U2, name: "Seller", role: "trusted", added_at: 1793503000000 }, { uuid: "dddddddd-0000-4000-8000-0000000000dd", name: null, role: "member" }, { name: "Alex", role: "mod" }] })], vip_admin_log: [CLOG(), { world_id: WID, admin: D1, owner: U1, action: "start", created_at: 1793504000001 }] }, { token: TOK, origin: null, cookie: null });
    ok(sync.s === 200 && sync.j?.vip_worlds === 1 && sync.j?.vip_admin_log === 1, "VIP-Sync schreibt Welten und Protokoll (Vertrags-Payload)", sync.t);
    const w0 = JSON.parse(sqlRows("SELECT data FROM mc_blobs WHERE kind='vip_worlds'")[0].data)[0];
    ok(w0.name === "Insel" && w0.status === "running" && w0.slot === "vipworld-2" && w0.player_limit === 10 && w0.players === 2 && w0.type === "normal", "Welt: name, status, slot, player_limit aus dem Vertrag", JSON.stringify(w0));
    ok(w0.info === "HalloWelt" && w0.visibility === "friends", "Sanitizer: §c, Steuerzeichen, trim", JSON.stringify(w0.info));
    ok(w0.invites.length === 3 && w0.invites[0].uuid === U2 && w0.invites[0].role === "trusted" && w0.invites[1].name === null && w0.invites[1].role === "member" && w0.invites[2].name === "Alex" && w0.invites[2].role === "member", "Invites: uuid, name null bleibt, Rolle mod → member", JSON.stringify(w0.invites));
    ok(w0.addons.length === 1 && w0.addons[0] === "keep-inventory" && w0.created_at === 1793500000000 && w0.last_started_at === 1793501000000, "addons und Zeiten in Millisekunden", JSON.stringify(w0));
    const l0 = JSON.parse(sqlRows("SELECT data FROM mc_blobs WHERE kind='vip_admin_log'")[0].data);
    ok(l0.length === 1 && l0[0].at === 1793504000000 && l0[0].admin_uuid === U2 && l0[0].admin_name === "Seller" && l0[0].owner_uuid === U1 && l0[0].owner_name === "Nils" && l0[0].detail === "private" && l0[0].action === "set_visibility", "Log: at, admin_uuid, admin_name, owner_uuid, owner_name, detail", JSON.stringify(l0));
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U1, name: "Nils", rank: "vip", color: "&6", weight: 40 }, { uuid: U2, name: "Seller", rank: "builder", color: "&a", weight: 10 }] } });
    const seen0 = await req("/api/mc-vip", { cookie: c1 });
    const slot0 = seen0.j?.worlds?.slots?.[0];
    ok(slot0?.label === "Insel" && slot0?.online === true && slot0?.max === 10 && slot0?.players === 2 && slot0?.members?.some((m) => m.name === null && m.role === "member"), "VIP-Seite: online aus status running, max aus player_limit, name aus name", JSON.stringify(seen0.j?.worlds));
    // Panel v2: ein siebter Regel-Schlüssel im Plugin darf die Welt nicht aus dem Panel werfen.
    await post("/api/mc-vip-worlds", { vip_worlds: [CWORLD({ settings: { gamemode: "creative", pvp: true, weather: "rain" } })] }, { token: TOK, origin: null, cookie: null });
    { // D1 write budget: the same world list again writes 0 rows (updated_at stays)
      const at = () => sqlRows("SELECT updated_at FROM mc_blobs WHERE kind='vip_worlds'")[0]?.updated_at; const a0 = at(); await new Promise((r) => setTimeout(r, 20));
      const again = await post("/api/mc-vip-worlds", { vip_worlds: [CWORLD({ settings: { gamemode: "creative", pvp: true, weather: "rain" } })] }, { token: TOK, origin: null, cookie: null });
      ok(again.s === 200 && a0 != null && at() === a0, "VIP-Sync: gleiche Liste noch einmal schreibt nichts", `${again.s} ${a0} ${at()}`);
    }
    const exSeen = await req("/api/mc-vip", { cookie: c1 });
    const exSlot = exSeen.j?.worlds?.slots?.find((x) => x.id === WID);
    ok(exSlot && exSlot.settings?.pvp === true && exSlot.settings?.gamemode === "creative" && !("weather" in (exSlot.settings || {})), "Sync: unbekannter Regel-Schlüssel wirft die Welt nicht raus", JSON.stringify(exSlot?.settings));
    const keep = await post("/api/mc-vip-worlds", { vip_admin_log: [CLOG({ action: "delete", detail: "" })] }, { token: TOK, origin: null, cookie: null });
    ok(keep.s === 200 && keep.j?.vip_worlds === null && JSON.parse(sqlRows("SELECT data FROM mc_blobs WHERE kind='vip_worlds'")[0].data).length === 1, "fehlender vip_worlds-Key lässt die Welten");
    ok(JSON.parse(sqlRows("SELECT data FROM mc_blobs WHERE kind='vip_admin_log'")[0].data)[0].action === "delete", "delete ist eine Vertrags-Aktion im Log");
    ok((await post("/api/mc-vip-worlds", { vip_worlds: {} }, { token: TOK, origin: null, cookie: null })).s === 400 && JSON.parse(sqlRows("SELECT data FROM mc_blobs WHERE kind='vip_worlds'")[0].data).length === 1, "vip_worlds Objekt → 400, Stand bleibt");
    const before = sqlRows("SELECT data FROM mc_blobs WHERE kind='vip_worlds'")[0].data;
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { vip_worlds: [], vip_admin_log: [] } });
    ok(sqlRows("SELECT data FROM mc_blobs WHERE kind='vip_worlds'")[0].data === before, "Ingest nimmt vip_worlds nicht an");
    const st = await post(`/api/mc-vip/worlds/${WID}/start`, { action: "start", request_id: "vip-7f1e-start" }, { cookie: c1 });
    ok(st.s === 202 && st.j?.op === "start" && st.j?.status === "pending", "Owner start → 202, action im Body ist kein 400", st.t);
    ok((await post(`/api/mc-vip/worlds/${WID}/start`, {}, { cookie: c1 })).s === 409, "zweites start bei pending → 409 busy");
    const pend = await req("/api/mc-vip-commands/pending", { token: TOK });
    ok(pend.s === 200 && pend.j?.items?.[0]?.action === "start" && pend.j.items[0].request_id === "vip-7f1e-start" && pend.j.items[0].discord_id === D1 && !("op" in pend.j.items[0]), "Pending liefert action, nicht op", JSON.stringify(pend.j?.items?.[0]));
    ok((await req("/api/mc-vip-commands/pending")).s === 401, "Pending ohne Token → 401");
    ok(cmd("vip-7f1e-start")?.ip === null && "ip_hash" in (cmd("vip-7f1e-start") || {}), "keine Klartext-IP gespeichert, nur ip_hash (ohne Pepper null)");
    const ack1 = await ack([{ request_id: "vip-7f1e-start", discord_id: D1, status: "done", reason: "" }]);
    ok(ack1.s === 200 && ack1.j?.updated === 1 && cmd("vip-7f1e-start")?.status === "done", "Ack done über request_id und discord_id", ack1.t);
    ok(cmd("vip-7f1e-start")?.ip === null && cmd("vip-7f1e-start")?.ip_hash === null, "IP-Information wird beim Ack gelöscht");
    const ack2 = await ack([{ request_id: "vip-7f1e-start", discord_id: D1, status: "failed", reason: "ram_budget" }]);
    ok(ack2.j?.updated === 0 && cmd("vip-7f1e-start")?.status === "done", "zweites Ack ändert nichts");
    const aged0 = await post(`/api/mc-vip/worlds/${WID}/start`, { request_id: "vip-aged-0" }, { cookie: c1 });
    ok(aged0.s === 202, "start für die Ack-Status-Prüfung", aged0.t);
    ok((await ack([{ request_id: "vip-aged-0", discord_id: D1, status: "confirmed" }, { request_id: "vip-aged-0", discord_id: D1, status: "accepted" }, { request_id: "vip-aged-0", discord_id: D1, status: "rejected" }])).j?.updated === 0 && cmd("vip-aged-0")?.status === "pending", "accepted/rejected/confirmed stehen nicht im Vertrag → verworfen");
    ok((await ack([{ request_id: "vip-aged-0", discord_id: D1, status: "denied", reason: "weil" }])).j?.updated === 0, "unbekannter denied-Grund wird verworfen");
    ok((await ack([{ request_id: "vip-aged-0", discord_id: D1, status: "failed", reason: "not_owner" }])).j?.updated === 0, "denied-Grund gilt nicht für failed");
    ok((await ack([{ request_id: "vip-aged-0", discord_id: D1, status: "denied", reason: "not_owner" }])).j?.updated === 1 && cmd("vip-aged-0")?.reason === "not_owner", "denied mit Vertrags-Grund");
    ok((await post(`/api/mc-vip/worlds/${WID}/visibility`, { request_id: "a", visibility: "private" }, { cookie: c1 })).s === 202, "request_id mit 1 Zeichen ist erlaubt");
    ok((await post(`/api/mc-vip/worlds/${WID}/visibility`, { request_id: "x".repeat(64), visibility: "private" }, { cookie: c1 })).s === 202, "request_id mit 64 Zeichen ist erlaubt");
    ok((await post(`/api/mc-vip/worlds/${WID}/visibility`, { request_id: "a.b", visibility: "private" }, { cookie: c1 })).s === 400, "request_id mit Punkt → 400");
    ok((await post(`/api/mc-vip/worlds/${WID}/visibility`, { request_id: "a:b", visibility: "private" }, { cookie: c1 })).s === 400, "request_id mit Doppelpunkt → 400");
    ok((await post(`/api/mc-vip/worlds/${WID}/visibility`, { request_id: "x".repeat(65), visibility: "private" }, { cookie: c1 })).s === 400, "request_id über 64 Zeichen → 400");
    await ack([{ request_id: "a", discord_id: D1, status: "done", reason: "" }, { request_id: "x".repeat(64), discord_id: D1, status: "done", reason: "" }]);
    const inv = await post(`/api/mc-vip/worlds/${WID}/members`, { name: "Gast" }, { cookie: c1 });
    ok(inv.s === 202 && sqlRows("SELECT role FROM mc_vip_commands WHERE request_id='" + inv.j.request_id + "'")[0]?.role === "member", "invite ohne role → Default member", inv.t);
    await ack([{ request_id: inv.j.request_id, discord_id: D1, status: "done", reason: "" }]);
    await post("/api/mc-vip-worlds", { vip_worlds: [CWORLD(), CWORLD({ id: WID3 })] }, { token: TOK, origin: null, cookie: null });
    const other = await post(`/api/mc-vip/worlds/${WID3}/start`, { request_id: "vip-7f1e-start" }, { cookie: c2 });
    ok(other.s === 202 && sqlRows("SELECT COUNT(*) AS n FROM mc_vip_commands WHERE request_id='vip-7f1e-start'")[0].n === 2, "fremde discord_id darf dieselbe request_id nutzen", other.t);
    await ack([{ request_id: "vip-7f1e-start", discord_id: D2, status: "done", reason: "" }]);
    const aged = await post(`/api/mc-vip/worlds/${WID3}/start`, { request_id: "req-aged" }, { cookie: c1 });
    ok(aged.s === 202, "start nach bestätigtem Auftrag", aged.t);
    ok((await ack([{ request_id: "req-aged", discord_id: D1, status: "expired", reason: "" }])).j?.updated === 0, "expired vor 600000 ms bleibt pending");
    sql("UPDATE mc_vip_commands SET created_at = created_at - 700000 WHERE request_id = 'req-aged'");
    ok((await req("/api/mc-vip-commands/pending", { token: TOK })).j?.items?.some((x) => x.request_id === "req-aged"), "Worker setzt expired nicht");
    ok((await ack([{ request_id: "req-aged", discord_id: D1, status: "expired", reason: "not_trusted" }])).j?.updated === 0, "expired mit fremdem Grund wird verworfen");
    ok((await ack([{ request_id: "req-aged", discord_id: D1, status: "expired", reason: "" }])).j?.updated === 1, "mc-stack setzt expired nach 600000 ms");
    ok((await ack([{ id: sqlRows("SELECT id FROM mc_vip_commands WHERE request_id='vip-7f1e-start'")[0].id, status: "failed", reason: "audit_failed" }])).j?.updated === 0, "Ack nur mit D1-id ändert nichts");
    const again = await post(`/api/mc-vip/worlds/${WID}/start`, { request_id: "vip-7f1e-start" }, { cookie: c1 });
    ok(again.s === 200 && again.j?.duplicate === true, "gleiche request_id und gleicher Body → duplicate");
    ok((await post(`/api/mc-vip/worlds/${WID}/visibility`, { request_id: "vip-7f1e-start", visibility: "private" }, { cookie: c1 })).s === 409, "gleiche request_id, anderer Body → 409");
    ok((await post(`/api/mc-vip/worlds/${WID}/visibility`, { visibility: "public" }, { cookie: c1 })).s === 400, "visibility public → 400");
    ok((await post(`/api/mc-vip/worlds/${WID}/visibility`, { visibility: "private" }, { cookie: c2 })).j?.reason === "not_owner", "trusted darf visibility nicht, Grund not_owner");
    const mem = await post("/api/mc-vip-worlds", { vip_worlds: [CWORLD({ invites: [{ uuid: U2, name: "Seller", role: "member", added_at: 1793503000000 }] })] }, { token: TOK, origin: null, cookie: null });
    ok(mem.s === 200, "Sync auf member");
    ok((await post(`/api/mc-vip/worlds/${WID}/start`, {}, { cookie: c2 })).j?.reason === "not_trusted", "member start → not_trusted");
    await post("/api/mc-vip-worlds", { vip_worlds: [CWORLD({ id: WID3, invites: [{ uuid: U2, name: null, role: "trusted", added_at: 1793503000000 }] })] }, { token: TOK, origin: null, cookie: null });
    const byUuid = await post(`/api/mc-vip/worlds/${WID3}/start`, {}, { cookie: c2 });
    ok(byUuid.s === 202, "trusted wird über die UUID erkannt, auch wenn name null ist", byUuid.t);
    await ack([{ request_id: byUuid.j.request_id, discord_id: D2, status: "done", reason: "" }]);
    await post("/api/mc-vip-worlds", { vip_worlds: [{ id: WID2, owner_uuid: U2, owner_name: "Seller", name: "Basis", status: "stopped", slot: null, player_limit: 5, players: 0, invites: [{ uuid: U1, name: "Nils", role: "trusted", added_at: 1793503000000 }], created_at: 1793500000000, last_started_at: null }] }, { token: TOK, origin: null, cookie: null });
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U2, name: "Seller", rank: "builder", color: "&a", weight: 10 }, { uuid: U1, name: "Nils", rank: "admin", color: "&c", weight: 100 }] } });
    const adm = await post(`/api/mc-vip/worlds/${WID2}/visibility`, { visibility: "private" }, { cookie: c1 });
    ok(adm.s === 202 && adm.j?.op === "set_visibility", "Admin verwaltet fremde Welt ohne 403", adm.t);
    const row = sqlRows(`SELECT actor_uuid, owner_uuid, action FROM mc_vip_commands WHERE request_id='${adm.j.request_id}'`)[0];
    ok(row?.action === "set_visibility" && row.owner_uuid === U2 && row.actor_uuid === U1, "Admin-Zeile nennt Admin und Owner", JSON.stringify(row));
    // Admin: alle Welten ohne 3er-Limit plus Protokoll. VIP: nur eigene/eingeladene Welten, kein Protokoll.
    { const U3 = "22222222-3333-4444-5555-666666666666", WID4 = "dddddddd-eeee-4fff-8aaa-bbbbbbbbbbbb";
      await post("/api/mc-vip-worlds", { vip_admin_log: [CLOG({ at: 1793504000000 }), CLOG({ at: 1793505000000, action: "start", detail: "" })] }, { token: TOK, origin: null, cookie: null });
      await post("/api/mc-vip-worlds", { vip_worlds: [
        { id: WID2, owner_uuid: U2, owner_name: "Seller", name: "Basis", status: "stopped", slot: null, player_limit: 5, players: 0, invites: [{ uuid: U1, name: "Nils", role: "trusted", added_at: 1793503000000 }], created_at: 1793500000000, last_started_at: null },
        CWORLD(),
        CWORLD({ id: WID4, owner_uuid: U3, owner_name: "Gast", name: "Berg", status: "stopped", invites: [], player_limit: 4 }),
      ] }, { token: TOK, origin: null, cookie: null });
      const allW = await req("/api/mc-vip", { cookie: c1 }), slots = allW.j?.worlds?.slots || [];
      ok(allW.j?.admin === true && allW.j?.access === true && slots.length === 3 && [WID, WID2, WID4].every((x) => slots.some((s) => s.id === x)), "Admin sieht alle VIP-Welten ohne 3er-Limit", JSON.stringify(slots.map((s) => s.id)));
      ok(slots.every((s) => s.owner_name === null || typeof s.owner_name === "string") && slots.find((s) => s.id === WID4)?.owner_name === "Gast" && slots.find((s) => s.id === WID4)?.owner === false && slots.find((s) => s.id === WID2)?.owner === false, "Admin sieht den Besitzer jeder Welt", JSON.stringify(slots.map((s) => [s.id, s.owner_name, s.owner])));
      const lg = allW.j?.admin_log;
      ok(lg && Array.isArray(lg.entries) && lg.entries.length === 2 && lg.entries[0].action === "start" && lg.entries[0].action_label === "Welt gestartet" && lg.entries[0].admin_name === "Seller" && lg.entries[0].owner_name === "Nils" && lg.entries[1].action === "set_visibility" && !JSON.stringify(lg).includes("admin_uuid") && !JSON.stringify(lg).includes("owner_uuid"), "Admin-Protokoll: neueste zuerst, Aktion/Admin/Besitzer, keine UUIDs", JSON.stringify(lg));
      // Admin startet eine fremde Welt, auch wenn deren Besitzer keinen Rang mehr hat.
      await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U1, name: "Nils", rank: "admin", color: "&c", weight: 100 }] } });
      const ast = await post(`/api/mc-vip/worlds/${WID4}/start`, { request_id: "vip-admin-foreign" }, { cookie: c1 });
      ok(ast.s === 202 && ast.j?.op === "start" && sqlRows("SELECT owner_uuid FROM mc_vip_commands WHERE request_id='vip-admin-foreign'")[0]?.owner_uuid === U3, "Admin startet fremde Welt ohne Rang des Besitzers", ast.t);
      await ack([{ request_id: "vip-admin-foreign", discord_id: D1, status: "done", reason: "" }]);
      await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U2, name: "Seller", rank: "vip", color: "&6", weight: 40 }, { uuid: U1, name: "Nils", rank: "admin", color: "&c", weight: 100 }] } });
      const vipV = await req("/api/mc-vip", { cookie: c2 }), vIds = (vipV.j?.worlds?.slots || []).map((s) => s.id);
      ok(vipV.j?.access === true && vipV.j?.admin === false && vIds.join() === [WID2, WID].join() && !("admin_log" in vipV.j) && !JSON.stringify(vipV.j?.worlds || {}).includes("admin_log"), "VIP sieht nur eigene und eingeladene Welten, kein Protokoll", JSON.stringify({ ids: vIds, log: vipV.j?.admin_log })); }
    sql(`UPDATE mc_links SET verified = 0 WHERE discord_id = '${D1}'`);
    ok((await post(`/api/mc-vip/worlds/${WID2}/start`, {}, { cookie: c1 })).j?.reason === "not_linked", "ohne Link → not_linked");
    sql(`UPDATE mc_links SET verified = 1 WHERE discord_id = '${D1}'`);
    await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U2, name: "Seller", rank: "builder", color: "&a", weight: 10 }] } });
    ok((await post(`/api/mc-vip/worlds/${WID2}/start`, {}, { cookie: c1 })).j?.reason === "no_rank", "trusted start prüft den Rang des Owners");
    await post("/api/mc-vip-worlds", { vip_worlds: [] }, { token: TOK, origin: null, cookie: null });
    ok(JSON.parse(sqlRows("SELECT data FROM mc_blobs WHERE kind='vip_worlds'")[0].data).length === 0 && JSON.parse(sqlRows("SELECT data FROM mc_blobs WHERE kind='vip_admin_log'")[0].data).length >= 1, "leeres vip_worlds leert Welten, Log bleibt");
    const seen = await req("/api/mc-vip", { cookie: c1 });
    ok(!JSON.stringify(seen.j?.worlds?.slots || []).includes(WID), "nach leerem Sync keine UUID-Slots aus vip_worlds", JSON.stringify(seen.j?.worlds || seen.j?.reason));
    // Panel v2: create prüft laufende Aufträge mit, settings hat einen eigenen Eimer.
    { await post("/api/mc-vip-worlds", { vip_worlds: [] }, { token: TOK, origin: null, cookie: null });
      // Admin (Nils, 06.11.): eigene Welten anlegen und verwalten wie VIP/MVP (Admin = 3 Plätze).
      await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U1, name: "Nils", rank: "admin", color: "&c", weight: 100 }] } });
      const ac = await post("/api/mc-vip/worlds", { request_id: "vip-admin-create", name: "AdminWelt", type: "normal" }, { cookie: c1 });
      ok(ac.s === 202 && ac.j?.op === "create", "Admin: eigene Welt anlegen → 202", ac.t);
      await post("/api/mc-vip-worlds", { vip_worlds: [CWORLD({ status: "stopped", slot: null, players: 0 })] }, { token: TOK, origin: null, cookie: null });
      const ar = await post(`/api/mc-vip/worlds/${WID}/rename`, { request_id: "vip-admin-rename", name: "AdminNeu" }, { cookie: c1 });
      ok(ar.s === 202 && ar.j?.op === "rename", "Admin: eigene Welt umbenennen → 202", ar.t);
      const ad = await post(`/api/mc-vip/worlds/${WID}/delete`, { request_id: "vip-admin-delete", confirm: "Insel" }, { cookie: c1 });
      ok(ad.s === 202 && ad.j?.op === "delete", "Admin: eigene Welt löschen → 202", ad.t);
      // Real website → pending path (review #96/#168): the exact 202 shape the panel follows, the
      // typed delete name as confirm, and the link as it is at dispatch.
      ok(ad.j?.status === "pending" && typeof ad.j?.request_id === "string" && ad.j.request_id === "vip-admin-delete", "Echte 202-Antwort: request_id + status pending", ad.t);
      const dup = await post(`/api/mc-vip/worlds/${WID}/delete`, { request_id: "vip-admin-delete", confirm: "Insel" }, { cookie: c1 });
      ok(dup.s === 200 && dup.j?.duplicate === true && dup.j?.status === "pending", "Delete-Wiederholung mit gleichem Namen → duplicate statt 409", dup.t);
      const pq = (await req("/api/mc-vip-commands/pending", { token: TOK })).j?.items || [];
      const pDel = pq.find((x) => x.request_id === "vip-admin-delete"), pRen = pq.find((x) => x.request_id === "vip-admin-rename");
      ok(pDel?.confirm === "Insel" && pDel?.name === null && pDel?.world_id === WID, "Pending: delete trägt den eingetippten Namen als confirm", JSON.stringify(pDel));
      ok(pDel?.linked === true && pDel?.actor_uuid === U1 && pRen?.linked === true, "Pending: linked=true bei gültiger Verknüpfung", JSON.stringify(pDel));
      sql(`UPDATE mc_links SET verified = 0 WHERE discord_id = '${D1}'`);
      ok(((await req("/api/mc-vip-commands/pending", { token: TOK })).j?.items || []).find((x) => x.request_id === "vip-admin-delete")?.linked === false, "Pending: nach Entknüpfen linked=false (Prüfung beim Abholen)");
      sql(`UPDATE mc_links SET verified = 1, has_role = 0 WHERE discord_id = '${D1}'`);
      ok(((await req("/api/mc-vip-commands/pending", { token: TOK })).j?.items || []).find((x) => x.request_id === "vip-admin-delete")?.linked === false, "Pending: ohne Discord-Rolle linked=false");
      const keepUuid = sqlRows(`SELECT mc_uuid FROM mc_links WHERE discord_id = '${D1}'`)[0].mc_uuid;
      sql(`UPDATE mc_links SET has_role = 1, mc_uuid = '${U2}' WHERE discord_id = '${D1}'`);
      ok(((await req("/api/mc-vip-commands/pending", { token: TOK })).j?.items || []).find((x) => x.request_id === "vip-admin-delete")?.linked === false, "Pending: neu auf anderen Account verknüpft → linked=false");
      sql(`UPDATE mc_links SET mc_uuid = '${keepUuid}' WHERE discord_id = '${D1}'`);
      ok(((await req("/api/mc-vip-commands/pending", { token: TOK })).j?.items || []).find((x) => x.request_id === "vip-admin-delete")?.linked === true, "Pending: zurückverknüpft → linked=true");
      sql("DELETE FROM mc_vip_commands WHERE request_id IN ('vip-admin-create','vip-admin-rename','vip-admin-delete')");
      await post("/api/mc-vip-worlds", { vip_worlds: [] }, { token: TOK, origin: null, cookie: null });
      await req("/api/mc-ingest", { method: "POST", token: TOK, body: { player_ranks: [{ uuid: U1, name: "Nils", rank: "vip", color: "&6", weight: 40 }] } });
      const c1r = await post("/api/mc-vip/worlds", { request_id: "vip-create-1", name: "Kirschtal", type: "flat" }, { cookie: c1 });
      ok(c1r.s === 202 && c1r.j?.op === "create", "create → 202", c1r.t);
      { // Status of an own command: pending until the ack, then the server's real outcome.
        const st0 = await req("/api/mc-vip/requests/vip-create-1", { cookie: c1 });
        ok(st0.s === 200 && st0.j?.status === "pending" && st0.j?.op === "create", "Auftragsstatus: pending vor dem Ack", st0.t);
        ok((await req("/api/mc-vip/requests/vip-create-1", { cookie: c2 })).s === 404, "Auftragsstatus: fremder Auftrag → 404");
        ok((await req("/api/mc-vip/requests/vip-create-1")).s === 401, "Auftragsstatus: ohne Session → 401");
        ok((await req("/api/mc-vip/requests/bad%20id", { cookie: c1 })).s === 400, "Auftragsstatus: ungültige request_id → 400");
        await req("/api/mc-vip-commands/ack", { method: "POST", token: TOK, body: { acks: [{ request_id: "vip-create-1", discord_id: D1, status: "denied", reason: "not_linked" }] } });
        const st1 = await req("/api/mc-vip/requests/vip-create-1", { cookie: c1 });
        ok(st1.j?.status === "denied" && st1.j?.reason === "not_linked", "Auftragsstatus: denied/not_linked nach dem Ack", st1.t);
        sql("UPDATE mc_vip_commands SET status = 'pending', reason = NULL, acked_at = NULL WHERE request_id = 'vip-create-1'");
      }
      const c2r = await post("/api/mc-vip/worlds", { request_id: "vip-create-2", name: "Kirschtal", type: "flat" }, { cookie: c1 });
      ok(c2r.s === 409 && c2r.j?.reason === "name_taken", "zweites create mit gleichem Namen → 409 name_taken", c2r.t);
      const c3r = await post("/api/mc-vip/worlds", { request_id: "vip-create-3", name: "Anders", type: "flat" }, { cookie: c1 });
      ok(c3r.s === 409 && c3r.j?.reason === "no_free_slot", "zweites create zählt den laufenden Auftrag → 409 no_free_slot", c3r.t);
      const pendCreate = sqlRows("SELECT COUNT(*) AS n FROM mc_vip_commands WHERE action = 'create' AND status = 'pending'")[0].n;
      ok(pendCreate === 1, "nur ein create-Auftrag in der Queue", String(pendCreate));
      await post("/api/mc-vip-worlds", { vip_worlds: [CWORLD()] }, { token: TOK, origin: null, cookie: null });
      const setOk = [];
      for (let i = 0; i < 11; i++) setOk.push((await post(`/api/mc-vip/worlds/${WID}/settings`, { request_id: `vip-set-${i + 1}`, settings: { pvp: i % 2 === 0 } }, { cookie: c1 })).s);
      ok(setOk.every((x) => x === 202), "11 Regel-Änderungen in einer Sitzung → 202, kein 429", JSON.stringify(setOk)); }
    sql("DELETE FROM mc_vip_commands"); sql("DELETE FROM mc_blobs WHERE kind IN ('vip_worlds','vip_admin_log')"); sql("DELETE FROM mc_player_ranks");
  }
  sql(`UPDATE mc_player_stats SET stats = json_set(stats, '$.team', 'Rot', '$.team_color', '#FF5555', '$.team_color_code', '&c', '$.last_seen', '2026-10-31T23:05:00Z', '$.online', json('false')) WHERE mc_uuid = '${U1}'`);
  sql(`UPDATE mc_player_stats SET stats = json_set(stats, '$.team', 'Grün', '$.team_color', 'red;x', '$.team_color_hex', '#55ff55', '$.online', 1) WHERE mc_uuid = '${U2}'`);
  // Blog (src/blog.js) over HTTP against the real local D1: admin-only is enforced server-side
  // (c1 = Nils, verified link + rank admin; c2 = Seller, no admin), drafts stay private.
  {
    // The VIP tests above end with an empty mc_player_ranks: make Nils admin for the blog checks and
    // the browser editor test below, then remove the row again.
    const blogAdminUuid = sqlRows(`SELECT mc_uuid FROM mc_links WHERE discord_id = '${D1}' AND verified = 1`)[0]?.mc_uuid;
    sql(`INSERT OR REPLACE INTO mc_player_ranks (uuid, name, rank, color, weight, updated_at) VALUES ('${String(blogAdminUuid || "").replace(/-/g, "")}', 'Nils', 'admin', 'c', 100, 0)`);
    const MH = "nwebnotfound.dev", MO = "https://" + MH, b = (path, o = {}) => req(path, { testHost: MH, ...o });
  // Verwaltung: no trace for guests and non-admins in the public HTML (app index, search index, icons, adm-q); admins get it
  { const traces = ["Verwaltung", '"k":"admin"', "nwebos-admin", "adm-q", "ic-admin"], seen = (t) => traces.filter((w) => t.includes(w));
    for (const path of ["/", "/about", "/portfolio", "/chirp?tab=guestbook"]) {
      const guest = await req(path, { testHost: "nwebnotfound.dev" }), plain = await req(path, { cookie: c2, testHost: "nwebnotfound.dev" }), adm = await req(path, { cookie: c1, testHost: "nwebnotfound.dev" });
      ok(guest.s === 200 && seen(guest.t).length === 0 && plain.s === 200 && seen(plain.t).length === 0, `Verwaltung: kein Hinweis im HTML von ${path} für Gast und Nicht-Admin`, `${seen(guest.t)} | ${seen(plain.t)}`);
      ok(adm.s === 200 && seen(adm.t).length === traces.length, `Verwaltung: im HTML von ${path} für Admins vorhanden`, seen(adm.t).join());
    } }
  // Verwaltung data side (migration 0019, src/admin.js): admin only (others 404), D1 content replaces the code
  // fallback in the windows and the feed at once (cache purged), hidden guestbook entries are not public.
  { const AP = (method, path, body, o = {}) => req(path, { method, cookie: c1, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body, ...o });
    const nonAdmin = await req("/api/admin/projects", { cookie: c2, testHost: "nwebnotfound.dev" }), anonA = await req("/api/admin/projects", { testHost: "nwebnotfound.dev" });
    ok(nonAdmin.s === 404 && anonA.s === 404, "Verwaltung-API: ohne Admin-Rang und ohne Login 404", `${nonAdmin.s} ${anonA.s}`);
    const before = await req("/portfolio", { testHost: "nwebnotfound.dev", os: true });
    const pr = await AP("POST", "/api/admin/projects", { title_de: "E2E-Projekt", title_en: "E2E project", status: "neu", progress: 4, href: "/blog", icon: "blog", text_de: "aus D1" });
    const projectPath = `/api/admin/projects/${pr.j?.item?.id}`;
    const projectPages = () => Promise.all(["/portfolio", "/", "/en/portfolio", "/en"].map((p) => req(p, { testHost: "nwebnotfound.dev", os: true })));
    const hasCard = (pages, titles) => pages.every((page, i) => page.s === 200 && page.t.split(`<b>${titles[i < 2 ? 0 : 1]}</b>`).length === 2);
    const hasNoProject = (pages) => pages.every((page) => page.s === 200 && !page.t.includes("E2E-Projekt") && !page.t.includes("E2E project") && !page.t.includes("CardBound") && !page.t.includes("Diese Website") && !page.t.includes("This website"));
    const isDraft = await projectPages();
    const publicProject = await AP("PATCH", projectPath, { published: 1, version: 1 });
    const after = await projectPages();
    const renamed = await AP("PATCH", projectPath, { title_de: "Neues E2E-Projekt", title_en: "Updated E2E project", version: 2 });
    const edited = await projectPages();
    const noLink = await AP("PATCH", projectPath, { title_de: "CardBound", title_en: "CardBound", href: "", progress: 2, status: "bald", version: 3 });
    const notes = await projectPages();
    ok(noLink.s === 200 && hasCard(notes, ["CardBound", "CardBound"]) && notes.every(({ t }) => {
      const row = t.split(`<li data-project-id="${pr.j.item.id}">`)[1]?.split("</li>")[0];
      return row?.startsWith('<div class="project-note">') && !row.includes("progressbar") && !row.includes("<a ");
    }), "Verwaltung: öffentliches Projekt ohne Link bleibt in beiden Katalogen sichtbar (DE/EN)");
    const withdraw = await AP("PATCH", projectPath, { published: 0, version: 4 });
    const offline = await projectPages();
    ok(before.t.includes("Diese Website") && pr.s === 201 && pr.j?.item?.published === 0 && hasNoProject(isDraft) &&
      publicProject.s === 200 && hasCard(after, ["E2E-Projekt", "E2E project"]) && after[2].t.includes('href="/en/blog" data-open="blog"') &&
      renamed.s === 200 && hasCard(edited, ["Neues E2E-Projekt", "Updated E2E project"]) && edited.every((page) => !page.t.includes("<b>E2E-Projekt</b>") && !page.t.includes("<b>E2E project</b>")) &&
      withdraw.s === 200 && hasNoProject(offline), "Verwaltung: Projektentwurf, Veröffentlichung, Änderung und Rücknahme im Fenster und Desktop-Katalog (DE/EN)", `${pr.s} ${publicProject.s} ${renamed.s} ${withdraw.s}`);
    const stale = await AP("PATCH", projectPath, { text_de: "x", version: 0 }), noOrig = await AP("POST", "/api/admin/projects", { title_de: "x", status: "live", progress: 1 }, { origin: null });
    ok(stale.s === 409 && noOrig.s === 403, "Verwaltung: alte Version 409, ohne Origin 403", `${stale.s} ${noOrig.s}`);
    const nw = await AP("POST", "/api/admin/changelog", { day: "2026-11-08", area: "website", title_de: "E2E-Neuigkeit", text_de: "Ein Satz." });
    const draftWin = await req("/chirp", { testHost: "nwebnotfound.dev", os: true });
    const draftMine = await req("/chirp/feed.xml?f=website", { testHost: "nwebnotfound.dev" });
    const pub = await AP("POST", `/api/admin/changelog/${nw.j?.item?.id}/publish`, { version: 1 });
    const liveWin = await req("/chirp", { testHost: "nwebnotfound.dev", os: true }), feed = await req("/changelog/feed.xml", { testHost: "nwebnotfound.dev" });
    ok(nw.s === 201 && !draftWin.t.includes("E2E-Neuigkeit") && pub.s === 200 && liveWin.t.includes("E2E-Neuigkeit") && feed.t.includes("E2E-Neuigkeit"), "Verwaltung: Neuigkeit erst nach Veröffentlichen im Fenster und im RSS", `${nw.s} ${pub.s}`);
    // Your feed reads publication state afresh: the same address shows the draft's absence, the published row, and its withdrawal at once.
    { const addr = "/chirp/feed.xml?f=server,website", read = () => req(addr, { testHost: "nwebnotfound.dev" });
      const liveMine = await read();
      const wd = await AP("POST", "/api/admin/changelog", { day: "2026-11-07", area: "website", title_de: "E2E-Zurueckgezogen", text_de: "Ein Satz." });
      const wdPub = await AP("POST", `/api/admin/changelog/${wd.j?.item?.id}/publish`, { version: 1 }), wdOn = await read();
      const wdOff = await AP("POST", `/api/admin/changelog/${wd.j?.item?.id}/withdraw`, { version: wdPub.j?.item?.version }), wdGone = await read();
      const fut = await AP("POST", "/api/admin/changelog", { day: "2099-01-01", area: "website", title_de: "E2E-Zukunft", text_de: "Ein Satz." });
      const futPub = await AP("POST", `/api/admin/changelog/${fut.j?.item?.id}/publish`, { version: 1 }), futRead = await read();
      ok(draftMine.s === 200 && !draftMine.t.includes("E2E-Neuigkeit") && liveMine.s === 200 && liveMine.t.includes("E2E-Neuigkeit"), "Dein Feed: Neuigkeit als Entwurf nicht im Feed, veröffentlicht schon", `${draftMine.s} ${liveMine.s}`);
      ok(wdPub.s === 200 && wdOn.t.includes("E2E-Zurueckgezogen") && wdOff.s === 200 && wdGone.s === 200 && !wdGone.t.includes("E2E-Zurueckgezogen") && wdGone.t.includes("E2E-Neuigkeit") && !/max-age|s-maxage/.test(wdGone.h.get("cache-control") || ""),
        "Dein Feed: zurückgezogene Neuigkeit verschwindet an derselben Adresse sofort", `${wdPub.s} ${wdOff.s}`);
      ok(fut.s === 201 && futPub.s !== 500 && futRead.s === 200 && !futRead.t.includes("E2E-Zukunft"), "Dein Feed: Neuigkeit mit Datum in der Zukunft nicht im Feed", `${fut.s} ${futPub.s}`);
      await AP("DELETE", `/api/admin/changelog/${wd.j?.item?.id}`, { version: wdOff.j?.item?.version }); await AP("DELETE", `/api/admin/changelog/${fut.j?.item?.id}`, { version: futPub.j?.item?.version }); }
    const hb = await AP("PATCH", "/api/admin/home/home.hero", { lang: "de", version: 0, data: { name: "Nils", lead: "E2E-Lead aus D1" } });
    const ab = await req("/about", { testHost: "nwebnotfound.dev", os: true });
    ok(hb.s === 200 && ab.t.includes("E2E-Lead aus D1"), "Verwaltung: Über-mich-Text aus D1", hb.s);
    sql("INSERT INTO entries (name, message, discord_id) VALUES ('Spam','e2e-ausblenden','555')");
    const sid = sqlRows("SELECT id FROM entries WHERE message='e2e-ausblenden'")[0].id;
    // Report button: signed in and same-origin only. The entry stays public and shows up as reported; "keep" settles it for good.
    { const rep = (o) => req("/api/guestbook/report", { method: "POST", cookie: c2, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: { id: sid }, ...o });
      const flag = () => sqlRows(`SELECT reported FROM entries WHERE id=${sid}`)[0].reported;
      const anon = await rep({ cookie: "" }), foreign = await rep({ origin: "https://evil.example" }), bad = await rep({ body: { id: "1 OR 1" } }), before = flag();
      ok(anon.s === 401 && foreign.s === 403 && bad.s === 400 && before === 0, "Gästebuch melden: nur angemeldet, gleiche Herkunft, gültige ID", `${anon.s} ${foreign.s} ${bad.s} ${before}`);
      const sent = await rep(), after = flag(), pub = await req("/api/guestbook", { testHost: "nwebnotfound.dev" }), queue = await AP("GET", "/api/admin/guestbook?filter=reported");
      const keep = await AP("POST", `/api/admin/guestbook/${sid}/keep`, {}), again = await rep(), settled = flag();
      ok(sent.s === 200 && after === 1 && JSON.stringify(pub.j).includes("e2e-ausblenden") && JSON.stringify(queue.j).includes("e2e-ausblenden") && keep.s === 200 && again.s === 200 && settled === 2,
        "Gästebuch melden: Eintrag bleibt öffentlich, steht unter Gemeldet, Behalten erledigt ihn dauerhaft", `${sent.s} ${after} ${keep.s} ${settled}`); }
    // Replies and hearts: one level, signed in and same-origin, hidden with their entry, gone with it.
    { const RA = "100000000000000088";
      sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('sreply','${RA}','antwort','Antwort',datetime('now','+1 day'))`);
      const cr = await cookieFor("sreply"), base = { method: "POST", cookie: cr, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev" };
      const list = async () => (await req("/api/guestbook", { testHost: "nwebnotfound.dev" })).j.entries;
      const say = (reply_to) => req("/api/guestbook", { ...base, body: { message: "e2e-antwort", reply_to, token: "XXXX.DUMMY.TOKEN.XXXX" } });
      const heart = (o, on = true, id = sid) => req("/api/guestbook/heart", { ...base, body: { id, on }, ...o });
      const sent = await say(sid), rid = sent.j?.id, nested = await say(rid), none = await say(99999999), odd = await say("1 OR 1");
      const top = (await list()).find((e) => e.id === sid);
      ok(sent.s === 201 && top?.replies?.length === 1 && top.replies[0].id === rid && !("discord_id" in top.replies[0]) && !("parent_id" in top.replies[0]) && !(await list()).some((e) => e.id === rid) && nested.s === 404 && none.s === 404 && odd.s === 400,
        "Gästebuch: Antwort steht unter ihrem Eintrag, nur eine Ebene, ohne Kontofelder", `${sent.s} ${nested.s} ${none.s} ${odd.s}`);
      const anon = await heart({ cookie: "" }), foreign = await heart({ origin: "https://evil.example" }), lost = await heart({}, true, 99999999), bad = await heart({}, "ja");
      const on = await heart(), twice = await heart(), onReply = await heart({}, true, rid), mine = await req("/api/guestbook/heart", { cookie: cr, testHost: "nwebnotfound.dev" }), shown = (await list()).find((e) => e.id === sid), off = await heart({}, false);
      ok(anon.s === 401 && foreign.s === 403 && lost.s === 404 && bad.s === 400 && on.j?.hearts === 1 && twice.j?.hearts === 1 && onReply.j?.hearts === 1 && mine.j?.mine?.join() === [rid, sid].join() && /private/.test(mine.h.get("cache-control") || "") && shown.hearts === 1 && shown.replies[0].hearts === 1 && off.j?.hearts === 0,
        "Gästebuch: ein Herz je Konto und Eintrag, zurücknehmbar, nur angemeldet", `${anon.s} ${foreign.s} ${lost.s} ${bad.s} ${on.j?.hearts} ${twice.j?.hearts} ${mine.j?.mine} ${off.j?.hearts}`);
      const ex = await req("/api/profile/export", { cookie: cr, testHost: "nwebnotfound.dev" });
      sql(`UPDATE entries SET hidden = 1 WHERE id = ${sid}`);
      const away = JSON.stringify(await list()), late = await say(sid), lateHeart = await heart({}, true, rid);
      sql(`UPDATE entries SET hidden = 0 WHERE id = ${sid}`);
      ok(ex.j?.guestbook_hearts?.length === 1 && !away.includes("e2e-antwort") && late.s === 404 && lateHeart.s === 404, "Gästebuch: mit dem Eintrag verschwinden seine Antworten, Herzen stehen im Export", `${late.s} ${lateHeart.s}`);
      // Hearts and replies on official posts (migration 0031): same rules, their own table, listed under `posts`.
      { const pid = (await req("/api/changelog?lang=en&view=chirp", { testHost: "nwebnotfound.dev" })).t.match(/data-entry="(release-\d+)"/)?.[1];
        const ph = (o, on = true, post = pid) => req("/api/guestbook/heart", { ...base, body: { post, on }, ...o }), frag = async () => (await req("/api/changelog?lang=en&view=chirp", { testHost: "nwebnotfound.dev" })).t;
        const cnt = (t, id, attr) => new RegExp(`data-ch-heart="${id}" data-hearts="(\\d+)"`).exec(t)?.[1];
        const anon = await ph({ cookie: "" }), foreign = await ph({ origin: "https://evil.example" }), junk = await ph({}, true, "x y"), inj = await ph({}, true, "release-1 OR 1"), long = await ph({}, true, "blog-" + "a".repeat(81)), str = await ph({}, "ja"), none = await req("/api/guestbook/heart", { ...base, body: { post: pid } });
        ok(!!pid && anon.s === 401 && foreign.s === 403 && junk.s === 400 && inj.s === 400 && long.s === 400 && str.s === 400 && none.s === 400, "Chirp-Herzen: nur angemeldet, gleiche Herkunft, gültige Beitrags-ID und Wert", `${pid} ${anon.s} ${foreign.s} ${junk.s} ${inj.s} ${long.s} ${str.s} ${none.s}`);
        const on = await ph(), twice = await ph(), mine = await req("/api/guestbook/heart", { cookie: cr, testHost: "nwebnotfound.dev" }), shown = await frag(), other = await ph({}, true, "blog-nicht-da");
        ok(on.s === 200 && on.j?.hearts === 1 && twice.j?.hearts === 1 && /private/.test(on.h.get("cache-control") || "") && mine.j?.posts?.includes(pid) && Array.isArray(mine.j?.mine) && /private/.test(mine.h.get("cache-control") || "") && cnt(shown, pid) === "1" && other.j?.hearts === 1,
          "Chirp-Herzen: ein Herz je Konto und Beitrag, GET nennt posts, Zähler im Feed", `${on.s} ${on.j?.hearts} ${twice.j?.hearts} ${JSON.stringify(mine.j)} ${cnt(shown, pid)}`);
        const ex2 = await req("/api/profile/export", { cookie: cr, testHost: "nwebnotfound.dev" });
        ok(ex2.j?.chirp_hearts?.some((r) => r.post_id === pid && r.created_at > 0) && ex2.j.chirp_hearts.length === 2 && !ex2.t.includes("sdel") && !("discord_id" in (ex2.j.chirp_hearts[0] || {})), "Profil-Export: chirp_hearts mit Beitrags-ID und Zeit, ohne Konto-ID", JSON.stringify(ex2.j?.chirp_hearts));
        const off = await ph({}, false), after = await frag(), offAgain = await ph({}, false);
        ok(off.s === 200 && off.j?.hearts === 0 && offAgain.j?.hearts === 0 && cnt(after, pid) === "0", "Chirp-Herzen: zurücknehmbar, Zähler im Feed wieder 0", `${off.j?.hearts} ${cnt(after, pid)}`);
        await ph();
        // Replies to official posts: POST /api/guestbook with `about`, validated like the rest, never together with reply_to.
        const postAbout = (about, extra = {}) => req("/api/guestbook", { ...base, body: { message: "e2e-ueber-beitrag", token: "XXXX.DUMMY.TOKEN.XXXX", about, ...extra } });
        const badId = await postAbout("nicht gültig"), injA = await postAbout("release-1' OR '1"), num = await postAbout(5), obj = await postAbout({ a: 1 }), both = await postAbout(pid, { reply_to: sid }), nul = await postAbout(null);
        const bad = sqlRows(`SELECT COUNT(*) AS n FROM entries WHERE discord_id='${RA}' AND message='e2e-ueber-beitrag' AND about IS NULL`)[0].n;
        ok(badId.s === 400 && injA.s === 400 && num.s === 400 && obj.s === 400 && both.s === 400 && nul.s === 201 && bad === 1, "Gästebuch: about nur als gültige Beitrags-ID, nie zusammen mit reply_to", `${badId.s} ${injA.s} ${num.s} ${obj.s} ${both.s} ${nul.s} ${bad}`);
        sql(`DELETE FROM entries WHERE discord_id='${RA}' AND message='e2e-ueber-beitrag'`);
        const good = await postAbout(pid), row = sqlRows(`SELECT id, about, parent_id FROM entries WHERE id = ${good.j?.id ?? 0}`)[0], pub = (await list()).find((e) => e.id === good.j?.id), f1 = await frag();
        const under = f1.slice(f1.indexOf(`data-entry="${pid}"`));
        ok(good.s === 201 && row?.about === pid && row.parent_id === null && pub?.about === pid && /<ul class="ch-thread"><li class="ch-row ch-v re"[^>]*data-gb-id="/.test(under) && under.includes("e2e-ueber-beitrag") && new RegExp(`data-ch-reply="${pid}"[^>]*>(?:(?!</button>).)*<span>1</span>`).test(f1) && (f1.match(/e2e-ueber-beitrag/g) || []).length === 1,
          "Chirp: Antwort auf einen Beitrag steht unter dem Beitrag, mit Zähler, nicht als eigene Zeile", `${good.s} ${JSON.stringify(row)} ${pub?.about}`);
        const ex3 = await req("/api/profile/export", { cookie: cr, testHost: "nwebnotfound.dev" });
        ok(ex3.j?.guestbook?.some((g) => g.about === pid && g.message === "e2e-ueber-beitrag"), "Profil-Export: Antworten auf Beiträge nennen den Beitrag (about)", JSON.stringify(ex3.j?.guestbook));
        sql(`UPDATE entries SET hidden = 1 WHERE id = ${good.j?.id}`); const hiddenFrag = await frag(); sql(`UPDATE entries SET hidden = 0 WHERE id = ${good.j?.id}`);
        ok(!hiddenFrag.includes("e2e-ueber-beitrag") && !new RegExp(`data-ch-reply="${pid}"[^>]*>(?:(?!</button>).)*<span>1</span>`).test(hiddenFrag), "Chirp: ausgeblendete Antwort verschwindet samt Zähler aus dem Feed", "");
        // A reply older than the newest 50 top-level entries still hangs under its post and still counts (local e2e database only).
        for (let i = 0; i < 55; i++) sql(`INSERT INTO entries (name, message, discord_id) VALUES ('Flut', 'e2e-flut', '${RA}')`);
        const flood = await frag(), floodUnder = flood.slice(flood.indexOf(`data-entry="${pid}"`)); sql(`DELETE FROM entries WHERE message = 'e2e-flut'`);
        ok(/<ul class="ch-thread"><li class="ch-row ch-v re"[^>]*data-gb-id="/.test(floodUnder) && floodUnder.includes("e2e-ueber-beitrag") && new RegExp(`data-ch-reply="${pid}"[^>]*>(?:(?!</button>).)*<span>1</span>`).test(flood),
          "Chirp: Antwort auf einen Beitrag bleibt unter ihrem Beitrag, auch hinter mehr als 50 neueren Einträgen", ""); }
      await heart();
      const del = await req("/api/profile/delete", { ...base, body: { confirm: "delete" } });
      const left = sqlRows(`SELECT (SELECT COUNT(*) FROM entries WHERE discord_id='${RA}') AS e, (SELECT COUNT(*) FROM entry_hearts WHERE discord_id='${RA}') AS h, (SELECT COUNT(*) FROM post_hearts WHERE discord_id='${RA}') AS p`)[0];
      ok(del.s === 200 && left.e === 0 && left.h === 0 && left.p === 0, "Gästebuch: Profil löschen entfernt eigene Antworten und Herzen, auch die auf Chirp-Beiträge", JSON.stringify(left)); }
    const hide = await AP("POST", `/api/admin/guestbook/${sid}/hide`, {});
    const gbPub = await req("/api/guestbook", { testHost: "nwebnotfound.dev" }), gbAdm = await AP("GET", "/api/admin/guestbook?filter=hidden");
    ok(hide.s === 200 && !JSON.stringify(gbPub.j).includes("e2e-ausblenden") && JSON.stringify(gbAdm.j).includes("e2e-ausblenden"), "Verwaltung: ausgeblendeter Gästebucheintrag nicht öffentlich, in der Moderation sichtbar", hide.s);
    const logged = sqlRows("SELECT section, action FROM admin_log ORDER BY id").map((r) => r.section + ":" + r.action).join(",");
    ok(logged === "changelog:publish,changelog:publish,changelog:withdraw,changelog:publish,changelog:delete,changelog:delete,guestbook:keep,guestbook:hide", "Verwaltung: admin_log nur für Veröffentlichen/Behalten/Ausblenden/Löschen, nicht für Anlegen/Speichern", logged);
    // Publication safety: a live row dated after today (Europe/Berlin) stays off Chirp, the API fragment and both feeds
    // until its day. The row of today is the control that the same read path is live.
    { const berlin = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(ms);
      const today = berlin(Date.now()), later = berlin(Date.now() + 2 * 86400000);
      sql(`INSERT INTO changelog (day, area, title_de, text_de, status, sort, version, updated_at) VALUES ('${today}', 'website', 'E2E-Heute', 'x', 'live', 0, 1, 0), ('${later}', 'website', 'E2E-Zukunft', 'x', 'live', 0, 1, 0)`);
      const seen = await Promise.all(["/chirp?tab=changelog", "/en/chirp?tab=changelog", "/api/changelog?lang=de&view=chirp", "/api/changelog?lang=de", "/changelog/feed.xml", "/en/changelog/feed.xml"].map((u) => req(u, { testHost: "nwebnotfound.dev", os: !u.startsWith("/api/") && !u.endsWith(".xml") })));
      ok(seen.every((r) => r.s === 200 && r.t.includes("E2E-Heute") && !r.t.includes("E2E-Zukunft")), "Zukunftsschutz: Eintrag mit späterem Tag weder in Chirp, API noch RSS (heutiger schon)", seen.map((r) => `${r.s}:${r.t.includes("E2E-Heute")}/${r.t.includes("E2E-Zukunft")}`).join(" "));
      // News articles (/chirp/post/<id>, 18 Dec): a feed item opens one entry as a page, not the whole timeline. Same public
      // rows as the feeds: today's entry is there (DE and EN), a future, draft, withdrawn or unknown one is a 404 window.
      sql(`INSERT INTO changelog (day, area, title_de, title_en, text_de, text_en, status, sort, version, updated_at, change_type, pr_url) VALUES ('${today}', 'server', 'E2E-Artikel', 'E2E article', 'Erste Zeile.\nZweite Zeile.', 'First line.', 'live', 0, 1, 0, 'improved', 'https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/4242'), ('${today}', 'website', 'E2E-Entwurf', NULL, 'x', NULL, 'draft', 0, 1, 0, 'new', NULL), ('${today}', 'website', 'E2E-Zurueckgezogen', NULL, 'x', NULL, 'live', 0, 1, 0, 'fixed', NULL)`);
      const cid = (t) => sqlRows(`SELECT id FROM changelog WHERE title_de = '${t}'`)[0].id;
      const [art, future, draft, gone] = ["E2E-Artikel", "E2E-Zukunft", "E2E-Entwurf", "E2E-Zurueckgezogen"].map(cid);
      // a visitor post and a reply to this very entry: neither may show on its article
      sql(`INSERT INTO entries (name, message, created_at) VALUES ('E2E-Gast', 'e2e-besucher-text', datetime('now'))`);
      try { sql(`INSERT INTO entries (name, message, created_at, about) VALUES ('E2E-Gast', 'e2e-antwort-text', datetime('now'), 'release-${art}')`); } catch { /* before migration 0031 */ }
      const page = (p, opt = {}) => req(p, { testHost: "nwebnotfound.dev", os: true, ...opt });
      const de = await page(`/chirp/post/release-${art}`), en = await page(`/en/chirp/post/release-${art}`), chirpPage = await page("/chirp");
      const only = (t) => (t.match(/<article class="cp-art"/g) || []).length === 1 && !/class="ch-row|class="ch-grp|data-gb-id=|ch-compose|e2e-besucher-text|e2e-antwort-text|E2E-Heute/.test(t);
      const art1 = (t) => t.match(/<section class="app" id="app-chirp-post"[\s\S]*?<\/section>/)?.[0] || "";
      ok(de.s === 200 && en.s === 200 && only(de.t) && only(en.t) && chirpPage.t.includes("e2e-besucher-text"),
        "News-Artikel: /chirp/post/release-N und /en/… → 200, genau ein Eintrag, keine anderen Beiträge, Besucher-Posts oder Antworten", `${de.s} ${en.s} ${only(de.t)} ${only(en.t)}`);
      ok(art1(de.t).includes('<h1 id="cp-title">E2E-Artikel</h1>') && art1(de.t).includes('<a rel="author" href="/chirp/@minecraft">Minecraft-Server</a></span> · <time') && art1(de.t).includes('<span class="cp-type">Verbessert</span>') && art1(de.t).includes('<p class="cp-lede">Erste Zeile.</p><p>Zweite Zeile.</p>')
        && art1(de.t).includes("Eine Verbesserung für den Minecraft-Server, veröffentlicht am") && art1(en.t).includes("An improvement for the Minecraft server, released on")
        && art1(de.t).includes("/design/share/chirp-de.jpg") && art1(de.t).includes("pull/4242") && art1(de.t).includes(`href="/chirp?post=release-${art}"`) && art1(en.t).includes('<h1 id="cp-title">E2E article</h1>') && art1(en.t).includes('<span class="cp-type">Improved</span>') && art1(en.t).includes("More in Chirp"),
        "News-Artikel: Titel, Quelle, Datum, Typ, Absätze, Bild, PR und Chirp-Link, ohne JavaScript im HTML (DE/EN)");
      const head = (t, lang) => { const u = `https://nwebnotfound.dev${lang === "en" ? "/en" : ""}/chirp/post/release-${art}`;
        return t.includes(`<link rel="canonical" href="${u}">`) && t.includes(`<meta property="og:url" content="${u}">`) && t.includes(`<title>${lang === "en" ? "E2E article" : "E2E-Artikel"} · NwebOS</title>`)
          && t.includes(`<meta property="og:title" content="${lang === "en" ? "E2E article" : "E2E-Artikel"}">`) && t.includes(`<meta property="og:description" content="${lang === "en" ? "First line." : "Erste Zeile. Zweite Zeile."}">`)
          && t.includes(`<meta property="og:image" content="https://nwebnotfound.dev/design/share/chirp-${lang}.jpg`) && t.includes('<meta property="og:type" content="article">'); };
      ok(head(de.t, "de") && head(en.t, "en") && /no-store/.test(de.h.get("cache-control") || "") && de.h.get("cache-control") === chirpPage.h.get("cache-control") && (de.t.match(/<section class="app"(?! hidden)/g) || []).length === 1,
        "News-Artikel: Titel, canonical, og:title/description/image, Cache wie Chirp, nur der Artikel", de.h.get("cache-control"));
      // T-97: a document for reader views (Feeeed, Safari Reader), not the desktop shell; NewsArticle JSON-LD; ways back.
      { const ld = (t) => { try { return JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(t)?.[1] || "null"); } catch { return null; } };
        const src = (lang) => lang === "en" ? "Minecraft server" : "Minecraft-Server";
        const docOk = (t, lang) => t.includes("nwebos ndoc") && !t.includes("/design/nwebos.js") && !t.includes('id="desk"') && t.includes("/design/nwebos-article.css")
          && ld(t)?.["@type"] === "NewsArticle" && ld(t).headline === (lang === "en" ? "E2E article" : "E2E-Artikel") && ld(t).author?.name === src(lang)
          && t.includes(`href="${lang === "en" ? "/en" : ""}/chirp?post=release-${art}"`) && t.includes(`<meta property="article:author" content="${src(lang)}">`);
        ok(docOk(de.t, "de") && docOk(en.t, "en"), "News-Artikel: Dokument für Lesemodus (kein Desktop-Skript), NewsArticle-JSON-LD, Weg zurück zum Desktop (DE/EN)");
        // Mozilla Readability (the algorithm behind Firefox Reader View; Safari and feed apps work alike) when it is
        // installed next to the harness (NODE_PATH); CI has no copy, so there it is skipped, the markup checks above stay.
        let R = null; try { const rq = createRequire(import.meta.url); R = { ...rq("@mozilla/readability"), JSDOM: rq("jsdom").JSDOM }; } catch { /* not installed */ }
        if (!R) console.log("  – Readability nicht installiert (NODE_PATH): Lesemodus-Extraktion übersprungen");
        else {
          const read = (t, u) => { const doc = new R.JSDOM(t, { url: u }).window.document; return { able: R.isProbablyReaderable(doc), a: new R.Readability(doc).parse() }; };
          const r = [[de.t, "de"], [en.t, "en"]].map(([t, l]) => read(t, `https://nwebnotfound.dev${l === "en" ? "/en" : ""}/chirp/post/release-${art}`));
          ok(r.every(({ able, a }, i) => able && a?.title === (i ? "E2E article" : "E2E-Artikel") && a.byline === src(i ? "en" : "de") && a.length >= 250 && /<img[^>]+share\/chirp-/.test(a.content) && (a.content.match(/<p[ >]/g) || []).length >= 2),
            "News-Artikel: Readability erkennt den Artikel (Titel, Autor, Bild, ≥ 250 Zeichen Text)", JSON.stringify(r.map(({ able, a }) => [able, a?.title, a?.byline, a?.length])));
        } }
      const miss = await Promise.all([`/chirp/post/release-${future}`, `/chirp/post/release-${draft}`, "/chirp/post/release-999999999", "/en/chirp/post/gb-1", "/chirp/post/nope", "/chirp/post/2026-01-01-nichts"].map((p) => page(p)));
      ok(miss.every((r) => r.s === 404 && r.t.includes('data-app="notfound"') && !r.t.includes("E2E-Zukunft") && !r.t.includes("E2E-Entwurf")), "News-Artikel: Zukunft, Entwurf, unbekannt und Gästebuch → 404", miss.map((r) => r.s).join());
      const live = await page(`/chirp/post/release-${gone}`); sql(`UPDATE changelog SET status = 'draft' WHERE id = ${gone}`); const after = await page(`/chirp/post/release-${gone}`);
      ok(live.s === 200 && after.s === 404, "News-Artikel: zurückgezogen → sofort 404", `${live.s} ${after.s}`);
      const blogArt = await page("/chirp/post/blog-eine-navigation-fuer-zwei-seiten", { redirect: "manual" });
      ok([302, 404].includes(blogArt.s) && (blogArt.s === 404 || blogArt.h.get("location") === "/blog/eine-navigation-fuer-zwei-seiten"), "News-Artikel: ein Blogbeitrag öffnet seine eigene Seite (302)", `${blogArt.s} ${blogArt.h.get("location")}`);
      const feedDe = await req("/changelog/feed.xml", { testHost: "nwebnotfound.dev" }), feedEn = await req("/en/changelog/nwebos/feed.xml", { testHost: "nwebnotfound.dev" }), follow = await req("/chirp/atom.xml?f=server", { testHost: "nwebnotfound.dev" });
      const itemOf = (t, title) => t.split(/<item>|<entry>/).find((i) => i.includes(`<title>${title}</title>`)) || "";
      ok(itemOf(feedDe.t, "E2E-Artikel").includes(`<link>https://nwebnotfound.dev/chirp/post/release-${art}</link>`) && itemOf(feedDe.t, "E2E-Artikel").includes("<dc:creator>Minecraft-Server</dc:creator>") && itemOf(feedDe.t, "E2E-Artikel").includes("<media:thumbnail")
        && itemOf(follow.t, "E2E-Artikel").includes(`href="https://nwebnotfound.dev/chirp/post/release-${art}"`) && itemOf(follow.t, "E2E-Artikel").includes("<author><name>Minecraft-Server</name></author>")
        && checkWellFormed(feedDe.t).ok && checkWellFormed(feedEn.t).ok && checkWellFormed(follow.t).ok && !/tab=changelog#|\/changelog#/.test(feedDe.t + feedEn.t + follow.t) && !/e2e-besucher-text|e2e-antwort-text/.test(feedDe.t + follow.t),
        "Feeds: Einträge verlinken ihren Artikel, nennen die Quelle, haben ein Bild, keine Tageslinks und keine Besucher-Posts");
      sql(`DELETE FROM entries WHERE name = 'E2E-Gast'`);
      sql("DELETE FROM changelog WHERE title_de IN ('E2E-Heute', 'E2E-Zukunft', 'E2E-Artikel', 'E2E-Entwurf', 'E2E-Zurueckgezogen')"); }
    // Guestbook flood guard: the fourth entry within ten minutes from one Discord account is a 429 with a wait time,
    // answered before Turnstile (no siteverify call). Older entries do not count (then the missing token is a 403).
    { const RID = "100000000000000077";
      sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('srate','${RID}','rate','Rate',datetime('now','+1 day'))`);
      const cr = await cookieFor("srate"), post = () => req("/api/guestbook", { method: "POST", cookie: cr, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: { message: "Noch ein Eintrag" } });
      sql(`INSERT INTO entries (name, message, discord_id, created_at) VALUES ('Rate','e2e-rate-alt','${RID}',datetime('now','-11 minutes')),('Rate','e2e-rate-alt','${RID}',datetime('now','-12 minutes')),('Rate','e2e-rate-alt','${RID}',datetime('now','-13 minutes'))`);
      const calm = await post();
      sql(`INSERT INTO entries (name, message, discord_id, created_at) VALUES ('Rate','e2e-rate','${RID}',datetime('now','-1 minutes')),('Rate','e2e-rate','${RID}',datetime('now','-2 minutes')),('Rate','e2e-rate','${RID}',datetime('now','-3 minutes'))`);
      const busy = await post(), other = await req("/api/guestbook", { method: "POST", cookie: c2, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: { message: "x" } });
      ok(calm.s === 403 && busy.s === 429 && busy.j?.retry_after >= 30 && busy.j.retry_after <= 600 && busy.h.get("retry-after") === String(busy.j.retry_after) && other.s === 403,
        "Gästebuch: höchstens 3 Einträge pro 10 Minuten und Konto (429 mit Wartezeit), ältere und andere Konten nicht betroffen", `${calm.s} ${busy.s} ${busy.j?.retry_after} ${other.s}`);
      ok(sqlRows(`SELECT COUNT(*) AS n FROM entries WHERE discord_id = '${RID}'`)[0].n === 6, "Gästebuch: abgelehnte Einträge werden nicht gespeichert");
      sql(`DELETE FROM entries WHERE discord_id = '${RID}'`); sql("DELETE FROM sessions WHERE id = 'srate'"); }
    // D1 budget: public GETs of every window (signed out) write nothing. Snapshot of every table's rows (the local
    // engine bumps its own _cf_METADATA counter on each query, so PRAGMA data_version can't tell reads from writes).
    if (sqliteDb) {
      const tabs = sqliteDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('_cf_METADATA', 'sqlite_sequence')").all().map((r) => r.name);
      const dv = () => tabs.map((t) => JSON.stringify(sqliteDb.prepare(`SELECT * FROM "${t}"`).all())).join("|");
      const writers = [];
      for (const w of ["/", "/about", "/portfolio", "/blog", "/blog/eine-navigation-fuer-zwei-seiten", "/chirp", "/chirp?tab=guestbook", "/chirp?tab=rss", "/changelog", "/writing", "/guestbook", "/music", "/trash", "/profile", "/pixelwand", "/en/about", "/nope-404", "/api/guestbook", "/api/blog", "/changelog/feed.xml", "/blog/feed.xml"]) {
        const v = dv(); await req(w, { testHost: "nwebnotfound.dev", os: !w.startsWith("/api/") && !w.endsWith(".xml") }); if (dv() !== v) writers.push(w);
      }
      ok(!writers.length, "D1-Budget: öffentliche Aufrufe aller Fenster schreiben 0 Zeilen", writers.join(" "));
    } else console.log("  (D1-Budget-Prüfung übersprungen: lokale SQLite-Datei nicht gefunden)");
    const oldDelete = await AP("DELETE", projectPath, { version: 4 });
    const removed = await AP("DELETE", projectPath, { version: withdraw.j.item.version });
    await AP("DELETE", `/api/admin/changelog/${nw.j.item.id}`, { version: pub.j.item.version });
    await AP("DELETE", `/api/admin/guestbook/${sid}`);
    sql("DELETE FROM site_blocks");
    const empty = await AP("GET", "/api/admin/projects");
    ok(oldDelete.s === 409 && removed.j.deleted === 1 && empty.j.configured && !empty.j.items.length && hasNoProject(await projectPages()),
      "Verwaltung: letztes Projekt gelöscht, keine Startkarten und neue Einträge bleiben möglich");
    // Restore the never-configured local fixture for the startup tests.
    sql(`DELETE FROM admin_log WHERE section = 'projects' AND item = '${pr.j.item.id}' AND action = 'delete'`); }
  // Texte & Kapitel from D1 (PR C, migration 0021): the fixture series written into D1 through the Verwaltung API
  // renders like the built one (window, chapter text, feeds); edit/draft/publish show at once; empty again = built.
  { const WA = (method, path, body) => req(path, { method, cookie: c1, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body });
    const W = (path) => req(path, { testHost: "nwebnotfound.dev", os: true });
    const sec = (t, k) => { const a = t.indexOf(`id="app-${k}"`), b = t.indexOf('<section class="app"', a + 1); return a < 0 ? "" : t.slice(a, b < 0 ? undefined : b); };
    // D1 mirrors all chapters, but the short stories only exist in the build. Omit just
    // their heading and list so we compare the full window, including all closing tags.
    const series = (t) => sec(t, "writing").replace(/<h3>Kurztexte<\/h3><ul class="dash">[\s\S]*?<\/ul>/, "");
    const art = (t) => (t.match(/<article[\s\S]*?<\/article>/) || [""])[0].replace(/\n?<p class="rexpb">[\s\S]*?<\/aside>/, "").replace(/\n+/g, "\n");   // EPUBs exist only for built texts
    const md = (f) => fs.readFileSync(ROOT + "scripts/fixtures/content/" + f, "utf8").split(/^---$/m).slice(2).join("---").trim();
    const before = { list: series((await W("/writing")).t), ch1: art((await W("/writing/test-fixture-serie/1")).t), ch3: (await W("/writing/test-fixture-serie/3")).s, feed: (await req("/writing/feed.xml", { testHost: "nwebnotfound.dev" })).t };
    const se = await WA("POST", "/api/admin/series", { slug: "test-fixture-serie", title_de: "Test Fixture Series" });
    const at = (d) => Date.parse(d + "T10:00:00Z");
    const mk = (n, title, f, status, d, tags) => WA("POST", "/api/admin/writing", { series_id: se.j?.item?.id, kind: "story", chapter: n, slug: `test-fixture-chapter-${n}`, title_de: title, body_de: md(f), status, published_at: at(d), tags });
    const c1r = await mk(1, "TEST FIXTURE Chapter one", "story-serie-01.md", "live", "2026-09-01", ["fixtures", "fiction"]);
    const c2r = await mk(2, "TEST FIXTURE Chapter two", "story-serie-02.md", "live", "2026-09-08", ["fixtures"]);
    const c3r = await mk(3, "TEST FIXTURE Chapter three (archived)", "story-serie-03-archived.md", "archived", "2026-09-15", ["fixtures"]);
    ok(se.s === 201 && [c1r, c2r, c3r].every((r) => r.s === 201), "Texte (D1): Serie und drei Kapitel über die Verwaltung angelegt", `${se.s} ${c1r.s} ${c2r.s} ${c3r.s}`);
    const dup = await WA("POST", "/api/admin/writing", { series_id: se.j?.item?.id, kind: "story", chapter: 9, slug: "test-fixture-chapter-1", title_de: "doppelt" }), noSer = await WA("POST", "/api/admin/writing", { series_id: 99999, kind: "story", chapter: 1, slug: "x-y", title_de: "x" });
    ok(dup.s === 400 && dup.j?.fields?.join() === "slug" && dup.j?.taken === true && noSer.s === 400 && !noSer.j?.taken && noSer.j?.fields?.join() === "series_id", "Texte (D1): doppelter Slug / fehlende Serie → 400 mit Feld", `${dup.s} ${JSON.stringify(dup.j)} ${noSer.s}`);
    const after = { list: series((await W("/writing")).t), ch1: art((await W("/writing/test-fixture-serie/1")).t), ch3: (await W("/writing/test-fixture-serie/3")).s, feed: (await req("/writing/feed.xml", { testHost: "nwebnotfound.dev" })).t };
    const diff = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i >= a.length && a.length === b.length ? "=" : JSON.stringify([a.slice(Math.max(0, i - 80), i + 80), b.slice(Math.max(0, i - 80), i + 80)]); };
    const titles = (x) => [...x.matchAll(/<title>(?:<!\[CDATA\[)?([^<\]]*)/g)].map((m) => m[1]).filter((x) => /Chapter/.test(x)).join("|");   // the chapters (the built feed also carries the short-text fixtures)
    ok(before.list.includes('href="/writing/test-fixture-serie/3"') && after.list === before.list && before.ch1.length > 0 && after.ch1 === before.ch1 && after.ch3 === 200 && before.ch3 === 200 && titles(after.feed) === titles(before.feed), "Texte (D1): Fenster, Kapiteltext, archiviertes Kapitel und Feed wie aus dem Build", [diff(before.list, after.list), diff(before.ch1, after.ch1), after.ch3, titles(after.feed)].join(" "));
    const ed = await WA("PATCH", `/api/admin/writing/${c1r.j.item.id}`, { title_de: "TEST FIXTURE Kapitel eins (neu)", version: 1 });
    const ch1b = await W("/writing/test-fixture-serie/1");
    const dr = await WA("POST", "/api/admin/writing", { series_id: se.j.item.id, kind: "story", chapter: 4, slug: "test-fixture-chapter-4", title_de: "Vier", body_de: "Viertes Kapitel." });
    const hidden = await W("/writing/test-fixture-serie/4");
    const pub = await WA("POST", `/api/admin/writing/${dr.j?.item?.id}/publish`, { version: 1 });
    const shown = await W("/writing/test-fixture-serie/4"), feed4 = await req("/writing/feed.xml", { testHost: "nwebnotfound.dev" });
    const prog = await req("/api/blog/progress", { method: "POST", cookie: c1, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: { key: "writing:test-fixture-serie:4", pct: 50 } });
    ok(ed.s === 200 && ch1b.t.includes("Kapitel eins (neu)") && dr.s === 201 && hidden.s === 404 && pub.s === 200 && pub.j?.item?.published_at > 0 && shown.s === 200 && shown.t.includes("Viertes Kapitel.") && feed4.t.includes("Vier") && prog.s === 200,
      "Texte (D1): bearbeiten wirkt sofort; Entwurf unsichtbar, veröffentlicht sichtbar (Fenster + Feed), Lesefortschritt kennt das Kapitel", `${ed.s} ${hidden.s} ${pub.s} ${shown.s} ${prog.s}`);
    // a draft series hides its chapters everywhere (review #141): window, direct link, feed
    const sd = await WA("PATCH", `/api/admin/series/${se.j.item.id}`, { status: "draft", version: 1 });
    const hid4 = await W("/writing/test-fixture-serie/4"), hidList = series((await W("/writing")).t), hidFeed = await req("/writing/feed.xml", { testHost: "nwebnotfound.dev" });
    const sl = await WA("PATCH", `/api/admin/series/${se.j.item.id}`, { status: "live", version: 2 });
    const restored4 = await W("/writing/test-fixture-serie/4");
    ok(sd.s === 200 && hid4.s === 404 && !hidList.includes("Test Fixture Series") && hidFeed.s === 200 &&
      !hidFeed.t.includes("Vier") && !hidFeed.t.includes("test-fixture-serie/") && sl.s === 200 && restored4.s === 200,
      "Texte (D1): Serie als Entwurf → Kapitel nicht im Fenster, nicht per Link, nicht im Feed; wieder live → sichtbar",
      `hide ${sd.s}, direct ${hid4.s}, list ${hidList.includes("Test Fixture Series")}, feed ${hidFeed.s} ${titles(hidFeed.t)}, restore ${sl.s}, direct ${restored4.s}`);
    const busy = await WA("DELETE", `/api/admin/series/${se.j.item.id}`, { version: sl.j.item.version });
    for (const r of [ed, c2r, c3r, pub]) await WA("DELETE", `/api/admin/writing/${r.j.item.id}`, { version: r.j.item.version });
    const gone = await WA("DELETE", `/api/admin/series/${se.j.item.id}`, { version: sl.j.item.version });
    ok(busy.j.error === "not_empty" && !sqlRows("SELECT 1 FROM blog_reads WHERE post_id = 'writing:test-fixture-serie:4'").length,
      "Verwaltung: Kapitel schützt die Serie, Löschen entfernt seinen Lesefortschritt");
    const back = series((await W("/writing")).t);
    ok(busy.s === 409 && gone.s === 200 && back === before.list, "Texte (D1): Serie mit Kapiteln nicht löschbar; leer = wieder der Build-Stand", `${busy.s} ${gone.s}`); }
  // Automatic changelog (migration 0022, src/changelog-ingest.js): a merged PR event with the bearer token becomes a live
  // row; the main Neuigkeiten window and the mc /changelog show it; a re-send and a Verwaltung edit are respected.
  { const CI = (body, auth = "Bearer e2e-changelog") => req("/api/changelog/ingest", { method: "POST", testHost: "nwebnotfound.dev", headers: { authorization: auth }, body });
    const ev = (n, body, repo = "NwebNotFound/NwebNotFoundDOTDev") => ({ repository: { full_name: repo }, pull_request: { number: n, merged: true, merged_at: "2026-11-08T12:00:00Z", base: { ref: "main" }, html_url: `https://github.com/${repo}/pull/${n}`, body } });
    const site = await CI(ev(9001, "## Changelog\narea: site\nde: E2E-Automatik – aus dem PR\nen: E2E automation – from the PR"));
    const mc = await CI(ev(9002, "## Changelog\narea: mc\nde: E2E-Serverneuigkeit – automatisch", "NwebNotFound/mc-stack"));
    const bad = await CI(ev(9003, "## Changelog\narea: site\nde: x"), "Bearer falsch"), none = await CI(ev(9004, "## Changelog\nnone"));
    ok(site.s === 201 && mc.s === 201 && bad.s === 401 && none.s === 202, "Changelog-Automatik: PR-Ereignis → Eintrag; falscher Token 401; none übersprungen", `${site.s} ${mc.s} ${bad.s} ${none.s}`);
    const win = await req("/chirp?tab=changelog", { testHost: "nwebnotfound.dev", os: true }), winEn = await req("/en/chirp?tab=changelog", { testHost: "nwebnotfound.dev", os: true }), mcPage = await req("/changelog");
    ok(win.t.includes("E2E-Automatik") && win.t.includes("E2E-Serverneuigkeit") && winEn.t.includes("E2E automation") && mcPage.t.includes("E2E-Serverneuigkeit") && mcPage.t.includes("Automatisch aus den Änderungen") && !mcPage.t.includes("E2E-Automatik"),
      "Changelog-Automatik: Chirp (DE/EN) und mc-/changelog (nur Server-Einträge) zeigen sie", mcPage.s);
    // Release notes share the timeline: the PR link sits in the row of the Updates filter and is hidden (not removed) under other filters without JS.
    { const row = (t) => { const at = t.indexOf("/pull/9001"); return at < 0 ? "" : t.slice(t.lastIndexOf("<li", at), at); }, games = await req("/chirp?f=games", { testHost: "nwebnotfound.dev", os: true });
      ok(win.t.includes("#9001 ↗") && win.t.includes('class="release-link" href="https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/9001"') && /^<li data-f="updates"/.test(row(win.t)) && row(win.t).includes('data-entry="release-'),
        "Chirp: PR-Link im Updates-Eintrag der Zeitleiste sichtbar, unter anderem Filter ausgeblendet", row(win.t).slice(0, 120));
      ok(/<li hidden data-f="updates"|<li[^>]*\bhidden\b[^>]*data-f="updates"/.test(row(games.t)) && games.t.includes("/pull/9001"), "Chirp: unter ?f=games ist derselbe Eintrag ohne JavaScript ausgeblendet", row(games.t).slice(0, 120)); }
    const fragment = (lang, etag) => req("/api/changelog?lang=" + lang, { testHost:"nwebnotfound.dev",
      headers: etag ? { "if-none-match":etag } : {} });
    const newsEnglish = await fragment("en"), newsTag = newsEnglish.h.get("etag");
    const fresh = await fragment("en", newsTag), german = await fragment("de", newsTag);
    ok(newsEnglish.s === 200 && newsEnglish.t.startsWith('<div class="cl2">') && newsEnglish.t.includes("E2E automation")
      && !newsEnglish.t.includes("<script") && newsEnglish.t.includes('href="https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/9001"')
      && newsTag && newsEnglish.h.get("x-news-revision") === newsTag && fresh.s === 304 && !fresh.t && german.s === 200 && german.t.includes("E2E-Automatik"),
      "What’s New shares public entries and release links with the app, with language-specific 304 refreshes", newsEnglish.s);
    { const vq = (etag) => req("/api/changelog?lang=en&view=chirp", { testHost: "nwebnotfound.dev", headers: etag ? { "if-none-match": etag } : {} });
      const view = await vq(), tag = view.h.get("etag"), again = await vq(tag);
      ok(view.s === 200 && view.t.startsWith('<div class="ch-fresh">') && (view.t.match(/data-ch-feed="/g) || []).length === 1 && view.t.includes('data-ch-feed="home"') && !view.t.includes('data-ch-feed="changelog"') && view.t.includes("E2E automation") && view.t.includes('href="https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/9001"') && !view.t.includes("<script") && !view.t.includes('class="msgs"') && tag && again.s === 304,
        "Chirp live refresh: /api/changelog?view=chirp liefert ein Feed (Home mit Release-Notizen) und 304 bei gleichem ETag", `${view.s} ${again.s}`);
      // The guestbook is in the same feed now: a new visitor post changes the ETag and shows up, and goes away again.
      sql("INSERT INTO entries (id, name, message, discord_id) VALUES (900101, 'Frisch', 'e2e-fragment-post', '804')");
      try { const fresh = await vq(tag);
        ok(fresh.s === 200 && fresh.h.get("etag") !== tag && fresh.t.includes('data-gb-id="900101"') && fresh.t.includes("e2e-fragment-post") && fresh.t.includes('data-entry="gb-900101"') && (fresh.t.match(/data-ch-feed="/g) || []).length === 1 && (await vq(fresh.h.get("etag"))).s === 304,
          "Chirp live refresh: Gästebuchbeiträge stehen im selben Feed, ein neuer ändert den ETag", `${fresh.s}`); }
      finally { sql("DELETE FROM entries WHERE id = 900101"); } }
    const again = await CI(ev(9001, "## Changelog\narea: site\nde: E2E-Automatik – aus dem PR\nen: E2E automation – from the PR"));
    const rowId = sqlRows("SELECT id, version FROM changelog WHERE source = 'NwebNotFound/NwebNotFoundDOTDev#9001'")[0];
    const edit = await req(`/api/admin/changelog/${rowId.id}`, { method: "PATCH", cookie: c1, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev", body: { title_de: "Von Nils geändert", version: rowId.version } });
    const resend = await CI(ev(9001, "## Changelog\narea: site\nde: Überschreiben?"));
    const after = sqlRows("SELECT title_de, edited FROM changelog WHERE source = 'NwebNotFound/NwebNotFoundDOTDev#9001'")[0];
    ok(again.s === 200 && again.j?.changed === false && edit.s === 200 && resend.j?.changed === false && after.title_de === "Von Nils geändert" && after.edited === 1 && sqlRows("SELECT COUNT(*) AS n FROM changelog WHERE source LIKE '%#900%'")[0].n === 2,
      "Changelog-Automatik: gleiches Ereignis schreibt nichts, eine Verwaltungs-Änderung wird nie überschrieben, ein Eintrag pro PR", JSON.stringify(after));
    for (const r of sqlRows("SELECT id, version FROM changelog WHERE source LIKE '%#900%'")) await req(`/api/admin/changelog/${r.id}`, { method: "DELETE", body: { version: r.version }, cookie: c1, testHost: "nwebnotfound.dev", origin: "https://nwebnotfound.dev" });
    ok(sqlRows("SELECT COUNT(*) AS n FROM changelog")[0].n === 0, "Changelog-Automatik: Testeinträge entfernt"); }
  // Verwaltung window + entry points (server-rendered for admins only)
  { const W = (path, cookie) => req(path, { cookie, testHost: "nwebnotfound.dev", os: true });
    const anonW = await W("/admin"), otherW = await W("/admin/projects", c2), admW = await W("/admin/projects/12", c1);
    ok(anonW.s === 302 && /\/auth\/discord\/login\?next=/.test(anonW.h.get("location") || "") && otherW.s === 404 && otherW.t.includes('data-app="notfound"') && !otherW.t.includes("nwebos-admin"), "Verwaltung-Fenster: ohne Login → Anmelden, ohne Admin-Rang 404 ohne Spur", `${anonW.s} ${otherW.s}`);
    ok(admW.s === 200 && admW.t.includes('data-app="admin"') && admW.t.includes('data-module="/design/nwebos-admin.js') && admW.t.includes('data-path="/admin/projects/12"') && /private/.test(admW.h.get("cache-control") || ""), "Verwaltung-Fenster für den Admin, privat, mit Unterseite", admW.s);
    const aboutA = await W("/about", c1), aboutO = await W("/about", c2), aboutG = await W("/about");
    const marks = ['data-edit="/admin/home"', 'class="dicon adm"', 'id="adm-q"', 'class="adm-sm"', "nwebos-admin.css"];
    ok(marks.every((m) => aboutA.t.includes(m)) && /private/.test(aboutA.h.get("cache-control") || ""), "Verwaltung-Einstiege (✎, Symbol, Schnellmenü, Startmenü) nur für den Admin", marks.filter((m) => !aboutA.t.includes(m)).join(" "));
    ok(marks.every((m) => !aboutO.t.includes(m) && !aboutG.t.includes(m)), "Verwaltung-Einstiege fehlen für Nicht-Admins und Gäste");
    const ov = await req("/api/admin/overview", { cookie: c1, testHost: "nwebnotfound.dev" }), ovO = await req("/api/admin/overview", { cookie: c2, testHost: "nwebnotfound.dev" });
    ok(ov.s === 200 && typeof ov.j?.projects === "number" && Array.isArray(ov.j?.recent) && ovO.s === 404, "Verwaltung-Übersicht: Zähler für den Admin, 404 sonst", `${ov.s} ${ovO.s}`); }
    ok((await b("/api/blog/admin/posts")).s === 401 && (await b("/api/blog/admin/posts", { cookie: c2 })).s === 403, "Blog-Admin: ohne Login 401, Nicht-Admin 403");
    ok((await b("/api/blog/admin/posts", { method: "POST", cookie: c2, origin: MO, body: { title_de: "x" } })).s === 403 && (await b("/blog/admin", { cookie: c2 })).s === 404, "Blog: Nicht-Admin kann nichts anlegen, Editor 404");
    ok((await b("/api/blog/admin/posts", { method: "POST", cookie: c1, origin: "https://evil.example", body: { title_de: "x" } })).s === 403, "Blog: fremde Origin → 403");
    // Send raw JPEG bytes through the local Worker and the actual D1 binding.
    // The usual b() helper JSON-encodes requests and reads responses as text.
    await checkBlogCovers((target, { user, ...init }) => fetch(BASE + target, {
      ...init, redirect: "manual", headers: { host: HOST, "x-nnf-test-host": MH, "cf-connecting-ip": "10.0.0.1",
        ...init.headers, ...(user ? { cookie: user === "admin" ? c1 : c2 } : {}) },
    }));
    sql("DELETE FROM blog_posts WHERE slug = 'fixture-blog-cover' AND status = 'withdrawn'");
    ok(true, "Blog: Titelbild hochladen, Vorschau, Veröffentlichung, Zugriff, Versionskonflikte und Entfernen");
    // Pictures in posts and texts (migration 0033): upload, validation, draft stays private, public gets a one-day cache.
    await checkContentImages((target, { user, ...init }) => fetch(BASE + target, {
      ...init, redirect: "manual", headers: { host: HOST, "x-nnf-test-host": MH, "cf-connecting-ip": "10.0.0.1",
        ...init.headers, ...(user ? { cookie: user === "admin" ? c1 : c2 } : {}) },
    }), { exec: async (q) => { sql(q); }, rows: async (q) => sqlRows(q) });
    sql("DELETE FROM blog_posts WHERE slug = 'fixture-content-image'");
    ok(true, "Blog: Bilder im Text hochladen, Prüfung, Entwurf bleibt privat, öffentlich mit unveränderlichem Cache, Löschen räumt auf");
    // Version history (migration 0034): what a save replaces is kept, throttled, pruned, admin only, removed with its owner.
    await checkTextVersions((target, { user, ...init }) => fetch(BASE + target, {
      ...init, redirect: "manual", headers: { host: HOST, "x-nnf-test-host": MH, "cf-connecting-ip": "10.0.0.1",
        ...init.headers, ...(user ? { cookie: user === "admin" ? c1 : c2 } : {}) },
    }), { writing: true, exec: async (q) => { sql(q); }, rows: async (q) => sqlRows(q) });
    sql("DELETE FROM blog_posts WHERE slug LIKE 'fixture-text-versions%'"); sql("DELETE FROM writing_items WHERE slug = 'fixture-text-versions-short'"); sql("DELETE FROM text_versions");
    ok(true, "Blog: Verlauf behält den ersetzten Text, drosselt, kürzt auf 30, nur für Admins, Löschen räumt auf");
    const cr = await b("/api/blog/admin/posts", { method: "POST", cookie: c1, origin: MO, body: { title_de: "E2E Beitrag", category: "server", tags: ["e2e"] } });
    ok(cr.s === 201 && cr.j?.slug === "e2e-beitrag", "Blog: Admin legt Entwurf an", cr.s + " " + cr.t.slice(0, 200));
    ok((await b("/blog/e2e-beitrag")).s === 404, "Blog: Entwurf öffentlich unsichtbar");
    const sv = await b(`/api/blog/admin/posts/${cr.j?.id}`, { method: "PUT", cookie: c1, origin: MO, body: { base: cr.j?.updated_at, body_de: "## Teil\n\n<script>alert(1)</script>" } });
    const pb = await b(`/api/blog/admin/posts/${cr.j?.id}/status`, { method: "POST", cookie: c1, origin: MO, body: { status: "published", base: sv.j?.updated_at } });
    const pg = await b("/blog/e2e-beitrag"), ls = await b("/api/blog?q=e2e");
    ok(sv.s === 200 && pb.s === 200 && pg.s === 200 && pg.t.includes('<h2 id="h-teil">Teil</h2>') && !pg.t.includes("<script>alert(1)") && ls.j?.posts?.length === 1, "Blog: speichern, veröffentlichen, Seite sanitisiert, Suche findet Tag", `${sv.s} ${pb.s} ${pg.s}`);
    const rss = await b("/blog/feed.xml");
    ok(rss.s === 200 && /application\/rss\+xml/.test(rss.h.get("content-type") || "") && rss.t.includes("<title>E2E Beitrag</title>"), "Blog: RSS-Feed");
    const enRss = await b("/en/blog/feed.xml"), deRss = await b("/de/blog/feed.xml");
    const fresh = await b("/en/blog/feed.xml", { headers: { "if-none-match": enRss.h.get("etag") } });
    ok(enRss.s === 200 && enRss.t.includes("<language>en</language>") && enRss.t.includes("<dc:language>de</dc:language>") &&
      enRss.t.includes("/en/blog/e2e-beitrag</link>") && !enRss.t.includes("<script>alert(1)") && !enRss.t.includes("<img") &&
      deRss.t === rss.t && fresh.s === 304 && !fresh.t, "Blog RSS uses English routes, falls back per post, omits generic covers and revalidates");
    // #110/#111: self-referencing canonical + hreflang per language on the index, English category strings on /en/blog.
    const bd = await b("/blog"), be = await b("/en/blog"), bp = await b("/en/blog/e2e-beitrag");
    ok(be.t.includes('title="Blog · NwebNotFound" href="/en/blog/feed.xml"'), "English Blog advertises English RSS");
    const can = (t) => (/<link rel="canonical" href="([^"]+)"/.exec(t) || [])[1], hl = (t) => [...t.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => m[1] + " " + m[2]).sort().join("|");
    ok(can(bd.t) === "https://nwebnotfound.dev/blog" && can(be.t) === "https://nwebnotfound.dev/en/blog" && hl(bd.t) === hl(be.t) && hl(be.t) === ["de https://nwebnotfound.dev/blog", "en https://nwebnotfound.dev/en/blog", "x-default https://nwebnotfound.dev/blog"].sort().join("|"), "Blog: canonical je Sprache selbstreferenzierend, hreflang de/en/x-default", `${can(bd.t)} ${can(be.t)} ${hl(be.t)}`);
    ok(be.t.includes('<nav class="cats" aria-label="Topics">') && !be.t.includes('aria-label="Themen"') && bd.t.includes('<nav class="cats" aria-label="Themen">'), "Blog: /en/blog hat englische Themen + aria-label, /blog deutsche");
    ok(bp.s === 200 && can(bp.t) === "https://nwebnotfound.dev/blog/e2e-beitrag" && hl(bp.t) === "", "Blog: Beitrag nur auf Deutsch → canonical auf die deutsche URL, kein hreflang", `${bp.s} ${can(bp.t)}`);
    // A post is an article page for reader views (18 Dec, like /chirp/post/<id>): one article, BlogPosting JSON-LD, no desktop
    // script; the desktop window stays at ?view=desktop and for the shell's own fetches. The feed has a date for every post.
    { const longBody = "## Anfang\n\nDies ist ein längerer Beitrag für den Lesemodus, damit ein Reader genug Text findet und ihn als Artikel erkennt. Er hat mehrere Sätze, einen Absatz nach dem anderen und ganz normalen Fließtext, so wie ein Beitrag auf einem Blog aussieht.\n\nDer zweite Absatz erzählt ein bisschen mehr: was gebaut wurde, was dabei schiefging und warum es sich trotzdem gelohnt hat, die Sache bis zum Ende durchzuziehen und zu veröffentlichen.\n\n- erstens\n- zweitens\n\n## Ende\n\nUnd noch ein dritter Absatz, damit der Text auch nach dem Abzug von Überschriften und Listen deutlich über der Mindestlänge der Lesemodi bleibt.";
      const rc = await b("/api/blog/admin/posts", { method: "POST", cookie: c1, origin: MO, body: { slug: "e2e-lesemodus", title_de: "E2E Lesemodus", summary_de: "Ein kurzer Anreißer.", category: "bauen", tags: ["e2e", "lesen"], body_de: longBody } });
      const rp = await b(`/api/blog/admin/posts/${rc.j?.id}/status`, { method: "POST", cookie: c1, origin: MO, body: { status: "published", base: rc.j?.updated_at } });
      const doc = await b("/blog/e2e-lesemodus"), desk = await b("/blog/e2e-lesemodus?view=desktop"), seg = await b("/blog/e2e-lesemodus", { headers: { "x-nwebos-section": "1" } });
      const ld = (t) => { try { return JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(t)?.[1] || "null"); } catch { return null; } };
      const L = ld(doc.t);
      ok(rc.s === 201 && rp.s === 200 && doc.s === 200 && doc.t.includes("nwebos ndoc") && !doc.t.includes("/design/nwebos.js") && !doc.t.includes('id="desk"') && doc.t.includes("/design/nwebos-article.css")
        && (doc.t.match(/<article /g) || []).length === 1 && (doc.t.match(/<h1[ >]/g) || []).length === 1 && doc.t.includes('<h1 id="cp-title">E2E Lesemodus</h1>') && /<time datetime="20\d\d-/.test(doc.t) && doc.t.includes('<a rel="author"')
        && L?.["@type"] === "BlogPosting" && L.headline === "E2E Lesemodus" && L.inLanguage === "de" && L.author?.name === "Nils" && !!L.datePublished && L.mainEntityOfPage === "https://nwebnotfound.dev/blog/e2e-lesemodus"
        && doc.t.includes('<meta property="article:published_time"') && doc.t.includes('<meta property="article:tag" content="lesen">') && doc.t.includes('<meta property="og:type" content="article">') && doc.t.includes('href="/blog/e2e-lesemodus?view=desktop"') && doc.t.includes("Im NwebOS-Desktop öffnen"),
        "Blogbeitrag: Dokument für Lesemodus (ein Artikel, h1, Datum, Autor, BlogPosting-JSON-LD, kein Desktop-Skript) mit Weg in den Desktop", `${rc.s} ${rp.s} ${doc.s} ${(doc.t.match(/<article /g) || []).length} ${(doc.t.match(/<h1[ >]/g) || []).length} ${JSON.stringify(L)?.slice(0, 200)} ${doc.t.slice(doc.t.indexOf("<h1") - 80, doc.t.indexOf("<h1") + 400)}`);
      ok(desk.s === 200 && desk.t.includes('id="desk"') && desk.t.includes('class="rd blt"') && desk.t.includes("/design/nwebos.js") && seg.s === 200 && seg.t.includes('class="rd blt"') && !seg.t.includes("nwebos ndoc"),
        "Blogbeitrag: ?view=desktop und der Abruf der Shell liefern das Lese-Fenster des Desktops", `${desk.s} ${seg.s}`);
      let R = null; try { const rq = createRequire(import.meta.url); R = { ...rq("@mozilla/readability"), JSDOM: rq("jsdom").JSDOM }; } catch { /* not installed */ }
      if (!R) console.log("  – Readability nicht installiert (NODE_PATH): Lesemodus-Extraktion des Blogbeitrags übersprungen");
      else {
        const rd = await b("/en/blog/e2e-lesemodus"); const read = (t, u) => { const d = new R.JSDOM(t, { url: u }).window.document; return { able: R.isProbablyReaderable(d), a: new R.Readability(d).parse() }; };
        const r = read(doc.t, "https://nwebnotfound.dev/blog/e2e-lesemodus");
        ok(r.able && r.a?.title === "E2E Lesemodus" && r.a.byline === "Nils" && r.a.length >= 300 && /<h2/.test(r.a.content) && (r.a.content.match(/<p[ >]/g) || []).length >= 3 && /<li>/.test(r.a.content) && r.a.lang === "de",
          "Blogbeitrag: Readability erkennt den Artikel (Titel, Autor, Absätze, Liste, Sprache, ≥ 300 Zeichen)", JSON.stringify([r.able, r.a?.title, r.a?.byline, r.a?.length, r.a?.lang]));
      }
      // a post without a publication date still has one in the feed (its last change) and never prints "null"
      sql("UPDATE blog_posts SET published_at = NULL WHERE slug = 'e2e-lesemodus'");
      const nd = await b("/blog/feed.xml"), ndPage = await b("/blog/e2e-lesemodus"), ndApi = await b("/api/blog?q=lesemodus");
      const ndItem = nd.t.split("<item>").find((i) => i.includes("e2e-lesemodus")) || "";
      ok(/<pubDate>[A-Z][a-z]{2}, \d\d [A-Z][a-z]{2} 20\d\d \d\d:\d\d:\d\d GMT<\/pubDate>/.test(ndItem) && !/>null<|undefined|NaN/.test(nd.t.replace(/<description><!\[CDATA\[[\s\S]*?\]\]><\/description>/g, "")) && ndPage.s === 200 && /<time datetime="20\d\d-/.test(ndPage.t) && ndApi.j?.posts?.[0]?.published_at > 0,
        "Blog-RSS: Beitrag ohne Veröffentlichungsdatum bekommt die Zeit der letzten Änderung, nie \"null\" (Feed, Seite, API)", ndItem.slice(0, 260));
      sql("DELETE FROM blog_posts WHERE slug = 'e2e-lesemodus'"); }
    await b(`/api/blog/admin/posts/${cr.j?.id}/status`, { method: "POST", cookie: c1, origin: MO, body: { status: "withdrawn", base: pb.j?.updated_at } });
    const adm = await b("/blog/admin", { cookie: c1, os: true });
    const admOld = await b("/blog/admin", { cookie: c1 }), admGuest = await b("/blog/admin", { os: true }), admOther = await b("/blog/admin", { cookie: c2, os: true });
    ok(adm.s === 200 && adm.t.includes('class="no-js nwebos"') && adm.t.includes('id="app-blog-edit"') && adm.t.includes('data-module="/design/nwebos-editor.js') && /private/.test(adm.h.get("cache-control") || "") && adm.h.get("x-robots-tag") === "noindex", "NwebOS: Blog-Editor ist ein Fenster (Admin, privat, noindex)", String(adm.s));
    ok(admGuest.s === 302 && (admGuest.h.get("location") || "").startsWith("/auth/discord/login") && admOther.s === 404 && admOther.t.includes('id="app-notfound"') && !admOther.t.includes("app-blog-edit") && admOld.s === 200 && admOld.t.includes('id="app-blog-edit"'), "NwebOS-Editor: Gast → Login, Nicht-Admin → 404-Fenster; auch mit Opt-out das Fenster (die #106-Seite ist weg)", `${admGuest.s} ${admOther.s} ${admOld.s}`);
    // A draft with a preview link for the NwebOS deep-link check (the ?preview= token must survive the boot).
    const dr = await b("/api/blog/admin/posts", { method: "POST", cookie: c1, origin: MO, body: { slug: "nwebos-entwurf", title_de: "NwebOS Entwurf", body_de: "## Teil\n\nEntwurfstext." } });
    process.env.NWEBOS_PREVIEW = `/blog/nwebos-entwurf?preview=${dr.j?.preview_token || ""}`;
    ok(dr.s === 201, "Blog: Entwurf mit Vorschau-Link für NwebOS", String(dr.s));
    // Two published posts for the NwebOS blog windows below (scripts/nwebos-apps-ui.py).
    for (const p of [
      { slug: "vip-welten", title_de: "VIP-Welten direkt von der Website starten", summary_de: "Welt anlegen, starten, Freunde einladen.", category: "server", tags: ["vip", "minecraft"], body_de: "## Start\n\nText." },
      { slug: "eine-navigation-fuer-zwei-seiten", title_de: "Eine Navigation für zwei Seiten", summary_de: "Wie Hauptseite und Server-Seite eine Leiste teilen.", category: "bauen", tags: ["navigation", "css"], body_de: "## Zwei Seiten, zwei Leisten\n\nText eins.\n\n## Eine Leiste für beide\n\n> Kurz gesagt: eine Leiste.\n\n- gleiche Reihenfolge\n- passendes Bild\n\n## Was schiefging\n\nMehr Text." },
    ]) {
      const c = await b("/api/blog/admin/posts", { method: "POST", cookie: c1, origin: MO, body: p });
      const s = await b(`/api/blog/admin/posts/${c.j?.id}/status`, { method: "POST", cookie: c1, origin: MO, body: { status: "published", base: c.j?.updated_at } });
      ok(c.s === 201 && s.s === 200, `Blog: Beitrag ${p.slug} für NwebOS veröffentlicht`, `${c.s} ${s.s}`);
    }
  }
  py("NwebOS-Blog-Editor im Browser fehlgeschlagen", "scripts/nwebos-editor-ui.py", BASE, c1, c2);
  py("Blog reading, return and filters failed", "scripts/nwebos-journal-ui.py", BASE);
  py("Blog and Chirp window refresh failed", "scripts/nwebos-blog-refresh-ui.py", BASE);
  py("Blog cover editor failed", "scripts/blog-cover-ui.py", BASE, c1);
  py("Blog article page failed", "scripts/blog-article-ui.py", BASE);
  // Verwaltung (still admin here): the browser flows, then the tap guard on its views (signed-in only)
  const releaseTest = spawnSync(process.execPath, ["scripts/studio-archive-test.mjs"], { cwd: ROOT, stdio: "inherit" });
  ok(releaseTest.status === 0, "Studio: SHA-256, GitHub-Archiv und Wiederherstellung mit isolierter SQLite-Datenbank");
  const storageTest = spawnSync(process.execPath, ["scripts/studio-http.mjs", BASE, c1, c2], { cwd: ROOT, stdio: "inherit" });
  ok(storageTest.status === 0, "Studio: private 20-MiB-Datei, Upload fortsetzen und Bytebereiche");
  py("Studio: Upload, Mixer und Downloads fehlgeschlagen", "scripts/studio-ui.py", BASE, c1, c2);
  // Use real public row IDs for the project links. The empty-database seed
  // has no IDs and should never offer a link based on a row's position.
  // Fill enough rows to require scrolling even after the phone rotates.
  sql(`INSERT INTO projects (sort, status, href, icon, title_de, title_en, text_de, updated_at) VALUES
    (10,'live','/blog','blog','Share-A','Shared A','First',0),
    (20,'neu','','music','Share-B','Shared B','An idea',0),
    (30,'live','/writing','writing','Share-C','Shared C','A book',0),
    (40,'live','/music','music','Share-D','Shared D','A recording',0),
    (50,'neu','','music','Share-E','Shared E','Last project',0)`);
  try { py("About, project links or app recovery failed", "scripts/nwebos-startup-ui.py", BASE, c1); }
  finally { sql("DELETE FROM projects WHERE title_de IN ('Share-A','Share-B','Share-C','Share-D','Share-E')"); }
  py("Mobile Admin panels and recovery failed", "scripts/nwebos-admin-mobile-ui.py", BASE, c1);
  for (const engine of enginesFor("scripts/draft-import-ui.py")) {
    const token = C.randomUUID().slice(0, 8);
    pyFor(engine, "Markdown drafts failed", "scripts/draft-import-ui.py", BASE, c1, c2, token);
  }
  py("NwebOS-Verwaltung im Browser fehlgeschlagen", "scripts/nwebos-admin-ui.py", BASE, c1, c2);
  // The following unrelated desktop tests use the never-configured project
  // catalog. Reset the deletion markers from this disposable UI fixture only.
  sql("DELETE FROM admin_log WHERE section = 'projects' AND action = 'delete' AND json_extract(before_json, '$.title_de') IN ('Seed-Projekt','Phone-Projekt','CardBound')");
  // the guard sees the full forms only with start data (an empty table shows "Startdaten fehlen"): one row each, removed after
  sql("INSERT INTO projects (sort, status, progress, href, icon, title_de, text_de, version, updated_at) VALUES (1, 'live', 10, '/about', 'about', 'Guard-Projekt', 'x', 1, 0)");
  sql("INSERT INTO changelog (day, area, title_de, text_de, status, sort, version, updated_at) VALUES ('2026-11-01', 'website', 'Guard-Neuigkeit', 'x', 'live', 0, 1, 0)");
  process.env.GUARD_ROUTES = "/admin,/admin/home,/admin/studio,/admin/gallery,/admin/projects,/admin/projects/new,/admin/changelog,/admin/changelog/new,/admin/guestbook,/admin/writing,/admin/writing/new,/admin/series/new,/blog/admin,/about"; process.env.GUARD_WHO = "owner";
  phoneGuard("NwebOS-Stil-Wächter Verwaltung (Tippflächen) fehlgeschlagen", c1);
  delete process.env.GUARD_ROUTES; delete process.env.GUARD_WHO;
  sql("DELETE FROM projects WHERE title_de = 'Guard-Projekt'"); sql("DELETE FROM changelog WHERE title_de = 'Guard-Neuigkeit'");
  py("NwebOS-UX-Regressionen (Sprache, Icons, Selektion, Musik, Edit-Stift) fehlgeschlagen", "scripts/nwebos-ux-ui.py", BASE, c1);
  py("NwebOS: Fenstermenüs fehlgeschlagen", "scripts/nwebos-menu-ui.py", BASE, c1, c2);
  // Gallery admin (T-99 part 2): owner only, Origin checked, uploads are drafts, publishing (with a Chirp note) and
  // withdrawing reach the public page and the feed at once, safe delete. Local D1 only; every row is removed again.
  {
    const T = { testHost: "nwebnotfound.dev" }, own = { ...T, cookie: c1 }, O = "https://nwebnotfound.dev";
    const [anon, seller, owner] = await Promise.all([req("/api/admin/gallery", T), req("/api/admin/gallery", { ...T, cookie: c2 }), req("/api/admin/gallery", own)]);
    ok(anon.s === 404 && seller.s === 404 && owner.s === 200 && Array.isArray(owner.j?.items) && owner.j.usage?.quota > 0 && /private, no-store/.test(owner.h.get("cache-control") || ""),
      "Galerie-Verwaltung: nur der Inhaber (Gast und Nicht-Inhaber 404), privat", [anon.s, seller.s, owner.s].join(" "));
    const noOrigin = await req("/api/admin/gallery/collections", { ...own, method: "POST", body: { slug: "e2e-x", title_de: "X" } });
    const evil = await req("/api/admin/gallery/collections", { ...own, method: "POST", body: { slug: "e2e-x", title_de: "X" }, origin: "https://evil.example" });
    ok(noOrigin.s === 403 && evil.s === 403, "Galerie-Verwaltung: Schreiben nur mit eigener Origin", `${noOrigin.s} ${evil.s}`);
    const fd = new FormData(), png = fs.readFileSync(ROOT + "public/design/desktop/cat-180.png");
    fd.append("meta", JSON.stringify({ collection: "personal", title_de: "E2E Upload Katze", slug: "e2e-upload", kind: "pixel", status: "published" }));
    fd.append("display", new Blob([png], { type: "image/png" }), "d");
    const up = await fetch(BASE + "/api/admin/gallery/artworks", { method: "POST", body: fd, headers: { host: HOST, "x-nnf-test-host": "nwebnotfound.dev", cookie: c1, origin: O } }).then(async (r) => ({ s: r.status, j: await r.json() }));
    const id = up.j?.item?.id;
    const draftPage = await req("/gallery/personal/e2e-upload", T), draftImg = up.j?.item ? await req("/api/gallery/img/" + up.j.item.display_key, T) : { s: 0 };
    ok(up.s === 201 && up.j.item.status === "draft" && draftPage.s === 404 && draftImg.s === 404, "Galerie-Verwaltung: Upload ist ein Entwurf, Seite und Bilddatei bleiben 404", `${up.s} ${draftPage.s} ${draftImg.s}`);
    const pub = await req("/api/admin/gallery/artworks/" + id, { ...own, method: "PATCH", origin: O, body: { updated_at: up.j?.item?.updated_at, status: "published", announce: true, title_en: "E2E upload cat" } });
    const [page, feed, chirp] = await Promise.all([req("/gallery/personal/e2e-upload", T), req("/changelog/feed.xml", T), req("/chirp", T)]);
    ok(pub.s === 200 && pub.j.item.public && page.s === 200 && page.t.includes("E2E Upload Katze") && feed.t.includes("Neu in der Galerie: E2E Upload Katze") && chirp.t.includes("Neu in der Galerie: E2E Upload Katze"),
      "Galerie-Verwaltung: Veröffentlichen zeigt das Bild sofort, die Ankündigung steht in Chirp und im Feed", `${pub.s} ${page.s}`);
    const off = await req("/api/admin/gallery/artworks/" + id, { ...own, method: "PATCH", origin: O, body: { updated_at: pub.j?.item?.updated_at, status: "withdrawn" } });
    const [page2, feed2, chirp2] = await Promise.all([req("/gallery/personal/e2e-upload", T), req("/changelog/feed.xml", T), req("/chirp", T)]);
    ok(off.s === 200 && !off.j.item.public && page2.s === 404 && !feed2.t.includes("E2E Upload Katze") && !chirp2.t.includes("E2E Upload Katze"), "Galerie-Verwaltung: Zurückziehen nimmt Bild und Ankündigung sofort heraus", `${off.s} ${page2.s}`);
    const keep = await req("/api/admin/gallery/artworks/" + id, { ...own, method: "DELETE", origin: O, body: { confirm: "e2e-upload" } });
    const trash = await req(`/api/admin/gallery/artworks/${id}/trash`, { ...own, method: "POST", origin: O, body: {} });
    const gone = await req("/api/admin/gallery/artworks/" + id, { ...own, method: "DELETE", origin: O, body: { confirm: "e2e-upload" } });
    ok(keep.s === 409 && trash.s === 200 && gone.s === 200 && sqlRows(`SELECT COUNT(*) AS n FROM gallery_artworks WHERE id = ${Number(id) || 0}`)[0].n === 0 && sqlRows("SELECT COUNT(*) AS n FROM changelog WHERE source LIKE 'gallery:%'")[0].n === 0,
      "Galerie-Verwaltung: endgültig löschen erst aus dem Papierkorb", [keep.s, trash.s, gone.s].join(" "));
  }
  py("Gallery admin: upload, edit, publish, order, trash and phone failed", "scripts/gallery-admin-ui.py", BASE, c1);
  py("Gallery: routes, no-JS pages, viewer keys, favourites, wallpaper and phone failed", "scripts/gallery-ui.py", BASE, c1);
  // Nils' tray status: the script writes home.status through the admin API (local D1, c1 is still admin here) and lets it expire again at the end.
  py("NwebOS: XP-Taskleiste (Status-Sprechblase, geparkte Fenster, Uhr, Sprachlinks) fehlgeschlagen", "scripts/nwebos-status-ui.py", BASE, c1);
  sql("DELETE FROM mc_player_ranks WHERE name = 'Nils' AND rank = 'admin' AND weight = 100 AND updated_at = 0");
  // NwebOS (src/nwebos.js) is the default (Nils 07.11.); ?nwebos=0 opts out to the current pages, which stay for
  // paths without an NwebOS app yet.
  {
    const MH = "nwebnotfound.dev", n = (path, o = {}) => req(path, { testHost: MH, os: true, ...o });
    const home = await n("/"), de = await n("/de"), en = await n("/en"), gb = await n("/chirp?tab=guestbook");
    ok([home, de, en, gb].every((r) => r.s === 200 && r.t.includes('class="no-js nwebos"')) && gb.t.includes('id="app-chirp"') && en.t.includes('<html lang="en" class="no-js nwebos">'), "NwebOS: Standard auf /, /de, /en und /chirp?tab=guestbook (ohne Cookie)", [home, de, en, gb].map((r) => r.s).join(" "));
    // fix/nwebos-no-optout: no old pages any more. A left-over opt-out link goes to the clean URL and clears the old
    // cookie; the old cookie itself changes nothing.
    const out = await n("/about?nwebos=0"), back = await n("/about?nwebos=1");
    ok(out.s === 302 && out.h.get("location") === "/about" && /^nnf_os=; Path=\/; Max-Age=0/.test(out.h.get("set-cookie") || "") && back.s === 302 && /Max-Age=0/.test(back.h.get("set-cookie") || ""), "NwebOS: ?nwebos=0|1 → saubere URL, altes Opt-out-Cookie gelöscht", `${out.s} ${back.s} ${out.h.get("set-cookie")}`);
    const old = await n("/chirp?tab=guestbook", { cookie: "nnf_os=0" }), oldHome = await n("/", { cookie: "nnf_os=0" }), head = await n("/about", { method: "HEAD" });
    ok(old.s === 200 && old.t.includes('class="no-js nwebos"') && oldHome.t.includes('class="no-js nwebos"') && !old.t.includes("u-bar"), "NwebOS: altes Opt-out-Cookie zeigt trotzdem NwebOS (keine alten Seiten)", `${old.s} ${oldHome.s}`);
    ok(head.s === 200 && head.t === "", "NwebOS: HEAD antwortet wie GET, ohne Body", `${head.s} ${head.t.length}`);
    // #nwebos-apps: every main-site page is a window; HTTP status and caching stay honest.
    const osOn = (r) => r.t.includes('class="no-js nwebos"');
    const blog = await n("/blog"), post = await n("/blog/eine-navigation-fuer-zwei-seiten"), miss = await n("/blog/gibt-es-nicht"), prof = await n("/profile"), profIn = await n("/profile", { cookie: c1 }), chl = await n("/chirp"), mc = await req("/");
    ok([blog, prof, chl].every((r) => r.s === 200 && osOn(r)) && post.s === 200 && post.t.includes('class="no-js nwebos ndoc"') && blog.t.includes('id="app-blog"') && post.t.includes('id="app-blog-post"') && miss.s === 404 && osOn(miss) && miss.t.includes('id="app-notfound"') && mc.t.includes('class="no-js nwebos edb mc"') && !mc.t.includes('id="app-blog"'), "NwebOS: Blog, Beitrag, Profil, Chirp als Fenster, unbekannter Beitrag = 404-Fenster, mc.* = Block Edition (eigene Apps)", `${blog.s} ${post.s} ${miss.s} ${prof.s} ${chl.s} ${mc.s}`);
    ok(/private/.test(prof.h.get("cache-control") || "") && prof.h.get("x-robots-tag") === "noindex" && !prof.t.includes("Weiterlesen") && profIn.t.includes("Nils"), "NwebOS: Profil privat (private, noindex), Gast ohne Daten");
    const other = await Promise.all(["/music", "/writing", "/trash", "/pixelwand", "/en/blog", "/de/blog"].map((p) => n(p)));
    const unk = await n("/sommerfest"), ws = await n("/writing/series/x"), w1 = await n("/writing/gibt-es-nicht"), feed = await n("/blog/feed.xml"), css = await n("/design/nwebos-apps.css");
    ok(other.every((r) => r.s === 200 && osOn(r)) && unk.s === 404 && osOn(unk) && ws.s === 404 && osOn(ws) && w1.s === 404 && osOn(w1) && feed.s === 200 && !osOn(feed) && css.s === 200, "NwebOS: Musik, Texte, Papierkorb, Kommt bald, /de /en, 404-Fenster, alte /writing-Adressen, Feed und Assets unberührt", [...other, unk, ws, w1, feed, css].map((r) => r.s).join(" "));
    // phone audit A14: the changelog as RSS per language, autodiscovery in every NwebOS head
    const clf = await n("/changelog/feed.xml"), clfEn = await n("/en/changelog/feed.xml"), osHome = await n("/");
    ok(clf.s === 200 && /application\/rss\+xml/.test(clf.h.get("content-type") || "") && clf.t.includes("<item>") && clf.t.includes("<language>de</language>") && clfEn.s === 200 && clfEn.t.includes("<language>en</language>")
      && osHome.t.includes('type="application/rss+xml" title="Blog · NwebNotFound" href="/blog/feed.xml"') && osHome.t.includes('href="/changelog/feed.xml"') && !osHome.t.includes('href="/writing/feed.xml"'), "NwebOS: Neuigkeiten-Feed DE/EN, Autodiscovery im Head", `${clf.s} ${clfEn.s}`);
    // Reactions and reading progress: only signed in, same-origin JSON; sun is a valid kind (migration 0017).
    const rx = (o) => req("/api/blog/react", { method: "POST", testHost: MH, origin: "https://" + MH, ...o });
    const g = await rx({ body: { slug: "vip-welten", kind: "heart" } }), ev = await rx({ cookie: c1, origin: "https://evil.example", body: { slug: "vip-welten", kind: "heart" } });
    const on = await rx({ cookie: c1, body: { slug: "vip-welten", kind: "sun" } }), off = await rx({ cookie: c1, body: { slug: "vip-welten", kind: "sun" } }), bad = await rx({ cookie: c1, body: { slug: "vip-welten", kind: "poop" } });
    ok(g.s === 401 && ev.s === 403 && on.s === 200 && on.j?.on === true && on.j?.counts?.sun === 1 && off.j?.on === false && off.j?.counts?.sun === 0 && bad.s === 400, "Blog-Reaktionen: Gast 401, fremde Origin 403, Sonne an/aus zählt, unbekannte Art 400", `${g.s} ${ev.s} ${on.s} ${off.s} ${bad.s}`);
    const pr = (o) => req("/api/blog/progress", { method: "POST", testHost: MH, origin: "https://" + MH, ...o });
    const p1 = await pr({ cookie: c1, body: { key: "blog:vip-welten", pct: 60 } }), p2 = await pr({ cookie: c1, body: { key: "blog:vip-welten", pct: 20 } }), pg0 = await pr({ body: { key: "blog:vip-welten", pct: 50 } }), pbad = await pr({ cookie: c1, body: { key: "x:y", pct: 50 } });
    const kept = sqlRows(`SELECT pct FROM blog_reads WHERE post_id = 'blog:vip-welten'`)[0]?.pct;
    ok(p1.s === 200 && p2.s === 200 && pg0.s === 401 && pbad.s === 400 && Number(kept) === 60, "Lesefortschritt: nur angemeldet, höchster Wert bleibt, falscher Schlüssel 400", `${p1.s} ${p2.s} ${pg0.s} ${pbad.s} ${kept}`);
    sql(`DELETE FROM blog_reads WHERE post_id = 'blog:vip-welten'`);
    // Gatekeeper #115: progress only for things that exist, and a per-user cap.
    const pNo = await pr({ cookie: c1, body: { key: "blog:gibt-es-nicht", pct: 10 } }), pDraft = await pr({ cookie: c1, body: { key: "blog:e2e-beitrag", pct: 10 } }), pCh = await pr({ cookie: c1, body: { key: "writing:gibt-es-nicht:1", pct: 10 } });
    sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500) INSERT INTO blog_reads (discord_id, post_id, pct, updated_at) SELECT '${D1}', 'blog:cap-' || i, 1, 0 FROM n`);
    const pCap = await pr({ cookie: c1, body: { key: "blog:vip-welten", pct: 10 } });
    sql(`DELETE FROM blog_reads WHERE post_id LIKE 'blog:cap-%'`);
    const rows = Number(sqlRows(`SELECT COUNT(*) AS n FROM blog_reads WHERE discord_id = '${D1}'`)[0]?.n);
    ok(pNo.s === 404 && pDraft.s === 404 && pCh.s === 404 && pCap.s === 429 && rows === 0, "Lesefortschritt: nur für veröffentlichte Beiträge/vorhandene Kapitel, höchstens 500 Einträge pro Person", `${pNo.s} ${pDraft.s} ${pCh.s} ${pCap.s} ${rows}`);
    // "Meine Daten löschen" also removes reading progress and reactions (real throwaway session).
    const DX = "100000000000000088";
    sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('sdx','${DX}','leser','Leser',datetime('now','+1 day'))`);
    const cdx = await cookieFor("sdx");
    const xr = await pr({ cookie: cdx, body: { key: "blog:vip-welten", pct: 50 } }), xx = await rx({ cookie: cdx, body: { slug: "vip-welten", kind: "heart" } });
    const before = Number(sqlRows(`SELECT (SELECT COUNT(*) FROM blog_reads WHERE discord_id = '${DX}') + (SELECT COUNT(*) FROM blog_reactions WHERE discord_id = '${DX}') AS n`)[0]?.n);
    const del = await req("/api/profile/delete", { method: "POST", testHost: MH, origin: "https://" + MH, cookie: cdx, body: { confirm: "delete" } });
    const after = Number(sqlRows(`SELECT (SELECT COUNT(*) FROM blog_reads WHERE discord_id = '${DX}') + (SELECT COUNT(*) FROM blog_reactions WHERE discord_id = '${DX}') + (SELECT COUNT(*) FROM sessions WHERE discord_id = '${DX}') AS n`)[0]?.n);
    ok(xr.s === 200 && xx.s === 200 && before === 2 && del.s === 200 && after === 0, "Profil löschen: auch Lesefortschritt und Reaktionen weg", `${xr.s} ${xx.s} ${before} ${del.s} ${after}`);
  }
  // a throwaway session for the NwebOS real-session logout check (c1 stays signed in for the tests after it)
  sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('slo','100000000000000077','logout','Logout',datetime('now','+1 day'))`);
  const clo = await cookieFor("slo");
  process.env.NWEBOS_LOGOUT_COOKIE = clo;   // py() hands process.env to the browser scripts
  py("NwebOS im Browser fehlgeschlagen", "scripts/nwebos-ui.py", BASE, c1);
  py("NwebOS discoveries failed", "scripts/nwebos-secrets-ui.py", BASE, c1);
  // Chirp: three live blog rows on one day become one grouped row on Home (removed again after the suite).
  sql("INSERT INTO changelog (day, area, title_de, text_de, status, sort, version, updated_at) VALUES ('2026-11-03', 'blog', 'Chirp-Gruppe 1', 'x', 'live', 0, 1, 0), ('2026-11-03', 'blog', 'Chirp-Gruppe 2', 'x', 'live', 1, 1, 0), ('2026-11-03', 'blog', 'Chirp-Gruppe 3', 'x', 'live', 2, 1, 0), ('2026-11-03', 'website', 'Chirp-Quelle', 'x', 'live', 3, 1, 0)");   // a website row of its own: the bundled fallback has no entry ids to follow
  sql("INSERT INTO entries (id, name, message, discord_id) VALUES (900001, 'Faden', 'chirp-thread', '801')");
  sql("INSERT INTO entries (id, name, message, discord_id, parent_id) VALUES (900002, 'Antwort', 'chirp-antwort', '802', 900001)");
  sql("INSERT INTO entry_hearts (entry_id, discord_id, created_at) VALUES (900001, '802', 0)");
  try { py("Chirp (Tabs, alte Adressen, gespeicherte Fenster, Gruppen, Gästebuch-Limit, Tray, Startmenü) im Browser fehlgeschlagen", "scripts/nwebos-chirp-ui.py", BASE, c1); }
  finally { sql("DELETE FROM changelog WHERE title_de LIKE 'Chirp-Gruppe %' OR title_de = 'Chirp-Quelle'"); }
  py("NwebOS: Projects-Fenster und Touch-Bedienung fehlgeschlagen", "scripts/nwebos-touch-ui.py", BASE);
  py("NwebOS: isolierte Pixelwand-Vorschau fehlgeschlagen", "scripts/pixelwand-ui.py", BASE);
  if (BROWSER) {
    const only = script => !ONLY.length || ONLY.some(w => script.includes(w));   // same predicate as enginesFor
    if (only("scripts/pixelwand-integration.mjs")) {
      const integrated = spawnSync(process.execPath, ["scripts/pixelwand-integration.mjs", BASE], { cwd: ROOT, stdio: "inherit" });
      ok(integrated.status === 0, "Pixelwand: lokale Browser-/Worker-Integration");
    }
    if (only("scripts/satchel-editor-preview.mjs")) {
      const satchel = spawnSync(process.execPath, ["scripts/satchel-editor-preview.mjs", "--check"], { cwd: ROOT, stdio: "inherit" });
      ok(satchel.status === 0, "Satchel: local editor browser flow at 375px and 1280px");
    }
  }
  // Public profile (/u/<handle>, migration 0037, src/public-profile.js): private by default, 404 for private and unknown,
  // owner-only writes, cached page purged on save, no Discord ID or reading progress on the page, export and deletion.
  {
    const PD = "100000000000000555", PD2 = "100000000000000556";
    sql(`INSERT INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('spub','${PD}','lena.k','Lena K',datetime('now','+1 day')),('spub2','${PD2}','other','Other',datetime('now','+1 day'))`);
    const cp = await cookieFor("spub"), cp2 = await cookieFor("spub2"), T = { testHost: "nwebnotfound.dev" };
    const PP = (body, o = {}) => req("/api/profile/public", { method: "POST", cookie: cp, origin: "https://nwebnotfound.dev", testHost: "nwebnotfound.dev", body, ...o });
    const G = (p, o = {}) => req(p, { ...T, ...o });
    const proj = sqlRows("SELECT id FROM projects WHERE published = 1 ORDER BY sort, id LIMIT 1")[0]?.id;
    const base = { public: false, handle: "lena-k", show: { projects: true, music: true, badges: true, games: true, saved: false, cardbound: true }, idx: false, frame: "pixel", bg: "studio", fp: proj ? [String(proj)] : [], fm: [], cb: "" };
    const none = await G("/u/lena-k"), unknown = await G("/u/nobody-here");
    ok(none.s === 404 && unknown.s === 404 && none.h.get("x-robots-tag") === "noindex" && none.t.replace(/lena-k/g, "") === unknown.t.replace(/nobody-here/g, ""),
      "Öffentliches Profil: ohne Eintrag 404, gleich wie ein unbekannter Name, noindex", `${none.s} ${unknown.s}`);
    const w0 = await PP(base), priv = await G("/u/lena-k");
    ok(w0.s === 200 && w0.j?.public === 0 && priv.s === 404 && !priv.t.includes("Lena K"), "Öffentliches Profil: gespeichert, aber privat → 404 (nicht 403)", `${w0.s} ${priv.s}`);
    const prevOwn = await G("/u/lena-k?preview", { cookie: cp }), prevOther = await G("/u/lena-k?preview", { cookie: cp2 }), prevAnon = await G("/u/lena-k?preview");
    ok(prevOwn.s === 200 && prevOwn.t.includes("Vorschau") && /private, no-store/.test(prevOwn.h.get("cache-control")) && prevOwn.h.get("x-robots-tag") === "noindex" && prevOther.s === 404 && prevAnon.s === 404,
      "Öffentliches Profil: Vorschau nur für die Besitzerin, nie gecacht", `${prevOwn.s} ${prevOther.s} ${prevAnon.s}`);
    const bad = await Promise.all([PP({ ...base, handle: "x" }), PP({ ...base, handle: "admin" }), PP({ ...base, handle: "nils" }), PP({ ...base, frame: "gold" }), PP({ ...base, cb: "https://evil.example/#profile/code/aaaaaaaaaaaaaaaaaaaaaaaa" }),
      PP(base, { origin: "https://evil.example" }), PP(base, { origin: null }), PP(base, { cookie: null }), req("/api/profile/public", { cookie: cp, ...T })]);
    ok(JSON.stringify(bad.map((r) => r.s)) === "[400,400,400,400,400,403,403,401,405]" && JSON.stringify(bad.slice(0, 5).map((r) => r.j?.error)) === '["handle","reserved","reserved","invalid","cardbound"]',
      "Öffentliches Profil: ungültige/reservierte Adresse, Rahmen, Card-Bound-Link 400; fremde Herkunft 403; ohne Login 401; GET 405", JSON.stringify(bad.map((r) => r.s)));
    sql(`INSERT INTO user_badges (discord_id, badge, earned_at) VALUES ('${PD}','gruss',1700000000000),('${PD}','minen',1700000100000)`);
    sql(`INSERT INTO game_stats (discord_id, game, variant, played, won, best, streak, best_streak, updated_at) VALUES ('${PD}','mines','9x9',4,2,95,0,0,1),('${PD}','five','de',6,5,NULL,3,4,1)`);
    sql(`INSERT INTO blog_reads (discord_id, post_id, pct, updated_at) VALUES ('${PD}','blog:geheim-gelesen',40,1)`);
    // A saved official post (named by the site, not by the synced title) and a saved guestbook entry of someone else (never shown).
    sql(`INSERT INTO blog_posts (id, slug, status, category, title_de, body_de, created_at, updated_at, published_at) VALUES ('pub-e2e','pub-e2e','published','notizen','Gemerkt-E2E','Text',1,1,1000)`);
    sql(`INSERT INTO user_sync (discord_id, ns, json, rev, updated_at) VALUES ('${PD}','chirp','{"c":{"s:blog-pub-e2e":["Synced-Titel-E2E",5],"s:gb-999":["Fremde-Nachricht-E2E",6]}}',1,1)`);
    const w1 = await PP({ ...base, public: true }), on = await G("/u/lena-k"), en = await G("/en/u/lena-k"), head = await req("/u/lena-k", { ...T, method: "HEAD" });
    ok(w1.s === 200 && w1.j?.path === "/u/lena-k" && on.s === 200 && on.t.includes("Lena K") && on.t.includes("@lena-k") && on.t.includes("Abzeichen") && on.t.includes("Minenräumer") && on.t.includes("1:35") && on.t.includes("Card Bound") &&
      en.s === 200 && en.t.includes('lang="en"') && en.t.includes("Achievements") && en.t.includes("Minesweeper") && head.s === 200 && head.t === "",
      "Öffentliches Profil: öffentlich → 200 DE/EN mit Abzeichen, Spielen, Card Bound; HEAD ohne Inhalt", `${w1.s} ${on.s} ${en.s} ${head.s}`);
    ok(!on.t.includes(PD) && !on.t.includes("cdn.discordapp") && !on.t.includes("geheim-gelesen") && !on.t.includes("Gemerkt-E2E"),
      "Öffentliches Profil: keine Discord-ID, keine CDN-Adresse, kein Lesefortschritt, Gemerktes aus");
    ok(on.h.get("cache-control") === "public, max-age=10" && /accept-language/.test(on.h.get("vary") || "") && !en.h.get("vary") && on.h.get("x-robots-tag") === "noindex" && on.t.includes('<meta name="robots" content="noindex">') && (!proj || on.t.includes("Lieblingsprojekte")),
      "Öffentliches Profil: kurz cachebar, noindex bis die Besitzerin Suchmaschinen erlaubt" + (proj ? ", Lieblingsprojekt" : ""), on.h.get("cache-control"));
    const w2 = await PP({ ...base, public: true, idx: true, show: { ...base.show, saved: true } }), on2 = await G("/u/lena-k");
    ok(w2.s === 200 && on2.t.includes("Gemerkt-E2E") && on2.t.includes('href="/blog/pub-e2e"') && !on2.t.includes("Synced-Titel-E2E") && !on2.t.includes("Fremde-Nachricht-E2E") && !on2.t.includes("gb-999") && !on2.h.get("x-robots-tag") && on2.t.includes('content="index"'),
      "Öffentliches Profil: Speichern leert den Cache (Gemerktes sofort sichtbar, nur offizielle Beiträge mit ihrem Titel, Suchmaschinen erlaubt)");
    const again = await G("/u/lena-k"), gone404 = await G("/u/nobody-here");
    ok(again.s === 200 && again.h.get("cache-control") === "public, max-age=10" && gone404.h.get("cache-control") === "no-cache",
      "Öffentliches Profil: auch aus dem Cache nur 10 s für den Browser, ein 404 nie", `${again.h.get("cache-control")} ${gone404.h.get("cache-control")}`);
    sql("DELETE FROM blog_posts WHERE id = 'pub-e2e'");   // later checks see the blog unchanged
    const upper = await G("/u/Lena-K"), upperEn = await G("/en/u/LENA-K"), upperPrev = await G("/u/Lena-K?preview");
    ok(upper.s === 301 && upper.h.get("location") === "/u/lena-k" && upperEn.s === 301 && upperEn.h.get("location") === "/en/u/lena-k" && upperPrev.h.get("location") === "/u/lena-k?preview",
      "Öffentliches Profil: Großschreibung → 301 auf die eine Adresse (mit ?preview)");
    const taken = await PP({ ...base, handle: "lena-k" }, { cookie: cp2 });
    ok(taken.s === 409 && taken.j?.error === "taken", "Öffentliches Profil: vergebene Adresse 409", `${taken.s}`);
    // §14: the guestbook names a public author's profile
    sql(`INSERT INTO entries (name, message, discord_id) VALUES ('Lena K','gruss-pub-e2e','${PD}'),('Other','gruss-other-e2e','${PD2}')`);
    const gb = await G("/api/guestbook"), chirpPage = await G("/chirp?tab=guestbook");
    const mine = (gb.j?.entries || []).find((e) => e.message === "gruss-pub-e2e"), other = (gb.j?.entries || []).find((e) => e.message === "gruss-other-e2e");
    ok(mine?.handle === "lena-k" && other && !("handle" in other) && chirpPage.t.includes('<a href="/u/lena-k" class="ch-uprof">Lena K</a>'),
      "Öffentliches Profil: Gästebuch verlinkt den Namen nur bei öffentlichem Profil", JSON.stringify([mine?.handle, other?.handle]));
    const ren = await PP({ ...base, public: true, handle: "lena-neu" }), old = await G("/u/lena-k"), neu = await G("/u/lena-neu");
    ok(ren.s === 200 && old.s === 404 && neu.s === 200, "Öffentliches Profil: neue Adresse, die alte antwortet 404", `${old.s} ${neu.s}`);
    const form = await globalThis.fetch(BASE + "/api/profile/public", { method: "POST", redirect: "manual", headers: { host: HOST, "x-nnf-test-host": "nwebnotfound.dev", cookie: cp, origin: "https://nwebnotfound.dev", "content-type": "application/x-www-form-urlencoded" },
      body: "lang=en&handle=lena-neu&public=1&show=badges&frame=luna&bg=meadow" });
    const formBad = await globalThis.fetch(BASE + "/api/profile/public", { method: "POST", redirect: "manual", headers: { host: HOST, "x-nnf-test-host": "nwebnotfound.dev", cookie: cp, origin: "https://nwebnotfound.dev", "content-type": "application/x-www-form-urlencoded" },
      body: "lang=de&handle=x" });
    const afterForm = await G("/u/lena-neu");
    ok(form.status === 303 && form.headers.get("location") === "/en/profile?tab=public&saved=1" && formBad.status === 303 && formBad.headers.get("location") === "/profile?tab=public&error=handle" && afterForm.s === 200 && !afterForm.t.includes("Pixelminen"),
      "Öffentliches Profil: ohne JS speichert das Formular und kommt zurück (303), Fehler als Hinweis", `${form.status} ${form.headers.get("location")} ${formBad.headers.get("location")}`);
    const win = await G("/profile?tab=public", { cookie: cp }), winErr = await G("/en/profile?tab=public&error=taken", { cookie: cp });
    ok(win.s === 200 && win.t.includes('data-pane="p3-pub"') && win.t.includes('name="handle" value="lena-neu"') && winErr.t.includes("Someone already has that address"),
      "Öffentliches Profil: Tab „Öffentlich“ im Profilfenster mit dem gespeicherten Stand und Hinweisen");
    const av = await G("/u/nobody-here/avatar"), avEn = await G("/en/u/lena-neu/avatar");
    ok(av.s === 404 && avEn.s === 404, "Öffentliches Profil: Bild nur unter /u/<name>/avatar eines öffentlichen Profils", `${av.s} ${avEn.s}`);
    const ex = await G("/api/profile/export", { cookie: cp });
    ok(ex.j?.public_profile?.handle === "lena-neu" && ex.j.public_profile.public === 1 && ex.j.public_profile.settings?.frame === "luna", "Öffentliches Profil: Teil des Datenexports");
    // The Worker may ship before migration 0037: the window says so, saving answers unavailable, Chirp and the guestbook keep working.
    sql("ALTER TABLE public_profiles RENAME TO public_profiles_held");
    let gone, goneWin, goneGb, gonePage;
    try { gone = await PP(base); goneWin = await G("/profile?tab=public", { cookie: cp }); goneGb = await G("/api/guestbook"); gonePage = await G("/u/not-cached-yet"); }
    finally { sql("ALTER TABLE public_profiles_held RENAME TO public_profiles"); }
    ok(gone.s === 200 && gone.j?.unavailable === true && goneWin.s === 200 && goneWin.t.includes("noch nicht eingerichtet") && goneGb.s === 200 && (goneGb.j?.entries || []).some((e) => e.message === "gruss-pub-e2e") && gonePage.s === 404,
      "Öffentliches Profil: ohne Tabelle (vor Migration 0037) kein Fehler, Gästebuch ohne Profil-Links", JSON.stringify([gone.s, gone.j, goneWin.s, goneGb.s, gonePage.s]));
    if (BROWSER && (!ONLY.length || ONLY.some((w) => "scripts/nwebos-public-profile-ui.py".includes(w)))) {
      // a public project to pick as a favourite in the screenshots; removed again so later scripts see the folder unchanged
      sql("INSERT INTO projects (sort, status, progress, href, icon, title_de, title_en, text_de, text_en, version, updated_at) VALUES (99, 'live', 10, '/music', 'music', 'Musik-E2E', 'Music-E2E', 'x', 'x', 1, 0)");
      const favId = sqlRows("SELECT id FROM projects WHERE title_de = 'Musik-E2E'")[0].id;
      await PP({ ...base, public: false, handle: "lena-k", show: { ...base.show, saved: true }, fp: [String(favId)] });
      try { py("Öffentliches Profil (Einstellungen, Seite DE/EN, 404, ohne JS, Tastatur) im Browser fehlgeschlagen", "scripts/nwebos-public-profile-ui.py", BASE, cp); }
      finally { sql(`DELETE FROM projects WHERE id = ${favId}`); }
    }
    const del = await req("/api/profile/delete", { method: "POST", cookie: cp, origin: "https://nwebnotfound.dev", ...T, body: { confirm: "delete" } });
    const delPage = await G("/u/lena-k"), delPage2 = await G("/u/lena-neu");
    ok(del.s === 200 && sqlRows(`SELECT COUNT(*) AS n FROM public_profiles WHERE discord_id='${PD}'`)[0].n === 0 && delPage.s === 404 && delPage2.s === 404, "Öffentliches Profil: Daten löschen entfernt es (Seite 404)");
  }
  py("NwebOS: Terminal fehlgeschlagen", "scripts/nwebos-terminal-ui.py", BASE);
  py("NwebOS: Abzeichen im Browser fehlgeschlagen", "scripts/nwebos-achievements-ui.py", BASE, await cookieFor("swordimport"));
  py("NwebOS-Apps im Browser fehlgeschlagen", "scripts/nwebos-apps-ui.py", BASE, c1);
  py("NwebOS-Handy-Feinschliff im Browser fehlgeschlagen", "scripts/nwebos-phone-ui.py", BASE, c1);
  py("NwebOS-Handy-Sweep (Suche, Sheets, Toasts, Abonnieren) im Browser fehlgeschlagen", "scripts/nwebos-sweep-ui.py", BASE, c1);
  py("Mein Profil v3 (Tabs, Einstellungen, Spiele, Abzeichen, Einstiege) im Browser fehlgeschlagen", "scripts/nwebos-profile-ui.py", BASE, c1);
  phoneGuard("NwebOS-Stil-Wächter (Tippflächen, Browser-Look, alte Leiste, Überlauf) fehlgeschlagen", c1);
  py("Fünf-Wortprüfung (DE/EN, ungültige Wörter, Umlaute) im Browser fehlgeschlagen", "scripts/fuenf-ui.py", BASE, c1);
  py("Spiele fortsetzen (Fünf, Pixelminen; zweites Gerät) im Browser fehlgeschlagen", "scripts/game-resume-ui.py", BASE, c1);
  sql(`INSERT OR IGNORE INTO sessions (id, discord_id, username, global_name, expires_at) VALUES ('sdaily','100000000000000555','daily','Daily Player',datetime('now','+1 day'))`);
  { // the browser check must type today's answers; the page never has them, so the harness hands them over (same code as the Worker)
    const F = await import("../src/five-daily.js"), day = F.dayOf();
    sql(`INSERT OR REPLACE INTO five_streak (discord_id, current, best, last_day, lang, remind, updated_at) VALUES ('100000000000000555', 2, 4, ${day - 1}, 'en', 0, 1)`);
    process.env.FIVE_DAILY_ANSWERS = ["de", "en"].map((l) => l + ":" + F.dailyWord(F.parseList(fs.readFileSync(path.join(ROOT, `public/design/fuenf-words-${l}.txt`), "utf8")), l, day)).join(",");
    // a guest's streak is a token the Worker signed (key from SESSION_SECRET): two signed streaks ending yesterday
    process.env.FIVE_DAILY_STK = [await F.seal({ SESSION_SECRET: SECRET }, `s1|2|2|${day - 1}`), await F.seal({ SESSION_SECRET: SECRET }, `s1|1|1|${day - 1}`)].join(" ");
    py("Fünf: Wort des Tages, Tage-Serie, Teilen, Erinnerungs-Schalter im Browser fehlgeschlagen", "scripts/five-daily-ui.py", BASE, await cookieFor("sdaily"));
    delete process.env.FIVE_DAILY_ANSWERS; delete process.env.FIVE_DAILY_STK; }
  py("Wechsel Block Edition ⇄ Hauptseite fehlgeschlagen", "scripts/site-switch-ui.py", BASE);
  py("NwebOS Block Edition (Fenster, Shell-Look, kein Überlauf, ohne JS) im Browser fehlgeschlagen", "scripts/nwebos-mc-ui.py", BASE);
  py("3D-Viewer: Pause/Fortsetzen fehlgeschlagen", "scripts/player3d-ui.py", BASE);
  py("Turnstile-Challenge-Ablauf fehlgeschlagen", "scripts/turnstile-ui.py", BASE);
  py("Route-Teardown-Prüfung fehlgeschlagen", "scripts/browser_routes.py");
  py("UI-Prüfung fehlgeschlagen", "scripts/e2e_ui.py", BASE, c1);

} catch (e) { fail++; console.log("Fehler:", e.stack, e.cause ? " | Ursache: " + (e.cause.stack || e.cause) : "", " | wrangler:", wd.exitCode == null ? "läuft" : "beendet " + wd.exitCode + " " + (wd.signalCode || "")); console.log(wdTail()); }
console.log(`\n${pass} bestanden, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);

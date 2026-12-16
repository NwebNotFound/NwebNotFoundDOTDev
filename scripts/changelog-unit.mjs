#!/usr/bin/env node
// Unit tests for the automatic changelog (src/changelog-ingest.js, migration 0022): the "## Changelog" block of a PR
// body, the row for a merged PR event, and the ingest endpoint against a real SQLite (one row per PR, an identical
// re-send writes nothing, an edited row is never overwritten). Imported by scripts/e2e.mjs.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseChangelog, rowFromEvent, makeChangelogIngest, berlinDay } from "../src/changelog-ingest.js";
import { collectRows, fetchClosedPrs, upsertSql } from "./publish-changelog.mjs";
import { rowsToMd, latestEntries, playerSections, entryKey } from "../src/mc-changelog.js";
import { changelog, changelogFeed } from "../src/nwebos-apps.js";
import { siteData } from "../src/admin.js";
import { chirpNews } from "../src/chirp.js";
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---- the block ----
const tpl = fs.readFileSync(new URL("../.github/pull_request_template.md", import.meta.url), "utf8");
assert.equal(parseChangelog(tpl).error, "area", "the untouched template is not an entry");
assert.deepEqual(parseChangelog("## Summary\nx\n\n## Changelog\n<!-- c -->\nnone\n\n## Checks\n"), { none: true });
assert.equal(parseChangelog("## Summary\nno block").error, "missing");
const ok = parseChangelog("## Changelog\narea: mc\nde: **Neue Welt** – mit Kirschbäumen\nen: New world - with cherry trees\n## Checks\nran");
assert.deepEqual(ok, { area: "server", de: { title: "Neue Welt", sub: "mit Kirschbäumen" }, en: { title: "New world", sub: "with cherry trees" } });
assert.deepEqual(parseChangelog("## Changelog\narea: site\nde: Nur ein Titel").de, { title: "Nur ein Titel", sub: "" });
assert.equal(parseChangelog("## Changelog\narea: site\nde: Titel").en, null, "EN is optional");
assert.equal(parseChangelog("## Changelog\narea: site | mc\nde: x").error, "area", "both areas = not filled in");
assert.equal(parseChangelog("## Changelog\narea: site\nde: <kurzer Titel> – <optionale Unterzeile>").error, "de");
assert.equal(parseChangelog("## Changelog\narea: site\nde: " + "x".repeat(81)).error, "de", "title max 80");

// ---- the event ----
const ev = (o = {}) => ({ repository: { full_name: "NwebNotFound/NwebNotFoundDOTDev" }, pull_request: { number: 141, merged: true, merged_at: "2026-11-08T22:30:00Z", base: { ref: "main" }, html_url: "https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/141", body: "## Changelog\narea: site\nde: Texte – im Editor\nen: Writing – in the editor", ...o } });
const r = rowFromEvent(ev()).row;
assert.equal(r.source, "NwebNotFound/NwebNotFoundDOTDev#141"); assert.equal(r.day, "2026-11-08"); assert.equal(r.area, "website");
assert.equal(berlinDay("2026-11-08T23:30:00Z"), "2026-11-09", "the day in Berlin");
assert.equal(rowFromEvent(ev({ merged: false })).skip, "not_merged");
assert.equal(rowFromEvent(ev({ base: { ref: "dev" } })).skip, "not_main");
assert.equal(rowFromEvent({ ...ev(), repository: { full_name: "evil/repo" } }).skip, "repo");
assert.equal(rowFromEvent({ ...ev(), repository: { full_name: "NwebNotFound/NwebNotFound" } }).row.source, "NwebNotFound/NwebNotFoundDOTDev#141", "old repo name maps to the new one");
assert.equal(rowFromEvent(ev({ body: "## Changelog\nnone" })).skip, "none");
assert.equal(rowFromEvent(ev({ html_url: "javascript:alert(1)" })).row.pr_url, null);

// ---- D1 rows as the mc player part (the mc page and the Neuigkeiten window read it unchanged) ----
const md = rowsToMd([{ day: "2026-11-08", title_de: "Neue *Welt*", text_de: "mit <!-- Bäumen", title_en: "New world", text_en: "trees" }, { day: "2026-11-07", title_de: "Fix", text_de: "" }]);
assert.equal(playerSections(md).length, 2);
assert.equal(latestEntries(4, md, "en")[0].title, "New world");
assert.equal(latestEntries(4, md, "de")[0].title, "Neue Welt", "markdown/comment characters from a title can't break the format");

// ---- #143 review: the static history stays next to D1 rows ----
const base = "## Für Spieler\n### 01.11.2026\n- **Alter Eintrag** – bleibt\n- **Schon importiert** – doppelt\n### Ohne Datum\n- Undatiert\n## Für Admins\n- intern\n";
const merged = rowsToMd([{ day: "2026-11-08", title_de: "Neu per PR", text_de: "x" }, { day: "2026-11-01", title_de: "Schon importiert", text_de: "aus D1" }], base);
const mergedTitles = latestEntries(20, merged).map((e) => e.title);
assert.deepEqual(mergedTitles, ["Neu per PR", "Schon importiert", "Alter Eintrag", "Undatiert"], "one ingested row + the static history: all shown, a same-day same-title entry once");
assert.ok(merged.includes("aus D1") && !merged.includes("– doppelt") && !merged.includes("intern"), "the D1 copy wins; the admin part stays out");
assert.equal(entryKey("2026-11-01", "Neue Welt!"), entryKey("2026-11-01", "neue  welt"));
const wDe = changelog("de", new Date("2026-11-08T12:00:00Z"), [{ day: "2026-11-08", area: "server", title_de: "Nur in D1", text_de: "neu" }]);
assert.ok(wDe.includes("Nur in D1") && latestEntries(1).every((e) => wDe.includes(esc(e.title))), "the Neuigkeiten window: D1 server row and the CHANGELOG.md history together");
// an EN title without its own subline never shows the German one
const wEn = changelogFeed("en", new Date("2026-11-08T12:00:00Z"), [{ day: "2026-11-08", area: "website", title_de: "Neue Welt", text_de: "mit Kirschbäumen", title_en: "New world", text_en: null }]);
assert.ok(wEn.includes("New world") && !wEn.includes("Kirschbäumen"), "EN: no German subline under an English title");
assert.ok(changelogFeed("en", new Date("2026-11-08T12:00:00Z"), [{ day: "2026-11-08", area: "website", title_de: "Nur DE", text_de: "Unterzeile", title_en: null, text_en: null }]).includes("Unterzeile"), "EN without any English: the German row as it is");
// control characters can't reach the feed
const ctl = parseChangelog("## Changelog\narea: site\nde: Titel\u0001mit\u0007Steuerzeichen – Zeile\u001fzwei\u007f");
assert.equal(ctl.de.title, "Titel mit Steuerzeichen"); assert.equal(ctl.de.sub, "Zeile zwei");
const feed = changelogFeed("de", new Date("2026-11-08T12:00:00Z"), [{ day: "2026-11-08", area: "website", title_de: ctl.de.title, text_de: ctl.de.sub }]);
assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(feed), "feed: no control characters");

// Exercise the real deploy script and publisher with a disposable checkout and no network commands.
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "nnf-changelog-test-"));
try {
  const sub = (p) => path.join(fixture, p);
  const git = (...args) => execFileSync("git", args, { cwd: fixture, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  for (const dir of ["bin", "scripts", "src", "public/mc", "public/design", "public/vendor"]) fs.mkdirSync(sub(dir), { recursive: true });
  fs.writeFileSync(sub("public/design/test.css"), "");
  fs.copyFileSync(new URL("./deploy.sh", import.meta.url), sub("scripts/deploy.sh"));
  fs.writeFileSync(sub("bin/node"), '#!/usr/bin/env bash\nif [[ "$1" == scripts/publish-changelog.mjs ]]; then echo "publish $2 $3 $4" >> trace; fi\n', { mode: 0o755 });
  fs.writeFileSync(sub("bin/npx"), '#!/usr/bin/env bash\nif [[ "$1 $2" != "wrangler deploy" ]]; then exit 99; fi\necho deploy >> trace\nexit "$FIXTURE_DEPLOY_STATUS"\n', { mode: 0o755 });
  git("init");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "deployed");
  const deployed = git("rev-parse", "HEAD");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "future");
  const future = git("rev-parse", "HEAD");
  const deploy = (exitStatus, ...args) => {
    fs.writeFileSync(sub("trace"), "");
    const r = spawnSync("bash", ["-c", 'export PATH="./bin:$PATH"; exec bash scripts/deploy.sh "$@"', "fixture", ...args], {
      cwd: fixture, encoding: "utf8",
      env: { ...process.env, SKIP_SCHEMA_CHECK: "1", SKIP_CHANGELOG_PUBLISH: "0", FIXTURE_DEPLOY_STATUS: String(exitStatus) },
    });
    if (r.error) throw r.error;
    return { status: r.status, trace: fs.readFileSync(sub("trace"), "utf8").trim().split(/\r?\n/), stderr: r.stderr };
  };
  const failed = deploy(7);
  assert.equal(failed.status, 7, failed.stderr);
  assert.deepEqual(failed.trace, ["deploy"], "a failed deploy never calls the publisher");
  assert.deepEqual(deploy(0, "--dry-run").trace, ["deploy"], "a successful dry run never publishes");
  assert.deepEqual(deploy(0, "--env", "preview").trace, ["deploy"], "an alternate deploy never publishes to the default D1");
  assert.deepEqual(deploy(0).trace, ["deploy", `publish --remote --deployed-head ${future}`], "successful default deploy publishes against the captured commit");

  const pr = (number, sha) => ({ number, merge_commit_sha: sha, merged_at: "2026-12-03T17:16:53Z", base: { ref: "main" }, body: "## Changelog\narea: site\nde: Fixture\nen: Fixture" });
  const prs = [pr(901, deployed), pr(902, future), pr(903), pr(904, deployed.slice(0, 7)), pr(905, "z".repeat(40)), pr(906, "0".repeat(40))];
  assert.equal(collectRows(prs).rows.length, 0, "ancestry confirmation must be supplied");
  const checked = collectRows(prs, { isAncestor: (sha) => sha === deployed });
  assert.deepEqual(checked.skipped.map((p) => p.reason), ["not_in_head", "invalid_merge_sha", "invalid_merge_sha", "invalid_merge_sha", "not_in_head"]);
  fs.writeFileSync(sub("prs.json"), JSON.stringify(prs));
  const publisher = fileURLToPath(new URL("./publish-changelog.mjs", import.meta.url));
  const dryRunArgs = [publisher, "--dry-run", "--events-file", "prs.json", "--deployed-head", deployed];
  const published = execFileSync(process.execPath, dryRunArgs, { cwd: fixture, encoding: "utf8" });
  assert.match(published, /1 entries \(5 skipped\)/);
  assert.match(published, /#901\b/, "a real Git ancestor of the pinned deploy can publish");
  assert.doesNotMatch(published, /#90[2-6]\b/, "later, unknown, and malformed commits cannot publish");
  assert.notEqual(spawnSync(process.execPath, [...dryRunArgs, "--skip-ancestor-check"], { cwd: fixture }).status, 0);
  const missingHead = spawnSync(process.execPath, [publisher, "--remote", "--dry-run", "--events-file", "prs.json"], { cwd: fixture, encoding: "utf8" });
  assert.notEqual(missingHead.status, 0);
  assert.match(missingHead.stderr, /--remote requires --deployed-head/);
} finally {
  fs.rmSync(fixture, { recursive: true, force: true });
}

// Titles are copy, never release identity. Each item must be individually
// readable in both languages even after editing or two similarly named fixes.
const newsDay = "2099-12-19", newsDate = new Date(newsDay + "T12:00:00Z");
const sameTitle = ["website", "pixelwall"].map((area,i) => ({
  id: 700+i, area, day: newsDay, title_de: "Holiday", text_de: "Update "+area, change_type: "fixed"
}));
const guids = rows => Array.from(changelogFeed("en", newsDate, rows).matchAll(/<guid[^>]*>([^<]+)<\/guid>/g), m=>m[1]).slice(0,rows.length);
for (const render of [changelog, changelogFeed]) {
  const view = render("en", newsDate, sameTitle);
  assert.match(view, /Update website/);
  assert.match(view, /Update pixelwall/);
}
const ids = guids(sameTitle);
assert.deepEqual(ids, ["changelog:release-700","changelog:release-701"]);
assert.deepEqual(guids(sameTitle.map((r,i) => ({...r,title_de:"a".repeat(62)+i}))),ids);
const old = sameTitle.map(r=>({...r,change_type:null}));
assert.deepEqual(guids(old), ["changelog:2099-12-19-holiday","changelog:release-701"]);
assert.match(changelog("de", newsDate, sameTitle), /Behoben/);
assert.match(changelog("en", newsDate, sameTitle), /Fixed/);
for (const area of ["music","stories","pixelwall"]) {
  const release = parseChangelog(`## Changelog\narea: ${area}\ntype: improved\nde: Beispiel\nen: Example`);
  assert.equal(release.area,area);
  assert.equal(release.type,"improved");
}
assert.equal(parseChangelog("## Changelog\narea: site\ntype: other\nde: Titel").error,"type");
assert.equal(parseChangelog("## Changelog\narea: constructor\nde: Titel").error,"area");

// ---- the endpoint on SQLite ----
let sqlite = null;
try { sqlite = await import("node:sqlite"); } catch { console.log("changelog-unit: node:sqlite unavailable, endpoint part skipped"); }
if (sqlite) {
  const upgrade = new sqlite.DatabaseSync(":memory:");
  const labelMigration = fs.readFileSync(new URL("../migrations/0029_changelog_type.sql", import.meta.url), "utf8");
  const schema = fs.readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
  assert.ok(schema.includes(labelMigration), "fresh and upgraded databases must have the same columns");
  upgrade.exec(schema.replace(labelMigration, ""));
  upgrade.exec("INSERT INTO changelog(day,title_de,status,updated_at) VALUES ('2099-12-19','Holiday','live',1000)");
  upgrade.exec(labelMigration);
  const upgraded = upgrade.prepare("SELECT * FROM changelog").get();
  assert.equal(upgraded.change_type, null);
  assert.equal(upgraded.version, 1);
  assert.equal(guids([upgraded])[0],"changelog:2099-12-19-holiday");
  assert.throws(() => upgrade.exec("UPDATE changelog SET change_type='not-a-label'"), /CHECK/);
  upgrade.close();
  const db = new sqlite.DatabaseSync(":memory:");
  db.exec(fs.readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const D1 = { prepare(sql) { const st = db.prepare(sql); let a = []; const o = { bind(...x) { a = x; return o; }, run: async () => ({ meta: { changes: Number(st.run(...a).changes) } }) }; return o; } };
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
  let purged = 0;
  const ingest = makeChangelogIngest({ json, safeEq: (a, b) => a === b, onWrite: () => purged++ });
  const env = { DB: D1, CHANGELOG_TOKEN: "t0k" };
  const post = async (body, auth = "Bearer t0k", e = env) => { const res = await ingest(new Request("https://nwebnotfound.dev/api/changelog/ingest", { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body) }), e, 1000); return { s: res.status, j: await res.json() }; };
  assert.equal((await post(ev(), "Bearer t0k", { DB: D1 })).s, 404, "no secret: endpoint off");
  assert.equal((await post(ev(), "Bearer nope")).s, 401);
  assert.equal((await post(ev())).s, 201);
  const row = () => ({ ...db.prepare("SELECT day, area, title_de, title_en, text_de, status, version, source, edited FROM changelog WHERE source = 'NwebNotFound/NwebNotFoundDOTDev#141'").get() });
  assert.deepEqual(row(), { day: "2026-11-08", area: "website", title_de: "Texte", title_en: "Writing", text_de: "im Editor", status: "live", version: 1, source: "NwebNotFound/NwebNotFoundDOTDev#141", edited: 0 });
  const again = await post(ev());
  assert.equal(again.s, 200); assert.equal(again.j.changed, false, "identical re-send writes nothing"); assert.equal(purged, 1);
  await post(ev({ body: "## Changelog\narea: site\nde: Texte & Kapitel – im Editor" }));
  assert.equal(row().title_de, "Texte & Kapitel"); assert.equal(row().version, 2, "an edited PR body updates the row");
  db.exec("UPDATE changelog SET title_de = 'Von Nils', edited = 1");
  await post(ev({ body: "## Changelog\narea: site\nde: Überschrieben?" }));
  assert.equal(row().title_de, "Von Nils", "an edited row is never overwritten");
  db.exec("UPDATE changelog SET edited = 0, status = 'off'");
  await post(ev({ body: "## Changelog\narea: site\nde: Wiederbelebt?" }));
  assert.equal(row().title_de, "Von Nils", "a withdrawn row is never overwritten or revived");
  assert.equal(row().status, "off");
  assert.equal((await post(ev({ body: "## Changelog\nnone" }))).s, 202);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM changelog").get().n, 1, "one row per PR");

  // ---- deploy-time publisher (scripts/publish-changelog.mjs): ancestor check, idempotency, edited/withdrawn preservation, #144 mc->server routing ----
  const pubDb = new sqlite.DatabaseSync(":memory:");
  pubDb.exec(fs.readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const samplePrs = [
    { number: 144, merged_at: "2026-12-03T17:16:53Z", merge_commit_sha: "c88b777a14e7b2281b61c41dad70a05519f9cab2", base: { ref: "main" }, html_url: "https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/144", body: "## Changelog\narea: mc\nde: Server-Seite als NwebOS Block Edition – jede Seite ist ein Fenster auf dem Block-Desktop\nen: Server site as NwebOS Block Edition – every page is a window on the block desktop" },
    { number: 145, merged_at: "2026-11-08T11:43:05Z", merge_commit_sha: "60d35720fc628b756bb2cf72e95ffa8f34bde08d", base: { ref: "main" }, html_url: "https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/145", body: "## Changelog\nnone" },
    { number: 147, merged_at: "2026-12-03T18:00:00Z", merge_commit_sha: "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef", base: { ref: "main" }, html_url: "https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/147", body: "## Changelog\narea: site\nde: Noch nicht deployed – darf nicht erscheinen" },
  ];
  const firstPage = Array.from({ length: 100 }, (_, i) => ({ number: 300 - i, base: { ref: "main" } }));
  const fetched = fetchClosedPrs("NwebNotFound/NwebNotFoundDOTDev", (_cmd, args) =>
    JSON.stringify(args.includes("--paginate") && args.includes("--slurp") ? [firstPage, samplePrs] : firstPage));
  assert.throws(() => fetchClosedPrs("NwebNotFound/NwebNotFoundDOTDev", () => JSON.stringify([firstPage, { message: "page failed" }])),
    /Expected pages of closed pull requests/, "an incomplete page response must not be used");
  const collected = collectRows(fetched, { isAncestor: (sha) => sha !== "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef" });
  assert.equal(collected.rows.length, 1, "an older shipped note beyond the first 100 closed PRs is collected");
  assert.equal(collected.rows[0].source, "NwebNotFound/NwebNotFoundDOTDev#144");
  assert.equal(collected.rows[0].area, "server");
  assert.equal(collected.rows[0].day, "2026-12-03");
  const sql1 = upsertSql(collected.rows, 2000);
  const runChanges = (sql) => Number(pubDb.prepare(sql).run().changes);
  assert.equal(runChanges(sql1), 1, "first deploy publish inserts 1 row");
  assert.equal(runChanges(upsertSql(collected.rows, 3000)), 0, "second deploy publish is idempotent (0 changes, 0 duplicates)");
  assert.equal(pubDb.prepare("SELECT COUNT(*) AS n FROM changelog").get().n, 1);
  // Check main site DE/EN + RSS and Block Edition /changelog all show #144
  const liveRows = pubDb.prepare("SELECT day, area, title_de, title_en, text_de, text_en FROM changelog WHERE status = 'live' ORDER BY day DESC, sort, id").all();
  assert.ok(changelog("de", new Date("2026-12-03T18:00:00Z"), liveRows).includes("Server-Seite als NwebOS Block Edition"), "main DE /changelog shows #144");
  assert.ok(changelog("en", new Date("2026-12-03T18:00:00Z"), liveRows).includes("Server site as NwebOS Block Edition"), "main EN /changelog shows #144");
  assert.ok(changelogFeed("de", new Date("2026-12-03T18:00:00Z"), liveRows).includes("Server-Seite als NwebOS Block Edition"), "main DE RSS shows #144");
  assert.ok(changelogFeed("en", new Date("2026-12-03T18:00:00Z"), liveRows).includes("Server site as NwebOS Block Edition"), "main EN RSS shows #144");
  assert.ok(rowsToMd(liveRows.filter((x) => x.area === "server")).includes("Server-Seite als NwebOS Block Edition"), "Block Edition /changelog shows #144");
  const tagged = [{ ...collected.rows[0], change_type:"fixed" }];
  assert.equal(runChanges(upsertSql(tagged, 3100)), 1, "type changes are synchronised");
  assert.equal(runChanges(upsertSql(tagged, 3200)), 0, "a repeated type preserves the version");
  assert.equal(pubDb.prepare("SELECT change_type FROM changelog").get().change_type, "fixed");
  // Manually edited or withdrawn rows are preserved across re-runs
  pubDb.exec("UPDATE changelog SET title_de = 'Manuell angepasst', edited = 1");
  assert.equal(runChanges(upsertSql(collected.rows, 4000)), 0, "edited row preserved on deploy publish");
  assert.equal(pubDb.prepare("SELECT title_de FROM changelog").get().title_de, "Manuell angepasst");
  pubDb.exec("UPDATE changelog SET edited = 0, status = 'off'");
  assert.equal(runChanges(upsertSql(collected.rows, 5000)), 0, "withdrawn row preserved on deploy publish");
  assert.equal(pubDb.prepare("SELECT status FROM changelog").get().status, "off");
  for (const target of [db, pubDb]) {
    target.exec(`INSERT INTO admin_log (at,discord_id,section,item,action,before_json)
      SELECT 1,'1','changelog',id,'delete',json_object('source',source) FROM changelog;
      DELETE FROM changelog;`);
  }
  assert.equal(runChanges(upsertSql(collected.rows, 6000)), 0, "deployment cannot re-create a deleted release");
  assert.equal((await post(ev())).s, 200);
  assert.equal(db.prepare("SELECT count(*) AS n FROM changelog").get().n, 0, "a webhook cannot re-create a deleted release");
  // before migration 0022: 503 migration_missing (the workflow retries), not a 500
  const D1old2 = { prepare() { const o = { bind() { return o; }, run: async () => { throw new Error("D1_ERROR: no such column: source"); } }; return o; } };
  const pre = await post(ev(), "Bearer t0k", { DB: D1old2, CHANGELOG_TOKEN: "t0k" });
  assert.equal(pre.s, 503); assert.equal(pre.j.error, "migration_missing");
  await assert.rejects(post(ev(), "Bearer t0k", { DB: { prepare() { const o = { bind() { return o; }, run: async () => { throw new Error("D1 down"); } }; return o; } }, CHANGELOG_TOKEN: "t0k" }), /D1 down/, "other errors are not hidden");
}
// ---- publication guard: a live row dated after today (Europe/Berlin) waits for its day ----
{
  const rows = [
    { id: 1, day: "2026-12-16", area: "website", title_de: "Heute", title_en: "Today", text_de: "", text_en: "", status: "live", pr_url: null, change_type: "new" },
    { id: 2, day: "2026-12-17", area: "website", title_de: "Morgen", title_en: "Tomorrow", text_de: "", text_en: "", status: "live", pr_url: null, change_type: "new" },
  ];
  const db = { batch: async () => [{ results: [] }, { results: rows }], prepare: () => ({ first: async () => null }) };
  // 23:30 UTC on 16 Dec is already 17 Dec in Berlin; 22:30 UTC is still the 16th.
  const before = (await siteData({ DB: db }, 0, true, Date.parse("2026-12-16T22:30:00Z"))).changelog;
  assert.deepEqual(before.map((r) => r.id), [1], "the future row stays hidden until its Berlin day");
  const after = (await siteData({ DB: db }, 0, true, Date.parse("2026-12-16T23:30:00Z"))).changelog;
  assert.deepEqual(after.map((r) => r.id), [1, 2], "on its day it appears");
  const onlyFuture = (await siteData({ DB: { ...db, batch: async () => [{ results: [] }, { results: [rows[1]] }] } }, 0, true, Date.parse("2026-12-16T12:00:00Z"))).changelog;
  assert.deepEqual(onlyFuture, [], "a managed table with only future rows shows nothing, not the bundled fallback");
  const feed = changelogFeed("de", new Date("2026-12-16T12:00:00Z"), before);
  assert.ok(feed.includes("Heute") && !feed.includes("Morgen"), "RSS never carries the future row");
  assert.ok(!chirpNews("de", new Date("2026-12-16T12:00:00Z"), before).changelog.includes("Morgen"), "nor does Chirp");
}
console.log("changelog-unit ok");

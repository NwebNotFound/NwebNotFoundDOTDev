#!/usr/bin/env node
// Deploy-time changelog publisher: publishes visitor-facing DE/EN "## Changelog" blocks from merged PRs
// that are ancestors of the deployed HEAD into D1 via the already-authenticated wrangler CLI.
// Idempotent (ON CONFLICT(source) WHERE source IS NOT NULL): re-runs write 0 rows for unchanged entries
// and never overwrite manually edited (edited = 1) or withdrawn (status != 'live') rows.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { rowFromEvent, unlessDeleted } from "../src/changelog-ingest.js";

const DEFAULT_REPO = "NwebNotFound/NwebNotFoundDOTDev";
const isFullSha = (value) => typeof value === "string" && /^[0-9a-f]{40}$/i.test(value);

export function fetchClosedPrs(repo, run = execFileSync) {
  const endpoint = `repos/${repo}/pulls?state=closed&base=main&sort=created&direction=asc&per_page=100`;
  // Follow every Link before writing so a later-page API error cannot publish a partial batch.
  const pages = JSON.parse(run("gh", ["api", "--paginate", "--slurp", endpoint], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }));
  if (!Array.isArray(pages) || pages.some((page) => !Array.isArray(page))) throw new Error("Expected pages of closed pull requests");
  return pages.flat();
}

export const sqlVal = (v) => (v == null ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);

/** Filter merged PRs to those actually in the deployed HEAD and parse their "## Changelog" blocks. Pure. */
export function collectRows(prs, { repo = DEFAULT_REPO, isAncestor = () => false } = {}) {
  const rows = [];
  const skipped = [];
  for (const pr of Array.isArray(prs) ? prs : []) {
    if (!pr || !pr.merged_at) { skipped.push({ number: pr?.number, reason: "not_merged" }); continue; }
    if (!isFullSha(pr.merge_commit_sha)) {
      skipped.push({ number: pr.number, reason: "invalid_merge_sha" });
      continue;
    }
    if (isAncestor(pr.merge_commit_sha) !== true) {
      skipped.push({ number: pr.number, reason: "not_in_head" });
      continue;
    }
    const ev = {
      repository: { full_name: repo },
      pull_request: {
        number: pr.number,
        merged: true,
        merged_at: pr.merged_at,
        base: { ref: pr.base?.ref || "main" },
        html_url: pr.html_url || null,
        body: pr.body || "",
      },
    };
    const r = rowFromEvent(ev);
    if (r.row) rows.push(r.row);
    else skipped.push({ number: pr.number, reason: r.skip });
  }
  return { rows, skipped };
}

/** Build one idempotent SQL script for all rows; preserves edited=1 and status!='live' (withdrawn/draft). */
export function upsertSql(rows, now = Date.now()) {
  const ts = Number.isFinite(Number(now)) ? Math.floor(Number(now)) : Date.now();
  return rows.map((x) => `INSERT INTO changelog (day, area, title_de, title_en, text_de, text_en, status, sort, version, updated_at, source, pr_url, change_type)
SELECT ${sqlVal(x.day)}, ${sqlVal(x.area)}, ${sqlVal(x.title_de)}, ${sqlVal(x.title_en)}, ${sqlVal(x.text_de)}, ${sqlVal(x.text_en)}, 'live', 0, 1, ${ts}, ${sqlVal(x.source)}, ${sqlVal(x.pr_url)}, ${sqlVal(x.change_type || "")}
${unlessDeleted(sqlVal(x.source))}
ON CONFLICT(source) WHERE source IS NOT NULL DO UPDATE SET
  area = excluded.area, title_de = excluded.title_de, title_en = excluded.title_en,
  text_de = excluded.text_de, text_en = excluded.text_en, pr_url = excluded.pr_url, change_type = excluded.change_type,
  version = version + 1, updated_at = excluded.updated_at
WHERE changelog.edited = 0 AND changelog.status = 'live'
  AND (coalesce(changelog.change_type, '') IS NOT excluded.change_type
    OR changelog.area IS NOT excluded.area OR changelog.title_de IS NOT excluded.title_de
    OR changelog.title_en IS NOT excluded.title_en OR changelog.text_de IS NOT excluded.text_de
    OR changelog.text_en IS NOT excluded.text_en);`).join("\n");
}

function gitIsAncestor(sha, deployedHead) {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", sha, deployedHead], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function parseArgs(argv) {
  const o = { repo: DEFAULT_REPO, remote: false, local: false, persistTo: "", dryRun: false, eventsFile: "", deployedHead: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--remote") o.remote = true;
    else if (a === "--local") o.local = true;
    else if (a === "--dry-run") o.dryRun = true;
    else if (a === "--deployed-head") {
      o.deployedHead = argv[++i];
      if (!isFullSha(o.deployedHead)) throw new Error("--deployed-head requires a full commit SHA");
    }
    else if (a === "--persist-to") o.persistTo = argv[++i] || "";
    else if (a === "--events-file") o.eventsFile = argv[++i] || "";
    else if (a === "--repo") o.repo = argv[++i] || DEFAULT_REPO;
    else throw new Error(`Unknown option: ${a}`);
  }
  return o;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.remote && (opts.local || !opts.deployedHead)) throw new Error("--remote requires --deployed-head and cannot be combined with --local");
  const deployedHead = opts.deployedHead || execFileSync("git", ["rev-parse", "--verify", "HEAD"], { encoding: "utf8" }).trim();
  const prs = opts.eventsFile
    ? JSON.parse(fs.readFileSync(opts.eventsFile, "utf8"))
    : fetchClosedPrs(opts.repo);

  const { rows, skipped } = collectRows(prs, {
    repo: opts.repo,
    isAncestor: (sha) => gitIsAncestor(sha, deployedHead),
  });

  if (!rows.length) {
    console.log(`Changelog publish: 0 entries (${skipped.length} skipped)`);
    return;
  }

  const sql = upsertSql(rows, Date.now());
  if (opts.dryRun) {
    console.log(`Changelog publish (dry-run): ${rows.length} entries (${skipped.length} skipped)`);
    for (const r of rows) console.log(`  - ${r.source} [${r.day} ${r.area}] ${r.title_de}`);
    return;
  }

  if (!opts.remote && !opts.local) {
    throw new Error("Specify --remote, --local, or --dry-run");
  }

  const tmpFile = path.join(os.tmpdir(), `nnf-changelog-${process.pid}-${Date.now()}.sql`);
  try {
    fs.writeFileSync(tmpFile, sql + "\n", "utf8");
    const args = ["wrangler", "d1", "execute", "DB", opts.remote ? "--remote" : "--local"];
    if (opts.persistTo) args.push("--persist-to", opts.persistTo);
    args.push("--file", tmpFile);
    const cli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js");
    if (process.platform === "win32" && fs.existsSync(cli)) {
      execFileSync(process.execPath, [cli, ...args], { stdio: "inherit" });
    } else {
      execFileSync("npx", args, { stdio: "inherit", shell: process.platform === "win32" });
    }
    console.log(`Changelog publish: synced ${rows.length} entries (${skipped.length} skipped)`);
  } finally {
    try { fs.rmSync(tmpFile, { force: true }); } catch {}
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}

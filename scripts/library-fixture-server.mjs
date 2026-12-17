#!/usr/bin/env node
// Loopback stand-in for HaruReader and Card Bound's /updates/library.json (T-83 e2e). Own process, because the e2e
// blocks its event loop while the browser scripts run. State per side: ok | 404 | down | hang, set with
// GET /__mode?s={"cb":"404","haru":"down"}. Usage: node scripts/library-fixture-server.mjs <port>
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "library") + path.sep;
const state = { cb: "live", haru: "ok" };
http.createServer((rq, rs) => {
  const u = new URL(rq.url, "http://x"), p = u.pathname;
  if (p === "/__mode") { Object.assign(state, JSON.parse(u.searchParams.get("s") || "{}")); rs.end("ok"); return; }
  const side = p.startsWith("/cardbound/") ? "cb" : "haru", mode = state[side];
  if (mode === "down") { rs.statusCode = 503; rs.end("down"); return; }
  if (mode === "404") { rs.statusCode = 404; rs.end("nope"); return; }
  if (mode === "hang") return;   // never answers: the Worker's timeout must end it
  const file = path.normalize(DIR + p.slice(1));
  if (!file.startsWith(DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { rs.statusCode = 404; rs.end("missing"); return; }
  rs.setHeader("content-type", file.endsWith(".json") ? "application/json" : "text/markdown; charset=utf-8");
  rs.end(fs.readFileSync(file));
}).listen(+process.argv[2], "127.0.0.1");

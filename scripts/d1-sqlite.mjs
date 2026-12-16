// Kleine D1-Attrappe auf node:sqlite (Node >= 22.5) für Unit-Tests ohne wrangler: prepare/bind/
// first/all/run/batch mit denselben Rückgabeformen wie D1. Schema aus schema.sql.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
let DatabaseSync = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* ältere Node-Version */ }
export const sqliteAvailable = !!DatabaseSync;
export function makeD1({ schema = true } = {}) {
  const db = new DatabaseSync(":memory:");
  if (schema) db.exec(fs.readFileSync(ROOT + "schema.sql", "utf8"));
  // D1 accepts ArrayBuffer blobs. node:sqlite expects a view of the same bytes.
  const norm = (v) => v instanceof ArrayBuffer ? new Uint8Array(v) :
    (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v);
  // Some node:sqlite releases (22.19) reject numbered parameters (?1, ?2) even when every index is bound.
  // D1 accepts them. Rewrite a numbered-only statement into anonymous ones with the values in text order.
  const positional = (sql, params) => {
    if (!/\?\d/.test(sql) || /\?(?!\d)/.test(sql)) return [sql, params];
    const ordered = [];
    return [sql.replace(/\?(\d+)/g, (_, n) => { ordered.push(params[n - 1]); return "?"; }), ordered];
  };
  const prep = (sql, params) => { const [text, values] = positional(sql, params); return [db.prepare(text), values]; };
  const stmt = (sql, params = []) => ({
    sql, params,
    bind: (...p) => stmt(sql, p.map(norm)),
    first: async (col) => { const [s, v] = prep(sql, params); const r = s.get(...v); return r == null ? null : col ? r[col] : { ...r }; },
    all: async () => { const [s, v] = prep(sql, params); return { results: s.all(...v).map((r) => ({ ...r })), meta: {} }; },
    run: async () => { const [s, v] = prep(sql, params); const r = s.run(...v); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return {
    raw: db,
    prepare: (sql) => stmt(sql),
    batch: async (list) => { db.exec("BEGIN"); try { const out = []; for (const s of list) out.push(await s.run()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; } },
    exec: async (sql) => db.exec(sql),
  };
}

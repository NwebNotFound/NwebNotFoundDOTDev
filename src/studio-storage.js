// Public metadata stays on the main DB. The dedicated media stores have no visitor data.
// All space is reserved at draft creation. Allocation is recalculated from those reservations.
import { PART } from "../public/design/studio-format.js";
const MB = 1024 * 1024;
const ROW = 768 * 1024; // also below the D1 field limit as hex on the wire
export const STORES = [768, 420, 420, 420, 420, 420].map(m => m * MB);
export const capacity = env => STORES.map((size,i) => (i ? env["STUDIO_"+i] : env.STUDIO_AUDIO) ? size : 0);
export const quota = env => capacity(env).reduce((a,b) => a+b, 0);
const piece = (f, i) => Math.min(PART, f.bytes - i * PART);
const dbFor = (env, n) => env["STUDIO_" + n];

export function allocate(env, existing, files, kind) {
  const free = capacity(env);
  for (const item of existing) for (const f of item.files) {
    for (let i=0; i*PART < f.bytes; i++) free[f.stores?.[i] || 0] -= piece(f,i);
  }
  for (const file of files) {
    file.stores = [];
    for (let i=0; i*PART < file.bytes; i++) {
      const n = piece(file,i);
      // Keep direct KV reads for the most played audio. Private FLPs use the archive first.
      let slot = kind === "project" ? free.findIndex((size,k) => k && size >= n) : -1;
      if (slot < 0) slot = free.findIndex(size => size >= n);
      if (slot < 0) return false;
      free[slot] -= n;
      file.stores.push(slot);
    }
  }
  return true;
}

export async function saveChunk(env, index, key, chunk) {
  if (!index) return env.STUDIO_AUDIO.put(key, chunk);
  const db = dbFor(env, index), batch = [];
  // Fixed SQL and bound values. Hex avoids converting binary into million-element JSON arrays.
  for (let i = 0; i < chunk.byteLength; i += ROW) {
    const bytes = new Uint8Array(chunk, i, Math.min(ROW, chunk.byteLength - i));
    batch.push(db.prepare("INSERT INTO studio_chunks (object,part,content) VALUES (?,?,unhex(?))")
      .bind(key, i / ROW, bytes.toHex()));
  }
  await db.batch(batch);
}

export async function* readChunk(env, file, i, start, end) {
  const index = file.stores?.[i] || 0, key = file.parts[i];
  if (!index) {
    const bytes = await env.STUDIO_AUDIO.get(key, "arrayBuffer");
    if (!bytes || bytes.byteLength !== piece(file,i)) throw new Error("Missing audio chunk");
    yield new Uint8Array(bytes, start, end-start);
    return;
  }
  const { results } = await dbFor(env,index).prepare(
    "SELECT part, hex(content) AS data FROM studio_chunks WHERE object=? AND part BETWEEN ? AND ? ORDER BY part"
  ).bind(key, Math.floor(start / ROW), Math.floor((end-1) / ROW)).all();
  let next = start;
  for (const row of results) {
    const lo = row.part * ROW, a = Math.max(start-lo,0), b = Math.min(end-lo,ROW);
    if (lo + a !== next || row.data.length < b*2) throw new Error("Invalid audio chunk");
    yield Uint8Array.fromHex(row.data.slice(a*2, b*2));
    next = lo+b;
  }
  if (next !== end) throw new Error("Incomplete audio chunk");
}

export async function removeChunk(env, index, key) {
  if (!index) return env.STUDIO_AUDIO.delete(key);
  await dbFor(env,index).prepare("DELETE FROM studio_chunks WHERE object=?").bind(key).run();
}

export async function verifyStorage(env, files) {
  // A batched check per archive also covers stems spanning several stores.
  const checks = new Map();
  for (const f of files) for (const [i,key] of f.parts.entries()) {
    const index = f.stores?.[i] || 0;
    if (index) {
      if (!checks.has(index)) checks.set(index, []);
      checks.get(index).push({ key, bytes:piece(f,i) });
    } else {
      const stream = await env.STUDIO_AUDIO.get(key, "stream");
      if (!stream) return false;
      await stream.cancel();
    }
  }
  for (const [index,parts] of checks) {
    const db = dbFor(env,index);
    const results = await db.batch(parts.map(p => db.prepare("SELECT sum(length(content)) AS bytes FROM studio_chunks WHERE object=?").bind(p.key)));
    if (results.some((r,i) => r.results[0].bytes !== parts[i].bytes)) return false;
  }
  return true;
}

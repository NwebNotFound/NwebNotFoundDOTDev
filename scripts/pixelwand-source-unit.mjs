import assert from "node:assert/strict";
import { mock } from "node:test";
import { pixelwandSource } from "../public/design/nwebos-pixelwand-source.js";

// Do not treat a throttle as a snapshot or retry a disabled wall. The
// delayed second GET must also stop if the window closes in the meantime.
const snapshots = [
  Response.json({ status: "unavailable" }, { status: 503, headers: { "Retry-After": "30" } }),
  Response.json({ status: "not_found" }, { status: 404 }),
  Response.json({ status: "cooldown" }, { status: 429 }),
  new TypeError("disconnected"),
];
const snapshotRequests = mock.method(globalThis, "fetch", async (path, { signal, method }) => {
  assert.equal(path, "/api/pixelwand");
  assert.equal(method, undefined);
  assert(!signal.aborted);
  const reply = snapshots.shift();
  if (reply instanceof Error) throw reply;
  return reply;
});
try {
  const wall = pixelwandSource();
  for (const status of ["unavailable", "not_found", "cooldown"]) {
    await assert.rejects(wall.load(new AbortController().signal), { status });
    assert.equal(wall.readOnly, true);
  }
  const closing = new AbortController();
  const interrupted = wall.load(closing.signal);
  await new Promise(resolve => setImmediate(resolve));
  closing.abort();
  await assert.rejects(interrupted, /disconnected/);
  assert.equal(snapshotRequests.mock.callCount(), 4);
  console.log("PASS Pixel Wall reads: respect Retry-After, closed wall, throttling and window close");
} finally {
  mock.restoreAll();
}

const source = pixelwandSource();
const calls = [];
const replies = [
  new Error("Connection interrupted"),
  Response.json({ status: "unavailable" }, { status: 503 }),
  Response.json({ status: "replayed", now: 1, next_at: 60_001 }),
  Response.json({ status: "cooldown", now: 2, next_at: 60_001 }, { status: 429 }),
  Response.json({ status: "frozen" }, { status: 423 }),
  Response.json({ status: "placed", now: 60_001, next_at: 120_001 }),
];
mock.method(globalThis, "fetch", async (path, { method, body, signal }) => {
  assert.equal(path, "/api/pixelwand/place");
  assert.equal(method, "POST");
  assert(signal instanceof AbortSignal);
  calls.push(JSON.parse(body));
  const reply = replies.shift();
  if (reply instanceof Error) throw reply;
  return reply;
});

try {
  const signal = new AbortController().signal;
  const pixel = { x: 7, y: 8, c: 4, turnstile: "fixture" };
  assert.equal(source.readOnly, true);
  await assert.rejects(source.place(pixel, signal), /interrupted/);
  await assert.rejects(source.place(pixel, signal), /placement unavailable/);
  assert.equal((await source.place(pixel, signal)).placed, true);
  assert.deepEqual(calls.slice(0, 3), Array(3).fill(calls[0]));
  assert.match(calls[0].requestId, /^[0-9a-f-]{36}$/);
  assert.equal((await source.place(pixel, signal)).placed, false);
  await assert.rejects(source.place(pixel, signal), /placement unavailable/);
  assert.equal((await source.place({ ...pixel, c: 5 }, signal)).placed, true);
  assert.equal(new Set(calls.map(({ requestId }) => requestId)).size, 4);
  assert.equal(calls.at(-1).c, 5);
  console.log("PASS Pixelwand placement adapter: stable ambiguous retry, replay, cooldown and freeze");
} finally {
  mock.restoreAll();
}

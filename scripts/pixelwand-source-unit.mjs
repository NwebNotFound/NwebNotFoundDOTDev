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

// Polling back-off: 5 -> 10 -> 20 -> 30 s while nothing changes, 5 s again after a change, no polling while hidden.
{
  const { nextStep, POLL_LADDER } = await import("../public/design/nwebos-pixelwand-source.js");
  assert.deepEqual(POLL_LADDER, [5000, 10000, 20000, 30000]);
  assert.deepEqual([0, 1, 2, 3, 3].map(s => nextStep(s, true)), [1, 2, 3, 3, 3]);
  assert.equal(nextStep(3, false), 0);
  const listeners = {}, winListeners = {}, timers = [], delays = [];
  const saved = { document: globalThis.document, window: globalThis.window, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  globalThis.document = { hidden: false, addEventListener: (type, fn) => { listeners[type] = fn; } };
  globalThis.window = { addEventListener: (type, fn) => { winListeners[type] = fn; } };
  globalThis.setTimeout = (fn, ms) => { delays.push(ms); timers.push(fn); return timers.length; };
  globalThis.clearTimeout = id => { if (id) timers[id - 1] = null; };
  let reply = { changes: [], cursor: 1, hasMore: false, mode: "public" }, fetches = 0;
  const diff = mock.method(globalThis, "fetch", async () => { fetches++; return Response.json(reply); });
  const run = async () => { const fn = timers.pop(); timers.length = 0; await fn(); };
  try {
    const ctl = new AbortController();
    pixelwandSource().watch({ generation: 1, cursor: 0 }, () => {}, ctl.signal);
    assert.deepEqual(delays, [5000]);
    for (let i = 0; i < 5; i++) await run();
    assert.deepEqual(delays, [5000, 10000, 20000, 30000, 30000, 30000], "quiet wall backs off to 30 s");
    reply = { changes: [{ x: 1, y: 1, c: 1 }], cursor: 2, hasMore: false, mode: "public" };
    await run();
    assert.equal(delays.at(-1), 5000, "a change resets to 5 s");
    reply = { changes: [], cursor: 2, hasMore: false, mode: "public" };
    await run(); await run();
    assert.equal(delays.at(-1), 20000);
    winListeners.focus();   // focus: poll at once, ladder back to 5 s
    assert.equal(delays.at(-1), 0);
    await run();
    assert.equal(delays.at(-1), 10000, "first quiet answer after the reset");
    const before = fetches, count = delays.length;
    globalThis.document.hidden = true;
    await run();
    assert.equal(fetches, before, "no request while the tab is hidden");
    assert.equal(delays.length, count, "no timer while the tab is hidden");
    globalThis.document.hidden = false;
    listeners.visibilitychange();
    assert.equal(delays.at(-1), 0, "coming back refetches at once");
    ctl.abort();
  } finally {
    Object.assign(globalThis, saved); diff.mock.restore();
  }
  console.log("PASS Pixel Wall polling back-off, reset on change and focus, silent while hidden");
}

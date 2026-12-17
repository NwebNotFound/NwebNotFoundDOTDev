const ROOT = "/api/pixelwand";
const POLL_MS = 5_000;
// A quiet wall backs off 5 -> 10 -> 20 -> 30 s. Any change, own action or focus goes back to 5 s.
export const POLL_LADDER = [POLL_MS, 10_000, 20_000, 30_000];
export const nextStep = (step, quiet) => quiet ? Math.min(step + 1, POLL_LADDER.length - 1) : 0;

export function pixelwandSource() {
  let pending;
  let mode;
  let nudge = null;

  async function request(path, signal, data) {
    const response = await fetch(ROOT + path, { signal, cache: "no-store", ...(data ? {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    } : {}) });
    const result = await response.json().catch(() => null);
    const cooldown = data && response.status === 429 && result?.status === "cooldown";
    if (!result || (!response.ok && !cooldown) || result.status === "slow_down") {
      const error = new Error("Pixelwand placement unavailable");
      error.status = result?.status;
      error.retryable = response.status >= 500 || !result;
      error.retrySnapshot = !response.headers.has("retry-after") && (response.status >= 500 || (response.ok && !result));
      error.until = result?.until;
      throw error;
    }
    return result;
  }

  async function load(signal) {
    // A failed initial read has no diff watcher to recover it. Allow one
    // extra GET on a dropped connection or temporary server failure.
    let result;
    try {
      result = await request("", signal);
    } catch (error) {
      if (signal.aborted || !(error instanceof TypeError || error.retrySnapshot)) throw error;
      await new Promise(resolve => setTimeout(resolve, 750));
      if (signal.aborted) throw error;
      result = await request("", signal);
    }
    mode = result.mode;
    return result;
  }

  function watch(snapshot, update, signal, paused = () => false) {
    let { generation, cursor } = snapshot;
    let through = null, timer, step = 0, sleeping = false;
    const schedule = (ms) => {
      if (!signal.aborted) timer = setTimeout(poll, ms);
    };
    signal.addEventListener("abort", () => { clearTimeout(timer); if (nudge === reset) nudge = null; }, { once: true });
    // A hidden tab does not poll at all; coming back refetches at once and starts at 5 s again.
    const wake = () => {
      if (document.hidden) return;
      if (timer || sleeping) { clearTimeout(timer); sleeping = false; step = 0; schedule(0); }
    };
    document.addEventListener("visibilitychange", wake, { signal });
    // Focus and the visitor's own placement: next poll in 5 s at the latest.
    const reset = () => {
      step = 0;
      if (timer && !document.hidden) { clearTimeout(timer); schedule(POLL_MS); }
    };
    nudge = reset;
    if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("focus", wake, { signal });
    async function poll() {
      timer = null;
      if (document.hidden) { sleeping = true; return; }
      if (paused()) { schedule(POLL_LADDER[step]); return; }
      let delay = POLL_LADDER[step];
      try {
        const query = new URLSearchParams({ generation, after: cursor });
        if (through !== null) query.set("through", through);
        const response = await fetch(ROOT + "/diff?" + query, { signal, cache: "no-store" });
        if (signal.aborted) return;
        if (response.status === 404) {
          mode = "disabled";
          update({ pixels: [], mode, reset: true });
          return;
        }
        if (response.status === 409) {
          const fresh = await load(signal);
          if (signal.aborted) return;
          ({ generation, cursor } = fresh);
          through = null;
          step = 0;
          delay = POLL_MS;
          update({ ...fresh, reset: true });
        } else if (response.ok) {
          const page = await response.json();
          if (signal.aborted) return;
          mode = page.mode;
          update({ pixels: page.changes, mode, cursor: page.cursor, generation, paused: page.paused });
          cursor = page.cursor;
          through = page.hasMore ? page.through : null;
          step = nextStep(step, !page.changes?.length && !page.hasMore);
          delay = POLL_LADDER[step];
          if (page.hasMore) delay = 0;
        } else throw new Error("Diff unavailable");
      } catch {
        if (!signal.aborted) update({ disconnected: true });
      }
      schedule(delay);
    }
    schedule(POLL_MS);
  }

  async function place({ x, y, c, generation, cursor, turnstile }, signal) {
    // Reuse an ambiguous request until this window closes or a different intent
    // is submitted. The one-time challenge token is never cached with the intent.
    if (pending?.x !== x || pending.y !== y || pending.c !== c) {
      pending = { x, y, c, generation, cursor, requestId: crypto.randomUUID() };
    }
    try {
      const result = await request("/place", signal, { ...pending, turnstile });
      if (!["placed", "replayed", "cooldown"].includes(result.status)) throw new Error("Invalid placement response");
      pending = null;
      nudge?.();
      return { ...result, placed: result.status === "placed" || result.status === "replayed" };
    } catch (error) {
      if (error.retryable === false) pending = null;
      throw error;
    }
  }

  return {
    load, watch, place, get readOnly() { return mode !== "public"; },
    account: signal => request("/me", signal),
    inspect: ({ x, y }, signal) => request("/pixel?" + new URLSearchParams({ x, y }), signal),
    report: (input, signal) => request("/report", signal, { ...input, requestId: crypto.randomUUID() }),
    review: ({ x, y }, signal) => request("/admin/review?" + new URLSearchParams({ x, y }), signal),
    moderate: (action, input, signal) => request(action === "correct" ? "/admin/correct" : "/admin/manage",
      signal, { ...input, action, requestId: crypto.randomUUID() }),
  };
}

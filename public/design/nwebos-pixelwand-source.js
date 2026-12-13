const ROOT = "/api/pixelwand";
const POLL_MS = 5_000;

export function pixelwandSource() {
  let pending;

  async function load(signal) {
    const response = await fetch(ROOT, { signal });
    if (!response.ok) throw new Error("Pixelwand snapshot unavailable");
    return response.json();
  }

  function watch(snapshot, update, signal) {
    let { generation, cursor } = snapshot;
    let through = null, timer;
    const schedule = (ms) => {
      if (!signal.aborted) timer = setTimeout(poll, ms);
    };
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });

    async function poll() {
      let delay = POLL_MS;
      try {
        const query = new URLSearchParams({ generation, after: cursor });
        if (through !== null) query.set("through", through);
        const response = await fetch(ROOT + "/diff?" + query, { signal });
        if (signal.aborted) return;
        if (response.status === 404) {
          update({ pixels: [], mode: "disabled", reset: true });
          return;
        }
        if (response.status === 409) {
          const fresh = await load(signal);
          if (signal.aborted) return;
          ({ generation, cursor } = fresh);
          through = null;
          update({ ...fresh, reset: true });
        } else if (response.ok) {
          const page = await response.json();
          if (signal.aborted) return;
          update({ pixels: page.changes, mode: page.mode });
          cursor = page.cursor;
          through = page.hasMore ? page.through : null;
          if (page.hasMore) delay = 0;
        }
      } catch {
        // Retry the same cursor. An incomplete response has not advanced the board.
      }
      schedule(delay);
    }

    schedule(POLL_MS);
  }

  async function place({ x, y, c, turnstile }, signal) {
    // Keep an ambiguous attempt for retry while the same pixel and color are selected.
    // The enabled read modes never invoke this path from the canvas.
    if (pending?.x !== x || pending.y !== y || pending.c !== c) {
      pending = { x, y, c, requestId: crypto.randomUUID() };
    }
    const response = await fetch(ROOT + "/place", {
      method: "POST", signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...pending, turnstile }),
    });
    if (!response.ok && response.status !== 429) {
      if (response.status < 500) pending = null;
      throw new Error("Pixelwand placement unavailable");
    }
    const result = await response.json();
    if (!["placed", "replayed", "cooldown"].includes(result.status)) throw new Error("Invalid placement response");
    pending = null;
    return { ...result, placed: result.status === "placed" || result.status === "replayed" };
  }

  return { load, watch, place, readOnly: true };
}

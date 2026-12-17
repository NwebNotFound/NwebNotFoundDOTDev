// Options for the Bibliothek loaders (src/library.js). In production this returns {} : real fetch, caches.default.
// Test hook: the local e2e writes LIBRARY_FIXTURE_ORIGIN=http://127.0.0.1:<port> into .dev.vars (never into
// wrangler.jsonc, never a deployed var or secret). Only a loopback http origin is accepted, so even a stray value
// in production could not redirect the fetches to anything outside the Worker's own machine. With the hook on, the
// two external hosts are mapped onto the fixture server and the cache is skipped, so every state is switchable.
import { HARU_BASE, CARDBOUND_HOST } from "./library.js";

const LOOPBACK = /^http:\/\/(?:127\.0\.0\.1|localhost):\d{2,5}$/;
export function libraryOptions(env) {
  const o = env?.LIBRARY_FIXTURE_ORIGIN;
  if (typeof o !== "string" || !LOOPBACK.test(o)) return {};
  const real = globalThis.fetch.bind(globalThis);
  return {
    cache: null,
    fetch: (url, init) => {
      const u = String(url);
      const target = u.startsWith(HARU_BASE) ? o + "/haru/" + u.slice(HARU_BASE.length) : u.startsWith(CARDBOUND_HOST) ? o + "/cardbound" + u.slice(CARDBOUND_HOST.length) : null;
      return target ? real(target, init) : Promise.reject(new Error("blocked"));
    },
  };
}

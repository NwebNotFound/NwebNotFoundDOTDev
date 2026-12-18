// Cross-device sync (migration 0032, docs/profile-sync.md): the shape rules for what a signed-in visitor may store.
// Pure, so scripts/nwebos-unit.mjs tests it directly. Nothing here is free-form: every key comes from a fixed list or a
// strict pattern, every value is bounded, and the stored text is the canonical re-serialisation, never the request body.
// The client's merge rules live in public/design/nwebos-sync.js (kept in step by the same unit test).

export const SYNC_NS = ["badges", "chirp", "desk", "games"];
export const SYNC_MAX = 8192;                       // bytes of JSON per namespace
/** Every badge id of the album (src/nwebos-apps.js BADGE_SET). The unit test keeps the two lists equal. */
export const BADGE_IDS = ["boot", "manager", "manual", "leseratte", "gruss", "wordsmith", "fuenf5", "minen", "pixel", "crate", "ohrwurm", "producer", "rabbit", "cake", "spin", "rainbow", "signal", "proof", "hope", "nacht"];
/** Badges with a progress bar, and the goal (public/design/nwebos-achievements.js). */
export const PROGRESS_GOALS = { pixel: 10, fuenf5: 5 };
/** Chirp sources a visitor can follow (src/chirp.js FILTER_OF). */
export const CHIRP_AREAS = ["cardbound", "music", "blog", "stories", "website", "server", "pixelwall", "guestbook"];
export const WALLPAPERS = ["meadow", "studio", "solid"];
/** A Gallery picture as wallpaper ("g:" or "gp:" for pixel art, then folder/slug) and a favourite picture key (T-99). */
export const GALLERY_WALL = /^gp?:[a-z0-9][a-z0-9-]{0,39}\/[a-z0-9][a-z0-9-]{0,79}$/;
export const GALLERY_FAV = /^g:[a-z0-9][a-z0-9-]{0,39}\/[a-z0-9][a-z0-9-]{0,79}$/;
export const SAVED_CAP = 200, TOMBSTONE_CAP = 40;

const MAX_TIME = 8.64e15;
const isInt = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const text = (v, max) => typeof v === "string" && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const ID = /^[\w.:-]{1,80}$/;

/** A cell is [value, at]: `at` is when the value was set (ms; 0 = unknown age, always loses to a real time). */
function cell(c, okValue) {
  if (!Array.isArray(c) || c.length !== 2 || !isInt(c[1], 0, MAX_TIME)) return null;
  return okValue(c[0]) ? [c[0], c[1]] : null;
}

/** An unfinished round of a desktop game (namespace "games", docs/profile-sync.md). `n` scrambles the hidden parts
 *  (the Five word, the mine layout) so they are not readable at a glance; the client (public/design/nwebos-games.js)
 *  unscrambles and checks them again before it restores a board. Returns the state with sorted keys, or null. */
const NONCE = (v) => isInt(v, 1, 2147483647);
export const GAME_STATES = {
  five(s) {
    if (!plain(s) || Object.keys(s).sort().join() !== "g,n,v,w" || !["de", "en"].includes(s.v) || !NONCE(s.n) || typeof s.w !== "string" || !/^[0-9a-f]{10}$/.test(s.w)) return null;
    const word = s.v === "de" ? /^[A-ZÄÖÜ]{5}$/ : /^[A-Z]{5}$/;
    if (!Array.isArray(s.g) || s.g.length < 1 || s.g.length > 5 || !s.g.every((w) => typeof w === "string" && word.test(w))) return null;
    return { g: s.g.slice(), n: s.n, v: s.v, w: s.w };
  },
  mines(s) {
    if (!plain(s) || Object.keys(s).sort().join() !== "b,n,s,v" || s.v !== "9x9" || !NONCE(s.n) || typeof s.b !== "string" || !/^[0-9a-f]{81}$/.test(s.b) || !isInt(s.s, 0, 999)) return null;
    return { b: s.b, n: s.n, s: s.s, v: s.v };
  },
};

/** The four namespaces. Returns the canonical object or null when anything is off. */
export function cleanSync(ns, j) {
  if (!plain(j)) return null;
  if (ns === "badges") {
    if (Object.keys(j).some((k) => !["b", "p", "s"].includes(k))) return null;
    const b = j.b ?? {}, p = j.p ?? {}, s = j.s ?? 0;
    if (!plain(b) || !plain(p) || !isInt(s, 0, 15)) return null;
    const out = { b: {}, p: {}, s };
    for (const id of Object.keys(b).sort()) {
      if (!BADGE_IDS.includes(id) || !((b[id] === -1 && id === "wordsmith") || isInt(b[id], 1, MAX_TIME))) return null;   // -1 = the old Wordsmith flag, no date
      out.b[id] = b[id];
    }
    for (const id of Object.keys(p).sort()) {
      if (!Object.hasOwn(PROGRESS_GOALS, id) || !isInt(p[id], 0, PROGRESS_GOALS[id])) return null;
      out.p[id] = p[id];
    }
    return out;
  }
  if (ns === "chirp" || ns === "desk") {
    if (Object.keys(j).some((k) => k !== "c")) return null;
    const c = j.c ?? {};
    if (!plain(c)) return null;
    const out = { c: {} };
    let live = 0, dead = 0;
    for (const k of Object.keys(c).sort()) {
      let v;
      if (ns === "desk") {
        // "w": the wallpaper; "g:<folder>/<slug>": a favourite Gallery picture (1, or null once removed).
        if (k === "w") v = cell(c[k], (x) => WALLPAPERS.includes(x) || (typeof x === "string" && GALLERY_WALL.test(x)));
        else if (GALLERY_FAV.test(k)) { v = cell(c[k], (x) => x === 1 || x === null); if (v) { if (v[0] === null) dead++; else live++; } }
        else return null;
      } else if (k.startsWith("f:") && CHIRP_AREAS.includes(k.slice(2))) {
        v = cell(c[k], (x) => x === null || text(x, 80));                        // the newest entry seen, "" or null (unfollowed)
      } else if (k.startsWith("s:") && ID.test(k.slice(2))) {
        v = cell(c[k], (x) => x === null || (text(x, 60) && x.length > 0));     // the title; null = unsaved
        if (v) { if (v[0] === null) dead++; else live++; }
      } else return null;
      if (!v) return null;
      out.c[k] = v;
    }
    if (live > SAVED_CAP || dead > TOMBSTONE_CAP) return null;
    return out;
  }
  if (ns === "games") {
    // { c: { five: [state | null, at], mines: [...] } }: the newest `at` wins per game; null = the round ended (cleared everywhere)
    if (Object.keys(j).some((k) => k !== "c")) return null;
    const c = j.c ?? {};
    if (!plain(c)) return null;
    const out = { c: {} };
    for (const k of Object.keys(c).sort()) {
      if (!Object.hasOwn(GAME_STATES, k)) return null;
      const v = cell(c[k], (x) => x === null || GAME_STATES[k](x) !== null);
      if (!v) return null;
      out.c[k] = v[0] === null ? v : [GAME_STATES[k](v[0]), v[1]];
    }
    return out;
  }
  return null;
}

/** The text that is stored (and compared to skip a no-op write). */
export const canonical = (clean) => JSON.stringify(clean);
export const byteLength = (s) => new TextEncoder().encode(s).length;

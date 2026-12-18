/* Cross-device sync for signed-in visitors (docs/profile-sync.md). Guests never reach this file's network code.
   What travels: badges found on this device (+ their progress and the Studio B bits), Chirp follows and saved posts,
   the wallpaper, the unfinished round of Five and Pixel Mines. What never does: windows and their layout (screen sizes differ), drafts, admin keys, sketches.
   Requests: none on load (the rows come with the first /api/me?sync=1); writes are debounced (5 s), skipped when
   nothing changed, and flushed once with keepalive when the page is hidden. The rules below are pure and are
   unit-tested in scripts/nwebos-unit.mjs (the same rules, as the server's shape checks, live in src/sync.js). */
(function () {
  "use strict";
  var NS = ["badges", "chirp", "desk", "games"];
  var AREAS = ["cardbound", "music", "blog", "stories", "website", "server", "pixelwall", "guestbook"];
  var PAPERS = ["meadow", "studio", "solid"];
  var GWALL = /^gp?:[a-z0-9][a-z0-9-]{0,39}\/[a-z0-9][a-z0-9-]{0,79}$/, GFAV = /^[a-z0-9][a-z0-9-]{0,39}\/[a-z0-9][a-z0-9-]{0,79}$/;
  var GOALS = { pixel: 10, fuenf5: 5 };
  var SAVED_CAP = 200, DEAD_CAP = 40, MAX_BYTES = 7600;        // the server allows 8192; keep a margin
  var ID = /^[\w.:-]{1,80}$/, CTRL = /[\u0000-\u001f\u007f]/;
  var META = "nwebos.sync.v1", FOLLOW = "nwebos.chirp.follow", SAVED = "nwebos.chirp.saved", WALL = "nwebos.wallpaper", STUDIO = "nwebos.studio-b.v1", RESUME = "nwebos.games.resume", GALLERY = "nwebos.gallery.fav";

  /* ---------- pure rules ---------- */
  function stable(v) {
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + stable(v[k]); }).join(",") + "}";
    return JSON.stringify(v === undefined ? null : v);
  }
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var isInt = function (v, lo, hi) { return typeof v === "number" && Math.floor(v) === v && v >= lo && v <= hi && Math.abs(v) <= 9007199254740991; };
  /* an unfinished round, the same shape rules as src/sync.js GAME_STATES (unit-tested against each other): a round the
     server would refuse never leaves this device, so one odd save cannot stop sync for the page */
  function okGame(k, s) {
    if (!s || typeof s !== "object" || Array.isArray(s) || !isInt(s.n, 1, 2147483647)) return false;
    var keys = Object.keys(s).sort().join();
    if (k === "five") {
      var word = s.v === "de" ? /^[A-ZÄÖÜ]{5}$/ : /^[A-Z]{5}$/;
      return keys === "g,n,v,w" && (s.v === "de" || s.v === "en") && typeof s.w === "string" && /^[0-9a-f]{10}$/.test(s.w) &&
        Array.isArray(s.g) && s.g.length >= 1 && s.g.length <= 5 && s.g.every(function (w) { return typeof w === "string" && word.test(w); });
    }
    if (k === "mines") return keys === "b,n,s,v" && s.v === "9x9" && typeof s.b === "string" && /^[0-9a-f]{81}$/.test(s.b) && isInt(s.s, 0, 999);
    return false;
  }
  /* the games cells of a stored object: { five: [state | null, at], mines: [...] }, anything else dropped */
  function gameCells(o) {
    var out = {};
    if (!o || typeof o !== "object" || Array.isArray(o)) return out;
    ["five", "mines"].forEach(function (k) {
      var c = o[k];
      if (Array.isArray(c) && c.length === 2 && isInt(c[1], 0, 8.64e15) && (c[0] === null || okGame(k, c[0]))) out[k] = [c[0], c[1]];
    });
    return out;
  }
  /* badges: the earliest date wins (a date beats the dateless -1), progress takes the larger value, Studio B bits add up */
  function mergeBadges(a, b) {
    a = a || {}; b = b || {};
    var out = { b: {}, p: {}, s: ((a.s | 0) | (b.s | 0)) & 15 };
    [a.b || {}, b.b || {}].forEach(function (m) {
      Object.keys(m).forEach(function (id) {
        var x = m[id], y = out.b[id];
        out.b[id] = y === undefined ? x : x > 0 && y > 0 ? Math.min(x, y) : Math.max(x, y);
      });
    });
    [a.p || {}, b.p || {}].forEach(function (m) {
      Object.keys(m).forEach(function (id) { out.p[id] = Math.max(out.p[id] || 0, m[id] | 0); });
    });
    return out;
  }
  /* cells { key: [value, at] }: the newer `at` wins per key. `a` is this device, `b` the account: on a tie the account wins,
     so a device that never synced (stamp 0) never overrides what the account already has. */
  function mergeCells(a, b) {
    var out = {};
    a = a || {}; b = b || {};
    Object.keys(a).forEach(function (k) { out[k] = a[k]; });
    Object.keys(b).forEach(function (k) { var y = out[k]; if (!y || b[k][1] >= y[1]) out[k] = b[k]; });
    return out;
  }
  function merge(ns, a, b) {
    if (ns === "badges") return mergeBadges(a, b);
    return { c: mergeCells(a && a.c, b && b.c) };
  }
  /* nothing to say: an account without a row for it needs no row */
  function isEmpty(ns, p) {
    return ns === "badges" ? !Object.keys(p.b).length && !Object.keys(p.p).length && !p.s : !Object.keys(p.c).length;
  }
  function bytes(t) { try { return new TextEncoder().encode(t).length; } catch (e) { return t.length * 3; } }   // the server counts bytes, not characters
  /* what is pushed: tombstones and saved posts are capped, then the oldest go until the text fits */
  function trim(ns, p) {
    if (ns === "badges" || ns === "games") return p;     // games: two small cells, far below the limit
    var c = p.c, keys = Object.keys(c), dead = [], live = [];
    keys.forEach(function (k) { if (k.slice(0, 2) === "s:" || k.slice(0, 2) === "g:") (c[k][0] === null ? dead : live).push(k); });   /* saved posts, favourite pictures */
    var oldest = function (x, y) { return c[y][1] - c[x][1] || (x < y ? -1 : 1); };      // newest first
    var drop = {};
    dead.sort(oldest).slice(DEAD_CAP).forEach(function (k) { drop[k] = 1; });
    live.sort(oldest).slice(SAVED_CAP).forEach(function (k) { drop[k] = 1; });
    var keep = function () { var o = {}; keys.forEach(function (k) { if (!drop[k]) o[k] = c[k]; }); return { c: o }; };
    var out = keep();
    var kd = dead.sort(oldest).slice(0, DEAD_CAP), kl = live.sort(oldest).slice(0, SAVED_CAP);
    while (bytes(stable(out)) > MAX_BYTES && (kd.length || kl.length)) {
      drop[kd.length ? kd.pop() : kl.pop()] = 1;
      out = keep();
    }
    return out;
  }
  /* local values -> cells: a value that still equals what was last agreed keeps its stamp, a changed one is stamped when first seen.
     A device that never synced this namespace stamps 0, so on the first sign-in the account's values win a clash. */
  function stamp(cur, known, marks, now) {
    var out = {}, fresh = !known, kn = known || {};
    Object.keys(cur).forEach(function (k) {
      if (kn[k] && kn[k][0] === cur[k]) { out[k] = kn[k]; return; }
      if (marks[k] == null) marks[k] = fresh ? 0 : now;
      out[k] = [cur[k], marks[k]];
    });
    Object.keys(kn).forEach(function (k) {
      if (own(cur, k)) return;
      if (kn[k][0] === null) { out[k] = kn[k]; return; }
      if (marks[k] == null) marks[k] = now;
      out[k] = [null, marks[k]];
    });
    return out;
  }

  var core = { okGame: okGame, gameCells: gameCells, stable: stable, mergeBadges: mergeBadges, mergeCells: mergeCells, merge: merge, trim: trim, stamp: stamp, isEmpty: isEmpty };
  var api = { core: core, touch: function () {}, session: function () {} };   // no-ops until the real ones below (guest, Minecraft edition)
  window.NwebSync = api;
  if (typeof document === "undefined" || (document.documentElement.dataset || {}).osStore) return;   // the Minecraft edition has no sync

  /* ---------- this device ---------- */
  var user = null, pending = {}, timer = 0, busy = Promise.resolve(), off = false;
  function rd(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function wr(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function json(k, fallback) { try { var v = JSON.parse(rd(k)); return v && typeof v === "object" ? v : fallback; } catch (e) { return fallback; } }
  function loadMeta() { var m = json(META, {}); ["rev", "sent", "cells", "at"].forEach(function (k) { if (!m[k] || typeof m[k] !== "object") m[k] = {}; }); return m; }
  function keepMeta(m) { wr(META, JSON.stringify(m)); }
  var okText = function (v, max) { return typeof v === "string" && v.length <= max && !CTRL.test(v); };

  /* the live values of one namespace as { key: value } (cells) or the badge object */
  function readLocal(ns) {
    if (ns === "badges") {
      var o = window.NwebOS && window.NwebOS.syncBadges ? window.NwebOS.syncBadges() : { b: {}, p: {} };
      return { b: o.b, p: o.p, s: (Number(rd(STUDIO)) || 0) & 15 };
    }
    if (ns === "games") return gameCells(json(RESUME, {}));
    var cur = {};
    if (ns === "desk") {
      var w = rd(WALL); if (PAPERS.indexOf(w) >= 0 || GWALL.test(w || "")) cur.w = w;
      var favs = json(GALLERY, []);
      (Array.isArray(favs) ? favs : []).slice(0, SAVED_CAP).forEach(function (x) { if (typeof x === "string" && GFAV.test(x)) cur["g:" + x] = 1; });
      return cur;
    }
    var f = json(FOLLOW, {}); if (Array.isArray(f)) f = {};
    AREAS.forEach(function (a) { if (typeof f[a] === "string" && okText(f[a].slice(0, 80), 80)) cur["f:" + a] = f[a].slice(0, 80); });
    var list = json(SAVED, []), n = 0;
    (Array.isArray(list) ? list : []).forEach(function (x) {
      if (!x || typeof x.id !== "string" || typeof x.title !== "string" || !ID.test(x.id) || n >= SAVED_CAP || own(cur, "s:" + x.id)) return;
      var t = x.title.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 60).trim();
      if (t) { cur["s:" + x.id] = t; n++; }
    });
    return cur;
  }
  /* the full local view (not trimmed), stamping new changes in `m` */
  function collect(ns, m, now) {
    var cur = readLocal(ns);
    if (ns === "badges") return cur;
    if (ns === "games") return { c: cur };            // the games stamp their own cells (the time of the move)
    var marks = m.at[ns] || (m.at[ns] = {});
    return { c: stamp(cur, m.cells[ns], marks, now) };
  }
  /* write a merged result back into this device; true when something changed */
  function apply(ns, merged) {
    var changed = false;
    if (ns === "badges") {
      if (window.NwebOS && window.NwebOS.adoptBadges) changed = window.NwebOS.adoptBadges(merged.b, merged.p) || changed;
      if ((((Number(rd(STUDIO)) || 0) | merged.s) & 15) !== ((Number(rd(STUDIO)) || 0) & 15)) { wr(STUDIO, String(((Number(rd(STUDIO)) || 0) | merged.s) & 15)); changed = true; }
      return changed;
    }
    var c = merged.c;
    if (ns === "games") {
      var had = gameCells(json(RESUME, {}));
      if (stable(had) !== stable(c)) { wr(RESUME, JSON.stringify(c)); changed = true; }
      return changed;
    }
    if (ns === "desk") {
      if (c.w && c.w[0] && c.w[0] !== rd(WALL)) { wr(WALL, c.w[0]); changed = true; }
      // Favourite pictures: newest first, removals travel as null.
      var had = json(GALLERY, []); if (!Array.isArray(had)) had = [];
      var favKeys = Object.keys(c).filter(function (k) { return k.slice(0, 2) === "g:" && c[k][0] === 1; })
        .sort(function (x, y) { return c[y][1] - c[x][1] || (x < y ? -1 : 1); }).map(function (k) { return k.slice(2); });
      var mine = had.filter(function (x) { return typeof x === "string" && favKeys.indexOf(x) >= 0; });
      var next = mine.concat(favKeys.filter(function (x) { return mine.indexOf(x) < 0; })).slice(0, SAVED_CAP);
      if (stable(next) !== stable(had)) { wr(GALLERY, JSON.stringify(next)); changed = true; }
      return changed;
    }
    var f = json(FOLLOW, {}); if (Array.isArray(f)) f = {}; var before = stable(f);
    AREAS.forEach(function (a) {
      var x = c["f:" + a]; if (!x) return;
      if (x[0] === null) delete f[a]; else if (typeof x[0] === "string") f[a] = x[0];
    });
    if (stable(f) !== before) { wr(FOLLOW, JSON.stringify(f)); changed = true; }
    var list = json(SAVED, []); if (!Array.isArray(list)) list = [];
    var have = {}, next = [];
    list.forEach(function (x) { if (x && typeof x.id === "string") have[x.id] = 1; });
    list.forEach(function (x) { var k = x && typeof x.id === "string" ? c["s:" + x.id] : null; if (!k || k[0] !== null) next.push(x); });
    Object.keys(c).forEach(function (k) {
      if (k.slice(0, 2) !== "s:" || c[k][0] === null || have[k.slice(2)]) return;
      next.push({ id: k.slice(2), t: "", tag: "", title: c[k][0], href: "", day: "" });
    });
    var at = function (x) { var k = c["s:" + x.id]; return k ? k[1] : 0; };
    next = next.map(function (x, i) { return { x: x, i: i }; }).sort(function (p, q) { return at(q.x) - at(p.x) || p.i - q.i; }).map(function (p) { return p.x; }).slice(0, SAVED_CAP);
    if (stable(next) !== stable(list)) { wr(SAVED, JSON.stringify(next)); changed = true; }
    return changed;
  }
  function announce(ns) { document.dispatchEvent(new CustomEvent("nwebos:sync", { detail: { ns: ns } })); }

  /* merge what the server has into this device, remember the agreed state */
  function settle(ns, remote, m) {
    var rj = remote && remote.json ? remote.json : null;
    var local = collect(ns, m, Date.now());
    var merged = rj ? merge(ns, local, rj) : local;
    if (apply(ns, merged)) announce(ns);
    m.rev[ns] = remote && remote.rev ? remote.rev : 0;
    m.sent[ns] = rj ? stable(rj) : null;
    if (ns !== "badges") m.cells[ns] = merged.c;
    m.at[ns] = {};
    return trim(ns, merged);
  }
  function post(ns, m, payload, unload) {
    return fetch("/api/profile/sync", { method: "POST", credentials: "include", keepalive: !!unload, headers: { "content-type": "application/json" },
      body: JSON.stringify({ ns: ns, rev: m.rev[ns] || 0, json: payload }) });
  }
  /* push one namespace if it differs from what the server has; one re-pull + merge + retry on a conflict */
  function push(ns, unload, retry) {
    if (off) return Promise.resolve();
    var m = loadMeta(), full = collect(ns, m, Date.now()), payload = trim(ns, full), text = stable(payload);
    keepMeta(m);
    if (text === m.sent[ns] || (m.sent[ns] == null && isEmpty(ns, payload))) return Promise.resolve();
    // On pagehide the answer may never be read; the next page load pulls the row again.
    return post(ns, m, payload, unload).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) {
        var m2 = loadMeta();
        if (r.status === 200 && j && j.ok) {
          m2.rev[ns] = j.rev; m2.sent[ns] = text; if (ns !== "badges") m2.cells[ns] = full.c; m2.at[ns] = {};
          keepMeta(m2);
        } else if (r.status === 409 && j && !retry) {
          settle(ns, { rev: j.rev, json: j.json }, m2); keepMeta(m2);
          return push(ns, unload, true);
        } else if (r.status !== 409) stop();     // no route, no table yet ("unavailable"), refused or broken: stay quiet for the rest of the page
      });
    }).catch(function () {});
  }
  function flush(unload) {
    clearTimeout(timer); timer = 0;
    var todo = NS.filter(function (ns) { return pending[ns]; }); pending = {};
    if (!user || !todo.length) return;
    if (unload) { todo.forEach(function (ns) { push(ns, true, false); }); return; }
    busy = busy.then(function () { return todo.reduce(function (p, ns) { return p.then(function () { return push(ns, false, false); }); }, Promise.resolve()); });
  }

  /* the server cannot take sync writes (the Worker is ahead of migration 0032, or the route is missing): no retries this page */
  function stop() { off = true; user = null; pending = {}; clearTimeout(timer); timer = 0; }
  /* a local change: signed in only, debounced */
  api.touch = function (ns) {
    if (!user || NS.indexOf(ns) < 0) return;
    pending[ns] = 1; clearTimeout(timer); timer = setTimeout(function () { flush(false); }, 5000);
  };
  /* signed out in a running tab: drop queued writes so nothing is posted without a session */
  api.signout = function () { user = null; pending = {}; clearTimeout(timer); };
  /* the first session check of this page (or an account change): `data` is /api/me?sync=1's `sync` object */
  api.session = function (me, data) {
    if (off || !me || me.id == null || !data || typeof data !== "object") return;
    if (data.off) { stop(); return; }                 // /api/me?sync=1 could not read the table
    var uid = String(me.id), m = loadMeta();
    if (m.u !== uid) m = { u: uid, rev: {}, sent: {}, cells: {}, at: {} };   // another account on this device: treat it as a new device
    user = uid;
    NS.forEach(function (ns) {
      var agreed = settle(ns, data[ns], m);
      if (stable(agreed) !== m.sent[ns] && !(m.sent[ns] == null && isEmpty(ns, agreed))) pending[ns] = 1;
    });
    keepMeta(m);
    if (Object.keys(pending).length) { clearTimeout(timer); timer = setTimeout(function () { flush(false); }, 5000); }
  };
  addEventListener("pagehide", function () { flush(true); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(true); });
})();

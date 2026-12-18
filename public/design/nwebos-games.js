/* NwebOS games: Pixelminen ("mines") and Fünf ("five"), mounted by the shell (docs/nwebos-modules.md).
   No canvas, no work while idle: the mines timer ticks only while a game runs and its window is not minimised;
   Fünf is event driven only. Both are keyboard playable. Guest scores live in ctx.store.
   An unfinished round is kept in localStorage (RESUME) and reopens where it stopped; signed in, it follows the account
   (public/design/nwebos-sync.js, namespace "games", docs/profile-sync.md). A finished or abandoned round is cleared. */
(function () {
  "use strict";
  var me = document.currentScript, ver = (me && /[?&]v=([^&]+)/.exec(me.src) || [0, "0"])[1];
  var N = 9, M = 10;
  var S = {
    de: {
      mines: "Pixelminen", grid: "Spielfeld 9 mal 9", cell: "Feld", row: "Reihe", col: "Spalte", hidden: "verdeckt", flag: "Flagge", mine: "Mine", near: "Minen nebenan", empty: "leer",
      resume: "Weiter, wo du aufgehört hast.",
      newGame: "Neues Spiel", flagMode: "Flaggen-Modus", flags: "Fahnen", time: "Zeit (s)", safe: "Das erste Feld ist sicher.", cleared: "Felder frei", limit: "Keine Fahnen übrig.",
      help: "<kbd>↑↓←→</kbd> Bewegen · <kbd>Enter</kbd> Aufdecken<br><kbd>F</kbd> oder Rechtsklick setzt eine Fahne.", helpT: "Tippen deckt auf. Halten setzt eine Fahne.<br>Die Katze startet ein neues Spiel.", guess: "Versuch",
      won: "Gewonnen!", lost: "Boom! Nochmal?", stats: function (p, w, b) { return "Siege " + w + " von " + p + (b ? " · Bestzeit " + b + " s" : ""); },
      newWord: "Neues Wort", start: "Errate das Wort mit 5 Buchstaben", five: "Bitte fünf Buchstaben", bad: "Kein gültiges Wort", loading: "Wörter laden …", got: "Geschafft!", was: "Das Wort war ",
      right: "richtig", other: "anderer Platz", no: "nicht drin", enter: "Eingabe", back: "Löschen", lang: "Sprache", letter: "Buchstabe", empty5: "leer",
      score: { loading: "Spielstand laden …", saving: "Speichern …", read: "Spielstand nicht verfügbar.", save: "Speichern nicht bestätigt.", retry: "Neu laden", memory: "Nur in diesem Tab", device: "Anmeldung nicht bestätigt. Lokal gespeichert." },
      fstats: function (p, w, s, b) { return "Gespielt " + p + " · Gewonnen " + w + " · Serie " + s + " (Best " + b + ")"; },
      dTitle: function (n) { return "Wort des Tages #" + n; }, endless: "Endlos", dBack: function (n, mark) { return "‹ Wort des Tages #" + n + (mark ? " " + mark : ""); },
      dLoading: "Wort des Tages laden …", dOffline: "Wort des Tages gerade nicht erreichbar. Hier geht es endlos weiter.", dNewDay: "Ein neuer Tag, ein neues Wort des Tages.",
      dSolved: function (n) { return "Gelöst mit " + n + " von 6 Versuchen"; }, busy: "Prüfen …", serverDown: "Nicht geprüft. Nochmal Enter drücken.",
      dStreak: function (c, b) { return "Tage-Serie " + c + " · Beste " + b; },
      dDef: "Die Serie zählt Tage in Folge, an denen du das Wort des Tages löst (Deutsch oder Englisch). Nur spielen reicht nicht.",
      dNext: function (h, m) { return "Nächstes Wort des Tages in " + (h ? h + " h " : "") + m + " min"; }, dNow: "Das neue Wort des Tages ist da.", dLoad: "Laden",
      share: "Ergebnis teilen", copied: "Ergebnis kopiert. Ohne Buchstaben, nichts wird verraten.", copyFail: "Kopieren ging nicht.", playEndless: "Endlos weiterspielen",
      shareHead: function (n, l, sc) { return "Fünf · Wort des Tages #" + n + " (" + l + ") " + sc + "/6"; },
      askT: "Erinnere mich auf Discord, bevor meine Serie reißt", askS: "Cinder schreibt dir gegen 21 Uhr, wenn das Wort des Tages dann noch offen ist. Höchstens einmal am Tag, jederzeit abschaltbar.",
      askYes: "Ja, erinnern", askNo: "Nein danke", askOn: "Erinnerung ist an. Ausschalten kannst du sie im Profil unter Einstellungen.", askFail: "Nicht gespeichert. Nochmal versuchen."
    },
    en: {
      mines: "Pixel Mines", grid: "Board 9 by 9", cell: "Cell", row: "row", col: "column", hidden: "hidden", flag: "flag", mine: "mine", near: "mines nearby", empty: "empty",
      resume: "Picking up where you left off.",
      newGame: "New game", flagMode: "Flag mode", flags: "Flags", time: "Time (s)", safe: "The first square is safe.", cleared: "squares clear", limit: "No flags left.",
      help: "<kbd>↑↓←→</kbd> Move · <kbd>Enter</kbd> Reveal<br><kbd>F</kbd> or right-click to place a flag.", helpT: "Tap to reveal. Hold to plant a flag.<br>Tap the cat to start over.", guess: "Guess",
      won: "You won!", lost: "Boom! Again?", stats: function (p, w, b) { return "Wins " + w + " of " + p + (b ? " · best " + b + " s" : ""); },
      newWord: "New word", start: "Guess the 5-letter word", five: "Five letters, please", bad: "Not in word list", loading: "Loading words …", got: "Got it!", was: "The word was ",
      right: "right", other: "wrong place", no: "not in word", enter: "Enter", back: "Delete", lang: "Language", letter: "letter", empty5: "empty",
      score: { loading: "Loading scores …", saving: "Saving …", read: "Scores unavailable.", save: "Save not confirmed.", retry: "Refresh", memory: "This tab only", device: "Sign-in unconfirmed. Saved on this device." },
      fstats: function (p, w, s, b) { return "Played " + p + " · Won " + w + " · Streak " + s + " (best " + b + ")"; },
      dTitle: function (n) { return "Word of the day #" + n; }, endless: "Endless", dBack: function (n, mark) { return "‹ Word of the day #" + n + (mark ? " " + mark : ""); },
      dLoading: "Loading the word of the day …", dOffline: "The word of the day is unavailable right now. Playing endless instead.", dNewDay: "A new day, a new word of the day.",
      dSolved: function (n) { return "Solved in " + n + " of 6 guesses"; }, busy: "Checking …", serverDown: "Not checked. Press Enter again.",
      dStreak: function (c, b) { return "Day streak " + c + " · best " + b; },
      dDef: "The streak counts days in a row on which you solve the word of the day (German or English). Just playing doesn’t count.",
      dNext: function (h, m) { return "Next word of the day in " + (h ? h + " h " : "") + m + " min"; }, dNow: "The new word of the day is here.", dLoad: "Load",
      share: "Share result", copied: "Result copied. No letters, nothing is spoiled.", copyFail: "Couldn’t copy.", playEndless: "Keep playing endless",
      shareHead: function (n, l, sc) { return "Five · Word of the day #" + n + " (" + l + ") " + sc + "/6"; },
      askT: "Remind me on Discord before my streak breaks", askS: "Cinder messages you around 9 pm if the word of the day is still open then. At most once a day, switch it off any time.",
      askYes: "Yes, remind me", askNo: "No thanks", askOn: "Reminder is on. You can switch it off in your profile settings.", askFail: "Not saved. Try again."
    }
  };
  var WORDS = {
    de: ["SONNE", "BLATT", "HONIG", "KATZE", "PIXEL", "WOLKE", "STERN", "BLUME", "LICHT", "NACHT", "STEIN", "WELLE", "BRIEF", "ZWERG", "TRAUM", "MUSIK", "SPIEL", "KREIS", "APFEL", "BIRNE", "LAMPE", "TISCH", "KERZE", "ZEBRA", "FEDER", "INSEL", "KARTE", "FARBE", "REGEN", "WIESE"],
    en: ["PIXEL", "CLOUD", "LIGHT", "NIGHT", "STONE", "BLOCK", "MUSIC", "HEART", "PLANT", "BEACH", "TRAIN", "OCEAN", "CANDY", "SUGAR", "LEMON", "TOWER", "RIVER", "SMILE", "DREAM", "GHOST", "QUEST", "SWORD", "PIANO", "TIGER", "MAGIC", "STORM", "FROST", "GRASS", "BREAD", "HONEY"]
  };

  /* Fünf word lists (public/design/fuenf-words-<lang>.txt): [solutions] = the words to guess, [allowed] = extra valid
     guesses. Loaded once per language, on first use. Offline (fetch fails): the small built-in list, every guess counts. */
  var DICT = {};
  function dict(L) {
    if (!DICT[L]) DICT[L] = fetch("/design/fuenf-words-" + L + ".txt?v=" + ver).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (txt) {
      var sec = "", sol = [], ok = new Set();
      txt.split("\n").forEach(function (line) {
        line = line.trim(); if (!line || line[0] === "#") return;
        if (line[0] === "[") { sec = line; return; }
        line.split(/\s+/).forEach(function (w) { if (w.length !== 5) return; ok.add(w); if (sec === "[solutions]") sol.push(w); });
      });
      if (!sol.length) throw new Error("empty");
      return { sol: sol, ok: ok };
    }).catch(function () { DICT[L] = null; return null; });
    return DICT[L];
  }
  function css() {
    if (document.getElementById("nwebos-games-css")) return;
    var l = document.createElement("link");
    l.id = "nwebos-games-css"; l.rel = "stylesheet"; l.href = "/design/nwebos-games.css?v=" + ver;
    document.head.appendChild(l);
  }
  /* A confirmed run has the current totals for ONE language. The initial read and a
     run can race, so keep the more recent count for each language. Account rows
     live in this page only. The profile uses the same combined DE and EN totals. */
  const fiveStats = {
    rows: new Map(), totals: null, reading: false, saving: 0, error: "",
    queue: Promise.resolve(), render: () => {}
  };
  function updateFiveAccount(games) {
    for (const key of ["five:de", "five:en"]) {
      const row = games[key];
      if (row && row.played >= (fiveStats.rows.get(key)?.played || 0)) fiveStats.rows.set(key, row);
    }
    const s = { played: 0, won: 0, streak: 0, best: 0, dist: [0, 0, 0, 0, 0, 0] };
    for (const row of fiveStats.rows.values()) {
      s.played += row.played;
      s.won += row.won;
      s.streak = Math.max(s.streak, row.streak);
      s.best = Math.max(s.best, row.best_streak);
      s.dist.forEach((v, i) => { s.dist[i] = v + (row.dist?.[i] || 0); });
    }
    fiveStats.totals = s;
    NwebOS.progress?.("fuenf5", s.streak, 5, { account: true });
    const rate = s.played ? Math.round(100 * s.won / s.played) + " %" : "–";
    document.querySelectorAll("[data-p3] [data-five-stat]").forEach(node => {
      const key = node.dataset.fiveStat;
      node.textContent = key === "rate" ? rate : s[key];
    });
    const max = Math.max(1, ...s.dist), best = s.dist.indexOf(max);
    document.querySelectorAll("[data-p3] [data-five-distribution]").forEach(chart => {
      chart.querySelectorAll("i").forEach((bar, i) => {
        bar.textContent = s.dist[i];
        bar.style.setProperty("--w", Math.max(8, Math.round(100 * s.dist[i] / max)) + "%");
        bar.parentElement.classList.toggle("on", i === best);
      });
    });
  }
  async function readFive(ctx) {
    if (fiveStats.reading || fiveStats.error === "memory") return;
    fiveStats.reading = true;
    fiveStats.error = "";
    fiveStats.render();
    try {
      const user = await ctx.session();
      if (!user) {
        if (!ctx.sessionKnown()) throw new Error("session unavailable");
        fiveStats.totals = load(ctx, "stats.guest", {});
        return;
      }
      const r = await fetch("/api/profile/games/five", {
        credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(10000)
      });
      const data = r.ok && await r.json();
      if (!data.games || data.user?.id !== String(user.id)) throw new Error("scores unavailable");
      updateFiveAccount(data.games);
    } catch {
      if (!fiveStats.error) fiveStats.error = "read";
    } finally { fiveStats.reading = false; fiveStats.render(); }
  }

  /* Guest runs can be merged only through the profile's explicit action.
     A slow Discord check must finish before assigning a round to either player. */
  function record(ctx, run, guestAdd) {
    const five = run.game === "five";
    async function save() {
      const user = await ctx.session();
      if (!user) {
        // The shell's store fails silently if the browser blocks storage or
        // fills its quota. Keep later guest runs in the same in-memory total.
        const g = five && fiveStats.error === "memory" ? fiveStats.totals : load(ctx, "stats.guest", {});
        guestAdd(g, run);
        const serialized = JSON.stringify(g);
        ctx.store.set("stats.guest", serialized);
        if (five) {
          fiveStats.totals = g;
          fiveStats.error = ctx.store.get("stats.guest") !== serialized ? "memory" : ctx.sessionKnown() ? "" : "device";
          NwebOS.progress?.("fuenf5", g.streak || 0, 5);
          if (run.won) NwebOS.unlock?.("wordsmith");
          if (g.streak >= 5) NwebOS.unlock?.("fuenf5");
        } else if (run.won) NwebOS.unlock?.("minen");
        return;
      }
      const response = await fetch("/api/profile/games/run", {
        method: "POST", credentials: "same-origin", keepalive: true,
        signal: five ? AbortSignal.timeout(15000) : undefined,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(five ? { ...run, player: String(user.id) } : run)
      });
      if (!response.ok) throw new Error("score not confirmed");
      const result = await response.json();
      if (five) {
        if (!result.stats) throw new Error("missing score");
        updateFiveAccount({ ["five:" + run.variant]: result.stats });
      }
      (result.unlocked || []).forEach(function (id) { NwebOS.unlock?.(id, { account: true }); });
    }
    if (!five) { save().catch(() => {}); return; }
    // Serialize quick rounds even across closing/reopening the game. A POST
    // whose response was lost might already be recorded. Never replay it.
    fiveStats.saving++;
    fiveStats.render();
    fiveStats.queue = fiveStats.queue.then(save).catch(() => {
      fiveStats.error = "save";
    }).finally(() => { fiveStats.saving--; fiveStats.render(); });
  }
  /* ---------------- resume ----------------
     RESUME = { five: [state | null, at], mines: [...] }: `at` is the time of the last move, null = the round ended
     (that empty cell travels too, so a round finished on one device is cleared on the others: the newest `at` wins).
     The hidden parts (the Five word, the mine layout) are scrambled with the per-save number `n`: not secret (the code is
     public), just not readable at a glance in storage or devtools. Nothing here is ever shown; it only rebuilds a board. */
  var RESUME = "nwebos.games.resume";
  function rAll() { try { var o = JSON.parse(localStorage.getItem(RESUME)); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
  function rGet(game) {
    var c = rAll()[game], SC = window.NwebSync && NwebSync.core;
    if (!Array.isArray(c) || c.length !== 2 || typeof c[1] !== "number") return null;
    return c[0] === null || !SC || SC.okGame(game, c[0]) ? c : null;
  }
  /* save (state) or clear (null) one game's round; returns its stamp. Clearing a game with no round writes nothing. */
  function rPut(game, state) {
    var o = rAll(), prev = Array.isArray(o[game]) ? o[game] : null;
    if (state === null && (!prev || prev[0] === null)) return prev ? prev[1] : 0;
    var at = Math.max(Date.now(), prev && typeof prev[1] === "number" ? prev[1] + 1 : 0);
    o[game] = [state, at];
    try { localStorage.setItem(RESUME, JSON.stringify(o)); } catch (e) {}
    if (window.NwebSync) NwebSync.touch("games");   // signed in: debounced upload (5 s); a guest: nothing is sent
    return at;
  }
  function nonce() { return 1 + Math.floor(Math.random() * 2147483646); }
  function mask(n, len) { var out = [], x = n >>> 0 || 1; for (var i = 0; i < len; i++) { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; out.push(x & 255); } return out; }
  function hideWord(w, n) { var k = mask(n, 5), out = ""; for (var i = 0; i < 5; i++) out += ("0" + ((w.charCodeAt(i) ^ k[i]) & 255).toString(16)).slice(-2); return out; }
  function showWord(h, n) { var k = mask(n, 5), out = ""; for (var i = 0; i < 5; i++) out += String.fromCharCode(parseInt(h.substr(i * 2, 2), 16) ^ k[i]); return out; }
  /* run fn when the tab is about to be hidden, before the sync client's own flush (capture on window comes first) */
  function onHide(fn) {
    var h = function () { if (document.visibilityState === "hidden") fn(); };
    addEventListener("visibilitychange", h, true); addEventListener("pagehide", fn, true);
    return function () { removeEventListener("visibilitychange", h, true); removeEventListener("pagehide", fn, true); };
  }

  function load(ctx, name, fb) { try { return JSON.parse(ctx.store.get(name)) || fb; } catch (e) { return fb; } }
  function pad3(n) { return String(Math.max(0, Math.min(999, n))).padStart(3, "0"); }
  function lang(ctx) { return ctx.lang === "en" ? "en" : "de"; }

  /* ---------------- Pixelminen ---------------- */
  // Each number also remains ordinary selectable, readable text in high contrast mode.
  var segments = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"];
  function display(el, n) {
    var text = pad3(n);
    if (!el.firstChild) {
      el.innerHTML = '<span></span><svg aria-hidden="true" viewBox="0 0 46 23" shape-rendering="crispEdges"></svg>';
      for (var i = 0; i < 3; i++) {
        var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("transform", "translate(" + (i * 16) + " 0)");
        el.lastChild.appendChild(path);
      }
    }
    el.firstChild.textContent = text;
    var paths = { a: "M2 0h10v3H2z", b: "M11 3h3v7h-3z", c: "M11 13h3v7h-3z", d: "M2 20h10v3H2z", e: "M0 13h3v7H0z", f: "M0 3h3v7H0z", g: "M2 10h10v3H2z" };
    for (var j = 0; j < 3; j++) {
      var digit = el.lastChild.children[j];
      if (digit.getAttribute("data-digit") === text[j]) continue;
      digit.setAttribute("data-digit", text[j]);
      digit.setAttribute("d", segments[text[j]].split("").map(function (k) { return paths[k]; }).join(""));
    }
  }
  var minesOff = new WeakMap();
  function mines(el, ctx) {
    css();
    var t = S[lang(ctx)], win = ctx.window;
    var cells, dead, won, first, left, secs, tm = 0, run, cur = 0, flagMode = false, savedAt = 0, saveT = 0;
    el.classList.add("g-mines");
    el.innerHTML = '<div class="pm"><div class="mnbar"><div class="mnread"><span class="lcd7" data-m role="img"></span>' + t.flags + '</div>' +
      '<button type="button" class="face" aria-label="' + t.newGame + '" title="' + t.newGame + '"></button>' +
      '<button type="button" class="flagm" aria-pressed="false" aria-label="' + t.flagMode + '" title="' + t.flagMode + '"></button>' +
      '<div class="mnread"><span class="lcd7" data-t></span>' + t.time + '</div></div>' +
      '<div class="mngrid" role="group" aria-label="' + t.grid + '"></div>' +
      '<div class="mninfo"><p class="mnst" role="status"></p><progress aria-hidden="true" max="' + (N * N - M) + '" value="0"></progress></div>' +
      '<p class="mnhelp">' + (matchMedia("(pointer:coarse)").matches ? t.helpT : t.help) + '</p><p class="mnstat"></p></div>';
    var grid = el.querySelector(".mngrid"), face = el.querySelector(".face"), fm = el.querySelector(".flagm"), lm = el.querySelector("[data-m]"), lt = el.querySelector("[data-t]"),
      st = el.querySelector(".mnst"), sl = el.querySelector(".mnstat");
    var nbs = [];
    for (var i = 0; i < N * N; i++) {
      var x = i % N, y = (i / N) | 0, r = [];
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var a = x + dx, b = y + dy; if ((dx || dy) && a >= 0 && b >= 0 && a < N && b < N) r.push(b * N + a); }
      nbs.push(r);
    }
    function showStats() { var s = load(ctx, "stats", {}); sl.textContent = t.stats(s.played || 0, s.won || 0, s.best || 0); }
    function flags() { var n = 0; for (var k = 0; k < cells.length; k++) if (cells[k].flag) n++; return n; }
    function counters() { var m = M - flags(); display(lm, m); lm.setAttribute("aria-label", m + " " + t.flags); display(lt, secs); }
    function status() {
      if (dead || won) return;
      var total = N * N - M;
      st.textContent = flagMode ? t.flagMode : first ? t.safe : (total - left) + " / " + total + " " + t.cleared;
      el.querySelector("progress").value = total - left;
    }
    function label(j) {
      var c = cells[j], s = t.cell + " " + t.row + " " + (((j / N) | 0) + 1) + ", " + t.col + " " + (j % N + 1) + ": ";
      return s + (c.show ? t.mine : c.flag ? t.flag : !c.open ? t.hidden : c.mine ? t.mine : c.n ? c.n + " " + t.near : t.empty);
    }
    function paint(j) {
      var c = cells[j], b = grid.children[j];
      b.className = "c" + (c.open ? " o" : "") + (c.flag ? " f" : "") + (c.show ? " m" : "") + (c.boom ? " boom" : "");
      if (c.open && c.n && !c.mine) { b.textContent = c.n; b.dataset.n = c.n; } else { b.textContent = ""; delete b.dataset.n; }
      b.setAttribute("aria-label", label(j));
    }
    function stop() { clearInterval(tm); tm = 0; }
    function go() { if (!tm && run && !dead && !won && !win.classList.contains("min")) tm = setInterval(function () { secs = Math.min(999, secs + 1); display(lt, secs); }, 1000); }
    function setup() {
      stop(); cells = []; for (var k = 0; k < N * N; k++) cells.push({ mine: false, n: 0, open: false, flag: false, show: false, boom: false });
      dead = won = run = false; first = true; left = N * N - M; secs = 0; cur = 0;
      flagMode = false; fm.disabled = false; fm.setAttribute("aria-pressed", "false");
      grid.innerHTML = ""; for (k = 0; k < N * N; k++) { var b = document.createElement("button"); b.type = "button"; b.className = "c"; b.dataset.i = k; b.tabIndex = k === cur ? 0 : -1; grid.appendChild(b); paint(k); }
      face.className = "face"; counters(); status(); showStats();
    }
    function plant(safe) {
      var p = 0, ban = nbs[safe].concat(safe);
      while (p < M) { var k = Math.floor(Math.random() * N * N); if (cells[k].mine || ban.indexOf(k) > -1) continue; cells[k].mine = true; p++; }
      for (var j = 0; j < cells.length; j++) cells[j].n = nbs[j].filter(function (q) { return cells[q].mine; }).length;
    }
    function finish(good, j) {
      stop(); run = false; dead = !good; won = good;
      clearTimeout(saveT); saveT = 0; savedAt = rPut("mines", null);   // at once: a finished round can never be reopened
      var s = load(ctx, "stats", {}); s.played = (s.played || 0) + 1;
      if (good) { s.won = (s.won || 0) + 1; if (!s.best || secs < s.best) s.best = secs; }
      ctx.store.set("stats", JSON.stringify(s));
      record(ctx, { game: "mines", variant: "9x9", won: good, time_s: good ? secs : null }, function (g, result) {
        g.played = (g.played || 0) + 1;
        if (result.won) { g.won = (g.won || 0) + 1; if (!g.best || result.time_s < g.best) g.best = result.time_s; }
      });
      if (!good) { cells[j].boom = true; cells.forEach(function (c, k) { if (c.mine && !c.flag) { c.show = true; paint(k); } }); paint(j); }
      fm.disabled = true;
      face.className = "face " + (good ? "cool" : "dead"); st.textContent = good ? t.won + " " + secs + " s" : t.lost; showStats();
      if (good) { ctx.sound.tone(660, 0, .12, "square", .08); ctx.sound.tone(880, .12, .12, "square", .08); ctx.sound.tone(1175, .24, .2, "square", .08); }
      else { ctx.sound.tone(110, 0, .35, "sawtooth", .12); }
    }
    function open(i) {
      if (dead || won || cells[i].open || cells[i].flag) return;
      if (first) { first = false; plant(i); run = true; go(); }
      var stack = [i];
      while (stack.length) {
        var j = stack.pop(), c = cells[j];
        if (c.open || c.flag) continue;
        c.open = true; left--; paint(j);
        if (c.mine) { finish(false, j); return; }
        if (!c.n) for (var q = 0; q < nbs[j].length; q++) stack.push(nbs[j][q]);
      }
      ctx.sound.click();
      status(); if (!left) finish(true); else later();
    }
    function flag(i) {
      if (dead || won || cells[i].open) return;
      if (!cells[i].flag && flags() === M) { st.textContent = t.limit; return; }
      cells[i].flag = !cells[i].flag; paint(i); counters(); status(); ctx.sound.click(); later();
    }
    /* ---- resume: the board after a move (debounced), restored when the window opens again ---- */
    function playing() { return run && !first && !dead && !won; }
    function save() {
      clearTimeout(saveT); saveT = 0;
      if (!playing()) return;
      var n = nonce(), k = mask(n, N * N), b = "";
      for (var q = 0; q < N * N; q++) { var c = cells[q]; b += (((c.mine ? 1 : 0) | (c.open ? 2 : 0) | (c.flag ? 4 : 0)) ^ (k[q] & 15)).toString(16); }
      savedAt = rPut("mines", { b: b, n: n, s: secs, v: "9x9" });
    }
    function later() { clearTimeout(saveT); saveT = setTimeout(save, 400); }
    /* rebuild a saved round; false (and nothing changed) when it does not add up. The mines are only placed, never shown. */
    function restore(state) {
      if (!state || typeof state.b !== "string" || state.b.length !== N * N) return false;
      var k = mask(state.n, N * N), next = [], mn = 0, fl = 0, op = 0;
      for (var q = 0; q < N * N; q++) {
        var bits = parseInt(state.b[q], 16) ^ (k[q] & 15);
        if (!(bits >= 0 && bits <= 7) || (bits & 3) === 3 || (bits & 6) === 6) return false;   // an open mine, or a flag on an open cell
        next.push({ mine: !!(bits & 1), n: 0, open: !!(bits & 2), flag: !!(bits & 4), show: false, boom: false });
        mn += bits & 1; op += (bits & 2) >> 1; fl += (bits & 4) >> 2;
      }
      if (mn !== M || fl > M || !op || op >= N * N - M) return false;
      setup();
      cells = next;
      for (q = 0; q < N * N; q++) cells[q].n = nbs[q].filter(function (z) { return cells[z].mine; }).length;
      first = false; run = true; left = N * N - M - op; secs = Math.max(0, Math.min(999, state.s | 0));
      for (q = 0; q < N * N; q++) paint(q);
      counters(); status(); st.textContent = t.resume;
      go();
      return true;
    }
    /* open the saved round of this device, or the one sync just brought in from another device (newest wins) */
    function resume(fromSync) {
      var c = rGet("mines");
      if (!c || c[1] <= savedAt) return;
      if (c[0] && restore(c[0])) savedAt = c[1];
      else if (c[0]) savedAt = rPut("mines", null);                   // damaged: drop it
      else if (fromSync) { savedAt = c[1]; if (playing()) setup(); }    // finished on another device: start over here too
    }
    function selectCell(k) { grid.children[cur].tabIndex = -1; cur = k; grid.children[k].tabIndex = 0; }
    function focusCell(k) { selectCell(k); grid.children[k].focus(); }
    grid.addEventListener("focusin", function (e) { if (e.target.matches(".c")) selectCell(+e.target.dataset.i); });
    grid.addEventListener("click", function (e) { var b = e.target.closest(".c"); if (b) { selectCell(+b.dataset.i); if (flagMode) flag(cur); else open(cur); } });
    grid.addEventListener("selectstart", function (e) { e.preventDefault(); });
    grid.addEventListener("contextmenu", function (e) { var b = e.target.closest(".c"); if (b) { e.preventDefault(); clearTimeout(lpT); if (!lpDone) flag(+b.dataset.i); } });
    /* touch: long-press (450 ms) flags (phone audit A6); the click that follows the long-press is swallowed */
    var lpT = 0, lpDone = false;
    grid.addEventListener("touchstart", function (e) { var b = e.target.closest(".c"); if (!b) return; lpDone = false; clearTimeout(lpT); lpT = setTimeout(function () { lpDone = true; flag(+b.dataset.i); }, 450); }, { passive: true });
    ["touchend", "touchmove", "touchcancel"].forEach(function (ev) { grid.addEventListener(ev, function () { clearTimeout(lpT); }, { passive: true }); });
    grid.addEventListener("click", function (e) { if (lpDone) { lpDone = false; if (e.detail) e.stopImmediatePropagation(); } }, true);
    grid.addEventListener("keydown", function (e) {
      var b = e.target.closest(".c"); if (!b || e.altKey || e.ctrlKey || e.metaKey) return;
      var k = +b.dataset.i, x = k % N, y = (k / N) | 0, d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d) { e.preventDefault(); focusCell(Math.max(0, Math.min(N - 1, y + d[1])) * N + Math.max(0, Math.min(N - 1, x + d[0]))); }
      else if (e.key === "Home") { e.preventDefault(); focusCell(y * N); }
      else if (e.key === "End") { e.preventDefault(); focusCell(y * N + N - 1); }
      else if (e.key === "f" || e.key === "F") { e.preventDefault(); if (!e.repeat) flag(k); }
    });
    grid.addEventListener("pointerdown", function () { if (!dead && !won) face.classList.add("oh"); });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) {
      grid.addEventListener(ev, function () { face.classList.remove("oh"); });
    });
    face.onclick = function () { clearTimeout(saveT); saveT = 0; savedAt = rPut("mines", null); setup(); ctx.sound.click(); };
    fm.onclick = function () { flagMode = !flagMode; fm.setAttribute("aria-pressed", String(flagMode)); status(); };
    var mo = new MutationObserver(function () { if (win.classList.contains("min")) stop(); else go(); });
    mo.observe(win, { attributes: true, attributeFilter: ["class"] });
    var synced = function (e) { if (e.detail && e.detail.ns === "games") resume(true); };
    document.addEventListener("nwebos:sync", synced);
    var unHide = onHide(save);
    minesOff.set(el, function () { save(); unHide(); document.removeEventListener("nwebos:sync", synced); mo.disconnect(); clearTimeout(lpT); stop(); });
    setup();
    resume(false);
  }

  /* ---------------- Fünf ----------------
     Word of the day first (T-101, src/five-daily.js, docs/five-daily.md): one word per Berlin day and language for
     everyone. The page never has the answer: the Worker grades each daily guess and names the word only when the round
     is over. A guest keeps the round and the day streak in this browser (ctx.store "daily", "daily.streak"); signed in,
     both live on the server and a guest's progress joins the account once (POST /api/five/daily/merge).
     After the daily (or "Endless") the endless mode below runs exactly as before. */
  var fiveOff = new WeakMap();
  let pausedFive = null;
  var EPOCH5 = Date.UTC(2026, 11, 18);   // Wort des Tages #1 (src/five-daily.js EPOCH_DATE)
  function berlinDay() {
    var d = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    return { date: d, n: Math.round((Date.parse(d + "T00:00:00Z") - EPOCH5) / 864e5) + 1 };
  }
  function five(el, ctx) {
    css();
    var L = lang(ctx), t = S[L], win = ctx.window, ans, row, col, done, grid, kmark;
    // mode: "daily" | "endless". D = today's daily from the server ({ day, date, next, skew, signed, streak }), R = the rounds.
    var mode = "endless", D = null, R = { de: null, en: null }, today = berlinDay(), busy = false, dGen = 0, tick = 0, pendingResume = null;
    el.classList.add("g-five");
    el.innerHTML = '<div class="fv"><div class="fvtop"><span class="seg2" role="group" aria-label="' + t.lang + '"><button type="button" data-v="de">DE</button><button type="button" data-v="en">EN</button></span>' +
      '<span class="fvcount"></span><button type="button" class="fvnew"></button></div>' +
      '<div class="fvday"><b class="fvdt"></b><button type="button" class="fvback" hidden></button></div>' +
      '<span class="fvmsg" role="status"></span><span class="fvscore" role="status"></span>' +
      '<div class="fvgrid" role="group"></div><div class="kb"></div>' +
      '<div class="fvend" hidden><p class="fvres"></p><p class="fvser"></p><p class="fvdef"></p><p class="fvnext"></p>' +
      '<div class="fvacts"><button type="button" class="xpbtn fvshare"></button><button type="button" class="xpbtn fvplay"></button></div>' +
      '<div class="fvask" hidden><p><b></b><small></small></p><div class="fvacts"><button type="button" class="xpbtn go fvyes"></button><button type="button" class="xpbtn fvno"></button></div></div></div>' +
      '<p class="fvhelp"><i class="lg t"></i><span data-h1></span><i class="lg o"></i><span data-h2></span><i class="lg s"></i><span data-h3></span></p><p class="mnstat" role="status"></p></div>';
    var G = el.querySelector(".fvgrid"), K = el.querySelector(".kb"), msg = el.querySelector(".fvmsg"), sl = el.querySelector(".mnstat");
    var END = el.querySelector(".fvend"), HELP = el.querySelector(".fvhelp"), q = function (s) { return el.querySelector(s); };
    var day = Math.floor(Date.now() / 864e5), words = null, gen = 0, savedAt = 0;   // words: null = loading, false = offline (no check), else { sol, ok }
    function say(s, bad) { msg.textContent = s; msg.classList.toggle("err", !!bad); }
    function markGuess() {
      var current = G.querySelector("[aria-current]");
      if (current) current.removeAttribute("aria-current");
      if (!done) G.children[row].setAttribute("aria-current", "step");
      el.querySelector(".fvcount").textContent = t.guess + " " + Math.min(row + 1, 6) + " / 6";
    }
    function nope(s) { say(s, true); var r = G.children[row]; r.classList.remove("shake"); void r.offsetWidth; r.classList.add("shake"); setTimeout(function () { r.classList.remove("shake"); }, 400); }
    function showStats() {
      if (mode === "daily") { var ds = streakNow(); sl.textContent = t.dStreak(ds.current, ds.best); return; }
      const { totals: s, saving, error } = fiveStats, text = S[L].score;
      if (saving) { sl.textContent = text.saving; return; }
      if (error === "save" || error === "read" || error === "device") {
        sl.textContent = text[error] + " ";
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "xpbtn";
        retry.textContent = text.retry;
        retry.onclick = () => { win.focus({ preventScroll: true }); readFive(ctx); };
        sl.appendChild(retry);
        return;
      }
      sl.textContent = s ? S[L].fstats(s.played || 0, s.won || 0, s.streak || 0, s.best || 0) : text.loading;
      if (error === "memory") sl.append(" · " + text.memory);
    }
    function tile(y, x) { return G.children[y].children[x]; }
    function tlabel(y, x) { var v = grid[y][x]; return S[L].letter + " " + (x + 1) + (v ? ": " + v : ", " + S[L].empty5); }
    /* an empty board and keyboard in the current language (both modes) */
    function board() {
      t = S[L]; row = 0; col = 0; done = false;
      grid = []; for (var y = 0; y < 6; y++) grid.push(["", "", "", "", ""]);
      G.innerHTML = ""; for (y = 0; y < 6; y++) { var r = document.createElement("div"); r.className = "fr"; r.setAttribute("role", "group"); r.setAttribute("aria-label", t.guess + " " + (y + 1)); for (var x = 0; x < 5; x++) { var s = document.createElement("span"); s.className = "ft"; s.setAttribute("role", "img"); r.appendChild(s); } G.appendChild(r); }
      for (y = 0; y < 6; y++) for (x = 0; x < 5; x++) tile(y, x).setAttribute("aria-label", tlabel(y, x));
      var rows = L === "en" ? ["QWERTYUIOP", "ASDFGHJKL", "↵ZXCVBNM⌫"] : (matchMedia("(max-width:700px)").matches ? ["QWERTZUIOP", "ASDFGHJKL", "↵YXCVBNM⌫", "ÄÖÜ"] : ["QWERTZUIOPÜ", "ASDFGHJKLÖÄ", "↵YXCVBNM⌫"])   /* phone: umlauts in their own row, 10 keys a row at most (#124 QA) */;
      K.innerHTML = rows.map(function (r) { return "<div>" + r.split("").map(function (k) { var w = k === "↵" || k === "⌫"; return '<button type="button" data-k="' + k + '"' + (w ? ' class="wide" aria-label="' + (k === "↵" ? t.enter : t.back) + '"' : "") + ">" + k + "</button>"; }).join("") + "</div>"; }).join("");
      kmark = {}; [].forEach.call(el.querySelectorAll("[data-v]"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === L)); b.classList.toggle("on", b.dataset.v === L); });
      G.setAttribute("aria-label", t.start);
      el.querySelector("[data-h1]").textContent = t.right; el.querySelector("[data-h2]").textContent = t.other; el.querySelector("[data-h3]").textContent = t.no;
    }
    function start(next, paused) {
      if (paused) L = paused.lang;
      mode = "endless"; dGen++; busy = false; clearTimeout(tick);
      words = null; var my = ++gen, last = ans;
      board();
      function pick(list) {
        if (!next) return list[(day + (L === "en" ? 3 : 0)) % list.length];
        var i = Math.floor(Math.random() * list.length);
        return list[i] !== last ? list[i] : list[(i + 1) % list.length];
      }
      ans = paused?.answer || pick(WORDS[L]);
      if (paused && paused.words !== null) words = paused.words;
      else dict(L).then(function (d) { if (my !== gen) return; words = d || false; if (d && !row) ans = pick(d.sol);   /* nothing rated yet: the real list decides */ });
      // Resume within this desktop only. Paint guesses without submitting
      // them, playing sounds, or persisting what the player typed.
      if (paused) {
        ({ grid, row, col, done } = paused);
        grid.forEach((letters, y) => {
          letters.forEach((ch, x) => {
            if (!ch) return;
            const cell = tile(y, x);
            cell.textContent = ch;
            cell.classList.add("in");
            cell.setAttribute("aria-label", tlabel(y, x));
          });
          if (y < row || (done && y === row)) grade(y, false);
        });
      }
      say(paused?.message ?? t.start, paused?.bad);
      el.querySelector(".fvscore").textContent = paused?.score ?? t.start;
      markGuess(); chrome(); showStats();
    }
    /* what changes between the two modes: the button labels, the day bar, the end panel in place of the keyboard */
    function chrome() {
      var daily = mode === "daily", n = D ? D.day : today.n, r = R[L] || dLocal()[L];
      q(".fv").classList.toggle("fv-daily", daily);
      q(".fvnew").textContent = daily ? t.endless : t.newWord;
      q(".fvdt").textContent = daily ? t.dTitle(n) : "";
      q(".fvdt").hidden = !daily;
      var back = q(".fvback");
      back.hidden = daily;
      back.textContent = t.dBack(n, r && r.done ? (r.solved ? "✓" : "✗") : "");
      var fin = daily && !!(R[L] && R[L].done);
      var played = fin ? Math.max(1, R[L].guesses.length) : 6;
      q(".fv").style.setProperty("--g-rows", played);
      [].forEach.call(G.children, function (r, y) { r.hidden = y >= played; });
      var had = END.contains(document.activeElement);
      K.hidden = fin; HELP.hidden = fin; END.hidden = !fin;
      if (fin) paintEnd(); else { clearTimeout(tick); if (had) win.focus({ preventScroll: true }); }
    }

    /* ---- the daily ---- */
    function dLocal() {
      var o = load(ctx, "daily", null);
      return o && o.date === today.date ? o : { date: today.date, n: today.n };
    }
    function dSave() {
      var o = dLocal();
      ["de", "en"].forEach(function (l) { if (R[l]) o[l] = Object.assign({}, R[l], { guest: !(D && D.signed) }); });
      ctx.store.set("daily", JSON.stringify(o));
    }
    function setSkip(on) { var o = dLocal(); if (on) o.skip = 1; else delete o.skip; ctx.store.set("daily", JSON.stringify(o)); }
    function localStreak() { var s = load(ctx, "daily.streak", null); return s && typeof s === "object" ? s : null; }
    function streakNow() {
      if (D && D.signed) return D.streak || { current: 0, best: 0, remind: 0 };
      var s = localStreak(), n = D ? D.day : today.n;
      if (!s) return { current: 0, best: 0 };
      return { current: s.last != null && s.last >= n - 1 ? s.cur || 0 : 0, best: s.best || 0 };
    }
    function solveLocal(n) {
      var s = localStreak() || { cur: 0, best: 0, last: null };
      if (s.last === n) return;
      s.cur = s.last === n - 1 ? (s.cur || 0) + 1 : 1; s.last = n; s.best = Math.max(s.best || 0, s.cur);
      ctx.store.set("daily.streak", JSON.stringify(s));
    }
    function paint(y, res, animate) {
      var g = grid[y];
      for (var i = 0; i < 5; i++) {
        var c = tile(y, i);
        c.classList.add(res[i]);
        if (animate) { c.style.animationDelay = i * 90 + "ms"; c.classList.add("flip"); }
        c.setAttribute("aria-label", tlabel(y, i) + ", " + (res[i] === "t" ? t.right : res[i] === "o" ? t.other : t.no));
        var kb = K.querySelector('[data-k="' + g[i] + '"]'), rank = { s: 1, o: 2, t: 3 };
        if (kb && (kmark[g[i]] || 0) < rank[res[i]]) { kmark[g[i]] = rank[res[i]]; kb.classList.remove("o", "s", "t"); kb.classList.add(res[i]); kb.setAttribute("aria-label", g[i] + ", " + (res[i] === "t" ? t.right : res[i] === "o" ? t.other : t.no)); }
      }
    }
    function paintRound() {
      var r = R[L];
      if (!r) return;
      r.guesses.forEach(function (w, y) {
        grid[y] = w.split("");
        grid[y].forEach(function (ch, x) { var cell = tile(y, x); cell.textContent = ch; cell.classList.add("in"); });
        paint(y, r.marks[y].split(""), false);
      });
      done = !!r.done; row = done ? r.guesses.length - 1 : r.guesses.length; col = 0;
    }
    function startDaily(note) {
      mode = "daily"; gen++; busy = false;
      var my = ++dGen;
      today = berlinDay();
      if (D && D.day !== today.n) D = null;
      board(); ans = null; words = null;
      dict(L).then(function (d) { if (my === dGen) words = d || false; });   // a word that is not listed is refused here, without a request
      if (D) paintRound();
      say(note || (D ? (R[L] && R[L].guesses.length && !R[L].done ? t.resume : t.start) : t.dLoading));
      el.querySelector(".fvscore").textContent = t.start;
      markGuess(); chrome(); showStats();
      if (!D) fetchDaily(my, note);
    }
    function fetchDaily(my, note) {
      busy = true;
      var asked = Date.now();
      fetch("/api/five/daily", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(10000) })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error(r.status)); })
        .then(function (j) {
          if (!j || !j.day) throw new Error("no day");
          D = { day: j.day, date: j.date, next: j.next, skew: (j.now || asked) - asked, signed: !!j.signed, streak: j.streak || null };
          var local = load(ctx, "daily", null);
          if (!local || local.n !== j.day) local = { date: j.date, n: j.day };
          if (D.signed) {
            R = { de: j.state && j.state.de || null, en: j.state && j.state.en || null };
            merge(local);
          } else R = { de: local.de || null, en: local.en || null };
          dSave();
          if (my !== dGen || mode !== "daily") return;
          busy = false;
          board(); paintRound();
          say(note || (R[L] && R[L].guesses.length && !R[L].done ? t.resume : t.start));
          markGuess(); chrome(); showStats();
        })
        .catch(function () {
          if (my !== dGen || mode !== "daily") return;
          busy = false;
          start(false, resumeNote(pendingResume)); pendingResume = null;
          say(t.dOffline);
        });
    }
    /* a guest who signs in: today's rounds and the local streak join the account once, then the local copies go */
    function merge(local) {
      var todayRounds = {}, any = false, s = localStreak();
      ["de", "en"].forEach(function (l) { if (local[l] && local[l].guest && local[l].guesses && local[l].guesses.length) { todayRounds[l] = local[l].guesses; any = true; } });
      if (!any && !s) return;
      fetch("/api/five/daily/merge", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ streak: s ? { current: s.cur, best: s.best, last: s.last } : null, today: todayRounds, lang: L }), signal: AbortSignal.timeout(10000) })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error(r.status)); })
        .then(function (j) {
          ctx.store.set("daily.streak", null);
          if (j.state) R = { de: j.state.de || null, en: j.state.en || null };
          if (j.streak && D) D.streak = j.streak;
          dSave();
          (j.unlocked || []).forEach(function (id) { NwebOS.unlock?.(id, { account: true }); });
          if (mode === "daily" && !busy) { var n = dGen; board(); paintRound(); markGuess(); chrome(); showStats(); dGen = n; }
        }).catch(function () {});
    }
    function submitDaily() {
      if (done || busy) return;
      if (col < 5) return nope(t.five);
      if (!D) { say(t.dLoading); return; }
      var g = grid[row].join("");
      if (words && !words.ok.has(g)) return nope(t.bad);   // not a word: the row stays, nothing is used up
      busy = true; say(t.busy);
      var r = R[L] || { guesses: [] }, my = dGen, at = row;
      var body = { lang: L, day: D.day, guess: g };
      if (!D.signed) body.prior = r.guesses;
      fetch("/api/five/daily/guess", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (j) { return { s: res.status, j: j }; }); })
        .then(function (x) {
          if (my !== dGen) return;
          busy = false;
          if (x.s === 422) return nope(t.bad);
          if (x.s === 409 && x.j.error === "day") { D = null; return startDaily(t.dNewDay); }
          if (x.s === 409 && x.j.state) { R[L] = x.j.state; if (x.j.streak) D.streak = x.j.streak; dSave(); return startDaily(); }
          if (x.s !== 200 || !x.j.state || !x.j.mark) throw new Error(x.s);
          R[L] = x.j.state;
          if (x.j.streak) D.streak = x.j.streak;
          say("");
          var res = x.j.mark.split("");
          paint(at, res, true);
          if (x.j.state.done) return endDaily(x.j);
          row++; col = 0; dSave();
          el.querySelector(".fvscore").textContent = g + " · " + res.filter(function (c) { return c === "t"; }).length + " " + t.right + " · " + res.filter(function (c) { return c === "o"; }).length + " " + t.other;
          markGuess();
        })
        .catch(function () { if (my !== dGen) return; busy = false; say(t.serverDown, true); });
    }
    function endDaily(j) {
      var r = R[L];
      done = true;
      if (r.solved && !D.signed) { solveLocal(D.day); NwebOS.unlock?.("wordsmith"); }
      (j.unlocked || []).forEach(function (id) { NwebOS.unlock?.(id, { account: true }); });
      dSave(); markGuess();
      say(r.solved ? t.got : t.was + r.answer);
      if (r.solved) { ctx.sound.tone(660, 0, .12, "square", .08); ctx.sound.tone(880, .12, .12, "square", .08); ctx.sound.tone(1175, .24, .2, "square", .08); }
      chrome(); showStats();
    }
    function paintEnd() {
      var r = R[L], s = streakNow();
      q(".fvres").textContent = r.solved ? t.dSolved(r.guesses.length) : t.was + r.answer;
      q(".fvser").textContent = t.dStreak(s.current, s.best);
      q(".fvdef").textContent = t.dDef;
      q(".fvshare").textContent = t.share; q(".fvplay").textContent = t.playEndless;
      var ask = q(".fvask");
      if (D && D.signed && s.current >= 3 && !s.remind && ctx.store.get("daily.ask") !== "no" && !ask.dataset.done) {
        ask.hidden = false;
        q(".fvask b").textContent = t.askT; q(".fvask small").textContent = t.askS;
        q(".fvyes").textContent = t.askYes; q(".fvno").textContent = t.askNo;
        q(".fvask .fvacts").hidden = false;
      } else if (!ask.dataset.done) ask.hidden = true;
      countdown();
    }
    function countdown() {
      clearTimeout(tick); tick = 0;
      var nx = q(".fvnext");
      if (!D || END.hidden) return;
      var left = D.next - (Date.now() + D.skew);
      if (left <= 0) {
        nx.textContent = t.dNow + " ";
        var b = document.createElement("button"); b.type = "button"; b.className = "xpbtn fvreload"; b.textContent = t.dLoad;
        nx.appendChild(b);
        return;
      }
      var mins = Math.ceil(left / 6e4);
      nx.textContent = t.dNext(Math.floor(mins / 60), mins % 60);
      tick = setTimeout(countdown, (left % 6e4) || 6e4);   // once a minute while the end panel shows, nothing else
    }
    function shareText() {
      var r = R[L], lines = r.marks.map(function (m) { return m.replace(/t/g, "🟩").replace(/o/g, "🟨").replace(/s/g, "⬛"); });
      return t.shareHead(D.day, L.toUpperCase(), r.solved ? r.guesses.length : "X") + "\n" + lines.join("\n") + "\nhttps://nwebnotfound.dev" + (L === "en" ? "/en" : "") + "/five";
    }
    END.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.classList.contains("fvshare")) {
        var text = shareText();
        if (navigator.share && matchMedia("(pointer: coarse)").matches) { navigator.share({ text: text }).catch(function () {}); return; }
        (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error("no clipboard")))
          .then(function () { say(t.copied); }, function () { say(t.copyFail, true); });
      } else if (b.classList.contains("fvplay")) { leaveDaily(); }
      else if (b.classList.contains("fvreload")) { D = null; startDaily(); }
      else if (b.classList.contains("fvno")) { ctx.store.set("daily.ask", "no"); q(".fvask").hidden = true; win.focus({ preventScroll: true }); }
      else if (b.classList.contains("fvyes")) {
        b.disabled = true;
        fetch("/api/five/remind", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ on: true, lang: L }), signal: AbortSignal.timeout(10000) })
          .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
          .then(function (j) {
            if (D && D.streak) D.streak.remind = j.remind;
            var ask = q(".fvask"); ask.dataset.done = "1"; q(".fvask .fvacts").hidden = true;
            q(".fvask small").textContent = t.askOn;
          })
          .catch(function () { b.disabled = false; q(".fvask small").textContent = t.askFail; });
      }
    });
    /* daily -> endless: remembered for today, so the next open starts in endless. An endless round saved earlier resumes. */
    function leaveDaily() {
      setSkip(true);
      var c = rGet("five"), p = c && c[0] ? fromSave(c) : null;
      if (p) start(false, resumeNote(p)); else if (pendingResume) start(false, resumeNote(pendingResume)); else start(true);
      pendingResume = null;
      win.focus({ preventScroll: true });
    }

    function key(k) {
      if (done || (busy && mode === "daily")) return;
      if (k === "⌫" || k === "BACKSPACE") { if (col) { if (msg.classList.contains("err")) say(""); col--; grid[row][col] = ""; var b = tile(row, col); b.textContent = ""; b.classList.remove("in"); b.setAttribute("aria-label", tlabel(row, col)); } return; }
      if (k === "↵" || k === "ENTER") return mode === "daily" ? submitDaily() : submit();
      if ((L === "de" ? /^[A-ZÄÖÜ]$/ : /^[A-Z]$/).test(k) && col < 5) { if (msg.classList.contains("err")) say(""); grid[row][col] = k; var c = tile(row, col); c.textContent = k; c.classList.add("in"); c.setAttribute("aria-label", tlabel(row, col)); col++; ctx.sound.click(); }
    }
    function end(good) {
      done = true; markGuess();
      savedAt = rPut("five", null);   // before the score is sent: a finished round is never resumed or counted again
      record(ctx, { game: "five", variant: L, won: good, guesses: good ? row + 1 : null }, function (g, result) {
        g.played = (g.played || 0) + 1;
        if (result.won) {
          g.won = (g.won || 0) + 1; g.streak = (g.streak || 0) + 1;
          if (g.streak > (g.best || 0)) g.best = g.streak;
          g.dist = (g.dist || [0, 0, 0, 0, 0, 0]).slice(0, 6);
          var i = result.guesses - 1; g.dist[i] = (g.dist[i] || 0) + 1;
        } else g.streak = 0;
        g.variant = result.variant;
      });
      say(good ? t.got : t.was + ans);
      if (good) { ctx.sound.tone(660, 0, .12, "square", .08); ctx.sound.tone(880, .12, .12, "square", .08); ctx.sound.tone(1175, .24, .2, "square", .08); }
    }
    function submit() {
      if (done) return;
      if (col < 5) return nope(t.five);
      if (words === null) { say(t.loading); var my = gen; dict(L).then(function () { if (my === gen && !done) submit(); }); return; }   // first Enter before the list arrived
      var g = grid[row];
      if (words && !words.ok.has(g.join(""))) return nope(t.bad);   // not a word: the row stays, nothing is used up
      say("");
      const res = grade(row, true);
      if (res.every(function (x) { return x === "t"; })) return end(true);
      row++; col = 0;
      if (row === 6) return end(false);
      saveRound();
      var right = res.filter(function (x) { return x === "t"; }).length;
      var misplaced = res.filter(function (x) { return x === "o"; }).length;
      el.querySelector(".fvscore").textContent = g.join("") + " · " + right + " " + t.right + " · " + misplaced + " " + t.other;
      markGuess();
    }
    function grade(y, animate) {
      var g = grid[y], i, a = ans.split(""), res = ["s", "s", "s", "s", "s"];
      for (i = 0; i < 5; i++) if (g[i] === a[i]) { res[i] = "t"; a[i] = null; }
      for (i = 0; i < 5; i++) if (res[i] !== "t") { var j = a.indexOf(g[i]); if (j > -1) { res[i] = "o"; a[j] = null; } }
      paint(y, res, animate);
      return res;
    }
    /* ---- resume: the submitted guesses of an unfinished round (typed letters stay in this tab only) ---- */
    function saveRound() {
      var n = nonce();
      savedAt = rPut("five", { g: grid.slice(0, row).map(function (r) { return r.join(""); }), n: n, v: L, w: hideWord(ans, n) });
    }
    /* a saved round as start()'s `paused` object, or null when it does not add up */
    function fromSave(c) {
      var s5 = c && c[0];
      if (!s5) return null;
      var word = showWord(s5.w, s5.n), ok = s5.v === "de" ? /^[A-ZÄÖÜ]{5}$/ : /^[A-Z]{5}$/;
      if (!ok.test(word) || s5.g.indexOf(word) > -1) return null;   // a solved round is finished, never resumed
      var rows = s5.g.map(function (w) { return w.split(""); });
      while (rows.length < 6) rows.push(["", "", "", "", ""]);
      return { day: day, lang: s5.v, answer: word, words: null, row: s5.g.length, col: 0, done: false, grid: rows, at: c[1] };
    }
    function resumeNote(p) { if (p && !p.done && p.row > 0) { p.message = S[p.lang].resume; p.bad = false; } return p; }

    function onkey(e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || e.target.closest("input,textarea,select,[contenteditable],.wm")) return;
      var k = e.key.toUpperCase(), onBtn = e.target.closest("button");
      // A focused button keeps its own Enter/Space. Exception: letters typed in the current row make Enter the
      // word's, even on a title-bar button, so a typed word never un-maximises or closes the window. With an
      // empty row (or a finished game) a keyboard user's Enter still presses Close or Maximise; Space always does.
      var typing = !done && col > 0 && onBtn && onBtn.closest(".wt");
      if ((k === "ENTER" || e.key === " ") && onBtn && !(typing && k === "ENTER")) return;
      if (/^[A-ZÄÖÜ]$/.test(k) || k === "ENTER" || k === "BACKSPACE") { e.preventDefault(); key(k); }
    }
    K.addEventListener("click", function (e) { var b = e.target.closest("[data-k]"); if (b) { key(b.dataset.k); win.focus({ preventScroll: true }); } });
    win.addEventListener("keydown", onkey);
    el.querySelector(".seg2").onclick = function (e) {
      var b = e.target.closest("button");
      if (b && b.dataset.v !== L) { L = b.dataset.v; if (mode === "daily") startDaily(); else start(); }
      win.focus({ preventScroll: true });
    };
    // In the daily, the button leaves it for endless; in endless it is a new random word (typing + Enter work right away).
    el.querySelector(".fvnew").onclick = function () { if (mode === "daily") leaveDaily(); else start(true); win.focus({ preventScroll: true }); };
    el.querySelector(".fvback").onclick = function () { setSkip(false); startDaily(); win.focus({ preventScroll: true }); };
    // New word or the other language abandons the saved endless round (capture: before those buttons' own handlers run).
    el.addEventListener("click", function (e) {
      if (mode !== "endless") return;
      var b = e.target.closest && e.target.closest(".fvnew, .seg2 [data-v]");
      if (b && (b.classList.contains("fvnew") || b.dataset.v !== L)) savedAt = rPut("five", null);
    }, true);
    // Another device moved on (sync): a newer saved round replaces this one; a round finished there ends here too.
    const synced = (e) => {
      if (!e.detail || e.detail.ns !== "games") return;
      const c = rGet("five");
      if (!c || c[1] <= savedAt) return;
      savedAt = c[1];
      if (mode !== "endless") return;   // the daily is not a synced round; the endless one resumes when the player gets there
      const p = fromSave(c);
      if (p) start(false, resumeNote(p));
      else if (!c[0] && !done && row > 0) start(false);
    };
    document.addEventListener("nwebos:sync", synced);
    const recovered = () => readFive(ctx);
    document.addEventListener("nwebos:session-recovered", recovered);
    const reminded = (e) => { if (D && D.streak && e.detail) D.streak.remind = e.detail.remind; };
    document.addEventListener("nwebos:five-remind", reminded);
    fiveOff.set(el, function () {
      document.removeEventListener("nwebos:session-recovered", recovered);
      document.removeEventListener("nwebos:sync", synced);
      document.removeEventListener("nwebos:five-remind", reminded);
      clearTimeout(tick);
      gen++; dGen++; // Ignore a word list or a daily answer arriving after close.
      pausedFive = mode === "daily" ? { daily: true, date: today.date, lang: L } : {
        day, lang: L, answer: ans, words, row, col, done, grid: grid.map(letters => letters.slice()),
        message: words === null ? t.start : msg.textContent, bad: msg.classList.contains("err"),
        score: el.querySelector(".fvscore").textContent, at: Date.now()
      };
      win.removeEventListener("keydown", onkey);
      if (fiveStats.render === showStats) fiveStats.render = () => {};
    });
    fiveStats.render = showStats;
    // This tab's paused round (it keeps typed letters and a finished board) unless a newer save exists, e.g. from another device.
    const paused = pausedFive; pausedFive = null;
    const saved = rGet("five"), here = paused && !paused.daily && paused.day === day ? paused : null;
    let resumeFrom = here;
    if (saved && saved[0] && (!here || saved[1] > (here.at || 0))) resumeFrom = fromSave(saved) || here;
    if (saved) savedAt = saved[1];
    if (saved && saved[0] && resumeFrom === here && !fromSave(saved)) savedAt = rPut("five", null);   // damaged: drop it
    // The daily comes first, unless today's daily in this language is finished or was skipped, or this tab was in
    // endless a moment ago. No request at all in those cases.
    const local = dLocal(), lr = local[paused && paused.daily ? paused.lang : L];
    if (paused && paused.daily && paused.date === today.date) L = paused.lang;
    const goDaily = !(here && paused && paused.day === day) && !local.skip && !(lr && lr.done);
    if (goDaily) { pendingResume = resumeFrom; startDaily(); }
    else start(false, resumeNote(resumeFrom));
    readFive(ctx);
  }

  NwebOS.register("mines", { mount: mines, unmount: function (el) { var f = minesOff.get(el); if (f) f(); } });
  NwebOS.register("five", { mount: five, unmount: function (el) { var f = fiveOff.get(el); if (f) f(); } });
})();

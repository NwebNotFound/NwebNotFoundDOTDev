/* NwebOS window manager (markup: src/nwebos.js, mockup: mockups/nwebos). Vanilla JS, no libraries.
   - Real paths: every app has its own address (/chirp, /about, …; /en/… in English). Opening or
     focusing a window pushes it, closing replaces it, Back/Forward open and focus the matching window.
   - Boot only on the first visit to the desktop (a direct app visit and reduced motion skip it); login on the
     first visit and after "Abmelden". Open windows and their positions are kept in localStorage.
   - Sounds: synthesised with WebAudio after the first gesture, mute toggle in the tray.
   - Performance (#100 budget): no canvas, no rAF loop, no scroll/resize listeners; motion is CSS
     transform/opacity; one clock update per minute. Only the active Chirp window polls for releases. */
(function () {
  "use strict";
  var R = document.documentElement;
  R.classList.remove("no-js"); R.classList.add("js");
  var L = {}; try { L = JSON.parse(document.getElementById("os-l").textContent); } catch (e) {}
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return [].slice.call((el || document).querySelectorAll(s)); };
  var RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* phone audit A8: /auth/discord/logout (GET) lands on /?logout=1; read it now, before restored windows rewrite the address */
  var askLogout = /[?&]logout=1(&|$)/.test(location.search);
  if (askLogout) history.replaceState(history.state, "", location.pathname + location.search.replace(/[?&]logout=1/, "").replace(/^&/, "?") + location.hash);
  /* Edition patches (nwebos-mc mockup, Decisions 1-8): each acts only when its attribute is on the page. OSS = <html data-os-store="..."> */
  var OSS = document.documentElement.dataset.osStore || "", PFX = (OSS || "nwebos") + ".";
  var OSNAV = document.documentElement.dataset.osNav === "page";   /* edition: links load pages, no fetched windows */
  try { var rmSet = localStorage.getItem(PFX + "rm"); if (rmSet === "1") RM = true; else if (rmSet === "0") RM = false; if (RM) document.documentElement.classList.add("rm"); } catch (e) {}
  var PHONE = function () { return matchMedia("(max-width:700px)").matches; };
  /* T-76: a phone on its side shows the same dock as a 48px bar (main edition only: it has the Windows slot) */
  var LANDQ = "(min-width:701px) and (max-width:1024px) and (max-height:500px) and (orientation:landscape) and (pointer:coarse)";
  var DOCK = function () { return PHONE() || (!!document.querySelector("[data-wins]") && matchMedia(LANDQ).matches); };
  /* With data-os-store the boot/login "seen" flag lives in the shared nnf_os cookie on .nwebnotfound.dev (1 = seen), so it
     plays once across main and mc; everything else stays under the host's own prefix. Without the attribute: unchanged. */
  var seenCookie = function () { return /(?:^|;\s*)nnf_os=1(?:;|$)/.test(document.cookie); };
  var setSeenCookie = function () { try { document.cookie = "nnf_os=1; Path=/; Max-Age=31536000; SameSite=Lax" + (location.protocol === "https:" ? "; Secure" : "") + (/(^|\.)nwebnotfound\.dev$/.test(location.hostname) ? "; Domain=.nwebnotfound.dev" : ""); } catch (e) {} };
  var store = {
    get: function (k) { if (OSS && k === "booted" && seenCookie()) return "1"; try { return localStorage.getItem(PFX + k); } catch (e) { return null; } },
    set: function (k, v) { if (OSS && k === "booted" && v != null) setSeenCookie(); try { if (v == null) localStorage.removeItem(PFX + k); else localStorage.setItem(PFX + k, v); } catch (e) {} }
  };
  var lang = L.lang === "en" ? "en" : "de";
  var desk = $("#desk"), wins = $("#wins"), tb = $("#tbtns"), sm = $("#startm"), sb = $("#startb");
  var APPS = {}; $$("#apps .app").forEach(function (s) { APPS[s.dataset.app] = s; });
  var DEF = { about: [150, 40], portfolio: [330, 70], chirp: [680, 24], dlg: [480, 220] };
  var ROUTES = {}; (L.routes || []).forEach(function (r) { ROUTES[r[0]] = r[1]; });
  var bare = function (pathname) { var p = pathname.replace(/^\/(de|en)(?=\/|$)/, "") || "/"; return p.replace(/\/$/, "") || "/"; };
  /* an address the shell can open as a window (the server renders it): no assets, APIs, auth or the old editor */
  var osPath = function (u) { var p = bare(u.pathname); return u.origin === location.origin && !/\.[a-z0-9]{2,5}$/i.test(p) && !/^\/(api|auth|design|mc|vendor|bundle|downloads|content-assets|mc-icon|mc-head|mc-skin|u)(\/|$)/.test(p) && !/\/feed\.xml$/.test(p); };
  var open = new Map(), z = 10, seq = 0, me = null, keepDesktop = false;
  /* App modules (docs/nwebos-modules.md): NwebOS.register(key, { mount(content, ctx), unmount?(content) }).
     A section with data-module loads that script on the first open; the window is mounted once it registered. */
  var MODS = {}, loading = {}, waiting = {};
  window.NwebOS = { register: function (key, mod) { MODS[key] = mod; (waiting[key] || []).forEach(function (f) { f(); }); delete waiting[key]; } };

  if (L.awards && window.initNwebAchievements) window.initNwebAchievements(window.NwebOS, L);

  /* ---------- phone audit A3: one bottom sheet for dialogs, confirms and the quick menu; A4: toasts ---------- */
  var sheetOpener = null;
  var sheetKeys = null;
  function closeSheet() { if (sheetKeys) { document.removeEventListener("keydown", sheetKeys, true); sheetKeys = null; } $$(".shbd,.shx").forEach(function (e) { e.remove(); }); if (sheetOpener && sheetOpener.focus) { try { sheetOpener.focus({ preventScroll: true }); } catch (e) {} } sheetOpener = null; }
  /* opts: { html, cls, label } ; [data-x] buttons close it; returns the sheet element */
  function sheet(opts) {
    $$(".shbd,.shx").forEach(function (e) { e.remove(); });
    sheetOpener = document.activeElement;
    var bd = document.createElement("div"); bd.className = "shbd"; bd.addEventListener("click", closeSheet);
    var s = document.createElement("section"); s.className = "shx " + (opts.cls || ""); s.setAttribute("role", "dialog"); s.setAttribute("aria-modal", "true"); if (opts.label) s.setAttribute("aria-label", opts.label);
    s.innerHTML = '<i class="grab" aria-hidden="true"></i>' + opts.html;
    document.body.append(bd, s);
    s.addEventListener("click", function (e) { if (e.target.closest("[data-x]")) closeSheet(); });
    /* Esc and Tab while the sheet is open, wherever focus is (a click on its text drops focus to <body>): one
       document listener in the capture phase, so the page's own Esc never closes the window behind (#123 review) */
    s.tabIndex = -1;
    if (sheetKeys) document.removeEventListener("keydown", sheetKeys, true);
    sheetKeys = function (e) {
      // A file review requested before the sheet opened may now be on top.
      if ((e.key === "Escape" || e.key === "Tab") && $("dialog[open]")) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSheet(); return; }
      if (e.key !== "Tab") return;
      var f = $$("button,a[href],input,select,textarea", s).filter(function (x) { return !x.disabled && x.offsetParent && (x.type!=="radio" || x.checked); }); if (!f.length) { e.preventDefault(); s.focus(); return; }
      var a = f[0], z = f[f.length - 1], cur = document.activeElement;
      if (!s.contains(cur)) { e.preventDefault(); (e.shiftKey ? z : a).focus(); return; }   /* focus had left: back inside */
      if (e.shiftKey && cur === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && cur === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener("keydown", sheetKeys, true);
    /* swipe down on the grab area closes it */
    var y0 = null; s.addEventListener("touchstart", function (e) { y0 = s.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    s.addEventListener("touchend", function (e) { if (y0 !== null && e.changedTouches[0].clientY - y0 > 70) closeSheet(); y0 = null; }, { passive: true });
    var f0 = $("button,a[href]", s); if (f0) f0.focus({ preventScroll: true });
    return s;
  }
  var toastT = 0;
  /* kind: "" | "ok" | "err"; act: { label, href } optional */
  function toast(kind, text, sub, act) {
    $$(".toast").forEach(function (e) { e.remove(); }); clearTimeout(toastT);
    var t = document.createElement("div"); t.className = "toast " + (kind || ""); t.setAttribute("role", kind === "err" ? "alert" : "status");
    var dot = document.createElement("i"); dot.className = "dot"; dot.setAttribute("aria-hidden", "true"); dot.textContent = kind === "ok" ? "✓" : kind === "err" ? "!" : "i";
    var sp = document.createElement("span"); sp.textContent = text; if (sub) { var sm2 = document.createElement("small"); sm2.textContent = sub; sp.appendChild(sm2); }
    t.append(dot, sp);
    if (act) { var a = document.createElement("a"); a.className = "xpbtn discord"; a.href = act.href; a.textContent = act.label; t.appendChild(a); }
    document.body.appendChild(t);
    toastT = setTimeout(function () { t.remove(); }, kind === "err" ? 7000 : 4000);
    return t;
  }
  var escH = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  /* a confirm as a sheet: resolves true on the confirm button (danger = red) */
  function ask(o) {
    return new Promise(function (done) {
      var s = sheet({ cls: "ask", label: o.title, html: '<div class="hero">' + (o.icon || icon16("notfound") || "") + "<h2>" + escH(o.title) + "</h2><p>" + escH(o.text) + '</p></div><div class="acts' + (o.stack ? "" : " two") + '">' +
        (o.stack ? '<button type="button" class="xpbtn ' + (o.danger ? "danger" : "go") + '" data-yes>' + escH(o.yes) + '</button><button type="button" class="xpbtn" data-x>' + escH(o.no) + "</button>"
          : '<button type="button" class="xpbtn" data-x>' + escH(o.no) + '</button><button type="button" class="xpbtn ' + (o.danger ? "danger" : "go") + '" data-yes>' + escH(o.yes) + "</button>") + "</div>" });
      var hero = $(".hero svg", s); if (hero) { hero.setAttribute("width", "56"); hero.setAttribute("height", "56"); }
      var answered = false;
      $("[data-yes]", s).addEventListener("click", function () { answered = true; closeSheet(); done(true); });
      var obs = new MutationObserver(function () { if (!s.isConnected) { obs.disconnect(); if (!answered) done(false); } }); obs.observe(document.body, { childList: true });
    });
  }
  window.NwebOS.sheet = sheet; window.NwebOS.closeSheet = closeSheet; window.NwebOS.toast = toast; window.NwebOS.ask = ask;

  /* ---------- profile v3: settings (theme day/night/auto, sound, boot, reduced motion) ----------
     localStorage stays the source for guests; signed in, the server row wins on load and every change writes both. */
  function prefsNow() {
    var t = null; try { t = localStorage.getItem("summer-theme"); } catch (e) {}
    return { theme: t === "summer-night" ? "night" : t === "summer-day" ? "day" : "auto", sound: !muted, boot: store.get("noboot") !== "1", reduced_motion: document.documentElement.classList.contains("rm") };
  }
  function applyPrefs(pr, save) {
    if (!pr) return;
    if (pr.theme === "day" || pr.theme === "night" || pr.theme === "auto") {
      var v = pr.theme === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "summer-night" : "summer-day") : "summer-" + pr.theme;
      R.dataset.theme = v; try { if (pr.theme === "auto") localStorage.removeItem("summer-theme"); else localStorage.setItem("summer-theme", v); } catch (e) {}
      if (typeof syncTheme === "function") syncTheme();
    }
    if (pr.sound != null) setMute(!(pr.sound === true || pr.sound === 1));
    if (pr.boot != null) store.set("noboot", pr.boot === false || pr.boot === 0 ? "1" : null);
    if (pr.reduced_motion != null) { var on = pr.reduced_motion === true || pr.reduced_motion === 1; document.documentElement.classList.toggle("rm", on); try { localStorage.setItem(PFX + "rm", on ? "1" : "0"); } catch (e) {} }
    if (save) savePref(pr);
  }
  /* signed in: a changed setting goes to the account (taskbar toggles, quick sheet, profile); guests keep it local */
  function savePref(pr) {
    if (me) fetch("/api/profile/prefs", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(pr) }).catch(function () {});
  }
  window.NwebOS.prefs = prefsNow; window.NwebOS.setPref = function (pr) { applyPrefs(pr, true); };
  /* Sign-in on a device: what the account has not stored yet (a null field, or no row at all) is filled from this device's
     explicit choices; where the account has a value it wins, as before. Language is the cookie nnf_lang (set by an explicit
     visit to /de or /en): a device that switched language since it last agreed with the account uploads it, any other
     device adopts the account's language for its next visit (no redirect, no reload). No request unless something is uploaded. */
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest && e.target.closest("a[hreflang], [data-p3-lang]");
    var c = a && (a.getAttribute("hreflang") || a.getAttribute("data-p3-lang"));
    if (c === "de" || c === "en") store.set("langpick", c);
  }, true);
  function cookieLang() { var m = /(?:^|;\s*)nnf_lang=(de|en)(?:;|$)/.exec(document.cookie); return m ? m[1] : null; }
  function syncPrefs(pr) {
    pr = pr || {};
    var up = {}, theme = null, rmv = null;
    try { theme = localStorage.getItem("summer-theme"); rmv = localStorage.getItem(PFX + "rm"); } catch (e) {}
    if (pr.theme == null && (theme === "summer-night" || theme === "summer-day")) up.theme = theme === "summer-night" ? "night" : "day";
    if (pr.sound == null && store.get("mute") === "1") up.sound = false;
    if (pr.boot == null && store.get("noboot") === "1") up.boot = false;
    if (pr.reduced_motion == null && (rmv === "1" || rmv === "0")) up.reduced_motion = rmv === "1";
    /* Only a language picked on this device (a Deutsch/English switch) counts as its own choice. Opening an /en or /de
       address, e.g. a shared link, sets the cookie too, but must not change the account's language for every device. */
    var here = cookieLang(), mark = store.get("synclang"), own = here && store.get("langpick") === here ? here : null;
    if (pr.lang == null) { if (own) up.lang = own; }
    else if (here === pr.lang) { if (mark !== pr.lang) store.set("synclang", pr.lang); }
    else if (own && mark === pr.lang) up.lang = own;
    else if (!own) { try { document.cookie = "nnf_lang=" + pr.lang + "; Path=/; Max-Age=31536000; SameSite=Lax" + (location.protocol === "https:" ? "; Secure" : ""); } catch (e) {} store.set("synclang", pr.lang); }
    if (up.lang) store.set("synclang", up.lang);
    if (Object.keys(up).length) savePref(up);
  }
  /* The first check after loading (or a different account): prefs above, then the cross-device rows (nwebos-sync.js). They arrive with
     /api/me?sync=1, so no extra request; only an account change in a running tab asks once more. */
  function syncAccount(data) {
    syncPrefs(me.prefs);
    if (!window.NwebSync) return;
    if (data) { NwebSync.session(me, data); return; }
    var uid = String(me.id);
    fetch("/api/me?sync=1", { credentials: "include", cache: "no-store", referrerPolicy: "no-referrer" }).then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.user && String(j.user.id) === uid && j.sync) NwebSync.session(j.user, j.sync); }).catch(function () {});
  }

  /* RSS links (a[data-sub]) open one subscribe sheet.
     iOS has no RSS handler, so copying the URL is the first and biggest action. */
  var RSSI = '<svg viewBox="0 0 16 16" width="48" height="48" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><rect width="16" height="16" rx="3" fill="#f2a33a"/><rect x="3" y="11" width="2" height="2" fill="#fff"/><path d="M3 7h2v1h1v1h1v1h1v3H6v-2H5v-1H4V9H3zM3 3h4v1h2v1h1v1h1v1h1v2h1v4h-2V9h-1V8h-1V7H9V6H8V5H6V4H3z" fill="#fff"/></svg>';
  function subscribe(k, path, showClose) {
    var en = lang === "en", T = function (d, e) { return en ? e : d; };
    var F = { blog: [T("Blog", "Blog"), T("neue Beiträge", "new posts")], changelog: [T("Neuigkeiten", "What’s new"), T("Neuigkeiten von NwebOS, Card Bound und dem Minecraft-Server", "updates from NwebOS, Card Bound and the Minecraft server")],
      cardbound: ["Card Bound", T("nur neue Beiträge von Card Bound", "only Card Bound updates")],
      writing: [T("Texte", "Writing"), T("neue Kapitel und Kurztexte", "new chapters and short texts")],
      follow: [T("Dein Feed", "Your feed"), T("neue Einträge der Quellen, denen du in Chirp folgst", "new entries from the sources you follow in Chirp")] }[k] || [k, ""];
    var url = k === "cardbound" ? "https://cardbound.nwebnotfound.dev/feed.xml" : location.origin + path, e = encodeURIComponent(url);
    var s = sheet({ cls: "sub", label: F[0] + T(" abonnieren", ": subscribe"), html: '<div class="hero">' + RSSI + "<h2>" + escH(F[0]) + T(" abonnieren", ": subscribe") + '</h2></div><p class="what">' +
      escH(T("Mit RSS landen " + F[1] + " automatisch in deiner Feed-App. Ohne Konto, ohne Newsletter, jederzeit abbestellbar.", "With RSS, " + F[1] + " show up in your feed app on their own. No account, no newsletter, cancel any time.")) + "</p>" +
      '<div class="feedu"><input readonly value="' + escH(url) + '" aria-label="' + T("Feed-URL", "Feed URL") + '"><button type="button" class="xpbtn go" data-copyfeed>' + T("Kopieren", "Copy") + "</button></div>" +
      '<ul class="rows2"><li><a href="feed:' + escH(url) + '"><span class="ap" style="background:#f2a33a" aria-hidden="true">↗︎</span><span>' + T("In Feed-App öffnen", "Open in a feed app") + "<small>NetNewsWire, Reeder, Feeeed …</small></span><em>›</em></a></li>" +
      '<li><a href="https://feedly.com/i/subscription/feed/' + e + '" rel="noopener" target="_blank"><span class="ap" style="background:#2bb24c" aria-hidden="true">f</span><span>Feedly<small>' + T("im Browser oder in der App", "in the browser or the app") + "</small></span><em>↗︎</em></a></li>" +
      '<li><a href="https://www.inoreader.com/?add_feed=' + e + '" rel="noopener" target="_blank"><span class="ap" style="background:#1875f3" aria-hidden="true">i</span><span>Inoreader<small>' + T("im Browser oder in der App", "in the browser or the app") + "</small></span><em>↗︎</em></a></li></ul>" +
      (k === "follow" ? '<p class="what" data-follow-note>' + escH(T("Die Adresse enthält deine Auswahl: Sie ändert sich, sobald du folgst oder entfolgst. Dann fügst du sie in deiner Feed-App neu hinzu.", "The address holds your selection: it changes when you follow or unfollow. Then add it to your feed app again.")) + ' <a href="' + escH(url.replace("/feed.xml", "/atom.xml")) + '" target="_blank" rel="noopener">' + T("Als Atom-Feed", "As an Atom feed") + "</a></p>" : "") +
      '<p class="ios"><span><b>' + T("Auf dem iPhone:", "On iPhone:") + "</b> " + T("Link kopieren, dann in deiner Feed-App „Feed hinzufügen“ und einfügen. Safari öffnet RSS nicht selbst.", "copy the link, then “Add feed” in your feed app and paste it. Safari doesn’t open RSS by itself.") + "</span></p>" +
      (showClose ? '<div class="acts"><button type="button" class="xpbtn" data-x>' + L.close + '</button></div>' : "") });
    var c = $("[data-copyfeed]", s), inp = $(".feedu input", s);
    c.focus({ preventScroll: true });
    c.addEventListener("click", function () {
      var done = function () { c.classList.add("ok"); c.textContent = T("Kopiert ✓", "Copied ✓"); toast("ok", T("Feed-Link kopiert", "Feed link copied"), T("Jetzt in deiner Feed-App einfügen.", "Now paste it in your feed app.")); };
      /* no clipboard API (http, old browser): select the field so the native "Kopieren" bubble appears */
      var sel = function () { inp.focus(); inp.select(); inp.setSelectionRange(0, inp.value.length); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, sel); else sel();
    });
    return s;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-sub]"); if (!b || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); e.stopPropagation(); subscribe(b.getAttribute("data-sub"), b.getAttribute("href"));
  }, true);
  window.NwebOS.subscribe = subscribe;
  window.NwebOS.open = function (url, options) { return openUrl(url, { fresh: !!options?.fresh }); };
  /* a module changed its view (the Gallery): rebuild that window's menu bar */
  window.NwebOS.refreshMenus = function (k) { var o = open.get(k); if (o && o.refreshMenus) o.refreshMenus(); };
  function ctxFor(k, el, keyboardLaunch) { return { key: k, lang: lang, window: el, keyboardLaunch: keyboardLaunch, sound: { click: function () { sound.click(); }, open: function () { sound.open(); }, close: function () { sound.close(); }, tone: tone },
    session: function () {
      // A score refresh or a finished round may be the first action after an outage.
      if (!checkedSession && !checking) meP = readSession();
      return meP;
    },
    sessionKnown: function () { return checkedSession; },
    store: { get: function (x) { return store.get(k + "." + x); }, set: function (x, v) { store.set(k + "." + x, v); } }, close: function () { close(k); } }; }
  function mount(k, el, keyboardLaunch) {
    var src = APPS[k], url = src && src.dataset.module; if (!url) return;
    var wc = $(".wc", el);
    function current() { return open.get(k)?.el === el && APPS[k] === src; }
    function failed() {
      if (!current()) return;
      var box = document.createElement("div");
      box.className = "pad module-error";
      box.setAttribute("role", "alert");
      var reason = document.createElement("p"), retry = document.createElement("button");
      reason.textContent = lang === "en" ? "This app couldn't load." : "Die App konnte nicht geladen werden.";
      retry.type = "button";
      retry.className = "xpbtn";
      retry.textContent = lang === "en" ? "Try again" : "Erneut versuchen";
      retry.addEventListener("click", function () {
        if (!current()) return;
        try { MODS[k]?.unmount?.(wc); } catch {}
        var original = src.cloneNode(true);
        $(".nojs-h", original)?.remove();
        wc.replaceChildren(...original.childNodes);
        mount(k, el, keyboardLaunch);
      }, { once: true });
      box.append(reason, retry);
      wc.replaceChildren(box);
    }
    function go() {
      if (!current()) return;
      var mod = MODS[k], ctx = ctxFor(k, el, keyboardLaunch);
      try {
        if (!mod.enhance) wc.replaceChildren();
        var result = mod.enhance ? mod.enhance(wc, ctx) : mod.mount(wc, ctx);
        var menus = function () { if (current()) open.get(k)?.refreshMenus?.(); };
        menus();
        if (result?.then) result.then(menus, failed);
      } catch { failed(); }
    }
    if (MODS[k]) return go();
    // Games share a script and Pixel Wall registers after dynamic imports.
    // Wait for registration. A failed transfer must be retryable inside this window.
    var script = loading[url];
    var start = !script;
    if (start) {
      loading[url] = script = document.createElement("script");
      script.src = url;
      script.async = true;
    }
    function done() {
      clearTimeout(timer);
      script.removeEventListener("error", fail);
      go();
    }
    function fail() {
      clearTimeout(timer);
      script.removeEventListener("error", fail);
      if (loading[url] === script) { script.remove(); delete loading[url]; }
      if (waiting[k]) waiting[k] = waiting[k].filter(function (fn) { return fn !== done; });
      failed();
    }
    var timer = setTimeout(fail, 15000);
    script.addEventListener("error", fail);
    (waiting[k] = waiting[k] || []).push(done);
    if (start) document.head.appendChild(script);
  }

  var title = function (k) { var a = APPS[k]; return a ? a.dataset[lang === "en" ? "titleEn" : "titleDe"] : (open.get(k) && open.get(k).title) || ""; };
  /* control icons (pixel, currentColor) from the sprite: the phone title bar and bottom bar (phone polish 4/5) */
  var ic2 = function (k) { return '<svg class="ic2" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="' + (L.sprite || "/design/nwebos-icons.svg") + '#i-c-' + k + '"/></svg>'; };
  var icon16 = function (k) { var t = $("#ic-" + k) || (OSS && $("template[id^=ic-]")); return t ? t.innerHTML : ""; };
  /* a window's address; `data-q` keeps the query of the address it was opened on (a draft's ?preview= token) */
  var pathOf = function (k) { var p = k && APPS[k] ? APPS[k].dataset.path : "/", q = k && APPS[k] ? APPS[k].dataset.q || "" : "", sub = k && APPS[k] ? APPS[k].dataset.sub || "" : ""; p += sub; if (k === "blog-post" && !q) q = "?view=desktop"; /* the bare address is the article document (reader views); a reload must come back to this window */ return (lang === "en" ? (p === "/" ? "/en" : "/en" + p) : p) + q; };
  var appOf = function (pathname) { var p = pathname.replace(/^\/(de|en)(?=\/|$)/, "") || "/"; p = p.replace(/\/$/, "") || "/"; p = p.replace(/^(\/chirp)\/@[a-z]+$/, "$1"); var hit = null; Object.keys(APPS).forEach(function (k) { if (APPS[k].dataset.path === p) hit = k; }); if (!hit && APPS.gallery && /^\/gallery(?:\/|$)/.test(p)) hit = "gallery"; return hit; };   /* /gallery/<folder>/<picture>: one window (nwebos-gallery.js shows the view) */
  var langHref = function (code) { var b = bare(location.pathname); return "/" + (code === "en" ? "en" : "de") + (b === "/" ? "" : b) + location.search + location.hash; };
  var syncLangLinks = function () { $$(".lang a[hreflang], .qs a[hreflang]").forEach(function (a) { var c = a.getAttribute("hreflang"); if (c === "de" || c === "en") a.setAttribute("href", langHref(c)); }); };
  // Keep deep links, language links and restored windows in sync when an app changes its own view.
  document.addEventListener("nwebos:query", function (event) {
    var d = event.detail, app = APPS[d.key];
    if (!app || !app.dataset.path || !open.has(d.key)) return;
    var q = new URLSearchParams(d.params).toString();
    app.dataset.q = q ? "?" + q : "";
    if (typeof d.sub === "string") { if (d.sub) app.dataset.sub = d.sub; else delete app.dataset.sub; }   /* a Chirp profile: /chirp/@blog */
    if (!open.get(d.key).el.classList.contains("focus")) return;
    var path = pathOf(d.key);
    if (path !== location.pathname + location.search) history[d.replace ? "replaceState" : "pushState"]({ k: d.key }, "", path);
    syncLangLinks();
  });
  function pageTitle(k) {
    if (k === "blog-post") return title(k);
    return k ? title(k) + " · NwebOS" : "NwebOS";
  }
  var push = function (k) { if (k && APPS[k] && !APPS[k].dataset.path) return; var p = pathOf(k); if (location.pathname + location.search !== p) history.pushState({ k: k || "" }, "", p); document.title = pageTitle(k); syncLangLinks(); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  /* ---------- sound: tiny WebAudio synth, created on the first gesture only ---------- */
  // For an explicit Play gesture use the device's media playback channel on
  // supporting browsers. Leave system volume and the desktop effects switch alone.
  var mediaOwner, formerAudioType;
  NwebOS.musicSession = function (owner, playing) {
    try {
      var session = navigator.audioSession;
      if (!session) return;
      if (playing) {
        if (!mediaOwner) formerAudioType = session.type;
        session.type = "playback";
        mediaOwner = owner;
      } else if (mediaOwner === owner) {
        mediaOwner = null;
        if (session.type === "playback") session.type = formerAudioType;
      }
    } catch { /* Optional, not available in all WebViews. */ }
  };
  var ac = null, muted = store.get("mute") === "1";
  function audio() {
    if (muted) return null;
    try {
      if (!ac || ac.state === "closed") ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === "suspended" || ac.state === "interrupted") ac.resume().catch(function () {});
      return ac;
    } catch { return null; }
  }
  function tone(f, t0, d, type, vol) { var a = audio(); if (!a) return; var o = a.createOscillator(), g = a.createGain(), t = a.currentTime + t0; o.type = type || "square"; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol || 0.05, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d + 0.02); }
  var sound = {
    click: function () { tone(880, 0, 0.05, "square", 0.03); },
    open: function () { tone(660, 0, 0.06, "triangle", 0.05); tone(990, 0.05, 0.08, "triangle", 0.04); },
    close: function () { tone(740, 0, 0.05, "triangle", 0.04); tone(494, 0.05, 0.08, "triangle", 0.035); },
    start: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, i * 0.12, 0.5, "triangle", 0.05); }); tone(262, 0, 0.9, "sine", 0.04); }
  };
  var snd = $("#snd");
  function setMute(m) { muted = m; store.set("mute", m ? "1" : null); snd.setAttribute("aria-pressed", m ? "false" : "true"); if (m && ac) ac.suspend().catch(function () {}); R.toggleAttribute("data-mute", m); if (L.sndOn) snd.title = m ? L.sndOff : L.sndOn; }
  setMute(muted);
  snd.addEventListener("click", function () { setMute(!muted); if (!muted) sound.click(); savePref({ sound: !muted }); });

  /* ---------- window state in localStorage ---------- */
  var restoringWindows = new Map();
  function save() {
    var list = [];
    open.forEach(function (o, k) { if (!APPS[k] || privateReader(APPS[k]) || k === "notfound" || k === "blog-edit" || k === "admin") return;   /* the editor is admin-only: never restored (Gatekeeper #119) */ list.push({ k: k, p: APPS[k].dataset.path || "", q: k === "chirp" ? APPS[k].dataset.q || "" : undefined, x: parseFloat(o.el.style.getPropertyValue("--x")) || 0, y: parseFloat(o.el.style.getPropertyValue("--y")) || 0, w: parseFloat(o.el.style.width) || o.el.offsetWidth, h: parseFloat(o.el.style.height) || o.el.offsetHeight, min: o.el.classList.contains("min"), max: o.el.classList.contains("max"), fit: o.el.dataset.fill === "auto" ? 1 : undefined, z: +o.el.style.zIndex || 0 }); });
    // A quick reload while restoring must not silently drop slower windows.
    restoringWindows.forEach(function (w) {
      if (keepDesktop) w.min = true;
      list.push(w);
    });
    store.set("wins", JSON.stringify(list));
  }
  /* What's New and the Guestbook became Chirp: a saved window under an old key restores as Chirp on the matching tab.
     Both old windows saved at once become one Chirp window (the one that was on top). */
  function saved() {
    try {
      var list = JSON.parse(store.get("wins") || "[]").map(function (w) {
        if (OSS || !w || (w.k !== "changelog" && w.k !== "guestbook")) return w;
        return Object.assign({}, w, { k: "chirp", p: "/chirp", q: w.k === "guestbook" ? "?tab=guestbook" : "" });
      }).filter(function (w) { return w && w.k && (APPS[w.k] || w.p); });
      var top = null; list.forEach(function (w) { if (w.k === "chirp" && (!top || (w.z || 0) >= (top.z || 0))) top = w; });
      return list.filter(function (w) { return w.k !== "chirp" || w === top; });
    } catch (e) { return []; }
  }
  // Refreshes and normal navigation share the same rendering path. Only navigation
  // may create, raise or restore a window or change the address.
  function installSection(sec, query) {
    var k = sec.dataset.app, old = APPS[k], tpl = sec.ownerDocument.getElementById("ic-" + k);
    if (tpl && !document.getElementById("ic-" + k)) document.body.appendChild(document.importNode(tpl, true));
    sec = document.importNode(sec, true);
    if (old) old.replaceWith(sec); else $("#apps").appendChild(sec);
    APPS[k] = sec;
    sec.dataset.q = query || "";
    var o = open.get(k);
    if (o) {   /* same window, new content */
      var wc = $(".wc", o.el);
      // Preserve unsent editor text, then give enhancements a fresh section.
      // Reusing the previous player's controls loses the new release metadata.
      if (sec.dataset.module && MODS[k] && MODS[k].unmount) { try { MODS[k].unmount(wc); } catch (e) {} }
      wc.replaceChildren();
      [].slice.call(sec.cloneNode(true).childNodes).forEach(function (n) { if (!(n.classList && n.classList.contains("nojs-h"))) wc.appendChild(n); });
      if (sec.dataset.module) mount(k, o.el);
      if (o.refreshMenus) o.refreshMenus();
      o.title = title(k);
      $(".tt", o.el).textContent = o.title;
      $("span", o.btn).textContent = o.btn.title = o.title;
      o.el.setAttribute("aria-label", o.title);
      document.dispatchEvent(new CustomEvent("nwebos:content", { detail: o.el }));
    }
    return o;
  }
  function fetchSection(u, fresh) {
    var options = { credentials: "include", headers: { accept: "text/html", "x-nwebos-section": "1" } };
    if (fresh) {
      options.cache = "no-store";
      options.referrerPolicy = "no-referrer";
    }
    return fetch(u.pathname + u.search, options).then(function (r) {
      if (fresh && !r.ok && r.status !== 404) throw new Error("Section unavailable");
      return r.text();
    }).then(function (txt) {
      var doc = new DOMParser().parseFromString(txt, "text/html");
      return doc.documentElement.classList.contains("nwebos") && doc.querySelector("#apps .app");
    });
  }
  function privateReader(sec) {
    return sec.dataset.app === "blog-post" && (new URLSearchParams(sec.dataset.q).has("preview") || $(".draftpill", sec));
  }
  var blogRevision = 0, writingRevision = 0, catalogRevision = 0;
  function readerNotice(source, missing) {
    var sec = source.cloneNode(false), en = lang === "en";
    var post = source.dataset.app === "blog-post";
    var writing = ["writing", "text", "chapter"].includes(source.dataset.app);
    sec.dataset.titleEn = writing ? "Writing" : post ? "Blog post" : "Blog";
    sec.dataset.titleDe = writing ? "Texte" : post ? "Blogbeitrag" : "Blog";
    var message = writing
      ? missing ? (en ? "This text has moved or is no longer public." : "Dieser Text wurde verschoben oder ist nicht mehr öffentlich.")
        : (en ? "Couldn’t update the library." : "Die Bibliothek konnte nicht aktualisiert werden.")
      : missing ? (en ? "This post has moved or is no longer public." : "Dieser Beitrag wurde verschoben oder ist nicht mehr öffentlich.")
        : (en ? "Couldn’t update the blog." : "Der Blog konnte nicht aktualisiert werden.");
    var back = (en ? "/en/" : "/") + (writing ? "writing" : "blog");
    var label = writing ? (en ? "Library" : "Bibliothek") : (en ? "All posts" : "Alle Beiträge");
    sec.innerHTML = '<div class="bl-empty" role="status"><header><h1>' + message + '</h1></header>' +
      (post || writing ? '<a class="xpbtn" data-fresh href="' + back + '">' + label + '</a> ' : "") +
      (missing ? "" : '<button type="button" class="xpbtn" data-blog-retry="' + source.dataset.app + '">' + (en ? "Try again" : "Erneut versuchen") + '</button>') + '</div>';
    return sec;
  }
  function refreshReader(k) {
    const writing = ["writing", "text", "chapter"].includes(k);
    if (!writing && k !== "blog" && k !== "blog-post") return;
    const generation = () => writing ? writingRevision : blogRevision;
    const source = APPS[k], revision = generation();
    if (!source || privateReader(source)) return;
    if (!open.has(k) && (writing || k === "blog-post")) {
      source.remove(); delete APPS[k]; return;
    }
    // Never send a query (potentially containing a preview key). Filter state
    // belongs to the client and may still change while this request is in flight.
    var u = new URL((lang === "en" ? "/en" : "") + source.dataset.path, location.origin);
    if (k === "writing") {
      const tag = new URLSearchParams(source.dataset.q).get("tag");
      if (tag) u.searchParams.set("tag", tag);
    }
    fetchSection(u, true).catch(function () { return null; }).then(function (sec) {
      if (revision !== generation() || source !== APPS[k]) return;
      // Even at the bare URL an admin can receive the private copy after withdrawal.
      if (sec && (writing || k === "blog-post") && (sec.dataset.app === "notfound" || privateReader(sec))) sec = readerNotice(source, true);
      if (!sec || sec.dataset.app !== k || sec.dataset.path !== source.dataset.path) sec = readerNotice(source, false);
      if (source.hasAttribute("data-q")) sec.dataset.q = source.dataset.q;
      if (source.isEqualNode(sec)) return;

      var o = open.get(k), el = o && o.el;
      var input = el && $("[data-bq]", el), active = document.activeElement;
      var scroll = el && $(".rscroll, .bl-main, .lib", el);
      var top = scroll && scroll.scrollTop;
      var inside = el && $(".wc", el).contains(active);
      installSection(sec, source.dataset.q);
      if (!el) return;
      var field = $("[data-bq]", el), updated = $(".rscroll, .bl-main, .lib", el);
      if (input && field) field.value = input.value;
      if (top && updated) updated.scrollTo({ top: top, behavior: "instant" });
      if (!el.classList.contains("focus")) return;
      document.title = pageTitle(k);
      $("#mtitle").textContent = o.title;
      if (!inside) return;
      // Keep focus on the same field, filter, reader control or article link.
      var key = Array.from(active.attributes).find(function (a) { return a.name === "href" || a.name.startsWith("data-"); });
      var next = key && $$(".wc :is(button,input,select,a)", el).find(function (node) {
        return node.tagName === active.tagName && node.getAttribute(key.name) === key.value && !node.closest("[hidden]");
      });
      (next || el).focus({ preventScroll: true });
      if (active === input && field) field.setSelectionRange(input.selectionStart, input.selectionEnd);
    });
  }
  // Refresh only an existing folder. Keep its size, taskbar order, keyboard
  // position and sort. This never launches or brings forward a window.
  let folderTimer, folderVersion = 0;
  function refreshFolder() {
    const source = APPS.portfolio, folder = open.get("portfolio"), version = ++folderVersion;
    clearTimeout(folderTimer);
    if (!source || !folder || OSS || OSNAV) return;
    folderTimer = setTimeout(async () => {
      try {
        const url = new URL((lang === "en" ? "/en" : "") + "/portfolio", location.origin);
        const next = await fetchSection(url, true);
        if (version !== folderVersion || APPS.portfolio !== source || folder !== open.get("portfolio") ||
            next?.dataset.app !== "portfolio" || !$(".projects", next) ||
            $(".projects", next).isEqualNode($(".projects", source))) return;
        const el = folder.el, catalog = $(".project-catalog", el);
        const top = catalog.scrollTop, bodyTop = $(".wc", el).scrollTop;
        const active = $(".project-columns [data-direction]", el);
        const focus = document.activeElement;
        const inFolder = $(".projects", el).contains(focus);
        const id = focus?.closest("[data-project-id]")?.dataset.projectId;
        const href = focus?.closest("a")?.getAttribute("href");
        const sort = focus?.dataset.sort;
        const shortcut = focus?.closest(".tasks [data-open]")?.dataset.open;
        installSection(next, source.dataset.q);
        const header = key => $$(".project-columns [data-sort]", el).find(b => b.dataset.sort === key);
        if (active) {
          const button = header(active.dataset.sort);
          button?.click();
          if (active.dataset.direction === "desc") button?.click();
        }
        $(".project-catalog", el).scrollTop = top;
        $(".wc", el).scrollTop = bodyTop;
        if (inFolder) {
          const target = sort ? header(sort) : shortcut ? $$(".tasks [data-open]", el).find(a => a.dataset.open === shortcut)
            : $$(".files a", el).find(a => a.getAttribute("href") === href && a.closest("li").dataset.projectId === id) ||
                $$(".files a", el).find(a => id && a.closest("li").dataset.projectId === id);
          (target || el).focus({preventScroll:true});
        }
      } catch { /* Leave a working folder in place while offline. */ }
    }, 60);
  }
  function publicationChanged(kind) {
    if (kind === "changed") {
      blogRevision++;
      refreshReader("blog");
      refreshReader("blog-post");
      if (blogP !== undefined) {
        blogRows = []; blogP = null;
        redrawSearch();
        loadBlog();
      }
    } else if (kind === "writing") {
      writingRevision++;
      ["writing", "chapter", "text"].forEach(refreshReader);
    } else if (kind === "music") {
      catalogRevision++;
      const section = APPS.music;
      if (section) {
        if (open.has("music")) {
          section.dataset.catalogChanged = "1";
          document.dispatchEvent(new Event("nwebos:catalog"));
        } else {
          section.remove();
          delete APPS.music;
        }
      }
    } else if (kind !== "news" && kind !== "projects") return;
    if (kind !== "news") refreshFolder();
    if (newsWindow && kind !== "projects") checkChangelog(true);
  }
  // Broadcast the area only. Never send titles, unpublished content or URLs.
  if (!OSS && !OSNAV) {
    let channel;
    try {
      channel = new BroadcastChannel(PFX + "blog");
      channel.onmessage = e => publicationChanged(e.data);
    } catch (e) {}
    window.addEventListener("storage", function (e) {
      if (e.key === PFX + "blog" && e.newValue) publicationChanged(e.newValue);
    });
    for (const [area, kind] of Object.entries({ blog:"changed", writing:"writing", studio:"music", news:"news", projects:"projects" })) {
      document.addEventListener("nwebos:" + area + "-changed", function () {
        publicationChanged(kind);
        if (channel) {
          try { channel.postMessage(kind); return; } catch (e) {}
        }
        store.set("blog", kind); store.set("blog", null);
      });
    }
  }
  // Chirp's timeline is a public fragment (/api/changelog?view=chirp): one feed with official posts and the
  // guestbook. Keep the filter, open groups, a playing tune and the row being read. The composer and its draft sit
  // outside the feed and are never touched.
  function updateChirp(el, next) {
    var root = $(".chirp", el), source = $(".chirp", APPS.chirp);
    if (!root || !source) return;
    var stamp = $("[data-ch-stamp]", next);
    if (stamp) [root, source].forEach(function (r) { var old = $("[data-ch-stamp]", r); if (old) old.replaceWith(stamp.cloneNode(true)); });
    var fresh = $('[data-ch-feed="home"]', next), old = $('[data-ch-feed="home"]', source), cur = $('[data-ch-feed="home"]', root);
    if (!fresh || !old || !cur || old.isEqualNode(fresh)) return;
    old.replaceWith(fresh.cloneNode(true));
    // A tune that is playing keeps playing: its player moves into the new feed.
    var playing = $$("audio", cur).find(function (a) { return !a.paused; });
    var pane = cur.closest(".ch-pane"), top = pane.scrollTop, edge = pane.getBoundingClientRect().top;
    var rowKey = function (r) { return r.dataset.entry || r.dataset.g || r.textContent; };
    var anchor = top && $$(".ch-row,.ch-grp", cur).find(function (r) { return r.offsetParent && r.getBoundingClientRect().bottom > edge; });
    var key = anchor && rowKey(anchor), y = anchor && anchor.getBoundingClientRect().top;
    var state = NwebOS.chirp ? NwebOS.chirp.state(cur) : null, copy = fresh.cloneNode(true);
    if (playing) {
      var box = playing.closest("[data-ch-play]"), src = playing.getAttribute("src");
      var spot = box && $$("[data-ch-play] audio", copy).find(function (a) { return a.getAttribute("src") === src; });
      if (spot) spot.closest("[data-ch-play]").replaceWith(box);
    }
    cur.replaceWith(copy);
    if (state) NwebOS.chirp.apply(copy, state);
    if (gbArm) gbArm(copy);
    var match = anchor && $$(".ch-row,.ch-grp", copy).find(function (r) { return rowKey(r) === key && r.offsetParent; });
    pane.scrollTop = match ? pane.scrollTop + match.getBoundingClientRect().top - y : top;
    if (NwebOS.chirp && NwebOS.chirp.ids) NwebOS.chirp.ids(root);
  }
  function chirpFetch(etag, signal) {
    var headers = { accept: "text/html" };
    if (etag) headers["if-none-match"] = etag;
    return fetch("/api/changelog?lang=" + lang + "&view=chirp", {
      credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", headers: headers, signal: signal
    }).then(async function (response) {
      if (response.status === 304 || !response.ok) return null;
      var next = $(".ch-fresh", new DOMParser().parseFromString(await response.text(), "text/html"));
      if (!next || $$("[data-ch-feed]", next).length !== 1) return null;
      return { next: next, etag: response.headers.get("x-news-revision") || response.headers.get("etag") || "" };
    });
  }
  var newsWindow = null, newsTimer, newsRequest;
  // Live refresh: every 3 minutes, every 5 minutes after 10 minutes without pointer or key input. Focus and
  // visibility still check at once (see the listeners below).
  var lastInput = Date.now();
  function noteInput() { lastInput = Date.now(); }
  ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"].forEach(function (t) { window.addEventListener(t, noteInput, { passive: true, capture: true }); });
  function newsDelay() { return Date.now() - lastInput > 600000 ? 300000 : 180000; }
  async function checkChangelog(force) {
    var o = open.get("chirp");
    if (document.hidden || !o || !o.el.classList.contains("focus")) o = null;
    if (OSS || OSNAV || (o === newsWindow && !force)) return;
    newsWindow = o;
    clearTimeout(newsTimer);
    if (newsRequest) newsRequest.abort();
    if (!o) return;
    newsTimer = setTimeout(function () { checkChangelog(true); }, newsDelay());
    newsRequest = new AbortController();
    var signal = newsRequest.signal, source = APPS.chirp;
    try {
      var got = await chirpFetch(source.dataset.etag, signal);
      if (!got) return;
      var next = got.next;
      function apply() {
        if (signal.aborted || source !== APPS.chirp) return;
        var selection = window.getSelection(), active = document.activeElement;
        if (selection && !selection.isCollapsed && selection.containsNode(o.el, true)) {
          document.addEventListener("selectionchange", apply, { once: true, signal: signal });
          return;
        }
        // A focused row link or group toggle would lose its place: wait until the reader moves on.
        if (active && active.closest && active.closest(".ch-tl,.ch-pp") && o.el.contains(active)) {
          active.addEventListener("blur", function () { queueMicrotask(apply); }, { once: true, signal: signal });
          return;
        }
        updateChirp(o.el, next);
        source.dataset.etag = got.etag;
      }
      apply();
    } catch (e) { /* Offline or switched windows. Keep the last readable edition. */ }
  }
  document.addEventListener("visibilitychange", function () {
    checkChangelog(false);
    if (!document.hidden) refreshFolder();
  });
  window.addEventListener("focus", function () {
    if (newsWindow) checkChangelog(true);
    refreshFolder();
  });
  window.addEventListener("pageshow", e => { if (e.persisted) refreshFolder(); });
  /* Open the window for an address: its section is in the page, or it is fetched from that address (the server renders
     the window there) and added. A window already open for that app gets the new content (another post). */
  var pending = {};
  function openUrl(url, opt) {
    opt = opt || {};
    var u = new URL(url, location.href), b = bare(u.pathname);
    // Old What's New and Guestbook addresses (feeds, bookmarks, old pages) open Chirp on the matching tab.
    if (!OSS && u.origin === location.origin && (b === "/changelog" || b === "/guestbook")) {
      var legacy = new URLSearchParams(u.search);
      if (b === "/guestbook") legacy.set("tab", "guestbook");
      u = new URL(u.pathname.replace(/\/(changelog|guestbook)\/?$/, "/chirp") + (legacy.toString() ? "?" + legacy : "") + u.hash, location.href);
      b = "/chirp";
    }
    if (opt.restore && !restoringWindows.has(opt.restore)) return Promise.resolve(null);
    // A Chirp profile (/chirp/@blog) is the Chirp window showing that profile: no fetch, the window has it.
    var atProf = /^\/chirp\/@([a-z]+)$/.exec(b);
    if (atProf && !OSS && APPS.chirp && u.origin === location.origin) {
      b = "/chirp"; APPS.chirp.dataset.sub = "/@" + atProf[1];
    } else if (b === "/chirp" && u.search && APPS.chirp) delete APPS.chirp.dataset.sub;   /* a filter or tab leaves the profile */
    var have = null; Object.keys(APPS).forEach(function (k) { if (APPS[k].dataset.path === b) have = k; });
    /* edition (data-os-nav="page"): only the page's own window opens in place; any other address loads its page
       (no fetched copies of other pages: their scripts would not run) */
    if (OSNAV) {
      var here = u.origin === location.origin && u.pathname + u.search === location.pathname + location.search;
      if (have && (!u.search || here)) { openWin(have, opt); return Promise.resolve(have); }
      if (!here && !opt.restore) location.href = u.href;   // never reload the page it is already on
      return Promise.resolve(null);
    }
    if (b === "/" && !u.search) return Promise.resolve(null);   /* "/" is the plain desktop: never fall through to the first app */
    var blog = /^\/blog(?:\/(?!admin$)[a-z0-9-]+)?$/.test(b) && !u.searchParams.has("preview");
    // Chirp switches tabs in place: its tabs are views of one window, not new content.
    if (have === "chirp" && !opt.fresh && !opt.restore) {
      // The bare address (desktop icon, taskbar, start menu) brings an open window back on the tab it was on.
      if (u.search || !open.has("chirp")) APPS.chirp.dataset.q = u.search;
      var chirpWin = openWin("chirp", opt);
      if (chirpWin && NwebOS.chirp) NwebOS.chirp.sync(chirpWin.el);
      return Promise.resolve("chirp");
    }
    // The open Gallery shows another of its folders or pictures itself, from the data it already has.
    if (!OSS && APPS.gallery && open.has("gallery") && /^\/gallery(?:\/|$)/.test(b) && u.origin === location.origin && !opt.fresh && !opt.restore && window.NwebOSGallery && window.NwebOSGallery.show(u)) {
      openWin("gallery", opt);
      return Promise.resolve("gallery");
    }
    if (have && !u.search && !opt.fresh && have !== "notfound" && !privateReader(APPS[have]) && have !== "portfolio") {
      openWin(have, opt);
      return Promise.resolve(have);
    }
    const writing = /^\/writing(?:\/|$)/.test(b), music = b === "/music";
    const projects = b === "/portfolio";
    const generation = () => blog ? blogRevision : writing ? writingRevision : music ? catalogRevision : projects ? folderVersion : 0;
    const revision = generation(), from = location.href;
    // A user launch must not inherit a pending restore's minimized state.
    var key = (opt.restore ? "restore:" : "") + u.pathname + u.search + (blog || writing || music || projects ? "#" + revision : "");
    // A search or taskbar tap can refresh an already open folder. Closing
    // it cancels that visit. A new launch must not reuse the canceled request.
    const existing = have && open.get(have);
    if (existing) key = existing.instance + ":" + key;
    if (pending[key]) return pending[key];
    return (pending[key] = fetchSection(u, blog || projects).catch(function () { return null; }).then(function (sec) {
      delete pending[key];
      if (existing && open.get(have) !== existing) return null;
      if (projects && opt.noPush && !opt.restore && from !== location.href) return null;
      // A publication overtook this navigation. Do not mount its old result or
      // pull the user back if they have already moved to another window.
      if (revision !== generation()) return from === location.href ? openUrl(url, opt) : null;
      if (!sec) { if (!opt.restore) location.href = u.href; return null; }   /* a restored window that isn't there any more is dropped */
      // A late response may refer to a removed post, a redirect or an app
      // the user has since opened (possibly on a different document) and closed.
      if (opt.restore && (sec.dataset.app !== opt.restore || sec.dataset.path !== b || !restoringWindows.has(opt.restore))) return null;
      if (blog && privateReader(sec)) {
        if (opt.restore) return null;
        sec = readerNotice(sec, true);
      }
      var k = sec.dataset.app, o = installSection(sec, u.search);
      if (o) {
        restore(k); focus(k, !opt.noPush);
        if (k === "portfolio" && !opt.restore && !opt.noPush) o.el.focus({ preventScroll: true });
        if (opt.fresh && !u.search && location.search && location.pathname === pathOf(k).split("?")[0]) history.replaceState({ k: k }, "", pathOf(k));   /* × on a filter: same path, so push() skips it — drop the query (reload must show all) */
        syncLangLinks();
      } else openWin(k, opt);
      return k;
    }).catch(function () { delete pending[key]; if (!opt.restore && revision === generation()) location.href = u.href; return null; }));
  }
  function activateApp(k, url, launch) {
    // The folder opens the same fresh catalog as the direct Projects address.
    if (k === "portfolio") return openUrl(url || pathOf(k));
    if (k === "chirp") return openUrl(url || ROUTES.chirp, launch ? { opener: launch.opener } : undefined);
    if (APPS[k]) return openWin(k, k === "terminal" ? launch : undefined);
    if (url || ROUTES[k]) return openUrl(url || ROUTES[k]);
  }

  /* ---------- windows ---------- */
  /* Menu bars (T-84, docs/nwebos-menus.md). The trees come from nwebos-menus.js (one definition per app plus shared
     Close / Minimise / Maximise / Keyboard shortcuts / About); this part renders them, runs the keyboard model and the
     window shortcuts, and shows the same tree as a bottom sheet on phones (the ⋯ button in the title bar). */
  var MENUS = window.NwebOSMenus || null;
  var MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "");
  var windowMenu = null, nextMenuId = 0, barReturn = null;
  var tx = function (pair) { return Array.isArray(pair) ? pair[lang === "en" ? 1 : 0] : String(pair || ""); };
  var editable = function (t) { return !!(t && t.closest && t.closest("input,textarea,select,[contenteditable]:not([contenteditable=false])")); };
  function dismissWindowMenu(returnFocus) {
    if (!windowMenu) return;
    var trigger = windowMenu;
    windowMenu = null;
    trigger.setAttribute("aria-expanded", "false");
    trigger.nextElementSibling.hidden = true;
    if (returnFocus) trigger.focus({ preventScroll: true });
  }
  // A pointer click on a window control (title bar, menu, task button) must not leave keyboard focus on that
  // control: the next Enter would press it again (Fünf: a typed word un-maximised the window instead of being
  // submitted). Focus goes back to what last had it in the window's content, else to the window itself.
  // Keyboard activation (click.detail 0) keeps focus where the user put it.
  var lastInContent = new WeakMap();
  function backToContent(el) {
    var last = lastInContent.get(el), wc = $(".wc", el);
    if (last && last.isConnected && wc && wc.contains(last)) last.focus({ preventScroll: true });
    if (!wc || !wc.contains(document.activeElement)) el.focus({ preventScroll: true });
  }
  var assetVersion = function () { var s = $('script[src*="/design/nwebos.js?v="]'); var m = s && /[?&]v=([^&]+)/.exec(s.getAttribute("src")); return m ? m[1] : ""; };
  function linkOf(k) { return location.origin + pathOf(k).replace(/\?view=desktop$/, ""); }   /* shared links are the readable article */
  function copyText(text) {
    var en = lang === "en", ok = function () { toast("ok", en ? "Link copied" : "Link kopiert", text); };
    var fail = function () { toast("err", en ? "Couldn't copy the link" : "Link konnte nicht kopiert werden", text); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fail); else fail();
  }
  /* What a definition may use (nwebos-menus.js): everything acts on this window and reads its DOM, no requests. */
  function menuCtx(k, el, rec) {
    var wc = $(".wc", el), en = lang === "en";
    return {
      k: k, lang: lang, mac: MAC, phone: PHONE(), el: el, title: title(k) || rec.title,
      $: function (s) { return $(s, wc); }, $$: function (s) { return $$(s, wc); },
      shown: function (s) { var x = $(s, wc); return !!x && !x.closest("[hidden]") && getComputedStyle(x).display !== "none"; },
      admin: !!$(".dicon.adm"), edit: rec.edit || null,
      path: function (p) { return (en ? "/en" : "") + p; },
      bare: function () { return bare(location.pathname); },
      open: function (url) { return openUrl(url); },
      close: function () { close(k); }, minimize: function () { minimize(k); },
      toggleMax: function () { if (rec.toggleMax) rec.toggleMax(); }, isMax: function () { return el.classList.contains("max"); },
      subscribe: function (key, path) { subscribe(key, path, true); },
      help: function (text) {
        sheet({ cls: "dlg", label: title(k), html: '<div class="hero"><h2>' + esc(title(k)) + '</h2><p>' + esc(text) +
          '</p></div><div class="acts"><button type="button" class="xpbtn go" data-x>OK</button></div>' });
      },
      copy: function (url) { copyText(url || linkOf(k)); },
      // The Terminal runs a menu command as if it was typed (it shows in the output and the history).
      terminal: function (cmd) { var f = $("form", wc), i = f && $("input", f); if (!i) return; i.value = cmd; if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event("submit", { cancelable: true })); i.focus({ preventScroll: true }); },
      // The server renders the Blog's Subscribe link for visits without JavaScript; with the menu it moves to File.
      take: function (sel) {
        var a = $(sel, wc);
        if (a) { var svg = $("svg", a); rec.taken = { href: a.getAttribute("href"), icon: svg ? function () { return svg.cloneNode(true); } : null }; a.remove(); }
        return rec.taken || null;
      },
      shortcuts: function () { showShortcuts(k); },
      about: function () { showAbout(k); }
    };
  }
  function menuTree(k) {
    var rec = open.get(k);
    return MENUS && rec ? MENUS.build(k, menuCtx(k, rec.el, rec)) : { menus: [], extra: [] };
  }
  // Puts the access key's letter in <u class="ak">; dynamic labels (topics, tabs) get the first free letter.
  function labelInto(node, text, used) {
    var p = MENUS.label(text), at = p.at, key = p.key;
    if (at < 0 && used) {
      for (var i = 0; i < p.text.length; i++) { var c = p.text[i].toLowerCase(); if (/[a-zäöüß0-9]/.test(c) && !used[c]) { at = i; key = c; break; } }
    }
    if (used && key) used[key] = 1;
    node.textContent = "";
    if (at < 0) { node.textContent = p.text; return ""; }
    var u = document.createElement("u"); u.className = "ak"; u.textContent = p.text[at];
    node.append(p.text.slice(0, at), u, p.text.slice(at + 1));
    return key;
  }
  function fillPanel(panel, menu) {
    panel.replaceChildren();
    var used = {};
    menu.items.forEach(function (it) { if (it.type !== "sep" && !it.dynamic) { var key = MENUS.label(tx(it.label)).key; if (key) used[key] = 1; } });
    menu.items.forEach(function (it) {
      if (it.type === "sep") { var s = document.createElement("div"); s.className = "wm-sep"; s.setAttribute("role", "separator"); panel.appendChild(s); return; }
      var b = document.createElement("button"), ck = document.createElement("span"), lb = document.createElement("span"), sc = document.createElement("span");
      b.type = "button"; b.tabIndex = -1;
      b.className = "wm-item" + (it.cls ? " " + it.cls : "");
      b.setAttribute("role", it.type === "check" ? "menuitemcheckbox" : it.type === "radio" ? "menuitemradio" : "menuitem");
      b.dataset.id = it.id || "";
      ck.className = "ck"; ck.setAttribute("aria-hidden", "true");
      var icon = typeof it.icon === "function" ? it.icon() : null; if (icon) ck.appendChild(icon);
      lb.className = "lb";
      var ak = it.dynamic ? labelInto(lb, tx(it.label), used) : labelInto(lb, tx(it.label));
      if (ak) b.dataset.ak = ak;
      sc.className = "sc"; sc.setAttribute("aria-hidden", "true");
      if (it.keys) { sc.textContent = MENUS.fmt(it.keys, lang, MAC); b.setAttribute("aria-keyshortcuts", MENUS.aria(it.keys, MAC)); }
      b.append(ck, lb, sc);
      if (it.type === "check" || it.type === "radio") b.setAttribute("aria-checked", String(!!(it.checked && it.checked())));
      if (it.enabled && !it.enabled()) b.setAttribute("aria-disabled", "true");
      b._item = it;
      panel.appendChild(b);
    });
  }
  function rove(bar, trigger) { $$(".wm-trigger", bar).forEach(function (t) { t.tabIndex = t === trigger ? 0 : -1; }); }
  function renderBar(bar, k) {
    var opened = bar.contains(windowMenu) ? windowMenu.dataset.menu : null, had = bar.contains(document.activeElement) ? document.activeElement : null;
    var hadMenu = had && had.closest(".wm-group") && $(".wm-trigger", had.closest(".wm-group")).dataset.menu;
    var hadItem = had && had._item && had._item.id;
    if (opened) dismissWindowMenu();
    var tree = menuTree(k);
    bar.replaceChildren();
    bar.setAttribute("role", "menubar");
    bar.setAttribute("aria-label", lang === "en" ? "Window commands" : "Fensterbefehle");
    var usedTop = {};
    tree.menus.forEach(function (m) {
      var group = document.createElement("div"), trigger = document.createElement("button"), panel = document.createElement("div");
      group.className = "wm-group";
      trigger.type = "button"; trigger.className = "wm-trigger"; trigger.tabIndex = -1;
      trigger.setAttribute("role", "menuitem"); trigger.setAttribute("aria-haspopup", "menu"); trigger.setAttribute("aria-expanded", "false");
      trigger.dataset.menu = m.id;
      var ak = labelInto(trigger, tx(m.label), usedTop); if (ak) trigger.dataset.ak = ak;
      panel.id = "wm-" + (++nextMenuId); panel.className = "wm-panel"; panel.hidden = true;
      panel.setAttribute("role", "menu");
      trigger.id = panel.id + "-t";
      panel.setAttribute("aria-labelledby", trigger.id);
      trigger.setAttribute("aria-controls", panel.id);
      fillPanel(panel, m);
      group.append(trigger, panel);
      bar.appendChild(group);
    });
    var triggers = $$(".wm-trigger", bar), back = function (id) { return triggers.filter(function (t) { return t.dataset.menu === id; })[0]; };
    rove(bar, back(hadMenu) || triggers[0]);
    // A refresh (new content, a publication) keeps an open menu open and the focus where it was.
    if (opened && back(opened)) {
      openMenu(back(opened));
      // Content that arrives while a row is focused (Chirp loading, a mounted module) keeps that row focused.
      var again = hadItem && $$(".wm-item", back(opened).nextElementSibling).filter(function (b) { return b._item && b._item.id === hadItem; })[0];
      if (again) again.focus({ preventScroll: true });
    }
    if (hadMenu && back(hadMenu) && !bar.contains(document.activeElement)) back(hadMenu).focus({ preventScroll: true });
  }
  function openMenu(trigger, where) {
    var bar = trigger.closest(".wm"), win = bar.closest(".win"), k = bar._k, panel = trigger.nextElementSibling;
    dismissWindowMenu();
    if (!win.classList.contains("focus")) focus(k, !!APPS[k]);
    closeStart();
    // State (checks, disabled rows, the Maximise/Restore label, topic lists) is read again from the page on every open.
    var m = menuTree(k).menus.filter(function (x) { return x.id === trigger.dataset.menu; })[0];
    if (m) fillPanel(panel, m);
    windowMenu = trigger;
    rove(bar, trigger);
    panel.hidden = false;
    panel.style.setProperty("--wm-anchor", trigger.offsetLeft + "px");
    trigger.setAttribute("aria-expanded", "true");
    var items = $$(".wm-item", panel);
    if (where && items.length) items[where === "last" ? items.length - 1 : 0].focus({ preventScroll: true });
    else trigger.focus({ preventScroll: true });
  }
  function leaveBar(bar) {
    var win = bar.closest(".win"), to = barReturn;
    barReturn = null;
    bar.classList.remove("wm-kb");
    if (to && to.isConnected && win.contains(to) && !bar.contains(to)) to.focus({ preventScroll: true });
    else backToContent(win);
  }
  function activate(btn, e) {
    if (btn.getAttribute("aria-disabled") === "true") return;
    var it = btn._item, bar = btn.closest(".wm"), el = bar.closest(".win"), trigger = windowMenu;
    // The command runs with focus on its menu, so a dialog it opens returns there on close. Only a command
    // that left focus on the menu (Maximize, a view toggle) hands it back to the content after a click.
    dismissWindowMenu(true);
    bar.classList.remove("wm-kb");
    barReturn = null;
    if (it && it.run) it.run();
    if (e && e.detail && trigger && document.activeElement === trigger) backToContent(el);
  }
  function bindWindowMenus(bar, k, el) {
    bar._k = k;
    renderBar(bar, k);
    bar.addEventListener("click", function (e) {
      var trigger = e.target.closest(".wm-trigger"), item = e.target.closest(".wm-item");
      if (item) { activate(item, e); return; }
      if (!trigger) return;
      if (windowMenu === trigger) {
        dismissWindowMenu(!e.detail);
        if (e.detail) backToContent(el);
      } else openMenu(trigger, e.detail ? null : "first");
    });
    // WebKit can focus the window instead of the pressed button and dismiss the panel before click.
    // Button clicks already manage focus; leave keyboard focus and touch scrolling native.
    bar.addEventListener("mousedown", function (e) {
      if (e.button === 0 && e.target.closest("button")) e.preventDefault();
    });
    // XP: with one menu open, pointing at another title opens that one; pointing at a row makes it the hot row.
    bar.addEventListener("mouseover", function (e) {
      if (!matchMedia("(hover:hover)").matches || !windowMenu || !bar.contains(windowMenu)) return;
      if (bar.classList.contains("wm-kb")) return;   // a menu opened by key under a parked pointer keeps its focus
      var trigger = e.target.closest(".wm-trigger"), item = e.target.closest(".wm-item");
      if (trigger && trigger !== windowMenu) openMenu(trigger);
      else if (item && item.parentElement.contains(document.activeElement) && document.activeElement !== item) item.focus({ preventScroll: true });
    });
    bar.addEventListener("mousemove", function (e) { if (e.movementX || e.movementY) bar.classList.remove("wm-kb"); });   // a real pointer move hands the menu back to the mouse
    bar.addEventListener("focusout", function (e) { if (!bar.contains(e.relatedTarget)) bar.classList.remove("wm-kb"); });
    bar.addEventListener("keydown", function (e) {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      var key = e.key, trigger = e.target.closest(".wm-trigger"), item = e.target.closest(".wm-item");
      var triggers = $$(".wm-trigger", bar);
      var stop = function () { e.preventDefault(); e.stopPropagation(); };
      var step = function (list, from, d) { return list[(list.indexOf(from) + d + list.length) % list.length]; };
      if (key !== "Tab") bar.classList.add("wm-kb");
      if (key === "Tab") { if (windowMenu && bar.contains(windowMenu)) dismissWindowMenu(true); bar.classList.remove("wm-kb"); return; }
      var current = trigger || (item && item.parentElement.previousElementSibling);
      if (!current) return;
      if (key === "ArrowRight" || key === "ArrowLeft" || (trigger && (key === "Home" || key === "End"))) {
        stop();
        var next = key === "Home" ? triggers[0] : key === "End" ? triggers[triggers.length - 1] : step(triggers, current, key === "ArrowRight" ? 1 : -1);
        if (item || windowMenu === trigger) openMenu(next, item ? "first" : null);
        else { rove(bar, next); next.focus({ preventScroll: true }); }
        return;
      }
      if (key === "Escape") {
        stop();
        if (windowMenu && bar.contains(windowMenu)) dismissWindowMenu(true); else leaveBar(bar);
        return;
      }
      if (trigger) {
        if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
          stop();
          if ((key === "Enter" || key === " ") && windowMenu === trigger) { dismissWindowMenu(true); return; }
          openMenu(trigger, key === "ArrowUp" ? "last" : "first");
          return;
        }
        if (key.length === 1) {
          var hit = triggers.filter(function (t) { return t.dataset.ak === key.toLowerCase(); })[0];
          if (hit) { stop(); openMenu(hit, "first"); }
        }
        return;
      }
      var items = $$(".wm-item", item.parentElement);
      if (key === "ArrowDown" || key === "ArrowUp") { stop(); step(items, item, key === "ArrowDown" ? 1 : -1).focus({ preventScroll: true }); return; }
      if (key === "Home" || key === "End") { stop(); items[key === "Home" ? 0 : items.length - 1].focus({ preventScroll: true }); return; }
      if (key === "Enter" || key === " ") { stop(); activate(item); return; }
      if (key.length === 1 && /\S/.test(key)) {
        stop();
        var k1 = key.toLowerCase(), byKey = items.filter(function (b) { return b.dataset.ak === k1; });
        if (byKey.length === 1) { activate(byKey[0]); return; }
        // Type-ahead: the next row whose label starts with the letter.
        var from = items.indexOf(item), ring = items.slice(from + 1).concat(items.slice(0, from + 1));
        var hit2 = ring.filter(function (b) { return ($(".lb", b).textContent || "").trim().toLowerCase().indexOf(k1) === 0; })[0] || byKey[0];
        if (hit2) hit2.focus({ preventScroll: true });
      }
    });
  }
  function dismissOutsideWindowMenu(e) {
    if (windowMenu && !windowMenu.parentElement.contains(e.target)) dismissWindowMenu();
  }
  document.addEventListener("pointerdown", dismissOutsideWindowMenu, true);
  document.addEventListener("focusin", dismissOutsideWindowMenu);
  // F10 / Alt+Shift+M: the bar becomes active (first title focused, access keys underlined); again or Esc goes back.
  function activateBar(k) {
    var rec = open.get(k); if (!rec) return;
    if (PHONE()) { phoneMenu(k); return; }
    var bar = $(".wm", rec.el), first = bar && $(".wm-trigger", bar);
    if (!first) return;
    if (bar.contains(document.activeElement)) { dismissWindowMenu(); leaveBar(bar); return; }
    barReturn = document.activeElement;
    bar.classList.add("wm-kb");
    rove(bar, first);
    first.focus({ preventScroll: true });
  }
  /* Phone: no bar. ⋯ in the title bar opens the same tree as a bottom sheet (titles as headings, 44 px rows). */
  function phoneMenu(k) {
    var tree = menuTree(k), rows = [], en = lang === "en";
    if (!tree.menus.length) return;
    var menus = tree.menus.slice().sort(function (a, b) { return (b.phoneFirst ? 1 : 0) - (a.phoneFirst ? 1 : 0); });
    var html = '<h2 class="wms-t">' + esc(title(k)) + "</h2>" + menus.map(function (m, i) {
      var id = "wms-" + (++nextMenuId);
      return '<div class="wms-g" role="group" aria-labelledby="' + id + '"><h3 id="' + id + '">' + esc(MENUS.label(tx(m.label)).text) + "</h3>" +
        m.items.map(function (it) {
          if (it.type === "sep") return "";
          rows.push(it);
          var state = it.type === "check" || it.type === "radio" ? ' aria-pressed="' + !!(it.checked && it.checked()) + '"' : "";
          var off = it.enabled && !it.enabled() ? ' aria-disabled="true"' : "";
          var box = state ? '<i class="wms-ck' + (it.type === "radio" ? " r" : "") + '" aria-hidden="true"></i>' : "";
          return '<button type="button" class="wms-row" data-row="' + (rows.length - 1) + '"' + state + off + ">" + box + "<span>" + esc(MENUS.label(tx(it.label)).text) + "</span></button>";
        }).join("") + "</div>";
    }).join("") + '<div class="acts"><button type="button" class="xpbtn" data-x>' + esc(L.close || (en ? "Close" : "Schließen")) + "</button></div>";
    var s = sheet({ cls: "wms", label: (en ? "Menu: " : "Menü: ") + title(k), html: html });
    s.addEventListener("click", function (e) {
      var b = e.target.closest("[data-row]"); if (!b || b.getAttribute("aria-disabled") === "true") return;
      closeSheet();
      var it = rows[+b.dataset.row]; if (it && it.run) it.run();
    });
  }
  /* F1, ? and Help → Keyboard shortcuts: generated from the same tree, plus the app's own keys and the window keys. */
  function showShortcuts(k) {
    var tree = menuTree(k), en = lang === "en";
    if (tree.shortcuts && tree.shortcuts()) return;
    var row = function (text, keys) { return "<tr><td>" + esc(text) + "</td><td>" + [].concat(keys).map(function (c) { return "<kbd>" + esc(MENUS.fmt(c, lang, MAC)) + "</kbd>"; }).join(" / ") + "</td></tr>"; };
    var group = function (name, rows) { return rows.length ? '<tbody><tr><th colspan="2" scope="colgroup">' + esc(name) + "</th></tr>" + rows.join("") + "</tbody>" : ""; };
    var body = tree.menus.map(function (m) {
      return group(MENUS.label(tx(m.label)).text, m.items.filter(function (it) { return it.keys && it.id !== "keys" && it.id !== "min" && it.id !== "max" && it.id !== "close"; })
        .map(function (it) { return row(MENUS.label(tx(it.label)).text.replace(/ …$/, ""), it.keys); }));
    }).join("") + group(en ? "In this window" : "In diesem Fenster", (tree.extra || []).map(function (x) { return row(tx(x[0]), x[1]); })) +
      group(en ? "All windows" : "Alle Fenster", MENUS.global.map(function (x) { return row(tx(x[0]), x[1]); }));
    var name = (en ? "Keyboard shortcuts · " : "Tastenkürzel · ") + title(k);
    sheet({ cls: "dlg wmkeys", label: name, html: "<h2>" + esc(name) + '</h2><div class="wmk-scroll"><table class="wmk"><thead><tr><th scope="col">' + (en ? "Command" : "Befehl") +
      '</th><th scope="col">' + (en ? "Keys" : "Tasten") + "</th></tr></thead>" + body + '</table></div><div class="acts"><button type="button" class="xpbtn go" data-x>OK</button></div>' });
  }
  function showAbout(k) {
    var en = lang === "en", info = MENUS && MENUS.about[k], build = assetVersion();
    var s = sheet({ cls: "dlg wmabout", label: (en ? "About " : "Über ") + title(k), html: '<div class="hero">' + (icon16(k) || "") + "<h2>" + esc(title(k)) + "</h2>" +
      (info ? "<p>" + esc(tx(info)) + "</p>" : "") + '<p class="wmb">' + (en ? "Part of NwebOS" : "Teil von NwebOS") + (build ? " · Build " + esc(build) : "") + '</p></div><div class="acts"><button type="button" class="xpbtn go" data-x>OK</button></div>' });
    var hero = $(".hero svg", s); if (hero) { hero.setAttribute("width", "48"); hero.setAttribute("height", "48"); }
  }
  // Alt+Shift+H: everything minimised; again restores what was open.
  var shownDesktop = null;
  function toggleDesktop() {
    var visible = []; open.forEach(function (o, key) { if (!o.el.classList.contains("min")) visible.push(key); });
    if (visible.length) { shownDesktop = visible; visible.forEach(function (key) { minimize(key); }); return; }
    var back = (shownDesktop || []).filter(function (key) { return open.has(key); }); shownDesktop = null;
    back.forEach(function (key) { restore(key); focus(key, false); });
    if (back.length) { var t = back[back.length - 1]; focus(t); open.get(t).el.focus({ preventScroll: true }); }
  }
  function focusedWindow() { var hit = null; open.forEach(function (o, key) { if (o.el.classList.contains("focus") && !o.el.classList.contains("min")) hit = key; }); return hit; }
  /* Window keys (scope rules in docs/nwebos-menus.md): Alt+Shift chords and F-keys from anywhere on the desktop,
     menu-item keys only in the focused window, plain keys only outside text fields. Returns true when it took the key. */
  function windowKeys(e) {
    if (!MENUS || desk.hidden || $(".shx") || $("dialog[open]") || (e.getModifierState && e.getModifierState("AltGraph"))) return false;
    var k = focusedWindow(), t = e.target, inField = editable(t), rec = k && open.get(k);
    var inWin = rec && (rec.el.contains(t) || t === document.body || t === document.documentElement);
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (MAC && inField) return false;   // Option+Shift types characters on a Mac
      var c = e.code;
      if (c === "KeyW") { cycleWindows(-1); return true; }
      if (c === "KeyH") { toggleDesktop(); return true; }
      if (c === "KeyS") { sb.click(); return true; }
      if (!k) return false;
      if (c === "KeyM") { activateBar(k); return true; }
      if (c === "ArrowDown") { minimize(k); return true; }
      if (c === "ArrowUp") { if (rec.toggleMax) rec.toggleMax(); return true; }
      if (c === "KeyX") { close(k); return true; }
      if (c === "KeyL") {
        var link = null; menuTree(k).menus.forEach(function (m) { m.items.forEach(function (it) { if (it.id === "copy-link" && (!it.enabled || it.enabled())) link = it; }); });
        if (!link) return false;   // no guessing a URL: a preview window's address carries a token
        link.run();
        return true;
      }
    }
    if (!k || !inWin) return false;
    var plain = !e.ctrlKey && !e.altKey && !e.metaKey;
    if (plain && !e.shiftKey && e.key === "F10") { activateBar(k); return true; }
    if (plain && !e.shiftKey && e.key === "F1") { showShortcuts(k); return true; }
    if (plain && e.key === "?" && !inField && !t.closest(".wm")) { showShortcuts(k); return true; }
    if (t.closest && t.closest(".wm")) return false;
    if (inField || /^(Shift|Control|Alt|Meta|AltGraph|CapsLock)$/.test(e.key)) return false;   // typing and bare modifiers never match: skip building the tree
    var hit = null;
    menuTree(k).menus.forEach(function (m) {
      m.items.forEach(function (it) {
        if (hit || !it.keys || it.handled || it.native) return;
        if (it.scope === "bare" ? (inField || !plain) : inField) return;
        if (MENUS.matches(it.keys, e, MAC)) hit = it;
      });
    });
    if (!hit || (hit.enabled && !hit.enabled())) return false;
    hit.run();
    return true;
  }
  function cycleWindows(d) {
    var ks = []; open.forEach(function (_, k) { ks.push(k); }); if (!ks.length) return;
    var n = ks[(ks.indexOf(topWindow()) + d + ks.length) % ks.length]; restore(n); focus(n); open.get(n).el.focus();
  }

  // Only scroll the task strip. Revealing a tab must not move the zoomed page.
  function showTask(btn) {
    if (!btn || PHONE() || tb.childElementCount < 2 || tb.scrollWidth <= tb.clientWidth) return;
    var bar = tb.getBoundingClientRect(), box = btn.getBoundingClientRect();
    if (box.left < bar.left) tb.scrollLeft -= Math.ceil(bar.left - box.left);
    else if (box.right > bar.right) tb.scrollLeft += Math.ceil(box.right - bar.right);
  }
  if (window.ResizeObserver) new ResizeObserver(function () {
    showTask($(".tbb:focus-visible", tb) || $(".tbb.on", tb));
  }).observe(tb);
  tb.addEventListener("keydown", function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !e.target.matches(".tbb")) return;
    var next;
    if (e.key === "ArrowRight") next = e.target.nextElementSibling || tb.firstElementChild;
    else if (e.key === "ArrowLeft") next = e.target.previousElementSibling || tb.lastElementChild;
    else if (e.key === "Home") next = tb.firstElementChild;
    else if (e.key === "End") next = tb.lastElementChild;
    else return;
    e.preventDefault();
    next.focus({ preventScroll: true });
    showTask(next);
  });

  function focus(k, doPush, keepLayer) {
    var w = open.get(k); if (!w) return;
    if (windowMenu && !w.el.contains(windowMenu)) dismissWindowMenu();
    if (!w.btn.classList.contains("on")) showTask(w.btn);
    open.forEach(function (o) { o.el.classList.remove("focus"); o.btn.classList.remove("on"); o.btn.setAttribute("aria-selected", "false"); });
    if (!keepLayer) w.el.style.zIndex = ++z;
    w.el.classList.add("focus"); w.btn.classList.add("on"); w.btn.setAttribute("aria-selected", "true"); markMin(w, false);
    $("#mtitle").textContent = title(k) || w.title;
    if (doPush !== false && APPS[k]) push(k);
    if (k === "chirp" || newsWindow) checkChangelog(false);
  }
  function topWindow() { var best = null; open.forEach(function (o, k) { if (!o.el.classList.contains("min") && (!best || +o.el.style.zIndex > +open.get(best).el.style.zIndex)) best = k; }); return best; }
  function workspaceHeight() { return innerHeight - (parseFloat(getComputedStyle(wins).bottom) || 0); }
  function clampPos(x, y, w, h, gap = 10) {
    var maxY = workspaceHeight() - h - gap;
    return [Math.max(0, Math.min(x, innerWidth - Math.min(w, innerWidth) - gap)), Math.max(0, Math.min(y, maxY))];
  }
  /* Picture windows (the Gallery, data-fill) open as big as the screen allows, beside the desktop icons, and fill the
     workspace on an upright tablet or a narrow screen. They follow a rotation until the visitor moves, resizes or
     maximises them by hand (data-fill="auto" until then). */
  function iconEdge() {
    var right = 0;
    [].slice.call(document.querySelectorAll("#desk .dicons > *")).forEach(function (i) {
      var r = i.getBoundingClientRect();
      if (r.width && r.left < innerWidth / 2) right = Math.max(right, r.right);
    });
    return right ? Math.round(right) + 12 : 186;   // before the desktop shows: two icon columns
  }
  function fillGeom() {
    var ws = workspaceHeight(), x0 = iconEdge(), room = innerWidth - x0 - 16;
    if (innerHeight > innerWidth || room < 760 || ws < 440) return { max: true };
    var w = Math.min(room, 1480), h = Math.min(ws - 20, 1040);
    return { max: false, w: w, h: h, x: x0 + Math.round((room - w) / 2), y: Math.max(0, Math.round((ws - h) / 2)) };
  }
  function refill(o) {
    var g = fillGeom(), el = o.el;
    el.classList.toggle("max", !!g.max);
    if (!g.max) { el.style.width = g.w + "px"; el.style.height = g.h + "px"; el.style.setProperty("--x", g.x + "px"); el.style.setProperty("--y", g.y + "px"); }
    if (o.mxSet) o.mxSet();
  }
  // The workspace changes size when a phone rotates, browser zoom changes or the taskbar grows.
  // Keep the requested window size for a larger screen, but move its controls back into reach.
  if (window.ResizeObserver) new ResizeObserver(function (entries) {
    var bounds = entries[0].contentRect;
    if (PHONE() || !bounds.width || !bounds.height) return;
    open.forEach(function (o) {
      if (o.el.dataset.fill === "auto") { refill(o); return; }
      var style = o.el.style;
      var x = parseFloat(style.getPropertyValue("--x")) || 0, y = parseFloat(style.getPropertyValue("--y")) || 0;
      style.setProperty("--x", Math.max(0, Math.min(x, bounds.width - parseFloat(style.width))) + "px");
      style.setProperty("--y", Math.max(0, Math.min(y, bounds.height - parseFloat(style.height))) + "px");
    });
  }).observe(wins);
  // Reading windows with little in them (one blog post, an empty bin) open as tall as their content, so they
  // do not end in a blank white panel. They never grow past their default height and never shrink below 220px.
  var FIT = { blog: 1, writing: 1, trash: 1, about: 1 };
  var fitLater = null;
  function fitWindow(el, pos) {
    if (PHONE() || el.classList.contains("max") || el.classList.contains("min")) return;
    var full = parseFloat(el.style.height);
    el.style.height = "auto";
    // offsetHeight ignores the opening animation's scale(); getBoundingClientRect() made every window 10% too short.
    var natural = el.offsetHeight && el.offsetHeight + 1;
    // A direct link opens its window before the desktop is shown, where nothing can be measured: the start-up fits it.
    if (!natural) { el.style.height = full + "px"; fitLater = function () { fitWindow(el, pos); save(); }; return; }
    var next = natural && full - natural >= 32 ? Math.max(220, natural) : full;
    el.style.height = next + "px";
    if (next !== full) { var q = clampPos(pos[0], pos[1], parseFloat(el.style.width), next); el.style.setProperty("--y", q[1] + "px"); }
  }
  function realApp(k) { return APPS[k] && k !== "notfound" && k !== "admin" && k !== "blog-edit"; }
  function windowControl(k) {
    if (NwebOS.unlock && realApp(k) && Array.from(open.keys()).filter(realApp).length > 1) NwebOS.unlock("manager");
  }
  /* The Blog list and the post reader are one browser frame (T-100): a page opened from the other takes its place and size. */
  var FRAME = { blog: "blog-post", "blog-post": "blog" };
  function frameOf(k, opt) {
    var o = FRAME[k] && open.get(FRAME[k]);
    if (!o || opt.restore || PHONE() || !o.el.classList.contains("focus") || o.el.classList.contains("min")) return null;
    return { pos: [parseFloat(o.el.style.getPropertyValue("--x")) || 0, parseFloat(o.el.style.getPropertyValue("--y")) || 0], w: parseFloat(o.el.style.width) || o.el.offsetWidth, h: parseFloat(o.el.style.height) || o.el.offsetHeight, max: o.el.classList.contains("max") };
  }
  function openWin(k, opt) {
    opt = opt || {};
    restoringWindows.delete(k);
    if (!opt.restore) closeStart();
    var frame = frameOf(k, opt);
    if (frame && !open.has(k)) { opt.pos = frame.pos; opt.w = frame.w; opt.h = frame.h; opt.max = frame.max; }
    else if (frame) {
      var fe = open.get(k).el;
      fe.style.setProperty("--x", frame.pos[0] + "px"); fe.style.setProperty("--y", frame.pos[1] + "px");
      fe.style.width = frame.w + "px"; fe.style.height = frame.h + "px";
      if (fe.classList.contains("max") !== frame.max) { var fr = open.get(k); if (fr.toggleMax) fr.toggleMax(); }
    }
    // A phone on its side (or any very short screen) has no room for a floating window: fill the workspace.
    if (!opt.restore && !open.has(k) && !PHONE() && workspaceHeight() < 440) opt.max = true;
    if (open.has(k)) {
      var existing = open.get(k);
      if (opt.restore) return existing;
      restore(k); focus(k, !opt.noPush);
      if (!opt.noPush && !opt.restore && realApp(k)) NwebOS.unlock?.("boot");
      if (opt.opener) {
        existing.opener = opt.opener;
        existing.el.focus({ preventScroll: true });
      }
      return existing;
    }
    var src = APPS[k];
    var el = document.createElement("section"); el.className = "win" + (opt.quiet || RM ? "" : " opening"); el.setAttribute("role", "dialog"); el.setAttribute("aria-label", opt.title || title(k)); el.tabIndex = -1;
    var w = opt.w || +(src && src.dataset.w || 360), h = opt.h || +(src && src.dataset.h || 220);
    var dxy = src && src.dataset.x ? [+src.dataset.x, +src.dataset.y] : null;
    var d = opt.pos || (OSS && dxy) || DEF[k] || dxy || [120 + 30 * (seq % 8), 60 + 24 * (seq % 8)]; seq++;
    var fill = !!(src && src.hasAttribute("data-fill") && (opt.fill || !opt.restore && !opt.pos && !opt.w));
    if (fill && !PHONE()) { var fg = fillGeom(); if (fg.max) opt.max = true; else { w = fg.w; h = fg.h; d = [fg.x, fg.y]; opt.pos = d; } }
    if (src && src.dataset.menu === "no") opt.menu = false;
    // Only allocate a menu row when an app contributes commands of its own.
    var hasMenu = opt.menu !== false && !!L.menu && !!MENUS && !!(MENUS.defs[k] || src && src.dataset.edit);
    var editPath = src && src.dataset.edit;
    var prefersEditMenu = k === "chirp" || k === "about" || k === "portfolio";
    var showEditButton = editPath && (!prefersEditMenu || !hasMenu);
    var edit = editPath ? function () {
      sound.click();
      // Chirp edits what is on screen: guestbook moderation from the Guestbook filter, release notes elsewhere.
      var target = k === "chirp" && $(".chirp", el)?.dataset.f === "guestbook" ? (lang === "en" ? "/en" : "") + "/admin/guestbook" : editPath;
      var opening = openUrl(target);
      if (prefersEditMenu) opening.then(function (key) {
        var editor = open.get(key);
        // A reused editor is raised by openUrl without moving keyboard focus.
        if (editor && editor.el.classList.contains("focus")) editor.el.focus({ preventScroll: true });
      });
    } : null;
    var p = clampPos(d[0], d[1], w, h, opt.pos ? 0 : 10);   // a window left at the edge stays exactly there
    el.style.setProperty("--x", p[0] + "px"); el.style.setProperty("--y", p[1] + "px"); el.style.width = w + "px"; el.style.height = Math.min(h, workspaceHeight() - 10) + "px";   /* short laptop screens: the window fits above the taskbar, its content scrolls */
    var ico = opt.icon || icon16(k), tt = esc(opt.title || title(k));
    el.innerHTML = '<header class="wt">' + ico + '<span class="tt">' + tt + '</span>' +
      (showEditButton ? '<button type="button" class="wb ed" data-editgo="' + esc(editPath) + '" aria-label="' + (lang === "en" ? "Edit" : "Bearbeiten") + '">' + '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="' + (L.sprite || "/design/nwebos-icons.svg") + '#i-pen"/></svg>' + '<span>' + (lang === "en" ? "Edit" : "Bearbeiten") + "</span></button>" : "") +
      (hasMenu ? '<button type="button" class="wb more" aria-haspopup="dialog" aria-label="' + (lang === "en" ? "Menu" : "Menü") + '"><span aria-hidden="true">⋯</span></button>' : "") +
      '<button type="button" class="wb mn" aria-label="' + esc(L.minimize) + '">–</button><button type="button" class="wb mx" aria-label="' + esc(L.maximize) + '">' + ic2("max") + '</button><button type="button" class="wb x" aria-label="' + esc(L.close) + '"><span class="wbt">×</span>' + ic2("close") + '</button></header>' + (hasMenu ? '<div class="wm"></div>' : '') + '<div class="wc"></div><span class="wr" aria-hidden="true"></span>';
    var wc = $(".wc", el);
    if (src && src.hasAttribute("data-live")) { el.classList.add("live"); while (src.firstChild) wc.appendChild(src.firstChild); }   /* edition: moved, not cloned — the page scripts' handlers and ids stay */
    else if (src) [].slice.call(src.cloneNode(true).childNodes).forEach(function (n) { if (!(n.classList && n.classList.contains("nojs-h"))) wc.appendChild(n); });
    else wc.innerHTML = opt.html || "";
    wins.appendChild(el);
    var btn = document.createElement("button"); btn.type = "button"; btn.className = "tbb"; btn.setAttribute("role", "tab");
    btn.title = opt.title || title(k);
    btn.setAttribute("aria-selected", "false");
    btn.innerHTML = ico + "<span>" + tt + "</span>"; tb.appendChild(btn);
    var rec = { instance: seq, el: el, btn: btn, title: opt.title || title(k), opener: opt.opener }; open.set(k, rec);
    el.addEventListener("animationend", function () { el.classList.remove("opening", "restoring"); });
    el.addEventListener("pointerdown", function () { focus(k, !el.classList.contains("focus") && !!APPS[k]); }, true);
    el.addEventListener("focusin", function (e) { if (wc.contains(e.target)) lastInContent.set(el, e.target); });
    btn.onclick = function (e) {
      sound.click();
      if (el.classList.contains("focus")) minimize(k);
      else if (k === "portfolio") openUrl(pathOf(k));
      else {
        restore(k); focus(k);
        if (k === "terminal") el.focus({ preventScroll: true });
        else if (e.detail) backToContent(el);
      }
    };
    $(".x", el).onclick = function () { close(k); };
    var edb = $(".wb.ed", el); if (edb) edb.onclick = edit;
    $(".mn", el).onclick = function (e) { minimize(k, false, e.detail > 0); };
    var mxb = $(".mx", el), mxSet = function () { var m = el.classList.contains("max"); mxb.setAttribute("aria-label", m ? L.restoreWin : L.maximize); mxb.title = m ? L.restoreWin : ""; mxb.innerHTML = ic2(m ? "restore" : "max"); };
    function toggleMax() { el.classList.toggle("max"); delete el.dataset.fill; mxSet(); save(); windowControl(k); }
    mxb.onclick = function (e) { toggleMax(); if (e.detail) backToContent(el); };
    rec.edit = edit; rec.toggleMax = toggleMax; rec.mxSet = mxSet;
    if (fill) el.dataset.fill = "auto";
    var menuBar = $(".wm", el);
    if (menuBar) {
      bindWindowMenus(menuBar, k, el);
      $(".wb.more", el).onclick = function () { phoneMenu(k); };
      // New content (a refreshed folder, a publication, a mounted module) rebuilds the bar; an open menu stays open.
      rec.refreshMenus = function () {
        var opener = sheetOpener && menuBar.contains(sheetOpener) && sheetOpener.closest(".wm-group") ? $(".wm-trigger", sheetOpener.closest(".wm-group")).dataset.menu : null;
        renderBar(menuBar, k);
        if (opener) sheetOpener = $('.wm-trigger[data-menu="' + opener + '"]', menuBar) || el;
      };
    }
    var bar = $(".wt", el);
    bar.addEventListener("dblclick", function (e) { if (!e.target.closest(".wb")) toggleMax(); });
    drag(bar, el, false); drag($(".wr", el), el, true);
    if (opt.restore) {
      el.style.zIndex = opt.layer;
      if (keepDesktop) opt.min = true;
    }
    if (opt.min) { el.classList.add("min"); markMin(rec, true); }
    if (opt.max) { el.classList.add("max"); mxSet(); }
    if (!opt.quiet) sound.open();
    if (!opt.min && !opt.restore) focus(k, !opt.noPush);
    // Only an actual workspace reload without a direct link needs a default
    // foreground window. A click has already raised its target above this layer.
    if (opt.restore && !opt.min && !deep && topWindow() === k) {
      focus(k, false, true);
      history.replaceState({ k: k }, "", pathOf(k));
      syncLangLinks();
    }
    if (!opt.quiet && !opt.min) el.focus({ preventScroll: true });
    if (k === "chirp") guestbook(el);
    mount(k, el, opt.keyboardLaunch);
    if (!opt.restore && !opt.h && FIT[k]) fitWindow(el, p);
    if (!opt.restore && realApp(k)) NwebOS.unlock?.("boot", { quiet: !!opt.noPush });
    save();
    return rec;
  }
  function drag(handle, el, resize) {
    handle.addEventListener("pointerdown", function (e) {
      if (PHONE() || e.button !== 0 || e.target.closest(".wb") || (!resize && el.classList.contains("max"))) return;
      e.preventDefault(); handle.setPointerCapture(e.pointerId);
      var x0 = parseFloat(el.style.getPropertyValue("--x")), y0 = parseFloat(el.style.getPropertyValue("--y")), w0 = el.offsetWidth, h0 = el.offsetHeight, sx = e.clientX, sy = e.clientY;
      var mv = function (ev) {
        var dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (resize) {
          el.style.width = Math.min(wins.clientWidth - x0, Math.max(260, w0 + dx)) + "px";
          el.style.height = Math.min(wins.clientHeight - y0, Math.max(160, h0 + dy)) + "px";
        } else {
          el.style.setProperty("--x", Math.max(0, Math.min(wins.clientWidth - w0, x0 + dx)) + "px");
          el.style.setProperty("--y", Math.max(0, Math.min(wins.clientHeight - h0, y0 + dy)) + "px");
        }
      };
      var up = function (ev) { handle.removeEventListener("pointermove", mv); handle.removeEventListener("pointerup", up); handle.removeEventListener("pointercancel", up); if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) delete el.dataset.fill; save(); };
      handle.addEventListener("pointermove", mv); handle.addEventListener("pointerup", up); handle.addEventListener("pointercancel", up);
    });
  }
  // once on animationend, with a timer fallback (background tabs may not paint)
  function after(el, fn) { var d = false; var go = function () { if (!d) { d = true; fn(); } }; el.addEventListener("animationend", go, { once: true }); setTimeout(go, 320); }
  /* a minimised window's task button is "parked" (flat, outlined) and says so to screen readers; the label span stays first */
  function markMin(o, on) {
    o.btn.classList.toggle("min", on);
    var v = $(".vh[data-min]", o.btn);
    if (on && !v) o.btn.insertAdjacentHTML("beforeend", '<small class="vh" data-min> ' + (L.minimised || "") + "</small>");   /* not a span: the label span stays the only one */
    else if (!on && v) v.remove();
  }
  function toBtn(k) { var o = open.get(k), r = (DOCK() && $("[data-wins]") || o.btn).getBoundingClientRect(); o.el.style.setProperty("--mx", r.left + "px"); o.el.style.setProperty("--my", r.top - 40 + "px"); }
  function minimize(k, fromHistory, byPointer) {
    var o = open.get(k); if (!o) return; toBtn(k);
    if (!fromHistory) windowControl(k);
    if (windowMenu && o.el.contains(windowMenu)) dismissWindowMenu();
    var done = function () {
      o.el.classList.remove("mining"); o.el.classList.add("min"); o.el.classList.remove("focus"); o.btn.classList.remove("on"); markMin(o, true);
      o.btn.setAttribute("aria-selected", "false");
      if (k === "chirp") checkChangelog(false);
      var t = topWindow();
      if (!t) keepDesktop = true;
      if (t) focus(t, false); else $("#mtitle").textContent = "NwebOS";
      document.title = pageTitle(t);
      // The title bar's minimise button was clicked: keep typing in the window that comes forward.
      if (byPointer && t && !PHONE() && (o.el.contains(document.activeElement) || document.activeElement === document.body)) backToContent(open.get(t).el);
      else if (o.el.contains(document.activeElement) || document.activeElement === o.btn || document.activeElement === document.body) {
        // On a full strip the next app may have scrolled the old button out of view.
        var target = DOCK() ? $("[data-home]") : t && tb.scrollWidth > tb.clientWidth ? open.get(t).btn : o.btn;
        target.focus({ preventScroll: true });
        if (target === o.btn) showTask(target);
      }
      history.replaceState({ k: t || "" }, "", pathOf(t)); syncLangLinks(); save();
    };
    if (RM || PHONE()) return done();
    o.el.classList.add("mining"); after(o.el, done);
  }
  function restore(k) { var o = open.get(k); if (!o || !o.el.classList.contains("min")) return; toBtn(k); o.el.classList.remove("min"); markMin(o, false); if (!RM) o.el.classList.add("restoring"); save(); }
  function close(k, fromHistory) {
    var o = open.get(k); if (!o) return;
    if (!fromHistory) windowControl(k);
    open.delete(k); o.btn.remove(); sound.close();
    if (k === "chirp") checkChangelog(false);
    if (windowMenu && o.el.contains(windowMenu)) dismissWindowMenu();
    if (MODS[k] && MODS[k].unmount) { try { MODS[k].unmount($(".wc", o.el)); } catch (e) {} }
    var done = function () { var s0 = APPS[k]; if (s0 && s0.hasAttribute("data-live")) { var wc0 = $(".wc", o.el); while (wc0 && wc0.firstChild) s0.appendChild(wc0.firstChild); } o.el.remove(); };
    if (RM) done(); else { o.el.classList.add("closing"); after(o.el, done); }
    syncInert();   /* before focus moves: an inert icon list cannot take it */
    var t = topWindow();
    if (!t) keepDesktop = true;
    if (t) focus(t, false); else $("#mtitle").textContent = "NwebOS";
    var opener = o.opener;
    var target = opener && opener.getClientRects().length && !opener.closest("[inert]") ? opener : t ? open.get(t).el : $(".dicon");
    if (target) target.focus({ preventScroll: true });
    if (!fromHistory) history.replaceState({ k: t && APPS[t] ? t : "" }, "", pathOf(t && APPS[t] ? t : ""));
    document.title = pageTitle(t && APPS[t] ? t : null);
    syncLangLinks();
    save();
  }
  function dialog(t, msg) {
    if (PHONE()) { var s = sheet({ cls: "dlg", label: t, html: '<div class="hero">' + icon16("about").replace(/width="\d+" height="\d+"/, 'width="56" height="56"') + "<h2>" + t + "</h2><p>" + msg + '</p></div><div class="acts"><button type="button" class="xpbtn go" data-x>OK</button></div>' }); return s; }
    return openWin("dlg" + (++seq), { title: t, w: 320, h: 170, menu: false, icon: icon16("about"), pos: [innerWidth / 2 - 160, innerHeight / 2 - 120], noPush: true,
      html: '<div class="pad" style="display:flex;gap:12px;align-items:flex-start">' + icon16("about").replace('width="16" height="16"', 'width="32" height="32"') + '<p style="margin:0;font-size:13px">' + msg + '</p></div><p class="btns pad" style="justify-content:flex-end;padding-top:0"><button type="button" class="xpbtn" data-closewin>OK</button></p>' });
  }

  /* ---------- start menu ---------- */
  function closeStart() { sm.hidden = true; sb.setAttribute("aria-expanded", "false"); }
  sb.onclick = function (e) { e.stopPropagation(); sound.click(); var o = sm.hidden; sm.hidden = !o; sb.setAttribute("aria-expanded", String(o)); if (o) { statusBalloon(false); queueSessionCheck(true); var f = $("#smq", sm) || $("a,button", sm); if (f) f.focus(); } };
  /* search (start menu, phone home): windows, mc wiki and links from the page, blog posts from /api/blog on first use */
  var IDX = (L.idx || []).slice(), blogP;  // undefined before first use, null after a failed read
  /* edition: <script type="application/json" id="os-index"> = rows {t,d,p|url,ic,kw}; the page's windows come first */
  var XI = OSS && $("#os-index"); if (XI) { try { IDX = Object.keys(APPS).map(function (k) { return { t: title(k), d: "App", p: APPS[k].dataset.path ? pathOf(k) : "", ic: k, kw: k + " " + (APPS[k].dataset.kw || ""), k: k }; }).concat(JSON.parse(XI.textContent)); } catch (e) {} }
  var norm = function (x) { return String(x).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); };
  // Keep the public index separate from static entries. A superseded response
  // must never append a post the editor has since withdrawn or renamed.
  var blogRows = [], searchViews = [];
  function redrawSearch() { searchViews.forEach(function (draw) { draw(); }); }
  function loadBlog() {
    if (blogP) return;
    var request = fetch(lang === "en" ? "/api/blog?lang=en" : "/api/blog", {
      credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer"
    }).then(function (r) {
      if (!r.ok) throw new Error("Blog search unavailable");
      return r.json();
    }).then(function (j) {
      if (request !== blogP) return;
      blogRows = j.posts.filter(function (q) { return q.status === "published"; }).map(function (q) {
        return { t: q.title, d: "Blog · " + new Date(q.published_at).toLocaleDateString(L.lang === "en" ? "en-GB" : "de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" }), p: (L.lang === "en" ? "/en" : "") + "/blog/" + q.slug, ic: "blog", kw: [q.category].concat(q.tags || []).join(" ") + " " + (q.summary || "") };
      });
      redrawSearch();
    }).catch(function () { if (request === blogP) blogP = null; });
    blogP = request;
  }
  function find(q) { q = norm(q.trim()); if (!q) return []; var parts = q.split(/\s+/); /* title hits first, then windows of this site before links out */
    var all = function (h) { return parts.every(function (x) { return h.indexOf(x) >= 0; }); };
    return IDX.concat(blogRows).map(function (r, i) { var t = norm(r.t); return { r: r, i: i, s: all(t) ? 0 : all(t + " " + norm(r.kw + " " + r.d)) ? 2 : 9 }; }).filter(function (x) { return x.s < 9; })
      .sort(function (a, b) { return (a.s + (a.r.url ? 1 : 0)) - (b.s + (b.r.url ? 1 : 0)) || a.i - b.i; }).slice(0, 8).map(function (x) { return x.r; }); }
  var desktopScene = $(".desktop-scene", desk), searchWink = $(".search-wink", desk);
  var searchMotion = null, searchWinkTimer;
  function clearSearchWink() {
    clearTimeout(searchWinkTimer);
    searchWink.removeAttribute("data-counter");
    searchWink.removeAttribute("data-compact");
    searchWink.style.removeProperty("--counter-top");
    searchWink.replaceChildren();
    if (searchMotion) { searchMotion.cancel(); searchMotion = null; }
  }
  function stopCounter() {
    if (searchWink?.hasAttribute("data-counter")) clearSearchWink();
  }
  // The broken counter in the Recycle Bin. The paws live above the windows,
  // so you can still see the landing with a maximised app behind Start.
  function showCounter(reduced) {
    var paw = '<path fill="#f3f5ff" stroke="#111a38" stroke-width="1.5" d="M2 19v-2h2v-1h3v1h1v-1h3v1h3v1h2v4h-1v1h-2v1h-1v2H6v-2H4v-1H3v-2H2Z"/>' +
      '<path fill="#9eb1e5" d="M3 20h1v2h2v1h7v1h-2v1H7v-2H5v-1H3Z"/>' +
      '<path fill="#df718a" d="M4 18h2v2H4zM8 17h2v2H8zM12 18h2v2h-2zM7 21h1v-1h2v1h1v2H7z"/>';
    searchWink.dataset.counter = reduced ? "still" : "bounce";
    // On iOS the keyboard can cover half the layout viewport. Fit both
    // numbers and the caption on one line in the space that's actually left.
    var view = window.visualViewport;
    if (view && view.height < (PHONE() ? 405 : 220)) {
      searchWink.setAttribute("data-compact", "");
      searchWink.style.setProperty("--counter-top", Math.round(view.offsetTop + Math.max(12, view.height - 70)) + "px");
    }
    searchWink.innerHTML = [
      "M6 1h7v2H7v1H6v2h6v1h1v5h-1v1H5v-1H4V3h1V2h1ZM6 8v3h5V8Z",
      "M4 1h10v4h-1v2h-1v2h-1v2h-1v2H7v-2h1V9h1V7h1V5h1V4H4Z"
    ].map(function (digit, i) {
      return '<svg viewBox="0 0 18 27" aria-hidden="true" shape-rendering="crispEdges">' +
        '<path fill="#12204a" stroke="#12204a" stroke-width="2" transform="translate(0 1)" d="' + digit + '"/>' +
        '<path fill="' + (i ? "#ffca37" : "#7bf0fc") + '" stroke="#12204a" stroke-width="2" paint-order="stroke" fill-rule="evenodd" d="' + digit + '"/>' +
        '<g transform="' + (i ? "translate(18 0) scale(-1 1)" : "") + '">' + paw + '</g></svg>';
    }).join("") + "<b>" + (lang === "en" ? "Still 67." : "Immer noch 67.") + "</b>";
    tone(392, 0, .13, "triangle", .034);
    tone(523, .16, .15, "triangle", .034);
  }
  function playSearchEgg(query) {
    if (!desktopScene || (query !== "barrelroll" && query !== "67")) return false;
    var roll = query === "barrelroll";
    var reduced = R.classList.contains("rm") || matchMedia("(prefers-reduced-motion: reduce)").matches || !desktopScene.animate;
    clearSearchWink();
    if (roll) NwebOS.unlock?.("spin");
    else showCounter(reduced);
    if (roll && reduced) searchWink.textContent = lang === "en" ? "One barrel roll, in spirit. ↻" : "Eine Fassrolle in Gedanken. ↻";
    if (reduced || !roll) searchWinkTimer = setTimeout(clearSearchWink, reduced ? 3000 : 2400);
    if (!reduced) {
      var frames = roll ? [{ transform: "rotate(0turn)" }, { transform: "rotate(1turn)" }] : [
        { transform: "none", easing: "ease-out" },
        { transform: "scale(1.04) rotate(.75deg)", easing: "ease-in-out", offset: .25 },
        { transform: "scale(1.04) rotate(-.75deg)", easing: "ease-in", offset: .75 },
        { transform: "none" }
      ];
      searchMotion = desktopScene.animate(frames,
        { duration: roll ? 700 : 600, easing: roll ? "ease-in-out" : "linear", iterations: roll ? 1 : 3 });
      searchMotion.onfinish = function () { if (this === searchMotion) searchMotion = null; };
    }
    return true;
  }
  function bindSearch(inp, list, after) {
    if (!inp || !list) return;
    var sel = 0, res = [];
    /* phone audit A1: header "N Treffer", icon tile, the query marked, a kind chip (App / Blog / Wiki ↗︎ / Link ↗︎),
       a chevron; no hits = an empty card with chips; focused but empty (home only) = "Schnell öffnen" chips */
    var EN = L.lang === "en", home = list.id === "hres";
    var SUG = L.sug || [["blog", "Blog", "/blog"], ["chirp", "Chirp", "/chirp"], ["guestbook", EN ? "Guestbook" : "Gästebuch", "/chirp?tab=guestbook"], ["music", EN ? "Music" : "Musik", "/music"], ["minecraft", "Minecraft", "https://mc.nwebnotfound.dev/"]];
    var el = function (tag, cls, txt) { var x = document.createElement(tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };
    var chips = function (n) {
      var li = el("li", "sugg");
      SUG.slice(0, n).forEach(function (s) { var c = el("button", "chip"); c.type = "button"; c.dataset.sug = s[2]; c.innerHTML = icon16(s[0]); c.appendChild(document.createTextNode(s[1])); li.appendChild(c); });
      return li;
    };
    var kindOf = function (r) { return r.url ? (/wiki/i.test(r.d) ? "Wiki ↗︎" : "Link ↗︎") : /^Blog/.test(r.d || "") ? "Blog" : "App"; };
    var mark = function (b, t, q) {
      var i = t.toLowerCase().indexOf(q.toLowerCase());
      if (!q || i < 0) { b.textContent = t; return; }
      b.append(document.createTextNode(t.slice(0, i)), el("mark", "", t.slice(i, i + q.length)), document.createTextNode(t.slice(i + q.length)));
    };
    var draw = function () {
      var q = inp.value.trim();
      res = find(inp.value);
      if (desktopScene && inp.value === "67") res.unshift({counter:true});
      sel = Math.min(sel, Math.max(0, res.length - 1));
      list.replaceChildren();
      if (!q) {
        list.hidden = !(home && document.activeElement === inp);
        if (!list.hidden) { list.appendChild(el("li", "rh", EN ? "Quick open" : "Schnell öffnen")); list.appendChild(chips(5)); }
      } else {
        list.hidden = false;
        if (!res.length) {
          var no = el("li", "none"); no.innerHTML = icon16("notfound") || icon16("about");
          no.appendChild(el("b", "", (EN ? "Nothing found for “" : "Nichts gefunden für „") + q + (EN ? "”" : "“")));
          no.appendChild(el("small", "", EN ? "Try one of these:" : "Versuch’s mit einem von diesen:"));
          list.appendChild(no); list.appendChild(chips(4));
        } else {
          var rh = el("li", "rh"); rh.appendChild(el("span", "", res.length + " " + (EN ? (res.length === 1 ? "result" : "results") : "Treffer"))); list.appendChild(rh);
        }
        res.forEach(function (r, i) {
          var li = el("li"), b = el("button"), tile = el("span", "tile"), sp = el("span"), bt = el("b"), kd = kindOf(r);
          b.type = "button"; b.dataset.i = i; if (i === sel) b.className = "on";
          if (r.counter) {
            b.dataset.visitorCounter = "";
            var meter = el("span", "odometer");
            meter.setAttribute("aria-hidden", "true");
            for (var digit of "000067") meter.appendChild(el("i", "", digit));
            sp.append(el("b", "", EN ? "Visitor counter" : "Besucherzähler"),
              el("small", "", EN ? "Stuck at 67. Give it a nudge!" : "Klemmt bei 67. Mal anstupsen!"));
            b.append(meter, sp);
            li.appendChild(b); list.appendChild(li);
            return;
          }
          tile.innerHTML = icon16(r.ic); mark(bt, r.t, q);
          sp.append(bt, el("small", "", kd === "App" ? (r.url ? r.d : (EN ? "opens as a window" : "öffnet als Fenster")) : r.d));
          b.append(tile, sp, el("span", "kind", kd), el("i", "go"));
          li.appendChild(b); list.appendChild(li);
        });
      }
      var mid = $(".smmid", sm); if (list.id === "smres" && mid) mid.hidden = !list.hidden;
    };
    var form = inp.closest(".hsearch");
    var leave = function () { if (!form) return; stopCounter(); inp.value = ""; form.classList.remove("focus", "has"); desk.classList.remove("searching"); list.hidden = true; inp.blur(); };
    if (form) {
      inp.addEventListener("focus", function () { form.classList.add("focus"); desk.classList.add("searching"); draw(); });
      inp.addEventListener("input", function () { form.classList.toggle("has", !!inp.value); });
      $(".clr", form).addEventListener("click", function () { stopCounter(); inp.value = ""; form.classList.remove("has"); inp.focus(); draw(); });
      $(".cnl", form).addEventListener("click", leave);
      /* focus left the search (Tab, a tap elsewhere) with nothing typed: the home screen comes back */
      form.addEventListener("focusout", function (e) {
        if (form.contains(e.relatedTarget)) return;
        /* late enough that a tap on a chip (iOS doesn't focus buttons) still lands */
        setTimeout(function () { if (!form.contains(document.activeElement) && !inp.value) { form.classList.remove("focus", "has"); desk.classList.remove("searching"); list.hidden = true; } }, 250);
      });
      list.addEventListener("mousedown", function (e) { if (e.target.closest("button")) e.preventDefault(); });   // keep the field focused
    }
    list.addEventListener("click", function (e) {
      var c = e.target.closest("[data-sug]"); if (!c) return; e.stopPropagation();
      if (/^https?:/.test(c.dataset.sug)) window.open(c.dataset.sug, "_blank", "noopener"); else openUrl((EN ? "/en" : "") + c.dataset.sug);
      leave(); if (after) after();
    });
    /* a search row with an address: another site opens in a new tab; in an edition (data-os-nav="page") a same-site
       address loads its page and a row with `sw` switches OS (public/design/nwebos-mc.js) */
    var openRow = function (r) {
      var u = new URL(r.url, location.href);
      if (OSNAV && u.origin === location.origin) location.href = u.href;
      else if (OSNAV && r.sw && window.NwebOSSwitch) window.NwebOSSwitch(u.href, r.sw);
      else window.open(r.url, "_blank", "noopener");
    };
    /* phone: the bar's search button only shows while an app covers the launcher (main edition); otherwise focus returns to Home */
    var searchTrigger = function () { if (!form) return DOCK() && $("[data-msearch]") || sb; var m = $("[data-msearch]"); return m && m.getClientRects().length ? m : $("[data-home]"); };
    var go = function (r, keyboardLaunch) {
      if (!r) return;
      if (r.counter) { playSearchEgg("67"); return; }
      stopCounter();
      if (r.url) openRow(r); else if (r.k) activateApp(r.k, null, { opener: searchTrigger(), keyboardLaunch: keyboardLaunch }); else openUrl(r.p);
      if (form) leave(); else { inp.value = ""; draw(); }
      if (after) after();
    };
    // Some mobile keyboards send search or submit without a keydown, others
    // send both. Only an explicit submission of this exact number plays it.
    var lastCounter = -Infinity, composing = false;
    function submitSearch() {
      if (composing) return;
      if (desktopScene && inp.value === "67") {
        if (sel > 0) return go(res[sel], true);
        var now = performance.now();
        if (now - lastCounter < 160) return;
        lastCounter = now;
      }
      if (!playSearchEgg(inp.value)) go(res[sel], true);
    }
    inp.addEventListener("compositionstart", function () { composing = true; });
    inp.addEventListener("compositionend", function () { composing = false; });
    inp.addEventListener("search", function () { if (desktopScene && inp.value === "67") submitSearch(); });
    if (form) form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!OSNAV) submitSearch();   // the phone keyboard can submit without a keydown
    });
    searchViews.push(function () { if (inp.value.trim()) draw(); });
    inp.addEventListener("focus", loadBlog);
    inp.addEventListener("input", function () {
      stopCounter();
      lastCounter = -Infinity;
      sel = 0; draw(); if (inp.value.trim()) loadBlog();
    });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { sel = Math.min(res.length - 1, sel + 1); draw(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!e.repeat) submitSearch(); }
      else if (e.key === "Escape" && (!OSNAV || inp.value || form)) {
        stopCounter();
        if (form) leave(); else { inp.value = ""; draw(); if (!OSNAV) closeStart(); }
        if (!OSNAV) searchTrigger().focus({ preventScroll: true });
        e.stopPropagation();
      }
    });
    list.addEventListener("click", function (e) { var b = e.target.closest("[data-i]"); if (b) { e.stopPropagation(); go(res[+b.dataset.i], e.detail === 0); } });
  }
  bindSearch($("#smq"), $("#smres"), closeStart); bindSearch($("#hq"), $("#hres"));
  document.addEventListener("click", function (e) {
    if (!sm.hidden && !e.target.closest("#startm,#startb,[data-msearch]")) closeStart();
    var retryBlog = e.target.closest("[data-blog-retry]");
    if (retryBlog) { refreshReader(retryBlog.dataset.blogRetry); return; }
    var op = e.target.closest("[data-open]");
    if (op && !op.classList.contains("dicon") && (op.tagName === "BUTTON" || (!e.ctrlKey && !e.metaKey && !e.shiftKey))) { e.preventDefault(); activateApp(op.dataset.open, op.href, { opener: sb, keyboardLaunch: e.detail === 0 }); return; }
    /* an internal link inside the desktop opens its window instead of reloading the page */
    var a = e.target.closest("#desk a[href]");
    if (a && a.matches("[data-p3-lang], .rd a[hreflang]")) { save(); return; }
    if (a && a.closest(".lang") && a.getAttribute("hreflang")) { a.setAttribute("href", langHref(a.getAttribute("hreflang"))); save(); return; }
    if (a && !OSNAV && !a.classList.contains("dicon") && !a.hasAttribute("data-close") && !a.hasAttribute("data-ch-f") && !a.hasAttribute("data-ch-view") && !a.hasAttribute("data-ch-prof-go") && !a.hasAttribute("data-ch-back") && !a.target && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) { var lu = new URL(a.href, location.href); if (osPath(lu) && !a.closest(".lang")) { e.preventDefault(); closeStart(); openUrl(lu.href, a.hasAttribute("data-fresh") ? { fresh: true } : null); return; } }
    var cl = e.target.closest("[data-close]"); if (cl && cl.closest(".win")) { e.preventDefault(); var w0 = cl.closest(".win"); open.forEach(function (o, k) { if (o.el === w0) close(k); }); return; }
    var cw = e.target.closest("[data-closewin]"); if (cw) { var w = cw.closest(".win"); open.forEach(function (o, k) { if (o.el === w) close(k, true); }); return; }
    var egg = e.target.closest("[data-egg]"); if (egg) { closeStart(); if (eggs[egg.dataset.egg]) eggs[egg.dataset.egg](); }
    if (!e.target.closest(".dicon")) $$(".dicon.sel").forEach(function (d) { d.classList.remove("sel"); });
  });
  function logoutSheet() {   /* always show the sheet for a real session (a GET of the logout address never signs out by itself) */
    if (!me) { eggs.logout(); return; }
    var en = lang === "en";
    var s = sheet({ cls: "ask", label: en ? "Sign out?" : "Abmelden?", html: '<div class="hero"><img alt="" width="56" height="56" style="border-radius:50%;border:2px solid var(--edge)" src="' + escH(avatarOf(me)) + '"><h2>' + (en ? "Sign out?" : "Abmelden?") + "</h2><p>" + escH((en ? "You are signed in as " : "Du bist als ") + me.name + (en ? "." : " angemeldet.")) + '</p></div><div class="acts two"><button type="button" class="xpbtn" data-x>' + (en ? "Cancel" : "Abbrechen") + '</button><button type="button" class="xpbtn go" data-yes>' + (en ? "Sign out" : "Abmelden") + "</button></div>" });
    fallbackAvatar($("img", s));
    $("[data-yes]", s).addEventListener("click", function () { closeSheet(); eggs.logout(); });
  }
  /* A2: the phone has no tray or start menu: the avatar pill opens the quick sheet (account, day/night, sound, language) */
  function quickSheet() {
    var en = lang === "en", useMe = !!me, n = night(), path = bare(location.pathname);
    var av = useMe ? avatarOf(me) : GUEST_AV;
    /* phone audit row 56 / profile v3: the whole account card is the link — "Mein Profil ›" or "Anmelden ›" */
    var acct = useMe ? '<a class="acct" href="' + (en ? "/en" : "") + '/profile" data-qopen><img alt="" src="' + escH(av) + '"><span><b>' + (en ? "My profile" : "Mein Profil") + "</b><small>" + escH(me.name) + " · " + (en ? "games, badges, settings" : "Spiele, Abzeichen, Einstellungen") + "</small></span><em>›</em></a>"
      : '<a class="acct" href="' + escH(L.login + encodeURIComponent(location.origin + (en ? "/en" : "") + "/profile")) + '"><img alt="" src="' + escH(GUEST_AV) + '"><span><b>' + (en ? "Sign in" : "Anmelden") + "</b><small>" + (en ? "with Discord · for profile and guestbook" : "mit Discord · für Profil und Gästebuch") + "</small></span><em>›</em></a>";
    /* Nils' status, when set: phones can reread it here after the balloon is gone */
    var stb = $("#tstb"), stA = stb && $("a", stb), stT = stb && $("[data-since]", stb);
    var stRow = stb ? '<p class="qst">' + $(".bh svg", stb).outerHTML + "<span><b>Nils</b> " + escH($(".bt", stb).textContent) + "</span>" +
      (stT ? "<time>" + escH(stT.textContent) + "</time>" : "") +
      (stA ? '<a href="' + escH(stA.getAttribute("href")) + '"' + (stA.target ? ' target="_blank" rel="noopener"' : " data-qopen") + ">" + escH(stA.textContent) + "</a>" : "") + "</p>" : "";
    var s = sheet({ cls: "qs", label: en ? "Quick menu" : "Schnellmenü", html: acct + stRow +
      '<div class="tiles"><button type="button" class="tile2" data-qtheme aria-pressed="' + n + '"><span>' + (n ? (en ? "Night" : "Nacht") : (en ? "Day" : "Tag")) + "<small>" + (en ? "Tap to switch" : "Tippen zum Wechseln") + '</small></span></button>' +
      '<button type="button" class="tile2" data-qsound aria-pressed="' + (!muted) + '"><span>' + (muted ? (en ? "Sound off" : "Ton aus") : (en ? "Sound on" : "Ton an")) + "<small>" + (en ? "Clicks and start jingle" : "Klicks und Start-Jingle") + "</small></span></button>" +
      '<div class="seg3"><span>' + (en ? "Language" : "Sprache") + '</span><a href="' + escH(langHref("de")) + '" hreflang="de"' + (en ? "" : ' aria-current="true"') + '>Deutsch</a><a href="' + escH(langHref("en")) + '" hreflang="en"' + (en ? ' aria-current="true"' : "") + ">English</a></div></div>" +
      '<ul class="rows">' + ($("#adm-q") ? $("#adm-q").innerHTML : "") + '<li>' + (OSS   /* the Block Edition keeps its own server changelog; the main site has Chirp */
        ? '<a href="' + (en ? "/en" : "") + '/changelog" data-qopen>' + icon16("changelog") + (en ? "What’s new" : "Neuigkeiten")
        : '<a href="' + (en ? "/en" : "") + '/chirp" data-qopen>' + icon16("chirp") + "Chirp") + "<em>›</em></a></li>" +
      (L.awards ? '<li><a href="' + (en ? "/en" : "") + '/profile?tab=badges" data-qopen data-awards>' + icon16("awards") + (en ? "Achievements" : "Abzeichen") + "<em>›</em></a></li>" : "") +
      '<li><button type="button" data-qabout>' + icon16("about") + (OSS ? (en ? "About NwebOS" : "Über NwebOS") : (en ? "Desktop settings" : "Desktop anpassen")) + "<em>›</em></button></li>" +
      '<li><a href="https://github.com/NwebNotFound" rel="noopener" target="_blank">' + icon16("terminal") + "GitHub<em>↗︎</em></a></li></ul>" +
      '<div class="bot">' + (useMe ? '<button type="button" class="xpbtn dz" data-qlogout>' + (en ? "Sign out" : "Abmelden") + "</button>" : '<button type="button" class="xpbtn ghost" data-x>' + (en ? "Close" : "Schließen") + "</button>") + '<button type="button" class="xpbtn ghost" data-qoff>' + (en ? "Shut down" : "Herunterfahren") + "</button></div>" });
    fallbackAvatar($(".acct img", s));
    s.addEventListener("click", function (e) {
      var la = e.target.closest("a[hreflang]");
      if (la) { la.setAttribute("href", langHref(la.getAttribute("hreflang"))); save(); return; }
      var b = e.target.closest("[data-qtheme],[data-qsound],[data-qabout],[data-qlogout],[data-qoff],[data-qopen],[data-qprofile]"); if (!b) return;
      if (b.hasAttribute("data-qtheme")) { thm.click(); var nn = night(); b.setAttribute("aria-pressed", String(nn)); b.firstChild.firstChild.textContent = nn ? (en ? "Night" : "Nacht") : (en ? "Day" : "Tag"); return; }
      if (b.hasAttribute("data-qsound")) { snd.click(); b.setAttribute("aria-pressed", String(!muted)); b.firstChild.firstChild.textContent = muted ? (en ? "Sound off" : "Ton aus") : (en ? "Sound on" : "Ton an"); return; }
      e.preventDefault(); closeSheet();
      if (b.hasAttribute("data-qabout")) eggs["about-os"]();
      else if (b.hasAttribute("data-qlogout")) logoutSheet();
      else if (b.hasAttribute("data-qoff")) eggs.shutdown();
      else openUrl(b.getAttribute("href"));
    });
  }
  // Desktop backgrounds are a device preference. Preview in the monitor
  // before applying, including when a full-screen window covers the wallpaper.
  const scene = desk.querySelector(".desktop-scene");
  const pet = desk.querySelector("[data-hill-cat]");
  const papers = lang === "en"
    ? { meadow:"Meadow", studio:"Hillside Studio", solid:"Solid blue" }
    : { meadow:"Wiese", studio:"Studio am Hang", solid:"Einfarbig blau" };
  let quip = 0, speechTimer;
  function fitCat() {
    if (!pet || !scene) return;
    const w=scene.clientWidth,h=scene.clientHeight, portrait=w<=h;
    const [iw,ih,cx,cy,anchorX,anchorY]=portrait ? [224,432,65,377,.52,.85] : [512,288,319,233,.65,.74];
    const scale=Math.max(w/iw,h/ih);
    const pan=parseFloat(getComputedStyle(scene).getPropertyValue("--studio-pan")) || 0;
    const x=Math.round(cx*scale+(w-iw*scale)*anchorX)+pan, naturalY=Math.round(cy*scale+(h-ih*scale)*anchorY);
    // Keep the fence and its cat above the taskbar on short phones and wide displays.
    const bar=$(".task").offsetHeight;
    const shift=Math.max(-bar, Math.min(0, h-bar-naturalY-34));
    const y=naturalY+shift;
    scene.style.setProperty("--studio-shift",shift+"px");
    const behindShortcut=Array.from(scene.querySelectorAll(".dicon")).some(el=>{
      const r=el.getBoundingClientRect();
      return r.left<x+22 && r.right>x-22 && r.top<y+22 && r.bottom>y-22;
    });
    pet.hidden = scene.dataset.paper!=="studio" || x<22 || x>w-22 || y<30 || y+22>h-bar || behindShortcut;
    scene.style.setProperty("--cat-x", x+"px");
    scene.style.setProperty("--cat-y", y+"px");
    $("[data-cat-talk]",scene).textContent="";
  }
  function displaySettings() {
    const en=lang==="en", title=en?"Desktop settings":"Desktop anpassen";
    if (sm.contains(document.activeElement) || document.activeElement===document.body) {
      (DOCK() ? $("[data-quick]") : sb)?.focus({preventScroll:true});
    }
    const current=scene.dataset.paper;
    const choices=Object.assign({}, papers, current==="gallery" ? { gallery: en ? "Gallery picture" : "Galerie-Bild" } : {});
    const box=sheet({ cls:"display-options",label:title,html:
      '<h2>'+icon16("about")+title+'</h2><div class="wall-crt" aria-hidden="true"><div data-sample="'+current+'"></div></div>'+
      '<fieldset><legend>'+(en?"Wallpaper":"Hintergrundbild")+'</legend>'+
      Object.entries(choices).map(([id,name])=>'<label><input type="radio" name="wall" value="'+id+'" '+(current===id?"checked":"")+'>'+name+'</label>').join("")+
      '</fieldset><p>'+(en?"NwebOS by Nils · Saved in this browser":"NwebOS von Nils · In diesem Browser gespeichert")+'</p>'+
      '<div class="acts two"><button type="button" class="xpbtn go" data-save-paper>OK</button><button type="button" class="xpbtn" data-x>'+(en?"Cancel":"Abbrechen")+'</button></div>'
    });
    box.querySelector("input:checked").focus({preventScroll:true});
    box.querySelector("[data-sample]").style.setProperty("--gallery-wall",scene.style.getPropertyValue("--gallery-wall"));
    box.onchange=()=>{
      const option=box.querySelector("input:checked");
      box.querySelector("[data-sample]").dataset.sample=option.value;
      option.focus({preventScroll:true});
    };
    box.querySelector("[data-save-paper]").onclick=()=>{
      const picked=box.querySelector("input:checked").value, value=picked==="gallery" ? scene.dataset.gallery : picked;
      showPaper(value);
      store.set("wallpaper",value);
      window.NwebSync?.touch("desk");
      closeSheet();
      fitCat();
    };
  }
  // A Gallery picture as wallpaper (T-99): "g:<folder>/<slug>" or "gp:" for pixel art. Only its address is stored;
  // /api/gallery/wall/ answers with the picture while it is public and allowed as a wallpaper (else the plain colour shows).
  const GALLERY_WALL=/^gp?:([a-z0-9][a-z0-9-]{0,39})\/([a-z0-9][a-z0-9-]{0,79})$/;
  function showPaper(value) {
    const g=GALLERY_WALL.exec(value || "");
    if (g) {
      scene.dataset.paper="gallery";
      scene.dataset.gallery=value;
      scene.style.setProperty("--gallery-wall",'url("/api/gallery/wall/'+g[1]+"/"+g[2]+'")');
      scene.classList.toggle("wall-px", value.startsWith("gp:"));
      return;
    }
    delete scene.dataset.gallery;
    scene.style.removeProperty("--gallery-wall");
    scene.classList.remove("wall-px");
    scene.dataset.paper=Object.hasOwn(papers,value) ? value : "meadow";
  }
  const paperValue=()=>scene.dataset.paper==="gallery" ? scene.dataset.gallery : scene.dataset.paper;
  /* The Gallery's "Set as wallpaper": a built-in paper id or a gallery picture. True when it was applied. */
  window.NwebOS.setWallpaper = function (value) {
    if (!scene || OSS || !pet || !(Object.hasOwn(papers,value) || GALLERY_WALL.test(value || ""))) return false;
    showPaper(value);
    store.set("wallpaper",value);
    window.NwebSync?.touch("desk");
    fitCat();
    return true;
  };
  if (scene && !OSS && pet) {
    showPaper(store.get("wallpaper"));
    // Another device chose a wallpaper (nwebos-sync.js stored it).
    document.addEventListener("nwebos:sync", e=>{
      const next=store.get("wallpaper");
      if (e.detail?.ns === "desk" && next && next !== paperValue() && (Object.hasOwn(papers,next) || GALLERY_WALL.test(next))) { showPaper(next); fitCat(); }
    });
    const watch=new ResizeObserver(fitCat);
    watch.observe(scene);
    watch.observe($(".dicons", scene));
    watch.observe($(".task"));
    scene.addEventListener("contextmenu", e=>{
      if (e.target.closest("a,button,input") || PHONE() || e.shiftKey) return;
      e.preventDefault();
      closeStart();
      displaySettings();
    });
    pet.addEventListener("click",()=>{
      const note=$("[data-cat-talk]",scene);
      const lines=lang==="en" ? ["Prrrr…", "I walked across the keys. Nils kept the bassline.", "Try boop in Terminal."] :
        ["Schnurrr…", "Ich bin über die Tasten gelaufen. Nils hat den Bass behalten.", "Probier mal boop im Terminal."];
      note.textContent=lines[quip++%lines.length];
      clearTimeout(speechTimer);
      speechTimer=setTimeout(()=>{ note.textContent=""; },3500);
    });
  }
  var eggs = {
    logout: function () {
      store.set("loggedout", "1"); store.set("user", null);
      /* real Discord session: sign out with a same-origin POST (a GET only shows the confirmation page, audit #88),
         back to the desktop address, where the login screen shows (a window address opens its window directly) */
      if (me) { var f = document.createElement("form"); f.method = "post"; f.action = L.logoutUrl + encodeURIComponent(location.origin + (L.home || "/")); f.hidden = true; document.body.appendChild(f); f.submit(); return; }
      showLogin();
    },
    shutdown: function () { var off = $("#off"); off.hidden = false; desk.hidden = true; off.onclick = function () { off.hidden = true; showDesk(); }; },
    "about-os": function () {
      if (!OSS && desk.querySelector(".desktop-scene")) return displaySettings();
      var ed = OSS && $("#boot small"), T = function (d, e) { return lang === "en" ? e : d; };
      dialog(L.aboutOs, "<b>NwebOS" + (ed ? " · " + ed.textContent : "") + "</b><br>" +
        T("Nils’ Desktop im Browser. Öffne ein Programm oder durchsuche die Dateien im Terminal.", "Nils’s desktop in your browser. Open an app or explore the files in Terminal."));
    }
  };

  /* ---------- desktop icons: single click, touch or Enter opens; links without a window navigate ---------- */
  $$(".dicon").forEach(function (d) {
    d.addEventListener("click", function (e) {
      if (!d.dataset.open || (d.tagName === "A" && (e.ctrlKey || e.metaKey || e.shiftKey))) return;   // links out (Minecraft server) or new-tab click
      e.preventDefault();
      $$(".dicon.sel").forEach(function (x) { x.classList.remove("sel"); });
      activateApp(d.dataset.open, d.href, { opener: d, keyboardLaunch: e.detail === 0 });
    });
  });
  var qb = $("[data-quick]"); if (qb) qb.onclick = function () { sound.click(); queueSessionCheck(true); statusBalloon(false); quickSheet(); };
  function showHome() {
    keepDesktop = true;
    open.forEach(function (o, key) { if (!o.el.classList.contains("min")) minimize(key); });
  }
  $("[data-home]").onclick = function () {
    showHome();
    $("[data-home]").focus({ preventScroll: true });
  };
  /* Keep focus in the initiating tap on the main site so iOS can open its keyboard. */
  var ms = $("[data-msearch]"); if (ms) ms.onclick = function () {
    /* a phone on its side has no launcher field: the dock's Search opens the Start menu at its search field (T-76) */
    if (!PHONE() && DOCK()) { if (sm.hidden) sb.click(); else { closeStart(); ms.focus(); } return; }
    showHome();
    var focusSearch = function () { var q = $("#hq"); if (q) { q.focus(); q.scrollIntoView({ block: "nearest" }); } };
    if (OSNAV) setTimeout(focusSearch, 60); else focusSearch();
  };
  /* on its side the Search slot opens the Start menu, so its name says so (the visible label stays "Suche"/"Search") */
  if (ms && $("[data-wins]")) {
    var msName = function () { if (!PHONE() && DOCK()) ms.setAttribute("aria-label", lang === "en" ? "Search – Start menu" : "Suche – Startmenü"); else ms.removeAttribute("aria-label"); };
    msName(); var landMq = matchMedia(LANDQ); if (landMq.addEventListener) landMq.addEventListener("change", msName);
  }
  /* ---------- phone dock (T-76): a toolbar of four slots; Windows opens a sheet of the open windows ---------- */
  var dockBar = $(".mbar[role=toolbar]"), winsBtn = $("[data-wins]");
  function dockCount() {
    if (!winsBtn) return;
    var n = open.size, en = lang === "en", c = $("[data-wcount]", winsBtn);
    c.textContent = n > 99 ? "99+" : String(n); c.hidden = !n;
    winsBtn.setAttribute("aria-label", (en ? "Windows" : "Fenster") + (n ? ", " + n + (en ? " open" : " offen") : en ? ", none open" : ", keine offen"));
  }
  function winsRows() {
    var en = lang === "en", top = topWindow(), out = "";
    $$(".tbb", tb).forEach(function (btn) {   /* the task strip keeps the windows in opening order */
      var k = null; open.forEach(function (o, key) { if (o.btn === btn) k = key; }); if (k === null) return;
      var o = open.get(k), name = btn.title || o.title, icon = $("svg,img", btn), min = o.el.classList.contains("min");
      out += '<li><button type="button" class="wgo" data-wgo="' + escH(k) + '"' + (k === top ? ' aria-current="true"' : "") + ">" + (icon ? icon.outerHTML : "") +
        "<span>" + escH(name) + (min ? "<small>" + (en ? "minimised" : "minimiert") + "</small>" : k === top ? "<small>" + (en ? "in front" : "im Vordergrund") + "</small>" : "") + "</span></button>" +
        '<button type="button" class="wx" data-wclose="' + escH(k) + '" aria-label="' + escH((en ? "Close " : "Schließen: ") + name) + '"><span aria-hidden="true">×</span></button></li>';
    });
    return out;
  }
  function winsSheet() {
    var en = lang === "en", label = en ? "Open windows" : "Offene Fenster";
    var s = sheet({ cls: "wsh", label: label, html: "<h2>" + label + "</h2>" +
      '<ul class="wl" data-wlist>' + winsRows() + "</ul>" +
      '<p class="wnone"' + (open.size ? " hidden" : "") + ">" + (en ? "No windows are open. Tap an icon on the home screen to open one." : "Gerade ist kein Fenster offen. Tippe auf dem Startbildschirm ein Symbol an.") + "</p>" +
      '<div class="bot"><button type="button" class="xpbtn ghost" data-x>' + (en ? "Close" : "Schließen") + "</button></div>" });
    var list = $("[data-wlist]", s);
    if (!open.size) $("[data-x]", s).focus({ preventScroll: true });
    else { var cur = $(".wgo[aria-current]", s); if (cur) cur.focus({ preventScroll: true }); }
    s.addEventListener("click", function (e) {
      var go = e.target.closest("[data-wgo]"), x = e.target.closest("[data-wclose]");
      if (go) {
        var k = go.dataset.wgo, o = open.get(k); sound.click(); closeSheet(); if (!o) return;
        if (o.el.classList.contains("min")) restore(k);
        focus(k); o.el.focus({ preventScroll: true });
        return;
      }
      if (x) {
        var key = x.dataset.wclose, li = x.closest("li"), next = li.nextElementSibling || li.previousElementSibling, nk = next && $(".wgo", next).dataset.wgo;
        close(key);
        list.innerHTML = winsRows(); $(".wnone", s).hidden = !!open.size;
        var to = nk && $$(".wgo", list).filter(function (b) { return b.dataset.wgo === nk; })[0];
        (to || $("[data-x]", s)).focus({ preventScroll: true });
      }
    });
  }
  if (winsBtn) {
    winsBtn.onclick = function () { sound.click(); statusBalloon(false); winsSheet(); };
    new MutationObserver(dockCount).observe(tb, { childList: true });
    dockCount();
  }
  /* toolbar keys: one Tab stop, arrows move between the slots */
  if (dockBar && winsBtn) {
    var slots = $$(".dk", dockBar);
    var rove = function (b) { slots.forEach(function (x) { x.tabIndex = x === b ? 0 : -1; }); };
    rove(slots[0]);
    dockBar.addEventListener("focusin", function (e) { var b = e.target.closest(".dk"); if (b) rove(b); });
    dockBar.addEventListener("keydown", function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      var i = slots.indexOf(e.target.closest(".dk")), n = slots.length, to = null; if (i < 0) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") to = (i + 1) % n;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") to = (i + n - 1) % n;
      else if (e.key === "Home") to = 0;
      else if (e.key === "End") to = n - 1;
      if (to === null) return;
      e.preventDefault(); slots[to].focus();
    });
  }
  /* Phone: an open app covers the home screen, so its icons leave the Tab order (inert) until the app is minimized or closed. Home stays reachable. */
  function syncInert() { var ic = $(".dicons"); if (ic) ic.inert = !!(PHONE() && topWindow()); if (pet) pet.inert = !!(PHONE() && topWindow()); desk.classList.toggle("app-open", !!(PHONE() && topWindow())); }
  new MutationObserver(syncInert).observe(wins, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  matchMedia("(max-width:700px)").addEventListener("change", syncInert);   /* breakpoint only, no resize listener (perf budget) */

  /* ---------- keyboard ---------- */
  document.addEventListener("keydown", function (e) {
    if (!$("#boot").hidden) { skipBoot(); return; }
    // A native picker can leave focus on body. Let the modal receive
    // its cancel event before the desktop handles any window shortcuts.
    if (e.defaultPrevented || e.isComposing || ((e.key === "Escape" || e.altKey) && $("dialog[open]"))) return;
    if (e.key === "Escape") { if (tstb && !tstb.hidden) { e.preventDefault(); var fin = tstb.contains(document.activeElement) || document.activeElement === tst; statusBalloon(false); if (fin) statusBack(); return; } if (windowMenu) { e.preventDefault(); dismissWindowMenu(true); return; } if (!sm.hidden) { closeStart(); (DOCK() && $("[data-msearch]") || sb).focus(); return; } var t = topWindow(); if (t && !desk.hidden) close(t); }
    if (windowKeys(e)) { e.preventDefault(); return; }
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "w" || e.key === "W" || (e.code === "KeyW" && !editable(e.target)))) { e.preventDefault(); cycleWindows(e.shiftKey ? -1 : 1); }
  });

  /* ---------- tray: day/night shares summer-theme.js's choice; DE/EN are real links ---------- */
  var thm = $("#thm");
  var night = function () { var t = R.dataset.theme; return t === "summer-night" || (!t && matchMedia("(prefers-color-scheme: dark)").matches); };
  function syncTheme() { thm.setAttribute("aria-pressed", String(night())); R.toggleAttribute("data-night", night()); if (L.dayTip) thm.title = night() ? L.nightTip : L.dayTip; }
  thm.onclick = function () { var n = night() ? "summer-day" : "summer-night"; R.dataset.theme = n; try { localStorage.setItem("summer-theme", n); } catch (e) {} syncTheme(); sound.click(); savePref({ theme: n === "summer-night" ? "night" : "day" }); };
  syncTheme();
  var tick = function () { var t = new Date().toLocaleTimeString(lang === "en" ? "en-GB" : "de-DE", { hour: "2-digit", minute: "2-digit" }); $("#clock").textContent = t; $("#mclock").textContent = t; var qc = $("[data-qclock]"); if (qc) { qc.textContent = t; if (qb && L.quick && document.activeElement !== qb) qb.setAttribute("aria-label", t + " – " + L.quick); };   /* not while focused: a changing name is re-announced */
    /* the date as the clock's tooltip, in the visitor's local time like the clock itself (no timeZone) */
    var ck = $("#clock"); if (ck && !OSS) ck.title = new Date().toLocaleDateString(lang === "en" ? "en-GB" : "de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); };
  tick(); setTimeout(function () { tick(); setInterval(tick, 60000); }, 60000 - (Date.now() % 60000));

  /* ---------- Nils' status: tray icon + XP balloon (the markup only exists when a status is set) ---------- */
  var tst = $("#tst"), tstb = $("#tstb"), hideT, pinned = false, quietFocus = false;   /* pinned: opened by a click or tap, so leaving with the mouse keeps it */
  /* after Escape or the close box, focus goes back to the icon (phone: the mini tray) without opening the balloon again */
  function statusBack() { quietFocus = true; (DOCK() ? $("[data-quick]") : tst).focus({ preventScroll: true }); quietFocus = false; }
  function statusBalloon(open, auto) {
    if (!tstb) return;
    clearTimeout(hideT);
    var anchor = DOCK() ? $(".mme .mst") : tst;
    if (open && !anchor) open = false;
    tstb.hidden = !open; if (tst) tst.setAttribute("aria-expanded", String(open));
    if (!open) { pinned = false; return; }
    /* measured on every open, no resize listener (perf budget); the tail tip sits on the icon centre */
    var bar = $(".task").getBoundingClientRect(), a = anchor.getBoundingClientRect();
    var off = bar.right - (a.left + a.width / 2), right = Math.max(6, Math.round(off - 22));
    tstb.style.setProperty("--b-right", right + "px"); tstb.style.setProperty("--tail", Math.max(10, Math.round(off - right)) + "px");
    R.style.setProperty("--tstb-h", tstb.offsetHeight + 16 + "px");   /* an achievement notice stacks above the balloon */
    if (auto) hideT = setTimeout(function () { if (!tstb.matches(":hover,:focus-within")) statusBalloon(false); }, 8000);
  }
  function statusFirstSight() {   /* once per new status, after boot/login, never over Start or a sheet */
    if (!tstb || store.get("status-seen") === tstb.dataset.status) return;
    setTimeout(function () {
      if (desk.hidden || !sm.hidden || $(".shx") || store.get("status-seen") === tstb.dataset.status) return;
      store.set("status-seen", tstb.dataset.status); statusBalloon(true, true);
    }, 1500);
  }
  if (tstb) {
    var since = $("[data-since]", tstb), sd = since && new Date(since.getAttribute("datetime")), loc = lang === "en" ? "en-GB" : "de-DE";
    if (since) {
      if (isNaN(sd)) since.remove();
      else since.textContent = L.stSince + " " + (sd.toDateString() === new Date().toDateString()
        ? sd.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" })
        : sd.toLocaleDateString(loc, { day: "numeric", month: "short" }));
    }
    var leave = function () { if (pinned) return; hideT = setTimeout(function () { if (!tstb.matches(":hover") && !(tst && tst.matches(":hover")) && !tstb.contains(document.activeElement)) statusBalloon(false); }, 400); };
    if (tst) {
      /* a click after the hover opened it keeps it open (pins it); a second click closes it */
      tst.onclick = function () { if (!tstb.hidden && pinned) statusBalloon(false); else { statusBalloon(true); pinned = true; } };
      tst.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") statusBalloon(true); });
      tst.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") leave(); });
      tst.addEventListener("focus", function () { if (!quietFocus && tst.matches(":focus-visible")) statusBalloon(true); });
      tst.addEventListener("blur", function (e) { if (!tstb.contains(e.relatedTarget)) statusBalloon(false); });
    }
    /* the balloon follows the tray in the markup: Tab from the icon steps into it, and out of it to day/night */
    var inB = function () { return $$("a,button", tstb); };
    if (tst) tst.addEventListener("keydown", function (e) { if (e.key === "Tab" && !e.shiftKey && !tstb.hidden) { e.preventDefault(); inB()[0].focus(); } });
    tstb.addEventListener("keydown", function (e) {
      if (e.key !== "Tab" || !tst) return;
      var f = inB(), i = f.indexOf(document.activeElement);
      if (e.shiftKey && i === 0) { e.preventDefault(); tst.focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); statusBalloon(false); $("#thm").focus(); }
    });
    tstb.addEventListener("pointerenter", function () { clearTimeout(hideT); });
    tstb.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse" && !tstb.contains(document.activeElement)) leave(); });
    tstb.addEventListener("focusout", function (e) { if (e.relatedTarget && !tstb.contains(e.relatedTarget) && e.relatedTarget !== tst) statusBalloon(false); });
    $(".bx", tstb).onclick = function () { statusBalloon(false); statusBack(); };
    document.addEventListener("pointerdown", function (e) { if (!tstb.hidden && !e.target.closest("#tstb,#tst")) statusBalloon(false); }, true);
  }

  /* ---------- account (rule 10: the Discord avatar on the main site) ---------- */
  var GUEST_AV = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges"><rect width="16" height="16" fill="#ffd23f"/><rect x="3" y="5" width="10" height="7" fill="#fff6dc"/><rect x="5" y="7" width="2" height="2" fill="#1b2238"/><rect x="9" y="7" width="2" height="2" fill="#1b2238"/></svg>');
  /* edition: <html data-os-avatar="mc"> (Block Edition) shows the linked Minecraft head, Steve without a link, never the
     Discord picture (as the old mc nav); elsewhere the Discord avatar (https only) or the guest face */
  var MCAV = document.documentElement.dataset.osAvatar === "mc";
  function avatarOf(u) {
    if (MCAV) return "/mc-head/" + (u && u.mc_name && /^[A-Za-z0-9_]{1,16}$/.test(u.mc_name) ? u.mc_name : "MHF_Steve") + "/64?v=5";
    return u && /^https:\/\//.test(u.avatar || "") ? u.avatar : GUEST_AV;
  }
  function fallbackAvatar(img) {
    if (!img || MCAV || img.dataset.avFallback) return;
    img.dataset.avFallback = "1";
    img.addEventListener("error", function () { if (img.src !== GUEST_AV) img.src = GUEST_AV; });
  }
  // Dynamic Admin, Profile, quick menu and Guestbook images also need a local fallback.
  document.addEventListener("error", function (event) {
    var img = event.target;
    if (MCAV && img.tagName === "IMG" && img.matches("#smav,[data-qav],[data-me-av],.shx .acct img") && img.getAttribute("src") !== "/mc/heads/steve.png") {
      img.src = "/mc/heads/steve.png";
      return;
    }
    if (!MCAV && img.tagName === "IMG" && img.src !== GUEST_AV &&
        img.matches(".admin-me img,.admin-msg img,.ch-v .ch-av img,.p3 .dav,.p3 .p3-acc,.shx .acct img,.shx .hero img,[data-me-av]")) img.src = GUEST_AV;
  }, true);
  function setUser() {
    /* Account chrome (Start bar, phone quick menu, desktop shortcut) follows the confirmed Discord session, even if the shell was last opened as a guest. */
    var useMe = !!me;
    $("#smname").textContent = useMe ? me.name : L.guest;
    var av = $("#smav"); fallbackAvatar(av); av.src = useMe ? avatarOf(me) : GUEST_AV;
    if (OSS && !useMe) { var gt = $('[data-user="gast"]'), gb = gt && $("b", gt), gi = gt && $("img", gt); if (gb) $("#smname").textContent = gb.textContent; if (gi) av.src = gi.src; }   /* edition: guest name and avatar come from the login markup */
    var qa = $("[data-qav]"); if (qa) { fallbackAvatar(qa); qa.src = av.src; }
    var en = lang === "en", ta = $("[data-tacct]"), ps = $("[data-p3sub]");
    if (ps) ps.textContent = useMe ? (en ? "My profile ›" : "Mein Profil ›") : (en ? "Sign in ›" : "Anmelden ›");
    /* the tray account button: the Discord glyph signed out, the avatar signed in; both open the profile window */
    if (ta) {
      var name = useMe ? me.name : (en ? "Sign in" : "Anmelden");
      ta.setAttribute("aria-label", name);
      ta.title = useMe ? name + (en ? " · My profile" : " · Mein Profil") : L.signInDiscord || name;
      ta.classList.toggle("in", useMe);
      var g = $(".tguest", ta), img = $("img", ta);
      if (g) g.hidden = useMe;
      if (useMe) {
        if (!img) {
          img = document.createElement("img");
          img.alt = "";
          img.width = img.height = 18;
          fallbackAvatar(img);
          ta.prepend(img);
        }
        img.src = avatarOf(me);
      } else if (img) img.remove();
    }
    var qb2 = $("[data-quick]"); if (qb2) qb2.classList.toggle("in", useMe);
  }
  // A login can finish in another tab. Only a confirmed account change may
  // replace account-bound windows. A network error keeps the current desktop.
  let checkedSession = false, initialFailure = false, lastSessionCheck = 0, checking = false, checkAgain = false, sessionTimer;
  async function readSession() {
    checking = true;
    try {
      const r = await fetch(checkedSession ? "/api/me" : "/api/me?sync=1", { credentials: "include", cache: "no-store", referrerPolicy: "no-referrer",
        signal: window.AbortSignal?.timeout?.(10000) });
      if (!r.ok) return me;
      const d = await r.json();
      if (!d || !(d.user === null || d.user && d.user.name)) return me;
      const first = !checkedSession, next = d.user;
      const changed = !first && String(me?.id ?? "") !== String(next?.id ?? "");
      const repaint = first || changed || next?.avatar !== me?.avatar ||
        next?.name !== me?.name || next?.mc_name !== me?.mc_name;
      checkedSession = true;
      lastSessionCheck = Date.now();
      me = next;
      window.__me = d;
      if ((first || changed) && me?.prefs) applyPrefs(me.prefs, false);
      if (!me && window.NwebSync && NwebSync.signout) NwebSync.signout();
      if ((first || changed) && me && !OSS) syncAccount(d.sync);
      const li = $("[data-login-me]"), dl = $("[data-login-discord]");
      if (li) li.hidden = !me;
      if (dl) dl.hidden = !!me || !d.available;
      if (repaint) {
        const name = $("[data-me-name]"), image = $("[data-me-av]");
        if (name) name.textContent = me?.name || "";
        if (image) image.src = me ? avatarOf(me) : GUEST_AV;
        setUser();
        if ($(".shx.qs")) { closeSheet(); quickSheet(); }
      }
      if (first && initialFailure) document.dispatchEvent(new Event("nwebos:session-recovered"));
      if (me && !changed && repaint && open.has("chirp")) guestbook(open.get("chirp").el);
      if (first && askLogout && me) logoutSheet(true);
      if (changed) {
        if ($(".shx.ask")) closeSheet();
        // Recreate private server-rendered controls with the new cookie.
        // Never navigate a signed-out tab back into an OAuth redirect.
        const author = $("#ic-admin");
        if (author && /^(?:\/admin(?:\/|$)|\/blog\/admin(?:\/|$))/.test(bare(location.pathname))) {
          location.replace(L.home || "/");
        } else if (author || me?.mc_name || APPS.profile || MODS.five || MODS.soon ||
                   open.has("chirp") || open.has("admin") || open.has("blog-edit")) {
          location.reload();
        }
      }
    } catch { /* Offline or a malformed response. Retry on the next foreground. */ }
    finally {
      if (!checkedSession) initialFailure = true;
      checking = false;
      if (checkAgain) { checkAgain = false; queueSessionCheck(); }
    }
    return me;
  }
  function queueSessionCheck(ifStale) {
    if (document.hidden || (ifStale && (checking || Date.now() - lastSessionCheck < 60000))) return;
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(function () {
      if (checking) checkAgain = true;
      else if (!document.hidden) meP = readSession();
    }, 75);
  }
  var meP = readSession();
  document.addEventListener("visibilitychange", () => queueSessionCheck());
  window.addEventListener("focus", () => queueSessionCheck());
  window.addEventListener("pageshow", e => { if (e.persisted) queueSessionCheck(); });
  window.NwebOS.session = function () { return meP; };
  window.NwebOS.guestbook = function (win) { guestbook(win); };
  $("[data-login-link]").href = L.login + encodeURIComponent(location.href);

  /* ---------- Chirp: the composer above the timeline, hearts and replies on every post ----------
     Signed out, the server's sign-in line stays and the heart and reply buttons point at it. Signed in, one
     composer writes new posts, replies to visitors (reply_to) and replies to official posts (about). Turnstile
     loads on the first focus of the text field, never just because Chirp was opened. */
  var tsLoad = function () { return window.__tsP || (window.__tsP = new Promise(function (res, rej) { if (window.turnstile) return res(); var s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.async = true; s.onload = function () { res(); }; s.onerror = rej; document.head.appendChild(s); })); };
  function heartWords(n) { return n + (lang === "en" ? n === 1 ? " heart" : " hearts" : n === 1 ? " Herz" : " Herzen"); }
  var GB_ICON = {
    reply: "M5 2v3h5v1h2v6h-2V8H5v3H4v-1H3V9H2V8H1V5h1V4h1V3h1V2z",
    heart: "M2 2h3v1h1v1h2V3h1V2h3v1h1v4h-1v1h-1v1h-1v1h-1v1H8v1H6v-1H5v-1H4V9H3V8H2V7H1V3h1z",
    flag: "M2 1h9v1h1v5H4v6H2z",
  };
  function gbIcon(k) { return '<svg class="ch-i" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false"><path d="' + GB_ICON[k] + '"/></svg>'; }
  // The hearts this account gave, asked once per session (not on every refresh of the timeline).
  var gbArm = null, gbUser = null, heartsMine = null;
  function myHearts() {
    return heartsMine || (heartsMine = fetch("/api/guestbook/heart", { credentials: "include" })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (j) { return { mine: new Set(j.mine || []), posts: new Set(j.posts || []) }; })
      .catch(function () { heartsMine = null; return { mine: new Set(), posts: new Set() }; }));
  }
  // One heart button for both kinds of post. payload is { id } for a visitor post, { post } for an official one.
  function heartToggle(b, label, payload, key, kind) {
    var en = lang === "en", on = false, busy = false, touched = false, known = null, n = +b.dataset.hearts || 0;
    if (!$("span", b)) b.insertAdjacentHTML("beforeend", "<span></span>");
    var paint = function () {
      b.setAttribute("aria-pressed", String(on));
      $("span", b).textContent = n || "";
      b.setAttribute("aria-label", (en ? "Heart" : "Herz") + ": " + label + (n ? " · " + heartWords(n) : ""));
    };
    b.dataset.armed = "1";
    b.onclick = function () {
      if (busy) return;
      var before = [on, n];
      busy = touched = true; on = !on; n = Math.max(0, n + (on ? 1 : -1)); paint();
      fetch("/api/guestbook/heart", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.assign({ on: on }, payload)) })
        .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
        .then(function (j) {
          on = known = j.on; n = j.hearts; b.dataset.hearts = n;
          myHearts().then(function (h) { h[kind][on ? "add" : "delete"](key); });
        })
        .catch(function () { on = known == null ? before[0] : known; n = before[1]; touched = false; })
        .then(function () { busy = false; paint(); });
    };
    paint();
    myHearts().then(function (h) { if (known == null) known = h[kind].has(key); if (!touched) { on = known; paint(); } });
  }
  function reportButton(id, name) {
    var en = lang === "en", b = document.createElement("button");
    var set = function (ask, text) {
      b.toggleAttribute("data-ask", ask);
      b.innerHTML = gbIcon("flag") + (ask || text ? "<span>" + esc(text || (en ? "Really report?" : "Wirklich melden?")) + "</span>" : "");
      b.setAttribute("aria-label", (ask ? (en ? "Really report?" : "Wirklich melden?") : text || (en ? "Report" : "Melden")) + " · " + name);
    };
    b.type = "button"; b.className = "ch-a gb-rep"; set(false);
    b.onblur = function () { if (!b.disabled) set(false); };
    b.onclick = function () {
      if (!b.hasAttribute("data-ask")) { set(true); return; }
      b.disabled = true;
      fetch("/api/guestbook/report", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: id }) })
        .then(function (r) {
          if (!r.ok) throw new Error();
          var done = document.createElement("span"); done.className = "gb-rep done"; done.setAttribute("role", "status");
          b.replaceWith(done); done.textContent = en ? "Reported. Nils will take a look." : "Gemeldet. Nils schaut es sich an.";
        }).catch(function () { b.disabled = false; set(false, en ? "Didn’t work, try again" : "Hat nicht geklappt, nochmal"); });
    };
    return b;
  }
  // Signed in: a heart and a reply on every post, plus a report on visitor posts. Runs on the window's feed after
  // every refresh; the hidden source copy is never armed.
  function armFeed(feed) {
    var en = lang === "en", root = feed.closest(".chirp");
    if (!root || root.closest("#app-chirp")) return;
    var reply = function (to) { var c = $("[data-gb-compose]", root); if (c && c.gbReply) c.gbReply(to); };
    $$(".ch-row[data-gb-id]", feed).forEach(function (row) {
      var acts = $(":scope > .ch-body > .ch-act > .gb-acts", row);
      if (!acts || acts.dataset.armed) return;
      acts.dataset.armed = "1";
      var name = $(":scope > .ch-body > .ch-by b", row).textContent, id = +row.dataset.gbId;
      var heart = document.createElement("button");
      heart.type = "button"; heart.className = "ch-a gb-heart"; heart.dataset.hearts = acts.dataset.hearts || "0"; heart.innerHTML = gbIcon("heart");
      acts.replaceChildren();
      if (!row.classList.contains("re")) {
        var r = document.createElement("button");
        r.type = "button"; r.className = "ch-a"; r.innerHTML = gbIcon("reply"); r.setAttribute("aria-label", (en ? "Reply" : "Antworten") + ": " + name);
        r.onclick = function () { reply({ id: id, name: name, from: r, key: { k: "g", id: String(id) } }); };
        acts.append(r);
      }
      acts.append(heart, reportButton(id, name));
      heartToggle(heart, name, { id: id }, id, "mine");
    });
    $$("[data-ch-heart]:not([data-armed])", feed).forEach(function (b) {
      heartToggle(b, b.getAttribute("aria-label").replace(/^[^:]*:\s*/, "").replace(/ · .*$/, ""), { post: b.dataset.chHeart }, b.dataset.chHeart, "posts");
    });
    $$("[data-ch-reply]:not([data-armed])", feed).forEach(function (b) {
      b.dataset.armed = "1";
      b.onclick = function () { reply({ post: b.dataset.chReply, name: b.getAttribute("aria-label").replace(/^[^:]*:\s*/, ""), from: b, key: { k: "p", id: b.dataset.chReply } }); };
    });
  }
  // Runs when the timeline is shown (or the account changes while it is): a hidden pane renders nothing.
  function guestbook(win) {
    var box = $("[data-gb-compose]", win), de = lang !== "en";
    var pane = box && box.closest("[data-ch-pane]");
    if (!box || (pane && pane.hidden) || box.dataset.gbPending) return;
    box.dataset.gbPending = "1";
    meP.then(function (u) {
      delete box.dataset.gbPending;
      if (!u || !box.isConnected) return;
      if (gbUser !== String(u.id)) { gbUser = String(u.id); heartsMine = null; }
      gbArm = armFeed;
      var feedOf = function () { return $('[data-ch-feed="home"]', win); };
      if (feedOf()) armFeed(feedOf());
      // Preserve any in-progress message and the existing verification widget.
      const author = $(".gb-caption b", box);
      if (author) { author.textContent = u.name; return; }
      var msgId = "gb-m-" + seq, ask = de ? "Was gibt’s Neues?" : "What’s on your mind?";
      box.innerHTML = '<form><div class="gb-caption"><label for="' + msgId + '">' + (de ? "Öffentlich als " : "Posting publicly as ") + '<b>' + esc(u.name) + '</b></label><span class="cnt" aria-hidden="true">0 / 500</span></div>' +
        '<div class="gb-to" hidden><span></span><button type="button" class="gb-act">' + (de ? "Abbrechen" : "Cancel") + '</button></div>' +
        '<textarea id="' + msgId + '" name="message" maxlength="500" rows="2" required placeholder="' + ask + '"></textarea>' +
        '<div class="cf-turnstile"></div><div class="row"><span class="gb-st" role="status"></span>' +
        '<button type="button" class="xpbtn" data-gb-retry hidden>' + (de ? "Erneut versuchen" : "Retry") + '</button>' +
        '<button class="xpbtn go" type="submit" aria-keyshortcuts="Control+Enter Meta+Enter">' + (de ? "Posten" : "Post") + '</button></div></form>';
      var form = $("form", box), st = $(".gb-st", box), host = $(".cf-turnstile", box), ta = $("textarea", form), cnt = $(".cnt", form);
      var send = $("[type=submit]", form), retry = $("[data-gb-retry]", form), widget, sending = false, started = false;
      // Replying uses the same composer: a line above the text names the post, Cancel or Escape goes back to a new post.
      var to = null, toBar = $(".gb-to", form);
      function replyTo(next) {
        var from = to && to.from, key = to && to.key;
        to = next;
        toBar.hidden = !to;
        $("span", toBar).textContent = to ? (de ? "Antwort auf " : "Replying to ") + to.name : "";
        send.textContent = to ? (de ? "Antworten" : "Reply") : (de ? "Posten" : "Post");
        ta.placeholder = to ? (de ? "Deine Antwort …" : "Your reply…") : ask;
        if (to) { ta.setAttribute("aria-describedby", toBar.id = msgId + "-to"); box.scrollIntoView({ block: "nearest" }); ta.focus({ preventScroll: true }); }
        else {
          ta.removeAttribute("aria-describedby");
          // A live refresh replaces the feed: find the reply button again by its key, else stay in the composer.
          if (from && from.isConnected) return from;
          var live = key && (key.k === "p" ? $$("[data-ch-feed] [data-ch-reply]", win).filter(function (b) { return b.dataset.chReply === key.id; })[0]
            : $$("[data-ch-feed] .ch-row[data-gb-id]", win).filter(function (r) { return r.dataset.gbId === key.id; }).map(function (r) { return $(":scope > .ch-body > .ch-act > .gb-acts > button:not(.gb-heart):not(.gb-rep)", r); })[0]);
          return live || ta;
        }
      }
      box.gbReply = function (next) { if (!sending) replyTo(next); };
      $("button", toBar).onclick = function () { if (!sending) replyTo(null)?.focus(); };
      function status(kind, text) { st.removeAttribute("data-pending"); st.className = "gb-st " + kind; st.textContent = text; }
      function challengeError() {
        status("err", de ? "Prüfung nicht geladen. Dein Text bleibt erhalten." : "Could not load verification. Your draft is still here.");
        retry.hidden = false;
        return true;
      }
      function verify() {
        started = true;
        retry.hidden = true;
        status("", "");
        box.classList.add("open");
        tsLoad().then(function () {
          if (!host.isConnected) return;
          if (widget != null && window.turnstile.remove) window.turnstile.remove(widget);
          host.replaceChildren();
          widget = window.turnstile.render(host, {
            sitekey: L.sitekey, theme: "auto", size: host.clientWidth < 300 ? "compact" : "flexible",
            "error-callback": challengeError, callback: function () {
              if (st.classList.contains("err") && (!retry.hidden || st.hasAttribute("data-pending"))) status("", "");
              retry.hidden = true;
            },
          });
        }).catch(function () { window.__tsP = null; challengeError(); });
      }
      retry.onclick = verify;
      ta.addEventListener("focus", function () { if (!started) verify(); });
      ta.addEventListener("input", function () {
        cnt.textContent = ta.value.length + " / 500";
        ta.setCustomValidity(ta.value && !ta.value.trim() ? (de ? "Bitte schreibe eine Nachricht." : "Enter a message.") : "");
        if (st.classList.contains("ok")) status("", "");
      });
      // Anywhere in the composer Escape first leaves the reply; only the next one closes the window.
      form.addEventListener("keydown", function (ev) {
        if (ev.key !== "Escape" || !to || ev.isComposing) return;
        ev.preventDefault(); ev.stopPropagation();
        if (!sending) replyTo(null)?.focus();
      });
      ta.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey) && !ev.isComposing) {
          ev.preventDefault();
          if (!ev.repeat && !sending) form.requestSubmit();
        }
      });
      form.onsubmit = async function (ev) {
        ev.preventDefault();
        if (sending) return;
        if (!started) verify();
        var token = new FormData(form).get("cf-turnstile-response");
        if (!token) {
          if (retry.hidden) {
            status("err", de ? "Bitte schließe die Prüfung ab." : "Complete the verification first.");
            st.setAttribute("data-pending", "");
          }
          return;
        }
        sending = send.disabled = ta.readOnly = true;
        status("", de ? "Sende …" : "Sending…");
        try {
          var response = await fetch("/api/guestbook", { method: "POST", credentials: "include",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ message: ta.value, token: token, reply_to: to && to.id ? to.id : undefined, about: to && to.post ? to.post : undefined }) });
          if (!response.ok) {
            var expired = response.status === 401, check = response.status === 403, busy = response.status === 429, gone = response.status === 404;
            var wait = busy ? Math.max(1, Math.ceil((Number((await response.json().catch(function () { return {}; })).retry_after) || 600) / 60)) : 0;
            status("err", expired ? (de ? "Bitte melde dich erneut an." : "Please sign in again.")
              : check ? (de ? "Prüfung fehlgeschlagen. Versuche es erneut." : "Verification failed. Try again.")
              : busy ? (de ? "Langsam, kleiner Spatz: höchstens drei Beiträge in zehn Minuten. Dein Text bleibt hier, probier’s in " + wait + (wait === 1 ? " Minute" : " Minuten") + " nochmal."
                : "Easy there, little sparrow: three posts per ten minutes at most. Your text stays here, try again in " + wait + (wait === 1 ? " minute." : " minutes."))
              : gone ? (de ? "Diesen Beitrag gibt es nicht mehr. Dein Text bleibt hier." : "That post is gone. Your text is still here.")
              : (de ? "Der Beitrag konnte nicht gespeichert werden." : "Could not save your post."));
            return;
          }
          form.reset();
          cnt.textContent = "0 / 500";
          status("ok", to ? (de ? "✓ Danke! Deine Antwort ist drin." : "✓ Thanks! Your reply is in.") : de ? "✓ Danke! Dein Beitrag ist drin." : "✓ Thanks! Your post is in.");
          replyTo(null);
          var result = await response.json().catch(function () { return {}; });
          if (result.unlocked?.includes("gruss")) NwebOS.unlock?.("gruss", { account: true });
          sound.open();
          try {
            var got = await chirpFetch("", AbortSignal.timeout(10000));
            if (!got) throw new Error();
            updateChirp(win, got.next);
            APPS.chirp.dataset.etag = got.etag;
            var root = $(".chirp", win), posted = $('[data-gb-id="' + Number(result.id) + '"]', win);
            // A new post is shown even when another filter was chosen.
            if (posted && posted.closest("[hidden]")) { var all = $('.ch-tabs [data-ch-f="all"]', root); if (all) all.click(); }
            var group = posted && posted.closest(".ch-grp:not(.open)");
            if (group) $(".ch-gb", group).click();
            if (posted) {
              posted.classList.add("new");
              posted.scrollIntoView({ block: "nearest" });
            }
          } catch {
            status("ok", de ? "✓ Danke! Gespeichert. Lade die Seite neu, um ihn zu sehen."
              : "✓ Posted. Reload this page to see it.");
          }
        } catch {
          status("err", de ? "Verbindung unterbrochen. Schau vor dem erneuten Senden in die Zeitleiste." : "Connection lost. Check the timeline before sending again.");
        } finally {
          sending = send.disabled = ta.readOnly = false;
          try { window.turnstile.reset(widget); } catch { challengeError(); }
        }
      };
    });
  }

  /* ---------- boot / login / desktop ---------- */
  var bootT;
  function boot() { var b = $("#boot"); b.hidden = false; desk.hidden = true; bootT = setTimeout(skipBoot, 2400); b.onclick = skipBoot; }
  function skipBoot() { clearTimeout(bootT); $("#boot").hidden = true; store.set("booted", "1"); showLogin(); }
  function showLogin() { var l = $("#login"); l.hidden = false; desk.hidden = true; var f = $("button:not([hidden]),a", l); meP.then(function () { var b = $("li:not([hidden]) button, li:not([hidden]) a", l); if (b) b.focus(); }); if (f) f.focus(); }
  $$("[data-user]").forEach(function (b) { b.onclick = function () { store.set("user", b.dataset.user); store.set("loggedout", null); setUser(); $("#login").hidden = true; showDesk(true); }; });
  function showDesk(fromLogin) {
    desk.hidden = false; $("#login").hidden = true;
    if (fromLogin) sound.start();
    // A direct visit leaves focus at the document start (including the skip
    // link). Return focus to the desktop after an explicit login choice.
    if (!open.size && (fromLogin || OSNAV)) { var d = $(".dicon"); if (d) d.focus({ preventScroll: true }); }
    statusFirstSight();
  }
  addEventListener("popstate", function () {
    if ($(".shx")) closeSheet();   /* Back on a phone: the sheet goes with it, never left over the next window */
    var k = appOf(location.pathname);
    // Back can revisit an old source section after the folder was closed.
    if (k === "portfolio" && !open.has(k)) {
      openUrl(location.href, { noPush: true, fresh: true });
      syncLangLinks();
      return;
    }
    if (k === "blog-post" && (privateReader(APPS[k]) || new URLSearchParams(location.search).has("preview"))) {
      openUrl(location.href, { noPush: true, fresh: true });
      return;
    }
    if (k) {
      APPS[k].dataset.q = location.search;
      if (k === "chirp") { var at = /\/chirp\/@([a-z]+)\/?$/.exec(location.pathname); if (at) APPS.chirp.dataset.sub = "/@" + at[1]; else delete APPS.chirp.dataset.sub; }
      if (k === "gallery") APPS.gallery.dataset.path = bare(location.pathname);   /* the module renders that view (no request) */
      openWin(k, { noPush: true });
      if (k === "gallery" && window.NwebOSGallery) window.NwebOSGallery.sync();
      if (k === "profile") NwebOS.profileTab?.(open.get(k).el);
      syncLangLinks(); return;
    }
    if (bare(location.pathname) !== "/") { openUrl(location.href, { noPush: true }); syncLangLinks(); return; }
    keepDesktop = true;
    open.forEach(function (o, key) { if (!o.el.classList.contains("min")) minimize(key, true); });   // back to the desktop address: show the desktop
    syncLangLinks();
  });

  setUser();
  if (/[?&]login=failed(&|$)/.test(location.search)) {
    var en0 = lang === "en", u0 = new URL(location.href); u0.searchParams.delete("login");
    // "Try again" returns to the same window and tab (Chirp's guestbook keeps ?tab=guestbook).
    toast("err", en0 ? "Sign-in didn't work." : "Anmeldung hat nicht geklappt.", en0 ? "Discord cancelled or the link expired." : "Discord hat abgebrochen oder der Link war alt.", { label: en0 ? "Try again" : "Nochmal", href: L.login + encodeURIComponent(location.origin + u0.pathname + u0.search) });
    history.replaceState(history.state, "", u0.pathname + u0.search + u0.hash);
  }  var deep = appOf(location.pathname);
  if (deep && (deep === "profile" || deep === "portfolio" || deep === "blog" || deep === "chirp" || deep === "music" || /[?&]preview=/.test(location.search))) APPS[deep].dataset.q = location.search;
  var atDesk = bare(location.pathname) === "/";   /* before restored windows change the address */
  var firstVisit = !store.get("booted");
  // Reserve layers in saved order before network responses can arrive. A
  // direct link and any subsequent user activation are above every saved layer.
  var sessionWindows = OSNAV ? [] : saved(), deepOptions = { noPush: true };
  var navigation = performance.getEntriesByType("navigation")[0];
  var homeEntry = atDesk && !deep && (!navigation || navigation.type === "navigate");
  sessionWindows.sort(function (a, b) { return a.z - b.z; }).forEach(function (w) {
    if (w.k === "blog-edit" || w.k === "admin") return;
    var opt = { quiet: true, noPush: true, pos: [w.x, w.y], w: w.w, h: w.h, max: w.max, fill: !!w.fit };
    // Saved before picture windows followed the screen: a Gallery still at its old default width counts as untouched.
    if (w.fit == null && APPS[w.k] && APPS[w.k].hasAttribute("data-fill") && !w.max && +APPS[w.k].dataset.w === w.w) opt.fill = true;
    if (w.k === deep) {
      if (w.p === APPS[deep].dataset.path) deepOptions = opt;
      return;  // the current address wins, even if the previous article was different
    }
    opt.restore = w.k;
    opt.layer = ++z;
    opt.min = w.min || (homeEntry && (w.p || sessionWindows.length > 1));
    if (APPS[w.k] && (!w.p || APPS[w.k].dataset.path === w.p)) openWin(w.k, opt);
    else if (w.p && /^\/[^/?#][^?#]*$/.test(w.p)) {
      restoringWindows.set(w.k, { ...w, z: opt.layer, min: !!opt.min });
      openUrl((lang === "en" ? "/en" : "") + w.p + (w.k === "chirp" && /^\?[^#]*$/.test(w.q || "") ? w.q : ""), opt).then(function () {
        if (restoringWindows.delete(w.k)) save();  // failed or gone
      });
    }
  });
  if (deep) openWin(deep, deepOptions);
  else if (restoringWindows.size) save();
  syncLangLinks();
  /* edition: <html data-os-home="status"> opens that app on a fresh wide desktop visit; phones keep the home screen */
  var OSH = document.documentElement.dataset.osHome;
  if (OSH && APPS[OSH] && atDesk && !deep && !PHONE() && !saved().length) openWin(OSH, { noPush: true });
  // The main site opens directly. Keep the explicit logout chooser and edition boot.
  // A direct visit to a window's
  // address (deep link, also the 404 window) opens it at once and counts as seen, so the boot does not play later
  // (Planner 07.11.). Reduced motion skips the boot.
  if (deep || !atDesk || (!OSNAV && !store.get("loggedout"))) { if (firstVisit) store.set("booted", "1"); showDesk(false); }
  else if (firstVisit && !RM && store.get("noboot") !== "1") boot();
  else if (firstVisit || store.get("loggedout")) { store.set("booted", "1"); showLogin(); }
  else showDesk(false);
  if (fitLater) fitLater();
})();

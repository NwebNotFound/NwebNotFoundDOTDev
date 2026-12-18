/* Gallery window (T-99, docs/gallery.md). The server renders the first view (also the no-JS page) and puts the public
   data in the section as JSON; this module renders every next view from that data with the same code
   (public/design/gallery-view.js), so moving between folders and pictures costs no request.
   Viewer: prev/next (buttons, keys from nwebos-menus.js, swipe), zoom and pan (wheel, pinch, drag, keys), pixel art
   scaled by whole numbers without smoothing, slideshow (stops when hidden or minimised; no fade with reduced motion),
   info panel, favourites (this browser; signed in, they travel with the wallpaper in the "desk" sync namespace),
   copy link, set as wallpaper (only where allowed) and download (only where allowed). */
(function () {
  "use strict";
  var me = document.currentScript, m = me && /\?v=[^&#]*/.exec(me.src), stamp = m ? m[0] : "", ver = stamp.slice(3);
  var viewP = null;
  var FAV = "nwebos.gallery.fav", FAV_RE = /^[a-z0-9][a-z0-9-]{0,39}\/[a-z0-9][a-z0-9-]{0,79}$/, FAV_CAP = 200;
  function css() {
    if (document.querySelector('link[href^="/design/nwebos-gallery.css"]')) return;
    var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/design/nwebos-gallery.css?v=" + ver; document.head.appendChild(l);
  }
  function readFavs() {
    try { var v = JSON.parse(localStorage.getItem(FAV) || "[]"); return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string" && FAV_RE.test(x); }).slice(0, FAV_CAP) : []; }
    catch (e) { return []; }
  }
  function writeFavs(list) {
    try { localStorage.setItem(FAV, JSON.stringify(list.slice(0, FAV_CAP))); } catch (e) {}
    if (window.NwebSync) window.NwebSync.touch("desk");
  }
  var reduced = function () { return document.documentElement.classList.contains("rm") || matchMedia("(prefers-reduced-motion: reduce)").matches; };
  /* a gallery address → view ({ c, s, q, tag, fav }), or null */
  function viewOf(pathname, search) {
    var p = pathname.replace(/^\/(de|en)(?=\/|$)/, "").replace(/\/$/, "");
    var mm = /^\/gallery(?:\/([a-z0-9][a-z0-9-]{0,39})(?:\/([a-z0-9][a-z0-9-]{0,79}))?)?$/.exec(p);
    if (!mm) return null;
    var q = new URLSearchParams(search || ""), c = mm[1] || "";
    return { c: c, s: mm[2] || "", q: c ? "" : (q.get("q") || "").slice(0, 80).trim(), tag: c ? "" : (q.get("tag") || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40), fav: !c && q.get("fav") === "1" };
  }
  function queryOf(v) {
    var q = {};
    if (v.q) q.q = v.q;
    if (v.tag) q.tag = v.tag;
    if (v.fav) q.fav = "1";
    return q;
  }

  var live = null;   // the mounted window: { wc, ctx, V, data, view, ... }
  var slide = { on: false, timer: 0 };

  function stopShow(g) {
    slide.on = false; clearTimeout(slide.timer); slide.timer = 0;
    var b = g && g.wc.querySelector("[data-gv-show]");
    if (b) { b.setAttribute("aria-pressed", "false"); label(b, g.V.labels(g.ctx.lang).show); }
  }
  function label(b, text) { b.title = text; b.setAttribute("aria-label", text); var s = b.querySelector("span"); if (s) s.textContent = text; }

  function navigate(g, view, opt) {
    opt = opt || {};
    var favs = readFavs();
    var out = g.V.render(g.data, g.ctx.lang, view, { sprite: g.sprite, favs: favs });
    if (out.status === 404) { if (window.NwebOS && NwebOS.open) NwebOS.open(g.V.galleryHref(g.ctx.lang, view.c, view.s)); return; }
    if (out.r.type !== "item") stopShow(g);
    var old = g.wc.querySelector("[data-gal]"), box = document.createElement("div");
    box.innerHTML = out.html;
    old.replaceWith(box.firstElementChild);
    g.view = view;
    // The window's address, title and the language links follow the view (the shell pushes the history entry).
    var sec = document.getElementById("app-gallery");
    var path = "/gallery" + (view.c ? "/" + view.c : "") + (view.c && view.s ? "/" + view.s : "");
    var name = out.r.type === "item" || out.r.type === "folder" ? out.title + " · " + g.V.labels(g.ctx.lang).app : g.V.labels(g.ctx.lang).app;
    if (sec) { sec.dataset.path = path; sec.dataset.titleDe = sec.dataset.titleEn = name; }
    var tt = g.ctx.window.querySelector(".tt"); if (tt) tt.textContent = name;
    if (!opt.noPush) document.dispatchEvent(new CustomEvent("nwebos:query", { detail: { key: "gallery", params: queryOf(view), replace: !!opt.replace } }));
    if (g.ctx.window.classList.contains("focus")) document.title = name + " · NwebOS";
    setup(g);
    if (opt.focus !== false) {
      var target = out.r.type === "item" ? g.wc.querySelector("[data-gv-stage]") : opt.from === "find" ? null : g.wc.querySelector(".gal-main h1");
      if (target) { if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1"); try { target.focus({ preventScroll: true }); } catch (e) {} }
    }
    if (g.ctx.window && window.NwebOS && NwebOS.refreshMenus) NwebOS.refreshMenus("gallery");
  }

  /* everything that needs JS, after each render */
  function setup(g) {
    var root = g.wc.querySelector("[data-gal]"), favs = readFavs(), t = g.V.labels(g.ctx.lang);
    var favRow = root.querySelector("[data-gal-favs]");
    if (favRow) favRow.hidden = !favs.length && g.view && !g.view.fav;
    var gv = root.querySelector(".gv");
    if (!gv) return;
    root.querySelectorAll(".gv-tools [hidden]").forEach(function (b) { b.hidden = false; });
    if (!document.fullscreenEnabled) { var fb = root.querySelector("[data-gv-full]"); if (fb) fb.hidden = true; }
    var key = gv.dataset.gvKey, fav = root.querySelector("[data-gv-fav]");
    var on = favs.indexOf(key) >= 0;
    fav.setAttribute("aria-pressed", String(on)); label(fav, on ? t.favDel : t.favAdd);
    var show = root.querySelector("[data-gv-show]");
    if (slide.on) { show.setAttribute("aria-pressed", "true"); label(show, t.stop); }
    var info = root.querySelector("[data-gv-info]"), pane = root.querySelector("[data-gv-infopane]");
    if (g.infoHidden) { pane.hidden = true; info.setAttribute("aria-pressed", "false"); }
    viewer(g, gv);
    if (slide.on) schedule(g);
  }

  /* ---------- the picture: fit, zoom, pan, pinch, swipe ---------- */
  function viewer(g, gv) {
    var stage = gv.querySelector("[data-gv-stage]"), img = gv.querySelector(".gv-img");
    var w = Number(img.getAttribute("width")) || img.naturalWidth || 1, h = Number(img.getAttribute("height")) || img.naturalHeight || 1;
    var pixel = gv.dataset.kind === "pixel";
    // The site's own reduced-motion setting (not only the system's): animated work shows its still picture.
    if (gv.dataset.kind === "animated" && reduced()) { var src = gv.querySelector("source"); if (src) img.src = src.getAttribute("srcset"); }
    stage.classList.add("gv-js");
    img.style.width = w + "px"; img.style.height = h + "px";
    var z = { s: 1, x: 0, y: 0, fit: true };
    function fitScale() {
      var sw = stage.clientWidth || 1, sh = stage.clientHeight || 1, f = Math.min(sw / w, sh / h);
      return pixel && f >= 1 ? Math.max(1, Math.floor(f)) : Math.min(f, pixel ? f : 1);
    }
    function clamp() {
      var sw = stage.clientWidth, sh = stage.clientHeight, mx = Math.max(0, (w * z.s - sw) / 2), my = Math.max(0, (h * z.s - sh) / 2);
      z.x = Math.max(-mx, Math.min(mx, z.x)); z.y = Math.max(-my, Math.min(my, z.y));
    }
    function apply() {
      if (z.fit) { z.s = fitScale(); z.x = 0; z.y = 0; }
      clamp();
      img.style.transform = "translate(-50%,-50%) translate(" + Math.round(z.x) + "px," + Math.round(z.y) + "px) scale(" + z.s + ")";
      stage.dataset.zoom = z.fit ? "fit" : String(Math.round(z.s * 100) / 100);
      stage.setAttribute("aria-label", g.V.labels(g.ctx.lang).viewer + " · " + Math.round(z.s * 100) + " %");
      stage.classList.toggle("gv-pan", !z.fit && (w * z.s > stage.clientWidth + 1 || h * z.s > stage.clientHeight + 1));
    }
    function zoomTo(s, cx, cy) {
      var r = stage.getBoundingClientRect(), px = (cx == null ? r.width / 2 : cx - r.left) - r.width / 2, py = (cy == null ? r.height / 2 : cy - r.top) - r.height / 2;
      var min = Math.min(fitScale(), 1) / 2, ns = Math.max(min, Math.min(32, s));
      z.x = px - (px - z.x) * (ns / z.s); z.y = py - (py - z.y) * (ns / z.s);
      z.s = ns; z.fit = false; sharp(ns); apply();
    }
    // Phones load the 960 px copy (srcset/sizes, gallery-view.js); zooming past the fitted size asks for the full one.
    var full = false;
    function sharp(s) {
      if (full || s <= fitScale() * 1.01 || !img.hasAttribute("data-gv-full")) return;
      full = true;
      var pic = img.parentNode && img.parentNode.tagName === "PICTURE" ? img.parentNode : null;
      [img].concat(pic ? [].slice.call(pic.querySelectorAll("source")) : []).forEach(function (el) { if (el.getAttribute("srcset")) el.setAttribute("sizes", w + "px"); });
    }
    function step(dir) {
      var s = z.s;
      if (pixel) s = dir > 0 ? (s < 1 ? s * 1.25 : Math.floor(s + 1e-6) + 1) : (s > 1 ? Math.ceil(s - 1e-6) - 1 : s / 1.25);
      else s = dir > 0 ? s * 1.25 : s / 1.25;
      zoomTo(s);
    }
    gv._zoom = { in: function () { step(1); }, out: function () { step(-1); }, fit: function () { z.fit = true; apply(); }, actual: function () { zoomTo(1); } };
    apply();
    if (g.ro) g.ro.disconnect();
    if (window.ResizeObserver) { g.ro = new ResizeObserver(function () { apply(); }); g.ro.observe(stage); }
    stage.addEventListener("wheel", function (e) {
      e.preventDefault();
      zoomTo(z.s * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004), e.clientX, e.clientY);
    }, { passive: false });
    stage.addEventListener("dblclick", function (e) { if (z.fit) zoomTo(pixel ? fitScale() * 2 : 1, e.clientX, e.clientY); else { z.fit = true; apply(); } });
    var pts = new Map(), start = null, pinch = null;
    stage.addEventListener("pointerdown", function (e) {
      if (e.button > 0) return;
      try { stage.setPointerCapture(e.pointerId); } catch (x) {}
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) start = { x: e.clientX, y: e.clientY, zx: z.x, zy: z.y, at: Date.now(), moved: false };
      if (pts.size === 2) { var a = Array.from(pts.values()); pinch = { d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1, s: z.s }; start = null; }
    });
    stage.addEventListener("pointermove", function (e) {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        var a = Array.from(pts.values()), d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        zoomTo(pinch.s * d / pinch.d, (a[0].x + a[1].x) / 2, (a[0].y + a[1].y) / 2); return;
      }
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) start.moved = true;
      if (stage.classList.contains("gv-pan")) { z.x = start.zx + dx; z.y = start.zy + dy; z.fit = false; apply(); }
    });
    function end(e) {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (start && pts.size === 0 && e.type === "pointerup" && !stage.classList.contains("gv-pan")) {
        var dx = e.clientX - start.x, dy = e.clientY - start.y;
        // A swipe: mostly sideways, quick enough, the picture not zoomed in.
        if (Math.abs(dx) > 50 && Math.abs(dy) < 70 && Date.now() - start.at < 900) {
          var link = gv.querySelector(dx < 0 ? "a[data-gv-next]" : "a[data-gv-prev]");
          if (link) { stopShow(g); link.click(); }
        }
      }
      if (pts.size === 0) start = null;
    }
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
  }

  /* ---------- slideshow ---------- */
  function schedule(g) {
    clearTimeout(slide.timer);
    slide.timer = setTimeout(function () {
      if (!slide.on || !live || live !== g) return;
      // Nothing advances while nobody can see it: a hidden tab or a minimised window waits.
      if (document.hidden || g.ctx.window.classList.contains("min")) { schedule(g); return; }
      var next = g.wc.querySelector("a[data-gv-next]");
      if (!next) { stopShow(g); return; }
      go(g, next.getAttribute("href"), { replace: false, focus: false });
      var img = g.wc.querySelector(".gv-img");
      if (img && !reduced()) { img.classList.add("gv-fade"); requestAnimationFrame(function () { requestAnimationFrame(function () { img.classList.remove("gv-fade"); }); }); }
    }, reduced() ? 7000 : 4500);
  }

  function go(g, href, opt) {
    var u = new URL(href, location.href), v = viewOf(u.pathname, u.search);
    if (!v) return false;
    navigate(g, v, opt);
    return true;
  }

  function toast(kind, text) { if (window.NwebOS && NwebOS.toast) NwebOS.toast(kind, text); }

  function act(g, b) {
    var t = g.V.labels(g.ctx.lang), gv = g.wc.querySelector(".gv");
    if (!gv) return;
    if (b.hasAttribute("data-gv-zoom")) { stopShow(g); gv._zoom[b.getAttribute("data-gv-zoom")](); return; }
    if (b.hasAttribute("data-gv-show")) {
      if (slide.on) { stopShow(g); return; }
      slide.on = true; b.setAttribute("aria-pressed", "true"); label(b, t.stop); schedule(g); return;
    }
    if (b.hasAttribute("data-gv-full")) {
      if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
      else if (gv.requestFullscreen) gv.requestFullscreen().catch(function () {});
      return;
    }
    if (b.hasAttribute("data-gv-info")) {
      var pane = gv.querySelector("[data-gv-infopane]"), show = pane.hidden;
      pane.hidden = !show; g.infoHidden = !show; b.setAttribute("aria-pressed", String(show)); return;
    }
    if (b.hasAttribute("data-gv-fav")) {
      var key = gv.dataset.gvKey, list = readFavs(), i = list.indexOf(key);
      if (i >= 0) list.splice(i, 1); else list.unshift(key);
      writeFavs(list);
      b.setAttribute("aria-pressed", String(i < 0)); label(b, i < 0 ? t.favDel : t.favAdd);
      return;
    }
    if (b.hasAttribute("data-gv-share")) {
      var parts = gv.dataset.gvKey.split("/"), url = location.origin + g.V.galleryHref(g.ctx.lang, parts[0], parts[1]);
      var done = function () { toast("ok", g.ctx.lang === "en" ? "Link copied" : "Link kopiert"); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { window.prompt(t.share, url); });
      else window.prompt(t.share, url);
      return;
    }
    if (b.hasAttribute("data-gv-wall")) {
      var value = gv.dataset.gvPaper;
      if (value && window.NwebOS && NwebOS.setWallpaper && NwebOS.setWallpaper(value)) toast("ok", g.ctx.lang === "en" ? "Wallpaper changed" : "Hintergrund geändert");
    }
  }

  function enhance(wc, ctx) {
    css();
    if (!viewP) viewP = import("/design/gallery-view.js" + stamp);
    return viewP.then(function (V) {
      var root = wc.querySelector("[data-gal]"), dataEl = wc.querySelector(".gal-data");
      if (!root || !dataEl) return;
      var data; try { data = JSON.parse(dataEl.textContent); } catch (e) { return; }
      var L = document.getElementById("os-l"), sprite = "/design/nwebos-icons.svg";
      try { sprite = JSON.parse(L.textContent).sprite || sprite; } catch (e) {}
      var sec = document.getElementById("app-gallery");
      var g = { wc: wc, ctx: ctx, V: V, data: data, sprite: sprite, view: viewOf(sec ? sec.dataset.path : "/gallery", sec ? sec.dataset.q : "") || { c: "", s: "", q: "", tag: "" } };
      live = g;
      g.onClick = function (e) {
        var b = e.target.closest("button[data-gv-zoom],button[data-gv-show],button[data-gv-full],button[data-gv-info],button[data-gv-fav],button[data-gv-share],button[data-gv-wall]");
        if (b && wc.contains(b)) { act(g, b); return; }
        var a = e.target.closest("a[href]");
        if (!a || !wc.contains(a) || a.hasAttribute("download") || a.target || e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        var u = new URL(a.getAttribute("href"), location.href);
        if (u.origin !== location.origin || !viewOf(u.pathname, u.search)) return;
        e.preventDefault();
        if (!a.hasAttribute("data-gv-next") || !slide.on) stopShow(g);
        go(g, a.getAttribute("href"));
      };
      g.onSubmit = function (e) {
        var f = e.target.closest(".gal-find"); if (!f) return;
        e.preventDefault();
        navigate(g, { c: "", s: "", q: (f.q.value || "").trim().slice(0, 80), tag: f.tag.value || "" }, { from: "find" });
      };
      g.onChange = function (e) { if (e.target.matches("[data-gal-tag]")) e.target.form.requestSubmit ? e.target.form.requestSubmit() : g.onSubmit({ target: e.target.form, preventDefault: function () {} }); };
      g.onSync = function (e) { if (e.detail && e.detail.ns === "desk" && live === g) setup(g); };
      wc.addEventListener("click", g.onClick);
      wc.addEventListener("submit", g.onSubmit);
      wc.addEventListener("change", g.onChange);
      document.addEventListener("nwebos:sync", g.onSync);
      wc._gal = g;
      // The section can hold an older view than its address (the window was reopened after moving on): show the address's.
      var shownPath = root.dataset.galPath || "", qi = shownPath.indexOf("?"), shown = viewOf(qi < 0 ? shownPath : shownPath.slice(0, qi), qi < 0 ? "" : shownPath.slice(qi));
      var same = shown && ["c", "s", "q", "tag", "fav"].every(function (k) { return String(shown[k] || "") === String(g.view[k] || ""); });
      if (!same) navigate(g, g.view, { noPush: true, focus: false });
      else setup(g);
    });
  }
  function unmount(wc) {
    var g = wc._gal; if (!g) return;
    wc.removeEventListener("click", g.onClick); wc.removeEventListener("submit", g.onSubmit); wc.removeEventListener("change", g.onChange);
    document.removeEventListener("nwebos:sync", g.onSync);
    if (g.ro) g.ro.disconnect();
    stopShow(null);
    if (live === g) live = null;
    delete wc._gal;
  }
  /* Back/forward inside the gallery: the shell opens the window, this shows the view of the address. */
  window.NwebOSGallery = {
    sync: function () {
      if (!live) return false;
      var v = viewOf(location.pathname, location.search);
      if (!v) return false;
      navigate(live, v, { noPush: true, focus: false });
      return true;
    },
    /* another gallery address opened from outside the window (search, a link elsewhere): true when shown */
    show: function (u) {
      if (!live) return false;
      var v = viewOf(u.pathname, u.search);
      if (!v) return false;
      var out = live.V.render(live.data, live.ctx.lang, v, { sprite: live.sprite, favs: readFavs() });
      if (out.status === 404) return false;
      stopShow(live);
      navigate(live, v);
      return true;
    },
    favs: readFavs,
  };
  if (window.NwebOS && NwebOS.register) NwebOS.register("gallery", { enhance: enhance, unmount: unmount });
})();

/* NwebOS app windows: behaviour inside windows (blog and changelog filters, reader, reactions, reading progress, player, trash,
   profile). Markup: src/nwebos-apps.js, design: mockups/nwebos/apps. Delegated listeners, no libraries, no idle work:
   the only timers run while a button feedback or a debounce is pending. */
(function () {
  "use strict";
  var $ = function (s, el) { return (el || document).querySelector(s); }, $$ = function (s, el) { return [].slice.call((el || document).querySelectorAll(s)); };
  var RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var EN = document.documentElement.lang === "en";
  var T = function (de, en) { return EN ? en : de; };
  var CSS_PROGRESS = window.CSS && CSS.supports && CSS.supports("animation-timeline: scroll()");
  function post(url, body) { return fetch(url, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); }); }

  async function copyPost(url, writing) {
    try {
      await navigator.clipboard.writeText(url);
      NwebOS.toast("ok", T("Link kopiert", "Link copied"), url);
    } catch (e) {
      // The browser may block the clipboard. Give the reader a selectable URL.
      const label = writing ? T("Link zum Text", "Reading link") : T("Beitragslink", "Post link");
      const sheet = NwebOS.sheet({ cls: "sub", label, html: '<h2>' + label + '</h2><p>' +
        T("Kopiere den markierten Link.", "Copy the selected link.") +
        '</p><div class="feedu"><input readonly aria-label="' + label + '"></div>' +
        '<p class="acts"><button type="button" class="xpbtn" data-x>' + T("Schließen", "Close") + '</button></p>' });
      const field = $("input", sheet);
      field.value = url;
      field.focus();
      field.select();
      field.setSelectionRange(0, url.length);
    }
  }

  function filter(bl, restoring) {
    const active = $(".cats .on", bl);
    if (!active) return;
    const search = $("[data-bq]", bl), query = search.value.trim();
    const cat = active.dataset.cat, tags = $("[data-filter-tag]", bl), months = $("[data-month]", bl);
    const tag = tags.value, month = months.value;
    const label = value => value.selectedOptions[0]?.dataset.label || "";
    const names = [month && label(months),cat && active.textContent.trim(),tag && label(tags),query && "“" + query + "”"].filter(Boolean);
    let count = 0;
    for (const row of $$("[data-q]", bl)) {
      const match = (!cat || row.dataset.cat === cat) && (!month || row.dataset.m === month) &&
        (!tag || JSON.parse(row.dataset.tags).includes(tag)) && (!query || row.dataset.q.includes(query.toLowerCase()));
      row.hidden = !match;
      if (match) count++;
    }
    const empty = $(".nohit", bl);
    empty.hidden = count > 0;
    $(".journal-filter",bl).hidden = !names.length;
    bl.classList.toggle("fl", names.length > 0);
    const status = $("[data-ie-status]", bl), total = $$("[data-q]", bl).length;
    if (status) status.textContent = (names.length ? count + T(" von ", " of ") : "") + total + " " + T(total === 1 ? "Beitrag" : "Beiträge", total === 1 ? "post" : "posts");
    $("[data-blog-heading]", bl).textContent = names.join(" · ");
    $("[data-blog-count]", bl).textContent = count + " " + T(count === 1 ? "Beitrag" : "Beiträge", count === 1 ? "post" : "posts");
    // A one-post blog needs no toolbar. A bookmarked search must still be editable.
    if (bl.classList.contains("solo")) $(".bl-side",bl).hidden = !query && document.activeElement !== search;
    if (restoring) return;
    const params = new URLSearchParams();
    if (cat) params.set("topic", cat);
    if (tag) params.set("tag", tag);
    if (month) params.set("month", month);
    if (query) params.set("q", query);
    document.dispatchEvent(new CustomEvent("nwebos:query", {
      detail: { key: "blog", params, replace: document.activeElement === search }
    }));
  }
  function restoreBlog(bl) {
    const search = $("[data-bq]", bl);
    if (!search) return;
    const qs = new URLSearchParams(/\/blog$/.test(location.pathname) ? location.search : $("#app-blog")?.dataset.q);
    search.value = (qs.get("q") || "").slice(0, 100);
    const buttons = $$(".cats button", bl);
    const wanted = buttons.find(item => item.dataset.cat === qs.get("topic")) || buttons[0];
    for (const b of buttons) {
      b.classList.toggle("on", b === wanted);
      b.setAttribute("aria-pressed", String(b === wanted));
    }
    for (const [selector,key] of [["[data-filter-tag]","tag"],["[data-month]","month"]]) {
      const select = $(selector, bl);
      select.value = qs.get(key) || "";
      if (select.selectedIndex < 0) select.value = "";
    }
    filter(bl, true);
  }
  /* ---------- Blog browser (T-100): Back / Forward / Refresh / Home and the address bar ----------
     The Blog list and the post reader are one browser frame. Their in-window history is the list of blog addresses this
     tab visited (sessionStorage), kept in step with the real address: the shell reports every address change
     (nwebos:nav), the browser's own Back and Forward arrive as popstate. Going back to an address that is one step
     behind counts as Back, one step ahead as Forward, anything else starts a new branch, like a browser. */
  var IE_KEY = "nwebos.blog.hist", ieHist = { s: [], i: -1 }, ieMove = 0;
  try { var ieSaved = JSON.parse(sessionStorage.getItem(IE_KEY) || "null"); if (ieSaved && Array.isArray(ieSaved.s) && ieSaved.i < ieSaved.s.length) ieHist = ieSaved; } catch (e) {}
  var BLOG_URL = /^\/(?:(?:de|en)\/)?blog(?:\/(?!admin$|feed\.xml$)[a-z0-9-]+)?$/;
  function ieSave() { try { sessionStorage.setItem(IE_KEY, JSON.stringify(ieHist)); } catch (e) {} }
  function ieTrack(replace) {
    if (!BLOG_URL.test(location.pathname) || /[?&]preview=/.test(location.search)) { iePaint(); return; }
    var u = location.pathname + location.search, s = ieHist.s, i = ieHist.i;
    if (s[i] === u) { /* same entry */ }
    else if (ieMove < 0 && s[i - 1] === u || !ieMove && s[i - 1] === u && s[i + 1] !== u) ieHist.i--;
    else if (ieMove > 0 && s[i + 1] === u || !ieMove && s[i + 1] === u) ieHist.i++;
    else if (replace && i >= 0) s[i] = u;
    else { ieHist.s = s.slice(0, i + 1).concat(u).slice(-50); ieHist.i = ieHist.s.length - 1; }
    ieMove = 0;
    ieSave(); iePaint();
  }
  /* A window's own address: the list with its filters, a post with its path (never a preview token). */
  function ieAddress(root) {
    var en = EN, pre = en ? "/en" : "";
    if (root.classList.contains("bl")) return pre + "/blog" + (($("#app-blog") || {}).dataset?.q || "");
    var sec = $("#app-blog-post");
    return pre + (sec ? sec.dataset.path : "/blog/" + root.dataset.read);
  }
  function iePaint() {
    $$("#wins .win .ieb").forEach(function (root) {
      var back = $('[data-ie="back"]', root), fwd = $('[data-ie="fwd"]', root), field = $(".ie-addr input", root);
      var had = document.activeElement;
      if (back && back.tagName === "BUTTON") back.disabled = ieHist.i <= 0;
      if (fwd) fwd.disabled = ieHist.i < 0 || ieHist.i >= ieHist.s.length - 1;
      // A focused button that just became disabled would drop focus to the page: hand it to the other arrow or the field.
      if (had && had.disabled && (had === back || had === fwd)) {
        var other = had === back ? fwd : back;
        (other && !other.disabled ? other : field || root).focus();
      }
      if (field && document.activeElement !== field) field.value = location.host + ieAddress(root);
    });
  }
  /* Open a blog address in the frame. The list keeps one window: its filters are its address (no request). */
  function ieGo(url, fresh) {
    var u = new URL(url, location.href);
    if (u.origin !== location.origin) return;
    var bare = u.pathname.replace(/^\/(?:de|en)(?=\/)/, ""), sec = $("#app-blog");
    if (bare === "/blog" && sec && !fresh) {
      sec.dataset.q = u.search;
      return Promise.resolve(NwebOS.open(u.pathname)).then(function () { $$("#wins .bl").forEach(restoreBlog); ieTrack(); });
    }
    return Promise.resolve(NwebOS.open(u.pathname + u.search, { fresh: !!fresh }));
  }
  function ieStep(d) {
    var to = ieHist.s[ieHist.i + d];
    if (!to) return false;
    ieMove = d;
    ieGo(to);
    return true;
  }
  if (window.NwebOS) NwebOS.blogBrowser = { back: function () { return ieStep(-1); }, forward: function () { return ieStep(1); }, history: function () { return { s: ieHist.s.slice(), i: ieHist.i }; } };
  document.addEventListener("nwebos:nav", function (e) { ieTrack(!!(e.detail && e.detail.replace)); });
  window.addEventListener("popstate", function () { setTimeout(ieTrack, 0); });
  // Capture phase: these links and buttons are the browser's, not the desktop's generic "open the link's window".
  window.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".ieb .ie-tb [data-ie]");
    if (!b || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    if (b.disabled) return;
    var root = b.closest(".ieb"), k = b.dataset.ie;
    if (k === "back" && !ieStep(-1)) ieGo(b.getAttribute("href") || (EN ? "/en" : "") + "/blog");
    else if (k === "fwd") ieStep(1);
    else if (k === "reload") ieGo(ieAddress(root), true);
    else if (k === "home") {
      ieGo((EN ? "/en" : "") + "/blog");
    }
  }, true);
  // The address bar takes a blog address, any page of this site ("/chirp") or search words for the blog.
  function ieTarget(value) {
    var raw = String(value || "").trim().slice(0, 200), home = (EN ? "/en" : "") + "/blog";
    if (!raw) return home;
    var v = raw.replace(/^https?:\/\//i, ""), host = /^([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::\d+)?(?=\/|$)/i.exec(v);
    var ours = host && (host[1] === location.hostname || /(^|\.)nwebnotfound\.dev$/i.test(host[1]));
    if (host && !ours) return home + "?q=" + encodeURIComponent(raw.slice(0, 100));
    if (host) v = v.slice(host[0].length) || "/";
    if (!host && /^(?:(?:de|en)\/)?blog(?:[/?#]|$)/.test(v)) v = "/" + v;
    var m = /^\/(?:(de|en)\/)?blog(?:\/([a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?))?\/?(\?[^#]*)?(?:#.*)?$/.exec(v);
    if (m) {
      var base = m[1] ? "/" + m[1] + "/blog" : home;
      if (m[2]) return ["admin", "feed", "rss"].indexOf(m[2]) >= 0 ? base : base + "/" + m[2];
      var q = new URLSearchParams(m[3] || ""), keep = new URLSearchParams();
      ["q", "topic", "tag", "month"].forEach(function (k) { if (q.get(k)) keep.set(k, q.get(k).slice(0, 100)); });
      return base + (keep.toString() ? "?" + keep : "");
    }
    if ((host || v.charAt(0) === "/") && /^\/[a-z0-9@/_.?=&%-]*$/i.test(v) && v.slice(0, 2) !== "//") return v;
    return home + "?q=" + encodeURIComponent(raw.slice(0, 100));
  }
  document.addEventListener("submit", function (e) {
    var f = e.target.closest(".ieb .ie-addr");
    if (!f) return;
    e.preventDefault();
    var field = $("input", f), to = ieTarget(field.value);
    field.blur();
    var path = to.split("?")[0], bare = path.replace(/^\/(?:de|en)(?=\/)/, "");
    // Another language's address loads that page (the shell keeps one language per page).
    if (/^\/(de|en)\//.test(path) && (path.indexOf("/en/") === 0) !== EN) { location.href = to; return; }
    if (BLOG_URL.test(path)) ieGo(to);
    else if (bare === "/" || bare === "") location.href = to;
    else NwebOS.open(to);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || !e.target.matches || !e.target.matches(".ieb .ie-addr input")) return;
    // Esc puts back the address the window shows; a second Esc closes the window as usual.
    var shown = location.host + ieAddress(e.target.closest(".ieb"));
    if (e.target.value === shown) return;
    e.stopPropagation(); e.preventDefault();
    e.target.value = shown; e.target.select();
  }, true);
  document.addEventListener("focusin", function (e) { if (e.target.matches && e.target.matches(".ieb .ie-addr input")) setTimeout(function () { e.target.select(); }, 0); });
  window.addEventListener("popstate", function () {
    if (/\/blog$/.test(location.pathname)) $$("#wins .bl").forEach(restoreBlog);
    if (/\/changelog$/.test(location.pathname)) $$("#wins .cl2").forEach(restoreChangelog);
    if (/\/chirp(?:\/@[a-z]+)?$/.test(location.pathname)) $$("#wins .chirp").forEach(function (root) { chirpSync(root, location.search); });
    if (/\/portfolio$/.test(location.pathname)) {
      $("#wins .projects")?.dispatchEvent(new CustomEvent("nwebos:locate", { detail: location.search }));
    }
  });
  function filterChangelog(button, restoring) {
    var changelog = button.closest(".cl2"), category = button.dataset.clf;
    $$("[data-clf]", changelog).forEach(function (item) {
      var selected = item === button;
      item.classList.toggle("on", selected);
      item.setAttribute("aria-pressed", String(selected));
    });
    const more = $(".cl-more", changelog);
    if (more) {
      const summary = $("summary", more);
      summary.textContent = more.contains(button) ? button.textContent : summary.dataset.label;
      if (!restoring && more.open) {
        more.open = false;
        if (more.contains(button)) summary.focus({preventScroll:true});
      }
    }
    var timeline = $(".tl", changelog), count = 0, total = 0;
    $$(".tl > li", changelog).forEach(function (day) {
      var hasMatches = false;
      $$("[data-t]", day).forEach(function (entry) {
        var matches = !category || entry.dataset.t === category;
        entry.hidden = !matches;
        total++;
        if (matches) count++;
        hasMatches = hasMatches || matches;
      });
      day.hidden = !hasMatches;
    });
    timeline.hidden = !count;
    const counter = $(".cl-count", changelog);
    if (counter) counter.textContent = (category ? count + T(" von ", " of ") : "") +
      total + T(total === 1 ? " Eintrag" : " Einträge", total === 1 ? " update" : " updates");
    var status = $(".cl-empty", changelog);
    status.textContent = count ? "" : status.dataset.message;
    if (!restoring) document.dispatchEvent(new CustomEvent("nwebos:query", {
      detail: { key: "changelog", params: category ? { area: category } : {} }
    }));
  }
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape" || $("dialog[open]")) return;
    const more = $("#wins .cl-more[open]");
    if (more) {
      event.preventDefault();
      event.stopPropagation();
      more.open = false;
      $("summary", more).focus({preventScroll:true});
    }
  }, true);
  function closeOtherAreas(event) {
    $$("#wins .cl-more[open]").forEach(more => { if (!more.contains(event.target)) more.open = false; });
  }
  // A tap on a button can focus the enclosing window in WebKit. Keep
  // the disclosure in place until the click reaches the requested filter.
  document.addEventListener("mousedown", event => {
    if (event.button === 0 && event.target.closest(".cl-more [data-clf]")) event.preventDefault();
  });
  document.addEventListener("pointerdown", closeOtherAreas, true);
  document.addEventListener("focusin", closeOtherAreas);
  function restoreChangelog(changelog) {
    var here = /\/changelog$/.test(location.pathname);
    var area = new URLSearchParams(here ? location.search : $("#app-changelog")?.dataset.q).get("area");
    var filters = $$("[data-clf]", changelog);
    const selected = filters.find(b => b.dataset.clf === area);
    filterChangelog(selected || filters[0], true);
    // When the last entry in a temporary area was withdrawn, the actual
    // view, copied URL, saved window and language links must all say All.
    if (area !== null && (!selected || !area)) {
      document.dispatchEvent(new CustomEvent("nwebos:query", {
        detail: { key: "changelog", params: {}, replace: true }
      }));
    }
    // Keep the fragment target in the visible window, never in the hidden source section.
    $$("#app-changelog .tl h3[id]").forEach(function (h) { h.removeAttribute("id"); });
    $$(".tl h3", changelog).forEach(function (h) {
      h.id = $("time", h).dateTime;
      if (here && !h.parentElement.hidden && location.hash === "#" + h.id) h.scrollIntoView({ block: "start" });
    });
  }
  // reader: progress bar (CSS scroll timeline where supported, else this passive listener), TOC, saved progress
  function initReader(rd) {
    var sc = $(".rscroll", rd), bar = $(".prog i", rd), toc = $$(".toc [data-jump]", rd), key = rd.dataset.read, best = 0, sendT = 0, sent = 0;
    if (!sc) return;
    if (toc.length && rd.clientWidth < 666) $(".toc", rd).open = false;
    var k = key && (key.indexOf("writing:") === 0 ? key : "blog:" + key);
    var upd = function () {
      var max = sc.scrollHeight - sc.clientHeight, p = max > 0 ? Math.min(1, sc.scrollTop / max) : 0;
      if (!CSS_PROGRESS && bar) bar.style.setProperty("--p", p);
      if (toc.length) { var cur = toc[0]; toc.forEach(function (b) { var h = rd.querySelector("#" + CSS.escape(b.dataset.jump)); if (h && h.offsetTop - sc.offsetTop - 40 <= sc.scrollTop) cur = b; }); if (max > 0 && sc.scrollTop >= max - 2) cur = toc[toc.length - 1];   /* at the end: the last section, even when it can't reach the top */ toc.forEach(function (b) { b.classList.toggle("on", b === cur); }); }
      // Save the last few percent even when the previous update was over 90%.
      // Only a scroll to the end of real content counts, never opening a window.
      var pct = max > 0 && sc.scrollTop > 0 && sc.scrollTop >= max - 1 ? 100 : Math.min(99, Math.round(p * 100));
      if (!k || sent === 100) return;
      if (pct === 100) {
        clearTimeout(sendT);
        sent = 100;
        NwebOS.session().then(function (user) {
          if (!user) return NwebOS.unlock?.("leseratte");
          return post("/api/blog/progress", { key: k, pct: 100 }).then(function (r) {
            if (r.j.unlocked?.includes("leseratte")) NwebOS.unlock?.("leseratte", { account: true });
            if (r.s !== 200) sent = 0;
          });
        }).catch(function () { sent = 0; });
      } else if (window.__me?.user && pct >= sent + 10) {
        best = Math.max(best, pct); clearTimeout(sendT);
        sendT = setTimeout(function () { sent = best; post("/api/blog/progress", { key: k, pct: best }).catch(function () {}); }, 2500);
      }
    };
    sc.addEventListener("scroll", upd, { passive: true }); upd();
    var paper = $("[data-paper]", rd);
    if (paper) {
      var nightPaper = document.documentElement.dataset.theme === "summer-night";
      rd.classList.toggle("npaper", nightPaper);
      paper.setAttribute("aria-pressed", String(nightPaper));
    }
  }
  function shareProject(root) {
    const title = T("Projekt teilen", "Share a project");
    const label = T("Projektlink", "Project link");
    const s = NwebOS.sheet({ cls: "sub project-share", label: title, html:
      '<h2>' + title + '</h2><label>' + T("Projekt", "Project") + '<select></select></label>' +
      '<div class="feedu"><textarea readonly rows="2" aria-label="' + label + '"></textarea></div>' +
      '<div class="acts two"><button type="button" class="xpbtn go" data-share>' + T("Link kopieren", "Copy link") +
      '</button><button type="button" class="xpbtn" data-x>' + T("Schließen", "Close") + '</button></div>' });
    const picker = $("select", s), field = $("textarea", s);
    for (const row of $$("[data-project-id]", root)) {
      const option = new Option($("b", row).textContent, row.dataset.projectId);
      picker.add(option);
      if (row.hasAttribute("aria-current")) option.selected = true;
    }
    const update = () => {
      field.value = "https://nwebnotfound.dev/" + (EN ? "en" : "de") + "/portfolio?project=" + picker.value;
    };
    picker.addEventListener("change", update);
    update();
    picker.focus({ preventScroll: true });
    field.addEventListener("click", () => field.select());
    $("[data-share]", s).onclick = async () => {
      const id = picker.value, url = field.value;
      document.dispatchEvent(new CustomEvent("nwebos:query", {
        detail: { key: "portfolio", params: { project: id } }
      }));
      root.dispatchEvent(new CustomEvent("nwebos:locate", { detail: "?project=" + id }));
      try {
        await navigator.clipboard.writeText(url);
        if (!s.isConnected || id !== picker.value) return;
        NwebOS.closeSheet();
        NwebOS.toast("ok", T("Projektlink kopiert", "Project link copied"), picker.selectedOptions[0].textContent);
      } catch {
        if (!s.isConnected || id !== picker.value) return;
        field.focus();
        field.select();
        field.setSelectionRange(0, url.length);
      }
    };
  }

  function initProjects(root) {
    const list = $(".files",root), original = [...list.children], headers=$(".project-columns",root);
    const catalog = list.closest(".project-catalog"), pane = root.closest(".wc");
    let marked = null;
    // Use layout offsets so the opening animation cannot change the destination.
    // In a very short window the entire pane scrolls instead of the list.
    function revealProject() {
      if (!marked || !pane.clientHeight) return;
      const whole = catalog.offsetTop + catalog.offsetHeight > pane.clientHeight;
      const box = whole ? pane : catalog, top = marked.offsetTop + (whole ? catalog.offsetTop : 0);
      box.scrollTop = top - Math.max(0, (box.clientHeight - marked.offsetHeight) / 2);
    }
    const observer = window.ResizeObserver && new ResizeObserver(() => {
      if (!root.isConnected) observer.disconnect();
      else revealProject();
    });
    function locate(search) {
      const id = new URLSearchParams(search).get("project");
      observer?.disconnect();
      marked?.removeAttribute("aria-current");
      marked = original.find(r => r.dataset.projectId === id);
      if (marked) {
        marked.setAttribute("aria-current", "true");
        observer?.observe(pane);
        observer?.observe(catalog);
        revealProject();
      } else if (id !== null) {
        document.dispatchEvent(new CustomEvent("nwebos:query", {
          detail: { key: "portfolio", params: {}, replace: true }
        }));
        if (root.closest(".win.focus")) NwebOS.toast("info", T("Projekt nicht verfügbar", "Project unavailable"),
          T("Hier sind die öffentlichen Projekte.", "Here are the public projects."));
      }
    }
    if ($(".project-share")) NwebOS.closeSheet();
    root.addEventListener("nwebos:share-project", () => shareProject(root));
    root.addEventListener("nwebos:locate", e => locate(e.detail));
    const query = $("#app-portfolio")?.dataset.q;
    if (original.length < 2) return locate(query);
    let active=null, direction=0;
    const collator = new Intl.Collator(EN?"en":"de", {sensitivity:"base", numeric:true});
    // A playable game stays on top. Only the tiles below it are sorted.
    const lead = original.filter(row => $(".game-lead",row)), tiles = original.filter(row => !lead.includes(row));
    const stages = ["live","open","neu","bald","Idee","paused"];
    const stage = row => stages.findIndex(name => $(".st",row).classList.contains(name));
    const name = row => $("b",row).textContent;
    const label=$("[data-sorted]",root);
    $$("span",headers).forEach((span,n)=>{
      const title=span.textContent, b=document.createElement("button");
      b.type="button"; b.className="xpbtn"; b.textContent=title; b.dataset.sort=n?"status":"name";
      b.title=T("Nach "+title+" sortieren", "Sort by "+title);
      b.setAttribute("aria-pressed","false");
      b.addEventListener("click",()=>{
        if (active) { delete active.dataset.direction; active.setAttribute("aria-pressed","false"); }
        direction=active!==b ? 1 : direction===1 ? -1 : 0;
        active=direction ? b : null;
        const rows=tiles.slice();
        if (direction) {
          b.dataset.direction=direction===1?"asc":"desc";
          b.setAttribute("aria-pressed","true");
          rows.sort((a,c)=>direction*(n ? stage(a)-stage(c) : 0) || (n ? 1 : direction)*collator.compare(name(a),name(c)));
        }
        list.replaceChildren(...lead,...rows);
        const dir=direction===1?T("aufsteigend","ascending"):T("absteigend","descending");
        label.textContent=direction ? title+", "+dir : T("Originalreihenfolge", "Original order");
        if (marked) revealProject();
        else catalog.scrollTop = 0;
      });
      span.replaceWith(b);
    });
    locate(query);
  }
  function initWin(w) { if ($(".ieb", w)) setTimeout(ieTrack, 0); $$(".projects",w).forEach(initProjects); $$(".bl", w).forEach(restoreBlog); $$(".cl2", w).forEach(restoreChangelog); $$(".chirp", w).forEach(initChirp); $$(".rd", w).forEach(initReader); $$("[data-p3]", w).forEach(initProfile); }

  /* ---------- Chirp: one timeline, filters (?f=), views (?tab=search|saved|rss), grouped posts, copy buttons ----------
     The server renders the chosen filter and view; links keep every one reachable without JS. Here every change goes
     through nwebos:query, so the address, reload, back/forward, language links and the saved window all agree. */
  var CHIRP_FILTERS = ["all", "following", "games", "music", "reading", "updates", "guestbook"], CHIRP_VIEWS = ["search", "saved", "rss"];
  var FILTER_OF = { cardbound: "games", music: "music", blog: "reading", stories: "reading", website: "updates", server: "updates", pixelwall: "updates", guestbook: "guestbook" };
  /* Profile pages (/chirp/@blog): the window shows one profile's header and its sources' posts. Same table as HANDLE and
     PROFILE_SRC in src/chirp.js. The address is the window's path plus data-sub on #app-chirp. */
  var PROF_OF = { nwebos: "website", music: "music", blog: "blog", writing: "stories", cardbound: "cardbound" };
  var HANDLE_OF = { website: "nwebos", music: "music", blog: "blog", stories: "writing", cardbound: "cardbound" };
  var PROF_SRC = { website: ["website", "server", "pixelwall"], music: ["music"], blog: ["blog"], stories: ["stories"], cardbound: ["cardbound"] };
  var CHIRP_AT = /\/chirp(?:\/@[a-z]+)?\/?$/;
  function chirpProf(root) {
    var here = CHIRP_AT.test(location.pathname);   // the address is Chirp's: it names the profile (or none)
    var sub = here ? (/\/chirp\/@([a-z]+)\/?$/.exec(location.pathname) || [])[1] : (($("#app-chirp") || { dataset: {} }).dataset.sub || "").slice(2);
    return PROF_OF[sub] || "";
  }
  function chirpQuery(root) {
    var win = root.closest(".win"), here = CHIRP_AT.test(location.pathname) && win && win.classList.contains("focus");
    return new URLSearchParams(here ? location.search : ($("#app-chirp") && $("#app-chirp").dataset.q) || "");
  }
  // Same rules as chirpView in src/chirp.js: old ?tab=changelog, ?tab=guestbook and ?area= addresses still land.
  function chirpStateOf(q) {
    var tab = q.get("tab"), f = q.get("f"), area = q.get("area");
    return {
      view: CHIRP_VIEWS.indexOf(tab) >= 0 ? tab : "",
      f: CHIRP_FILTERS.indexOf(f) >= 0 ? f : tab === "changelog" ? "updates" : tab === "guestbook" ? "guestbook" : FILTER_OF[area] || "all",
    };
  }
  function chirpParams(f, view) {
    var p = {};
    if (view) p.tab = view; else if (f && f !== "all") p.f = f;
    return p;
  }
  function chirpShow(root, view) {
    if (root.dataset.view !== view && $(".ch-gone", root)) $(".ch-gone", root).remove();   // the note about a missing post has been read
    root.dataset.view = view;
    $$(".ch-tabs [data-ch-f]", root).forEach(function (a) { if (!view && !root.dataset.prof && a.dataset.chF === root.dataset.f) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    $$(".ch-tabs [data-ch-view]", root).forEach(function (a) { if (a.dataset.chView === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    if (view === "saved") chirpSavedList(root);
    $$("[data-ch-pane]", root).forEach(function (p) { p.hidden = p.dataset.chPane !== (view || "home"); });
    // Day anchors (#2026-12-16) live in the visible timeline only, never in the hidden source section.
    // Only the visible timeline keeps them; a heading that already has its id is left alone, so :target keeps matching.
    var keep = view ? [] : $$('[data-ch-pane="home"] h3[data-day]', root);
    $$("#app-chirp h3[id], .chirp h3[id]").forEach(function (h) { if (keep.indexOf(h) < 0) h.removeAttribute("id"); });
    keep.forEach(function (h) { if (h.id !== h.dataset.day) h.id = h.dataset.day; });
    // The composer is built when the timeline is first shown (a hidden one loads nothing). Never rebuilt here:
    // that would drop a draft.
    if (!view && window.NwebOS && NwebOS.guestbook) NwebOS.guestbook(root.closest(".win") || root);
  }
  /* Following: { area: newest entry seen }, kept in this browser. A followed source with something newer puts a dot on
     the Following filter; looking at Following clears it. */
  var FOLLOW = "nwebos.chirp.follow";
  function follows() { try { var f = JSON.parse(localStorage.getItem(FOLLOW) || "{}"); return f && typeof f === "object" && !Array.isArray(f) ? f : {}; } catch (e) { return {}; } }
  function keepFollows(f) { try { localStorage.setItem(FOLLOW, JSON.stringify(f)); } catch (e) { return; } if (window.NwebSync) NwebSync.touch("chirp"); }
  /* Your feed: the followed sources that have a feed (src/nwebos-apps.js FOLLOW_AREAS; visitor posts have none), sorted, so one
     selection is one address (/chirp/feed.xml?f=blog,music). Nothing is stored for it: the address is the selection. */
  var FEED_AREAS = ["blog", "cardbound", "music", "pixelwall", "server", "stories", "website"];
  function feedAreas() { var f = follows(); return FEED_AREAS.filter(function (a) { return typeof f[a] === "string"; }); }
  function newestOf(feed, area) { var row = $('.ch-tl .ch-row[data-t="' + area + '"][data-entry]', feed); return row ? row.dataset.entry : ""; }
  function chirpFollows(root, seen) {
    var feed = $("[data-ch-feed]", root); if (!feed) return;
    var f = follows(), changed = false, fresh = false;
    Object.keys(f).forEach(function (area) {
      var newest = newestOf(feed, area);
      if (typeof f[area] !== "string" || !newest || f[area] === newest) return;
      if (seen) { f[area] = newest; changed = true; } else fresh = true;
    });
    if (changed) keepFollows(f);
    $$("[data-ch-follow]", feed).forEach(function (b) {
      var on = typeof f[b.dataset.chFollow] === "string";
      b.setAttribute("aria-pressed", String(on)); b.textContent = on ? (EN ? "Following" : "Gefolgt") : (EN ? "Follow" : "Folgen");
    });
    var mine = $("[data-ch-mine]", root);
    if (mine) mine.hidden = !(root.dataset.f === "following" && !root.dataset.prof && feedAreas().length);
    var link = $('.ch-tabs [data-ch-f="following"]', root);
    if (link) {
      link.classList.toggle("fresh", fresh);
      if (fresh) link.setAttribute("aria-label", link.textContent + (EN ? ", something new" : ", etwas Neues")); else link.removeAttribute("aria-label");
    }
  }
  function chirpFilter(root, f) {
    var feed = $("[data-ch-feed]", root); if (!feed) return "all";
    if (CHIRP_FILTERS.indexOf(f) < 0) f = "all";
    var mine = follows(), count = 0, prof = root.dataset.prof || "";
    if (prof && !PROF_SRC[prof]) prof = "";
    if (prof) f = "all";   // a profile is not a filter: its own sources, nothing else
    var ok = function (row) {
      if (prof) return PROF_SRC[prof].indexOf(row.dataset.t) >= 0;
      return f === "all" || (f === "following" ? typeof mine[row.dataset.t] === "string" : row.dataset.f === f);
    };
    $$(".ch-tl > li", feed).forEach(function (day) {
      var any = false;
      $$(":scope > ul > li", day).forEach(function (row) { var on = ok(row); row.hidden = !on; any = any || on; if (on) count++; });
      day.hidden = !any;
    });
    $$("[data-ch-prof]", feed).forEach(function (p) { p.hidden = p.dataset.chProf !== prof; });
    $$("[data-ch-end]", feed).forEach(function (p) { p.hidden = p.dataset.chEnd !== prof; });
    $$("p.hint[data-f]", feed).forEach(function (p) { p.hidden = !!prof || (f !== "all" && p.dataset.f !== f); });
    if (!prof) root.dataset.f = f;   // the filter before a profile is kept: Back to Chirp returns to it
    chirpFollows(root, f === "following" && !prof);
    var none = $(".ch-none", feed);
    if (none) none.textContent = prof || count || !$(".ch-tl", feed) ? "" : f === "following" && !Object.keys(mine).length ? none.dataset.follow : none.dataset.message;
    return f;
  }
  /* ---------- permalinks (?post=), saved posts (this browser only) and search ---------- */
  var SAVED = "nwebos.chirp.saved", SAVED_MAX = 200;
  function savedItems() {
    try {
      var list = JSON.parse(localStorage.getItem(SAVED) || "[]");
      return Array.isArray(list) ? list.filter(function (x) { return x && typeof x.id === "string" && typeof x.title === "string"; }) : [];
    } catch (e) { return []; }
  }
  function entryRow(root, id) { return $$("[data-ch-feed] .ch-row[data-entry]", root).find(function (r) { return r.dataset.entry === id; }); }
  function rowDay(row) { var day = row.closest(".ch-tl > li"), time = day && $("h3 time", day); return time ? time.cloneNode(true) : null; }
  // A row for the Search and Saved lists: the timeline's own post plus its date, without its thread.
  function listRow(row) {
    var copy = row.cloneNode(true), time = rowDay(row), body = $(".ch-body", copy);
    copy.hidden = false; copy.classList.remove("is-post", "re"); copy.removeAttribute("aria-current");
    $$(".ch-thread", copy).forEach(function (t) { t.remove(); });
    chirpDetach(copy);
    if (time && body && !$(".ch-day", copy) && !copy.dataset.gbId) { var small = document.createElement("small"); small.className = "ch-day"; small.appendChild(time); $(".ch-by", body).appendChild(small); }
    return copy;
  }
  // A clone has no handlers. Its player goes back to the server-rendered <audio controls> (chirpPlayers dresses it
  // again once the list is filled). Its heart, reply and report buttons hand the click to the same button in the
  // live timeline, so state stays in one place; the live row is looked up at click time because a refresh replaces it.
  var CH_ACT = "[data-ch-heart], [data-ch-reply], .gb-acts button";
  function chirpDetach(copy) {
    $$("[data-ch-play]", copy).forEach(function (box) {
      var audio = $("audio", box);
      $$(":scope > :not(audio)", box).forEach(function (n) { n.remove(); });
      box.classList.remove("err"); delete box.dataset.ready;
      if (audio) audio.controls = true;
    });
    var own = function (r) { return $$(CH_ACT, r).filter(function (b) { return b.closest(".ch-row") === r; }); };
    own(copy).forEach(function (b, i) {
      b.removeAttribute("data-armed");
      b.onclick = function (ev) {
        var root = copy.closest(".chirp"), live = root && entryRow(root, copy.dataset.entry), l = live && own(live)[i];
        if (!l || l.className !== b.className || (l.matches("[data-ch-heart], [data-ch-reply]") && !l.dataset.armed)) return;   // signed out: the shared sign-in hint answers
        ev.stopPropagation();
        // Copies the live button's look: heart count, "Really report?", and the "Reported" note that replaces it.
        var mirror = function () {
          if (!l.isConnected) { var done = $(".gb-rep.done", live); if (done && b.isConnected) b.replaceWith(done.cloneNode(true)); return; }
          ["aria-pressed", "aria-label", "data-hearts"].forEach(function (a) { if (l.hasAttribute(a)) b.setAttribute(a, l.getAttribute(a)); });
          b.toggleAttribute("data-ask", l.hasAttribute("data-ask")); b.disabled = l.disabled; b.innerHTML = l.innerHTML;
        };
        b.onblur = function () { if (l.onblur && l.isConnected) l.onblur(); };
        var watch = new MutationObserver(mirror);
        watch.observe(live, { attributes: true, childList: true, subtree: true, characterData: true });
        setTimeout(function () { watch.disconnect(); }, 15000);
        l.click(); mirror();
      };
    });
  }
  function chirpSaves(root) {
    var ids = savedItems().map(function (x) { return x.id; });
    $$("[data-ch-save]", root).forEach(function (b) { b.setAttribute("aria-pressed", String(ids.indexOf(b.dataset.chSave) >= 0)); });
  }
  function chirpSavedList(root) {
    var ul = $("[data-ch-saved]", root); if (!ul) return;
    var items = savedItems();
    ul.replaceChildren.apply(ul, items.map(function (x) {
      var live = entryRow(root, x.id);
      if (live) return listRow(live);
      // Older than the timeline: what was stored when it was saved. Only addresses this site or the game could have given.
      var li = document.createElement("li"), body = document.createElement("div"), by = document.createElement("p"), who = document.createElement("b"), b = document.createElement("b"), act = document.createElement("div"), rm = document.createElement("button");
      li.className = "ch-row ch-old"; li.dataset.entry = x.id; body.className = "ch-body"; by.className = "ch-by"; b.className = "ch-ti";
      who.textContent = String(x.tag || ""); by.appendChild(who);
      if (x.day) { var small = document.createElement("small"); small.className = "ch-day"; small.textContent = String(x.day); by.appendChild(small); }
      if (/^(\/(?!\/)|https:\/\/cardbound\.nwebnotfound\.dev\/)/.test(x.href || "")) {
        var a = document.createElement("a"); a.href = x.href; a.textContent = x.title;
        if (x.href[0] !== "/") { a.target = "_blank"; a.rel = "noopener"; }
        b.appendChild(a);
      } else b.textContent = x.title;
      act.className = "ch-act"; rm.type = "button"; rm.className = "ch-a"; rm.dataset.chSave = x.id; rm.setAttribute("aria-label", (EN ? "Save" : "Merken") + ": " + x.title);
      rm.innerHTML = '<svg class="ch-i" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false"><path d="M3 1h8v13l-4-3-4 3z"/></svg>';
      act.appendChild(rm); body.append(by, b, act); li.appendChild(body);
      return li;
    }));
    $("[data-ch-saved-empty]", root).hidden = items.length > 0;
    chirpSaves(ul); chirpPlayers(ul);
  }
  function chirpSave(button) {
    var root = button.closest(".chirp"), id = button.dataset.chSave, list = savedItems(), at = list.findIndex(function (x) { return x.id === id; });
    if (at >= 0) list.splice(at, 1);
    else {
      var row = button.closest(".ch-row"), link = $(".ch-ti > a:not(.release-link)", row), title = link ? link.textContent : $(".ch-ti", row) ? $(".ch-ti", row).firstChild.textContent : $(".ch-msg", row) ? $(".ch-msg", row).textContent.slice(0, 80) : "";
      var time = $(".ch-day time", row) || rowDay(row), who = $(".ch-by b", row);
      list.unshift({ id: id, t: row.dataset.t || "", tag: who ? who.textContent : "", title: title, href: link ? link.getAttribute("href") : $("[data-ch-link]", row) ? $("[data-ch-link]", row).getAttribute("href") : "", day: time ? time.textContent : "" });
    }
    try { localStorage.setItem(SAVED, JSON.stringify(list.slice(0, SAVED_MAX))); } catch (e) { return; }
    if (window.NwebSync) NwebSync.touch("chirp");
    var inList = button.closest("[data-ch-saved]"), rows = inList && $$("[data-ch-save]", inList), pos = rows ? rows.indexOf(button) : -1;
    chirpSaves(root);
    tip(button, at >= 0 ? (EN ? "Removed" : "Entfernt") : (EN ? "Saved" : "Gemerkt"));
    if (inList) {
      chirpSavedList(root);
      // The row is gone: keep the keyboard in the list, or on the Saved icon when the list is empty.
      var left = $$("[data-ch-save]", inList);
      (left[Math.min(pos, left.length - 1)] || $('[data-ch-view="saved"]', root)).focus({ preventScroll: true });
    }
  }
  // A short word next to an icon button ("Copied", "Saved"), also read out through the window's status line.
  function tip(button, text) {
    button.dataset.tip = text;
    clearTimeout(button.chirpTimer);
    button.chirpTimer = setTimeout(function () { delete button.dataset.tip; }, 1800);
    var root = button.closest(".chirp"), say = root && $(".ch-say", root);
    if (say) { say.textContent = ""; setTimeout(function () { say.textContent = text; }, 30); }
  }
  function chirpFind(root, text) {
    var out = $("[data-ch-results]", root), status = $("[data-ch-hits]", root); if (!out) return;
    var q = text.replace(/\s+/g, " ").trim(), words = q.toLowerCase().split(" ").filter(Boolean);
    var hits = !words.length ? [] : $$("[data-ch-feed] .ch-row", root).filter(function (r) {
      var by = $(".ch-by b", r), hay = ((by ? by.textContent : "") + " " + $$(".ch-ti, .ch-body > p:not(.ch-by), .ch-msg", r).filter(function (p) { return p.closest(".ch-row") === r; }).map(function (p) { return p.textContent; }).join(" ")).toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
    var dayOf = function (r) { var t = rowDay(r); return t ? t.getAttribute("datetime") : ""; };
    hits = hits.map(function (r) { return { r: r, d: dayOf(r) }; }).sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
    out.replaceChildren.apply(out, hits.slice(0, 60).map(function (h) { return listRow(h.r); }));
    chirpSaves(out); chirpPlayers(out);
    status.textContent = !words.length ? (EN ? "Searches every post." : "Durchsucht alle Beiträge.")
      : !hits.length ? (EN ? "Nothing found. Try a shorter word." : "Nichts gefunden. Versuch es mit einem kürzeren Wort.")
      : EN ? hits.length + (hits.length === 1 ? " result" : " results") : hits.length + " Treffer";
  }
  function chirpMark(root, id) {
    $$(".ch-row.is-post", root).forEach(function (r) { r.classList.remove("is-post"); r.removeAttribute("aria-current"); });
    var row = id && entryRow(root, id); if (!row) return null;
    row.classList.add("is-post"); row.setAttribute("aria-current", "true");
    var group = row.closest(".ch-grp"); if (group) chirpGroup($(".ch-gb", group), true);
    return row;
  }
  function chirpSync(root, search) {
    var q = new URLSearchParams(search == null ? chirpQuery(root).toString() : search), state = chirpStateOf(q);
    var post = chirpMark(root, q.get("post"));
    if (post) state = { f: "all", view: "" };
    // An old link (#prof-blog on the filter) opens the profile page: the server cannot see the fragment.
    var oldProf = /^#prof-(website|music|blog|stories|cardbound)$/.exec(location.hash), prof = chirpProf(root);
    if (!prof && oldProf && /\/chirp\/?$/.test(location.pathname) && root.closest(".win") && root.closest(".win").classList.contains("focus")) {
      prof = oldProf[1];
      history.replaceState(history.state, "", (EN ? "/en" : "") + "/chirp/@" + HANDLE_OF[prof]);
      if ($("#app-chirp")) $("#app-chirp").dataset.sub = "/@" + HANDLE_OF[prof];
    }
    if (prof && !state.view && !post) state = { f: "all", view: "" }; else prof = "";
    if (prof) root.dataset.prof = prof; else delete root.dataset.prof;
    if (state.view === "search") {
      var field = $("[data-ch-search] [name=q]", root);
      if (field && document.activeElement !== field) field.value = (q.get("q") || "").slice(0, 80);
      chirpFind(root, q.get("q") || "");
    }
    chirpSaves(root);
    // Feed links point at a day (#2026-12-16): show everything, so that day is there.
    var hashDay = CHIRP_AT.test(location.pathname) && /^#\d{4}-\d{2}-\d{2}$/.test(location.hash) ? location.hash.slice(1) : "";
    if (hashDay && !q.get("f") && !q.get("tab")) state = { f: "all", view: "" };
    chirpFilter(root, state.f);
    chirpShow(root, state.view);
    chirpPlayers(root);
    if (post) post.scrollIntoView({ block: "center" });
    var day = chirpDay(root);
    if (day) day.scrollIntoView({ block: "start" });
  }
  // A feed link's day (#2026-12-16). Its heading gets its id after the page loaded, so the browser never makes it
  // :target; a class marks it instead. Also called after a live refresh replaced the headings.
  function chirpDay(root) {
    var iso = CHIRP_AT.test(location.pathname) && /^#\d{4}-\d{2}-\d{2}$/.test(location.hash) ? location.hash.slice(1) : "";
    var day = iso ? document.getElementById(iso) : null;
    if (day && (!root.contains(day) || day.closest("[hidden]"))) day = null;
    $$("h3.is-day", root).forEach(function (h) { if (h !== day) h.classList.toggle("is-day", false); });
    if (day) day.classList.add("is-day");
    return day;
  }
  // The hidden source section and the window share the server's ids (groups, the search field). Only the window
  // keeps them, so aria-controls and labels point at what is on screen. Day ids are handled by chirpShow.
  function chirpIds(root) {
    var src = document.getElementById("app-chirp");
    if (src && !src.contains(root)) $$("[id]", src).forEach(function (e) { if (e.tagName !== "H3") e.dataset.chId = e.id; e.removeAttribute("id"); });
    $$("[data-ch-id]", root).forEach(function (e) { e.id = e.dataset.chId; });
    if (!root.dataset.view) $$('[data-ch-pane="home"] h3[data-day]', root).forEach(function (h) { if (h.id !== h.dataset.day) h.id = h.dataset.day; });
  }
  /* ---------- the inline player: the native <audio> works without JS; this dresses it like the desktop ----------
     One tune at a time across Chirp. Nothing loads before Play (preload="none"). */
  // Chirp tunes join the same one-at-a-time rule as the Music app and the studio: starting any of them (also with the
  // native controls) announces itself, and every other Chirp tune stops.
  document.addEventListener("play", function (e) {
    var box = e.target && e.target.closest && e.target.closest("[data-ch-play]");
    if (box && e.target.tagName === "AUDIO") document.dispatchEvent(new CustomEvent("nwebos:audio", { detail: box }));
  }, true);
  document.addEventListener("nwebos:audio", function (e) {
    document.querySelectorAll("[data-ch-play] audio").forEach(function (a) { if (!a.paused && !(e.detail && e.detail.contains && e.detail.contains(a))) a.pause(); });
  });
  function fmtClock(s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
  function chirpPlayers(root) {
    $$("[data-ch-play]:not([data-ready])", root).forEach(function (box) {
      var audio = $("audio", box); if (!audio) return;
      box.dataset.ready = "1";
      var label = audio.getAttribute("aria-label") || "", title = label.replace(/^[^:]*:\s*/, "");
      var play = document.createElement("button"), seek = document.createElement("input"), clock = document.createElement("span"), name = document.createElement("b");
      play.type = "button"; play.className = "ch-pbtn"; name.textContent = title; clock.className = "ch-clock";
      seek.type = "range"; seek.min = "0"; seek.max = "0"; seek.step = "0.1"; seek.value = "0"; seek.disabled = true; seek.setAttribute("aria-label", (EN ? "Position" : "Position") + " · " + title);
      var paint = function () {
        var on = !audio.paused && !audio.ended;
        play.innerHTML = on ? '<svg class="ch-i" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false"><path d="M3 2h3v10H3zM8 2h3v10H8z"/></svg>'
          : '<svg class="ch-i" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false"><path d="M3 1h2v1h2v1h2v1h2v1h1v2h-1v1H9v1H7v1H5v1H3z"/></svg>';
        play.setAttribute("aria-label", (on ? (EN ? "Pause" : "Pause") : (EN ? "Play" : "Abspielen")) + " · " + title);
        play.setAttribute("aria-pressed", String(on));
        var d = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (d) { seek.max = String(d); seek.disabled = false; }
        if (document.activeElement !== seek) seek.value = String(audio.currentTime || 0);
        seek.style.setProperty("--p", d ? (audio.currentTime / d * 100).toFixed(2) + "%" : "0%");
        clock.textContent = fmtClock(audio.currentTime) + (d ? " / " + fmtClock(d) : "");
      };
      play.onclick = function () {
        if (audio.paused) { $$("audio", document).forEach(function (a) { if (a !== audio && !a.paused) a.pause(); }); NwebOS.musicStop?.(); audio.play().catch(function () { box.classList.add("err"); }); }
        else audio.pause();
      };
      seek.oninput = function () { audio.currentTime = +seek.value; paint(); };
      ["play", "pause", "ended", "timeupdate", "loadedmetadata", "durationchange"].forEach(function (ev) { audio.addEventListener(ev, paint); });
      audio.addEventListener("error", function () { box.classList.add("err"); clock.textContent = EN ? "Not available" : "Nicht verfügbar"; });
      audio.controls = false;
      box.append(play, name, clock, seek);
      paint();
    });
  }
  function initChirp(root) {
    chirpIds(root);
    if (root.dataset.ready) return chirpSync(root);
    root.dataset.ready = "1";
    if (!$(".ch-say", root)) { var say = document.createElement("p"); say.className = "ch-say sr"; say.setAttribute("role", "status"); root.appendChild(say); }
    var form = $("[data-ch-search]", root), timer;
    if (form) {
      var find = function (replace) {
        var value = form.elements.q.value.trim(), params = { tab: "search" };
        if (value) params.q = value;
        chirpFind(root, value);
        document.dispatchEvent(new CustomEvent("nwebos:query", { detail: { key: "chirp", params: params, replace: replace } }));
      };
      form.addEventListener("submit", function (event) { event.preventDefault(); clearTimeout(timer); find(true); });
      form.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { if (root.dataset.view === "search") find(true); }, 150); });
    }
    chirpSync(root);
  }
  // A grouped post ("Music · 27 new tracks") opens in place; the posts inside are ordinary posts.
  function chirpGroup(button, open) {
    if (open == null) open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    button.closest(".ch-grp").classList.toggle("open", open);
    if (open) chirpPlayers(button.closest(".ch-grp"));
  }
  // Open (area) or leave ("") a profile in the window: no request, the profile is in the page already.
  function chirpProfile(root, area, from) {
    var feed = $("[data-ch-feed]", root), pane = $('[data-ch-pane="home"]', root);
    if (!feed) return;
    if (area) {
      if (root.dataset.prof !== area) root._profFrom = from || null;
      root.dataset.prof = area;
    } else delete root.dataset.prof;
    chirpShow(root, "");
    chirpFilter(root, root.dataset.f || "all");
    if (pane) pane.scrollTop = 0;
    var app = $("#app-chirp"), sub = area ? "/@" + HANDLE_OF[area] : "";
    if (app) app.dataset.sub = sub;
    document.dispatchEvent(new CustomEvent("nwebos:query", { detail: { key: "chirp", sub: sub, params: area ? {} : chirpParams(root.dataset.f, "") } }));
    var target = area ? $("#pn-" + area, root) : (root._profFrom && root._profFrom.isConnected && !root._profFrom.closest("[hidden]") ? root._profFrom : $(".ch-tabs [aria-current]", root) || $(".ch-tabs a", root));
    if (target) { if (area) target.tabIndex = -1; target.focus({ preventScroll: !area }); }
    if (!area) root._profFrom = null;
  }
  NwebOS.chirp = {
    ids: chirpIds,
    sync: function (win) { $$(".chirp", win).forEach(function (root) { chirpSync(root); }); },
    // the live refresh keeps the reader's filter and open groups
    state: function (feed) { var root = feed.closest(".chirp"); return { f: root ? root.dataset.f : "all", prof: root ? root.dataset.prof || "" : "", open: $$(".ch-grp.open", feed).map(function (g) { return g.dataset.g; }) }; },
    apply: function (feed, state) {
      var root = feed.closest(".chirp"); if (!root) return;
      if (state.prof) root.dataset.prof = state.prof;
      chirpFilter(root, state.f);
      chirpSaves(root); chirpMark(root, chirpQuery(root).get("post"));
      state.open.forEach(function (g) { var row = $('.ch-grp[data-g="' + g + '"] .ch-gb', feed); if (row) chirpGroup(row, true); });
      chirpPlayers(root);
      if (!root.dataset.view && !feed.closest("[hidden]")) { $$("h3[data-day]", feed).forEach(function (h) { h.id = h.dataset.day; }); chirpDay(root); }
    }
  };
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return Promise.reject(new Error("no clipboard"));
  }

  /* ---------- Mein Profil v3: switches show this device's settings, the guest-stats card, the secret badge ---------- */
  var GUEST = [["mines", "nwebos.mines.stats.guest"], ["five", "nwebos.five.stats.guest"]];
  function guestStats() { var o = {}; GUEST.forEach(function (g) { try { var v = JSON.parse(localStorage.getItem(g[1])); if (v && v.played > 0) o[g[0]] = v; } catch (e) {} }); return o; }
  function initProfile(root) {
    const tabs = $$(".p3-tabs [role=tab]", root);
    for (const tab of tabs) {
      tab.id = tab.dataset.pane + "-tab";
      tab.tabIndex = tab.getAttribute("aria-selected") === "true" ? 0 : -1;
      tab.setAttribute("aria-controls", tab.dataset.pane);
      const panel = $("#" + tab.dataset.pane, root);
      panel.setAttribute("aria-labelledby", tab.id);
      if (tab.dataset.pane === "p3-badges") panel.tabIndex = 0;
    }
    $(".p3-tabs", root).addEventListener("keydown", function (event) {
      const current = tabs.indexOf(event.target);
      if (current < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
      const next = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      const tab = tabs[(next + tabs.length) % tabs.length];
      tab.focus({ preventScroll: true });
      tab.click();
    });
    var pr = window.NwebOS && NwebOS.prefs ? NwebOS.prefs() : null;
    if (pr) {
      $$("[data-p3-pref]", root).forEach(function (s) { s.setAttribute("aria-checked", String(!!pr[s.dataset.p3Pref])); });
      $$("[data-p3-theme]", root).forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.p3Theme === pr.theme)); });
    }
    var gs = guestStats(), card = $("[data-p3-merge]", root);
    if (card && (gs.mines || gs.five)) {
      var parts = []; if (gs.five) parts.push(gs.five.played + T(gs.five.played === 1 ? " Runde Fünf" : " Runden Fünf", gs.five.played === 1 ? " round of Five" : " rounds of Five"));
      if (gs.mines) parts.push(gs.mines.played + T(gs.mines.played === 1 ? " Runde Pixelminen" : " Runden Pixelminen", gs.mines.played === 1 ? " round of Pixel Mines" : " rounds of Pixel Mines"));
      $("[data-p3-merge-text]", card).textContent = T("Du hast vor dem Anmelden ", "Before signing in you played ") + parts.join(T(" und ", " and ")) + T(" gespielt. Sollen sie zu deinem Konto?", ". Add them to your account?");
      card.hidden = false;
    }
    NwebOS.showAchievements?.(root);
    // Signed accounts use the server clock. A guest gets the same Berlin hours
    // locally, without sending a request. Don't award restored hidden windows.
    if (document.documentElement.dataset.theme !== "summer-night" || !root.closest(".win.focus") ||
        root.querySelector('[data-badge="nacht"][data-account-date]')) return;
    var hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Berlin" }).format(new Date()));
    if (hour >= 6 && hour < 22) return;
    if (root.hasAttribute("data-guest")) NwebOS.unlock?.("nacht");
    else post("/api/profile/badges/night", {}).then(function (r) {
      if (r.s === 200) NwebOS.unlock?.("nacht", { account: true, quiet: !r.j.unlocked });
    }).catch(function () {});
  }
  new MutationObserver(function (ms) { ms.forEach(function (m) { [].forEach.call(m.addedNodes, function (n) { if (n.classList && n.classList.contains("win")) initWin(n); }); }); }).observe($("#wins"), { childList: true });
  /* another device changed follows or saved posts (nwebos-sync.js stored them): repaint the open Chirp windows */
  document.addEventListener("nwebos:sync", function (e) {
    if (!e.detail || e.detail.ns !== "chirp") return;
    $$(".chirp").forEach(function (root) { chirpFollows(root, false); chirpSaves(root); chirpSavedList(root); });
  });
  document.addEventListener("nwebos:content", function (e) { initWin(e.detail); });   /* a window got new content (another post) */

  document.addEventListener("click", function (e) {
    var t = e.target, win = t.closest(".win"), b;
    if ((b = t.closest("[data-pane]"))) {
      var scope = win || document, grp = b.closest("nav, ul") || scope, names = $$("[data-pane]", grp).map(function (x) { return x.dataset.pane; });
      $$("[data-pane]", grp).forEach(function (x) { x.classList.toggle("on", x === b); if (x.getAttribute("role") === "tab") x.setAttribute("aria-selected", String(x === b)); });
      if (b.getAttribute("role") === "tab" && b.scrollIntoView) b.scrollIntoView({ block: "nearest", inline: "nearest" });
      $$("[data-panel]", scope).filter(function (s) { return names.indexOf(s.dataset.panel) >= 0; }).forEach(function (s) { s.hidden = s.dataset.panel !== b.dataset.pane; });
      if (b.closest(".p3-tabs")) {
        $$("[role=tab]", grp).forEach(function (tab) { tab.tabIndex = tab === b ? 0 : -1; });
        document.dispatchEvent(new CustomEvent("nwebos:query", {
          detail: { key: "profile", params: b.dataset.pane === "p3-over" ? {} :
            { tab: b.dataset.pane === "p3-set" ? "settings" : b.dataset.pane.slice(3) }, replace: true }
        }));
      }
      return;
    }
    if ((b = t.closest("[data-p3-tab]"))) { e.preventDefault(); var tb = $('.p3-tabs [data-pane="p3-' + b.dataset.p3Tab + '"]', b.closest("[data-p3]")); if (tb) { tb.focus({ preventScroll: true }); tb.click(); } return; }
    if ((b = t.closest("[data-p3-pref]"))) {
      var on = b.getAttribute("aria-checked") !== "true", pr = {}; pr[b.dataset.p3Pref] = on; b.setAttribute("aria-checked", String(on));
      if (window.NwebOS && NwebOS.setPref) NwebOS.setPref(pr);
      return;
    }
    if ((b = t.closest("[data-p3-theme]"))) {
      $$("[data-p3-theme]", b.parentElement).forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      if (window.NwebOS && NwebOS.setPref) NwebOS.setPref({ theme: b.dataset.p3Theme });
      return;
    }
    if ((b = t.closest("[data-p3-merge-yes]"))) {
      var gs = guestStats(), body = { stats: gs, variant: gs.five && gs.five.variant === "en" ? "en" : "de" };
      b.disabled = true;
      post("/api/profile/games/merge", body).then(function (r) {
        if (r.s === 200) { GUEST.forEach(function (g) { try { localStorage.removeItem(g[1]); } catch (e) {} }); if (window.NwebOS && NwebOS.toast) NwebOS.toast("ok", T("Übernommen", "Added"), T("Deine Spiele zählen jetzt für dein Konto.", "Your games now count for your account.")); setTimeout(function () { location.reload(); }, 600); }
        else if (r.s === 409) { GUEST.forEach(function (g) { try { localStorage.removeItem(g[1]); } catch (e) {} }); var mc = b.closest("[data-p3-merge]"); if (mc) mc.hidden = true; if (window.NwebOS && NwebOS.toast) NwebOS.toast("info", T("Schon übernommen", "Already added"), T("Dein Konto hat die Spiele von vor dem Anmelden bereits.", "Your account already has the games from before you signed in.")); }
        else { b.disabled = false; if (window.NwebOS && NwebOS.toast) NwebOS.toast("err", T("Nicht übernommen – nochmal versuchen.", "Not added – try again.")); }
      });
      return;
    }
    if ((b = t.closest("[data-p3-merge-no]"))) { GUEST.forEach(function (g) { try { localStorage.removeItem(g[1]); } catch (e) {} }); var mc = b.closest("[data-p3-merge]"); if (mc) mc.hidden = true; return; }
    if ((b = t.closest(".clf [data-clf]"))) { filterChangelog(b); return; }
    if ((b = t.closest(".chirp .ch-tabs a[data-ch-f], .chirp .ch-tabs a[data-ch-view]"))) {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // a new browser tab gets the no-JS page
      e.preventDefault();
      var chirpRoot = b.closest(".chirp"), view = b.dataset.chView || "", f = b.dataset.chF || chirpRoot.dataset.f || "all";
      delete chirpRoot.dataset.prof;   // a filter or a tool leaves the profile
      if (b.dataset.chF) chirpFilter(chirpRoot, f);
      chirpShow(chirpRoot, view);
      if (view === "search") { var field = $("[data-ch-search] [name=q]", chirpRoot); if (field) field.focus(); }
      var pane = $('[data-ch-pane="home"]', chirpRoot); if (b.dataset.chF && pane) pane.scrollTop = 0;
      document.dispatchEvent(new CustomEvent("nwebos:query", { detail: { key: "chirp", sub: "", params: chirpParams(f, view) } }));
      return;
    }
    // A post's picture or name opens that source's profile in the same window (the address is /chirp/@blog).
    if ((b = t.closest(".chirp a[data-ch-prof-go]"))) {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var profRoot = b.closest(".chirp");
      if (!profRoot || !$('[data-ch-prof="' + b.dataset.chProfGo + '"]', profRoot)) return;
      e.preventDefault(); chirpProfile(profRoot, b.dataset.chProfGo, b);
      return;
    }
    if ((b = t.closest(".chirp a[data-ch-back]"))) {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault(); chirpProfile(b.closest(".chirp"), "");
      return;
    }
    // Retry on a profile whose articles did not load: ask the page again (its failure is only cached for 20 seconds).
    if ((b = t.closest(".chirp [data-ch-retry]"))) {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault(); b.setAttribute("aria-busy", "true"); b.textContent = EN ? "Trying again…" : "Versuche es erneut …"; location.reload();
      return;
    }
    if ((b = t.closest(".chirp [data-ch-copy]"))) {
      copyText(b.dataset.chCopy).then(function () { tip(b, EN ? "Link copied" : "Link kopiert"); }, function () { location.href = b.dataset.chCopy; });
      return;
    }
    if ((b = t.closest(".chirp .ch-gb"))) { chirpGroup(b); return; }
    if ((b = t.closest(".chirp [data-ch-yourfeed]"))) {
      var mineAreas = feedAreas();
      if (mineAreas.length && window.NwebOS && NwebOS.subscribe) NwebOS.subscribe("follow", (EN ? "/en" : "") + "/chirp/feed.xml?f=" + mineAreas.join(","), true);
      return;
    }
    if ((b = t.closest(".chirp [data-ch-follow]"))) {
      var followed = follows(), source = b.dataset.chFollow, home = b.closest("[data-ch-feed]");
      if (typeof followed[source] === "string") delete followed[source]; else followed[source] = newestOf(home, source);
      keepFollows(followed); chirpFollows(b.closest(".chirp"), false); return;
    }
    if ((b = t.closest(".chirp [data-ch-save]"))) { chirpSave(b); return; }
    if ((b = t.closest(".chirp [data-ch-link]"))) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;   // a new tab, like any link
      e.preventDefault();
      var url = new URL(b.getAttribute("href"), location.origin).href;
      copyText(url).then(function () { tip(b, EN ? "Link copied" : "Link kopiert"); }, function () { location.href = url; });
      return;
    }
    // Hearts and replies without an account: point at the sign-in above the timeline.
    if ((b = t.closest(".chirp [data-ch-heart]:not([data-armed]), .chirp [data-ch-reply]:not([data-armed])"))) {
      var cr = b.closest(".chirp"), signIn = cr && $(".ch-compose .discord", cr);
      if (signIn) { signIn.scrollIntoView({ block: "nearest" }); signIn.focus(); tip(b, EN ? "Sign in first" : "Erst anmelden"); }
      return;
    }
    if ((b = t.closest(".chirp [data-copy-feed]"))) {
      var label = b.dataset.label || (b.dataset.label = b.textContent), url = b.dataset.copyFeed;
      copyText(url).then(function () {
        b.textContent = T("Kopiert ✓", "Copied ✓");
      }, function () {
        // No clipboard (insecure context, denied): select the address so Ctrl+C works.
        b.textContent = T("Markiert", "Selected");
        var link = b.parentElement.querySelector(".ch-url");
        if (link) { var r = document.createRange(); r.selectNodeContents(link); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
      }).then(function () { clearTimeout(b.chirpTimer); b.chirpTimer = setTimeout(function () { b.textContent = label; }, 2400); });
      return;
    }
    if ((b = t.closest(".cats [data-cat]"))) {
      var bl = b.closest(".bl");
      $$(".cats button", bl).forEach(function (category) {
        var selected = category === b;
        category.classList.toggle("on", selected);
        category.setAttribute("aria-pressed", String(selected));
      });
      filter(bl);
      return;
    }
    if ((b = t.closest(".bl [data-clear]"))) {
      e.preventDefault();
      const blog = b.closest(".bl");
      $("[data-bq]", blog).value = "";
      $("[data-filter-tag]", blog).value = "";
      $("[data-month]", blog).value = "";
      $(".cats [data-cat='']", blog).click();
      const target = blog.classList.contains("solo") ? $(".journal-link", blog) : $("[data-bq]", blog);
      target?.focus({ preventScroll:true });
      return;
    }
    if ((b = t.closest("[data-react]"))) {
      var grp2 = b.closest("[data-rx]");
      post("/api/blog/react", { slug: grp2.dataset.rx, kind: b.dataset.react }).then(function (r) {
        if (r.s === 401) { var n = $(".rxn small", grp2.parentNode); if (n) { n.classList.add("flash"); setTimeout(function () { n.classList.remove("flash"); }, 1200); } return; }
        if (r.s !== 200) return;
        b.setAttribute("aria-pressed", String(r.j.on));
        ["heart", "star", "sun"].forEach(function (k) { var x = $("[data-react='" + k + "'] em", grp2); if (x) x.textContent = r.j.counts[k]; });
      });
      return;
    }
    if ((b = t.closest("[data-fs]"))) { var rd = b.closest(".rd"), cur = parseFloat(getComputedStyle(rd).getPropertyValue("--fs")) || 14; rd.style.setProperty("--fs", Math.max(12, Math.min(20, cur + +b.dataset.fs)) + "px"); return; }
    if ((b = t.closest(".rd button[data-paper]"))) { var rd2 = b.closest(".rd"), on2 = rd2.classList.toggle("npaper"); b.setAttribute("aria-pressed", String(on2)); return; }
    if ((b = t.closest("[data-jump]"))) { e.preventDefault(); var rd3 = b.closest(".rd"), h = rd3.querySelector("#" + CSS.escape(b.dataset.jump)), sc = $(".rscroll", rd3); if (h) sc.scrollTo({ top: h.offsetTop - sc.offsetTop - 8, behavior: RM ? "auto" : "smooth" }); return; }
    if ((b = t.closest("[data-print]"))) { if (window.NwebOS && NwebOS.closeSheet) NwebOS.closeSheet(); window.print(); return; }
    if ((b = t.closest("[data-rexp]"))) {   /* phone: EPUB + print as sheet actions (Planner 08.11.) */
      var ex = b.closest(".page") && $(".rexp", b.closest(".page")); if (!ex) return;
      if (!(window.NwebOS && NwebOS.sheet)) { ex.style.display = "flex"; b.parentNode.hidden = true; return; }   /* before the sheet component (#123): show the actions inline */
      NwebOS.sheet({ cls: "rexps", label: b.textContent, html: '<h2>' + b.textContent + "</h2>" + ex.innerHTML.replace(/class="xpbtn"/g, 'class="xpbtn wide"') + '<p class="acts"><button type="button" class="xpbtn" data-x>' + T("Schließen", "Close") + "</button></p>" });
      return;
    }   /* chapter window: print the page (print CSS shows only it) */
    if ((b = t.closest("[data-copy]"))) { copyPost(b.dataset.copy, b.closest(".rbook")); return; }
    if ((b = t.closest(".mctl [aria-disabled=true]"))) return;   /* no tracks yet: the controls do nothing */
    if ((b = t.closest(".trt tbody tr"))) {
      var table = b.closest("table"), file = $("[data-trash-file]", b), note = $(".trnote span", b.closest(".trw"));
      if (!file || !note) return;
      var select = !b.classList.contains("sel");
      if (!note.dataset.prompt) note.dataset.prompt = note.textContent;
      $$(".trt tbody tr", table).forEach(function (row) {
        row.classList.toggle("sel", select && row === b);
        $("[data-trash-file]", row).setAttribute("aria-pressed", String(select && row === b));
      });
      file.focus({ preventScroll: true });
      note.textContent = select ? file.dataset.trashFile : note.dataset.prompt;
      return;
    }
    if ((b = t.closest("[data-trash-empty]"))) {   /* phone audit A3: a danger sheet instead of the box in the list */
      var tw = b.closest(".trw"), n0 = $$(".trt tbody tr", tw).length;
      if (!(window.NwebOS && NwebOS.ask)) { $(".trq", tw).hidden = false; return; }
      b.focus({ preventScroll: true });
      NwebOS.ask({ title: T("Papierkorb leeren?", "Empty the recycle bin?"), text: T("Alle " + n0 + " Beispieldateien werden bis zum nächsten Öffnen ausgeblendet.", "All " + n0 + " sample files will be hidden until you reopen the bin."), yes: T("Leeren", "Empty"), no: T("Abbrechen", "Cancel"), danger: true })
        .then(function (ok) { if (ok) { var y = $("[data-trash-yes]", tw); if (y) y.click(); } });
      return;
    }
    if ((b = t.closest("[data-trash-no]"))) { b.closest(".trq").hidden = true; return; }
    if ((b = t.closest("[data-trash-yes]"))) {
      var w2 = b.closest(".trw"), empty = $(".tempty", w2);
      $(".trq", w2).hidden = true; $(".trt", w2).hidden = true;
      $("[data-trash-empty]", w2).hidden = true;
      $("[data-trash-count]", w2).textContent = T("0 Objekte", "0 items");
      empty.hidden = false; empty.focus({ preventScroll: true });
      return;
    }
    if ((b = t.closest("[data-focus-search]"))) {
      if (matchMedia("(max-width:700px)").matches) { var ms = $("[data-msearch]"); if (ms) { ms.click(); return; } }
      if (win) $(".wb.x", win).click(); setTimeout(function () { var st = $("#startb"); if (st && $("#startm").hidden) st.click(); var q = $("#smq") || $("#hq"); if (q) q.focus(); }, 30); return;
    }
    if ((b = t.closest("[data-pf-delete]"))) {   /* phone audit A3: a danger sheet, not window.confirm() */
      var go = function () { post("/api/profile/delete", { confirm: "delete" }).then(function (r) { if (r.s === 200) { try { sessionStorage.setItem("nwebos.deleted", "1"); } catch (e) {} location.href = EN ? "/en" : "/"; } else if (window.NwebOS) NwebOS.toast("err", T("Nicht gelöscht – nochmal versuchen.", "Not deleted – try again.")); }); };
      if (!(window.NwebOS && NwebOS.ask)) { if (confirm(T("Wirklich alle deine Gästebuch-Einträge, deinen Lesefortschritt, deine Reaktionen und Sitzungen löschen?", "Really delete all your guestbook entries, reading progress, reactions and sessions?"))) go(); return; }
      NwebOS.ask({ title: T("Alle deine Daten löschen?", "Delete all your data?"), text: T("Deine Gästebuch-Einträge, dein Lesefortschritt, deine Reaktionen, Spiele-Werte, Abzeichen, Einstellungen und alle Anmeldungen werden gelöscht. Das geht nicht rückgängig.", "Your guestbook entries, reading progress, reactions, game stats, badges, settings and all sessions are deleted. This can’t be undone."), yes: T("Ja, alles löschen", "Yes, delete everything"), no: T("Behalten", "Keep my data"), danger: true, stack: true })
        .then(function (ok) { if (ok) go(); });
      return;
    }
  });
  document.addEventListener("input", function (e) {
    var bq = e.target.closest("[data-bq]"); if (bq) filter(bq.closest(".bl"));
    var r = e.target; if (r.type === "range") r.style.setProperty("--v", (r.value - r.min) / ((r.max - r.min) || 1) * 100);   /* slider fill (phone polish 2) */
  });
  document.addEventListener("change", function (e) {
    if (e.target.matches(".journal select[data-month], .journal select[data-filter-tag]")) filter(e.target.closest(".bl"));
  });
  document.addEventListener("submit", function (e) { if (e.target.closest(".bsearch, .bl-side")) e.preventDefault(); });   /* search and categories filter in place (without JS the form loads the filtered list) */
  document.addEventListener("keydown", function (e) {
    if (e.target.matches("[data-trash-file]") && !e.altKey && !e.ctrlKey && !e.metaKey && ["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      var files = $$("[data-trash-file]", e.target.closest("table")), last = files.length - 1;
      var next = e.key === "Home" ? 0 : e.key === "End" ? last : files.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1);
      e.preventDefault();
      files[Math.max(0, Math.min(last, next))].focus();
      return;
    }
    if (e.key === "/" && !$("dialog[open]") && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || "")) { var w = $(".win.focus [data-bq]"); if (w && w.getClientRects().length) { e.preventDefault(); w.focus(); } }
  });
  $$("#wins .win").forEach(initWin);
  ieTrack();
  try { if (sessionStorage.getItem("nwebos.deleted")) { sessionStorage.removeItem("nwebos.deleted"); setTimeout(function () { if (window.NwebOS && NwebOS.toast) NwebOS.toast("ok", T("Deine Daten sind gelöscht.", "Your data is deleted.")); }, 300); } } catch (e) {}
})();

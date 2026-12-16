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
  window.addEventListener("popstate", function () {
    if (/\/blog$/.test(location.pathname)) $$("#wins .bl").forEach(restoreBlog);
    if (/\/changelog$/.test(location.pathname)) $$("#wins .cl2").forEach(restoreChangelog);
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
    const preview = $(".project-preview",root), folder=preview.cloneNode(true);
    const catalog = list.closest(".project-catalog"), pane = root.closest(".wc");
    let marked = null;
    // Use layout offsets so the opening animation cannot change the destination.
    // In a very short window the entire pane scrolls instead of the list.
    function revealProject() {
      if (!marked || !pane.clientHeight) return;
      const whole = catalog.offsetTop + catalog.offsetHeight > pane.clientHeight;
      const box = whole ? pane : catalog, bar = whole ? 0 : headers.offsetHeight;
      const top = marked.offsetTop + (whole ? catalog.offsetTop : 0);
      box.scrollTop = top - bar - Math.max(0, (box.clientHeight - bar - marked.offsetHeight) / 2);
    }
    const observer = window.ResizeObserver && new ResizeObserver(() => {
      if (!root.isConnected) observer.disconnect();
      else revealProject();
    });
    function show(item) {
      if (!item) item = marked;
      if (!item) {
        preview.replaceChildren(...folder.cloneNode(true).children);
        return;
      }
      const picture=$("img,svg",item).cloneNode(true);
      const name=$("b",item).cloneNode(true);
      const link=$("a",item);
      const info=document.createElement("small");
      info.textContent=$(".st",item).textContent;
      if (link) {
        const path=document.createElement("span");
        const url=new URL(link.href);
        path.textContent=link.classList.contains("game-launch") ? T("Öffnet einen neuen Tab", "Opens in a new tab") :
          url.origin===location.origin ? url.pathname : url.hostname+" ↗";
        info.append(path);
      }
      preview.replaceChildren(picture,name,info);
    }
    function locate(search) {
      const id = new URLSearchParams(search).get("project");
      observer?.disconnect();
      marked?.removeAttribute("aria-current");
      marked = original.find(r => r.dataset.projectId === id);
      show(marked);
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
    for (const item of original) {
      item.addEventListener("pointerenter", e=>{ if(e.pointerType==="mouse") show(item); });
      item.addEventListener("focusin", ()=>show(item));
    }
    list.addEventListener("pointerleave",()=>show(list.contains(document.activeElement) ? document.activeElement.closest("li") : null));
    list.addEventListener("focusout",e=>{ if(!list.contains(e.relatedTarget)) show(null); });
    if (original.length < 2) return locate(query);
    let active=null, direction=0;
    const collator = new Intl.Collator(EN?"en":"de", {sensitivity:"base", numeric:true});
    const names = $$(".project-columns span",root).map(span=>span.textContent);
    const label=$("[data-sorted]",root);
    headers.replaceChildren(...names.map((name,n)=>{
      const b=document.createElement("button");
      b.type="button"; b.textContent=name; b.dataset.sort=n?"status":"name";
      b.title=T("Nach "+name+" sortieren", "Sort by "+name);
      b.addEventListener("click",()=>{
        if (active) delete active.dataset.direction;
        direction=active!==b ? 1 : direction===1 ? -1 : 0;
        active=direction ? b : null;
        const rows=original.slice();
        if (direction) {
          b.dataset.direction=direction===1?"asc":"desc";
          const by=n ? ".st" : "b";
          rows.sort((a,c)=>direction*collator.compare($(by,a).textContent,$(by,c).textContent));
        }
        list.replaceChildren(...rows);
        const dir=direction===1?T("aufsteigend","ascending"):T("absteigend","descending");
        label.textContent=direction ? name+", "+dir : T("Originalreihenfolge", "Original order");
        show(null);
        if (marked) revealProject();
        else catalog.scrollTop = 0;
      });
      return b;
    }));
    locate(query);
  }
  function initWin(w) { $$(".projects",w).forEach(initProjects); $$(".bl", w).forEach(restoreBlog); $$(".cl2", w).forEach(restoreChangelog); $$(".rd", w).forEach(initReader); $$("[data-p3]", w).forEach(initProfile); }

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
  document.addEventListener("submit", function (e) { if (e.target.closest(".bsearch")) e.preventDefault(); });   /* search filters in place */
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
  try { if (sessionStorage.getItem("nwebos.deleted")) { sessionStorage.removeItem("nwebos.deleted"); setTimeout(function () { if (window.NwebOS && NwebOS.toast) NwebOS.toast("ok", T("Deine Daten sind gelöscht.", "Your data is deleted.")); }, 300); } } catch (e) {}
})();

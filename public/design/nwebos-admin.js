/* NwebOS Verwaltung window (admin only: the server renders it, its entry points and /api/admin only for admins).
   Design: mockups/nwebos/apps/admin (one list + edit pattern). Loaded by the shell on the first open of the admin
   window (docs/nwebos-modules.md).
   Saving (D1 budget, Planner 08.11.): content that is public at once (texts, projects, live news) is saved with the
   button (or Ctrl/⌘+S); typing only keeps a local draft in this browser. Drafts (news) save to D1 1.5 s after the
   last change, and only when something changed. Every save sends the version it started from; a 409 shows the
   "changed in another tab" banner instead of overwriting. Markdown previews use the server's sanitised renderer. */
(function () {
  "use strict";
  var stamp = document.currentScript?.src ? new URL(document.currentScript.src).search : "";
  var API = "/api/admin";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  async function call(method, path, body) {
    // A read can be retried safely. Never time out or repeat a write that may
    // already have reached the server.
    const read = method === "GET" ? new AbortController() : null;
    const timeout = read && setTimeout(() => read.abort(), 15000);
    try {
      const r = await fetch((path.startsWith("/api/") ? "" : API) + path, {
        method, credentials: "same-origin", signal: read?.signal, cache: read ? "no-store" : "default",
        headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined
      });
      const data = await r.json().catch(() => null);
      return { s: read && r.ok && !data ? 502 : r.status, j: data || {} };
    } catch { return { s: 0, j: {} }; }
    finally { if (read) clearTimeout(timeout); }
  }
  function mountAdmin(el, ctx) {
    var en = ctx.lang === "en", T = function (d, e) { return en ? e : d; };
    const itemTitle = item => (en && item.title_en) || item.title_de || item.title;
    var $ = function (s, r) { return (r || el).querySelector(s); }, $$ = function (s, r) { return [].slice.call((r || el).querySelectorAll(s)); };
    var SPR = "/design/nwebos-icons.svg" + stamp;
    var spr = function (k, n) { return '<svg width="' + (n || 16) + '" height="' + (n || 16) + '" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="' + SPR + "#i-" + k + '"/></svg>'; };
    var ic = function (k, n) { var t = document.getElementById("ic-" + k); return t ? t.innerHTML.replace(/width="\d+" height="\d+"/, 'width="' + (n || 16) + '" height="' + (n || 16) + '"') : spr(k, n); };
    var hm = function (ms) { return new Date(ms).toLocaleTimeString(en ? "en-GB" : "de-DE", { hour: "2-digit", minute: "2-digit" }); };
    var when = function (ms) { if (!ms) return ""; var d = new Date(ms), t = new Date(); return d.toDateString() === t.toDateString() ? T("heute ", "today ") + hm(ms) : d.toLocaleDateString(en ? "en-GB" : "de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }); };
    var dmy = function (iso) { return iso ? iso.slice(8, 10) + "." + iso.slice(5, 7) + "." + iso.slice(0, 4) : ""; };
    var toast = function (k, a, b) { if (window.NwebOS && NwebOS.toast) NwebOS.toast(k, a, b); };
    var go = function (url) { if (window.NwebOS && NwebOS.open) NwebOS.open(url); else location.href = url; };
    var base = en ? "/en/admin" : "/admin";
    var SEC = {
      home: { icon: "about", t: T("Über mich", "About me") },
      shelf: { icon: "book", t: T("Bibliothek-Regal", "Library shelf") },
      projects: { icon: "portfolio", t: T("Projekte", "Projects") },
      blog: { icon: "blog", t: "Blog", url: (en ? "/en" : "") + "/blog/admin" },
      writing: { icon: "writing", t: T("Texte & Kapitel", "Writing & chapters") },
      studio: { icon: "music", t: "Studio" },
      changelog: { icon: "changelog", t: T("Neuigkeiten", "What's new") },
      guestbook: { icon: "guestbook", t: T("Gästebuch", "Guestbook") },
      pixelwand: { icon: "soon", t: T("Pixelwand", "Pixel wall"), url: (en ? "/en" : "") + "/pixelwand" },
      mc: { icon: "minecraft", t: "Minecraft VIP", out: "https://mc.nwebnotfound.dev/vip" },
    };
    const newsAreas = { website:"Website", server:"Server", blog:"Blog", music:T("Musik", "Music"),
      stories:T("Texte", "Writing"), pixelwall:T("Pixelwand", "Pixel Wall") };
    const newsTypes = { "":T("Ohne Kennzeichnung", "No label"), new:T("Neu", "New"),
      improved:T("Verbessert", "Improved"), fixed:T("Behoben", "Fixed") };
    const projectStates = { live:"Live", neu:T("In Arbeit", "WIP"), bald:T("Geplant", "Planned"), idee:T("Idee", "Idea") };
    var ORDER = ["home", "projects", "blog", "writing", "shelf", "studio", "changelog", "guestbook", "pixelwand", "mc"];
    const owner = document.querySelector("#app-admin[data-owner]");
    if (!owner) ORDER = ORDER.filter(k => k !== "studio" && k !== "pixelwand");
    else if (!owner.hasAttribute("data-pixel-admin")) ORDER = ORDER.filter(k => k !== "pixelwand");
    var counts = null, countsAt = 0, cur = null;
    let pendingCounts, route = "", view = 0, closed = false;
    function stale() { countsAt = 0; pendingCounts = null; }
    function blogUpdated() {
      stale();
      if (!closed && !route) overview();
    }
    document.addEventListener("nwebos:blog-changed", blogUpdated);
    const projectsChanged = () => document.dispatchEvent(new Event("nwebos:projects-changed"));
    const writingChanged = () => document.dispatchEvent(new Event("nwebos:writing-changed"));
    function writingPath(row, series) {
      const prefix = (en ? "/en" : "") + "/writing/";
      return row.kind === "story" ? (series ? prefix + series.slug + "/" + row.chapter : "") : prefix + row.slug;
    }
    function visibleText(row, series) {
      return row.status === "live" && (row.kind === "short" || series?.status === "live");
    }
    function loadCounts(then) {
      if (counts && Date.now() - countsAt < 60000) return then(200);
      const request = pendingCounts ||= call("GET", "/overview");
      request.then(({ s, j }) => {
        if (closed || pendingCounts !== request) return;
        if (s === 200 && j.blog && j.changelog && j.guestbook && Array.isArray(j.recent) && j.recent.every(Boolean)) {
          counts = j;
          countsAt = Date.now();
          then(200);
        } else {
          counts = null;
          then(s === 200 ? 502 : s);
        }
      }).finally(() => { if (pendingCounts === request) pendingCounts = null; });
    }
    var me = (window.__me && window.__me.user) || {};

    function nav(active) {
      return '<nav class="admin-nav" aria-label="' + T("Verwaltung", "Admin") + '"><div class="admin-me"><img alt="" src="' + esc(/^https:\/\//.test(me.avatar || "") ? me.avatar : "https://cdn.discordapp.com/embed/avatars/0.png") + '"><span><b>' + esc(me.name || "Admin") + "</b><small>nwebnotfound.dev</small></span></div>" +
        '<a href="' + base + '" data-go=""' + (active === "" ? ' aria-current="page"' : "") + ">" + ic("admin", 20) + T("Übersicht", "Overview") + '</a><span class="sep"></span>' +
        ORDER.map(function (k) { var s = SEC[k], n = badge(k); return (k === "mc" ? '<span class="sep"></span>' : "") + '<a href="' + esc(s.out || s.url || base + "/" + k) + '"' + (s.out ? ' target="_blank" rel="noopener"' : s.url ? ' data-url="' + esc(s.url) + '"' : s.soon ? ' class="soon" aria-disabled="true"' : ' data-go="' + k + '"') + (active === k ? ' aria-current="page"' : "") + ">" + ic(s.icon, 20) + esc(s.t) + (n ? '<em class="n">' + n + "</em>" : s.out ? "<em>↗</em>" : "") + "</a>"; }).join("") + "</nav>";
    }
    function badge(k) { if (!counts) return 0; if (k === "blog") return counts.blog.drafts; if (k === "guestbook") return counts.guestbook.new + counts.guestbook.reported; return 0; }
    function sub(k) {
      if (k === "pixelwand") return T("Meldungen und Moderation", "Reports and moderation");
      if (k === "studio") return T("Tracks, Loops und FLP-Projekte", "Tracks, loops and FL projects");
      if (k === "mc") return T("VIP-Bereich öffnen", "Open VIP panel");
      if (k === "home") return T("Name, Steckbrief und Text", "Name, profile and bio");
      if (k === "shelf") return T("Kategorien im Regal unter Texte", "Categories on the Writing shelf");
      const c = counts;
      if (!c) return ({
        projects: T("Projekte verwalten", "Manage projects"),
        blog: T("Beiträge und Entwürfe", "Posts and drafts"),
        writing: T("Serien und Texte", "Series and stories"),
        changelog: T("Änderungen veröffentlichen", "Publish updates"),
        guestbook: T("Einträge moderieren", "Moderate entries")
      })[k] || "";
      if (k === "projects") return c.projects + T(c.projects === 1 ? " Projekt" : " Projekte", c.projects === 1 ? " project" : " projects");
      if (k === "blog") return c.blog.drafts + T(c.blog.drafts === 1 ? " Entwurf" : " Entwürfe", c.blog.drafts === 1 ? " draft" : " drafts") + " · " + c.blog.live + " live";
      if (k === "changelog") return c.changelog.all + T(" Einträge", " entries") + (c.changelog.drafts ? " · " + c.changelog.drafts + T(" Entwurf", " draft") : "");
      if (k === "guestbook") return c.guestbook.new + T(" neu · ", " new · ") + c.guestbook.reported + T(" gemeldet", " reported");
      if (k === "writing" && c.writing) return c.writing.series + T(c.writing.series === 1 ? " Serie · " : " Serien · ", " series · ") + c.writing.live + T(" live", " live") + (c.writing.drafts ? " · " + c.writing.drafts + (c.writing.drafts === 1 ? T(" Entwurf", " draft") : T(" Entwürfe", " drafts")) : "");
      return "";
    }
    function pill(k, label) { return '<span class="admin-pill ' + k + '">' + (label || ({ live: "Live", draft: T("Entwurf", "Draft"), off: T("Zurückgezogen", "Withdrawn"), rep: T("Gemeldet", "Reported"), hid: T("Ausgeblendet", "Hidden") })[k]) + "</span>"; }
    function projectVisibility(published) { return published ? pill("live", T("Öffentlich", "Public")) : pill("draft"); }
    function langs(de, enOk) { return '<span class="admin-lang"><i class="' + (de ? "ok" : "") + '">DE</i><i class="' + (enOk ? "ok" : "") + '">EN</i></span>'; }
    function row(ico, t, s, end, attrs) {
      return '<li class="admin-row go"' + attrs + '><span class="ico">' + ico + '</span><button type="button" class="admin-rowname"><b>' +
        esc(t) + "</b><small>" + esc(s) + '</small></button><span class="end">' + (end || "") + "</span></li>";
    }
    function head(t, n, add) { return '<button type="button" class="admin-back" data-go="">' + spr("c-back", 18) + T("Übersicht", "Overview") + '</button><div class="admin-h"><h2>' + esc(t) + "</h2><small>" + esc(n) + "</small>" + (add ? '<button type="button" class="xpbtn go" data-new>' + spr("c-plus", 16) + " " + esc(add) + "</button>" : "") + "</div>"; }
    function ib(k, label, attrs, cls) { return '<button type="button" class="admin-ib' + (cls ? " " + cls : "") + '" aria-label="' + esc(label) + '"' + attrs + ">" + spr(k, 20) + "</button>"; }

    /* ---------- address + frame ---------- */
    function setAddr(p) {
      const sec = document.getElementById("app-admin");
      if (!sec || !ctx.window.isConnected) return;
      sec.dataset.path = "/admin" + (p ? "/" + p : "");
      // Replace the shell address and both language links together, including for Copy link.
      document.dispatchEvent(new CustomEvent("nwebos:query", { detail: { key: ctx.key, replace: true } }));
    }
    function frame(active, main) {
      el.innerHTML = '<div class="admin-panel' + (active ? "" : " admin-overview") + '">' + (active ? nav(active) : "") + '<div class="admin-main">' + main + "</div></div>";
    }
    function needsLogin(status) {
      // The admin API deliberately also returns 404 for signed-out visitors.
      return status === 401 || status === 403 || (status === 404 && !/\/\d+$/.test(route));
    }
    function recovery(status) {
      const login = needsLogin(status);
      const message = login
        ? T("Bitte melde dich erneut mit deinem Admin-Konto an.", "Sign in again with your admin account.")
        : status === 404 ? T("Dieser Eintrag ist nicht mehr verfügbar.", "This item is no longer available.")
        : status === 0 ? T("Keine Verbindung zum Server.", "Couldn’t reach the server.")
        : T("Die Daten sind gerade nicht verfügbar.", "This information is temporarily unavailable.");
      const next = location.origin + base + (route ? "/" + route : "");
      return '<div role="alert" class="admin-recovery"><p>' + message + '</p>' +
        (login ? '<a class="xpbtn go" href="/auth/discord/login?next=' + encodeURIComponent(next) + '">' + T("Mit Discord anmelden", "Sign in with Discord") + '</a>' : "") +
        '<button type="button" class="xpbtn" data-retry-admin data-go="' + esc(route) + '">' + T("Erneut versuchen", "Try again") + '</button></div>';
    }
    function readView(section, paths, show) {
      // A late list response must never replace a newer editor, even when
      // the shell reuses the same content element after a close and reopen.
      const current = view;
      Promise.all(paths.map(path => call("GET", path))).then(results => {
        if (closed || current !== view) return;
        const failed = results.find(({ s, j }, i) => {
          if (s !== 200) return true;
          if (paths[i] === "/home") return !j.blocks || !j.defaults;
          if (/\/\d+$/.test(paths[i])) return !j.item;
          return !Array.isArray(j.items) || !j.items.every(item => item && typeof item === "object");
        });
        if (!failed) return show(...results.map(r => r.j));
        cur = null;
        if (needsLogin(failed.s)) { stale(); counts = null; }
        frame(section, '<div class="admin-scroll">' + head(SEC[section].t, "") + recovery(failed.s) + '</div>');
      });
    }
    var leaving = 0;
    function leave(fn) {   // live content keeps its local draft; a dirty news draft is saved now (its timer is stopped first)
      var c = cur, mine = ++leaving; cur = null;
      if (c && c.stop) c.stop();
      var saving = c && c.flush ? c.flush() : null;
      if (!saving || typeof saving.then !== "function") return fn();
      // Wait for that save (at most 3 s) so the next list already contains the draft; a later navigation wins.
      Promise.race([saving.catch(function () {}), new Promise(function (r) { setTimeout(r, 3000); })])
        .then(function () { if (mine === leaving && !closed) fn(); });
    }
    /* Texts are written in the one Editor window (blog posts, short texts and chapters share it, public/design/nwebos-editor.js).
       The Verwaltung keeps the list, the series and the file import, and hands a text over with its language and view. */
    function toEditor(idv, lang, view) {
      if (idv !== "new") { try { sessionStorage.setItem("nwebos.editor.open", JSON.stringify({ id: idv, lang: lang || "", view: view || "", at: Date.now() })); } catch (e) {} }
      go((en ? "/en" : "") + "/blog/admin" + (idv === "new" ? "" : "/writing/" + idv));
    }
    function open(p, editorLang) {
      if (closed) return;
      var m = /^(home|projects|changelog|guestbook|writing|series|shelf|studio)(?:\/(\d{1,9}|new))?$/.exec(p || "");
      if (m && m[1] === "writing" && m[2]) { toEditor(m[2], editorLang, editorLang ? "pv" : ""); return open("writing"); }
      leave(function () {
        view++;
        route = m ? p : "";
        setAddr(route);
        if (!m) return overview();
        if (m[1] === "studio" && owner) {
          frame("studio", '<div class="admin-scroll studio-admin">' + head("Studio", "") + '<div data-studio-admin role="region" aria-label="Studio">…</div></div>');
          const root = $("[data-studio-admin]");
          const life = new AbortController();
          cur = { stop: () => life.abort() };
          import("/design/studio-admin.js" + stamp).then(module => {
            if (!life.signal.aborted) return module.mountStudioAdmin(root, { lang: ctx.lang, signal: life.signal, stamp });
          }).catch(() => { if (!life.signal.aborted) root.innerHTML = recovery(0); });
          return;
        }
        if (m[1] === "home") return editHome();
        if (m[1] === "shelf") return editShelf();
        if (m[1] === "guestbook") return guestbook("new");
        if (m[1] === "writing" || m[1] === "series") return m[2] ? editText(m[1], m[2], editorLang) : writingList();
        if (m[2]) return editItem(m[1], m[2]);
        return list(m[1]);
      });
    }
    function navigate(e) {
      var a = e.target.closest("[data-go],[data-url],[data-open-item]");
      if (!a || !el.contains(a) || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      if (a.hasAttribute("data-url")) return go(a.getAttribute("data-url"));
      if (a.hasAttribute("data-open-item")) return open(a.getAttribute("data-open-item"));
      open(a.getAttribute("data-go"));
    }
    /* shortcuts at the window level (Design QA #135): they work wherever focus is while this window is in front, also
       after a clicked button was disabled; Esc in an editor goes back, on a list/overview the shell closes the window */
    var win0 = el.closest(".win");
    var keys = function (e) {
      if (!el.isConnected) { document.removeEventListener("keydown", keys, true); return; }
      if (!win0 || !win0.classList.contains("focus") || document.querySelector(".shx, dialog[open]")) return;
      var mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === "s" || e.key === "S") && cur && cur.save) { e.preventDefault(); e.stopPropagation(); cur.save(true); }
      else if (mod && e.key === "Enter" && cur && cur.publish) { e.preventDefault(); e.stopPropagation(); cur.publish(); }
      else if (e.key === "Escape" && cur && cur.back) { e.preventDefault(); e.stopPropagation(); cur.back(); }
    };
    /* ---------- overview ---------- */
    function overview() {
      const current = cur = {};
      // Render navigable tools immediately, even offline. Fill in the counts
      // without replacing buttons under a user's finger or losing scroll.
      if (Date.now() - countsAt >= 60000) counts = null;
      const tiles = ORDER.map(function (k) {
        const s = SEC[k], inner = ic(s.icon, 40) + "<b>" + esc(s.t) + "</b><small>" + esc(sub(k)) + "</small>";
        const link = esc(s.out || s.url || base + "/" + k);
        const attrs = s.out ? ' target="_blank" rel="noopener"' : s.url ? ' data-url="' + link + '"' : ' data-go="' + k + '"';
        return '<a class="admin-tile' + (s.out ? " out" : "") + '" href="' + link + '"' + attrs + '>' + inner + '</a>';
      });
      frame("", '<div class="admin-scroll"><div class="admin-h"><h2>' + T("Systemsteuerung", "Control Panel") +
        '</h2><small>' + esc(me.name || "Nils") + ' · nwebnotfound.dev</small></div>' +
        '<div data-admin-notice></div><div class="admin-tiles">' + tiles.join("") + '</div>' +
        '<div data-admin-recent><p role="status">' + T("Letzte Änderungen werden geladen …", "Loading recent changes…") + '</p></div></div>');
      loadCounts(function (status) {
        if (cur !== current) return;
        const activity = $("[data-admin-recent]");
        activity.replaceChildren();
        if (status !== 200) {
          if (needsLogin(status)) $(".admin-tiles").remove();
          $("[data-admin-notice]").innerHTML = recovery(status);
          return;
        }
        $$(".admin-tile").forEach(function (tile, i) {
          const k = ORDER[i], count = badge(k);
          $("small", tile).textContent = sub(k);
          if (count) tile.insertAdjacentHTML("beforeend", '<span class="n">' + esc(count) + '</span>');
        });
        const recent = counts.recent;
        if (recent.length) activity.innerHTML = '<p class="admin-sec">' + T("Zuletzt bearbeitet", "Recently edited") + '</p><ul class="admin-list">' + recent.map(function (r) {
            var shelfRow = r.section === "home" && r.title === "library.shelf", s = SEC[shelfRow ? "shelf" : r.section] || SEC.home, t = shelfRow ? T("Bibliothek-Regal", "Library shelf") : r.section === "home" ? T("Startseite: ", "Home: ") + ({ "home.hero": T("Einleitung", "lead"), "home.facts": T("Steckbrief", "profile card"), "home.xp": "XP", "about.text": T("Über mich", "about me"), "home.status": T("Status", "status"), "chirp.pins": T("Angeheftet in Chirp", "pinned in Chirp") }[r.title] || r.title) : itemTitle(r);
            var target = r.section === "blog" ? ' data-url="' + esc((en ? "/en" : "") + "/blog/admin/" + r.id) + '"' : ' data-open-item="' + esc(shelfRow ? "shelf" : r.section === "home" ? "home" : r.section + "/" + r.id) + '"';
            var visibility = r.section === "projects" ? projectVisibility(r.status === "live") : pill(r.status === "published" || r.status === "live" ? "live" : r.status === "withdrawn" ? "off" : r.status === "hidden" ? "hid" : "draft");
            return row(ic(s.icon, 28), t, s.t + " · " + when(r.updated_at), visibility, target);
          }).join("") + "</ul>";
      });
    }

    const deleteTitles = {
      projects: T("Projekt löschen?", "Delete project?"),
      changelog: T("Eintrag löschen?", "Delete entry?"),
      writing: T("Text löschen?", "Delete text?"),
      series: T("Serie löschen?", "Delete series?")
    };
    let removing = false;
    async function removeItem(k, item, { editor, resume, refresh } = {}) {
      if (!item || removing) return;
      const current = view, version = item.version;
      const here = () => !closed && current === view && (!editor || cur === editor);
      removing = true;
      editor?.stop();
      try {
        let chapters = 0;
        if (k === "series") {
          const r = await call("GET", "/writing");
          if (!here()) return;
          if (r.s !== 200 || !Array.isArray(r.j.items)) return toast("err", T("Kapitel konnten nicht geprüft werden.", "Could not check the chapters."));
          chapters = r.j.items.filter(x => x.series_id === item.id).length;
        }
        const title = itemTitle(item);
        const hint = k === "projects" ? T(" Verlinkte Inhalte bleiben erhalten.", " Linked content stays.")
          : item.status === "live" && k !== "series" ? T(" Mit „Zurückziehen“ nimmst du den Inhalt nur offline.", " Use Withdraw to take it offline and keep a copy.") : "";
        const answer = NwebOS.ask({
          title: deleteTitles[k], icon: spr("c-del", 48), danger: true,
          text: chapters ? T("Die Serie hat noch " + chapters + " Kapitel – erst die Kapitel löschen.",
            "The series still has " + chapters + (chapters === 1 ? " chapter." : " chapters.") + " Delete the chapters first.")
            : T("„" + title + "“ wird endgültig gelöscht.", "Permanently delete “" + title + "”?") + hint,
          no: chapters ? T("Schließen", "Close") : T("Behalten", "Keep"),
          yes: T("Endgültig löschen", "Delete permanently")
        });
        if (chapters) document.querySelector(".shx.ask [data-yes]").disabled = true;
        if (!await answer || chapters || !here()) return;
        el.inert = true;
        const r = await call("DELETE", "/" + k + "/" + item.id, { version });
        if (r.s !== 200 || r.j.deleted !== 1) {
          toast("err", r.j.error === "not_empty" ? T("Die Serie hat noch Kapitel.", "The series still has chapters.")
            : r.s === 409 ? T("Inhalt geändert. Prüfe die neue Fassung vor dem Löschen.", "Content changed. Review the latest version before deleting.")
            : r.s === 404 ? T("Eintrag nicht mehr vorhanden.", "This item no longer exists.")
            : T("Löschen nicht bestätigt.", "Deletion unconfirmed."));
          if (here() && !editor && (r.s === 404 || r.s === 409)) refresh();
          return;
        }
        stale();
        local(k + "." + item.id).clear();
        if (k === "projects" && item.published) projectsChanged();
        if (k === "changelog" && item.status === "live") document.dispatchEvent(new Event("nwebos:news-changed"));
        if ((k === "writing" || k === "series") && item.status !== "draft") writingChanged();
        toast("ok", T("Gelöscht", "Deleted"));
        if (!here()) return;
        // Do not flush a deleted draft on the way back to the list.
        if (editor) cur = null;
        if (refresh) refresh();
        else open(k === "series" ? "writing" : k);
      } finally {
        removing = false;
        el.inert = false;
        if (editor && here() && editor.dirty()) resume();
      }
    }
    function deleteButtons(k, items, refresh) {
      const rows = new Map(items.map(item => [String(item.id), item]));
      $$('[data-open-item^="' + k + '/"]').forEach(node => {
        const item = rows.get(node.dataset.openItem.split("/")[1]);
        if (!item) return;
        const host = k === "series" ? node.parentElement : $(".end", node);
        const label = T("Löschen", "Delete") + " · " + itemTitle(item);
        host.insertAdjacentHTML("beforeend", ib("c-del", label, ' data-remove-item="' + k + '/' + item.id + '" title="' + esc(label) + '"', "dz"));
        host.lastElementChild.onclick = e => { e.stopPropagation(); removeItem(k, item, { refresh }); };
      });
    }

    /* ---------- lists ---------- */
    function list(k) {
      var items = [], filter = "", q = "", configured = false, pins = null, game = null;
      var draw = function () {
        var sc = $(".admin-scroll"), keep = sc ? sc.scrollTop : 0, cards = filter === "cardbound";
        var vis = cards ? [] : items.filter(function (r) { return (!filter || r.status === filter) && (!q || (r.title_de + " " + (r.title_en || "") + " " + (r.text_de || "") + " " + (r.text_en || "")).toLowerCase().indexOf(q) >= 0); });
        var rows = vis.map(function (r, i) {
          if (k === "projects") return row(ic(document.getElementById("ic-" + r.icon) ? r.icon : "portfolio", 28), itemTitle(r), projectStates[r.status], langs(1, r.title_en) + projectVisibility(r.published) + (filter || q ? "" : '<span class="admin-up">' + ib("c-up", T("Nach oben", "Move up"), ' data-mv="-1" data-i="' + i + '"' + (i === 0 ? " disabled" : "")) + ib("c-down", T("Nach unten", "Move down"), ' data-mv="1" data-i="' + i + '"' + (i === vis.length - 1 ? " disabled" : "")) + "</span>"), ' data-open-item="projects/' + r.id + '"');
          return row(ic("changelog", 28), itemTitle(r), dmy(r.day) + " · " + (newsAreas[r.area] || r.area) + (r.change_type && newsTypes[r.change_type] ? " · " + newsTypes[r.change_type] : ""), langs(1, r.title_en) + pill(r.status === "live" ? "live" : "draft") + (pins?.data.website === "release-" + r.id || r.status === "live" && r.area === "website" && r.day <= today() ? pinButton("website", "release-" + r.id, itemTitle(r)) : ""), ' data-open-item="changelog/' + r.id + '"');
        }).join("");
        // Card Bound posts come from the game. They can be pinned here, not edited. A pinned post that has left the feed can still be taken down.
        var gone = cards && game && pins?.data.cardbound && !game.some(function (g) { return g.id === pins.data.cardbound; }) ? [{ id: pins.data.cardbound, title: T("Nicht mehr im Feed", "No longer in the feed"), day: pins.data.cardbound }] : [];
        if (cards) rows = gone.concat(game || []).filter(function (g) { return !q || g.title.toLowerCase().indexOf(q) >= 0; }).map(function (g) {
          return '<li class="admin-row"><span class="ico">' + ic("chirp", 28) + '</span><span class="admin-rowname"><b lang="en">' + esc(g.title) + "</b><small>" + esc(g.day) + '</small></span><span class="end">' + pinButton("cardbound", g.id, g.title) + "</span></li>";
        }).join("");
        var chips = k === "changelog" ? '<div class="admin-chips" style="margin-bottom:10px">' + [["", T("Alle", "All")], ["draft", T("Entwurf", "Draft")], ["live", "Live"], ["cardbound", "Card Bound"]].map(function (c) { var n = c[0] === "cardbound" ? (game ? game.length : "") : c[0] ? items.filter(function (r) { return r.status === c[0]; }).length : items.length; return '<button type="button" class="admin-chip" data-f="' + c[0] + '" aria-pressed="' + (filter === c[0]) + '">' + c[1] + " <em>" + n + "</em></button>"; }).join("") + "</div>" : "";
        var main = '<div class="admin-scroll">' + (k === "projects" ? head(T("Projekte", "Projects"), T("Die Reihenfolge gilt auch auf der Website.", "The site uses this order."), T("Neues Projekt", "New project"))
          : head(T("Neuigkeiten", "What's new"), items.length + T(" Einträge · Server-Einträge kommen aus mc-changelog", " entries · server entries come from mc-changelog"), T("Neuer Eintrag", "New entry"))) +
          '<div class="admin-tools"><input type="search" placeholder="' + T("Suchen …", "Search …") + '" aria-label="' + T("Suchen", "Search") + '" value="' + esc(q) + '" data-q></div>' + chips +
          (rows ? '<ul class="admin-list">' + rows + "</ul>" : '<p class="admin-empty">' + (cards && !game ? T("Lädt …", "Loading …") : cards && !game.length ? T("Keine Card-Bound-Beiträge gefunden.", "No Card Bound posts found.") : items.length ? T("Nichts gefunden.", "Nothing found.") : T("Noch nichts hier. Lege den ersten Eintrag an.", "Nothing here yet. Add the first one.")) + "</p>") + "</div>";
        frame(k, main);
        deleteButtons(k, items, load);
        if (!items.length) {
          $(".admin-tools").hidden = true; if ($(".admin-chips")) $(".admin-chips").hidden = true;
          if (!configured) {
            $("[data-new]").remove();
            $(".admin-empty").outerHTML = seedMissing();
          }
        }
        var s2 = $(".admin-scroll"); if (s2) s2.scrollTop = keep;
        var qi = $("[data-q]"); qi.addEventListener("input", function () { q = qi.value.trim().toLowerCase(); var pos = qi.selectionStart; draw(); var n = $("[data-q]"); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} });
        $$("[data-f]").forEach(function (b) { b.onclick = function () { filter = b.getAttribute("data-f"); draw(); if (filter === "cardbound" && !game) loadGame(); var selected = $('[data-f][aria-pressed="true"]'); if (selected) selected.focus({preventScroll:true}); }; });
        var nb2 = $("[data-new]"); if (nb2) nb2.onclick = function () { open(k + "/new"); };
        $$("[data-pin]").forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); pin(b.dataset.pin, b.dataset.pinId); }; });
        $$("[data-mv]").forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); move(+b.getAttribute("data-i"), +b.getAttribute("data-mv")); }; });
      };
      var move = function (i, d) {   // the order on the site: renumber 1..n and save only the rows whose place changed
        var j = i + d; if (j < 0 || j >= items.length) return;
        var a = items.slice(); var t = a[i]; a[i] = a[j]; a[j] = t;
        var jobs = a.map(function (r, n) { return r.sort === n + 1 ? null : function () { return call("PATCH", "/projects/" + r.id, { sort: n + 1, version: r.version }).then(function (x) { if (x.s === 200) { r.sort = n + 1; r.version = x.j.item.version; } else throw x; }); }; }).filter(Boolean);
        jobs.reduce(function (p, f) { return p.then(f); }, Promise.resolve()).then(function () { stale(); projectsChanged(); items = a; draw(); toast("ok", T("Reihenfolge gespeichert", "Order saved")); }, function () { toast("err", T("Nicht gespeichert – lade die Liste neu.", "Not saved – reload the list.")); load(); });
      };
      var today = function () { return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }); };   // a future entry has nothing to show yet
      // One pinned entry per Chirp profile: pinning another one replaces it, pressing the pinned one takes it down.
      var pinButton = function (area, id, title) {
        var on = pins && pins.data[area] === id, text = on ? T("Angeheftet", "Pinned") : T("Anheften", "Pin");
        return '<button type="button" class="xpbtn admin-pin" data-pin="' + area + '" data-pin-id="' + esc(id) + '" aria-pressed="' + !!on + '" aria-label="' + esc(text + " · " + title) + '">' + text + "</button>";
      };
      var pin = function (area, id) {
        var data = Object.assign({}, pins.data), on = data[area] !== id, again = function () { draw(); $$("[data-pin]").find(function (b) { return b.dataset.pinId === id; })?.focus({ preventScroll: true }); };
        data[area] = on ? id : "";
        $$("[data-pin]").forEach(function (b) { b.disabled = true; });
        call("PATCH", "/home/chirp.pins", { lang: "*", version: pins.version, data: data }).then(function (r) {
          if (r.s === 200) { pins = { data: data, version: r.j.version }; stale(); document.dispatchEvent(new Event("nwebos:news-changed")); toast("ok", on ? T("Oben im Profil angeheftet", "Pinned to the top of the profile") : T("Nicht mehr angeheftet", "No longer pinned")); }
          else if (r.s === 409) { pins = { data: Object.assign({}, r.j.data), version: r.j.version || 0 }; toast("err", T("In einem anderen Tab geändert. Bitte nochmal.", "Changed in another tab. Please try again.")); }
          else toast("err", T("Nicht gespeichert", "Not saved"));
          again();
        });
      };
      var loadGame = function () {
        const current = view;
        fetch("/api/changelog?view=chirp&lang=" + (en ? "en" : "de"), { credentials: "omit" }).then(function (r) { if (!r.ok) throw r; return r.text(); }).then(function (html) {
          game = Array.from(new DOMParser().parseFromString(html, "text/html").querySelectorAll('.ch-row[data-t="cardbound"][data-entry]')).map(function (r) {
            var title = r.querySelector("b"), day = r.closest(".ch-tl > li")?.querySelector("h3 time");
            return { id: r.dataset.entry, title: title ? title.textContent.trim() : r.dataset.entry, day: day ? day.textContent : "" };
          });
        }).catch(function () { if (!closed && current === view && filter === "cardbound") { filter = ""; draw(); } if (!closed && current === view) toast("err", T("Card-Bound-Beiträge nicht geladen", "Couldn’t load the Card Bound posts")); })
          .then(function () { if (!closed && current === view && filter === "cardbound" && game) { var f = document.activeElement?.dataset?.f; draw(); if (f) $('[data-f="' + f + '"]')?.focus({ preventScroll: true }); } });
      };
      var load = function () {
        readView(k, k === "changelog" ? ["/" + k, "/home"] : ["/" + k], (data, home) => {
          items = data.items; configured = data.configured;
          if (home) { var row = home.blocks["chirp.pins"]?.["*"]; pins = { data: Object.assign({ website: "", cardbound: "" }, row?.data), version: row?.version || 0 }; }
          draw();
        });
      };
      frame(k, '<div class="admin-scroll"><p class="admin-empty" role="status">' + T("Lädt …", "Loading …") + "</p></div>");
      load();
    }

    /* ---------- guestbook moderation ---------- */
    function guestbook(f) {
      var paint = function (j) {
        var c = j.counts || {}, items = j.items || [];
        frame("guestbook", '<div class="admin-scroll">' + head(T("Gästebuch", "Guestbook"), c.all + T(" Einträge · ", " entries · ") + c.new + T(" neu", " new")) +
          '<div class="admin-chips" style="margin-bottom:10px">' + [["new", T("Neu", "New"), c.new], ["all", T("Alle", "All"), c.all], ["reported", T("Gemeldet", "Reported"), c.reported], ["hidden", T("Ausgeblendet", "Hidden"), c.hidden]].map(function (x) { return '<button type="button" class="admin-chip" data-gf="' + x[0] + '" aria-pressed="' + (f === x[0]) + '">' + x[1] + " <em>" + (x[2] || 0) + "</em></button>"; }).join("") + "</div>" +
          (items.length ? '<div class="admin-list">' + items.map(function (x) {
            return '<div class="admin-msg' + (x.hidden ? " hid" : "") + '" data-id="' + x.id + '"><span class="av" aria-hidden="true">' + esc((x.name || "?").charAt(0).toUpperCase()) + '</span><div><div class="bub"><b>' + esc(x.name) + '</b> <small style="color:var(--mut2)">' + (x.reply_to ? T("Antwort auf ", "Reply to ") + esc(x.reply_to) + " · " : "") + esc(dmy(String(x.created_at).slice(0, 10)) + " " + String(x.created_at).slice(11, 16)) + "</small> " + (x.reported === 1 ? pill("rep") : "") + (x.hidden ? pill("hid") : "") + "<br>" + esc(x.message) + "</div>" +
              '<div class="act"><button type="button" class="xpbtn" data-gh="' + (x.hidden ? "unhide" : "hide") + '">' + spr("c-eye", 16) + " " + (x.hidden ? T("Einblenden", "Show") : T("Ausblenden", "Hide")) + "</button>" + (x.reported === 1 ? '<button type="button" class="xpbtn" data-gh="keep">' + T("Behalten", "Keep") + "</button>" : "") + '<button type="button" class="xpbtn dzo" data-gd>' + spr("c-del", 16) + " " + T("Löschen", "Delete") + "</button></div></div></div>";
          }).join("") + "</div>" : '<p class="admin-empty">' + T("Keine Einträge in dieser Ansicht.", "No entries in this view.") + "</p>") + "</div>");
        $$("[data-gf]").forEach(function (b) { b.onclick = function () { f = b.getAttribute("data-gf"); load(); }; });
        $$("[data-gh]").forEach(function (b) { b.onclick = function () { var id = b.closest("[data-id]").getAttribute("data-id"), a = b.getAttribute("data-gh"); b.disabled = true; call("POST", "/guestbook/" + id + "/" + a).then(function (r) { if (r.s === 200) { stale(); toast("ok", a === "hide" ? T("Ausgeblendet", "Hidden") : a === "keep" ? T("Bleibt stehen", "Entry kept") : T("Wieder sichtbar", "Visible again")); load(); } else { b.disabled = false; toast("err", T("Nicht geändert", "Not changed")); } }); }; });
        $$("[data-gd]").forEach(function (b) { b.onclick = function () {
          var box = b.closest("[data-id]"), id = box.getAttribute("data-id"), who = $("b", box).textContent;
          NwebOS.ask({ title: T("Eintrag löschen?", "Delete this entry?"), text: T("Der Eintrag von „" + who + "“ wird mit allen Antworten gelöscht. Das geht nicht rückgängig. Tipp: „Ausblenden“ nimmt ihn nur offline.", "The entry by “" + who + "” and its replies are deleted. This can't be undone. Tip: “Hide” only takes it offline."), yes: T("Endgültig löschen", "Delete for good"), no: T("Behalten", "Keep"), danger: true, stack: true, icon: spr("c-del", 48) })
            .then(function (ok) { if (!ok) return; call("DELETE", "/guestbook/" + id).then(function (r) { if (r.s === 200) { stale(); toast("ok", T("Gelöscht", "Deleted")); load(); } else toast("err", T("Nicht gelöscht", "Not deleted")); }); });
        }; });
      };
      var load = function () { readView("guestbook", ["/guestbook?filter=" + f], paint); };
      frame("guestbook", '<div class="admin-scroll"><p class="admin-empty" role="status">' + T("Lädt …", "Loading …") + "</p></div>");
      load();
    }

    /* ---------- the one edit pattern ---------- */
    function bar(o) {
      return '<div class="admin-bar"><button type="button" class="admin-back" style="margin:0" data-back>' + spr("c-back", 18) + esc(o.back) + '</button><span data-pill>' + (o.pill ? pill(o.pill) : "") + '</span><span class="sp"></span><span class="save ing" data-save aria-live="polite"><i></i>' + T("Lädt …", "Loading …") + '</span>' +
        (o.pv ? '<button type="button" class="xpbtn pv" data-pv' + (o.pvHidden ? ' hidden' : '') + '>' + spr("c-eye", 16) + " " + T("Ansehen", "View") + "</button>" : "") + (o.extra || "") + '<button type="button" class="xpbtn go" data-primary>' + esc(o.primary) + "</button></div>";
    }
    function tabs() { return '<div class="admin-tabs" role="group" aria-label="' + T("Sprache", "Language") + '"><button type="button" data-lt="de" aria-pressed="true">Deutsch</button><button type="button" data-lt="en" aria-pressed="false">English<i data-enmiss title="' + T("fehlt noch", "missing") + '" hidden></i></button></div>'; }
    function fl(label, inner, hint, attrs) { return '<label class="admin-fl"' + (attrs || "") + "><span>" + esc(label) + (hint != null ? " <em>" + (hint ? "· " + esc(hint) : "") + "</em>" : "") + "</span>" + inner + "</label>"; }
    function seg(name, opts, val, label) { return '<span class="admin-seg" role="group" data-seg="' + name + '"' + (label ? ' aria-label="' + esc(label) + '"' : '') + '>' + opts.map(function (o) { return '<button type="button" data-v="' + esc(o[0]) + '" aria-pressed="' + (o[0] === val) + '">' + esc(o[1]) + "</button>"; }).join("") + "</span>"; }
    var MKC = ["#ffd23f", "#7ad3ff", "#b9a8ff", "#ff9ec7"];
    function md(name, label, marks) {
      const tools = [["B", T("Fett", "Bold")], ["I", T("Kursiv", "Italic")],
        ["H2", T("Überschrift", "Heading")], ["H3", T("Zwischenüberschrift", "Subheading")],
        ["Link", "Link"], [T("Zitat", "Quote"), T("Zitat", "Quote")], ["Code", "Code"],
        [T("Liste", "List"), T("Liste", "List")]];
      return '<div class="admin-fl"><span>' + esc(label) + ' <em>· Markdown</em></span><div class="admin-md" data-md="' + name + '">' +
        (name === "body" ? '<span class="admin-count" data-words></span>' : "") +
        '<div class="tb" role="toolbar" aria-label="' + T("Formatieren", "Format") + '"><span class="admin-seg mdsw" role="group"><button type="button" data-mdv="w" aria-pressed="true">' + T("Schreiben", "Write") + '</button><button type="button" data-mdv="p" aria-pressed="false">' + T("Vorschau", "Preview") + "</button>" +
        (name === "body" ? '<button type="button" data-formats aria-expanded="false">Format</button>' : "") + "</span>" +
        tools.map(([text, name], i) => '<button type="button" data-ins="' + i + '" aria-label="' + name + '" title="' + name + '">' + text + "</button>").join("") +
        (marks ? MKC.map(function (c, i) { return '<button type="button" class="mk" data-mk="' + (i + 1) + '" style="background:' + c + '" aria-label="' + T("Markieren ", "Highlight ") + (i + 1) + '"></button>'; }).join("") : "") + "</div>" +
        '<textarea class="admin-ta" rows="7" name="' + name + '" aria-label="' + esc(label) + '"></textarea><div class="admin-pv pvw" data-pvw></div></div></div>';
    }
    /* wires a markdown block: toolbar, phone write/preview switch, debounced server preview */
    function wireMd(box, onInput) {
      var ta = $("textarea", box), pv = $("[data-pvw]", box), t = null, TB = [["**", "**"], ["*", "*"], ["\n## ", "\n"], ["\n### ", "\n"], ["[", "](https://)"], ["\n> ", "\n"], ["`", "`"], ["\n- ", "\n"]];
      const counter = $("[data-words]", box);
      let revision = 0;
      function count() {
        if (!counter) return;
        const words = (ta.value.match(/[\p{L}\p{N}]+(?:['\u2019-][\p{L}\p{N}]+)*/gu) || []).length;
        counter.textContent = words + (words === 1 ? T(" Wort", " word") : T(" Wörter", " words")) +
          (words ? " · " + Math.ceil(words / 200) + " min" : "");
      }
      function follow() {
        const height = ta.scrollHeight - ta.clientHeight;
        if (!box.classList.contains("showpv") && height > 0) pv.scrollTop = ta.scrollTop / height * (pv.scrollHeight - pv.clientHeight);
      }
      if (counter) ta.addEventListener("scroll", follow, { passive:true });
      var render = function () {
        const ticket = ++revision;
        clearTimeout(t);
        var src = ta.value;
        if (!src.trim()) { pv.replaceChildren(); return; }
        call("POST", "/api/blog/admin/render", { kind: counter ? "writing" : "about", md: counter ? src : src.replace(/\[\[([^\]|]+)\|([1-4])\]\]/g, "$1") }).then(function (r) {
          if (ticket !== revision || src !== ta.value || !box.isConnected) return;
          if (r.s !== 200) {
            pv.textContent = r.s === 413 ? T("Für die Vorschau ist der Text zu lang.", "The text is too long to preview.")
              : T("Vorschau nicht verfügbar.", "Preview unavailable.");
            return;
          }
          var html = r.j.html || "";
          /* marker colours: wrap the (already escaped) words the server returned; no raw HTML from the field */
          if (!counter) (src.match(/\[\[([^\]|]+)\|([1-4])\]\]/g) || []).forEach(function (m) { var p = /\[\[([^\]|]+)\|([1-4])\]\]/.exec(m), w = esc(p[1]); html = html.replace(w, '<mark style="--c:' + MKC[+p[2] - 1] + '">' + w + "</mark>"); });
          pv.innerHTML = html;
          if (counter) follow();
        });
      };
      function wrap(a, b) {
        const start = ta.selectionStart, end = ta.selectionEnd, before = ta.value;
        const text = a + before.slice(start, end) + b;
        ta.focus({ preventScroll:true });
        ta.setSelectionRange(start, end);
        // Keep a toolbar action in the textarea's native undo history.
        try { document.execCommand("insertText", false, text); } catch {}
        if (ta.value === before) {
          ta.setRangeText(text, start, end, "end");
          ta.dispatchEvent(new Event("input", { bubbles:true }));
        }
        ta.setSelectionRange(start + a.length, end + a.length);
      }
      ta.addEventListener("keydown", e => {
        if ((!e.ctrlKey && !e.metaKey) || e.altKey || e.shiftKey || e.isComposing) return;
        const idx = { b:0, i:1, k:4 }[e.key.toLowerCase()];
        if (idx === undefined) return;
        e.preventDefault(); e.stopPropagation();
        wrap(...TB[idx]);
      });
      const formats = $("[data-formats]", box);
      if (formats) formats.onclick = () => {
        formats.setAttribute("aria-expanded", String(formats.getAttribute("aria-expanded") !== "true"));
      };
      $$("[data-ins]", box).forEach(function (b) { b.onclick = function () {
        const [start, end] = TB[+b.getAttribute("data-ins")];
        wrap(start, end);
      }; });
      $$("[data-mk]", box).forEach(function (b) { b.onclick = function () { wrap("[[", "|" + b.getAttribute("data-mk") + "]]"); }; });
      $$("[data-mdv]", box).forEach(function (b) { b.onclick = function () { var p = b.getAttribute("data-mdv") === "p"; box.classList.toggle("showpv", p); if (p && formats) formats.setAttribute("aria-expanded", "false"); $$("[data-mdv]", box).forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); if (p) render(); }; });
      ta.addEventListener("input", function () { revision++; count(); clearTimeout(t); t = setTimeout(render, 600); if (onInput) onInput(); });
      return { set: function (v) {
        if (ta.value !== (v || "")) {
          ta.value = v || ""; ta.scrollTop = pv.scrollTop = 0; pv.replaceChildren();
        }
        count(); render();
      }, get: function () { return ta.value; } };
    }
    function wireSeg(box, onChange) { $$("button", box).forEach(function (b) { b.onclick = function () { $$("button", box).forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); onChange(b.getAttribute("data-v")); }; }); }
    function segVal(box) { var b = $('button[aria-pressed="true"]', box); return b ? b.getAttribute("data-v") : ""; }
    function setSeg(box, v) { $$("button", box).forEach(function (x) { x.setAttribute("aria-pressed", String(x.getAttribute("data-v") === v)); }); }
    function saveState(state, at) {
      var s = $("[data-save]"); if (!s) return;
      s.className = "save" + (state === "ing" ? " ing" : "");
      s.dataset.state = state;
      s.innerHTML = "<i></i>" + esc(state === "ing" ? T("Speichert …", "Saving …") : state === "dirty" ? T("Nicht gespeichert", "Not saved") : state === "auto" ? T("✓ Automatisch gespeichert · ", "✓ Saved automatically · ") + hm(at || Date.now()) : state === "err" ? T("Nicht gespeichert – nochmal versuchen", "Not saved – try again") : T("✓ Gespeichert · ", "✓ Saved · ") + hm(at || Date.now()));
      if (state === "dirty" || state === "err") $("i", s).style.background = "var(--ad-draft)";
    }
    function banner(text, btn, fn) {
      var sc = $(".admin-scroll"); if (!sc || $(".admin-banner", sc)) return;
      sc.insertAdjacentHTML("afterbegin", '<div class="admin-banner" role="alert">⚠ ' + esc(text) + '<button type="button" class="xpbtn" data-bn>' + esc(btn) + "</button></div>");
      $("[data-bn]", sc).onclick = fn;
    }
    /* `taken`: the address or chapter number is already used (the server's unique check); `chapter` the number sent */
    function fieldErr(fields, taken, chapter) {
      var sc = $(".admin-scroll"); if (!sc) return; var old = $(".admin-err", sc); if (old) old.remove();
      if (!fields) return;
      if (taken) {
        var msg = fields[0] === "chapter" ? T("Kapitel " + chapter + " gibt es in dieser Serie schon.", "Chapter " + chapter + " already exists in this series.") : T("Diese Adresse gibt es schon.", "This address is already taken.");
        sc.insertAdjacentHTML("afterbegin", '<p class="admin-err" role="alert">' + esc(msg) + "</p>"); return;
      }
      var N = { title_de: T("Titel (DE)", "title (DE)"), title_en: T("Titel (EN)", "title (EN)"), text_de: T("Text (DE)", "text (DE)"), text_en: T("Text (EN)", "text (EN)"), href: "Link", day: T("Datum", "date"), status: "Status", progress: T("Fortschritt", "progress"), area: T("Bereich", "area"), icon: "Icon", name: "Name", lead: T("Einleitung", "lead"),
        slug: T("Adresse", "address"), chapter: T("Kapitel", "chapter"), series_id: T("Serie", "series"), kind: T("Art", "kind"), body_de: T("Text (DE)", "text (DE)"), body_en: T("Text (EN)", "text (EN)"),
        tags: T("Stichwörter", "tags"), sort: T("Reihenfolge", "order"), published_at: T("Datum", "date") };
      sc.insertAdjacentHTML("afterbegin", '<p class="admin-err" role="alert">' + T("Bitte prüfen: ", "Please check: ") + esc(fields.map(function (f) { return N[f] || f; }).join(", ")) + "</p>");
    }
    /* Planner 08.11.: while a table is empty the site shows today's texts from the code (fallback). The first new row
       would replace that whole list, so creating waits for the seed migration (0020). */
    function seedMissing() { return '<p class="admin-err" role="alert" data-seed-missing>' + T("Startdaten fehlen: Die Seite zeigt noch die Texte aus dem Code. Neue Einträge gehen erst, wenn die Startdaten (Migration 0020) eingespielt sind.", "Start data missing: the site still shows the texts from the code. New entries work once the start data (migration 0020) is in.") + "</p>"; }
    function danger(what) { return '<div class="admin-danger"><button type="button" class="xpbtn dzo" data-del>' + spr("c-del", 16) + " " + T("Löschen", "Delete") + "</button><small>" + esc(what) + "</small></div>"; }
    /* local draft (this browser only, no D1 write) for content that is public on save */
    function local(key) {
      return { get: function () { try { return JSON.parse(ctx.store.get("draft." + key) || "null"); } catch (e) { return null; } },
        set: function (data) { ctx.store.set("draft." + key, JSON.stringify({ at: Date.now(), data: data })); }, clear: function () { ctx.store.set("draft." + key, null); } };
    }

    /* The tray status beside the clock ("home.status"). It has its own buttons because it goes live on its own, not with
       the About texts. Turning it off ends it now: the row keeps the words for next time, visitors see nothing. */
    function statusForm() {
      var icons = [["note", T("Notiz", "Note")], ["music", T("Musik", "Music")], ["work", T("Arbeit", "Work")], ["play", T("Spielen", "Playing")], ["away", T("Weg", "Away")], ["star", T("Stern", "Star")]];
      var times = [["", T("Bis ich ihn ausschalte", "Until I turn it off")], ["1", T("1 Stunde", "1 hour")], ["3", T("3 Stunden", "3 hours")], ["12", T("12 Stunden", "12 hours")], ["24", T("1 Tag", "1 day")]];
      var opts = function (list) { return list.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + "</option>"; }).join(""); };
      return '<details class="admin-status" data-status><summary><b>' + T("Status neben der Uhr", "Status beside the clock") + '</b> <span data-status-now></span></summary><form class="admin-f" data-status-form>' +
        fl("Status (DE)", '<input class="admin-in" name="st-de" maxlength="80" placeholder="hört gerade Musik">') +
        fl("Status (EN)", '<input class="admin-in" name="st-en" maxlength="80" placeholder="listening to music">') +
        fl(T("Symbol", "Icon"), '<select class="admin-in" name="st-icon">' + opts(icons) + "</select>") +
        fl(T("Anzeigen", "Show"), '<select class="admin-in" name="st-for">' + opts(times) + "</select>") +
        fl("Link", '<input class="admin-in" name="st-href" maxlength="200" placeholder="/music" inputmode="url">', "optional") +
        fl(T("Linktext (DE)", "Link text (DE)"), '<input class="admin-in" name="st-link-de" maxlength="30" placeholder="Musik öffnen ›">') +
        fl(T("Linktext (EN)", "Link text (EN)"), '<input class="admin-in" name="st-link-en" maxlength="30" placeholder="Open Music ›">') +
        '<p class="admin-status-msg" role="status" data-status-msg></p><div class="admin-status-go"><button type="submit" class="xpbtn">' + T("Status zeigen", "Show status") + '</button><button type="button" class="xpbtn" data-status-off>' + T("Ausschalten", "Turn off") + "</button></div></form></details>";
    }
    function wireStatus(rows) {
      var form = $("[data-status-form]"), msg = $("[data-status-msg]"), off = $("[data-status-off]"), busy = false;
      var f = function (n) { return form.elements["st-" + n]; }, d = function (l) { return rows[l] ? rows[l].data : null; };
      var live = function (l) { var s = d(l); return !!s && (!s.until || Date.parse(s.until) > Date.now()); };
      var paint = function () {
        var on = ["de", "en"].filter(live), until = on.length && d(on[0]).until;
        $("[data-status-now]").textContent = !on.length ? T("· aus", "· off") : "· " + T("an", "on") + (on.length === 1 ? " (" + on[0].toUpperCase() + ")" : "") +
          (until ? T(" bis ", " until ") + new Date(until).toLocaleString(en ? "en-GB" : "de-DE", { dateStyle: "medium", timeStyle: "short" }) : "");
        off.disabled = busy || !on.length;
      };
      var one = d("de") || d("en") || {};
      ["de", "en"].forEach(function (l) { f(l).value = d(l) ? d(l).text : ""; f("link-" + l).value = d(l) ? d(l).link : ""; });
      f("icon").value = one.icon || "note"; f("href").value = one.href || "";
      paint();
      // Both languages one after the other. A refused write stops and says why; what was already written stays.
      var write = async function (todo, done) {
        if (busy) return;
        busy = true; msg.textContent = ""; paint();
        try {
          for (const [l, data] of todo) {
            var r = await call("PATCH", "/home/home.status", { lang: l, version: rows[l] ? rows[l].version : 0, data: data });
            if (r.s !== 200) {
              msg.textContent = r.s === 409 ? T("In einem anderen Tab geändert. Öffne diese Seite neu.", "Changed in another tab. Open this page again.")
                : r.j.error === "invalid" ? T("Bitte prüfe den Link: /music oder https://…", "Please check the link: /music or https://…")
                : T("Nicht gespeichert. Bitte versuch es nochmal.", "Not saved. Please try again.");
              return;
            }
            stale(); rows[l] = { data: data, version: r.j.version };
          }
          toast("ok", done);
        } finally { busy = false; if (form.isConnected) paint(); }
      };
      var ended = function (l) { return [l, Object.assign({}, d(l), { until: new Date().toISOString() })]; };
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var now = new Date(), hours = +f("for").value, until = hours ? new Date(now.getTime() + hours * 36e5).toISOString() : "";
        var todo = [];
        ["de", "en"].forEach(function (l) {
          var text = f(l).value.trim();
          if (text) todo.push([l, { text: text, icon: f("icon").value, href: f("href").value.trim(), link: f("href").value.trim() ? f("link-" + l).value.trim() : "", since: now.toISOString(), until: until }]);
          else if (live(l)) todo.push(ended(l));
        });
        if (!f("de").value.trim() && !f("en").value.trim()) { msg.textContent = T("Schreib zuerst einen Status.", "Write a status first."); f("de").focus(); return; }
        write(todo, T("Status ist live", "Status is live"));
      });
      off.onclick = function () { write(["de", "en"].filter(live).map(ended), T("Status ist aus", "Status is off")); };
    }

    /* About uses only the profile, introduction and body. Preserve legacy metadata on edit. */
    function editHome() {
      frame("home", bar({ back: T("Übersicht", "Overview"), pill: "live", primary: T("Aktualisieren", "Update"), pv: true }) + '<div class="admin-scroll">' + statusForm() + tabs() + '<div class="admin-f"><p class="admin-sec" style="margin:0">' + T("Über mich", "About me") + "</p>" +
        fl("Name", '<input class="admin-in" name="name" maxlength="40">') +
        fl(T("Einleitung", "Introduction"), '<textarea class="admin-ta" name="lead" rows="4" maxlength="600"></textarea>') +
        '<div class="admin-fl"><span>' + T("Steckbrief", "Profile card") + " <em>· " + T("max. 8 Zeilen", "max 8 rows") + '</em></span><ul class="admin-list admin-facts" data-facts></ul><button type="button" class="xpbtn" style="justify-self:start" data-addfact>' + spr("c-plus", 16) + " " + T("Zeile", "Row") + "</button></div>" +
        md("about", T("Mehr über mich", "More about me"), false) + "</div></div>");
      var L = "de", srv = null, data = {}, ver = {}, store = local("home"), dirty = {};
      var KEYS = [["home.hero", "de"], ["home.hero", "en"], ["home.facts", "de"], ["home.facts", "en"], ["about.text", "de"], ["about.text", "en"]];
      var id = function (k, l) { return k + ":" + l; };
      var lead = $('[name="lead"]'), about = wireMd($('[data-md="about"]'), function () { grab(); });
      var facts = function (rows) {
        $("[data-facts]").innerHTML = rows.map(function (r, i) { return '<li class="admin-row" data-fi="' + i + '"><input class="admin-in" data-fk value="' + esc(r.k) + '" maxlength="24" aria-label="' + T("Begriff", "Term") + '"><input class="admin-in" data-fv value="' + esc(r.v) + '" maxlength="80" aria-label="' + T("Text", "Text") + '"><span class="end">' + ib("c-up", T("Nach oben", "Move up"), ' data-fup' + (i ? "" : " disabled")) + ib("c-del", T("Zeile löschen", "Delete row"), " data-fdel", "dz") + "</span></li>"; }).join("");
        $$("[data-fi] input").forEach(function (x) { x.addEventListener("input", grab); });
        $$("[data-fup]").forEach(function (b) { b.onclick = function () { var i = +b.closest("[data-fi]").getAttribute("data-fi"), rs = readFacts(); var t = rs[i]; rs[i] = rs[i - 1]; rs[i - 1] = t; facts(rs); grab(); }; });
        $$("[data-fdel]").forEach(function (b) { b.onclick = function () { var rs = readFacts(); rs.splice(+b.closest("[data-fi]").getAttribute("data-fi"), 1); facts(rs); grab(); }; });
        $("[data-addfact]").disabled = rows.length >= 8;
      };
      var readFacts = function () { return $$("[data-fi]").map(function (li, i) { var old = (data[id("home.facts", L)] || { rows: [] }).rows[i] || {}; return { icon: old.icon || "heart", k: $("[data-fk]", li).value, v: $("[data-fv]", li).value }; }); };
      var show = function () {   // fill the form for language L
        var h = data[id("home.hero", L)] || {}, f = data[id("home.facts", L)] || { rows: [] }, a = data[id("about.text", L)] || {};
        $('[name="name"]').value = h.name || ""; lead.value = h.lead || ""; about.set(a.md || "");
        facts(f.rows || []);
        $("[data-enmiss]").hidden = !!(data[id("home.hero", "en")] && data[id("home.hero", "en")].lead);
      };
      var grab = function () {   // form -> data for language L; mark what changed
        data[id("home.hero", L)] = { eyebrow: data[id("home.hero", L)]?.eyebrow || "", name: $('[name="name"]').value, lead: lead.value };
        data[id("home.facts", L)] = { rows: readFacts() };
        data[id("about.text", L)] = { md: about.get() };
        KEYS.forEach(function (k) { var i = id(k[0], k[1]); dirty[i] = JSON.stringify(data[i] || null) !== JSON.stringify(srv[i] || null); });
        store.set(data);
        saveState(isDirty() ? "dirty" : "saved");
      };
      var isDirty = function () { return KEYS.some(function (k) { return dirty[id(k[0], k[1])]; }); };
      $('[name="name"]').addEventListener("input", grab);
      lead.addEventListener("input", grab);
      $("[data-addfact]").onclick = function () { var rs = readFacts(); if (rs.length >= 8) return; rs.push({ icon: "heart", k: "", v: "" }); facts(rs); var last = $$("[data-fk]").pop(); if (last) last.focus(); };
      $$("[data-lt]").forEach(function (b) { b.onclick = function () { grab(); L = b.getAttribute("data-lt"); $$("[data-lt]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); show(); }; });
      var save = function () {
        grab();
        var todo = KEYS.filter(function (k) { return dirty[id(k[0], k[1])] && !(k[0] === "about.text" && !(data[id(k[0], k[1])] || {}).md && !srv[id(k[0], k[1])]); });
        if (!todo.length) { saveState("saved"); return Promise.resolve(true); }
        saveState("ing"); fieldErr(null);
        return todo.reduce(function (p, k) { return p.then(function (ok) { if (!ok) return false; var i = id(k[0], k[1]); return call("PATCH", "/home/" + k[0], { lang: k[1], version: ver[i] || 0, data: data[i] }).then(function (r) {
          if (r.s === 200) { stale(); ver[i] = r.j.version; srv[i] = JSON.parse(JSON.stringify(data[i])); dirty[i] = false; return true; }
          if (r.s === 409) { saveState("err"); banner(T("In einem anderen Tab geändert.", "Changed in another tab."), T("Neu laden", "Reload"), function () { store.clear(); editHome(); }); return false; }
          saveState("err"); fieldErr(r.j.error === "invalid" ? [k[0] === "home.hero" ? "lead" : k[0]] : null); return false;
        }); }); }, Promise.resolve(true)).then(function (ok) { if (ok) { store.clear(); saveState("saved"); toast("ok", T("Aktualisiert", "Updated"), T("Die Texte sind jetzt live.", "The texts are live now.")); } return ok; });
      };
      $("[data-primary]").onclick = save; $("[data-back]").onclick = function () { open(""); }; $("[data-pv]").onclick = function () { NwebOS.open((en ? "/en" : "") + "/about", { fresh: true }); };
      cur = { dirty: isDirty, save: save, publish: save, back: function () { open(""); }, localOnly: true };
      readView("home", ["/home"], function (result) {
        wireStatus(result.blocks["home.status"] || {});
        srv = {};
        KEYS.forEach(function (k) { var i = id(k[0], k[1]), b = result.blocks[k[0]] && result.blocks[k[0]][k[1]], d = result.defaults[k[0]] && result.defaults[k[0]][k[1]];
          ver[i] = b ? b.version : 0; srv[i] = b ? b.data : k[0] === "about.text" ? null : d || null; data[i] = JSON.parse(JSON.stringify(srv[i] || (k[0] === "about.text" ? { md: "" } : {}))); });
        var ld = store.get(); show();
        if (ld && ld.data && JSON.stringify(ld.data) !== JSON.stringify(data)) banner(T("Ungespeicherte Änderungen von ", "Unsaved changes from ") + hm(ld.at) + ".", T("Wiederherstellen", "Restore"), function () { data = ld.data; show(); grab(); var b = $(".admin-banner"); if (b) b.remove(); });
        saveState("saved", Date.now());
      });
    }

    /* ---------- the Bibliothek shelf (/writing): categories, "library.shelf" (one row, both languages) ---------- */
    function editShelf() {
      frame("shelf", bar({ back: T("Übersicht", "Overview"), pill: "live", primary: T("Speichern", "Save"), pv: true }) + '<div class="admin-scroll">' +
        '<div class="admin-h"><h2>' + T("Bibliothek-Regal", "Library shelf") + "</h2><small>" + T("Kategorien unter „Texte“", "Categories in the Writing window") + "</small></div>" +
        '<p class="admin-hint">' + T("Jedes Buch liegt in genau einer Kategorie: erst nach Einzelauswahl, dann nach Stichwort, dann nach Quelle. Was zu keiner Kategorie passt, landet in der letzten. Eine ausgeblendete Kategorie nimmt ihre Bücher vom Regal; die Adressen bleiben. Das Regal zeigt oben „Weiterlesen“ von selbst.", "Every book sits in exactly one category: first by single pick, then by tag, then by source. Whatever matches no category lands in the last one. A hidden category takes its books off the shelf; their addresses keep working. The shelf shows “Continue reading” on top by itself.") + "</p>" +
        '<p class="vh" role="status" aria-live="polite" data-catsay></p><ol class="admin-cats" data-cats></ol><div class="admin-cats-act"><button type="button" class="xpbtn" data-addcat>' + spr("c-plus", 16) + " " + T("Kategorie", "Category") + '</button><button type="button" class="xpbtn" data-defcat>' + T("Standard wiederherstellen", "Restore default") + "</button></div></div>");
      var cfg = { categories: [] }, srv = "", ver = 0, def = null, known = {}, busy = false;
      var SRC = [["site", T("Eigene Texte und Serien", "My own texts and series")], ["haru", "Harutronic"], ["cardbound", "Card Bound"]];
      var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
      var cats = function () { return cfg.categories; };
      var isDirty = function () { return JSON.stringify(cfg) !== srv; };
      var mark = function () { saveState(isDirty() ? "dirty" : "saved", Date.now()); };
      var refLabel = function (ref) { return known[ref] || ref; };
      var say = function (msg) { var s = $("[data-catsay]"); if (s) s.textContent = msg; };
      var paint = function (focus) {
        var opened = {}; $$(".admin-cat").forEach(function (li) { var d = $(".admin-chk-d", li); if (d && d.open) opened[li.getAttribute("data-ci")] = 1; });
        $("[data-cats]").innerHTML = cats().map(function (c, i) {
          var n = "sc" + i, last = i === cats().length - 1, restIdx = cats().length - 1;
          var refs = Object.keys(known).concat(c.items.filter(function (r) { return !(r in known); }));
          var all = cats().reduce(function (a, x) { return a.concat(x.items); }, []);
          refs = refs.concat(all.filter(function (r) { return refs.indexOf(r) < 0; })).filter(function (r, k, a) { return a.indexOf(r) === k; });
          var name = c.title.de || c.title.en || T("Neue Kategorie", "New category");
          return '<li class="admin-cat" data-ci="' + i + '"><div class="admin-cat-h"><b>' + esc(name) + "</b>" + (c.rest ? '<small>' + T("fängt alles andere auf", "catches everything else") + "</small>" : c.hidden ? "<small>" + T("ausgeblendet", "hidden") + "</small>" : "") +
            '<span class="end">' + ib("c-back", T("Nach oben: ", "Move up: ") + name, ' data-cup' + (i === 0 || c.rest ? " disabled" : ""), "up") + ib("c-back", T("Nach unten: ", "Move down: ") + name, ' data-cdown' + (c.rest || i >= restIdx - 1 ? " disabled" : ""), "down") +
            (c.rest ? "" : ib("c-del", T("Löschen: ", "Delete: ") + name, " data-cdel", "dz")) + "</span></div>" +
            '<div class="admin-cat-f admin-f">' +
            fl(T("Titel (DE)", "Title (DE)"), '<input class="admin-in" data-f="title.de" maxlength="60" value="' + esc(c.title.de) + '">') +
            fl(T("Titel (EN)", "Title (EN)"), '<input class="admin-in" data-f="title.en" maxlength="60" value="' + esc(c.title.en) + '">') +
            fl(T("Notiz (DE)", "Note (DE)"), '<input class="admin-in" data-f="note.de" maxlength="240" value="' + esc(c.note.de) + '">', "optional") +
            fl(T("Notiz (EN)", "Note (EN)"), '<input class="admin-in" data-f="note.en" maxlength="240" value="' + esc(c.note.en) + '">', "optional") +
            fl(T("Stichwörter", "Tags"), '<input class="admin-in" data-f="tags" maxlength="400" value="' + esc(c.tags.join(", ")) + '">', T("mit Komma getrennt", "comma separated")) +
            '</div><fieldset class="admin-chk"><legend>' + T("Quellen", "Sources") + "</legend>" + SRC.map(function (s) { return '<label><input type="checkbox" data-src="' + s[0] + '"' + (c.sources.indexOf(s[0]) >= 0 ? " checked" : "") + "> " + esc(s[1]) + "</label>"; }).join("") + "</fieldset>" +
            '<details class="admin-chk-d"><summary>' + T("Einzelne Bücher", "Single books") + " (" + c.items.length + ")</summary><div class=\"admin-chk\">" +
            (refs.length ? refs.map(function (r) { return '<label><input type="checkbox" data-item="' + esc(r) + '"' + (c.items.indexOf(r) >= 0 ? " checked" : "") + "> " + esc(refLabel(r)) + (r in known ? "" : " <small>" + esc(r) + "</small>") + "</label>"; }).join("") : "<small>" + T("Keine Bücher gefunden.", "No books found.") + "</small>") + "</div></details>" +
            (c.rest ? "" : '<label class="admin-chk one"><input type="checkbox" data-hid' + (c.hidden ? " checked" : "") + "> " + T("Auf dem Regal ausblenden", "Hide on the shelf") + "</label>") + "</li>";
        }).join("");
        wire();
        $$(".admin-cat").forEach(function (li) { var d = $(".admin-chk-d", li); if (d && opened[li.getAttribute("data-ci")]) d.open = true; });
        if (focus) {
          var t = $(focus);
          if (t && t.disabled) t = $(focus.replace(/\[data-c(up|down)\]$/, function (m, w) { return w === "up" ? "[data-cdown]" : "[data-cup]"; })) || t;   // at the end of the list: the other arrow
          if (t && t.disabled) t = $(focus.replace(/\s.*$/, "") + " .admin-cat-h b");
          if (t && !t.disabled) { if (!t.matches("input,button,select,textarea,summary")) t.tabIndex = -1; t.focus(); }
        }
        $("[data-addcat]").disabled = cats().length >= 12;
        mark();
      };
      var wire = function () {
        $$("[data-ci]").forEach(function (li) {
          var i = +li.getAttribute("data-ci"), c = cats()[i];
          $$("[data-f]", li).forEach(function (inp) {
            inp.addEventListener("input", function () {
              var f = inp.getAttribute("data-f");
              if (f === "tags") c.tags = inp.value.split(",").map(function (x) { return x.trim().toLowerCase(); }).filter(function (x, k, a) { return x && a.indexOf(x) === k; }).slice(0, 12);
              else { var p = f.split("."); c[p[0]][p[1]] = inp.value; if (f === "title.de") $(".admin-cat-h b", li).textContent = inp.value || T("Neue Kategorie", "New category"); }
              mark();
            });
            inp.addEventListener("keydown", function (e) {   // Alt+Up / Alt+Down moves the category, like the arrow buttons
              if (!e.altKey || !/^Arrow(?:Up|Down)$/.test(e.key)) return;
              e.preventDefault(); move(i, e.key === "ArrowUp" ? -1 : 1, '[data-ci="' + (i + (e.key === "ArrowUp" ? -1 : 1)) + '"] [data-f="' + inp.getAttribute("data-f") + '"]');
            });
          });
          $$("[data-src]", li).forEach(function (b) { b.onchange = function () { var s = b.getAttribute("data-src"); c.sources = c.sources.filter(function (x) { return x !== s; }); if (b.checked) c.sources.push(s); mark(); }; });
          $$("[data-item]", li).forEach(function (b) { b.onchange = function () {
            var r = b.getAttribute("data-item");
            cats().forEach(function (x) { x.items = x.items.filter(function (y) { return y !== r; }); });
            if (b.checked) c.items.push(r);
            paint('[data-ci="' + i + '"] [data-item="' + r.replace(/"/g, "") + '"]'); var d = $('[data-ci="' + i + '"] .admin-chk-d'); if (d) d.open = true;
          }; });
          var hid = $("[data-hid]", li); if (hid) hid.onchange = function () { c.hidden = hid.checked; paint('[data-ci="' + i + '"] [data-hid]'); };
          $("[data-cup]", li).onclick = function () { move(i, -1, '[data-ci="' + (i - 1) + '"] [data-cup]'); };
          $("[data-cdown]", li).onclick = function () { move(i, 1, '[data-ci="' + (i + 1) + '"] [data-cdown]'); };
          var del = $("[data-cdel]", li); if (del) del.onclick = function () {
            NwebOS.ask({ title: T("Kategorie löschen?", "Delete this category?"), text: T("Ihre Bücher wandern in die Kategorien, die zu ihnen passen, sonst in die letzte. Gespeichert wird erst mit „Speichern“.", "Its books move to the categories that match them, otherwise to the last one. Nothing is saved until you press “Save”."), yes: T("Löschen", "Delete"), no: T("Abbrechen", "Cancel") })
              .then(function (ok) { if (!ok) return; cats().splice(i, 1); paint("[data-addcat]"); });
          };
        });
      };
      var move = function (i, d, focus) {
        var j = i + d; if (j < 0 || j >= cats().length - 1 || cats()[i].rest) return;
        var t = cats()[i]; cats()[i] = cats()[j]; cats()[j] = t; paint(focus);
        var nm = t.title.de || t.title.en || T("Neue Kategorie", "New category");
        say(nm + ": " + T("Position ", "position ") + (j + 1) + T(" von ", " of ") + cats().length);
      };
      var save = function () {
        if (busy) return Promise.resolve(false);
        if (cats().some(function (c) { return !c.title.de.trim(); })) { fieldErr(["title_de"]); var e = $('[data-f="title.de"]'); if (e) e.focus(); saveState("err"); return Promise.resolve(false); }
        if (!isDirty()) { saveState("saved"); return Promise.resolve(true); }
        busy = true; saveState("ing"); fieldErr(null);
        var data = clone(cfg); data.categories.forEach(function (c) { c.title.de = c.title.de.trim(); c.title.en = c.title.en.trim() || c.title.de; });
        return call("PATCH", "/home/library.shelf", { lang: "*", version: ver, data: data }).then(function (r) {
          busy = false;
          if (r.s === 200) { stale(); ver = r.j.version; cfg = data; srv = JSON.stringify(cfg); paint(); saveState("saved", Date.now()); toast("ok", T("Regal gespeichert", "Shelf saved"), T("Das Regal ist jetzt live.", "The shelf is live now.")); return true; }
          saveState("err");
          if (r.s === 409) banner(T("In einem anderen Tab geändert.", "Changed in another tab."), T("Neu laden", "Reload"), function () { editShelf(); });
          else if (r.j.error === "invalid") { var sc = $(".admin-scroll"), old = $(".admin-err", sc); if (old) old.remove(); sc.insertAdjacentHTML("afterbegin", '<p class="admin-err" role="alert">' + T("Bitte prüfen: Titel, Stichwörter und Einzelauswahl. Eine Kategorie muss alles andere auffangen und bleibt sichtbar.", "Please check: titles, tags and single picks. One category must catch everything else and stays visible.") + "</p>"); }
          else toast("err", T("Nicht gespeichert", "Not saved"));
          return false;
        });
      };
      $("[data-primary]").onclick = save; $("[data-back]").onclick = function () { open(""); }; $("[data-pv]").onclick = function () { NwebOS.open((en ? "/en" : "") + "/writing", { fresh: true }); };
      $("[data-addcat]").onclick = function () {
        if (cats().length >= 12) return;
        var id = "k" + Date.now().toString(36);
        cats().splice(cats().length - 1, 0, { id: id, title: { de: "", en: "" }, note: { de: "", en: "" }, hidden: false, rest: false, sources: [], items: [], tags: [] });
        paint('[data-ci="' + (cats().length - 2) + '"] [data-f="title.de"]');
      };
      $("[data-defcat]").onclick = function () { if (def) { cfg = clone(def); paint("[data-addcat]"); } };
      cur = { dirty: isDirty, save: save, publish: save, back: function () { open(""); }, localOnly: true };
      var shelfBooks = function () {   // the books on the shelf now (their data-ref), read from the public page
        return fetch((en ? "/en" : "") + "/writing", { credentials: "same-origin" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (h) {
          new DOMParser().parseFromString(h, "text/html").querySelectorAll(".shelf-sec:not([data-shelf-cont]) .tile a[data-ref]").forEach(function (a) { var t = a.querySelector(".tt"); known[a.getAttribute("data-ref")] = t ? t.textContent : a.getAttribute("data-ref"); });
        }).catch(function () {});
      };
      readView("shelf", ["/home"], function (result) {
        var row = result.blocks["library.shelf"] && result.blocks["library.shelf"]["*"];
        def = result.defaults["library.shelf"] && result.defaults["library.shelf"]["*"];
        cfg = clone(row ? row.data : def || { categories: [] }); ver = row ? row.version : 0; srv = JSON.stringify(cfg);
        paint(); saveState("saved", Date.now());
        shelfBooks().then(function () { if (!closed && cur && cur.save === save && !busy) { var a = document.activeElement; if (!(a && el.contains(a) && a !== el && a.tagName !== "BODY" && !/^(?:DIV|SECTION)$/.test(a.tagName))) paint(); } });
      });
    }

    /* ---------- Texte & Kapitel (PR C): one list of series -> chapters + short texts; editors for a text and a series ---------- */
    function writingList() {
      var series = [], items = [], filter = "";
      const life = new AbortController(), { signal } = life;
      const seriesInfo = ({ id, slug, title_de, title_en, status }) => ({ id, slug, title_de, title_en, status });
      let importing = false;

      async function importWriting(file, targetId) {
        if (importing || signal.aborted) return;
        importing = true;
        let addedSeries, pending;
        const fail = (message, field) => {
          const error = new Error(message);
          error.userMessage = message;
          error.field = field;
          throw error;
        };
        async function post(path, fields) {
          signal.throwIfAborted();
          const { s, j } = await call("POST", path, { ...fields, status: "draft" });
          if (s === 201) stale();
          signal.throwIfAborted();
          if (s === 201 && j.item?.id) return j.item;
          if (needsLogin(s)) fail(T("Bitte melde dich erneut als Admin an.", "Sign in again as an admin."));
          if (s === 429) fail(T("Bitte warte kurz und versuche es erneut.", "Please wait a moment and try again."));
          if (s === 413) fail(T("Der Text ist zu lang.", "The text is too long."), "body");
          if (j.taken) {
            if (j.fields?.includes("chapter")) fail(T("Diese Kapitelnummer ist schon vergeben.", "This chapter number is already taken."), "chapter");
            if (path === "/series") fail(T("Diese Serienadresse ist schon vergeben.", "This series address is already taken."), "series-title");
            fail(T("Diese Textadresse ist schon vergeben.", "This text address is already taken."), "slug");
          }
          if (s === 400) fail(T("Bitte prüfe die Angaben für den Entwurf.", "Check the details of the draft."));
          fail(T("Speichern nicht bestätigt. Bitte prüfe deine Verbindung und versuche es erneut.", "Save not confirmed. Check your connection and try again."));
        }
        async function create(draft) {
          const { kind, chapter, slug, title_de, title_en, body_de, body_en, tags, newSeries } = draft;
          const story = kind === "story";
          let series_id = story ? draft.series_id : null;
          if (story && newSeries) {
            // Series creation and chapter creation are separate requests. A
            // retry after a failed chapter must reuse the series we just made.
            if (!addedSeries || newSeries.slug !== addedSeries.slug) {
              addedSeries = seriesInfo(await post("/series", {
                slug: newSeries.slug, title_de: newSeries.title_de, title_en: newSeries.title_en
              }));
              series.push(addedSeries);
            }
            series_id = addedSeries.id;
          }
          const created = await post("/writing", {
            kind, series_id, chapter: story ? chapter : null, slug, title_de, title_en, body_de, body_en, tags
          });
          return { ...created, createdSeries: newSeries && addedSeries };
        }
        try {
          const { openDraftImport } = await import("/design/draft-import.js" + stamp);
          signal.throwIfAborted();
          async function loadTarget(id) {
            if (local("writing." + id).get()?.data) fail(T("Öffne erst den Text und prüfe die nicht gespeicherten Änderungen.", "Open the text and review your unsaved changes first."));
            const r = await call("GET", "/writing/" + id);
            signal.throwIfAborted();
            if (r.s !== 200 || r.j.item?.id !== id) fail(T("Text nicht verfügbar. Melde dich erneut an.", "Text unavailable. Try signing in again."));
            return r.j.item;
          }
          const item = await openDraftImport({
            mode: "writing", lang: en ? "en" : "de", file, signal,
            series: series.map(seriesInfo),
            items: items.map(({ id, series_id, chapter, slug, kind, title_de, title_en }) => ({ id, series_id, chapter, slug, kind, title_de, title_en })),
            returnTo: () => targetId ? $("[data-replace-writing='" + targetId + "']") : $("[data-import-writing]"),
            loadTarget, target: targetId ? await loadTarget(targetId) : null,
            async update(row, patch, language) {
              signal.throwIfAborted();
              const r = await call("PATCH", "/writing/" + row.id, { version: row.version, ...patch });
              if (r.j.error === "private_series") fail(T("Die Reihe ist privat. Öffne den Text, um sie zu prüfen.", "The series is private. Open the chapter to review its status."));
              if (r.s === 409) throw Object.assign(new Error("conflict"), {
                conflict:true, userMessage:T("Dieser Text hat sich geändert. Vergleiche die Datei erneut.", "This text changed. Compare again with the latest version.")
              });
              if (needsLogin(r.s)) fail(T("Bitte melde dich erneut an.", "Sign in again to update this text."));
              if (r.s !== 200 || r.j.item?.id !== row.id) fail(T("Aktualisierung nicht bestätigt. Bitte erneut versuchen.", "Update not confirmed. Try again."));
              stale();
              if (row.status === "live" && !r.j.unchanged) writingChanged();
              return { id: row.id, language };
            },
            create: draft => pending ||= create(draft).catch(error => {
              if (addedSeries?.slug && draft.newSeries?.slug === addedSeries.slug) error.createdSeries = addedSeries;
              throw error;
            }).finally(() => { pending = null; })
          });
          if (signal.aborted) return;
          if (item) open("writing/" + item.id, item.language || (item.body_en ? "en" : "de"));
          else if (addedSeries) { draw(); $("[data-import-writing]").focus({ preventScroll: true }); }
        } catch (error) {
          if (!signal.aborted) toast("err", SEC.writing.t, error.userMessage || T("Import konnte nicht geöffnet werden.", "Couldn’t open the importer."));
        } finally { importing = false; }
      }
      var draw = function () {
        const parent = r => series.find(s => s.id === r.series_id);
        const state = r => r.status === "live" && !visibleText(r, parent(r)) ? "hidden" : r.status;
        const count = key => items.filter(r => state(r) === key).length;
        var vis = items.filter(r => !filter || state(r) === filter);
        var rowOf = function (r) {
          const st = state(r) === "hidden" ? "hid" : r.status === "live" ? "live" : r.status === "archived" ? "off" : "draft";
          const label = T("Aus Datei aktualisieren…", "Update from file…");
          const update = '<button type="button" class="xpbtn file-revise" data-replace-writing="' + r.id + '" aria-label="' + esc(label + " · " + itemTitle(r)) + '">' + label + '</button>';
          return row(ic(r.kind === "story" ? "book" : "writing", 28), (r.kind === "story" ? T("Kapitel ", "Chapter ") + r.chapter + " · " : "") + itemTitle(r), (visibleText(r, parent(r)) ? when(r.published_at) + " · " + writingPath(r, parent(r)) : T("Geändert · ", "Updated · ") + when(r.updated_at)), langs(1, r.title_en && r.body_en) + pill(st) + update, ' data-open-item="writing/' + r.id + '"'); };
        var groups = series.map(function (s) { var ch = vis.filter(function (r) { return r.series_id === s.id; });
          return '<p class="admin-sec file-series"><span>' + esc(itemTitle(s)) + "</span>" + (s.status !== "live" ? " " + pill("draft", T("Private Serie", "Private series")) : "") + ' <button type="button" class="admin-ib" style="display:inline-grid;vertical-align:middle;margin-left:6px" aria-label="' + T("Serie bearbeiten", "Edit series") + '" data-open-item="series/' + s.id + '">' + spr("pen", 16) + "</button></p>" +
            (ch.length ? '<ul class="admin-list">' + ch.map(rowOf).join("") + "</ul>" : '<p class="admin-empty">' + T("Noch keine Kapitel.", "No chapters yet.") + "</p>"); }).join("");
        var shorts = vis.filter(function (r) { return r.series_id == null; });
        frame("writing", '<div class="admin-scroll">' + head(T("Texte & Kapitel", "Writing & chapters"), series.length + T(series.length === 1 ? " Serie · " : " Serien · ", " series · ") + count("live") + T(" live", " live")) +
          '<div class="admin-tools file-actions"><button type="button" class="xpbtn go" data-import-writing title="' + T("Eine oder mehrere Dateien auswählen oder hier ablegen", "Choose one or more files or drop them here") + '">' + spr("c-up", 16) + " " + T("Dateien hochladen…", "Upload files…") + "</button>" +
          '<button type="button" class="xpbtn" data-new>' + spr("c-plus", 16) + " " + T("Neuer Text", "New text") + "</button>" +
          '<button type="button" class="xpbtn" data-newseries>' + spr("c-plus", 16) + " " + T("Neue Serie", "New series") + "</button></div>" +
          '<div class="admin-chips" style="margin-bottom:10px"' + (!filter && new Set(items.map(state)).size < 2 ? ' hidden' : '') + '>' + [["", T("Alle", "All")], ["draft", T("Entwurf", "Draft")], ["live", "Live"], ["archived", T("Archiviert", "Archived")], ["hidden", T("Ausgeblendet", "Hidden")]].filter(c => !c[0] || c[0] === filter || count(c[0])).map(function (c) { var n = c[0] ? count(c[0]) : items.length; return '<button type="button" class="admin-chip" data-f="' + c[0] + '" aria-pressed="' + (filter === c[0]) + '">' + c[1] + " <em>" + n + "</em></button>"; }).join("") + "</div>" +
          groups + '<p class="admin-sec">' + T("Kurztexte", "Short texts") + "</p>" + (shorts.length ? '<ul class="admin-list">' + shorts.map(rowOf).join("") + "</ul>" : '<p class="admin-empty">' + T("Noch keine Kurztexte.", "No short texts yet.") + "</p>") + "</div>");
        $$("[data-f]").forEach(function (b) { b.onclick = function () { filter = b.getAttribute("data-f"); draw(); var selected = $('[data-f][aria-pressed="true"]'); if (selected) selected.focus({preventScroll:true}); }; });
        $("[data-new]").onclick = function () { open("writing/new"); };
        $("[data-newseries]").onclick = function () { open("series/new"); };
        deleteButtons("writing", items, () => open("writing"));
        deleteButtons("series", series, () => open("writing"));
        $("[data-import-writing]").onclick = () => importWriting();
        $$("[data-replace-writing]").forEach(b => b.onclick = e => {
          e.stopPropagation();
          importWriting(null, Number(b.dataset.replaceWriting));
        });
        const list = $(".admin-scroll");
        list.ondragover = list.ondrop = e => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.type === "dragover") { e.dataTransfer.dropEffect = "copy"; return; }
          if (e.dataTransfer.files.length) importWriting(Array.from(e.dataTransfer.files));
        };
      };
      frame("writing", '<div class="admin-scroll"><p class="admin-empty" role="status">' + T("Lädt …", "Loading …") + "</p></div>");
      readView("writing", ["/series", "/writing"], function (allSeries, allTexts) {
        cur = { stop: () => life.abort() };
        series = allSeries.items;
        items = allTexts.items;
        draw();
      });
    }

    /* one series (the texts and chapters themselves are written in the Editor window, see toEditor). Live content saves on
       the button (or Ctrl/⌘+S); typing only keeps a local draft in this browser, a 409 shows the banner instead of
       overwriting, leaving stops the timer. */
    function editText(k, idv, editorLang) {
      var isNew = idv === "new", item = null, work = null, store = local(k + "." + idv), t = null, slugTouched = !isNew;
      var FIELDS = ["slug", "title_de", "title_en", "status", "sort"];
      var blank = { slug: "", title_de: "", title_en: null, status: "live", sort: 0, version: 0 };
      var pick = function (o) { var p = {}; FIELDS.forEach(function (f) { p[f] = o[f] == null || o[f] === "" && /_en$/.test(f) ? null : o[f]; }); return p; };
      var same = function (a, b) { var x = pick(a), y = pick(b); return FIELDS.every(function (f) { return x[f] === y[f]; }); };
      var slugify = function (s) { return String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80); };
      var L = editorLang === "en" ? "en" : "de";
      var form = function () {
        const top = bar({ back: T("Texte & Kapitel", "Writing & chapters"), primary: "…" });
        const title = fl(T("Titel", "Title"), '<input class="admin-in big" name="title" maxlength="80">');
        const address = fl(T("Adresse", "Address"), '<input class="admin-in" name="slug" maxlength="80" spellcheck="false" autocapitalize="off">', "nwebnotfound.dev/writing/series/…");
        frame("writing", top + '<div class="admin-scroll">' + tabs() + '<div class="admin-f">' + title + address + fl("Status", seg("status", [["live", "Live"], ["draft", T("Entwurf", "Draft")]], "live")) +
          (isNew ? "" : danger(T("Nur die Serie, wenn sie keine Kapitel mehr hat.", "Only the series, once it has no chapters left."))) + "</div></div>");
      };
      var read = function () { work["title_" + L] = $('[name="title"]').value; work.slug = $('[name="slug"]').value.trim(); work.status = segVal($('[data-seg="status"]')); };
      var show = function () {
        $$("[data-lt]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lt === L)));
        $('[name="title"]').value = work["title_" + L] || ""; $('[name="slug"]').value = work.slug || "";
        setSeg($('[data-seg="status"]'), work.status);
        $("[data-enmiss]").hidden = !!work.title_en;
        $("[data-pill]").innerHTML = pill(work.status === "live" ? "live" : "draft");
        $("[data-primary]").textContent = isNew ? T("Anlegen", "Create") : T("Aktualisieren", "Update");
      };
      var dirty = function () { return !!item && !same(work, item); };
      var onInput = function () {
        if (!item) return;
        read();
        if (isNew && !slugTouched) { work.slug = slugify(work.title_de); $('[name="slug"]').value = work.slug; }
        store.set(pick(work)); $("[data-enmiss]").hidden = !!work.title_en;
        saveState(dirty() || isNew ? "dirty" : "saved", item.updated_at);
      };
      var busy = null, me = null;
      var alive = function () { return cur === me; };
      var buttons = function (on) { $$("[data-primary],[data-del]").forEach(function (b) { b.disabled = !on; }); };
      var save = function () {
        if (busy) return busy.then(function () { return alive() ? save() : false; });
        busy = doSave().then(function (ok) { busy = null; if (alive()) buttons(true); return ok; }, function () { busy = null; if (alive()) buttons(true); return false; });
        return busy;
      };
      var doSave = function () {
        if (alive()) { fieldErr(null); read(); buttons(false); }
        if (!isNew && same(work, item)) { saveState("saved", item.updated_at); return Promise.resolve(true); }
        var body = pick(work), sent = pick(work);
        saveState("ing");
        // Every save path, including Ctrl+S, must ask before bringing back earlier chapters. Let the server check it.
        const restoring = !isNew && item.status === "draft" && body.status === "live";
        const update = onlyDrafts => call("PATCH", "/" + k + "/" + item.id, { ...body, version: item.version, ...(onlyDrafts ? { onlyDrafts: true } : {}) });
        const req = isNew ? call("POST", "/" + k, body) : update(restoring);
        return req.then(async function (r) {
          if (restoring && r.j.error === "series_has_publications") {
            if (!alive()) return false;
            const ok = await NwebOS.ask({
              title: T("Kapitel wieder anzeigen?", "Restore published chapters?"),
              text: T("Bisher veröffentlichte Kapitel von „" + itemTitle(body) + "“ werden wieder öffentlich. Entwürfe bleiben privat.",
                "Previously published chapters of “" + itemTitle(body) + "” will be public again. Drafts will stay private."),
              yes: T("Wieder anzeigen", "Restore chapters"), no: T("Abbrechen", "Cancel"), icon: spr("book", 40)
            });
            if (!alive()) return false;
            if (!ok) { saveState("dirty"); return false; }
            r = await update(false);
          }
          if (r.s === 200 || r.s === 201) {
            stale();
            if (!r.j.unchanged && (item.status !== "draft" || r.j.item.status !== "draft")) writingChanged();
          }
          if (!alive()) { if (r.s === 200 || r.s === 201) { item = r.j.item; isNew = false; store.clear(); } return r.s === 200 || r.s === 201; }
          if (r.s === 200 || r.s === 201) {
            read(); var now = pick(work); item = r.j.item; store.clear();
            work = Object.assign({}, item); FIELDS.forEach(function (f) { if (f !== "status" && now[f] !== sent[f]) work[f] = now[f]; });
            if (isNew) { isNew = false; slugTouched = true; idv = String(item.id); store = local(k + "." + idv); setAddr(k + "/" + item.id); }
            show(); saveState(dirty() ? "dirty" : "saved", item.updated_at); return true;
          }
          if (r.s === 409) { saveState("err"); banner(T("In einem anderen Tab geändert.", "Changed in another tab."), T("Neu laden", "Reload"), function () { store.clear(); editText(k, idv); }); return false; }
          saveState("err"); if (r.s === 400) fieldErr(r.j.fields || [], r.j.taken, null); else if (r.s === 413) toast("err", T("Zu lang zum Speichern", "Too long to save")); else toast("err", T("Nicht gespeichert", "Not saved")); return false;
        });
      };
      var publish = function () { if (busy) return busy; var created = isNew; return save().then(function (ok) { if (ok) toast("ok", created ? T("Angelegt", "Created") : T("Aktualisiert", "Updated")); }); };
      var wire = function () {
        $$("input", $(".admin-f")).forEach(function (x) { x.addEventListener("input", function () { if (x.name === "slug") slugTouched = true; onInput(); }); });
        $$("[data-seg]").forEach(function (b) { wireSeg(b, onInput); });
        $$("[data-lt]").forEach(function (b) { b.onclick = function () { read(); L = b.dataset.lt; show(); }; });
        $("[data-primary]").onclick = publish;
        $("[data-back]").onclick = function () { open("writing"); };
        const del = $("[data-del]");
        if (del) del.onclick = function () { if (!busy) removeItem(k, item, { editor: me, resume: onInput }); };
      };
      me = cur = { dirty: dirty, save: save, publish: publish, back: function () { open("writing"); }, localOnly: true, stop: function () { clearTimeout(t); } };
      var start = function (it) {
        item = it; work = Object.assign({}, it);
        if (!editorLang && en && it.title_en) L = "en";
        form(); wire();
        var ld = store.get();
        show(); saveState(isNew ? "dirty" : "saved", item.updated_at);
        if (ld && ld.data && !same(Object.assign({}, item, ld.data), item)) banner(T("Ungespeicherte Änderungen von ", "Unsaved changes from ") + hm(ld.at) + ".", T("Wiederherstellen", "Restore"), function () { work = Object.assign({}, item, ld.data); show(); onInput(); var b = $(".admin-banner"); if (b) b.remove(); });
      };
      frame("writing", '<div class="admin-scroll"><p class="admin-empty" role="status">' + T("Lädt …", "Loading …") + "</p></div>");
      readView("writing", isNew ? [] : ["/" + k + "/" + idv], function (loaded) {
        if (cur !== me) return;
        start(isNew ? Object.assign({}, blank) : loaded.item);
      });
    }

    function projectFields() {
      // One labelled group per choice. A <label> around several buttons activates the first one on a caption click.
      const group = (label, key, options) => '<div class="admin-fl"><span>' + esc(label) + "</span>" +
        seg(key, options, options[0][0], label) + "</div>";
      return fl("Name", '<input class="admin-in big" name="title" maxlength="60">') +
        '<div class="admin-2">' +
        group(T("Sichtbarkeit", "Visibility"), "published", [["0", T("Entwurf", "Draft")], ["1", T("Öffentlich", "Public")]]) +
        group("Status", "status", Object.entries(projectStates)) + "</div>" +
        '<input type="hidden" name="progress">' +   /* the public bar is gone; the stored value is kept as it is */
        fl(T("Beschreibung", "Description"), '<textarea class="admin-in" name="text" rows="2" maxlength="300"></textarea>') +
        '<div class="admin-2">' +
        fl("Link", '<input class="admin-in" name="href" maxlength="200" placeholder="' + T("Pfad oder https-Adresse", "Path or https URL") + '">', "optional") +
        group("Icon", "icon", [["about", "Website"], ["minecraft", "MC"], ["blog", "Blog"], ["music", T("Musik", "Music")], ["writing", T("Texte", "Writing")], ["portfolio", T("Ordner", "Folder")]]) + "</div>";
    }

    /* one project or news entry. `item` = the saved row (null fields while new), `work` = what the form holds (both
       languages); dirty = they differ. */
    function editItem(k, idv, loaded) {
      // Wait for the saved version before allowing input or a save shortcut.
      if (!loaded) {
        cur = null;
        frame(k, '<div class="admin-scroll"><p class="admin-empty" role="status">' + T("Lädt …", "Loading …") + "</p></div>");
        readView(k, ["/" + k + (idv === "new" ? "" : "/" + idv)], function (data) {
          if (idv !== "new" || data.items.length || data.configured) editItem(k, idv, data);
          else frame(k, '<div class="admin-scroll">' + seedMissing() + "</div>");
        });
        return;
      }
      var isNew = idv === "new", news = k === "changelog", item = null, work = null, store = local(k + "." + idv), t = null;
      var L = !news && en && loaded.item?.title_en ? "en" : "de";
      var today = new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
      const choose = (key, options) => '<select class="admin-in" name="' + key + '">' +
        Object.entries(options).map(([v, label]) => '<option value="' + v + '">' + label + "</option>").join("") + "</select>";
      var FIELDS = news ? ["day", "area", "change_type", "title_de", "title_en", "text_de", "text_en", "status", "sort"] : ["sort", "status", "progress", "href", "icon", "title_de", "title_en", "text_de", "text_en", "published"];
      var blank = news ? { day: today, area: "website", change_type: "", title_de: "", title_en: null, text_de: "", text_en: null, status: "draft", sort: 0, version: 0 } : { sort: null, status: "idee", progress: 0, href: "", icon: "about", title_de: "", title_en: null, text_de: "", text_en: null, published: 0, version: 0 };
      var pick = function (o) { var p = {}; FIELDS.forEach(function (f) { p[f] = f === "change_type" ? o[f] || "" : o[f] == null || o[f] === "" && /_en$/.test(f) ? null : o[f]; }); return p; };
      var same = function (a, b) { var x = pick(a), y = pick(b); return FIELDS.every(function (f) { return x[f] === y[f]; }); };
      frame(k, bar({ back: news ? T("Neuigkeiten", "What's new") : T("Projekte", "Projects"), primary: "…", pv: !news || !isNew, pvHidden: !news, extra: news ? '<button type="button" class="xpbtn" data-withdraw hidden>' + T("Zurückziehen", "Withdraw") + "</button>" : "" }) + '<div class="admin-scroll">' + tabs() + '<div class="admin-f">' +
        (news ? '<div class="admin-2">' + fl(T("Datum", "Date"), '<input class="admin-in" type="date" name="day">') + fl(T("Bereich", "Area"), choose("area", newsAreas)) + "</div>"
          + fl(T("Änderung", "Change"), choose("change_type", newsTypes))
          + fl(T("Titel", "Title"), '<input class="admin-in big" name="title" maxlength="80">') + fl(T("Text", "Text"), '<input class="admin-in" name="text" maxlength="300">', T("ein Satz", "one sentence"))
          : projectFields()) +
        (isNew ? "" : danger(news ? T("Nur dieser Eintrag.", "Only this entry.") : T("Nur die Karte; verlinkte Inhalte bleiben.", "Only the card; linked content stays."))) + "</div></div>");
      if (!news) $(".admin-bar").classList.add("admin-project-bar");
      const pg = $('[name="progress"]');
      function showProgress() {
      }
      var read = function () {   // form (language L) -> work
        var tt = $('[name="title"]').value, tx = $('[name="text"]').value;
        work["title_" + L] = tt; work["text_" + L] = tx;
        if (news) { work.day = $('[name="day"]').value; work.area = $('[name="area"]').value; work.change_type = $('[name="change_type"]').value; }
        else { work.status = segVal($('[data-seg="status"]')); work.progress = +$('[name="progress"]').value; work.href = $('[name="href"]').value.trim(); work.icon = segVal($('[data-seg="icon"]')); work.published = Number(segVal($('[data-seg="published"]'))); }
      };
      var show = function () {   // work -> form (language L) + bar
        $('[name="title"]').value = work["title_" + L] || ""; $('[name="text"]').value = work["text_" + L] || "";
        if (news) { $('[name="day"]').value = work.day; $('[name="area"]').value = work.area; $('[name="change_type"]').value = work.change_type || ""; }
        else {
          setSeg($('[data-seg="status"]'), work.status); setSeg($('[data-seg="published"]'), String(work.published));
          pg.value = work.progress; showProgress();
          $('[name="href"]').value = work.href || ""; setSeg($('[data-seg="icon"]'), work.icon);
          $("[data-pv]").hidden = !item.published;
        }
        $$("[data-lt]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lt === L)));
        $("[data-enmiss]").hidden = !!work.title_en;
        $("[data-pill]").innerHTML = news ? pill(item.status === "live" ? "live" : "draft") : projectVisibility(item.published);
        $("[data-primary]").textContent = news ? (item.status === "live" ? T("Aktualisieren", "Update") : T("Veröffentlichen", "Publish")) : isNew ? T("Anlegen", "Create") : T("Aktualisieren", "Update");
        var wd = $("[data-withdraw]"); if (wd) wd.hidden = item.status !== "live";
      };
      var dirty = function () { return !!item && !same(work, item); };
      var auto = function () { return news && item.status !== "live"; };   // only drafts autosave to D1
      var onInput = function () {
        if (!item) return;
        read(); store.set(pick(work)); $("[data-enmiss]").hidden = !!work.title_en;
        if (!dirty()) { saveState(isNew ? "dirty" : auto() ? "auto" : "saved", item.updated_at); return; }
        saveState("dirty");
        if (auto() && (!isNew || work.title_de)) { clearTimeout(t); t = setTimeout(function () { save(false); }, 1500); }
      };
      var busy = null, me = null;
      var alive = function () { return cur === me; };
      var buttons = function (on) { $$("[data-primary],[data-withdraw],[data-del]").forEach(function (b) { b.disabled = !on; }); };
      var save = function (manual, status) {   // serialised: a save while one runs waits, then sends the current version
        clearTimeout(t);
        var run = function () { busy = doSave(manual, status).then(function (ok) { busy = null; if (alive()) buttons(true); return ok; }, function () { busy = null; if (alive()) buttons(true); return false; }); return busy; };
        if (busy) return busy.then(function () { return alive() || !manual ? run() : false; });
        return run();
      };
      var doSave = function (manual, status) {
        if (alive()) { fieldErr(null); read(); buttons(false); }
        if (!isNew && !status && same(work, item)) { saveState(auto() ? "auto" : "saved", item.updated_at); return Promise.resolve(true); }
        var body = pick(work); if (status) body.status = status; if (body.sort == null) delete body.sort;
        var sent = pick(work);   // what went out; anything typed while the request runs stays in the form
        saveState("ing");
        var req = isNew ? call("POST", "/" + k, body) : call("PATCH", "/" + k + "/" + item.id, Object.assign(body, { version: item.version }));
        return req.then(function (r) {
          if (r.s === 200 || r.s === 201) {
            stale();
            if (!news && !r.j.unchanged && (item.published || r.j.item.published)) projectsChanged();
            if (news && !r.j.unchanged && (item.status === "live" || r.j.item.status === "live")) {
              document.dispatchEvent(new Event("nwebos:news-changed"));
            }
          }
          if (!alive()) {
            if (r.s !== 200 && r.s !== 201) return false;
            // After leaving, a newer unsaved edit may still need the local copy.
            if (same(store.get()?.data || {}, sent)) store.clear();
            item = r.j.item; isNew = false;
            return true;
          }
          if (r.s === 200 || r.s === 201) {
            read(); var now = pick(work); item = r.j.item; store.clear();
            // News actions set status on the server. A project's status is an editable field like its description.
            work = Object.assign({}, item);
            FIELDS.forEach(function (f) { if (f !== "sort" && !(news && f === "status") && now[f] !== sent[f]) work[f] = now[f]; });
            if (isNew) { isNew = false; idv = String(item.id); store = local(k + "." + idv); setAddr(k + "/" + item.id); }
            if (dirty()) store.set(pick(work));
            show(); saveState(dirty() ? "dirty" : auto() && !manual ? "auto" : "saved", item.updated_at); return true;
          }
          if (r.s === 409) { saveState("err"); banner(T("In einem anderen Tab geändert.", "Changed in another tab."), T("Neu laden", "Reload"), function () { store.clear(); editItem(k, idv); }); return false; }
          saveState("err"); if (r.s === 400) fieldErr(r.j.fields || []); else toast("err", T("Nicht gespeichert", "Not saved")); return false;
        });
      };
      var publish = function () {
        if (busy) return busy;   // a second click / Ctrl+Enter while saving does nothing
        if (!news) {
          var created = isNew;
          return save(true).then(function (ok) {
            if (!ok || !alive()) return;
            if (dirty()) return toast("info", T("Stand gespeichert", "Saved"), T("Weitere Änderungen sind noch offen.", "Newer changes are still unsaved."));
            toast("ok", created ? T("Angelegt", "Created") : T("Aktualisiert", "Updated"), item.published ? T("Das Projekt ist öffentlich.", "The project is public.") : T("Das Projekt ist als Entwurf gespeichert.", "The project is saved as a draft."));
          });
        }
        var wasLive = item.status === "live";
        return save(true, "live").then(function (ok) { if (ok) toast("ok", wasLive ? T("Aktualisiert", "Updated") : T("Veröffentlicht", "Published"), T("Der Eintrag ist jetzt in den Neuigkeiten und im RSS-Feed.", "The entry is now in What's new and the RSS feed.")); });
      };
      $$("input,textarea", $(".admin-f")).forEach(function (x) { x.addEventListener("input", onInput); });
      $$("select", $(".admin-f")).forEach(function (x) { x.addEventListener("change", onInput); });
      $$("[data-seg]").forEach(function (b) { wireSeg(b, onInput); });
      if (pg) pg.addEventListener("input", showProgress);
      $$("[data-lt]").forEach(function (b) { b.onclick = function () { read(); L = b.dataset.lt; show(); }; });
      $("[data-primary]").onclick = publish;
      var wd = $("[data-withdraw]"); if (wd) wd.onclick = function () { if (busy) return; save(true, "draft").then(function (ok) { if (ok) toast("ok", T("Zurückgezogen", "Withdrawn"), T("Der Eintrag ist offline, als Entwurf.", "The entry is offline, as a draft.")); }); };
      $("[data-back]").onclick = function () { open(k); };
      var pvb = $("[data-pv]"); if (pvb) pvb.onclick = function () {
        // a news entry previews in Chirp, filtered to its area (website/server open the Changelog tab)
        go((en ? "/en" : "") + (news ? "/chirp?area=" + encodeURIComponent(item.area || "website") : "/portfolio?project=" + item.id));
      };
      const del = $("[data-del]");
      if (del) del.onclick = function () {
        if (!busy) removeItem(k, item, { editor: me, resume: onInput });
      };
      me = cur = { dirty: dirty, save: function () { return save(true); }, publish: publish, back: function () { open(k); }, localOnly: true,
        stop: function () { clearTimeout(t); }, flush: function () { if (item && auto() && dirty() && (!isNew || work.title_de)) return save(false); } };
      var start = function (it) {
        item = it; work = Object.assign({}, it);
        var ld = store.get();
        show(); saveState(isNew ? "dirty" : auto() ? "auto" : "saved", item.updated_at);
        if (ld && ld.data && !same(Object.assign({}, item, ld.data), item)) banner(T("Ungespeicherte Änderungen von ", "Unsaved changes from ") + hm(ld.at) + ".", T("Wiederherstellen", "Restore"), function () { work = Object.assign({}, item, ld.data); show(); onInput(); var b = $(".admin-banner"); if (b) b.remove(); });
      };
      start(isNew ? blank : loaded.item);
    }

    var win = el.closest(".win"), tt = win && win.querySelector(".wt .tt");
    if (tt && !tt.querySelector(".ad-tag-adm")) tt.insertAdjacentHTML("beforeend", '<span class="ad-tag-adm">' + (owner ? T("INHABER", "OWNER") : "ADMIN") + "</span>");   /* mockup: the red tag in the title bar */
    var p0 = ((document.getElementById("app-admin") || {}).dataset || {}).path || "/admin";
    var first = p0.replace(/^\/admin\/?/, "");
    open(first);
    if (first) loadCounts(function () { var n = $(".admin-nav"); if (n && counts) { var act = $(".admin-nav [aria-current]"); n.outerHTML = nav(act ? (act.getAttribute("data-go") || "") : ""); } });   // the overview fetches its own
    // Register only once initialization succeeds. The shell can retry a
    // failed mount on this same element.
    el.addEventListener("click", navigate);
    document.addEventListener("keydown", keys, true);
    return { unmount: function () {
      closed = true;
      document.removeEventListener("nwebos:blog-changed", blogUpdated);
      el.removeEventListener("click", navigate);
      document.removeEventListener("keydown", keys, true);
      var c = cur; cur = null;
      if (c) { if (c.stop) c.stop(); if (c.flush) c.flush(); }
    } };
  }
  var live = null;
  window.NwebOS.register("admin", { mount: function (el, ctx) { live = mountAdmin(el, ctx); }, unmount: function () { if (live) live.unmount(); live = null; } });
})();

/* NwebOS blog editor window (admin only: the server checks every page and API call). Design: mockups/nwebos/apps
   "Editor". Loaded by the shell on the first open of the blog-edit window (docs/nwebos-modules.md). Same save rules
   as the #106 editor: autosave 1.5 s after the last change with the loaded updated_at as `base`, so a stale tab
   gets a 409 conflict instead of overwriting newer text; a status change only after everything is stored; the
   preview is the server's sanitised renderer (POST /api/blog/admin/render). */
(function () {
  "use strict";
  var API = "/api/blog/admin";
  var en = document.documentElement.lang === "en";
  var T = (de, english) => en ? english : de;
  // Preserve old labels until the author removes them. New topics are ordinary tags.
  var LEGACY = { bauen: "Devlogs", server: "Server", musik: T("Musik", "Music") };
  var ST = { draft: ["draft", T("Entwurf", "Draft")], published: ["pub", T("Veröffentlicht", "Published")], withdrawn: ["wd", T("Zurückgezogen", "Withdrawn")] };
  var TOOLS = [
    [T("**fett**", "**bold**"), T("Fett", "Bold"), "<b>B</b>"],
    [T("*kursiv*", "*italic*"), T("Kursiv", "Italic"), "<i>I</i>"],
    ["\n## " + T("Überschrift", "Heading") + "\n", T("Überschrift", "Heading"), "H2"],
    ["\n### " + T("Zwischenüberschrift", "Subheading") + "\n", T("Zwischenüberschrift", "Subheading"), "H3"],
    ["[Text](https://)", "Link", "Link"],
    [T("![Beschreibung](/content-assets/bild.png)", "![Description](/content-assets/image.png)"), T("Bild aus /content-assets/", "Image from /content-assets/"), T("Bild", "Image")],
    ["`code`", "Code", "&lt;/&gt;"], ["\n> " + T("Zitat", "Quote") + "\n", T("Zitat", "Quote"), "❝"],
    ["\n- " + T("Punkt", "Item") + "\n", T("Liste", "List"), T("• Liste", "• List")]
  ];
  var MAX_TAGS = 8;
  function call(method, path, body) {
    return fetch(API + path, { method: method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); });
  }
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var hm = function (d) { return d.toLocaleTimeString(en ? "en-GB" : "de-DE", { hour: "2-digit", minute: "2-digit" }); };
  var when = function (ms) { var d = new Date(ms), t = new Date(); return d.toDateString() === t.toDateString() ? T("heute ", "today ") + hm(d) : d.toLocaleDateString(en ? "en-GB" : "de-DE", { day: "2-digit", month: "short" }); };

  function markup() {
    const title = T("Titel", "Title"), summary = T("Kurzbeschreibung", "Summary");
    const filters = [["", T("Alle", "All")], ["draft", T("Entwürfe", "Drafts")], ["published", ST.published[1]], ["withdrawn", ST.withdrawn[1]]];
    return `<div class="ed" data-pane-ed="l">
      <div class="edtop">
        <nav class="tabs" aria-label="Editor">
          <button type="button" data-ep="w" class="on" aria-pressed="true" hidden>${T("Schreiben","Write")}</button>
          <button type="button" data-ep="l" aria-pressed="false">${T("Beiträge","Posts")} <em data-count>0</em></button>
        </nav>
        <span class="sp"></span><span class="as" data-as aria-live="polite"></span>
        <button type="button" class="xpbtn" data-plink disabled>${T("Vorschau-Link kopieren","Copy preview link")}</button>
        <button type="button" class="xpbtn go" data-publish disabled>${T("Veröffentlichen","Publish")}</button>
      </div>
      <p class="conflict" data-draft hidden>${T("Ungespeicherter Text vom","Unsaved draft from")} <b data-draft-at></b>.
        <button type="button" class="lnk" data-draft-restore>${T("Wiederherstellen","Restore")}</button>
        <button type="button" class="lnk" data-draft-drop>${T("Verwerfen","Discard")}</button>
      </p>
      <p class="conflict" data-conflict hidden>${T("Dieser Beitrag wurde in einem anderen Tab geändert.", "This post changed in another tab.")}
        <button type="button" class="lnk" data-reload>${T("Neu laden","Reload")}</button>
        <button type="button" class="lnk" data-keep>${T("Meine Fassung behalten","Keep my version")}</button>
      </p>
      <section class="edw" data-panel-ed="w">
        <p class="hint" data-empty>${T("Wähle unter „Beiträge“ einen Beitrag oder lege einen neuen an.", "Open Posts to edit a draft or write a new post.")}</p>
        <div data-form data-view="md" hidden>
          <div class="meta">
            <input class="ttl" name="title" aria-label="${title}" maxlength="140" placeholder="${title}">
            <label>${T("Adresse","Address")} <span class="slug"><span data-prefix>/blog/</span><input name="slug" aria-label="Slug" maxlength="80"></span></label>
            <span class="tagsin" data-tags>
              <input placeholder="${T("Thema + Enter", "Topic + Enter")}" aria-label="${T("Optionales Thema oder Tag", "Optional topic or tag")}" maxlength="30" data-tagin list="blog-suggestions">
              <datalist id="blog-suggestions"><option value="devlog"><option value="tech"><option value="${T("schreiben","writing")}"><option value="${T("privat","personal")}"></datalist>
            </span>
            <span class="seg" role="group" aria-label="${T("Sprache des Beitrags", "Post language")}">
              <button type="button" class="on" data-lang="de" aria-pressed="true">DE</button>
              <button type="button" data-lang="en" aria-pressed="false">EN <small>optional</small></button>
            </span>
            <span class="pill" data-pill></span>
            <button type="button" class="xpbtn mplink" data-plink disabled>${T("Vorschau-Link kopieren","Copy preview link")}</button>
            <label class="sum">${summary} <input name="summary" maxlength="300" aria-label="${summary}"></label>
          </div>
          <div class="tool">
            <span class="segm" role="group" aria-label="${T("Ansicht", "View")}">
              <button type="button" class="on" data-edv="md" aria-pressed="true">Text</button>
              <button type="button" data-edv="pv" aria-pressed="false">${T("Vorschau","Preview")}</button>
              <button type="button" data-edv="meta" aria-pressed="false">Details</button>
            </span>
            <button type="button" data-format aria-expanded="false">Format</button>
            <div class="edtools" role="group" aria-label="${T("Formatieren","Format")}">
              ${TOOLS.map((t, i) => `<button type="button" data-md-ins="${i}" aria-label="${esc(t[1])}" title="${esc(t[1])}">${t[2]}</button>`).join("")}
            </div>
            <span class="edpvlabel" aria-hidden="true">${T("Vorschau","Preview")}</span>
          </div>
          <div class="split" data-edview="md"><textarea class="md" name="body" aria-label="Markdown" spellcheck="true"></textarea><div class="pv post" data-pv aria-label="${T("Vorschau","Preview")}"></div></div>
          <div class="edbar" role="group" aria-label="${T("Status und Veröffentlichen","Status and publishing")}">
            <span class="pill" data-pill></span><button type="button" class="xpbtn" data-savenow aria-label="${T("Entwurf speichern","Save draft")}">${T("Speichern","Save")}</button>
            <button type="button" class="xpbtn go" data-publish disabled>${T("Veröffentlichen","Publish")}</button>
          </div>
          <p class="edfoot"><span data-wc></span><span><span class="edshortcut">Markdown · ${T("Strg+S speichert sofort", "Ctrl+S to save")}</span>
            <button type="button" class="lnk" data-status="draft" hidden>${T("Zurück zu Entwurf", "Revert to draft")}</button>
            <button type="button" class="lnk" data-status="withdrawn" hidden>${T("Zurückziehen","Withdraw")}</button>
            <button type="button" class="lnk" data-rotate>${T("Vorschau-Link ersetzen","Replace preview link")}</button>
          </span></p>
        </div>
      </section>
      <section class="edl" data-panel-ed="l" hidden>
        <div class="edlisttools"><p class="btns"><button type="button" class="xpbtn go" data-new>+ ${T("Neuer Beitrag","New post")}</button></p>
        <nav class="seg lfil" aria-label="Filter">${filters.map(([id,label], i) => `<button type="button" data-lf="${id}" ${i ? "" : 'class="on"'} aria-pressed="${!i}">${label} <em data-lc="${id}">0</em></button>`).join("")}</nav>
        <label class="bsearch lsearch"><input type="search" data-ls placeholder="${T("Titel oder Tag …", "Title or tag …")}" aria-label="${T("Beiträge nach Titel oder Tag suchen","Search by title or tag")}"></label></div>
        <table class="xtbl"><thead><tr><th>${title}</th><th>Status</th><th>${T("Themen","Topics")}</th><th>${T("Geändert","Updated")}</th><th></th></tr></thead><tbody data-rows></tbody></table>
        <p class="hint">${T("Entwürfe sieht nur, wer den Vorschau-Link hat.", "Only people with a preview link can read a draft.")}</p>
      </section>
    </div>`;
  }

  function mount(el, ctx) {
    el.innerHTML = markup();
    var $ = function (s) { return el.querySelector(s); }, $$ = function (s) { return [].slice.call(el.querySelectorAll(s)); };
    var sec = document.getElementById("app-blog-edit");
    var st = { id: null, base: null, post: null, lang: "de", tags: [], dirty: false, inflight: null, timer: 0, ptimer: 0, keep: null };
    var say = function (t) { $("[data-as]").textContent = t; };
    var field = function (n) { return el.querySelector("[name='" + n + "']"); };

    /* the address of this window follows the open post (/blog/admin/<id>), so a reload or a saved window comes back to it */
    function setAddress(id) {
      var p = "/blog/admin" + (id ? "/" + id : "");
      if (sec) sec.dataset.path = p;
      if (ctx.window.classList.contains("focus")) history.replaceState(history.state, "", (document.documentElement.lang === "en" ? "/en" : "") + p);
    }
    function pane(n) {
      $(".ed").dataset.paneEd = n;
      if (n === "l") $("[data-format]").setAttribute("aria-expanded", "false");
      $$("[data-ep]").forEach(function (b) {
        b.hidden = b.dataset.ep === "w" && !st.post;
        b.classList.toggle("on", b.dataset.ep === n);
        b.setAttribute("aria-pressed", String(b.dataset.ep === n));
      });
      $$("[data-panel-ed]").forEach(function (s) { s.hidden = s.dataset.panelEd !== n; });
    }
    function setView(view) {
      $("[data-format]").setAttribute("aria-expanded", "false");
      $$("[data-edv]").forEach(function (b) {
        b.classList.toggle("on", b.dataset.edv === view);
        b.setAttribute("aria-pressed", String(b.dataset.edv === view));
      });
      $("[data-form]").dataset.view = view;
      $("[data-edview]").dataset.edview = view === "pv" ? "pv" : "md";
    }
    function pill(status) {
      $(".ed").toggleAttribute("data-published", status === "published");
      // only the status changes that apply: a draft can be published, a published post withdrawn or taken back to draft
      $("[data-status='draft']").hidden = status === "draft"; $("[data-status='withdrawn']").hidden = status !== "published";
      var x = ST[status] || ST.draft;
      $$("[data-pill]").forEach(function (p) { p.className = "pill " + x[0]; p.textContent = x[1]; });
      $$("[data-publish]").forEach(function (b) { b.disabled = status === "published"; b.textContent = status === "published" ? T("Veröffentlicht ✓", "Published ✓") : T("Veröffentlichen", "Publish"); }); }
    function drawTags() {
      $$(".tagsin > span").forEach(function (n) { n.remove(); });
      var inp = $("[data-tagin]");
      if (LEGACY[st.post.category]) {
        var old = document.createElement("span"), clear = document.createElement("button");
        old.textContent = LEGACY[st.post.category] + " ";
        clear.type = "button"; clear.textContent = "×"; clear.setAttribute("aria-label", T("Thema entfernen", "Remove topic"));
        clear.onclick = function () { st.post.category = "notizen"; drawTags(); changed(); };
        old.append(clear); inp.before(old);
      }
      st.tags.forEach(function (t, i) { var s = document.createElement("span"); s.textContent = "#" + t + " "; var x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", T("Tag entfernen", "Remove tag")); x.dataset.untag = i; s.appendChild(x); inp.before(s); });
      inp.disabled = st.tags.length >= MAX_TAGS;
    }
    function wc() {
      var n = (field("body").value.match(/\S+/g) || []).filter(function (word) {
        return !/^([#*>-]+|\d+\.)$/.test(word);
      }).length;
      var count = n + (n === 1 ? T(" Wort", " word") : T(" Wörter", " words"));
      $("[data-wc]").textContent = count + (n ? " · " + Math.max(1, Math.round(n / 200)) + T(" Min. Lesezeit", " min read") : "");
    }
    /* the DE/EN switch shows that language's title, summary and text; both are kept in st.post until saved */
    function showLang() {
      var p = st.post || {};
      field("title").value = p["title_" + st.lang] || ""; field("summary").value = p["summary_" + st.lang] || ""; field("body").value = p["body_" + st.lang] || "";
      $("[data-prefix]").textContent = st.lang === "en" ? "/en/blog/" : "/blog/";
      $$("[data-lang]").forEach(function (b) { var on = b.dataset.lang === st.lang; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
      wc(); preview();
    }
    function collect() {
      var p = st.post; p["title_" + st.lang] = field("title").value; p["summary_" + st.lang] = field("summary").value; p["body_" + st.lang] = field("body").value;
      p.slug = field("slug").value.trim(); p.tags = st.tags.slice();
    }
    function payload() { var p = st.post; return { base: st.base, slug: p.slug, category: p.category, tags: p.tags, title_de: p.title_de || "", summary_de: p.summary_de || "", body_de: p.body_de || "", title_en: p.title_en || "", summary_en: p.summary_en || "", body_en: p.body_en || "" }; }
    function conflict(on) { $("[data-conflict]").hidden = !on; }
    // save() resolves true only when the text it sent is stored; a call during a save waits for it
    function save() {
      if (st.inflight) return st.inflight.then(function () { return save(); });
      if (!st.post) return Promise.resolve(true);
      if (st.base === null) return Promise.resolve(false);   // conflict: nothing is written from this tab
      if (!st.dirty) return Promise.resolve(true);
      st.dirty = false; say(T("Speichert …", "Saving …"));
      var body = payload(), id = st.id;
      st.inflight = call("PUT", "/posts/" + id, body).then(function (r) {
        st.inflight = null;
        if (id !== st.id) return r.s === 200;   // another post was opened meanwhile: this answer must not touch it (Gatekeeper #119)
        if (r.s === 200) { st.base = r.j.updated_at; dropDraft(id); say(T("✓ Automatisch gespeichert · ", "✓ Autosaved · ") + hm(new Date())); if (st.dirty) schedule(); return true; }
        if (r.s === 409 && r.j.error === "conflict") { st.base = null; st.keep = body; conflict(true); say(T("Nicht gespeichert: Konflikt", "Conflicting edits")); return false; }
        st.dirty = true; say(T("Nicht gespeichert: ", "Unable to save · ") + (r.j.error || r.s)); return false;
      }, function () { st.inflight = null; if (id === st.id) { st.dirty = true; say(T("Nicht gespeichert (offline?)", "Could not save. Check your connection.")); } return false; });
      return st.inflight;
    }
    /* unsent text (closed window, failed save, conflict) survives in ctx.store with the base it was written on, so a
       restore can't overwrite newer text silently: the server answers 409 and only "meine Fassung behalten" writes it */
    var DKEY = function (id) { return "draft:" + id; };
    function keepDraft() {
      if (!st.post || !(st.dirty || st.base === null || st.keep)) return;
      collect(); var p = payload(); p.base = st.base !== null ? st.base : (st.keep && st.keep.base);   // current text, on the base it was written on
      try { ctx.store.set(DKEY(st.id), JSON.stringify({ at: Date.now(), body: p })); } catch (e) {}
    }
    function dropDraft(id) { try { ctx.store.set(DKEY(id), null); } catch (e) {} $("[data-draft]").hidden = true; }
    function readDraft(id) { try { return JSON.parse(ctx.store.get(DKEY(id)) || "null"); } catch (e) { return null; } }
    function leave() {
      return flush().then(function (ok) { if (!ok) { keepDraft(); say(T("Erst speichern: der Text ist noch nicht gespeichert (Konflikt oder offline).", "Resolve the conflict or reconnect to save your changes.")); } return ok; });
    }
    function flush() { clearTimeout(st.timer); return save().then(function (ok) { return ok && (st.dirty || st.inflight) ? flush() : ok; }); }
    function schedule() { clearTimeout(st.timer); st.timer = setTimeout(save, 1500); }
    function changed() { if (!st.post) return; collect(); st.dirty = true; say(T("Ungespeichert …", "Unsaved …")); schedule(); }
    function preview() {
      clearTimeout(st.ptimer);
      st.ptimer = setTimeout(function () {
        call("POST", "/render", { md: field("body").value }).then(function (r) { if (r.s === 200) $("[data-pv]").innerHTML = r.j.html; });   /* sanitised server-side (src/markdown.js) */
      }, 400);
    }
    var alive = function () { return el.isConnected && !!el.querySelector(".ed"); };
    function load(id) {
      say(T("Lädt …", "Loading …"));
      return call("GET", "/posts/" + id).then(function (r) {
        if (!alive()) return;
        if (r.s !== 200) { say(T("Fehler: ", "Error · ") + (r.j.error || r.s)); return; }
        st.id = id; st.post = r.j; st.base = r.j.updated_at; st.tags = (r.j.tags || []).slice(); st.lang = en && r.j.title_en ? "en" : "de"; st.dirty = false; st.keep = null; conflict(false);
        field("slug").value = r.j.slug || ""; drawTags(); pill(r.j.status); showLang();
        $("[data-form]").hidden = false; $("[data-empty]").hidden = true; $$("[data-plink]").forEach(function (b) { b.disabled = false; });
        say(T("✓ Gespeichert · ", "✓ Saved · ") + when(r.j.updated_at)); setAddress(id); setView("md"); pane("w");
        $("[data-draft]").hidden = true;
        var d = readDraft(id); if (d && d.body) { $("[data-draft-at]").textContent = when(d.at); $("[data-draft]").hidden = false; }
      });
    }
    function list() {
      return call("GET", "/posts").then(function (r) {
        if (!alive()) return;
        if (r.s !== 200) { say(T("Fehler: ", "Error · ") + (r.j.error || r.s)); return; }
        st.posts = r.j.posts; $("[data-count]").textContent = r.j.posts.length; drawRows();
      });
    }
    /* Beiträge: filter by status, search title or tag, per row the status action that applies (feat-blog-editor) */
    function drawRows() {
      var on = $(".lfil .on"), f = on ? on.dataset.lf : "", q = ($("[data-ls]").value || "").trim().toLowerCase(), posts = st.posts || [];
      $(".lfil").hidden = !posts.length;
      $(".lsearch").hidden = !posts.length;
      $$("[data-lc]").forEach(function (e) { var k = e.dataset.lc; e.textContent = posts.filter(function (p) { return !k || p.status === k; }).length; });
      var tb = $("[data-rows]"); tb.replaceChildren();
      posts.filter(function (p) { return (!f || p.status === f) && (!q || ((p.title_de || "") + " " + (p.title_en || "") + " " + (p.tags || []).join(" ") + " " + p.slug).toLowerCase().indexOf(q) >= 0); }).forEach(function (p) {
          var x = ST[p.status] || ST.draft, tr = document.createElement("tr");
          tr.innerHTML = "<td><b></b></td><td><span class=\"pill " + x[0] + "\">" + x[1] + "</span></td><td>" + esc([LEGACY[p.category], ...(p.tags || [])].filter(Boolean).join(", ") || "—") + "</td><td>" + esc(when(p.updated_at)) + '</td><td class="acts"><button type="button" class="xpbtn" data-edit="' + esc(p.id) + '">' + T("Bearbeiten", "Edit") + '</button>' + (p.status === "published" ? '<button type="button" class="xpbtn" data-row-status="withdrawn" data-id="' + esc(p.id) + '" data-base="' + esc(p.updated_at) + '">' + T("Zurückziehen", "Withdraw") + '</button>' : p.status === "withdrawn" ? '<button type="button" class="xpbtn" data-row-status="published" data-id="' + esc(p.id) + '" data-base="' + esc(p.updated_at) + '">' + T("Veröffentlichen", "Publish") + '</button>' : "") + '</td>';
          tr.querySelector("b").textContent = (en && p.title_en) || p.title_de || T("(ohne Titel)", "(untitled)");
          tb.appendChild(tr);
        });
      if (!tb.children.length) { var e = document.createElement("tr"); e.innerHTML = '<td colspan="5" class="hint">' + (posts.length ? T("Keine passenden Beiträge.", "No posts found.") : T("Noch keine Beiträge. Erstelle deinen ersten Entwurf.", "Create your first draft with New post.")) + '</td>'; tb.appendChild(e); }
    }
    function setStatus(status) {
      var btns = $$("[data-publish], [data-status]"); btns.forEach(function (b) { b.disabled = true; });
      var done = function () { btns.forEach(function (b) { b.disabled = b.hasAttribute("data-publish") && st.post.status === "published"; }); };
      return flush().then(function (ok) {
        if (!ok) { say(T("Status nicht geändert: erst muss alles gespeichert sein.", "Save all changes first.")); return; }
        return call("POST", "/posts/" + st.id + "/status", { status: status, base: st.base }).then(function (r) {
          if (r.s === 200) { st.base = r.j.updated_at; st.post.status = r.j.status; pill(r.j.status); say("Status: " + (ST[r.j.status] || ST.draft)[1]); list(); }
          else if (r.s === 409) { st.base = null; conflict(true); say(T("Status nicht geändert: Konflikt", "Conflicting edits. Status unchanged.")); }
          else say(T("Status nicht geändert: ", "Status unchanged · ") + (r.j.error || r.s));
        });
      }).catch(function () { say(T("Status nicht geändert (offline?)", "Check your connection. Status unchanged.")); }).then(done, done);
    }

    function format(index) {
      var ta = field("body"), start = ta.selectionStart, end = ta.selectionEnd;
      var picked = ta.value.slice(start, end), replacement = TOOLS[index][0];
      // Never discard an author's selection when applying a Markdown tool.
      if (picked) {
        switch (index) {
          case 0: replacement = "**" + picked + "**"; break;
          case 1: replacement = "*" + picked + "*"; break;
          case 2: case 3: replacement = (index === 2 ? "## " : "### ") + picked; break;
          case 4: replacement = "[" + picked + "](https://)"; break;
          case 5: replacement = "![" + picked + "]" + replacement.slice(replacement.indexOf("(")); break;
          case 6: replacement = "`" + picked + "`"; break;
          case 7: case 8: replacement = picked.replace(/^/gm, index === 7 ? "> " : "- "); break;
        }
        if ([2,3,7,8].includes(index)) {
          if (start && ta.value[start-1] !== "\n") replacement = "\n" + replacement;
          if (end < ta.value.length && ta.value[end] !== "\n") replacement += "\n";
        }
      }
      ta.setRangeText(replacement, start, end, "end");
      if (index === 4) {
        var url = start + replacement.lastIndexOf("https://");
        ta.setSelectionRange(url, url + 8);
      }
      $("[data-format]").setAttribute("aria-expanded", "false");
      ta.focus(); wc(); changed(); preview();
    }

    el.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || !el.contains(b)) return;
      if (b.dataset.lf != null) { $$(".lfil button").forEach(function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); }); drawRows(); return; }
      if (b.dataset.rowStatus) {   // the open post goes through setStatus (flush + base); another one uses its list base
        if (b.dataset.id === st.id) { setStatus(b.dataset.rowStatus); return; }
        b.disabled = true;
        call("POST", "/posts/" + b.dataset.id + "/status", { status: b.dataset.rowStatus, base: +b.dataset.base }).then(function (r) {
          b.disabled = false;
          if (r.s === 200) { say("Status: " + (ST[r.j.status] || ST.draft)[1]); list(); }
          else { say(r.s === 409 ? T("Status nicht geändert: der Beitrag wurde inzwischen geändert, Liste neu geladen.", "Post changed. Reloaded the list.") : T("Status nicht geändert – nochmal versuchen.", "Could not change status. Try again.")); if (r.s === 409) list(); }
        }, function () { b.disabled = false; say(T("Status nicht geändert (offline?)", "Check your connection. Status unchanged.")); });
        return;
      }
      if (b.hasAttribute("data-savenow")) { flush().then(function (ok) { say(ok ? T("✓ Gespeichert · ", "✓ Saved · ") + hm(new Date()) : T("Nicht gespeichert (Konflikt oder offline)", "Unsaved. Check your connection or resolve the conflict.")); }); return; }
      if (b.dataset.ep) { pane(b.dataset.ep); if (b.dataset.ep === "l") list(); return; }
      if (b.dataset.edit) { if (b.dataset.edit === st.id) { pane("w"); return; } leave().then(function (ok) { if (ok) load(b.dataset.edit); }); return; }
      if (b.hasAttribute("data-new")) {
        b.disabled = true;   // re-enabled on failure: the same button is the retry
        leave().then(function (ok) { if (!ok) { b.disabled = false; return; } return call("POST", "/posts", { title_de: "" }).then(function (r) { b.disabled = false; if (r.s === 201) { load(r.j.id); list(); } else say(T("Neuer Beitrag nicht angelegt – nochmal versuchen", "Could not create post. Try again") + (r.s === 401 || r.s === 403 ? T(" (bitte neu anmelden)", " (sign in again)") : "") + "."); }, function () { b.disabled = false; say(T("Neuer Beitrag nicht angelegt (offline?)", "Could not create post. Check your connection.")); }); });
        return;
      }
      if (b.dataset.lang) { if (st.post) { collect(); st.lang = b.dataset.lang; showLang(); } return; }
      if (b.dataset.untag != null) { st.tags.splice(+b.dataset.untag, 1); drawTags(); changed(); return; }
      if (b.hasAttribute("data-format")) {
        // WebKit can leave the keyboard focus on the desktop after a tap.
        // Keep Escape here so it collapses the tools before closing the window.
        b.focus({ preventScroll: true });
        b.setAttribute("aria-expanded", String(b.getAttribute("aria-expanded") !== "true"));
        return;
      }
      if (b.dataset.mdIns != null) { format(+b.dataset.mdIns); return; }
      if (b.dataset.edv) { setView(b.dataset.edv); return; }
      if (b.hasAttribute("data-plink")) {
        var url = location.origin + (st.lang === "en" ? "/en/blog/" : "/blog/") + encodeURIComponent(st.post.slug) + "?preview=" + encodeURIComponent(st.post.preview_token || "");
        var original = b.textContent;
        flush().then(async function (ok) {
          if (!ok) return;
          try {
            await navigator.clipboard.writeText(url);
            b.textContent = T("Kopiert ✓", "Copied ✓");
            setTimeout(function () { b.textContent = original; }, 1400);
          } catch { window.prompt(T("Vorschau-Link kopieren", "Copy preview link"), url); }
        });
        return;
      }
      if (b.hasAttribute("data-publish")) { setStatus("published"); return; }
      if (b.dataset.status) { setStatus(b.dataset.status); return; }
      if (b.hasAttribute("data-rotate")) { call("POST", "/posts/" + st.id + "/preview-token", {}).then(function (r) { if (r.s === 200) { st.post.preview_token = r.j.preview_token; say(T("Neuer Vorschau-Link, der alte gilt nicht mehr.", "Preview link replaced. The old link has expired.")); } }); return; }
      if (b.hasAttribute("data-reload")) { load(st.id); return; }
      if (b.hasAttribute("data-draft-drop")) { dropDraft(st.id); return; }
      if (b.hasAttribute("data-draft-restore")) {
        var d = readDraft(st.id); if (!d || !d.body) return;
        ["slug", "category", "tags", "title_de", "summary_de", "body_de", "title_en", "summary_en", "body_en"].forEach(function (n) { if (d.body[n] !== undefined) st.post[n] = d.body[n]; });
        st.tags = (d.body.tags || []).slice(); field("slug").value = st.post.slug || ""; drawTags(); showLang();
        $("[data-draft]").hidden = true; st.base = d.body.base; st.dirty = true; save();   // the old base: if the post changed since, 409 and the banner decide
        return;
      }
      // keep my version: take the newer base, then write my text over it (an explicit choice, never automatic)
      if (b.hasAttribute("data-keep")) {
        var mine = st.keep; call("GET", "/posts/" + st.id).then(function (r) { if (r.s !== 200) return; st.base = r.j.updated_at; st.dirty = true; conflict(false); if (mine) mine.base = st.base; save(); });
      }
    });
    el.addEventListener("input", function (e) {
      if (e.target.matches("[data-ls]")) { drawRows(); return; }
      if (e.target.matches("[data-tagin]")) return;
      if (e.target.name === "body") { wc(); preview(); }
      if (e.target.name) changed();
    });
    el.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && $("[data-format]").getAttribute("aria-expanded") === "true") {
        e.preventDefault(); e.stopPropagation();
        $("[data-format]").setAttribute("aria-expanded", "false");
        $("[data-format]").focus(); return;
      }
      if (e.target === field("body") && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        var shortcut = { b: 0, i: 1 }[e.key.toLowerCase()];
        if (shortcut != null) { e.preventDefault(); format(shortcut); return; }
      }
      if (e.target.matches("[data-tagin]") && e.key === "Enter") {
        e.preventDefault(); var v = e.target.value.trim().replace(/^#/, "").toLowerCase();
        if (/[<>"'&,]/.test(v)) { say(T("Ungültiges Zeichen im Thema.", "Invalid character in topic.")); return; }
        if (v && st.tags.indexOf(v) < 0 && st.tags.length < MAX_TAGS) { st.tags.push(v); drawTags(); changed(); }
        e.target.value = ""; return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); flush(); }
    });
    st.onunload = function (e) { if (st.dirty || st.inflight || st.base === null) { keepDraft(); save(); e.preventDefault(); } };
    window.addEventListener("beforeunload", st.onunload);
    st.save = save; st.keepDraft = keepDraft; el._ed = st;

    var m = sec && /\/blog\/admin\/([0-9a-f-]{36})$/.exec(sec.dataset.path || "");
    list().then(function () { if (m) load(m[1]); else pane("l"); });
  }
  function unmount(el) {
    var st = el._ed; if (!st) return;
    clearTimeout(st.timer); clearTimeout(st.ptimer);
    if (st.dirty || st.base === null) { st.keepDraft(); st.save(); }   // closing: try to send it; whatever isn't stored stays as a draft for the next open
    window.removeEventListener("beforeunload", st.onunload);
  }
  NwebOS.register("blog-edit", { mount: mount, unmount: unmount });
})();

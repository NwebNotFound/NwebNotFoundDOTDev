/* NwebOS blog editor window (admin only: the server checks every page and API call). Design: mockups/nwebos/apps
   "Editor". Loaded by the shell on the first open of the blog-edit window (docs/nwebos-modules.md). Same save rules
   as the #106 editor: autosave 1.5 s after the last change with the loaded updated_at as `base`, so a stale tab
   gets a 409 conflict instead of overwriting newer text; a status change only after everything is stored; the
   preview is the server's sanitised renderer (POST /api/blog/admin/render). */
(function () {
  "use strict";
  var API = "/api/blog/admin";
  const stamp = new URL(document.currentScript.src).search;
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

  // Other windows refresh their own public data. Never forward a post or preview URL.
  function blogChanged() {
    document.dispatchEvent(new Event("nwebos:blog-changed"));
  }
  function markup() {
    const title = T("Titel", "Title"), summary = T("Kurzbeschreibung", "Summary");
    const find = T("Suchen und ersetzen", "Find and replace"), matchCase = T("Groß- und Kleinschreibung beachten","Match case");
    const previous = T("Voriger Treffer", "Previous match"), next = T("Nächster Treffer", "Next match");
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
          <p class="edlive" role="note">${T("Live · Änderungen werden automatisch veröffentlicht.","Live · Autosave updates the public post.")}</p>
          <div class="meta">
            <input class="ttl" name="title" aria-label="${title}" maxlength="140" placeholder="${title}">
            <label>${T("Adresse","Address")} <span class="slug"><span data-prefix>/blog/</span><input name="slug" aria-label="Slug" maxlength="80"></span></label>
            <span class="tagsin" data-tags>
              <input placeholder="${T("Thema + Enter", "Topic + Enter")}" aria-label="${T("Optionales Thema oder Tag", "Optional topic or tag")}" maxlength="32" data-tagin list="blog-suggestions">
              <datalist id="blog-suggestions"><option value="devlog"><option value="tech"><option value="${T("schreiben","writing")}"><option value="${T("privat","personal")}"></datalist>
            </span>
            <span class="seg" role="group" aria-label="${T("Sprache des Beitrags", "Post language")}">
              <button type="button" class="on" data-lang="de" aria-pressed="true">DE</button>
              <button type="button" data-lang="en" aria-pressed="false">EN <small>optional</small></button>
            </span>
            <span class="pill" data-pill></span>
            <button type="button" class="xpbtn mplink" data-plink disabled>${T("Vorschau-Link kopieren","Copy preview link")}</button>
            <label class="sum">${summary} <input name="summary" maxlength="400" aria-label="${summary}"></label>
            <div data-ed-cover></div>
          </div>
          <div class="tool">
            <span class="segm" role="group" aria-label="${T("Ansicht", "View")}">
              <button type="button" class="on" data-edv="md" aria-pressed="true">Text</button>
              <button type="button" data-edv="pv" aria-pressed="false">${T("Vorschau","Preview")}</button>
              <button type="button" data-edv="meta" aria-pressed="false">Details</button>
            </span>
            <button type="button" class="edfind-btn" data-find aria-expanded="false" aria-label="${find}" aria-keyshortcuts="Control+f Meta+f" title="${find} (${T("Strg","Ctrl")}+F)">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges">
                <path fill="currentColor" d="M4 1h5v1h2v2h1v5h-1v1h1v1h2v2h1v2h-3v-1h-1v-2h-1v-1H9v1H4v-1H2V9H1V4h1V2h2z"/>
                <path fill="#5a8bd0" d="M4 3h5v1h1v5H9v1H4V9H3V4h1z"/><path fill="#d0edff" d="M4 4h4v1H6v1H5v2H4z"/>
              </svg><span>${T("Suchen","Find")}</span>
            </button>
            <button type="button" data-format aria-expanded="false">Format</button>
            <div class="edtools" role="group" aria-label="${T("Formatieren","Format")}">
              ${TOOLS.map((t, i) => `<button type="button" data-md-ins="${i}" aria-label="${esc(t[1])}" title="${esc(t[1])}">${t[2]}</button>`).join("")}
            </div>
            <span class="edpvlabel" aria-hidden="true">${T("Vorschau","Preview")}</span>
            <button type="button" data-wide>${T("Große Vorschau","Full preview")}</button>
          </div>
          <div class="edfind" data-find-pane role="search" aria-label="${find}" hidden>
            <div class="edquery">
              <input data-query type="text" placeholder="${T("Im Text suchen","Find in text")}" aria-label="${T("Im Text suchen","Find in text")}" spellcheck="false" autocomplete="off">
              <button type="button" class="xpbtn" data-prev aria-label="${previous}" title="${previous} (⇧ Enter)" disabled>↑</button>
              <button type="button" class="xpbtn" data-next aria-label="${next}" title="${next} (Enter)" disabled>↓</button>
              <button type="button" class="xpbtn" data-case aria-pressed="false" title="${matchCase}" aria-label="${matchCase}">Aa</button>
            </div>
            <div class="edreplace">
              <input data-sub type="text" placeholder="${T("Ersetzen durch","Replace with")}" aria-label="${T("Ersetzen durch","Replace with")}" spellcheck="false" autocomplete="off">
              <button type="button" class="xpbtn" data-replace disabled>${T("Ersetzen","Replace")}</button>
              <button type="button" class="xpbtn" data-replace-all disabled>${T("Alle ersetzen","Replace all")}</button>
            </div>
            <div class="edmatches">
              <span role="status" data-matches></span><span class="edcontext" data-context aria-hidden="true"></span>
              <button type="button" class="lnk" data-undo hidden>${T("Rückgängig","Undo")}</button>
            </div>
          </div>
          <div class="split" data-edview="md">
            <textarea class="md" name="body" aria-label="Markdown" spellcheck="true"></textarea>
            <div class="pv post" data-pv tabindex="0" role="region" aria-label="${T("Vorschau","Preview")}">
              <div class="edreading"><h1 data-reading-title></h1><img data-reading-cover alt="" hidden><p data-reading-summary></p></div>
              <div data-rendered></div>
            </div>
          </div>
          <div class="edbar" role="group" aria-label="${T("Status und Veröffentlichen","Status and publishing")}">
            <span class="pill" data-pill></span><button type="button" class="xpbtn" data-savenow aria-label="${T("Entwurf speichern","Save draft")}">${T("Speichern","Save")}</button>
            <button type="button" class="xpbtn go" data-publish disabled>${T("Veröffentlichen","Publish")}</button>
          </div>
          <p class="edfoot"><span data-wc></span><span><button type="button" class="lnk" hidden data-copy-md title="${T("Diese Sprachfassung als Markdown-Datei speichern", "Download this language as Markdown")}">${T("Kopie als .md", "Save .md copy")}</button>
            <button type="button" class="lnk" data-status="draft" hidden>${T("Zurück zu Entwurf", "Revert to draft")}</button>
            <button type="button" class="lnk" data-status="withdrawn" hidden>${T("Zurückziehen","Withdraw")}</button>
            <button type="button" class="lnk" data-rotate>${T("Vorschau-Link ersetzen","Replace preview link")}</button>
            <button type="button" class="lnk danger" data-delete-post>${T("Löschen…","Delete…")}</button>
          </span></p>
        </div>
      </section>
      <section class="edl" data-panel-ed="l" hidden>
        <div class="edlisttools"><p class="btns"><button type="button" class="xpbtn go" data-import-blog title="${T("Eine oder mehrere Dateien auswählen oder hier ablegen", "Choose one or more files or drop them here")}">${T("Dateien hochladen…","Upload files…")}</button>
          <button type="button" class="xpbtn" data-new>+ ${T("Neuer Beitrag","New post")}</button></p>
        <nav class="seg lfil" aria-label="Filter">${filters.map(([id,label], i) => `<button type="button" data-lf="${id}" ${i ? "" : 'class="on"'} aria-pressed="${!i}">${label} <em data-lc="${id}">0</em></button>`).join("")}</nav>
        <label class="bsearch lsearch"><input type="search" data-ls placeholder="${T("Titel oder Tag …", "Title or tag …")}" aria-label="${T("Beiträge nach Titel oder Tag suchen","Search by title or tag")}"></label>
        <select data-order aria-label="${T("Beiträge sortieren","Sort posts")}">
          <option value="recent">${T("Zuletzt geändert","Last updated")}</option>
          <option value="old">${T("Älteste zuerst","Oldest edits")}</option>
          <option value="az">${title} A–Z</option><option value="za">${title} Z–A</option>
        </select></div>
        <table class="xtbl"><thead><tr><th>${title}</th><th>Status</th><th>${T("Themen","Topics")}</th><th>${T("Geändert","Updated")}</th><th></th></tr></thead><tbody data-rows></tbody></table>
        <p class="hint">${T("Zieh eine Markdown-Datei hierher. Nur wer den Vorschau-Link hat, kann einen Entwurf lesen.", "Drop a Markdown file here. Only people with a preview link can read a draft.")}</p>
      </section>
    </div>`;
  }

  // insertText preserves the browser's textarea undo history. Use the standard
  // range API if a browser declines the command. Finder also keeps one explicit
  // Undo on touch, scoped to this body and invalidated by the very next edit.
  function insertText(ta, start, end, text) {
    var before = ta.value, expected = before.slice(0, start) + text + before.slice(end);
    ta.focus({ preventScroll:true }); ta.setSelectionRange(start, end);
    if (expected === before) return false;
    try {
      if (document.activeElement === ta && document.execCommand) {
        document.execCommand(text ? "insertText" : "delete", false, text);
        if (ta.value === expected) return true;
      }
    } catch {}
    if (ta.value === before) ta.setRangeText(text, start, end, "end");
    else ta.value = expected;
    ta.dispatchEvent(new Event("input", { bubbles:true }));
    return false;
  }

  function findTools($) {
    var ta = $("[name=body]"), panel = $("[data-find-pane]"), toggle = $("[data-find]");
    var query = $("[data-query]"), sub = $("[data-sub]"), exact = $("[data-case]");
    var result = $("[data-matches]"), context = $("[data-context]"), undo = $("[data-undo]");
    var prev = $("[data-prev]"), next = $("[data-next]"), one = $("[data-replace]"), all = $("[data-replace-all]");
    var hits = [], index = -1, last = null;

    // Calculate wrapped-line positions from the actual writing font and width.
    // The mirror is never inserted into the preview or sent to the server.
    function reveal(from, to) {
      ta.setSelectionRange(from, to);
      if (ta.scrollHeight <= ta.clientHeight) return;
      var mirror = document.createElement("div"), style = getComputedStyle(ta);
      mirror.className = "edmeasure";
      mirror.style.font = style.font;
      mirror.style.lineHeight = style.lineHeight;
      mirror.style.width = ta.clientWidth + "px";
      mirror.style.padding = style.padding;
      mirror.textContent = ta.value.slice(0, from) + "x";
      ta.after(mirror);
      ta.scrollTop = mirror.offsetHeight - ta.clientHeight / 2;
      mirror.remove();
    }
    function show(select, message) {
      var at = hits[index], count = hits.length, len = query.value.length;
      prev.disabled = next.disabled = one.disabled = all.disabled = !count;
      context.replaceChildren();
      var label = !len ? "" : count ? (index + 1) + " " + T("von","of") + " " + count : T("Keine Treffer","No matches");
      result.textContent = [message, label].filter(Boolean).join(" · ");
      if (!count) return;
      // Input focus hides a native textarea selection in some browsers.
      var mark = document.createElement("mark");
      mark.textContent = ta.value.slice(at, at + len);
      var lead = panel.clientWidth < 450 ? 10 : 24;
      context.append((at > lead ? "…" : "") + ta.value.slice(Math.max(0, at - lead), at), mark, ta.value.slice(at + len, at + len + 32));
      if (select) reveal(at, at + len);
    }
    function scan(start, select, message) {
      hits = [];
      if (query.value) {
        // Only a quoted literal enters the pattern. All matching is local.
        var flags = exact.getAttribute("aria-pressed") === "true" ? "gu" : "giu";
        var re = new RegExp(query.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);
        for (var match of ta.value.matchAll(re)) hits.push(match.index);
      }
      index = Math.max(0, hits.findIndex(function (at) { return at >= start; }));
      show(select, message);
    }
    function step(direction) {
      if (!hits.length) return;
      index = (index + direction + hits.length) % hits.length;
      if (document.activeElement !== query) ta.focus({ preventScroll:true });
      show(true);
    }
    function forget() { last = null; undo.hidden = true; }
    function replace(every) {
      if (!hits.length) return;
      var before = ta.value, value = sub.value, at = hits[index], length = query.value.length;
      var start = every ? 0 : at, end = every ? before.length : at + length, replacement = value;
      // Never pass user text as a replacement template. $&, $1 and \ stay literal.
      if (every) {
        var offset = 0, chunks = [];
        hits.forEach(function (pos) {
          chunks.push(before.slice(offset, pos), value);
          offset = pos + length;
        });
        chunks.push(before.slice(offset));
        replacement = chunks.join("");
      }
      var count = every ? hits.length : 1;
      var native = insertText(ta, start, end, replacement);
      if (ta.value === before) { show(true, T("Unverändert","No change")); return; }
      last = { before:before, after:ta.value, at:at, length:length, native:native };
      undo.hidden = false;
      scan(every ? 0 : at + value.length, true, count + T(" ersetzt"," replaced"));
    }
    function revert() {
      if (!last || ta.value !== last.after) return;
      var edit = last;
      insertText(ta, 0, edit.after.length, edit.before);
      forget();
      reveal(edit.at, edit.at + edit.length);
      scan(edit.at, false, T("Rückgängig gemacht","Undone"));
    }
    function close() {
      panel.hidden = true; toggle.setAttribute("aria-expanded", "false");
    }
    function reset() {
      close(); forget();
      query.value = sub.value = ""; hits = [];
      result.replaceChildren(); context.replaceChildren();
    }
    function open() {
      var selected = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (selected && !selected.includes("\n")) query.value = selected;
      $("[data-format]").setAttribute("aria-expanded", "false");
      panel.hidden = false; toggle.setAttribute("aria-expanded", "true");
      query.focus(); query.select();
      scan(ta.selectionStart, true);
    }
    function exit() { close(); ta.focus({preventScroll:true}); }
    function key(e) {
      var cmd = (e.ctrlKey || e.metaKey) && !e.altKey, k = e.key.toLowerCase();
      if (cmd && k === "f" && !e.shiftKey && ta.offsetWidth) open();
      else if (cmd && k === "z" && !e.shiftKey && e.target === ta && last && !last.native) revert();
      else if (panel.hidden) return false;
      else if (k === "escape") exit();
      else if (k === "f3" || cmd && k === "g" || k === "enter" && e.target === query) step(e.shiftKey ? -1 : 1);
      else if (k === "enter" && e.target === sub) replace(false);
      else return false;
      e.preventDefault(); e.stopPropagation(); return true;
    }
    query.addEventListener("input", function () { scan(0, true); });
    exact.addEventListener("click", function () {
      exact.focus({preventScroll:true});
      exact.setAttribute("aria-pressed", String(exact.getAttribute("aria-pressed") !== "true"));
      scan(0, true);
    });
    prev.addEventListener("click", function () { step(-1); });
    next.addEventListener("click", function () { step(1); });
    one.addEventListener("click", function () { replace(false); });
    all.addEventListener("click", function () { replace(true); });
    undo.addEventListener("click", revert);
    ta.addEventListener("input", function () {
      forget();
      if (!panel.hidden) scan(ta.selectionStart, false);
    });
    return { close:close, reset:reset, key:key, toggle:function () { if (panel.hidden) open(); else exit(); } };
  }

  // Covers use the same revision as text and publication changes. Only the recompressed
  // image is ever sent. The source file, its camera data and the local preview stay here.
  const COVER_MAX = 384 * 1024;
  function dataURL(blob) {
    return new Promise((resolve, reject) => {
      const file = new FileReader();
      file.onload = () => resolve(file.result);
      file.onerror = () => reject(file.error);
      file.readAsDataURL(blob);
    });
  }
  async function prepareCover(file) {
    const bad = T("Bitte wähle ein JPEG-, PNG- oder WebP-Bild.", "Choose a JPEG, PNG or WebP picture.");
    if (!file || !file.size) throw new Error(bad);
    if (file.size > 32*1024*1024) throw new Error(T("Bitte wähle ein Bild unter 32 MiB.", "Choose a picture under 32 MiB."));
    const bytes = new Uint8Array(await file.slice(0,12).arrayBuffer());
    const magic = String.fromCharCode(...bytes);
    const mime = magic.startsWith("\xff\xd8\xff") ? "image/jpeg" :
      magic.startsWith("\x89PNG\r\n\x1a\n") ? "image/png" :
      magic.startsWith("RIFF") && magic.slice(8) === "WEBP" ? "image/webp" : null;
    if (!mime) throw new Error(bad);
    const img = new Image();
    const src = await dataURL(file.slice(0, file.size, mime));
    await new Promise((resolve,reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error(bad));
      img.src = src;
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error(bad);
    const canvas = document.createElement("canvas");
    let scale = Math.min(1, 1440/w, 960/h);
    for (let pass = 0; pass < 3; pass++, scale *= .78) {
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d", {alpha:false});
      ctx.fillStyle = "#fff";
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0,0,canvas.width,canvas.height);
      for (const q of [.89, .78, .65]) {
        const blob = await new Promise(done => canvas.toBlob(done, "image/jpeg", q));
        if (blob?.type === "image/jpeg" && blob.size <= COVER_MAX) {
          return {blob, width:canvas.width, height:canvas.height, src:await dataURL(blob)};
        }
      }
    }
    throw new Error(T("Das Bild ließ sich nicht verkleinern. Versuche ein kleineres Bild.", "Couldn’t resize this picture. Try a smaller one."));
  }

  function coverTools($, write) {
    const box = $("[data-ed-cover]");
    const title = T("Titelbild","Cover picture");
    const choose = T("Bild auswählen …","Choose picture…");
    const change = T("Anderes Bild …","Replace picture…");
    const remove = T("Entfernen","Remove");
    const cancel = T("Abbrechen","Cancel");
    box.innerHTML = `<button type="button" class="xpbtn" data-cover-open aria-haspopup="dialog">
      <img data-cover-thumb width="28" height="20" alt="" hidden>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" shape-rendering="crispEdges">
        <path fill="#405379" d="M0 1h16v14H0z"/><path fill="#fff" d="M1 2h14v12H1z"/><path fill="#8bd0ff" d="M2 3h12v10H2z"/>
        <path fill="#fff38a" d="M10 4h3v3h-3z"/><path fill="#36743d" d="M2 9h2V7h2v1h2v2h2v3H2z"/><path fill="#77ab43" d="M6 12h2v-2h3V9h3v4H6z"/>
      </svg>${T("Titelbild …","Cover…")}</button>
      <dialog data-cover-dialog aria-labelledby="picture-title">
        <div class="picture-title" id="picture-title">${title}</div>
        <div class="picture-body">
          <div class="picture-stage" data-cover-stage>
            <img data-cover-preview alt="" hidden>
            <span>${T("Bild hier ablegen oder auswählen","Drop a picture here or choose a file")}</span>
          </div>
          <div class="picture-actions">
            <input type="file" data-cover-file accept="image/jpeg,image/png,image/webp" hidden>
            <button type="button" class="xpbtn" data-cover-pick>${choose}</button>
            <span data-cover-info></span>
          </div>
          <label>${T("Bildbeschreibung (optional)","Alt text (optional)")}
            <input type="text" data-cover-alt maxlength="160" placeholder="${T("Was ist auf dem Bild zu sehen?", "What’s in the picture?")}">
          </label>
          <p data-cover-note></p>
          <p role="status" data-cover-msg></p>
          <div class="picture-actions">
            <button type="button" class="xpbtn" data-cover-remove hidden>${remove}</button>
            <span class="sp"></span>
            <button type="button" class="xpbtn" data-cover-cancel>${cancel}</button>
            <button type="button" class="xpbtn prim" data-cover-apply disabled>${T("Übernehmen","Apply")}</button>
            <button type="button" class="xpbtn" data-cover-confirm hidden>${T("Bild entfernen","Remove picture")}</button>
          </div>
        </div>
      </dialog>`;
    const dialog = $("[data-cover-dialog]"), file = $("[data-cover-file]"), alt = $("[data-cover-alt]");
    const preview = $("[data-cover-preview]"), pick = $("[data-cover-pick]"), apply = $("[data-cover-apply]");
    const del = $("[data-cover-remove]"), confirm = $("[data-cover-confirm]"), msg = $("[data-cover-msg]");
    const info = $("[data-cover-info]"), opener = $("[data-cover-open]"), note = $("[data-cover-note]");
    let saved = null, url = "", pending = null, busy = false, choosing = false, sequence = 0;
    function show(el, src, text = "") {
      el.hidden = !src;
      if (src) {
        if (el.getAttribute("src") !== src) el.src = src;
      } else el.removeAttribute("src");
      el.alt = text;
    }
    function sync(post, slug) {
      saved = post.cover || null;
      url = saved ? "/api/blog/cover/" + encodeURIComponent(slug) + "?v=" + encodeURIComponent(saved.key) : "";
      show($("[data-cover-thumb]"), url);
      show($("[data-reading-cover]"), url, saved?.alt || "");
      opener.querySelector("svg").style.display = url ? "none" : "";
      note.textContent = post.status === "published" ?
        T("Änderungen sind nach dem Speichern sofort öffentlich.", "Saving changes this picture on the public post.") :
        T("Bis zur Veröffentlichung ist das Bild nur hier und in der Vorschau sichtbar.", "Until you publish, only the editor and private preview show this picture.");
    }
    function controls(removing = !confirm.hidden) {
      apply.hidden = removing;
      confirm.hidden = !removing;
      del.hidden = !saved || removing;
      apply.disabled = busy || choosing || (!pending && (!saved || alt.value.trim() === saved.alt));
      confirm.disabled = del.disabled = busy || choosing;
      pick.disabled = alt.disabled = busy || choosing || removing;
      $("[data-cover-cancel]").disabled = busy;
    }
    function reset() {
      sequence++;
      pending = null; choosing = false; busy = false;
      file.value = ""; msg.textContent = "";
      alt.value = saved?.alt || "";
      show(preview, url, saved?.alt || "");
      info.textContent = saved ? saved.width + " × " + saved.height : "JPEG · PNG · WebP";
      pick.textContent = saved ? change : choose;
      controls(false);
    }
    async function select(source) {
      if (busy || !dialog.open || !source || !confirm.hidden) return;
      const current = ++sequence;
      choosing = true; controls();
      msg.textContent = T("Bild wird verkleinert …","Resizing picture…");
      try {
        const result = await prepareCover(source);
        if (sequence !== current) return;
        pending = result.blob;
        show(preview, result.src);
        alt.value = "";
        info.textContent = result.width + " × " + result.height + " · " + Math.ceil(pending.size/1024) + " KiB";
        pick.textContent = change;
        msg.textContent = "";
      } catch (e) {
        if (sequence === current) { reset(); msg.textContent = e.message; }
      } finally {
        if (sequence === current) { choosing = false; controls(); }
      }
    }
    async function savePicture(removing) {
      if (busy || choosing || !dialog.open) return;
      busy = true;
      controls();
      msg.textContent = T("Speichert …", "Saving…");
      try {
        const error = await write(removing, pending, alt.value.trim());
        if (error) msg.textContent = error;
        else dialog.close();
      } catch {
        msg.textContent = T("Nicht gespeichert. Prüfe deine Verbindung und versuche es erneut.", "Couldn’t save. Check the connection and try again.");
      } finally { busy = false; controls(); }
    }
    opener.onclick = () => { reset(); dialog.showModal(); pick.focus(); };
    pick.onclick = () => file.click();
    file.onchange = () => { const source = file.files[0]; file.value = ""; select(source); };
    alt.oninput = () => { preview.alt = alt.value; controls(); };
    dialog.ondragover = e => { e.preventDefault(); };
    dialog.ondrop = e => { e.preventDefault(); select(e.dataTransfer?.files[0]); };
    dialog.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter" && e.target === alt) { e.preventDefault(); apply.click(); } };
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    dialog.onclose = () => { sequence++; pending = null; show(preview, ""); };
    $("[data-cover-cancel]").onclick = () => dialog.close();
    del.onclick = () => {
      controls(true);
      msg.textContent = T("Titelbild von diesem Beitrag entfernen?", "Remove the picture from this post?");
      confirm.focus();
    };
    confirm.onclick = () => savePicture(true);
    apply.onclick = () => savePicture(false);
    return {sync, source:() => url};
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
      if (!sec || !ctx.window.isConnected) return;
      sec.dataset.path = "/blog/admin" + (id ? "/" + id : "");
      document.dispatchEvent(new CustomEvent("nwebos:query", { detail: { key: ctx.key, replace: true } }));
    }
    var finder = findTools($);
    const cover = coverTools($, storeCover);
    let savedSlug = "";
    async function storeCover(removing, image, alt) {
      const id = st.id;
      const unsaved = T("Speichere zuerst den Beitrag. Prüfe, ob er in einem anderen Fenster geändert wurde.",
                        "Save the post first. Check for changes in another window.");
      if (!id || !await flush() || id !== st.id || !alive()) return unsaved;
      // The dialog keeps the editor inert during the write. A pending save, a status
      // change and a cover all use the same post version, even after a slug edit.
      const base = st.base;
      const wasPublic = st.post.status === "published";
      async function send() {
        const headers = { "If-Match":String(base) };
        let body;
        if (!removing) {
          if (!image) {
            // An alt-text-only edit retains the exact JPEG, without a second lossy conversion.
            const current = await fetch(cover.source(), { credentials:"same-origin", cache:"no-store" });
            if (!current.ok) return T("Bild nicht mehr verfügbar. Lade den Beitrag neu.", "This picture changed. Reload the post.");
            image = await current.blob();
          }
          body = image;
          headers["Content-Type"] = "image/jpeg";
          headers["X-Cover-Alt"] = encodeURIComponent(alt);
        }
        const res = await fetch(API + "/posts/" + id + "/cover", {
          method: removing ? "DELETE" : "PUT", credentials:"same-origin", headers, body
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && Number.isSafeInteger(data.updated_at) && (removing ? data.cover === null : data.cover?.key)) {
          if (wasPublic) blogChanged();
          if (st.id === id && alive()) {
            st.base = st.post.updated_at = data.updated_at;
            st.post.cover = data.cover;
            cover.sync(st.post, savedSlug);
            say((removing ? T("Titelbild entfernt", "Picture removed") : T("Titelbild gespeichert", "Picture saved")) + " · " + hm(new Date()));
          }
          return "";
        }
        if (res.status === 409 && st.id === id && alive()) {
          st.keep = payload(); st.base = null; conflict(true);
          say(T("Nicht gespeichert: Konflikt","Conflicting edits"));
          return T("Der Beitrag wurde zwischenzeitlich geändert. Schließe dieses Fenster und lade den Beitrag neu.",
                   "The post changed elsewhere. Close this dialog and reload the post.");
        }
        if ([401,403].includes(res.status)) return T("Bitte melde dich erneut an.", "Sign in again before saving.");
        if (res.status === 413) return T("Dieses Bild ist zu groß.", "This picture is too large.");
        return T("Titelbild nicht gespeichert. Bitte erneut versuchen.", "Couldn’t save the picture. Please try again.");
      }
      const request = send();
      st.inflight = request.then(error => !error, () => false);
      try { return await request; } finally { st.inflight = null; }
    }
    function pane(n) {
      $(".ed").dataset.paneEd = n;
      if (n === "l") { finder.close(); $("[data-format]").setAttribute("aria-expanded", "false"); }
      $$("[data-ep]").forEach(function (b) {
        b.hidden = b.dataset.ep === "w" && !st.post;
        b.classList.toggle("on", b.dataset.ep === n);
        b.setAttribute("aria-pressed", String(b.dataset.ep === n));
      });
      $$("[data-panel-ed]").forEach(function (s) { s.hidden = s.dataset.panelEd !== n; });
    }
    function setView(view) {
      finder.close();
      $("[data-format]").setAttribute("aria-expanded", "false");
      $("[data-wide]").textContent = view === "pv" ? T("Zurück zum Text","Back to text") : T("Große Vorschau","Full preview");
      if (view === "pv") { readingHeader(); $("[data-pv]").scrollTop = 0; }
      $$("[data-edv]").forEach(function (b) {
        b.classList.toggle("on", b.dataset.edv === view);
        b.setAttribute("aria-pressed", String(b.dataset.edv === view));
      });
      $("[data-form]").dataset.view = view;
      $("[data-edview]").dataset.edview = view === "pv" ? "pv" : "md";
    }
    function pill(status) {
      $(".ed").toggleAttribute("data-published", status === "published");
      $("[data-savenow]").setAttribute("aria-label", status === "published" ? T("Änderungen speichern","Save changes") : T("Entwurf speichern","Save draft"));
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
      $("[data-copy-md]").disabled = !field("body").value.trim();
      var n = (field("body").value.match(/\S+/g) || []).filter(function (word) {
        return !/^([#*>-]+|\d+\.)$/.test(word);
      }).length;
      var count = n + (n === 1 ? T(" Wort", " word") : T(" Wörter", " words"));
      $("[data-wc]").textContent = count + (n ? " · " + Math.max(1, Math.round(n / 200)) + T(" Min. Lesezeit", " min read") : "");
    }
    /* the DE/EN switch shows that language's title, summary and text; both are kept in st.post until saved */
    function showLang() {
      finder.reset();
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
      var body = payload(), id = st.id, wasPublic = st.post.status === "published";
      st.inflight = call("PUT", "/posts/" + id, body).then(function (r) {
        st.inflight = null;
        var confirmed = r.s === 200 && r.j.ok && Number.isSafeInteger(r.j.updated_at);
        if (confirmed && wasPublic) blogChanged();
        if (id !== st.id) return confirmed;   // another post was opened meanwhile: this answer must not touch it (Gatekeeper #119)
        if (confirmed) {
          st.base = r.j.updated_at; savedSlug = body.slug.toLowerCase(); cover.sync(st.post, savedSlug); dropDraft(id);
          say(T("✓ Automatisch gespeichert · ", "✓ Autosaved · ") + hm(new Date()));
          // A pending save can change the live address after the author opens Posts.
          if (alive() && $(".ed").dataset.paneEd === "l") list();
          if (st.dirty) schedule();
          return true;
        }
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
    function dropDraft(id) { try { ctx.store.set(DKEY(id), null); } catch (e) {} if (st.id === id && alive()) $("[data-draft]").hidden = true; }
    function readDraft(id) { try { return JSON.parse(ctx.store.get(DKEY(id)) || "null"); } catch (e) { return null; } }
    function leave() {
      return flush().then(function (ok) { if (!ok) { keepDraft(); say(T("Erst speichern: der Text ist noch nicht gespeichert (Konflikt oder offline).", "Resolve the conflict or reconnect to save your changes.")); } return ok; });
    }
    function flush() { clearTimeout(st.timer); return save().then(function (ok) { return ok && (st.dirty || st.inflight) ? flush() : ok; }); }
    function schedule() { clearTimeout(st.timer); st.timer = setTimeout(save, 1500); }
    function changed() { if (!st.post) return; collect(); st.dirty = true; say(T("Ungespeichert …", "Unsaved …")); schedule(); }
    function readingHeader() {
      $("[data-reading-title]").textContent = field("title").value;
      $("[data-reading-summary]").textContent = field("summary").value;
    }
    var previewVersion = 0, previewPost = null;
    function preview() {
      clearTimeout(st.ptimer);
      var version = ++previewVersion, body = field("body").value, output = $("[data-rendered]");
      // Never retain an old language or an older post while waiting for the server.
      if (previewPost !== st.id || output.lang !== st.lang) {
        previewPost = st.id; output.lang = st.lang;
        output.replaceChildren();
      }
      if (!body.trim()) { output.textContent = T("Noch kein Text.", "No text yet."); return; }
      st.ptimer = setTimeout(function () {
        call("POST", "/render", { md: body }).then(function (r) {
          if (!alive() || version !== previewVersion) return;
          if (r.s !== 200 || typeof r.j.html !== "string") throw new Error("preview");
          output.innerHTML = r.j.html; // sanitised server-side (src/markdown.js)
        }).catch(function () {
          if (alive() && version === previewVersion) output.textContent = T("Vorschau nicht verfügbar.", "Preview unavailable.");
        });
      }, 400);
    }
    var alive = function () { return el.isConnected && el._ed === st && !!el.querySelector(".ed"); };
    let loadRequest = 0;
    function load(id, language) {
      const request = ++loadRequest;
      say(T("Lädt …", "Loading …"));
      return call("GET", "/posts/" + id).then(function (r) {
        if (!alive() || request !== loadRequest) return;
        if (r.s !== 200) { say(T("Fehler: ", "Error · ") + (r.j.error || r.s)); return; }
        st.id = id; st.post = r.j; st.base = r.j.updated_at; st.tags = (r.j.tags || []).slice(); st.lang = (language || (en ? "en" : "de")) === "en" && r.j.title_en ? "en" : "de"; st.dirty = false; st.keep = null; conflict(false);
        field("slug").value = savedSlug = r.j.slug || ""; cover.sync(st.post, savedSlug); drawTags(); pill(r.j.status); showLang();
        $("[data-form]").hidden = false; $("[data-empty]").hidden = true; $$("[data-plink]").forEach(function (b) { b.disabled = false; });
        say(T("✓ Gespeichert · ", "✓ Saved · ") + when(r.j.updated_at)); setAddress(id); setView("md"); pane("w");
        $("[data-draft]").hidden = true;
        var d = readDraft(id); if (d && d.body) { $("[data-draft-at]").textContent = when(d.at); $("[data-draft]").hidden = false; }
      });
    }
    st.importer = new AbortController();
    const imports = st.importer.signal;
    const download = $("[data-copy-md]");
    import("/design/draft-file.js" + stamp).then(({bindDraftCopy}) => {
      if (imports.aborted) return;
      bindDraftCopy(download, () => ({
        title: field("title").value, slug: field("slug").value, summary: field("summary").value,
        language: st.lang, body: field("body").value, tags: st.tags
      }));
    }).catch(() => { download.hidden = true; });
    let importing = false;
    async function importPost(file, targetId) {
      if (importing || imports.aborted) return;
      importing = true;
      const fail = (userMessage, field) => Object.assign(new Error("draft"), {userMessage, field});
      let created;
      try {
        const { openDraftImport } = await import("/design/draft-import.js" + stamp);
        async function loadTarget(id) {
          if (st.id === id && (st.dirty || st.inflight || st.base === null) || readDraft(id)?.body) {
            throw fail(T("Öffne erst den Beitrag und prüfe die nicht gespeicherten Änderungen.", "Open the post and review your unsaved changes first."));
          }
          const r = await call("GET", "/posts/" + id);
          imports.throwIfAborted();
          if (r.s !== 200 || r.j.id !== id) throw fail(T("Beitrag nicht verfügbar. Melde dich erneut an.", "Post unavailable. Try signing in again."));
          return r.j;
        }
        created = await openDraftImport({
          mode: "blog", lang: en ? "en" : "de", signal: imports, file, items: st.posts,
          returnTo: () => targetId ? $("[data-replace-post='" + CSS.escape(targetId) + "']") : $("[data-import-blog]"),
          loadTarget, target: targetId ? await loadTarget(targetId) : null,
          async update(row, patch, language) {
            if (!await leave()) throw fail(T("Speichere zuerst den offenen Beitrag.", "Save your open post first."));
            imports.throwIfAborted();
            const r = await call("PUT", "/posts/" + row.id, { base: row.updated_at, ...patch });
            if (r.s === 409) throw Object.assign(fail(T("Der Beitrag hat sich geändert. Vergleiche die Datei erneut.", "This post changed. Compare again with the latest version.")), {conflict:true});
            if ([401,403,404].includes(r.s)) throw fail(T("Bitte melde dich erneut an.", "Sign in again to update this post."));
            if (r.s !== 200 || !r.j.ok) throw fail(T("Aktualisierung nicht bestätigt. Bitte erneut versuchen.", "Update not confirmed. Try again."));
            if (row.status === "published") blogChanged();
            return { id: row.id, language };
          },
          async create(draft) {
            if (!await leave()) throw fail(T("Speichere zuerst den offenen Beitrag.", "Save your open post first."));
            imports.throwIfAborted();
            const r = await call("POST", "/posts", draft);
            if (r.s === 409) throw fail(T("Die Adresse ist vergeben. Bitte ändere sie.", "That URL is taken. Give this draft a different slug."), "slug");
            if (r.s === 401 || r.s === 403 || r.s === 404) throw fail(T("Bitte melde dich erneut an.", "Sign in again to create a draft."));
            if (r.s !== 201 || !r.j.id) throw fail(T("Anlegen fehlgeschlagen. Prüfe deine Verbindung.", "Couldn’t create the draft. Check your connection."));
            return { id: r.j.id, language: draft.body_en ? "en" : "de" };
          }
        });
        if (!created || !alive() || imports.aborted) return;
        await Promise.all([list(), load(created.id, created.language)]);
        if (alive() && st.id === created.id) setView("pv");
      } catch (error) {
        if (alive() && !imports.aborted) {
          const message = error.userMessage || (created ?
            T("Gespeichert. Öffne den Beitrag unter Beiträge.", "Saved. Reopen the post from Posts.") :
            T("Import konnte nicht geöffnet werden.", "Couldn’t open the importer."));
          say(message);
          if (NwebOS.toast) NwebOS.toast("err", "Blog", message);
        }
      } finally { importing = false; }
    }
    const postList = $(".edl");
    postList.ondragover = e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); };
    postList.ondrop = e => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      if (e.dataTransfer.files.length) importPost(Array.from(e.dataTransfer.files));
    };
    var listRequest = 0;
    function list() {
      var version = ++listRequest;
      return call("GET", "/posts").then(function (r) {
        if (!alive() || version !== listRequest) return;
        if (r.s !== 200) { say(T("Fehler: ", "Error · ") + (r.j.error || r.s)); return; }
        st.posts = r.j.posts; $("[data-count]").textContent = r.j.posts.length; drawRows();
      });
    }
    function displayTitle(post) {
      return (en && post.title_en) || post.title_de || T("(ohne Titel)", "(untitled)");
    }
    var byTitle = new Intl.Collator(en ? "en" : "de", { numeric:true, sensitivity:"base" });
    function orderRows(order, a, b) {
      if (order === "az" || order === "za") {
        var comparison = byTitle.compare(displayTitle(a), displayTitle(b));
        if (comparison) return order === "az" ? comparison : -comparison;
      }
      return order === "old" ? a.updated_at - b.updated_at : b.updated_at - a.updated_at;
    }
    /* Filter first, then sort the rows without changing the saved list. */
    function drawRows() {
      var on = $(".lfil .on"), f = on ? on.dataset.lf : "", q = ($("[data-ls]").value || "").trim().toLowerCase(), posts = st.posts || [];
      const available = new Set(posts.map(p => p.status));
      $(".lfil").hidden = !f && available.size < 2;
      $$("[data-lf]").forEach(b => {
        b.hidden = !!b.dataset.lf && b.dataset.lf !== f && !available.has(b.dataset.lf);
      });
      $(".lsearch").hidden = posts.length < 2 && !q;
      $("[data-order]").hidden = posts.length < 2;
      $$("[data-lc]").forEach(function (e) { var k = e.dataset.lc; e.textContent = posts.filter(function (p) { return !k || p.status === k; }).length; });
      var tb = $("[data-rows]");
      // A late list response can land after the file dialog has returned focus.
      const active = document.activeElement;
      const attr = tb.contains(active) && ["data-replace-post", "data-edit", "data-delete-post", "data-id", "href"].find(a => active.hasAttribute(a));
      const key = attr && active.getAttribute(attr);
      tb.replaceChildren();
      posts.filter(function (p) { return (!f || p.status === f) && (!q || ((p.title_de || "") + " " + (p.title_en || "") + " " + (p.tags || []).join(" ") + " " + p.slug).toLowerCase().indexOf(q) >= 0); }).sort(orderRows.bind(null, $("[data-order]").value)).forEach(function (p) {
          var x = ST[p.status] || ST.draft, tr = document.createElement("tr");
          tr.innerHTML = "<td><b></b></td><td><span class=\"pill " + x[0] + "\">" + x[1] + "</span></td><td>" + esc([LEGACY[p.category], ...(p.tags || [])].filter(Boolean).join(", ") || "—") + "</td><td>" + esc(when(p.updated_at)) + '</td><td class="acts"><button type="button" class="xpbtn" data-edit="' + esc(p.id) + '">' + T("Bearbeiten", "Edit") + '</button>' + (p.status === "published" ? '<button type="button" class="xpbtn" data-row-status="withdrawn" data-id="' + esc(p.id) + '" data-base="' + esc(p.updated_at) + '">' + T("Zurückziehen", "Withdraw") + '</button>' : p.status === "withdrawn" ? '<button type="button" class="xpbtn" data-row-status="published" data-id="' + esc(p.id) + '" data-base="' + esc(p.updated_at) + '">' + T("Veröffentlichen", "Publish") + '</button>' : "") + '</td>';
          const title = tr.querySelector("b");
          title.textContent = displayTitle(p);
          const revise = document.createElement("button");
          revise.type = "button";
          revise.className = "xpbtn file-revise";
          revise.dataset.replacePost = p.id;
          revise.textContent = T("Aus Datei aktualisieren…", "Update from file…");
          revise.setAttribute("aria-label", revise.textContent + " · " + displayTitle(p));
          tr.querySelector(".acts").append(revise);
          if (p.status === "published" && p.slug) {
            var live = document.createElement("a");
            live.className = "xpbtn";
            live.setAttribute("data-live", "");
            live.setAttribute("data-fresh", "");
            live.href = (en ? "/en/blog/" : "/blog/") + encodeURIComponent(p.slug);
            live.textContent = T("Live ansehen","Open live");
            live.setAttribute("aria-label", live.textContent + " · " + displayTitle(p));
            tr.querySelector("[data-edit]").after(live);
          }
          const del = document.createElement("button");
          del.type = "button";
          del.className = "xpbtn dzo";
          del.dataset.deletePost = p.id;
          del.textContent = T("Löschen…", "Delete…");
          del.setAttribute("aria-label", del.textContent + " · " + displayTitle(p));
          tr.querySelector(".acts").append(del);
          tb.appendChild(tr);
        });
      if (!tb.children.length) { var e = document.createElement("tr"); e.innerHTML = '<td colspan="5" class="hint">' + (posts.length ? T("Keine passenden Beiträge.", "No posts found.") : T("Noch keine Beiträge. Erstelle deinen ersten Entwurf.", "Upload a Markdown file to create your first draft.")) + '</td>'; tb.appendChild(e); }
      if (attr) {
        const match = Array.from(tb.querySelectorAll("button,a")).find(b => b.getAttribute(attr) === key);
        (match || $("[data-import-blog]")).focus({ preventScroll: true });
      }
    }
    function clearEditor() {
      clearTimeout(st.timer); clearTimeout(st.ptimer);
      ++previewVersion;
      finder.reset();
      Object.assign(st, { id:null, post:null, base:null, keep:null, tags:[], dirty:false });
      savedSlug = "";
      for (const name of ["title", "body", "summary", "slug"]) field(name).value = "";
      $("[data-rendered]").replaceChildren();
      readingHeader(); cover.sync({}, ""); conflict(false);
      $("[data-form]").hidden = true;
      $("[data-empty]").hidden = false;
      $("[data-plink]").disabled = true;
      $$("[data-publish]").forEach(b => { b.disabled = true; });
      setAddress(null); pane("l");
    }
    let deleting = false;
    async function deletePost(id) {
      if (!id || deleting) return;
      const current = st.id === id;
      const post = current ? st.post : st.posts?.find(p => p.id === id);
      if (!post) return;
      const base = current ? st.base : post.updated_at;
      if (current && (st.inflight || base === null)) {
        NwebOS.toast("err", st.inflight ? T("Speichert noch. Versuche es gleich erneut.", "Still saving. Try again in a moment.")
          : T("Löse zuerst den Konflikt.", "Resolve the conflict first."));
        return;
      }
      deleting = true;
      // Do not publish pending text just to delete it. Resume autosave on cancel or failure.
      if (current) clearTimeout(st.timer);
      try {
        const draft = post.status === "draft";
        const name = post.title_de || post.title_en ? displayTitle(post) : (post.slug || displayTitle(post));
        const publicNote = post.status === "published" ? T(" Mit „Zurückziehen“ kannst du den Beitrag stattdessen offline nehmen.", " Use Withdraw to take it offline and keep a copy.") : "";
        const ok = await NwebOS.ask({
          title: draft ? T("Entwurf löschen?", "Delete draft?") : T("Beitrag löschen?", "Delete post?"),
          text: T("„" + name + "“ wird mit beiden Sprachfassungen, Titelbild, Reaktionen und Lesefortschritt endgültig gelöscht.",
                  "Permanently delete “" + name + "” in both languages, including its cover, reactions and reading progress?") + publicNote,
          no: T("Behalten", "Keep"), yes: T("Endgültig löschen", "Delete permanently"), danger: true
        });
        if (!ok || !alive() || (current && (st.id !== id || st.base !== base))) return;
        ++loadRequest;
        $(".ed").inert = true;
        const r = await call("DELETE", "/posts/" + id, { base, confirm:id }).catch(() => ({ s:0 }));
        if (!(r.s === 200 && r.j.ok && r.j.deleted === id)) {
          if (!alive()) return;
          if (r.s === 409 && st.id === id) { st.base = null; conflict(true); }
          NwebOS.toast("err", r.s === 409 ? T("Beitrag geändert. Prüfe die neue Fassung vor dem Löschen.", "Post changed. Review the latest version before deleting.")
            : r.s === 404 ? T("Beitrag nicht mehr vorhanden.", "This post no longer exists.")
            : r.s === 401 || r.s === 403 ? T("Bitte melde dich erneut an.", "Sign in again to delete this post.")
            : T("Löschen nicht bestätigt. Prüfe deine Verbindung.", "Deletion unconfirmed. Check your connection."));
          if (r.s === 409 || r.s === 404) list();
          return;
        }
        dropDraft(id);
        blogChanged();
        if (!alive()) return;
        if (st.id === id) clearEditor();
        st.posts = (st.posts || []).filter(p => p.id !== id);
        $("[data-count]").textContent = st.posts.length;
        drawRows();
        say(draft ? T("Entwurf gelöscht", "Draft deleted") : T("Beitrag gelöscht", "Post deleted"));
        $(".ed").inert = false;
        ($("[data-rows] [data-edit]") || $("[data-new]")).focus({ preventScroll:true });
        list();
      } finally {
        deleting = false;
        if (alive()) {
          $(".ed").inert = false;
          if (st.id === id && st.dirty && st.base !== null) schedule();
        }
      }
    }
    function setStatus(status) {
      var id = st.id;
      var btns = $$("[data-publish], [data-status]"); btns.forEach(function (b) { b.disabled = true; });
      var done = function () { if (st.id === id) btns.forEach(function (b) { b.disabled = b.hasAttribute("data-publish") && st.post.status === "published"; }); };
      return flush().then(function (ok) {
        if (!alive() || st.id !== id) return;
        if (!ok) { say(T("Status nicht geändert: erst muss alles gespeichert sein.", "Save all changes first.")); return; }
        return call("POST", "/posts/" + id + "/status", { status: status, base: st.base }).then(function (r) {
          var confirmed = r.s === 200 && r.j.ok && r.j.status === status;
          if (confirmed) blogChanged();
          if (!alive()) return;
          if (confirmed) list();
          if (id !== st.id) return; // the notification still matters if we switched posts
          if (confirmed) {
            st.base = r.j.updated_at; st.post.status = status; cover.sync(st.post, savedSlug); pill(status);
            say("Status: " + ST[status][1]);
          } else if (r.s === 409) { st.base = null; conflict(true); say(T("Status nicht geändert: Konflikt", "Conflicting edits. Status unchanged.")); }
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
      insertText(ta, start, end, replacement);
      if (index === 4) {
        var url = start + replacement.lastIndexOf("https://");
        ta.setSelectionRange(url, url + 8);
      }
      $("[data-format]").setAttribute("aria-expanded", "false");
      ta.focus();
    }

    el.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || !el.contains(b) || b.closest("[data-ed-cover]")) return;
      if (b.hasAttribute("data-delete-post")) { deletePost(b.dataset.deletePost || st.id); return; }
      if (b.dataset.lf != null) { $$(".lfil button").forEach(function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); }); drawRows(); return; }
      if (b.dataset.rowStatus) {   // the open post goes through setStatus (flush + base); another one uses its list base
        if (b.dataset.id === st.id) { setStatus(b.dataset.rowStatus); return; }
        b.disabled = true;
        call("POST", "/posts/" + b.dataset.id + "/status", { status: b.dataset.rowStatus, base: +b.dataset.base }).then(function (r) {
          b.disabled = false;
          if (r.s === 200 && r.j.ok && r.j.status === b.dataset.rowStatus) { blogChanged(); say("Status: " + (ST[r.j.status] || ST.draft)[1]); list(); }
          else { say(r.s === 409 ? T("Status nicht geändert: der Beitrag wurde inzwischen geändert, Liste neu geladen.", "Post changed. Reloaded the list.") : T("Status nicht geändert – nochmal versuchen.", "Could not change status. Try again.")); if (r.s === 409) list(); }
        }, function () { b.disabled = false; say(T("Status nicht geändert (offline?)", "Check your connection. Status unchanged.")); });
        return;
      }
      if (b.hasAttribute("data-savenow")) { flush().then(function (ok) { say(ok ? T("✓ Gespeichert · ", "✓ Saved · ") + hm(new Date()) : T("Nicht gespeichert (Konflikt oder offline)", "Unsaved. Check your connection or resolve the conflict.")); }); return; }
      if (b.dataset.ep) { pane(b.dataset.ep); if (b.dataset.ep === "l") list(); return; }
      if (b.dataset.edit) { if (b.dataset.edit === st.id) { pane("w"); return; } leave().then(function (ok) { if (ok) load(b.dataset.edit); }); return; }
      if (b.hasAttribute("data-import-blog")) { importPost(); return; }
      if (b.dataset.replacePost) { importPost(null, b.dataset.replacePost); return; }
      if (b.hasAttribute("data-new")) {
        b.disabled = true;   // re-enabled on failure: the same button is the retry
        leave().then(function (ok) { if (!ok) { b.disabled = false; return; } return call("POST", "/posts", { title_de: "" }).then(function (r) { b.disabled = false; if (r.s === 201) { load(r.j.id); list(); } else say(T("Neuer Beitrag nicht angelegt – nochmal versuchen", "Could not create post. Try again") + (r.s === 401 || r.s === 403 ? T(" (bitte neu anmelden)", " (sign in again)") : "") + "."); }, function () { b.disabled = false; say(T("Neuer Beitrag nicht angelegt (offline?)", "Could not create post. Check your connection.")); }); });
        return;
      }
      if (b.dataset.lang) { if (st.post) { collect(); st.lang = b.dataset.lang; showLang(); } return; }
      if (b.dataset.untag != null) { st.tags.splice(+b.dataset.untag, 1); drawTags(); changed(); return; }
      if (b.hasAttribute("data-find")) { finder.toggle(); return; }
      if (b.hasAttribute("data-wide")) {
        setView($("[data-form]").dataset.view === "pv" ? "md" : "pv");
        if ($("[data-form]").dataset.view === "pv") $("[data-pv]").focus({ preventScroll:true });
        else field("body").focus({ preventScroll:true });
        return;
      }
      if (b.hasAttribute("data-format")) {
        finder.close();
        // WebKit can leave the keyboard focus on the desktop after a tap.
        // Keep Escape here so it collapses the tools before closing the window.
        b.focus({ preventScroll: true });
        b.setAttribute("aria-expanded", String(b.getAttribute("aria-expanded") !== "true"));
        return;
      }
      if (b.dataset.mdIns != null) { format(+b.dataset.mdIns); return; }
      if (b.dataset.edv) { setView(b.dataset.edv); b.focus({preventScroll:true}); return; }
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
        var mine = st.keep; call("GET", "/posts/" + st.id).then(function (r) { if (r.s !== 200) return; st.base = r.j.updated_at; st.post.status = r.j.status; pill(r.j.status); st.dirty = true; conflict(false); if (mine) mine.base = st.base; save(); });
      }
    });
    $("[data-order]").addEventListener("change", drawRows);
    el.addEventListener("input", function (e) {
      if (e.target.closest("[data-ed-cover]")) return;
      if (e.target.matches("[data-ls]")) { drawRows(); return; }
      if (e.target.matches("[data-tagin]")) return;
      if (e.target.name === "body") { wc(); preview(); }
      if (e.target.name) changed();
    });
    el.addEventListener("keydown", function (e) {
      if (e.isComposing) return;
      if (st.post && $(".ed").dataset.paneEd === "w" && finder.key(e)) return;
      if (e.key === "Escape" && $("[data-form]").dataset.view === "pv" && $(".ed").dataset.paneEd === "w") {
        e.preventDefault(); e.stopPropagation();
        setView("md"); field("body").focus(); return;
      }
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
    // A deep link can focus the window chrome instead of an input.
    st.onfind = function (e) {
      if (e.defaultPrevented || e.isComposing || !ctx.window.classList.contains("focus") || document.querySelector("dialog[open]")) return;
      if (el.contains(e.target) || e.target !== document.body && !ctx.window.contains(e.target)) return;
      if (st.post && $(".ed").dataset.paneEd === "w" && (e.key === "Escape" || (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")) finder.key(e);
    };
    document.addEventListener("keydown", st.onfind, true);
    st.onunload = function (e) { if (st.dirty || st.inflight || (st.post && st.base === null)) { keepDraft(); save(); e.preventDefault(); } };
    window.addEventListener("beforeunload", st.onunload);
    st.save = save; st.keepDraft = keepDraft; el._ed = st;

    var m = sec && /\/blog\/admin\/([0-9a-f-]{36})$/.exec(sec.dataset.path || "");
    list().then(function () { if (m) load(m[1]); else pane("l"); });
  }
  function unmount(el) {
    var st = el._ed; if (!st) return;
    st.importer?.abort();
    clearTimeout(st.timer); clearTimeout(st.ptimer);
    if (st.dirty || st.base === null) { st.keepDraft(); st.save(); }   // closing: try to send it; whatever isn't stored stays as a draft for the next open
    document.removeEventListener("keydown", st.onfind, true);
    window.removeEventListener("beforeunload", st.onunload);
  }
  NwebOS.register("blog-edit", { mount: mount, unmount: unmount });
})();

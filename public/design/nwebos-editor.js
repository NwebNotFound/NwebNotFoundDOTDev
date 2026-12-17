/* NwebOS editor window (admin only: the server checks every page and API call). Design: mockups/nwebos/apps
   "Editor". Loaded by the shell on the first open of the blog-edit window (docs/nwebos-modules.md).
   ONE editor for every kind of text: blog posts (/api/blog/admin) and writing items, short texts and series chapters
   (/api/admin/writing). The toolbar, shortcuts, find and replace, preview, word count, unsent-text keeping and the
   conflict banner are the same; only the storage differs (docs/editor.md):
   - blog posts autosave 1.5 s after the last change with the loaded updated_at as `base`, also when published;
   - writing drafts autosave the same way with the item's `version` as `base`; a LIVE writing item is public on save,
     so it saves with the Save button or Ctrl+S (D1 budget, Planner 08.11.) and keeps its unsent text locally;
   - a stale tab gets a 409 conflict instead of overwriting newer text; a status change only after everything is
     stored; the preview is the server's sanitised renderer (POST /api/blog/admin/render). */
(function () {
  "use strict";
  var API = "/api/blog/admin", ADMIN_API = "/api/admin";
  var SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  // Writing items say live / archived where posts say published / withdrawn. The editor speaks the post words.
  var WST = { draft: "draft", live: "published", archived: "withdrawn" }, WBACK = { draft: "draft", published: "live", withdrawn: "archived" };
  var isWid = function (id) { return /^\d{1,9}$/.test(String(id)); };
  var slugify = function (s) { return String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80); };
  var parseTags = function (j) { try { var a = JSON.parse(j || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  // A writing row from /api/admin/writing as an editor document (the same field names a post has).
  function fromItem(it) {
    return { src: "writing", id: String(it.id), status: WST[it.status] || "draft", slug: it.slug || "", tags: parseTags(it.tags), category: "",
      title_de: it.title_de || "", title_en: it.title_en || "", summary_de: "", summary_en: "", body_de: it.body_de || "", body_en: it.body_en || "",
      updated_at: it.updated_at, published_at: it.published_at, version: it.version, kind: it.kind, series_id: it.kind === "story" ? it.series_id : null, chapter: it.kind === "story" ? it.chapter : null };
  }
  const stamp = new URL(document.currentScript.src).search;
  var en = document.documentElement.lang === "en";
  var T = (de, english) => en ? english : de;
  // Preserve old labels until the author removes them. New topics are ordinary tags.
  var LEGACY = { bauen: "Devlogs", server: "Server", musik: T("Musik", "Music") };
  var ST = { draft: ["draft", T("Entwurf", "Draft")], published: ["pub", T("Veröffentlicht", "Published")], withdrawn: ["wd", T("Zurückgezogen", "Withdrawn")] };
  // Shortcut labels follow the platform: Ctrl+Shift+8 on Windows and Linux, ⌘⇧8 on a Mac.
  var MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
  // mods: c = Ctrl or Cmd, a = Alt or Option, s = Shift
  var chord = function (mods, key) {
    return MAC ? (mods.indexOf("s") >= 0 ? "⇧" : "") + (mods.indexOf("a") >= 0 ? "⌥" : "") + "⌘" + key
      : T("Strg", "Ctrl") + (mods.indexOf("a") >= 0 ? "+Alt" : "") + (mods.indexOf("s") >= 0 ? "+" + T("Umschalt", "Shift") : "") + "+" + key;
  };
  // Headings: Ctrl+Shift+2/3/0 (works on every keyboard, AltGr on a German Windows keyboard is Ctrl+Alt and types ² ³); Cmd+Option on a Mac.
  var hchord = function (d) { return MAC ? chord("ca", d) : chord("cs", d); };
  // kind (what editor-text.js does), label, button face, shortcut label, aria-keyshortcuts
  var TOOLS = [
    ["bold", T("Fett", "Bold"), "<b>B</b>", chord("c", "B"), "Control+B Meta+B"],
    ["italic", T("Kursiv", "Italic"), "<i>I</i>", chord("c", "I"), "Control+I Meta+I"],
    ["h2", T("Überschrift", "Heading"), "H2", hchord("2"), "Control+Shift+2 Meta+Alt+2"],
    ["h3", T("Zwischenüberschrift", "Subheading"), "H3", hchord("3"), "Control+Shift+3 Meta+Alt+3"],
    ["link", "Link", "Link", chord("c", "K"), "Control+K Meta+K"],
    ["image", T("Bild einfügen …", "Insert picture…"), T("Bild", "Image"), "", ""],
    ["code", "Code", "&lt;/&gt;", chord("c", "E"), "Control+E Meta+E"],
    ["quote", T("Zitat", "Quote"), "❝", chord("cs", "9"), "Control+Shift+9 Meta+Shift+9"],
    ["ul", T("Liste", "List"), `•<span class="edlw"> ${T("Liste", "List")}</span>`, chord("cs", "8"), "Control+Shift+8 Meta+Shift+8"],
    ["ol", T("Nummerierte Liste", "Numbered list"), `1.<span class="edlw"> ${T("Liste", "List")}</span>`, chord("cs", "7"), "Control+Shift+7 Meta+Shift+7"]
  ];
  var PLACEHOLDER = { bold: T("fett", "bold"), italic: T("kursiv", "italic"), code: "code", h2: T("Überschrift", "Heading"), h3: T("Zwischenüberschrift", "Subheading"),
    quote: T("Zitat", "Quote"), ul: T("Punkt", "Item"), ol: T("Punkt", "Item"), link: T("Text", "Text") };
  var toolTitle = function (t) { return t[1] + (t[3] ? " (" + t[3] + ")" : ""); };
  var MAX_TAGS = 8;
  function call(method, path, body, api) {
    return fetch((api || API) + path, { method: method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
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
    const keys = T("Tastenkürzel", "Keyboard shortcuts"), outline = T("Gliederung", "Outline"), focus = T("Fokus-Modus", "Focus mode"), live = T("Vorschau neben dem Text", "Preview beside the text");
    const icon = (d) => `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges" fill="currentColor">${d}</svg>`;
    const filters = [["", T("Alle", "All")], ["draft", T("Entwürfe", "Drafts")], ["published", ST.published[1]], ["withdrawn", ST.withdrawn[1]]];
    return `<div class="ed" data-pane-ed="l">
      <div class="edtop">
        <nav class="tabs" aria-label="Editor">
          <button type="button" data-ep="w" class="on" aria-pressed="true" hidden>${T("Schreiben","Write")}</button>
          <button type="button" data-ep="l" aria-pressed="false">${T("Beiträge","Posts")} <em data-count>0</em></button>
        </nav>
        <span class="sp"></span><span class="as" data-as aria-live="polite"></span>
        <button type="button" class="xpbtn" data-savebtn disabled aria-keyshortcuts="Control+s Meta+s" title="${T("Speichern","Save")} (${T("Strg","Ctrl")}+S)">${T("Speichern","Save")}</button>
        <button type="button" class="xpbtn" data-plink data-only="blog" disabled>${T("Vorschau-Link kopieren","Copy preview link")}</button>
        <button type="button" class="xpbtn go" data-publish disabled>${T("Veröffentlichen","Publish")}</button>
      </div>
      <p class="conflict" data-draft hidden>${T("Ungespeicherter Text vom","Unsaved draft from")} <b data-draft-at></b>.
        <button type="button" class="lnk" data-draft-restore>${T("Wiederherstellen","Restore")}</button>
        <button type="button" class="lnk" data-draft-drop>${T("Verwerfen","Discard")}</button>
      </p>
      <p class="conflict" data-conflict hidden>${T("Dieser Text wurde in einem anderen Tab geändert.", "This text changed in another tab.")}
        <button type="button" class="lnk" data-reload>${T("Neu laden","Reload")}</button>
        <button type="button" class="lnk" data-keep>${T("Meine Fassung behalten","Keep my version")}</button>
      </p>
      <section class="edw" data-panel-ed="w">
        <p class="hint" data-empty>${T("Wähle unter „Beiträge“ einen Beitrag oder lege einen neuen an.", "Open Posts to edit a draft or write a new post.")}</p>
        <div data-form data-view="md" hidden>
          <p class="edlive" data-live-note role="note">${T("Live · Änderungen werden automatisch veröffentlicht.","Live · Autosave updates the public post.")}</p>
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
            <span class="seg" role="group" data-only="writing" data-kind aria-label="${T("Art des Textes", "Kind of text")}">
              <button type="button" data-k="story" aria-pressed="false">${T("Kapitel", "Chapter")}</button>
              <button type="button" data-k="short" aria-pressed="false">${T("Kurztext", "Short text")}</button>
            </span>
            <label data-only="writing" data-serf>${T("Serie", "Series")} <select name="series" aria-label="${T("Serie", "Series")}"></select></label>
            <label data-only="writing" data-chf>${T("Kapitel", "Chapter")} <input name="chapter" inputmode="numeric" maxlength="3" size="4" aria-label="${T("Kapitelnummer", "Chapter number")}"></label>
            <a class="xpbtn" data-only="writing" data-view-writing hidden data-fresh></a>
            <p class="conflict" data-only="writing" data-series-note hidden><span role="status"></span> <button type="button" class="lnk" data-enable-series>${T("Serie freigeben…", "Enable series…")}</button></p>
            <button type="button" class="xpbtn mplink" data-only="blog" data-plink disabled>${T("Vorschau-Link kopieren","Copy preview link")}</button>
            <label class="sum" data-only="blog">${summary} <input name="summary" maxlength="400" aria-label="${summary}"></label>
            <div data-ed-cover data-only="blog"></div>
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
            <button type="button" class="edaux" data-outline-btn aria-expanded="false" aria-label="${outline}" title="${outline}">${icon('<path d="M1 2h14v2H1zM4 7h11v2H4zM4 12h8v2H4z"/>')}</button>
            <button type="button" class="edaux" data-focus-btn aria-pressed="false" aria-label="${focus}" aria-keyshortcuts="Alt+Shift+F" title="${focus} (Alt+Shift+F)">${icon('<path d="M1 1h5v2H3v3H1zM10 1h5v5h-2V3h-3zM1 10h2v3h3v2H1zM13 10h2v5h-5v-2h3z"/>')}</button>
            <button type="button" class="edaux" data-keys-btn aria-haspopup="dialog" aria-label="${keys}" aria-keyshortcuts="F1" title="${keys} (F1)">${icon('<path d="M1 3h14v10H1zm2 2v2h2V5zm3 0v2h2V5zm3 0v2h2V5zm3 0v2h1V5zM3 8v2h2V8zm3 0v2h4V8zm5 0v2h2V8z" fill-rule="evenodd"/>')}</button>
            <button type="button" class="edaux" data-pvtoggle aria-pressed="true" aria-label="${live}" title="${live}">${icon('<path d="M1 2h14v12H1zm2 2v8h4V4zm6 0v8h4V4z" fill-rule="evenodd"/>')}</button>
            <button type="button" data-format aria-expanded="false">Format</button>
            <div class="edtools" role="group" aria-label="${T("Formatieren","Format")}">
              ${TOOLS.map((t, i) => `<button type="button" data-md-ins="${i}" aria-label="${esc(toolTitle(t))}" title="${esc(toolTitle(t))}"${/^(bold|italic|code)$/.test(t[0]) ? ' aria-pressed="false"' : ""}${t[4] ? ` aria-keyshortcuts="${t[4]}"` : ""}>${t[2]}</button>`).join("")}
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
          <section class="edhist" data-hist hidden aria-label="${T("Verlauf", "History")}">
            <div class="edhhead"><b>${T("Verlauf", "History")}</b> <span data-hist-note></span>
              <button type="button" class="xpbtn" data-hist-close>${T("Schließen", "Close")}</button></div>
            <div class="edhbody">
              <ul class="edhlist" data-hist-list aria-label="${T("Frühere Fassungen", "Earlier versions")}"></ul>
              <div class="edhdetail">
                <p class="hint" data-hist-hint role="status"></p>
                <div class="edhdiff" data-hist-diff tabindex="0" role="region" aria-label="${T("Unterschiede zum aktuellen Text", "Differences from the current text")}" hidden></div>
                <p class="btns"><button type="button" class="xpbtn go" data-hist-restore hidden>${T("Diese Fassung wiederherstellen", "Restore this version")}</button>
                  <button type="button" class="xpbtn" data-hist-cancel hidden>${T("Abbrechen", "Cancel")}</button></p>
              </div>
            </div>
          </section>
          <div class="edmain" data-ow="1">
          <nav class="edoutline" data-outline aria-label="${outline}">
            <p class="edohead"><b>${outline}</b> <button type="button" class="xpbtn" data-outline-close>${T("Schließen", "Close")}</button></p>
            <ol data-outline-list></ol><p class="hint" data-outline-empty>${T("Noch keine Überschriften. Mit „## Überschrift“ oder der Schaltfläche H2 legst du eine an.", "No headings yet. Add one with “## Heading” or the H2 button.")}</p>
          </nav>
          <div class="split" data-edview="md">
            <textarea class="md" name="body" aria-label="Markdown" spellcheck="true"></textarea>
            <div class="pv post" data-pv tabindex="0" role="region" aria-label="${T("Vorschau","Preview")}">
              <div class="edreading"><h1 data-reading-title></h1><img data-reading-cover alt="" hidden><p data-reading-summary></p></div>
              <div data-rendered></div>
            </div>
          </div>
          </div>
          <button type="button" class="xpbtn edfocusfmt" data-focus-fmt aria-pressed="false" hidden>${T("Format","Format")}</button>
          <button type="button" class="xpbtn edfocusexit" data-focus-exit hidden>${T("Fokus beenden", "Leave focus mode")} <small>Esc</small></button>
          <div class="edbar" role="group" aria-label="${T("Status und Veröffentlichen","Status and publishing")}">
            <span class="pill" data-pill></span><button type="button" class="xpbtn" data-savenow aria-label="${T("Entwurf speichern","Save draft")}">${T("Speichern","Save")}</button>
            <button type="button" class="xpbtn go" data-publish disabled>${T("Veröffentlichen","Publish")}</button>
          </div>
          <p class="edfoot"><span data-wc></span><span><button type="button" class="lnk" data-history aria-expanded="false" title="${T("Frühere Fassungen ansehen und wiederherstellen", "See and restore earlier versions")}">${T("Verlauf", "History")}</button>
            <button type="button" class="lnk" hidden data-copy-md title="${T("Diese Sprachfassung als Markdown-Datei speichern", "Download this language as Markdown")}">${T("Kopie als .md", "Save .md copy")}</button>
            <button type="button" class="lnk" data-status="draft" hidden>${T("Zurück zu Entwurf", "Revert to draft")}</button>
            <button type="button" class="lnk" data-only="blog" data-status="withdrawn" hidden>${T("Zurückziehen","Withdraw")}</button>
            <button type="button" class="lnk" data-only="blog" data-rotate>${T("Vorschau-Link ersetzen","Replace preview link")}</button>
            <button type="button" class="lnk danger" data-delete-post>${T("Löschen…","Delete…")}</button>
          </span></p>
        </div>
      </section>
      <section class="edl" data-panel-ed="l" hidden>
        <div class="edlisttools"><p class="btns"><button type="button" class="xpbtn go" data-import-blog title="${T("Eine oder mehrere Dateien auswählen oder hier ablegen", "Choose one or more files or drop them here")}">${T("Dateien hochladen…","Upload files…")}</button>
          <button type="button" class="xpbtn" data-new>+ ${T("Neuer Beitrag","New post")}</button>
          <button type="button" class="xpbtn" data-new-kind="short">+ ${T("Neuer Kurztext","New short text")}</button>
          <button type="button" class="xpbtn" data-new-kind="story">+ ${T("Neues Kapitel","New chapter")}</button></p>
        <nav class="seg lfil" aria-label="Filter">${filters.map(([id,label], i) => `<button type="button" data-lf="${id}" ${i ? "" : 'class="on"'} aria-pressed="${!i}">${label} <em data-lc="${id}">0</em></button>`).join("")}</nav>
        <select data-kf hidden aria-label="${T("Art filtern","Filter by kind")}">
          <option value="">${T("Alle Arten","All kinds")}</option><option value="post">${T("Beiträge","Posts")}</option>
          <option value="short">${T("Kurztexte","Short texts")}</option><option value="story">${T("Kapitel","Chapters")}</option>
        </select>
        <label class="bsearch lsearch"><input type="search" data-ls placeholder="${T("Titel oder Tag …", "Title or tag …")}" aria-label="${T("Beiträge nach Titel oder Tag suchen","Search by title or tag")}"></label>
        <select data-order aria-label="${T("Beiträge sortieren","Sort posts")}">
          <option value="recent">${T("Zuletzt geändert","Last updated")}</option>
          <option value="old">${T("Älteste zuerst","Oldest edits")}</option>
          <option value="az">${title} A–Z</option><option value="za">${title} Z–A</option>
        </select></div>
        <section class="edorder" data-order-pane hidden aria-labelledby="edorder-h">
          <h3 id="edorder-h">${T("Reihenfolge der Kapitel", "Chapter order")}</h3>
          <p class="hint">${T("Zieh ein Kapitel an eine neue Stelle oder nutze die Pfeile (auch Alt+↑ / Alt+↓ auf der Zeile). Gespeichert wird erst mit „Reihenfolge speichern“.", "Drag a chapter to a new place or use the arrows (also Alt+↑ / Alt+↓ on the row). Nothing is stored until you press “Save order”.")}</p>
          <label>${T("Serie", "Series")} <select data-order-series aria-label="${T("Serie", "Series")}"></select></label>
          <ol class="edorderlist" data-order-list aria-label="${T("Kapitel in Reihenfolge", "Chapters in order")}"></ol>
          <p class="conflict" data-order-warn hidden>${T("Veröffentlichte Kapitel ändern ihre Nummer und damit ihre Adresse (/writing/serie/nummer). Alte Links zu ihnen zeigen danach auf ein anderes Kapitel. Gespeicherter Lesefortschritt dieser Serie wird zurückgesetzt.", "Published chapters change their number and so their address (/writing/series/number). Old links to them then point to another chapter. Saved reading progress for this series is reset.")}</p>
          <p class="btns"><button type="button" class="xpbtn go" data-order-save disabled>${T("Reihenfolge speichern", "Save order")}</button>
            <button type="button" class="xpbtn" data-order-reset disabled>${T("Zurücksetzen", "Reset")}</button>
            <span role="status" data-order-say></span></p>
        </section>
        <table class="xtbl"><thead><tr><th>${title}</th><th>Status</th><th>${T("Themen","Topics")}</th><th>${T("Geändert","Updated")}</th><th></th></tr></thead><tbody data-rows></tbody></table>
        <p class="hint">${T("Zieh eine Markdown-Datei hierher. Nur wer den Vorschau-Link hat, kann einen Entwurf lesen.", "Drop a Markdown file here. Only people with a preview link can read a draft.")} ${T("Serien legst du unter Verwaltung › Texte & Kapitel an.", "Create series under Admin › Writing & chapters.")}</p>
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

  // Put the caret at `from` and scroll the textarea so that place is in the middle. The wrapped-line position is measured
  // with a mirror in the actual writing font and width; the mirror is never inserted into the preview or sent anywhere.
  function revealAt(ta, from, to) {
    ta.setSelectionRange(from, to == null ? from : to);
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
  /* The headings of a Markdown text for the outline: [{ level, text, at }] with `at` the offset of the line. Lines inside a
     fenced code block are not headings. */
  function headingsOf(text) {
    var out = [], fence = "", at = 0;
    String(text || "").split("\n").forEach(function (line) {
      var f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = ""; }
      else if (!fence) {
        var h = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
        if (h) out.push({ level: h[1].length, text: h[2].replace(/[*_`]|!?\[([^\]]*)\]\([^)]*\)/g, "$1").trim(), at: at });
      }
      at += line.length + 1;
    });
    return out;
  }
  function findTools($) {
    var ta = $("[name=body]"), panel = $("[data-find-pane]"), toggle = $("[data-find]");
    var query = $("[data-query]"), sub = $("[data-sub]"), exact = $("[data-case]");
    var result = $("[data-matches]"), context = $("[data-context]"), undo = $("[data-undo]");
    var prev = $("[data-prev]"), next = $("[data-next]"), one = $("[data-replace]"), all = $("[data-replace-all]");
    var hits = [], index = -1, last = null;

    // Calculate wrapped-line positions from the actual writing font and width.
    // The mirror is never inserted into the preview or sent to the server.
    var reveal = function (from, to) { revealAt(ta, from, to); };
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
  async function prepareCover(file, box) {
    const maxW = box ? box.w : 1440, maxH = box ? box.h : 960;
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
    let scale = Math.min(1, maxW/w, maxH/h);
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

  // Pictures inside the text. Same recompression as a cover (JPEG, at most 384 KiB), a little larger: 1600 wide.
  // The server validates the upload again and answers with the key; the text gets ![alt](/api/img/<key>).
  const PICTURE_BOX = {w:1600, h:2400};
  function pictureTools($, upload, insert) {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("data-img-dialog", "");
    dialog.setAttribute("aria-labelledby", "img-title");
    dialog.innerHTML = `<div class="picture-title" id="img-title">${T("Bild einfügen","Insert picture")}</div>
      <div class="picture-body">
        <div class="picture-stage">
          <img data-img-preview alt="" hidden>
          <span>${T("Bild hier ablegen oder auswählen","Drop a picture here or choose a file")}</span>
        </div>
        <div class="picture-actions">
          <input type="file" data-img-file accept="image/jpeg,image/png,image/webp" hidden>
          <button type="button" class="xpbtn" data-img-pick>${T("Bild auswählen …","Choose picture…")}</button>
          <span data-img-info>JPEG · PNG · WebP</span>
        </div>
        <label>${T("Bildbeschreibung (für Screenreader und wenn das Bild fehlt)","Alt text (for screen readers and when the picture is missing)")}
          <input type="text" data-img-alt maxlength="160" placeholder="${T("Was ist auf dem Bild zu sehen?","What’s in the picture?")}">
        </label>
        <p role="status" data-img-msg></p>
        <div class="picture-actions">
          <span class="sp"></span>
          <button type="button" class="xpbtn" data-img-cancel>${T("Abbrechen","Cancel")}</button>
          <button type="button" class="xpbtn prim" data-img-apply disabled>${T("Einfügen","Insert")}</button>
        </div>
      </div>`;
    $(".ed").appendChild(dialog);
    const q = s => dialog.querySelector(s);
    const file = q("[data-img-file]"), alt = q("[data-img-alt]"), preview = q("[data-img-preview]");
    const apply = q("[data-img-apply]"), pick = q("[data-img-pick]"), cancel = q("[data-img-cancel]");
    const msg = q("[data-img-msg]"), info = q("[data-img-info]");
    let pending = null, busy = false, choosing = false, sequence = 0;
    const controls = () => {
      apply.disabled = !pending || busy || choosing;
      pick.disabled = cancel.disabled = busy;
      file.disabled = alt.disabled = busy;
    };
    function reset(text) {
      sequence++; pending = null; choosing = false; busy = false;
      file.value = ""; msg.textContent = ""; alt.value = text || "";
      preview.hidden = true; preview.removeAttribute("src"); preview.alt = "";
      info.textContent = "JPEG · PNG · WebP"; pick.textContent = T("Bild auswählen …","Choose picture…");
      controls();
    }
    async function select(source) {
      if (busy || !source) return;
      const current = ++sequence;
      pending = null; choosing = true; controls();
      msg.textContent = T("Bild wird verkleinert …","Resizing picture…");
      try {
        const result = await prepareCover(source, PICTURE_BOX);
        if (sequence !== current) return;
        pending = result.blob;
        preview.src = result.src; preview.alt = alt.value; preview.hidden = false;
        info.textContent = result.width + " × " + result.height + " · " + Math.ceil(pending.size/1024) + " KiB";
        pick.textContent = T("Anderes Bild …","Replace picture…");
        msg.textContent = "";
      } catch (e) {
        if (sequence === current) { const keep = alt.value; reset(keep); msg.textContent = e.message; }
      } finally {
        if (sequence === current) { choosing = false; controls(); }
      }
    }
    async function send() {
      if (!pending || busy || choosing) return;
      busy = true; controls();
      msg.textContent = T("Lädt hoch …","Uploading…");
      try {
        const result = await upload(pending, alt.value.trim());
        if (result.error) { msg.textContent = result.error; return; }
        busy = false;
        dialog.close();
        insert(result.url, result.alt);
      } catch {
        msg.textContent = T("Nicht hochgeladen. Prüfe deine Verbindung und versuche es erneut.","Couldn’t upload. Check the connection and try again.");
      } finally { busy = false; controls(); }
    }
    pick.onclick = () => file.click();
    file.onchange = () => { const source = file.files[0]; file.value = ""; select(source); };
    alt.oninput = () => { preview.alt = alt.value; };
    dialog.ondragover = e => { e.preventDefault(); };
    dialog.ondrop = e => { e.preventDefault(); select(e.dataTransfer?.files[0]); };
    dialog.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter" && e.target === alt) { e.preventDefault(); apply.click(); } };
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    dialog.onclose = () => { sequence++; pending = null; };
    cancel.onclick = () => dialog.close();
    apply.onclick = send;
    return {
      // `source` is a File from a paste, a drop or the file picker; without one the dialog opens empty.
      open(source, text) {
        reset(text);
        if (!dialog.open) dialog.showModal();
        if (source) select(source); else pick.focus();
      },
      get isOpen() { return dialog.open; },
    };
  }

  // The shortcut sheet (Ctrl+/, F1 or the keyboard button): a modal XP-style dialog, read-only. Escape closes it and
  // focus goes back to where it was. Every shortcut named here is handled in editorKey() further down.
  function keysSheet($) {
    var dialog = document.createElement("dialog");
    dialog.setAttribute("data-keys-dialog", "");
    dialog.setAttribute("aria-labelledby", "keys-title");
    var k = function () { return [].slice.call(arguments).map(function (c) { return "<kbd>" + esc(c) + "</kbd>"; }).join(" " + T("oder", "or") + " "); };
    var hd = function (d, e) { return "<h3>" + T(d, e) + "</h3>"; };
    var row = function (label, keys) { return "<div class=\"krow\"><dt>" + label + "</dt><dd>" + keys + "</dd></div>"; };
    var shiftTab = T("Umschalt", "Shift") + "+Tab";
    // What the toolbar buttons do, for a phone or tablet where there is no keyboard to press shortcuts on.
    var touch = TOOLS.map(function (t) { return t[0] === "image" ? row("<span class=\"kface\">" + t[2] + "</span>", T("Bild aus dem Gerät oder per Adresse einsetzen", "Insert a picture from the device or by address")) : row("<span class=\"kface\">" + t[2].replace(/<span class="edlw">.*?<\/span>/, "") + "</span>", esc(t[1])); }).join("");
    dialog.innerHTML = `<div class="picture-title keys-title"><span id="keys-title" tabindex="-1">${T("Tastenkürzel", "Keyboard shortcuts")}</span><button type="button" class="kx" data-keys-x aria-label="${T("Schließen", "Close")}">×</button></div>
      <div class="picture-body keys-body">
        <div class="keys-kb">
          <p class="kintro">${T("Formatierung gilt für die markierte Auswahl; dasselbe Kürzel hebt sie wieder auf. Ohne Auswahl wirkt sie auf das Wort am Cursor.", "Formatting applies to the selection, and the same shortcut takes it off again. Without a selection it acts on the word at the caret.")}${MAC ? T(" Strg heißt auf dem Mac ⌘.", " Ctrl is ⌘ on a Mac.") : ""}</p>
          <div class="kgrid">
            <dl>${hd("Formatieren", "Format")}
              ${row(T("Fett", "Bold"), k(chord("c", "B")))}
              ${row(T("Kursiv", "Italic"), k(chord("c", "I")))}
              ${row("Code", k(chord("c", "E")))}
              ${row("Link", k(chord("c", "K")))}
            </dl>
            <dl>${hd("Absätze", "Blocks")}
              ${row(T("Überschrift 2", "Heading 2"), k(hchord("2")))}
              ${row(T("Überschrift 3", "Heading 3"), k(hchord("3")))}
              ${row(T("Normaler Absatz", "Plain paragraph"), k(hchord("0")))}
              ${row(T("Zitat", "Quote"), k(chord("cs", "9")))}
              ${row(T("Liste", "List"), k(chord("cs", "8")))}
              ${row(T("Nummerierte Liste", "Numbered list"), k(chord("cs", "7")))}
            </dl>
            <dl>${hd("Listen und Zitate", "Lists and quotes")}
              ${row(T("Nächster Punkt", "Next item"), k("Enter"))}
              ${row(T("Liste beenden (leerer Punkt)", "End the list (empty item)"), k("Enter"))}
              ${row(T("Einrücken", "Indent"), k("Tab"))}
              ${row(T("Ausrücken", "Outdent"), k(shiftTab))}
            </dl>
            <dl>${hd("Einfügen", "Paste")}
              ${row(T("Einfügen, Formatierung als Markdown", "Paste, formatting as Markdown"), k(chord("c", "V")))}
              ${row(T("Nur Text einfügen", "Paste as plain text"), k(chord("cs", "V")))}
              ${row(T("Adresse über Auswahl = Link", "Address over selection = link"), k(chord("c", "V")))}
            </dl>
            <dl>${hd("Editor", "Editor")}
              ${row(T("Speichern", "Save"), k(chord("c", "S")))}
              ${row(T("Suchen und ersetzen", "Find and replace"), k(chord("c", "F")))}
              ${row(T("Fokus-Modus", "Focus mode"), k(MAC ? "⌥⇧F" : "Alt+Shift+F"))}
              ${row(T("Diese Liste", "This list"), k("F1"))}
            </dl>
          </div>
          <p class="knote">${T("Tab rückt nur in Listen ein. Wo das nicht geht (erster Punkt, dritte Ebene), springt der Fokus wie gewohnt weiter.", "Tab only indents in lists. Where it cannot (first item, third level), focus moves on as usual.")}</p>
        </div>
        <div class="keys-touch">
          <p class="kintro">${T("Text markieren, dann einen Knopf der Werkzeugleiste tippen. Derselbe Knopf hebt die Formatierung wieder auf. Die Leiste öffnest du mit „Format“.", "Select text, then tap a button on the toolbar. The same button takes the formatting off again. Open the toolbar with “Format”.")}</p>
          <dl>${touch}</dl>
        </div>
        <div class="picture-actions keys-foot"><span class="sp"></span><button type="button" class="xpbtn prim" data-keys-close>${T("Schließen", "Close")}</button></div>
      </div>`;
    $(".ed").appendChild(dialog);
    var from = null;
    dialog.onkeydown = function (e) { e.stopPropagation(); };
    [].forEach.call(dialog.querySelectorAll("[data-keys-close],[data-keys-x]"), function (b) { b.onclick = function () { dialog.close(); }; });
    dialog.onclose = function () {
      var back = from && document.contains(from) && !from.disabled && from.offsetParent !== null ? from : $("[data-keys-btn]");
      from = null;
      if (back && back.focus) back.focus();
    };
    return {
      open: function () { if (dialog.open) return; from = document.activeElement; dialog.showModal(); dialog.querySelector("#keys-title").focus(); },
      get isOpen() { return dialog.open; }
    };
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


  // Line diff from `a` (the current text) to `b` (a kept version): [{ t: "=" | "-" | "+", s }]. A "-" line is in the current
  // text only (a restore removes it), a "+" line is in the version only (a restore brings it back).
  function lineDiff(a, b) {
    var x = a.split("\n"), y = b.split("\n"), head = 0;
    while (head < x.length && head < y.length && x[head] === y[head]) head++;
    var tail = 0;
    while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++;
    var xs = x.slice(head, x.length - tail), ys = y.slice(head, y.length - tail), mid = [];
    if (xs.length * ys.length > 400000) {   // too big for the table: show the middle as one replaced block
      xs.forEach(function (l) { mid.push({ t: "-", s: l }); }); ys.forEach(function (l) { mid.push({ t: "+", s: l }); });
    } else {
      var n = xs.length, m = ys.length, w = m + 1, L = new Uint16Array((n + 1) * w), i, j;
      for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i * w + j] = xs[i] === ys[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
      i = 0; j = 0;
      while (i < n && j < m) {
        if (xs[i] === ys[j]) { mid.push({ t: "=", s: xs[i] }); i++; j++; }
        else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) mid.push({ t: "-", s: xs[i++] });
        else mid.push({ t: "+", s: ys[j++] });
      }
      while (i < n) mid.push({ t: "-", s: xs[i++] });
      while (j < m) mid.push({ t: "+", s: ys[j++] });
    }
    return x.slice(0, head).map(function (l) { return { t: "=", s: l }; }).concat(mid, x.slice(x.length - tail).map(function (l) { return { t: "=", s: l }; }));
  }
  var wordsOf = function (text) { return (String(text || "").match(/\S+/g) || []).filter(function (word) { return !/^([#*>-]+|\d+\.)$/.test(word); }).length; };

  function mount(el, ctx) {
    el.innerHTML = markup();
    var $ = function (s) { return el.querySelector(s); }, $$ = function (s) { return [].slice.call(el.querySelectorAll(s)); };
    var sec = document.getElementById("app-blog-edit");
    var st = { id: null, base: null, post: null, lang: "de", tags: [], dirty: false, inflight: null, timer: 0, ptimer: 0, ktimer: 0, keep: null, series: null, items: [], autoSlug: false, invalid: "" };
    var say = function (t) { $("[data-as]").textContent = t; };
    var field = function (n) { return el.querySelector("[name='" + n + "']"); };
    var isW = function () { return !!st.post && st.post.src === "writing"; };
    // Public windows listen to one event per backend. Never forward text, a slug or a preview URL.
    var notifyPublic = function (writing) { if (writing) document.dispatchEvent(new Event("nwebos:writing-changed")); else blogChanged(); };
    // Posts and writing drafts autosave. A live writing item is public on save, so it waits for Save or Ctrl+S.
    var autosaves = function () { return !isW() || st.post.status === "draft"; };
    var curSeries = function () { var id = st.post && st.post.series_id; return (st.series || []).find(function (s) { return s.id === id; }); };
    var blocked = function () { return isW() && st.post.kind === "story" && (!curSeries() || curSeries().status !== "live"); };
    var seriesName = function (s) { return s ? (en && s.title_en) || s.title_de : ""; };
    var addressOf = function (id) { return "/blog/admin" + (id ? (isWid(id) ? "/writing/" : "/") + id : ""); };

    /* the address of this window follows the open post (/blog/admin/<id>), so a reload or a saved window comes back to it */
    function setAddress(id) {
      if (!sec || !ctx.window.isConnected) return;
      sec.dataset.path = addressOf(id);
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
      if (n === "l") { hist.close(false); finder.close(); focusMode.set(false); $("[data-format]").setAttribute("aria-expanded", "false"); }
      $$("[data-ep]").forEach(function (b) {
        b.hidden = b.dataset.ep === "w" && !st.post;
        b.classList.toggle("on", b.dataset.ep === n);
        b.setAttribute("aria-pressed", String(b.dataset.ep === n));
      });
      $$("[data-panel-ed]").forEach(function (s) { s.hidden = s.dataset.panelEd !== n; });
      if (n === "w" && st.post) { preview(); outline.refresh(); }
    }
    function setView(view) {
      finder.close(); hist.close(false);
      $("[data-format]").setAttribute("aria-expanded", "false");
      $("[data-wide]").textContent = view === "pv" ? T("Zurück zum Text","Back to text") : T("Große Vorschau","Full preview");
      if (view !== "md" && focusMode.on()) focusMode.set(false);
      if (view === "pv") { readingHeader(); $("[data-pv]").scrollTop = 0; }
      $$("[data-edv]").forEach(function (b) {
        b.classList.toggle("on", b.dataset.edv === view);
        b.setAttribute("aria-pressed", String(b.dataset.edv === view));
      });
      $("[data-form]").dataset.view = view;
      $("[data-edview]").dataset.edview = view === "pv" ? "pv" : "md";
      if (view === "pv") preview();
    }
    function pill(status) {
      $(".ed").toggleAttribute("data-published", status === "published");
      $("[data-savenow]").setAttribute("aria-label", status === "published" ? T("Änderungen speichern","Save changes") : T("Entwurf speichern","Save draft"));
      // only the status changes that apply: a draft can be published, a published post withdrawn or taken back to draft
      $("[data-status='draft']").hidden = status === "draft"; $("[data-status='withdrawn']").hidden = status !== "published";
      var x = ST[status] || ST.draft;
      $$("[data-pill]").forEach(function (p) { p.className = "pill " + x[0]; p.textContent = x[1]; });
      $$("[data-publish]").forEach(function (b) { b.disabled = status === "published" || blocked(); b.textContent = status === "published" ? T("Veröffentlicht ✓", "Published ✓") : T("Veröffentlichen", "Publish"); }); }
    /* writing only: kind, series, chapter number and the "series is private" note live in the details */
    function nextChapter(seriesId, except) {
      return (st.items || []).filter(function (i) { return i.series_id === seriesId && String(i.id) !== String(except); }).reduce(function (m, i) { return Math.max(m, i.chapter || 0); }, 0) + 1;
    }
    function seriesNote() {
      var note = $("[data-series-note]"), s = curSeries(), on = blocked();
      note.hidden = !on;
      if (on) {
        $("span", note).textContent = !s ? T("Wähle eine Serie. Serien legst du unter Verwaltung › Texte & Kapitel an.", "Pick a series. Create series under Admin › Writing & chapters.")
          : s.review ? T("Diese Serie enthält frühere Veröffentlichungen. Prüfe sie unter Texte & Kapitel und bearbeite die Serie dort.", "This series contains earlier publications. Review them in Writing & chapters and edit the series there.")
          : T("Diese Serie ist privat. Gib zuerst die Serie frei. Entwürfe bleiben privat.", "This series is private. Enable it before publishing. Drafts stay private.");
        $("[data-enable-series]").hidden = !s || !!s.review;
      }
      $$("[data-publish]").forEach(function (b) { b.disabled = !st.post || st.post.status === "published" || on; });
      // Where the text can be read, once it is public
      var link = $("[data-view-writing]"), where = isW() ? writingPath(st.post) : "";
      link.hidden = !where;
      if (where) { link.href = where; link.textContent = T("Lesen", "Read") + " · " + where.replace(/^\/en/, ""); } else link.setAttribute("href", "#");
    }
    function fillDetails() {
      var w = isW(), p = st.post || {};
      $(".ed").dataset.src = w ? "writing" : "blog";
      field("title").maxLength = w ? 120 : 140;
      $("[data-live-note]").textContent = w ? T("Live · „Speichern“ (Strg+S) veröffentlicht die Änderungen.", "Live · Save (Ctrl+S) publishes your changes.")
        : T("Live · Änderungen werden automatisch veröffentlicht.", "Live · Autosave updates the public post.");
      if (!w) return;
      $$("[data-k]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.k === p.kind)); });
      var sel = field("series"); sel.replaceChildren();
      (st.series || []).forEach(function (s) { var o = document.createElement("option"); o.value = s.id; o.textContent = seriesName(s) + (s.status !== "live" ? " · " + T("privat", "private") : ""); sel.appendChild(o); });
      if (p.series_id != null) sel.value = String(p.series_id);
      field("chapter").value = p.chapter || "";
      $("[data-serf]").hidden = $("[data-chf]").hidden = p.kind !== "story";
      seriesNote();
    }
    // What stops a writing item from being stored. Empty means it can be saved.
    function invalid() {
      var p = st.post;
      if (!isW()) return "";
      if (!String(p.title_de || "").trim()) return T("Titel (DE) fehlt", "German title missing");
      if (!SLUG.test(p.slug || "")) return T("Adresse fehlt oder ist ungültig (a-z, 0-9, -)", "address missing or invalid (a-z, 0-9, -)");
      if (p.kind === "story" && !p.series_id) return T("Serie fehlt", "series missing");
      if (p.kind === "story" && !(p.chapter >= 1)) return T("Kapitelnummer fehlt", "chapter number missing");
      return "";
    }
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
      hist.redraw(); outline.redraw();
    }
    function collect() {
      var p = st.post; p["title_" + st.lang] = field("title").value; p["summary_" + st.lang] = field("summary").value; p["body_" + st.lang] = field("body").value;
      p.slug = field("slug").value.trim(); p.tags = st.tags.slice();
      if (isW()) {
        p.series_id = p.kind === "story" ? (+field("series").value || null) : null;
        p.chapter = p.kind === "story" ? (parseInt(field("chapter").value, 10) || null) : null;
      }
    }
    function payload() {
      var p = st.post;
      if (isW()) return { base: st.base, src: "writing", kind: p.kind, series_id: p.series_id, chapter: p.chapter, slug: p.slug, tags: p.tags, title_de: p.title_de || "", title_en: p.title_en || "", body_de: p.body_de || "", body_en: p.body_en || "" };
      return { base: st.base, slug: p.slug, category: p.category, tags: p.tags, title_de: p.title_de || "", summary_de: p.summary_de || "", body_de: p.body_de || "", title_en: p.title_en || "", summary_en: p.summary_en || "", body_en: p.body_en || "" };
    }
    // The PATCH body for a writing item; `base` is its version. Empty English fields are null, not "".
    function writingBody(snap) {
      var o = { version: snap.base, kind: snap.kind, series_id: snap.kind === "story" ? snap.series_id : null, chapter: snap.kind === "story" ? snap.chapter : null,
        slug: snap.slug, tags: snap.tags, title_de: snap.title_de, title_en: snap.title_en || null, body_de: snap.body_de, body_en: snap.body_en || null };
      if (snap.snapshot) o.snapshot = true;
      return o;
    }
    // Both backends answer {s, ok, base, err, item}: the next base, or why not.
    function put(id, body) {
      if (body.src === "writing") {
        return call("PATCH", "/writing/" + id, writingBody(body), ADMIN_API).then(function (r) {
          var it = r.j && r.j.item;
          return { s: r.s, ok: r.s === 200 && !!it && Number.isSafeInteger(it.version), base: it && it.version, item: it, err: r.j && r.j.error, j: r.j || {} };
        });
      }
      return call("PUT", "/posts/" + id, body).then(function (r) {
        return { s: r.s, ok: r.s === 200 && !!r.j.ok && Number.isSafeInteger(r.j.updated_at), base: r.j.updated_at, err: r.j.error, j: r.j };
      });
    }
    function adopt(item) { if (!item || !isW()) return; st.post.updated_at = item.updated_at; st.post.version = item.version; st.post.status = WST[item.status] || st.post.status; }
    function conflict(on) { $("[data-conflict]").hidden = !on; }
    // save() resolves true only when the text it sent is stored; a call during a save waits for it. A live writing
    // item is only sent by an explicit save (`force`: the Save button, Ctrl+S, keep my version).
    function save(force) {
      if (st.inflight) return st.inflight.then(function () { return save(force); });
      if (!st.post) return Promise.resolve(true);
      if (st.base === null) return Promise.resolve(false);   // conflict: nothing is written from this tab
      if (!st.dirty) return Promise.resolve(true);
      if (!force && !autosaves()) return Promise.resolve(true);
      var problem = invalid();
      st.invalid = problem;
      if (problem) { say(T("Noch nicht gespeichert: ", "Not saved yet: ") + problem); return Promise.resolve(false); }
      st.dirty = false; say(T("Speichert …", "Saving …"));
      var snap = st.snap; st.snap = false;   // a restore asks the server to keep the text it replaces, whatever the five-minute rule says
      var body = payload(), id = st.id, writing = isW(), wasPublic = st.post.status === "published";
      if (snap) body.snapshot = true;
      st.inflight = put(id, body).then(function (r) {
        st.inflight = null;
        if (!r.ok && snap) st.snap = true;   // not stored: the retry still asks for the snapshot
        if (r.ok && wasPublic) notifyPublic(writing);
        if (id !== st.id) return r.ok;   // another post was opened meanwhile: this answer must not touch it (Gatekeeper #119)
        if (r.ok) {
          st.base = r.base; adopt(r.item);
          if (!writing) { savedSlug = body.slug.toLowerCase(); cover.sync(st.post, savedSlug); }
          dropDraft(id);
          say((writing && force ? T("✓ Gespeichert · ", "✓ Saved · ") : T("✓ Automatisch gespeichert · ", "✓ Autosaved · ")) + hm(new Date()));
          // A pending save can change the live address after the author opens Posts.
          if (alive() && $(".ed").dataset.paneEd === "l") list();
          if (writing && alive()) seriesNote();
          if (st.dirty && autosaves()) schedule();
          return true;
        }
        if (r.s === 409 && r.err === "private_series") {
          st.dirty = true; var series = curSeries(); if (series) { series.status = "draft"; series.review = true; }
          seriesNote(); say(T("Diese Serie ist privat. Bitte prüfe die Serie.", "This series is private. Check the series settings.")); return false;
        }
        if (r.s === 409 && r.err === "conflict") { st.base = null; st.keep = body; conflict(true); say(T("Nicht gespeichert: Konflikt", "Conflicting edits")); return false; }
        st.dirty = true;
        if (writing && r.s === 400) {
          var fields = r.j.fields || [];
          if (r.j.taken && fields[0] === "slug" && st.autoSlug) {   // the title's address is used by another text: add a short suffix once
            st.post.slug = (slugify(field("title").value) || "text").slice(0, 74) + "-" + Math.random().toString(36).slice(2, 6); field("slug").value = st.post.slug;
            st.dirty = true; schedule(); return false;
          }
          say(r.j.taken ? (fields[0] === "chapter" ? T("Kapitel " + body.chapter + " gibt es in dieser Serie schon.", "Chapter " + body.chapter + " already exists in this series.") : T("Diese Adresse gibt es schon.", "This address is already taken."))
            : T("Bitte prüfen: ", "Please check: ") + fields.join(", "));
          return false;
        }
        if (r.s === 413) { say(T("Zu lang zum Speichern", "Too long to save")); return false; }
        say(T("Nicht gespeichert: ", "Unable to save · ") + (r.err || r.s)); return false;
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
      return flush().then(function (ok) {
        // An unfinished writing draft (no title or address yet) and a live writing item stay local; nothing is lost.
        if (!ok && st.invalid) { keepDraft(); return true; }
        if (ok && st.post && st.dirty && !autosaves()) keepDraft();
        if (!ok) { keepDraft(); say(T("Erst speichern: der Text ist noch nicht gespeichert (Konflikt oder offline).", "Resolve the conflict or reconnect to save your changes.")); }
        return ok;
      });
    }
    function flush(force) { clearTimeout(st.timer); return save(force).then(function (ok) { return ok && ((st.dirty && (force || autosaves())) || st.inflight) ? flush(force) : ok; }); }
    function schedule() { clearTimeout(st.timer); st.timer = setTimeout(save, 1500); }
    // Writing items also keep their unsent text in this browser from the first keystroke (it is dropped when stored).
    function keepSoon() { clearTimeout(st.ktimer); st.ktimer = setTimeout(function () { if (alive()) keepDraft(); }, 700); }
    function changed() {
      if (!st.post) return;
      if (isW() && st.autoSlug && st.post.status === "draft" && st.lang === "de" && slugify(field("title").value)) field("slug").value = slugify(field("title").value);
      collect(); st.dirty = true;
      if (!isW()) { say(T("Ungespeichert …", "Unsaved …")); schedule(); return; }
      seriesNote(); keepSoon(); st.invalid = invalid();
      if (!autosaves()) { clearTimeout(st.timer); say(T("Ungespeichert · Strg+S oder „Speichern“", "Unsaved · Ctrl+S or Save")); return; }
      if (st.invalid) { clearTimeout(st.timer); say(T("Noch nicht gespeichert: ", "Not saved yet: ") + st.invalid); return; }
      say(T("Ungespeichert …", "Unsaved …")); schedule();
    }
    function saveNow() {
      return flush(true).then(function (ok) {
        if (!ok && st.invalid) return ok;
        if (!(ok && isW())) say(ok ? T("✓ Gespeichert · ", "✓ Saved · ") + hm(new Date()) : T("Nicht gespeichert (Konflikt oder offline)", "Unsaved. Check your connection or resolve the conflict."));
        return ok;
      });
    }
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
      // Nobody sees it (a phone on the text, the preview beside the text switched off, another tab of the window):
      // no request. It renders when it is shown again (setView, pane, the toggle).
      if (!$("[data-pv]").getClientRects().length) return;
      if (!body.trim()) { output.textContent = T("Noch kein Text.", "No text yet."); return; }
      st.ptimer = setTimeout(function () {
        call("POST", "/render", isW() ? { md: body, kind: "writing" } : { md: body }).then(function (r) {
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
    function ensureSeries(fresh) {
      if (st.series && !fresh) return Promise.resolve();
      return call("GET", "/series", null, ADMIN_API).then(function (r) { st.series = r.s === 200 && Array.isArray(r.j.items) ? r.j.items : []; }, function () { st.series = []; });
    }
    // One document from either backend, in the field names of a post.
    function fetchDoc(id) {
      if (!isWid(id)) return call("GET", "/posts/" + id);
      return Promise.all([call("GET", "/writing/" + id, null, ADMIN_API), ensureSeries(true)]).then(function (a) {
        return a[0].s === 200 && a[0].j.item ? { s: 200, j: fromItem(a[0].j.item) } : { s: a[0].s, j: a[0].j || {} };
      });
    }
    function load(id, language) {
      const request = ++loadRequest;
      say(T("Lädt …", "Loading …"));
      return fetchDoc(id).then(function (r) {
        if (!alive() || request !== loadRequest) return;
        if (r.s !== 200) { say(T("Fehler: ", "Error · ") + (r.j.error || r.s)); return; }
        var w = r.j.src === "writing";
        hist.reset(); st.snap = false;
        st.id = id; st.post = r.j; st.base = w ? r.j.version : r.j.updated_at; st.tags = (r.j.tags || []).slice();
        st.lang = (language || (en ? "en" : "de")) === "en" && r.j.title_en && (!w || r.j.body_en) ? "en" : "de"; st.dirty = false; st.keep = null; st.autoSlug = false; st.invalid = ""; conflict(false);
        field("slug").value = savedSlug = r.j.slug || ""; cover.sync(st.post, savedSlug); fillDetails(); drawTags(); pill(r.j.status); showLang();
        $("[data-form]").hidden = false; $("[data-empty]").hidden = true; $$("[data-plink]").forEach(function (b) { b.disabled = w; }); $("[data-savebtn]").disabled = false;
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
        language: st.lang, body: field("body").value, tags: st.tags,
        kind: isW() ? st.post.kind : undefined, chapter: isW() ? parseInt(field("chapter").value, 10) || undefined : undefined,
        series: isW() ? (curSeries() || {}).slug : undefined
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
          mode: "blog", lang: en ? "en" : "de", signal: imports, file, items: (st.posts || []).filter(function (p) { return p.src !== "writing"; }),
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
    // Posts and writing items in one list. A failing writing endpoint never hides the posts.
    function list() {
      var version = ++listRequest;
      return Promise.all([call("GET", "/posts"), call("GET", "/series", null, ADMIN_API), call("GET", "/writing?brief=1", null, ADMIN_API)]).then(function (a) {
        if (!alive() || version !== listRequest) return;
        var r = a[0];
        if (r.s !== 200) { say(T("Fehler: ", "Error · ") + (r.j.error || r.s)); return; }
        if (a[1].s === 200 && Array.isArray(a[1].j.items)) st.series = a[1].j.items;
        st.items = a[2].s === 200 && Array.isArray(a[2].j.items) ? a[2].j.items : [];
        st.posts = r.j.posts.concat(st.items.map(fromItem));
        $("[data-count]").textContent = st.posts.length; drawRows(); order.refresh();
      });
    }
    var kindOf = function (p) { return p.src === "writing" ? p.kind : "post"; };
    var seriesOf = function (p) { return (st.series || []).find(function (s) { return s.id === p.series_id; }); };
    // Where a writing item is public (empty while it is a draft or in a private series).
    function writingPath(p) {
      var series = seriesOf(p);
      if (p.status !== "published" || (p.kind === "story" && (!series || series.status !== "live"))) return "";
      return (en ? "/en" : "") + "/writing/" + (p.kind === "story" ? encodeURIComponent(series.slug) + "/" + p.chapter : encodeURIComponent(p.slug));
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
      // The kind filter appears once there is a short text or a chapter next to the posts.
      const kf = $("[data-kf]"), kinds = new Set(posts.map(kindOf));
      kf.hidden = kinds.size < 2 && !kf.value;
      const kind = kf.value;
      $$("[data-lc]").forEach(function (e) { var k = e.dataset.lc; e.textContent = posts.filter(function (p) { return !k || p.status === k; }).length; });
      var tb = $("[data-rows]");
      // A late list response can land after the file dialog has returned focus.
      const active = document.activeElement;
      const attr = tb.contains(active) && ["data-replace-post", "data-edit", "data-delete-post", "data-id", "href"].find(a => active.hasAttribute(a));
      const key = attr && active.getAttribute(attr);
      tb.replaceChildren();
      posts.filter(function (p) { return (!f || p.status === f) && (!kind || kindOf(p) === kind) && (!q || ((p.title_de || "") + " " + (p.title_en || "") + " " + (p.tags || []).join(" ") + " " + p.slug).toLowerCase().indexOf(q) >= 0); }).sort(orderRows.bind(null, $("[data-order]").value)).forEach(function (p) {
          var x = ST[p.status] || ST.draft, tr = document.createElement("tr"), w = p.src === "writing", base = w ? p.version : p.updated_at;
          // Posts: Withdraw / Publish. Writing: Back to draft / Publish (a chapter of a private series cannot go live).
          var toggle = w ? (p.status === "published" ? ["draft", T("Zurück zu Entwurf", "Back to draft")] : (p.kind === "story" && (seriesOf(p) || {}).status !== "live") ? null : ["published", T("Veröffentlichen", "Publish")])
            : p.status === "published" ? ["withdrawn", T("Zurückziehen", "Withdraw")] : p.status === "withdrawn" ? ["published", T("Veröffentlichen", "Publish")] : null;
          tr.innerHTML = "<td><b></b></td><td><span class=\"pill " + x[0] + "\">" + x[1] + "</span></td><td>" + esc([LEGACY[p.category], ...(p.tags || [])].filter(Boolean).join(", ") || "—") + "</td><td>" + esc(when(p.updated_at)) + '</td><td class="acts"><button type="button" class="xpbtn" data-edit="' + esc(p.id) + '">' + T("Bearbeiten", "Edit") + '</button>' + (toggle ? '<button type="button" class="xpbtn" data-row-status="' + toggle[0] + '" data-id="' + esc(p.id) + '" data-base="' + esc(base) + '">' + toggle[1] + '</button>' : "") + '</td>';
          const title = tr.querySelector("b");
          title.textContent = displayTitle(p);
          if (w) {   // what it is: a short text or "Chapter 3 · Series"
            const what = document.createElement("small");
            what.className = "edkind"; what.dataset.rowKind = p.kind;
            what.textContent = p.kind === "story" ? T("Kapitel ", "Chapter ") + p.chapter + " · " + (seriesName(seriesOf(p)) || "—") : T("Kurztext", "Short text");
            title.after(document.createElement("br"), what);
          }
          if (!w) {
            const revise = document.createElement("button");
            revise.type = "button";
            revise.className = "xpbtn file-revise";
            revise.dataset.replacePost = p.id;
            revise.textContent = T("Aus Datei aktualisieren…", "Update from file…");
            revise.setAttribute("aria-label", revise.textContent + " · " + displayTitle(p));
            tr.querySelector(".acts").append(revise);
          }
          const where = w ? writingPath(p) : p.status === "published" && p.slug ? (en ? "/en/blog/" : "/blog/") + encodeURIComponent(p.slug) : "";
          if (where) {
            var live = document.createElement("a");
            live.className = "xpbtn";
            live.setAttribute("data-live", "");
            live.setAttribute("data-fresh", "");
            live.href = where;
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
      clearTimeout(st.timer); clearTimeout(st.ptimer); clearTimeout(st.ktimer);
      ++previewVersion;
      finder.reset();
      hist.reset();
      Object.assign(st, { id:null, post:null, base:null, keep:null, tags:[], dirty:false, autoSlug:false, invalid:"", snap:false });
      $(".ed").dataset.src = "blog";
      savedSlug = "";
      for (const name of ["title", "body", "summary", "slug"]) field(name).value = "";
      $("[data-rendered]").replaceChildren();
      readingHeader(); cover.sync({}, ""); conflict(false);
      $("[data-form]").hidden = true;
      $("[data-empty]").hidden = false;
      $$("[data-plink]").forEach(b => { b.disabled = true; }); $("[data-savebtn]").disabled = true;
      $$("[data-publish]").forEach(b => { b.disabled = true; });
      setAddress(null); pane("l");
    }
    let deleting = false;
    async function deletePost(id) {
      if (!id || deleting) return;
      const current = st.id === id;
      const post = current ? st.post : st.posts?.find(p => p.id === id);
      if (!post) return;
      const w = post.src === "writing";
      const base = current ? st.base : (w ? post.version : post.updated_at);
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
        const publicNote = post.status === "published" ? (w ? T(" Mit „Zurück zu Entwurf“ nimmst du den Text stattdessen offline.", " Use Back to draft to take it offline and keep a copy.")
          : T(" Mit „Zurückziehen“ kannst du den Beitrag stattdessen offline nehmen.", " Use Withdraw to take it offline and keep a copy.")) : "";
        const ok = await NwebOS.ask({
          title: draft ? T("Entwurf löschen?", "Delete draft?") : w ? T("Text löschen?", "Delete text?") : T("Beitrag löschen?", "Delete post?"),
          text: (w ? T("„" + name + "“ wird mit beiden Sprachfassungen endgültig gelöscht.", "Permanently delete “" + name + "” in both languages?")
            : T("„" + name + "“ wird mit beiden Sprachfassungen, Titelbild, Reaktionen und Lesefortschritt endgültig gelöscht.",
                  "Permanently delete “" + name + "” in both languages, including its cover, reactions and reading progress?")) + publicNote,
          no: T("Behalten", "Keep"), yes: T("Endgültig löschen", "Delete permanently"), danger: true
        });
        if (!ok || !alive() || (current && (st.id !== id || st.base !== base))) return;
        ++loadRequest;
        $(".ed").inert = true;
        const r = await (w ? call("DELETE", "/writing/" + id, { version:base }, ADMIN_API) : call("DELETE", "/posts/" + id, { base, confirm:id })).catch(() => ({ s:0 }));
        if (!(r.s === 200 && (w ? r.j.deleted === 1 : r.j.ok && r.j.deleted === id))) {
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
        notifyPublic(w);
        if (!alive()) return;
        if (st.id === id) clearEditor();
        st.posts = (st.posts || []).filter(p => p.id !== id);
        $("[data-count]").textContent = st.posts.length;
        drawRows();
        say(draft ? T("Entwurf gelöscht", "Draft deleted") : w ? T("Text gelöscht", "Text deleted") : T("Beitrag gelöscht", "Post deleted"));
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
    // A writing item changes status in the same PATCH that stores its text (live = "published", draft = "draft").
    function setStatusWriting(status) {
      var id = st.id;
      if (st.base === null) { say(T("Status nicht geändert: Konflikt", "Conflicting edits. Status unchanged.")); return Promise.resolve(); }
      collect();
      if (status === "published" && blocked()) { seriesNote(); say(T("Gib zuerst die Serie frei.", "Enable the series first.")); return Promise.resolve(); }
      var problem = invalid();
      if (problem) { say(T("Status nicht geändert: ", "Status unchanged · ") + problem); return Promise.resolve(); }
      var btns = $$("[data-publish], [data-status]"); btns.forEach(function (b) { b.disabled = true; });
      var done = function () { if (st.id === id) { btns.forEach(function (b) { b.disabled = false; }); pill(st.post.status); seriesNote(); } };
      clearTimeout(st.timer);
      var snap = false;
      return (st.inflight || Promise.resolve()).then(function () {
        var body = payload(), was = st.post.status; snap = st.snap;
        st.dirty = false; st.snap = false;
        return call("PATCH", "/writing/" + id, Object.assign(writingBody(body), { status: WBACK[status] }, snap ? { snapshot: true } : {}), ADMIN_API).then(function (r) {
          var it = r.j && r.j.item, confirmed = r.s === 200 && !!it && it.status === WBACK[status];
          if (confirmed && (was === "published" || status === "published")) notifyPublic(true);
          if (!alive() || id !== st.id) return;
          if (confirmed) {
            st.base = it.version; adopt(it); dropDraft(id); pill(status); list();
            say("Status: " + ST[status][1]);
            if (status === "published") NwebOS.toast("ok", T("Veröffentlicht", "Published"), T("Der Text ist jetzt im Texte-Fenster und im Feed.", "The text is now in the Writing window and the feed."));
            return;
          }
          st.dirty = true; if (snap) st.snap = true;
          if (r.s === 409 && r.j.error === "private_series") { var series = curSeries(); if (series) { series.status = "draft"; series.review = true; } seriesNote(); say(T("Diese Serie ist privat. Bitte prüfe die Serie.", "This series is private. Check the series settings.")); }
          else if (r.s === 409) { st.base = null; st.keep = body; conflict(true); say(T("Status nicht geändert: Konflikt", "Conflicting edits. Status unchanged.")); }
          else if (r.s === 400) say(T("Status nicht geändert. Bitte prüfen: ", "Status unchanged. Please check: ") + (r.j.fields || []).join(", "));
          else say(T("Status nicht geändert: ", "Status unchanged · ") + (r.j.error || r.s));
        });
      }).catch(function () { st.dirty = true; if (snap) st.snap = true; say(T("Status nicht geändert (offline?)", "Check your connection. Status unchanged.")); }).then(done, done);
    }
    function setStatus(status) {
      if (isW()) return setStatusWriting(status);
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

    // A new short text or chapter is stored at once as a private draft (a placeholder title and address: the server
    // wants both). The address follows the title until it is edited by hand.
    function createWriting(kind, button) {
      button.disabled = true;
      return leave().then(function (ok) {
        if (!ok) { button.disabled = false; return; }
        return ensureSeries().then(function () {
          var series = (st.series || []).find(function (s) { return s.status === "live"; }) || (st.series || [])[0];
          if (kind === "story" && !series) { button.disabled = false; say(T("Lege zuerst unter Verwaltung › Texte & Kapitel eine Serie an.", "Create a series first under Admin › Writing & chapters.")); return; }
          var rand = Math.random().toString(36).slice(2, 7);
          var body = { kind: kind, slug: (kind === "story" ? "kapitel-" : "text-") + rand, title_de: kind === "story" ? "Neues Kapitel" : "Neuer Kurztext", body_de: "", tags: [], status: "draft" };
          if (kind === "story") { body.series_id = series.id; body.chapter = nextChapter(series.id); }
          return call("POST", "/writing", body, ADMIN_API).then(function (r) {
            button.disabled = false;
            if (r.s === 201 && r.j.item) {
              var id = String(r.j.item.id);
              return Promise.all([list(), load(id)]).then(function () {
                if (!alive() || st.id !== id) return;
                st.autoSlug = true; field("title").focus(); field("title").select();
              });
            }
            say(T("Nicht angelegt: ", "Could not create: ") + (r.j.taken ? T("Kapitelnummer oder Adresse vergeben", "chapter number or address taken") : r.j.error || r.s) + (r.s === 401 || r.s === 403 ? T(" (bitte neu anmelden)", " (sign in again)") : ""));
          }, function () { button.disabled = false; say(T("Nicht angelegt (offline?)", "Could not create. Check your connection.")); });
        });
      });
    }
    async function enableSeries() {
      var series = curSeries(), button = $("[data-enable-series]");
      if (!series || series.status === "live" || button.disabled) return;
      var ok = await NwebOS.ask({
        title: T("Serie freigeben?", "Enable series?"),
        text: T("Du kannst dann einzelne Kapitel von „" + seriesName(series) + "“ veröffentlichen. Alle Entwürfe bleiben privat.",
          "You can then publish individual chapters of “" + seriesName(series) + "”. All drafts stay private."),
        yes: T("Serie freigeben", "Enable series"), no: T("Abbrechen", "Cancel")
      });
      if (!ok || !alive() || series !== curSeries()) return;
      button.disabled = true;
      var r = await call("PATCH", "/series/" + series.id, { version: series.version, status: "live", onlyDrafts: true }, ADMIN_API);
      button.disabled = false;
      if (!alive()) return;
      if (r.s === 200 && r.j.item && r.j.item.status === "live") {
        Object.assign(series, r.j.item); NwebOS.toast("ok", T("Serie freigegeben", "Series enabled"), T("Dein Kapitel ist noch privat.", "Your chapter is still private."));
      } else if (r.j.error === "series_has_publications") series.review = true;
      else NwebOS.toast("err", "Editor", r.s === 409 ? T("Serie geändert. Öffne den Text erneut.", "Series changed. Reopen this text.") : T("Serie nicht freigegeben. Versuche es erneut.", "Couldn’t enable the series. Try again."));
      fillDetails();
      if (!blocked()) $("[data-publish]").focus({ preventScroll: true });
    }

    // Pictures: the toolbar button, a paste or a drop open one dialog. The Markdown goes in where the cursor was.
    var pictureAt = null;
    const pictures = pictureTools($, uploadPicture, insertPicture);
    const keysDlg = keysSheet($);
    async function uploadPicture(blob, alt) {
      if (!st.post || !st.id) return { error: T("Öffne zuerst einen Text.", "Open a text first.") };
      const res = await fetch(API + "/images?" + (isW() ? "item=" : "post=") + encodeURIComponent(st.id), {
        method: "PUT", credentials: "same-origin",
        headers: { "Content-Type": "image/jpeg", "X-Image-Alt": encodeURIComponent(alt) }, body: blob,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) return { url: data.url, alt: data.alt };
      if (res.status === 413 || data.error === "too_large") return { error: T("Dieses Bild ist zu groß.", "This picture is too large.") };
      if (data.error === "too_many") return { error: T("Dieser Text hat schon 60 Bilder.", "This text already has 60 pictures.") };
      if (res.status === 404) return { error: T("Text nicht gefunden. Lade ihn neu.", "Text not found. Reload it.") };
      if (res.status === 401 || res.status === 403) return { error: T("Bitte melde dich neu an.", "Sign in again.") };
      return { error: T("Das Bild wurde nicht akzeptiert. Versuche ein anderes.", "The picture wasn’t accepted. Try another one.") };
    }
    function insertPicture(url, alt) {
      var ta = field("body"), at = pictureAt || { start: ta.selectionStart, end: ta.selectionEnd };
      var start = Math.min(at.start, ta.value.length), end = Math.min(at.end, ta.value.length);
      var before = ta.value.slice(0, start), after = ta.value.slice(end);
      var lead = !start || /\n\n$/.test(before) ? "" : /\n$/.test(before) ? "\n" : "\n\n";
      var trail = !after ? "\n" : /^\n\n/.test(after) ? "" : /^\n/.test(after) ? "\n" : "\n\n";
      var text = lead + "![" + String(alt || "").replace(/[\[\]\r\n]+/g, " ").trim() + "](" + url + ")" + trail;
      insertText(ta, start, end, text);
      ta.setSelectionRange(start + text.length, start + text.length);
      pictureAt = null; ta.focus();
      say(T("Bild eingefügt", "Picture inserted"));
    }
    function openPicture(file) {
      var ta = field("body");
      if (!st.post) return;
      pictureAt = { start: ta.selectionStart, end: ta.selectionEnd };
      pictures.open(file, ta.value.slice(pictureAt.start, pictureAt.end).replace(/\s+/g, " ").slice(0, 160));
    }
    var firstImage = function (list) { return [].slice.call(list || []).find(function (f) { return /^image\//.test(f.type); }); };
    // The pure text logic (paste conversion, toggles, list keys) is a module of its own so Node can test it. It is a few KiB
    // and loads at mount; a key pressed before it arrives keeps its native job.
    var TX = null, txLoad = import("/design/editor-text.js" + stamp).then(function (m) { TX = m; return m; }, function () { return null; });
    var plainAt = 0;   // Ctrl+Shift+V was pressed a moment ago: the next paste is plain text
    // Apply an edit from editor-text.js as one native undo step, then set the selection it asks for.
    function applyEdit(ta, edit) {
      var v = ta.value, e = TX.shrinkEdit(v, edit);
      insertText(ta, e.from, e.to, e.text);
      ta.setSelectionRange(edit.sel[0], edit.sel[1]);
    }
    // Bold, italic and code buttons show whether the selection (or the word at the caret) already has that style: the
    // toggle would take it off, which is exactly when it removes characters.
    var pressSync = 0;
    function syncTools() {
      pressSync = 0;
      var ta = field("body"); if (!TX || !ta) return;
      ["bold", "italic", "code"].forEach(function (kind) {
        var b = $('[data-md-ins="' + KIND_INDEX[kind] + '"]'); if (!b) return;
        var on = false;
        try { var ed = TX.toggleInline(ta.value, ta.selectionStart, ta.selectionEnd, kind, ""); on = !!ed && ed.text.length < ed.to - ed.from; } catch (err) { on = false; }
        b.setAttribute("aria-pressed", String(on));
      });
    }
    var soonTools = function () { if (!pressSync) pressSync = requestAnimationFrame(syncTools); };
    ["keyup", "mouseup", "touchend", "input", "focus", "select"].forEach(function (n) { field("body").addEventListener(n, soonTools); });
    st.onsel = function () { if (document.activeElement === field("body")) soonTools(); };
    document.addEventListener("selectionchange", st.onsel);
    txLoad.then(soonTools);
    field("body").addEventListener("paste", function (e) {
      var ta = e.target, cd = e.clipboardData;
      if (!cd) return;
      var text = cd.getData("text/plain") || "";
      // Copying from Word, Excel or a web page puts a rendered picture next to the text: text wins, only a bare picture opens the dialog.
      var f = firstImage(cd.files);
      if (f && !text.trim() && !cd.getData("text/html")) { e.preventDefault(); openPicture(f); return; }
      var plain = Date.now() - plainAt < 2000; plainAt = 0;
      if (plain || !TX) return;   // plain text is the browser's own paste: newlines, tabs and undo stay native
      try {
        var s = ta.selectionStart, en2 = ta.selectionEnd, edit = TX.pasteUrlOverSelection(ta.value, s, en2, text);
        if (!edit) {
          var html = cd.getData("text/html");
          if (html) {
            var md = TX.pasteMarkdown(html, text, function (h) { return new DOMParser().parseFromString(h, "text/html").body; });
            if (md) edit = TX.pasteEdit(ta.value, s, en2, md);
            else if (!text && f) { e.preventDefault(); openPicture(f); return; }
          }
        }
        if (edit) { e.preventDefault(); applyEdit(ta, edit); say(T("Eingefügt", "Pasted")); }
      } catch (err) { /* anything unexpected: the browser pastes the plain text */ }
    });
    var hasFiles = function (e) { return !!e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], "Files") >= 0; };
    field("body").addEventListener("dragover", function (e) { if (hasFiles(e)) e.preventDefault(); });
    field("body").addEventListener("drop", function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      var f = firstImage(e.dataTransfer.files);
      if (f) openPicture(f); else say(T("Das ist kein Bild.", "That isn’t a picture."));
    });

    // Toolbar buttons and shortcuts. Everything works on the selection and toggles (editor-text.js): the same press
    // takes the style off again. One insertText, so one Ctrl+Z undoes it.
    function format(index) {
      var kind = TOOLS[index][0], ta = field("body");
      if (kind === "image") { openPicture(null); return; }
      if (!TX) { txLoad.then(function () { if (TX) format(index); }); return; }
      var v = ta.value, s = ta.selectionStart, e = ta.selectionEnd, ph = PLACEHOLDER[kind], edit;
      if (kind === "bold" || kind === "italic" || kind === "code") edit = TX.toggleInline(v, s, e, kind, ph);
      else if (kind === "link") edit = TX.makeLink(v, s, e, ph);
      else edit = TX.toggleLines(v, s, e, kind, ph);
      if (edit) applyEdit(ta, edit);
      $("[data-format]").setAttribute("aria-expanded", "false");
      ta.focus();
    }
    function paragraph() {
      var ta = field("body");
      if (!TX) return;
      var edit = TX.toggleLines(ta.value, ta.selectionStart, ta.selectionEnd, "p", "");
      if (edit) applyEdit(ta, edit);
    }
    var KIND_INDEX = {}; TOOLS.forEach(function (t, i) { KIND_INDEX[t[0]] = i; });
    // Keys in the text field. Returns true when it handled the key. Ctrl on Windows and Linux, Cmd on a Mac. Digits are
    // read from e.code so a German keyboard (Shift+7 is "/") works. AltGr is Ctrl+Alt on Windows and types { } [ ] ² ³,
    // so Ctrl+Alt combos stand aside when it is down; the advertised heading keys are the Ctrl+Shift twins for that reason.
    function editorKey(e) {
      if (!TX || e.target !== field("body")) return false;
      if (e.isComposing || e.keyCode === 229) return false;   // an IME candidate is being committed (Safari reports the Enter after compositionend)
      var mod = MAC ? e.metaKey : e.ctrlKey, ta = e.target, v = ta.value, s = ta.selectionStart, en2 = ta.selectionEnd, edit;
      if (!mod && !e.altKey) {
        if (e.key === "Tab") edit = TX.onTab(v, s, en2, e.shiftKey);
        else if (e.key === "Enter" && !e.shiftKey) edit = TX.onEnter(v, s, en2);
        if (!edit) return false;
        e.preventDefault(); applyEdit(ta, edit); return true;
      }
      if (!mod) return false;
      var digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code || ""), d = digit && digit[1], kind = null;
      if (!e.altKey && !e.shiftKey) {
        var k = e.key.toLowerCase();
        if (k === "b" || k === "i" || k === "k" || k === "e") kind = { b: "bold", i: "italic", k: "link", e: "code" }[k];
        else if (k === "/") { e.preventDefault(); keysDlg.open(); return true; }   // an unadvertised alias of F1; with Shift it is Ctrl+Shift+7 (numbered list) on a German keyboard
      } else if (e.shiftKey && !e.altKey) {
        if (e.code === "KeyV") { plainAt = Date.now(); return false; }   // the browser pastes plain text; the paste handler stays out of it
        if (d === "7") kind = "ol"; else if (d === "8") kind = "ul"; else if (d === "9") kind = "quote";
        else if (d === "2" && !MAC) kind = "h2"; else if (d === "3" && !MAC) kind = "h3"; else if (d === "0" && !MAC) kind = "p";
      } else if (e.altKey && !e.shiftKey && !(e.getModifierState && e.getModifierState("AltGraph"))) {
        if (!MAC && e.key.length === 1 && !/\d/.test(e.key)) return false;   // AltGr typed a character
        if (d === "2") kind = "h2"; else if (d === "3") kind = "h3"; else if (d === "0") kind = "p";
      }
      if (!kind) return false;
      e.preventDefault();
      if (kind === "p") paragraph(); else format(KIND_INDEX[kind]);
      return true;
    }

    /* History (docs/editor.md): the server keeps the text each save replaces (src/text-versions.js). The list shows the
       versions of the language on screen, a click shows a line diff against the text in the editor, and a restore puts
       the version into the editor and saves it, so it is one more save and the text it replaced is itself in the history. */
    var hist = (function () {
      var panel = $("[data-hist]"), list = $("[data-hist-list]"), note = $("[data-hist-note]"), hint = $("[data-hist-hint]"), diff = $("[data-hist-diff]");
      var go = $("[data-hist-restore]"), stop = $("[data-hist-cancel]"), toggle = $("[data-history]");
      var versions = null, chosen = null, picked = 0, loadId = 0, confirming = false;
      var full = function (ms) { return new Date(ms).toLocaleString(en ? "en-GB" : "de-DE", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); };
      var open = function () { return !panel.hidden; };
      function clearDetail() {
        chosen = null; picked = 0; confirming = false; diff.hidden = true; diff.replaceChildren(); go.hidden = true; stop.hidden = true;
        hint.textContent = list.children.length ? T("Wähle eine Fassung, um sie mit dem aktuellen Text zu vergleichen.", "Choose a version to compare it with the current text.") : "";
      }
      function draw() {
        list.replaceChildren(); clearDetail();
        var shown = (versions || []).filter(function (v) { return v.lang === st.lang; });
        var now = wordsOf(field("body").value);
        shown.forEach(function (v) {
          var li = document.createElement("li"), b = document.createElement("button"), d = v.words - now;
          b.type = "button"; b.dataset.vid = v.id; b.setAttribute("aria-pressed", "false");
          var t = document.createElement("b"); t.textContent = full(v.saved_at);
          var ti = document.createElement("span"); ti.textContent = v.title || T("(ohne Titel)", "(untitled)");
          var wd = document.createElement("small"); wd.textContent = v.words + (v.words === 1 ? T(" Wort", " word") : T(" Wörter", " words")) + " · " + (d === 0 ? T("gleich lang", "same length") : (d > 0 ? "+" : "−") + Math.abs(d));
          b.append(t, ti, wd); li.append(b); list.append(li);
        });
        note.textContent = versions === null ? "" : shown.length ? (st.lang === "en" ? "EN" : "DE") + " · " + shown.length : "";
        hint.textContent = versions === null ? T("Lädt …", "Loading …") : shown.length ? T("Wähle eine Fassung, um sie mit dem aktuellen Text zu vergleichen.", "Choose a version to compare it with the current text.")
          : T("Noch keine früheren Fassungen in dieser Sprache. Sie entstehen, wenn du gespeicherten Text änderst.", "No earlier versions in this language yet. They appear when you change saved text.");
      }
      function fetchList() {
        if (!st.post) return Promise.resolve();
        var id = st.id, mine = ++loadId;
        return call("GET", "/versions?" + (isW() ? "item=" : "post=") + encodeURIComponent(id)).then(function (r) {
          if (!alive() || mine !== loadId || id !== st.id) return;
          if (r.s !== 200 || !Array.isArray(r.j.versions)) { versions = null; hint.textContent = T("Verlauf nicht verfügbar.", "History unavailable."); return; }
          versions = r.j.versions; draw();
        }, function () { if (alive() && mine === loadId) { versions = null; hint.textContent = T("Verlauf nicht verfügbar (offline?).", "History unavailable. Check your connection."); } });
      }
      function show(rows) {   // changed lines with two lines of context, long unchanged runs folded
        diff.replaceChildren();
        var keep = rows.map(function (r, i) { return r.t !== "="; }), near = rows.map(function () { return false; });
        keep.forEach(function (k, i) { if (k) for (var j = Math.max(0, i - 2); j <= Math.min(rows.length - 1, i + 2); j++) near[j] = true; });
        var changes = rows.filter(function (r) { return r.t !== "="; }).length, pre = null, gap = 0;
        if (!changes) { var same = document.createElement("p"); same.textContent = T("Diese Fassung ist gleich dem aktuellen Text.", "This version is the same as the current text."); diff.append(same); return changes; }
        var ol = document.createElement("div"); ol.className = "edhrows";
        function fold() { if (!gap) return; var f = document.createElement("div"); f.className = "gap"; f.textContent = "… " + gap + (gap === 1 ? T(" Zeile unverändert", " unchanged line") : T(" Zeilen unverändert", " unchanged lines")); ol.append(f); gap = 0; }
        rows.forEach(function (r, i) {
          if (!near[i]) { gap++; return; }
          fold();
          var line = document.createElement(r.t === "+" ? "ins" : r.t === "-" ? "del" : "div"); line.className = "ln"; if (r.t !== "=") line.dataset.t = r.t;
          var mark = document.createElement("span"); mark.className = "mk"; mark.setAttribute("aria-hidden", "true"); mark.textContent = r.t === "=" ? " " : r.t === "+" ? "+" : "−";
          var cap = document.createElement("span"); cap.className = "sr"; cap.textContent = r.t === "+" ? T("Kommt zurück: ", "Comes back: ") : r.t === "-" ? T("Entfällt: ", "Goes away: ") : "";
          var tx = document.createElement("span"); tx.className = "tx"; tx.textContent = r.s || " ";
          line.append(mark, cap, tx); ol.append(line);
        });
        fold(); diff.append(ol); return changes;
      }
      function choose(btn) {
        var id = +btn.dataset.vid, mine = ++picked;
        [].forEach.call(list.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === btn)); });
        confirming = false; go.textContent = T("Diese Fassung wiederherstellen", "Restore this version"); stop.hidden = true; go.hidden = true; diff.hidden = true;
        hint.textContent = T("Lädt …", "Loading …");
        call("GET", "/versions/" + id).then(function (r) {
          if (!alive() || mine !== picked) return;
          if (r.s !== 200 || typeof r.j.body !== "string") { hint.textContent = T("Diese Fassung konnte nicht geladen werden.", "Could not load this version."); return; }
          chosen = r.j;
          var changes = show(lineDiff(field("body").value, r.j.body)), titleChanged = (field("title").value || "") !== (r.j.title || "");
          diff.hidden = false; go.hidden = !changes && !titleChanged;
          hint.textContent = full(r.j.saved_at) + " · " + (changes ? T("Rot entfällt, grün kommt zurück.", "Red goes away, green comes back.") : titleChanged ? T("Nur der Titel unterscheidet sich.", "Only the title differs.") : "");
        }, function () { if (alive() && mine === picked) hint.textContent = T("Diese Fassung konnte nicht geladen werden.", "Could not load this version."); });
      }
      function restore() {
        if (!chosen || !st.post) return;
        if (!confirming) {   // one more click: a live text is public on save
          confirming = true; stop.hidden = false;
          go.textContent = isW() && st.post.status === "published" ? T("Ja, wiederherstellen und veröffentlichen", "Yes, restore and publish") : T("Ja, wiederherstellen", "Yes, restore");
          if (st.dirty) hint.textContent = T("Nicht gespeicherte Änderungen im Editor werden ersetzt.", "Unsaved changes in the editor will be replaced.");
          stop.focus(); return;
        }
        var v = chosen; chosen = null;
        var bf = field("body"); insertText(bf, 0, bf.value.length, v.body);   // through the editing history, so Ctrl+Z brings the replaced text back
        field("title").value = v.title || "";
        st.snap = true; collect(); st.dirty = true; wc(); preview(); outline.redraw();
        saveNow().then(function (ok) { if (!alive()) return; if (ok) { say(T("✓ Fassung vom ", "✓ Restored the version from ") + full(v.saved_at) + T(" wiederhergestellt", "")); fetchList(); } });
        close(true);
      }
      function close(focusBack) { panel.hidden = true; toggle.setAttribute("aria-expanded", "false"); if (focusBack) toggle.focus({ preventScroll: true }); }
      function show_() {
        finder.close(); versions = null; draw(); panel.hidden = false; toggle.setAttribute("aria-expanded", "true");
        fetchList().then(function () { if (alive() && open()) { var f = list.querySelector("button") || $("[data-hist-close]"); f.focus({ preventScroll: true }); } });
      }
      return {
        toggle: function () { if (open()) close(true); else if (st.post) show_(); },
        close: close, choose: choose, restore: restore, open: open,
        cancel: function () { clearDetail(); go.textContent = T("Diese Fassung wiederherstellen", "Restore this version"); [].forEach.call(list.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", "false"); }); (list.querySelector("button") || toggle).focus({ preventScroll: true }); },
        reset: function () { versions = null; loadId++; picked++; if (open()) close(false); list.replaceChildren(); clearDetail(); },
        redraw: function () { if (open() && versions) draw(); }
      };
    })();

    /* Outline (docs/editor.md): the headings of the text, a click puts the caret there and scrolls the text (and the preview
       beside it). Beside the text on a wide window, a sheet over it on a narrow one: the two states are remembered apart. */
    var outline = (function () {
      var box = $("[data-outline]"), items = $("[data-outline-list]"), none = $("[data-outline-empty]"), btn = $("[data-outline-btn]"), main = $(".edmain");
      var heads = [], stale = true, timer = 0;
      var mode = function () { return el.clientWidth >= 900 ? "ow" : "on"; };
      var open = function () { return main.dataset[mode()] === "1"; };
      function sync() { btn.setAttribute("aria-expanded", String(open())); }
      function draw() {
        stale = false; clearTimeout(timer);
        heads = headingsOf(field("body").value);
        items.replaceChildren();
        heads.forEach(function (h, i) {
          var li = document.createElement("li"), b = document.createElement("button");
          li.dataset.level = String(h.level); b.type = "button"; b.dataset.oi = String(i);
          b.textContent = h.text || T("(ohne Text)", "(empty)");
          li.append(b); items.append(li);
        });
        none.hidden = heads.length > 0;
      }
      function soon() { if (!open()) { stale = true; return; } clearTimeout(timer); timer = setTimeout(function () { if (alive()) draw(); }, 300); }
      function toggle(on) {
        var next = typeof on === "boolean" ? on : !open();
        main.dataset[mode()] = next ? "1" : "0"; sync();
        if (next) { draw(); if (mode() === "on") (items.querySelector("button") || $("[data-outline-close]")).focus({ preventScroll: true }); }
        else if (mode() === "on") btn.focus({ preventScroll: true });
      }
      function jump(i) {
        var h = heads[i], ta = field("body"); if (!h) return;
        var end = ta.value.indexOf("\n", h.at); if (end < 0) end = ta.value.length;
        if (mode() === "on") toggle(false);
        ta.focus({ preventScroll: true });
        syncMute = Date.now() + 200;
        revealAt(ta, end, end);
        // the same heading in the preview beside the text (matched by order, only if both sides agree on the count)
        var pv = $("[data-pv]"), hs = pv.querySelectorAll("[data-rendered] :is(h1,h2,h3,h4,h5,h6)");
        if (pv.getClientRects().length && hs.length === heads.length) pv.scrollTop += hs[i].getBoundingClientRect().top - pv.getBoundingClientRect().top - 8;
      }
      return {
        toggle: toggle, jump: jump, soon: soon, open: open,
        redraw: function () { stale = true; sync(); if (open()) draw(); },
        refresh: function () { sync(); if (stale && open()) draw(); }
      };
    })();
    // scroll the preview with the text (only while it stands beside it)
    var syncMute = 0, syncFrame = 0;
    field("body").addEventListener("scroll", function () {
      var pv = $("[data-pv]");
      if (syncFrame || Date.now() < syncMute || !pv.getClientRects().length) return;
      syncFrame = requestAnimationFrame(function () {
        syncFrame = 0; var ta = field("body"), room = ta.scrollHeight - ta.clientHeight;
        if (room > 0) pv.scrollTop = ta.scrollTop / room * (pv.scrollHeight - pv.clientHeight);
      });
    });

    /* Focus mode: only the text, centred; the toolbar comes back on hover or keyboard focus. Esc or the button leaves it. */
    var focusMode = (function () {
      var root = $(".ed"), btn = $("[data-focus-btn]"), exit = $("[data-focus-exit]"), fmt = $("[data-focus-fmt]");
      var on = function () { return root.hasAttribute("data-focus"); };
      function set(v) {
        if (v === on() || (v && !st.post)) return;
        if (v) { finder.close(); hist.close(false); if ($("[data-form]").dataset.view !== "md") setView("md"); $("[data-format]").setAttribute("aria-expanded", "false"); }
        root.toggleAttribute("data-focus", v); btn.setAttribute("aria-pressed", String(v)); exit.hidden = !v; fmt.hidden = !v; if (!v) { root.removeAttribute("data-focustool"); fmt.setAttribute("aria-pressed", "false"); }
        field("body").focus({ preventScroll: true });
        say(v ? T("Fokus-Modus · Esc beendet ihn", "Focus mode · Esc leaves it") : "");
      }
      return { on: on, set: set, toggle: function () { set(!on()); } };
    })();

    /* The preview beside the text can be switched off on a wide window (the server renders it, so off also saves requests). */
    var livePv = (function () {
      var root = $(".ed"), btn = $("[data-pvtoggle]");
      function set(v, remember) {
        root.dataset.livepv = v ? "on" : "off"; btn.setAttribute("aria-pressed", String(v));
        if (remember) { try { ctx.store.set("ui:livepv", v ? null : "off"); } catch (e) {} }
        if (v) preview();
      }
      var off = false; try { off = ctx.store.get("ui:livepv") === "off"; } catch (e) {}
      set(!off, false);
      return { toggle: function () { set(root.dataset.livepv === "off", true); } };
    })();

    /* Chapter order of a series: drag a chapter or use the arrows, then Save. The server renumbers in one batch. */
    var order = (function () {
      var pane = $("[data-order-pane]"), pick = $("[data-order-series]"), listEl = $("[data-order-list]"), warn = $("[data-order-warn]");
      var saveBtn = $("[data-order-save]"), resetBtn = $("[data-order-reset]"), note = $("[data-order-say]");
      var sid = null, base = [], cur = [], busy = false, drag = null;
      var rowOf = function (id) { return (st.items || []).find(function (r) { return r.id === id; }); };
      var chaptersOf = function (series) { return (st.items || []).filter(function (r) { return r.kind === "story" && r.series_id === series; }).sort(function (a, b) { return a.chapter - b.chapter || a.id - b.id; }); };
      var titleOf = function (r) { return (en && r.title_en) || r.title_de || T("(ohne Titel)", "(untitled)"); };
      var dirty = function () { return cur.some(function (id, i) { return id !== base[i]; }); };
      function sync(focusId, focusKind) {
        listEl.replaceChildren();
        cur.forEach(function (id, i) {
          var r = rowOf(id), li = document.createElement("li"), was = r.chapter;
          li.draggable = !busy; li.tabIndex = 0; li.dataset.oid = String(id);
          var title = titleOf(r);
          li.setAttribute("aria-label", T("Kapitel ", "Chapter ") + (i + 1) + ": " + title + (r.status === "live" ? T(" (veröffentlicht)", " (published)") : ""));
          var grip = document.createElement("span"); grip.className = "edgrip"; grip.setAttribute("aria-hidden", "true"); grip.textContent = "⋮⋮";
          var num = document.createElement("span"); num.className = "ednum"; num.textContent = String(i + 1);
          var name = document.createElement("span"); name.className = "edtt"; name.textContent = title;
          var meta = document.createElement("small"); meta.className = "edwas";
          meta.textContent = (r.status === "live" ? T("veröffentlicht", "published") : r.status === "archived" ? T("zurückgezogen", "withdrawn") : T("Entwurf", "draft")) + (was !== i + 1 ? " · " + T("war ", "was ") + was : "");
          var mv = document.createElement("span"); mv.className = "edmv";
          [["up", "↑", -1, T("Nach oben", "Move up")], ["down", "↓", 1, T("Nach unten", "Move down")]].forEach(function (d) {
            var b = document.createElement("button"); b.type = "button"; b.className = "xpbtn"; b.dataset.omove = d[0]; b.textContent = d[1];
            b.setAttribute("aria-label", d[3] + ": " + title); b.title = d[3];
            b.disabled = busy || (d[2] < 0 ? i === 0 : i === cur.length - 1); mv.append(b);
          });
          li.append(grip, num, name, meta, mv); listEl.append(li);
        });
        var moved = cur.filter(function (id, i) { return rowOf(id).chapter !== i + 1; });
        warn.hidden = !moved.some(function (id) { return rowOf(id).status === "live"; });
        saveBtn.disabled = busy || !dirty(); resetBtn.disabled = busy || !dirty();
        if (focusId != null) { var li = listEl.querySelector('[data-oid="' + focusId + '"]'), t = li && (focusKind ? li.querySelector('[data-omove="' + focusKind + '"]:not(:disabled)') || li.querySelector("button:not(:disabled)") : li); if (t) t.focus({ preventScroll: false }); }
      }
      /* the server's order is the base; a pending, unsaved arrangement of the same chapters survives a refresh of the list */
      function refresh() {
        var usable = (st.series || []).filter(function (s) { return chaptersOf(s.id).length >= 2; });
        pane.hidden = !usable.length;
        if (!usable.length) { sid = null; base = cur = []; return; }
        if (!usable.some(function (s) { return s.id === sid; })) sid = usable[0].id;
        pick.replaceChildren();
        usable.forEach(function (s) { var o = document.createElement("option"); o.value = String(s.id); o.textContent = seriesName(s) + " (" + chaptersOf(s.id).length + ")"; if (s.id === sid) o.selected = true; pick.append(o); });
        var next = chaptersOf(sid).map(function (r) { return r.id; });
        var same = next.length === base.length && next.every(function (id, i) { return id === base[i]; });
        base = next;
        if (!same || cur.length !== next.length || !cur.every(function (id) { return next.indexOf(id) >= 0; })) cur = next.slice();
        sync();
      }
      function move(from, to, focusKind) {
        if (busy || to < 0 || to >= cur.length || from === to) return;
        var id = cur.splice(from, 1)[0]; cur.splice(to, 0, id);
        note.textContent = T("„", "“") + titleOf(rowOf(id)) + T("“ steht jetzt auf Platz ", "” is now at position ") + (to + 1) + T(" von ", " of ") + cur.length + ".";
        sync(id, focusKind);
      }
      function save() {
        if (busy || !dirty()) return;
        busy = true; sync(); note.textContent = T("Speichert …", "Saving …");
        leave().then(function (ok) {
          if (!ok) { busy = false; sync(); note.textContent = T("Erst den offenen Text speichern.", "Save the open text first."); return; }
          var series = sid, wanted = cur.slice();
          return call("POST", "/series/" + series + "/reorder", { from: base, order: wanted }, ADMIN_API).then(function (r) {
            busy = false;
            if (!alive()) return;
            if (r.s === 200 && r.j.ok) {
              (r.j.items || []).forEach(function (it) {
                var row = rowOf(it.id); if (row) { row.chapter = it.chapter; if (it.version) row.version = it.version; if (it.updated_at) row.updated_at = it.updated_at; }
                // the open text keeps working on the new number and revision (its own unsent changes then still save)
                if (isW() && st.post && String(it.id) === st.id && it.version && st.base !== null) {
                  st.post.chapter = it.chapter; st.post.version = it.version; st.post.updated_at = it.updated_at; st.base = it.version; field("chapter").value = String(it.chapter);
                }
              });
              base = wanted.slice(); cur = wanted.slice();
              note.textContent = r.j.unchanged ? T("Schon in dieser Reihenfolge.", "Already in this order.") : T("✓ Reihenfolge gespeichert.", "✓ Order saved.");
              notifyPublic(true); say(T("✓ Reihenfolge gespeichert · ", "✓ Order saved · ") + hm(new Date()));
              list();
            } else if (r.s === 409) { note.textContent = T("Die Serie wurde inzwischen geändert. Die Liste ist neu geladen, bitte ordne noch einmal.", "The series changed in the meantime. The list is reloaded, please arrange it again."); cur = []; list(); }
            else { note.textContent = T("Nicht gespeichert, bitte nochmal versuchen.", "Not saved, please try again.") + (r.s === 401 || r.s === 403 ? T(" (bitte neu anmelden)", " (sign in again)") : ""); sync(); }
          }, function () { busy = false; note.textContent = T("Nicht gespeichert (offline?)", "Not saved. Check your connection."); sync(); });
        });
      }
      /* drag and drop (a mouse); the arrows and Alt+↑ / Alt+↓ do the same for keyboard and touch */
      var clear = function () { [].forEach.call(listEl.children, function (x) { x.classList.remove("dragging", "before", "after"); }); };
      listEl.addEventListener("dragstart", function (e) {
        var li = e.target.closest && e.target.closest("li"); if (!li || busy) { e.preventDefault(); return; }
        drag = +li.dataset.oid; e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", String(drag)); } catch (x) {}
        li.classList.add("dragging");
      });
      listEl.addEventListener("dragover", function (e) {
        if (drag == null) return; e.preventDefault(); e.dataTransfer.dropEffect = "move";
        var li = e.target.closest("li"); clear(); if (!li) return;
        var box = li.getBoundingClientRect(); li.classList.add(e.clientY < box.top + box.height / 2 ? "before" : "after");
        listEl.querySelector('[data-oid="' + drag + '"]')?.classList.add("dragging");
      });
      listEl.addEventListener("drop", function (e) {
        if (drag == null) return; e.preventDefault();
        var li = e.target.closest("li"), id = drag; drag = null; clear(); if (!li) return;
        var box = li.getBoundingClientRect(), target = cur.indexOf(+li.dataset.oid), from = cur.indexOf(id);
        var at = e.clientY < box.top + box.height / 2 ? target : target + 1;   // the slot before the removal
        if (from < at) at--;
        move(from, at);
      });
      listEl.addEventListener("dragend", function () { drag = null; clear(); });
      listEl.addEventListener("click", function (e) {
        var b = e.target.closest("[data-omove]"); if (!b) return;
        var i = cur.indexOf(+b.closest("li").dataset.oid); move(i, i + (b.dataset.omove === "up" ? -1 : 1), b.dataset.omove);
      });
      listEl.addEventListener("keydown", function (e) {
        var li = e.target.closest && e.target.closest("li");
        if (!li || !e.altKey || e.ctrlKey || e.metaKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault(); e.stopPropagation();
        var i = cur.indexOf(+li.dataset.oid); move(i, i + (e.key === "ArrowUp" ? -1 : 1));
      });
      pick.addEventListener("change", function () { sid = +pick.value; base = []; cur = []; note.textContent = ""; refresh(); });
      saveBtn.addEventListener("click", save);
      resetBtn.addEventListener("click", function () { cur = base.slice(); note.textContent = ""; sync(); });
      return { refresh: refresh };
    })();

    el.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || !el.contains(b) || b.closest("[data-ed-cover]")) return;
      if (b.hasAttribute("data-outline-btn")) { outline.toggle(); return; }
      if (b.hasAttribute("data-outline-close")) { outline.toggle(false); return; }
      if (b.dataset.oi != null) { outline.jump(+b.dataset.oi); return; }
      if (b.hasAttribute("data-focus-btn")) { focusMode.toggle(); return; }
      if (b.hasAttribute("data-focus-exit")) { focusMode.set(false); return; }
      if (b.hasAttribute("data-focus-fmt")) { var tl = $(".ed").toggleAttribute("data-focustool"); b.setAttribute("aria-pressed", String(tl)); return; }
      if (b.hasAttribute("data-pvtoggle")) { livePv.toggle(); return; }
      if (b.hasAttribute("data-history")) { hist.toggle(); return; }
      if (b.hasAttribute("data-hist-close")) { hist.close(true); return; }
      if (b.hasAttribute("data-hist-restore")) { hist.restore(); return; }
      if (b.hasAttribute("data-hist-cancel")) { hist.cancel(); return; }
      if (b.dataset.vid) { hist.choose(b); return; }
      if (b.hasAttribute("data-delete-post")) { deletePost(b.dataset.deletePost || st.id); return; }
      if (b.dataset.lf != null) { $$(".lfil button").forEach(function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); }); drawRows(); return; }
      if (b.dataset.rowStatus) {   // the open post goes through setStatus (flush + base); another one uses its list base
        if (b.dataset.id === st.id) { setStatus(b.dataset.rowStatus); return; }
        b.disabled = true;
        var rowWriting = isWid(b.dataset.id);
        (rowWriting ? call("PATCH", "/writing/" + b.dataset.id, { status: WBACK[b.dataset.rowStatus], version: +b.dataset.base }, ADMIN_API).then(function (r) {
          var it = r.j && r.j.item; return { s: r.s, j: { ok: r.s === 200 && !!it && it.status === WBACK[b.dataset.rowStatus], status: it && WST[it.status], error: r.j.error } };
        }) : call("POST", "/posts/" + b.dataset.id + "/status", { status: b.dataset.rowStatus, base: +b.dataset.base })).then(function (r) {
          b.disabled = false;
          if (r.s === 200 && r.j.ok && r.j.status === b.dataset.rowStatus) { notifyPublic(rowWriting); say("Status: " + (ST[r.j.status] || ST.draft)[1]); list(); }
          else { say(r.s === 409 ? T("Status nicht geändert: der Beitrag wurde inzwischen geändert, Liste neu geladen.", "Post changed. Reloaded the list.") : T("Status nicht geändert – nochmal versuchen.", "Could not change status. Try again.")); if (r.s === 409) list(); }
        }, function () { b.disabled = false; say(T("Status nicht geändert (offline?)", "Check your connection. Status unchanged.")); });
        return;
      }
      if (b.hasAttribute("data-savenow") || b.hasAttribute("data-savebtn")) { saveNow(); return; }
      if (b.dataset.ep) { pane(b.dataset.ep); if (b.dataset.ep === "l") list(); return; }
      if (b.dataset.edit) { if (b.dataset.edit === st.id) { pane("w"); return; } leave().then(function (ok) { if (ok) load(b.dataset.edit); }); return; }
      if (b.hasAttribute("data-import-blog")) { importPost(); return; }
      if (b.dataset.replacePost) { importPost(null, b.dataset.replacePost); return; }
      if (b.hasAttribute("data-new")) {
        b.disabled = true;   // re-enabled on failure: the same button is the retry
        leave().then(function (ok) { if (!ok) { b.disabled = false; return; } return call("POST", "/posts", { title_de: "" }).then(function (r) { b.disabled = false; if (r.s === 201) { load(r.j.id); list(); } else say(T("Neuer Beitrag nicht angelegt – nochmal versuchen", "Could not create post. Try again") + (r.s === 401 || r.s === 403 ? T(" (bitte neu anmelden)", " (sign in again)") : "") + "."); }, function () { b.disabled = false; say(T("Neuer Beitrag nicht angelegt (offline?)", "Could not create post. Check your connection.")); }); });
        return;
      }
      if (b.dataset.newKind) { createWriting(b.dataset.newKind, b); return; }
      if (b.dataset.k) {
        if (!isW() || b.dataset.k === st.post.kind) return;
        st.post.kind = b.dataset.k; collect();
        if (st.post.kind === "story") {
          if (!st.post.series_id && (st.series || []).length) st.post.series_id = st.series[0].id;
          if (!st.post.chapter) st.post.chapter = nextChapter(st.post.series_id, st.id);
        }
        fillDetails(); showLang(); changed(); return;
      }
      if (b.hasAttribute("data-enable-series")) { enableSeries(); return; }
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
      if (b.hasAttribute("data-keys-btn")) { keysDlg.open(); return; }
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
        ["slug", "category", "tags", "title_de", "summary_de", "body_de", "title_en", "summary_en", "body_en", "kind", "series_id", "chapter"].forEach(function (n) { if (d.body[n] !== undefined && (n !== "category" || !isW())) st.post[n] = d.body[n]; });
        st.tags = (d.body.tags || []).slice(); field("slug").value = st.post.slug || ""; fillDetails(); drawTags(); showLang();
        $("[data-draft]").hidden = true; st.base = d.body.base; st.dirty = true;
        // The old base: if the text changed since, 409 and the banner decide. A live writing item waits for Save.
        if (autosaves()) save(); else say(T("Wiederhergestellt · „Speichern“ (Strg+S) veröffentlicht", "Restored · Save (Ctrl+S) publishes"));
        return;
      }
      // keep my version: take the newer base, then write my text over it (an explicit choice, never automatic)
      if (b.hasAttribute("data-keep")) {
        var mine = st.keep;
        fetchDoc(st.id).then(function (r) {
          if (r.s !== 200) return;
          st.base = isW() ? r.j.version : r.j.updated_at; st.post.status = r.j.status; pill(r.j.status); seriesNote();
          st.dirty = true; st.snap = true; conflict(false); if (mine) mine.base = st.base; save(true);   // an explicit choice, so a live item is written too
        });
      }
    });
    $("[data-order]").addEventListener("change", drawRows);
    el.addEventListener("input", function (e) {
      if (e.target.closest("[data-ed-cover]")) return;
      if (e.target.matches("[data-ls]")) { drawRows(); return; }
      if (e.target.matches("[data-tagin]")) return;
      if (e.target.name === "body") { wc(); preview(); outline.soon(); }
      if (e.target.name === "slug") st.autoSlug = false;
      if (e.target.name) changed();
    });
    el.addEventListener("keydown", function (e) {
      if (e.isComposing) return;
      if (st.post && $(".ed").dataset.paneEd === "w" && finder.key(e)) return;
      if (e.key === "Escape" && $("[data-form]").dataset.view === "pv" && $(".ed").dataset.paneEd === "w") {
        e.preventDefault(); e.stopPropagation();
        setView("md"); field("body").focus(); return;
      }
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyF" && st.post && $(".ed").dataset.paneEd === "w") { e.preventDefault(); focusMode.toggle(); return; }
      if (e.key === "Escape" && e.target.closest("[data-outline]") && el.clientWidth < 900) { e.preventDefault(); e.stopPropagation(); outline.toggle(false); return; }
      if (e.key === "Escape" && focusMode.on() && $(".ed").dataset.paneEd === "w" && !e.target.closest("dialog") && !document.querySelector("dialog[open]") && !hist.open()) {
        e.preventDefault(); e.stopPropagation(); focusMode.set(false); return;
      }
      if (e.key === "Escape" && hist.open() && e.target.closest("[data-hist]")) { e.preventDefault(); e.stopPropagation(); hist.close(true); return; }
      if (e.key === "Escape" && $("[data-format]").getAttribute("aria-expanded") === "true") {
        e.preventDefault(); e.stopPropagation();
        $("[data-format]").setAttribute("aria-expanded", "false");
        $("[data-format]").focus(); return;
      }
      if (st.post && $(".ed").dataset.paneEd === "w" && (e.key === "F1" || (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === "/" && e.target !== field("body"))) { e.preventDefault(); keysDlg.open(); return; }
      if (editorKey(e)) return;
      if (e.target.matches("[data-tagin]") && e.key === "Enter") {
        e.preventDefault(); var v = e.target.value.trim().replace(/^#/, "").toLowerCase();
        if (/[<>"'&,]/.test(v)) { say(T("Ungültiges Zeichen im Thema.", "Invalid character in topic.")); return; }
        if (v && st.tags.indexOf(v) < 0 && st.tags.length < MAX_TAGS) { st.tags.push(v); drawTags(); changed(); }
        e.target.value = ""; return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); flush(true); }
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
    // The admin list hands a text over with its language and view (nwebos-admin.js, one-shot, a few seconds old at most).
    var hint = null;
    try { hint = JSON.parse(sessionStorage.getItem("nwebos.editor.open") || "null"); sessionStorage.removeItem("nwebos.editor.open"); } catch (e) { hint = null; }

    var m = sec && /\/blog\/admin\/([0-9a-f-]{36}|writing\/\d{1,9})$/.exec(sec.dataset.path || "");
    var openId = m && m[1].replace(/^writing\//, "");
    if (hint && (!openId || hint.id !== openId || Date.now() - hint.at > 15000)) hint = null;
    list().then(function () {
      if (!openId) { pane("l"); return; }
      load(openId, hint && hint.lang).then(function () { if (hint && hint.view === "pv" && alive() && st.id === openId) setView("pv"); });
    });
  }
  function unmount(el) {
    var st = el._ed; if (!st) return;
    st.importer?.abort();
    clearTimeout(st.timer); clearTimeout(st.ptimer); clearTimeout(st.ktimer);
    if (st.dirty || st.base === null) { st.keepDraft(); st.save(); }   // closing: try to send it; whatever isn't stored stays as a draft for the next open
    document.removeEventListener("keydown", st.onfind, true);
    document.removeEventListener("selectionchange", st.onsel);
    window.removeEventListener("beforeunload", st.onunload);
  }
  NwebOS.register("blog-edit", { mount: mount, unmount: unmount });
})();

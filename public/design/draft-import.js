/* Shared by Blog and Writing. Read and compare files locally. The host editor
   owns authentication, explicit create/update requests and revision guards. */
const stamp = new URL(import.meta.url).search;
const reserved = ["admin", "rss", "feed", "feed-xml"];
const slugOf = value => String(value).toLowerCase()
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").slice(0, 80).replace(/^-+|-+$/g, "");
const same = (a, b) => !!a && !!b && a.normalize().toLowerCase() === b.normalize().toLowerCase();

export async function openDraftImport({ mode, lang, file, signal, series = [], items = [], create, target, loadTarget, update, returnTo }) {
  if (signal?.aborted || document.querySelector("dialog[data-import]")) return null;
  const T = (de, en) => lang === "en" ? en : de;
  const writing = mode === "writing";
  const titleLimit = writing ? 120 : 140, bodyLimit = writing ? 150000 : 100000;
  const tagLimit = writing ? 30 : 32;
  const fileLabel = T("Datei auswählen…", "Choose file…");
  const filesLabel = T("Dateien auswählen…", "Choose files…");
  const singleTarget = !!target;
  const saveLabel = T("Entwurf anlegen", "Create draft");
  const app = writing ? T("Texte", "Writing") : "Blog";
  const previous = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.dataset.import = "";
  dialog.setAttribute("aria-labelledby", "draft-caption");
  // Only static strings go here. Never insert an author's file as HTML.
  dialog.innerHTML = `
    <div id="draft-caption">${writing ? T("Texte · Entwurf importieren", "Writing · Import draft") : T("Blog · Entwurf importieren", "Blog · Import draft")}</div>
    <div class="draft-scroll">
      <div class="draft-queue" data-import-queue hidden>
        <span data-import-progress aria-live="polite"></span>
        <button type="button" class="xpbtn" data-import-skip>${T("Überspringen", "Skip file")}</button>
      </div>
      <div class="draft-source">
        <input type="file" data-import-file hidden accept=".md,.markdown,.mdown,.txt,text/markdown,text/plain">
        <button type="button" class="xpbtn" data-import-pick autofocus>${fileLabel}</button>
        <div><b data-import-name>${singleTarget ? T("Oder eine Datei hier ablegen", "Or drop a file here") : T("Oder Dateien hier ablegen", "Or drop files here")}</b>
          <div data-import-info>.md · .markdown · .mdown · .txt · UTF-8</div>
        </div>
      </div>
      <div class="draft-local" data-import-local>${T("Wähle einen Text oder mehrere Kapitel. Prüfe jede Datei hier auf deinem Gerät und speichere sie einzeln als Entwurf.", "Choose one note or several chapters. Review each file on this device and save it separately as a private draft.")}</div>
      <div class="draft-match" data-import-match hidden>
        <span data-import-exists></span>
        <button type="button" class="xpbtn" data-import-compare>${T("Vergleichen…", "Compare…")}</button>
      </div>
      <div class="draft-clean" data-import-clean hidden></div>
      <div class="draft-review" data-import-review hidden></div>
      <div class="draft-fields" hidden>
        <label>${T("Titel", "Title")}<input data-import-title></label>
        <label>${T("Sprache", "Language")}<select data-import-language><option value="de">Deutsch</option><option value="en">English</option></select></label>
        ${writing ? `
          <div class="draft-placement">
            <label>${T("Textart", "Type")}<select data-import-kind><option value="short">${T("Kurztext", "Short story")}</option><option value="story">${T("Kapitel", "Chapter")}</option></select></label>
            <label data-for-story>${T("Reihe", "Series")}<select data-import-series></select></label>
            <label data-for-story>${T("Nummer", "Number")}<input type="number" inputmode="numeric" min="1" max="999" data-import-chapter></label>
          </div>
          <label class="draft-wide" data-new-series>${T("Titel der neuen Reihe", "New series title")}<input data-import-series-title></label>` : `
          <label class="draft-wide">${T("Kurzbeschreibung", "Summary")}<textarea rows="2" data-import-summary></textarea></label>`}
        <label>${T("Adresse", "URL slug")}<input data-import-slug autocapitalize="off" autocomplete="off" spellcheck="false"></label>
        <label>Tags <input data-import-tags placeholder="${T("Mit Komma trennen", "Comma-separated")}"></label>
        <label class="draft-wide">Markdown<textarea data-import-body rows="7" spellcheck="false"></textarea></label>
        <div class="draft-wide draft-notes">
          <div data-import-fallback>${T("Englischer Text wird auch als deutsche Ausgangsfassung gespeichert. Beide lassen sich getrennt bearbeiten.", "English text also fills the German version until you edit it separately.")}</div>
          <div data-import-ignored></div>
        </div>
      </div>
    </div>
    <div class="draft-error" data-import-error role="alert"></div>
    <div class="draft-confirm" data-import-confirm hidden>
      <strong data-import-confirm-title></strong>
      <span>${T("Diese Änderung ist sofort öffentlich.", "Readers will see these changes immediately.")}</span>
      <button type="button" class="xpbtn go" data-import-apply>${T("Jetzt aktualisieren", "Update now")}</button>
    </div>
    <div class="draft-footer">
      <span data-import-status aria-live="polite">${T("Privat", "Private")}</span>
      <button type="button" class="xpbtn go" disabled data-import-save>${saveLabel}</button>
      <button type="button" class="xpbtn" data-import-cancel>${T("Abbrechen", "Cancel")}</button>
    </div>`;
  const $ = key => dialog.querySelector(`[data-import-${key}]`);
  const fields = dialog.querySelector(".draft-fields");
  const scroll = dialog.querySelector(".draft-scroll");
  const list = [...series];
  items = [...items];
  // Retain only the files chosen by the author. No directory access. Parse
  // one file when its turn starts and never save the next file implicitly.
  let queue = [], index = 0, saved = 0, lastSaved = null;
  const initialCaption = dialog.querySelector("#draft-caption").textContent;
  const localHint = $("local").textContent;
  let closed = false, busy = false, reading = false, modified = false, autoSlug = true;
  let chapterSet = false;
  let draft, match, review, confirming = false, conflict = false;
  function targetTitle(row) {
    return (lang === "en" && row.title_en) || row.title_de || row.slug;
  }
  function caption() {
    if (!target) return;
    dialog.dataset.revision = "";
    dialog.querySelector("#draft-caption").textContent = app + " · " + T("Aus Datei aktualisieren", "Update from file");
    $("local").textContent = targetTitle(target) + " · " + T("Wähle die neue Datei zum Vergleich.", "Choose the revised file to compare it.");
  }
  caption();
  const randomPart = () => Math.random().toString(36).slice(2, 9);
  let generated, seriesFallback;
  const setError = (msg = "", key) => {
    $("error").textContent = msg;
    if (key) $(key).focus();
  };
  function updateSlug() {
    const slug = slugOf($("title").value) || generated;
    $("slug").value = !writing && reserved.includes(slug) ? slug + "-1" : slug;
  }
  function updateLanguage() {
    $("fallback").hidden = $("language").value !== "en";
    $("body").lang = $("language").value;
    if (!writing) return;
    const current = $("series").value;
    $("series").replaceChildren();
    for (const s of list) {
      const title = $("language").value === "en" && s.title_en || s.title_de;
      $("series").append(new Option(title, String(s.id)));
    }
    $("series").append(new Option(T("Neue Reihe…", "New series…"), "new"));
    if (current) $("series").value = current;
  }
  function position() {
    const story = $("kind").value === "story";
    dialog.querySelectorAll("[data-for-story]").forEach(el => { el.hidden = !story; });
    const newSeries = $("series").value === "new";
    dialog.querySelector("[data-new-series]").hidden = !story || !newSeries;
    if (!chapterSet) {
      const used = items.filter(i => i.kind === "story" && String(i.series_id) === $("series").value);
      $("chapter").value = 1 + Math.max(0, ...used.map(i => i.chapter));
    }
  }
  function suggest() {
    if (target || !loadTarget || fields.hidden) return;
    const slug = $("slug").value.trim().toLowerCase();
    match = items.find(row => row.slug === slug) || (writing && $("kind").value === "story" &&
      items.find(row => row.kind === "story" && row.series_id === +$("series").value && row.chapter === +$("chapter").value));
    $("match").hidden = !match;
    if (match) $("exists").textContent = T("Schon vorhanden · ", "Already saved · ") + targetTitle(match);
  }
  async function compare(row, d) {
    const { renderReview } = await import("/design/draft-review.js" + stamp);
    if (closed) return;
    const box = $("review");
    review = null;
    renderReview({root:box, T, writing, lang, row, file:d, changed: state => {
      review = state;
      if (!reading) { setError(); controls(); }
    }});
    target = row;
    conflict = confirming = false;
    caption();
    fields.hidden = $("match").hidden = true;
    box.hidden = false;
    scroll.scrollTop = 0;
  }
  function sourceInfo(d, source) {
    draft = d;
    $("name").textContent = source.name;
    const count = d.body.trim().split(/\s+/).length;
    $("info").textContent = T("Lokale Vorschau", "Local preview") + " · " + count + (count === 1 ? T(" Wort", " word") : T(" Wörter", " words"));
    $("local").hidden = true;
    const c = d.cleanup;
    $("clean").hidden = !c;
    if (c) $("clean").textContent = [
      c.comments && T("Kommentare entfernt", "Comments removed") + " · " + c.comments,
      c.embeds && T("Einbettungen entfernt", "Embeds removed") + " · " + c.embeds,
      c.links && T("Links als Text", "Links as text") + " · " + c.links
    ].filter(Boolean).join("   /   ");
  }
  function show(d) {
    $("title").value = d.title;
    $("body").value = d.body;
    $("language").value = d.language || lang;
    $("tags").value = d.tags.join(", ");
    autoSlug = !d.slug;
    if (autoSlug) updateSlug();
    else $("slug").value = d.slug;
    updateLanguage();
    const ignored = [...d.ignored];
    if (writing) {
      const match = list.find(s => [s.slug, s.title_de, s.title_en].some(v => same(v, d.series)));
      $("kind").value = d.kind || (d.chapter || d.series ? "story" : "short");
      $("series").value = String(match?.id ?? (d.series ? "new" : list[0]?.id ?? "new"));
      $("series-title").value = match ? "" : d.series;
      chapterSet = d.chapter != null;
      $("chapter").value = d.chapter ?? "";
      position();
      if (d.summary) ignored.push("summary");
    } else {
      $("summary").value = d.summary;
      for (const k of ["kind", "series", "chapter"]) if (d[k]) ignored.push(k);
    }
    $("ignored").textContent = ignored.length ? T("Übersprungen · ", "Skipped · ") + ignored.join(", ") : "";
    fields.hidden = false;
    suggest();
    scroll.scrollTop = 0;
    modified = false;
  }
  function controls() {
    const batch = queue.length > 1;
    $("queue").hidden = !batch;
    $("skip").disabled = reading || busy || confirming;
    $("file").multiple = !batch && !singleTarget && !target;
    $("pick").textContent = $("file").multiple ? filesLabel : fileLabel;
    if (batch) $("progress").textContent = T("Datei ", "File ") + (index + 1) + T(" von ", " of ") + queue.length +
      " · " + saved + T(" gespeichert", " saved");
    $("pick").disabled = $("compare").disabled = reading || busy || confirming;
    $("save").disabled = reading || busy || (target ? !review?.valid && !conflict : fields.hidden);
    $("save").hidden = confirming;
    $("apply").disabled = busy || !confirming;
    $("save").textContent = conflict ? T("Neu vergleichen", "Compare again") :
      review?.live ? T("Live aktualisieren…", "Update live…") : target ? T("Änderungen speichern", "Save changes") : saveLabel;
    $("cancel").disabled = busy;
    $("cancel").textContent = confirming ? T("Zurück", "Back") : lastSaved ? T("Beenden", "Finish") : T("Abbrechen", "Cancel");
    $("confirm").hidden = !confirming;
    scroll.inert = busy || reading || confirming;
    $("status").textContent = busy ? T("Speichert…", "Saving…") : reading ? T("Liest…", "Reading…") :
      ["published","live"].includes(target?.status) ? T("Öffentlich", "Public") : T("Privat", "Private");
  }
  function selectFiles(files) {
    if (!files.length || closed || reading || busy || confirming) return;
    if (files.length > 1 && (singleTarget || target || queue.length > 1))
      return setError(T("Wähle für diesen Text nur eine Datei.", "Choose one replacement file for this text."));
    if (modified && !confirm(T("Deine Änderungen in der Vorschau ersetzen?", "Replace your edits in this preview?"))) return;
    if (queue.length > 1) queue[index] = files[0];
    else queue = files;
    choose(queue[index]);
  }
  async function choose(source) {
    setError();
    scroll.scrollTop = 0;
    reading = true;
    modified = conflict = false;
    draft = review = match = null;
    generated = (writing ? "text-" : "blog-") + randomPart();
    seriesFallback = "series-" + randomPart();
    fields.hidden = $("review").hidden = $("clean").hidden = $("match").hidden = true;
    $("review").replaceChildren();
    $("body").value = "";
    $("name").textContent = source.name;
    $("info").textContent = ".md · .markdown · .mdown · .txt · UTF-8";
    $("local").hidden = false;
    controls();
    try {
      const { readDraftFile } = await import("/design/draft-file.js" + stamp);
      const d = await readDraftFile(source);
      if (closed) return;
      if (target) await compare(target, d);
      else show(d);
      sourceInfo(d, source);
      if (d.tags.some(t => t.includes(","))) setError(T("Kommas trennen Tags. Bitte prüfe die Aufteilung.", "Commas separate tags. Check the split before saving."));
    } catch (e) {
      const messages = {
        extension: T("Wähle eine Markdown- oder Textdatei.", "Choose a Markdown or text file."),
        size: T("Höchstens 600 KiB pro Datei.", "Choose a file up to 600 KiB."),
        encoding: T("Bitte als UTF-8-Text speichern.", "Save the file as UTF-8 text."),
        empty: T("Unter dem Titel fehlt der Text.", "Add some text below the title."),
        comment: T("Ein %% Kommentar ist nicht abgeschlossen.", "A %% comment is missing its closing %%."),
        metadata: T("Prüfe den Kopf zwischen den --- Zeilen auf Fehler oder doppelte Felder.", "Check the header between the --- lines for errors or duplicate fields.")
      };
      setError(messages[e.code] || T("Datei konnte nicht gelesen werden.", "Couldn’t read this file."));
    } finally { reading = false; controls(); }
  }
  function payload() {
    const title = $("title").value.trim(), slug = $("slug").value.trim().toLowerCase();
    const body = $("body").value, en = $("language").value === "en";
    const tags = [...new Set($("tags").value.split(",").map(s => s.trim()).filter(Boolean))];
    if (!title || title.length > titleLimit)
      return setError(T("Titellänge", "Title length") + " · 1–" + titleLimit, "title");
    if (slug.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || (!writing && reserved.includes(slug)))
      return setError(T("Wähle eine freie Adresse mit a–z, 0–9 und Bindestrichen (1–80 Zeichen).", "Choose an available slug with a–z, 0–9 and hyphens (1–80 characters)."), "slug");
    if (!body.trim() || body.length > bodyLimit)
      return setError(T("Textlänge", "Body length") + " · 1–" + bodyLimit, "body");
    if (tags.length > 8 || tags.some(t => t.length > tagLimit || (!writing && /[<>"'&]/.test(t))))
      return setError(T("Nutze bis zu 8 einfache Tags. Zeichen pro Tag", "Use up to 8 plain tags. Characters per tag") + " · 1–" + tagLimit, "tags");
    const draft = { slug, tags, title_de: title, body_de: body, title_en: en ? title : "", body_en: en ? body : "" };
    if (writing) {
      const story = $("kind").value === "story";
      const chapter = story ? Number($("chapter").value) : null;
      const series_id = story && $("series").value !== "new" ? Number($("series").value) : null;
      if (story && (!Number.isInteger(chapter) || chapter < 1 || chapter > 999))
        return setError(T("Kapitelnummer", "Chapter number") + " · 1–999", "chapter");
      if (series_id && items.some(i => i.series_id === series_id && i.chapter === chapter))
        return setError(T("Diese Kapitelnummer ist schon vergeben.", "That chapter number is taken."), "chapter");
      if (story && !series_id) {
        const name = $("series-title").value.trim();
        if (!name || name.length > 80) return setError(T("Titel der Reihe", "Series title") + " · 1–80", "series-title");
        const seriesSlug = slugOf(name) || seriesFallback;
        if (list.some(s => s.slug === seriesSlug))
          return setError(T("Wähle die vorhandene Reihe oder ändere den Titel.", "Select the existing series or change its title."), "series-title");
        draft.newSeries = { title_de: name, title_en: en ? name : "", status: "draft", slug: seriesSlug };
      }
      Object.assign(draft, { kind: $("kind").value, series_id, chapter, status: "draft" });
    } else {
      const summary = $("summary").value.replace(/\s*\n\s*/g, " ").trim();
      if (summary.length > 400) return setError(T("Kurzbeschreibung · höchstens 400 Zeichen.", "Summary · up to 400 characters."), "summary");
      Object.assign(draft, { summary_de: summary, summary_en: en ? summary : "" });
    }
    if (JSON.stringify(draft).length > (writing ? 308000 : 300000))
      return setError(T("Bitte teile den Text in kleinere Abschnitte auf.", "Please split the file into smaller sections."), "body");
    return draft;
  }
  return new Promise(resolve => {
    const abort = () => finish(null);
    function finish(result) {
      if (closed) return;
      closed = true;
      signal?.removeEventListener("abort", abort);
      dialog.close();
      dialog.remove();
      // Tapping a button in WebKit need not focus it, and an asynchronous
      // list refresh may have replaced the original node.
      // A slow comparison can open over the phone's Quick menu. Return
      // to that menu before allowing focus back into the underlying app.
      const sheet = document.querySelector(".shx");
      const owner = sheet ? (sheet.contains(previous) ? previous : sheet) : returnTo?.() || previous;
      if (owner?.isConnected) owner.focus({preventScroll:true});
      resolve(result);
    }
    signal?.addEventListener("abort", abort, { once: true });
    $("pick").onclick = () => $("file").click();
    $("file").onchange = e => { const files = Array.from(e.target.files); e.target.value = ""; selectFiles(files); };
    function advance() {
      if (index + 1 >= queue.length) return finish(lastSaved);
      queue[index++] = null;
      busy = confirming = false;
      target = null;
      delete dialog.dataset.revision;
      dialog.querySelector("#draft-caption").textContent = initialCaption;
      $("local").textContent = localHint;
      // Do not carry a public confirmation, stale fields or focus on Save
      // across files. The next review starts at the file name.
      scroll.tabIndex = -1;
      scroll.focus({ preventScroll:true });
      choose(queue[index]);
    }
    $("skip").onclick = e => {
      if (closed || busy || reading || confirming || e.detail > 1) return;
      if (!modified || confirm(T("Änderungen an dieser Datei verwerfen?", "Discard edits to this file?"))) advance();
    };
    function cancel() {
      if (busy) return;
      if (confirming) { confirming = false; controls(); $("save").focus(); }
      else finish(lastSaved);
    }
    async function reload(row) {
      if (busy || closed || reading || !row || !draft) return;
      reading = true;
      controls();
      try {
        const current = await loadTarget(row.id);
        await compare(current, draft);
        if (!closed) { modified = false; setError(); }
      } catch (e) {
        if (!closed) setError(e.userMessage || T("Vergleich fehlgeschlagen.", "Couldn’t load the saved version."));
      } finally { reading = false; controls(); }
    }
    $("compare").onclick = () => {
      if (!modified || confirm(T("Die Originaldatei ohne die Änderungen in dieser Vorschau vergleichen?", "Compare the original file without your edits in this preview?"))) reload(match);
    };
    $("cancel").onclick = cancel;
    // Confirm public changes in a separate location. A double click on the
    // initial review action must never act as publication consent.
    $("apply").onclick = $("save").onclick = async event => {
      if ((queue.length > 1 && event.detail > 1) || busy || closed || reading || $("save").disabled || confirming !== (event.currentTarget === $("apply"))) return;
      if (conflict) return reload(target);
      setError();
      if (review?.live && !confirming) {
        $("confirm-title").textContent = review.title + " · " + (review.patch.body_de && review.patch.body_en ? "DE + EN" : review.language.toUpperCase());
        confirming = true;
        controls();
        $("cancel").focus();
        return;
      }
      const fieldsToSave = target ? review.patch : payload();
      if (!fieldsToSave) return;
      busy = true;
      controls();
      try {
        const result = target ? await update(target, fieldsToSave, review.language) : await create(fieldsToSave);
        if (closed) return;
        lastSaved = result;
        saved++;
        if (!target && queue.length > 1) {
          const {slug, title_de, title_en, chapter, kind} = fieldsToSave;
          items.push({ id:result.id, slug, title_de, title_en, chapter, kind, series_id:result.series_id });
          if (result.createdSeries && !list.some(s => s.id === result.createdSeries.id)) list.push(result.createdSeries);
        }
        advance();
      } catch (e) {
        if (closed) return;
        busy = confirming = false;
        conflict = !!(target && e.conflict);
        controls();
        if (writing && e.createdSeries) {
          const s = e.createdSeries;
          if (!list.some(v => v.id === s.id)) list.push(s);
          updateLanguage();
          $("series").value = String(s.id);
          chapterSet = true;
          position();
        }
        setError(e.userMessage || T("Speichern fehlgeschlagen. Prüfe deine Verbindung.", "Couldn’t save. Check your connection."), e.field);
      }
    };
    fields.oninput = e => {
      modified = true;
      if (e.target === $("slug")) autoSlug = !e.target.value;
      if (e.target === $("title") && autoSlug) updateSlug();
      if (writing && e.target === $("chapter")) chapterSet = true;
      suggest();
    };
    fields.onchange = suggest;
    $("language").onchange = updateLanguage;
    if (writing) $("kind").onchange = $("series").onchange = position;
    dialog.ondragover = e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); };
    dialog.ondrop = e => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      selectFiles(Array.from(e.dataTransfer.files));
    };
    dialog.onkeydown = e => {
      e.stopPropagation();
      if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); cancel(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") e.preventDefault();
    };
    dialog.oncancel = e => { e.preventDefault(); cancel(); };
    document.getElementById("wins").append(dialog);
    controls();
    dialog.showModal();
    if (file) selectFiles(Array.isArray(file) ? file : [file]);
  });
}

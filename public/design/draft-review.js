/* File revisions only change the fields selected by the author. IDs, status,
   dates, URLs, series and covers always come from the stored record. */
const normalize = text => (text || "").replace(/\r\n?/g, "\n");
const tagsOf = value => {
  if (Array.isArray(value)) return value;
  try { return JSON.parse(value || "[]"); } catch { return []; }
};

// Keep the common margins and anchor separated edits at lines unique to both
// versions. Linear space even when a whole chapter has been rewritten.
export function compareLines(saved, file) {
  const before = normalize(saved).split("\n"), after = normalize(file).split("\n");
  if (!saved) before.pop();
  if (!file) after.pop();
  const positions = lines => {
    const pos = new Map();
    lines.forEach((s, i) => pos.set(s, pos.has(s) ? -1 : i));
    return pos;
  };
  const old = positions(before), next = positions(after), hunks = [];
  let a = 0, b = 0;
  function change(end, stop) {
    while (a < end && b < stop && before[a] === after[b]) { a++; b++; }
    let i = end, j = stop;
    while (i > a && j > b && before[i - 1] === after[j - 1]) { i--; j--; }
    if (i !== a || j !== b) {
      hunks.push({ line: b + 1, removed: before.slice(a, i), added: after.slice(b, j) });
    }
    a = end + 1; b = stop + 1;
  }
  before.forEach((s, i) => {
    const j = next.get(s);
    if (i === old.get(s) && j >= b) change(i, j);
  });
  change(before.length, after.length);
  return hunks;
}

export function paired(row) {
  return !!row.body_en && row.title_de === row.title_en && normalize(row.body_de) === normalize(row.body_en)
    && (row.summary_de || "") === (row.summary_en || "");
}

export function revisionPatch(row, file, {language, title, summary, tags, mirror}) {
  const patch = {};
  const write = (key, value) => {
    if (normalize(row[key]) !== value) patch[key] = value;
  };
  const languages = mirror && paired(row) ? ["de", "en"] : [language === "en" ? "en" : "de"];
  for (const code of languages) {
    write("body_" + code, normalize(file.body));
    if (title && file.title) write("title_" + code, file.title.trim());
    if (summary && file.summary && "summary_de" in row) write("summary_" + code, file.summary.trim());
  }
  if (tags && file.tags.length && JSON.stringify(tagsOf(row.tags)) !== JSON.stringify(file.tags)) {
    patch.tags = [...file.tags];
  }
  return patch;
}

export function renderReview({root, T, writing, lang, row, file, changed}) {
  const live = ["published", "live"].includes(row.status);
  const titleOf = l => row["title_" + l] || row.title_de || row.slug;
  const target = file.language || (lang === "en" && row.body_en ? "en" : "de");
  const checkbox = (key, label) => `<label class="rev-option" hidden><input type="checkbox" data-rev="${key}"><span>${label} <b></b></span></label>`;
  root.innerHTML = `<div class="rev-target"><b data-rev="title"></b>
      <label>${T("Fassung", "Version")}<select data-rev="language"><option value="de">Deutsch</option><option value="en">English</option></select></label>
    </div>
    <div class="rev-keep" data-rev="keep"></div>
    <div class="rev-settings">
      ${checkbox("mirror", T("Beide identischen Fassungen aktualisieren", "Update both matching languages"))}
      ${checkbox("rename", T("Titel übernehmen", "Use file title"))}
      ${checkbox("summary", T("Kurzbeschreibung übernehmen", "Use file summary"))}
      ${checkbox("tags", T("Tags ersetzen", "Replace tags"))}
    </div>
    <div class="rev-toolbar" role="group" aria-label="${T("Vergleich", "Compare")}">
      <button type="button" class="xpbtn" data-view="diff">${T("Änderungen", "Changes")}</button>
      <button type="button" class="xpbtn" data-view="before">${T("Gespeichert", "Saved")}</button>
      <button type="button" class="xpbtn" data-view="after">${T("Datei", "File")}</button>
      <span data-rev="count"></span>
    </div>
    <div class="rev-page" data-rev="preview" tabindex="0" role="region" aria-label="${T("Dateivergleich", "File comparison")}"></div>
    <p data-rev="notice"></p>`;
  const $ = key => root.querySelector(`[data-rev="${key}"]`);
  $("language").value = target;
  $("keep").textContent = (writing && row.chapter ? T("Kapitel ", "Chapter ") + row.chapter + " · " : "")
    + row.slug + " · " + (writing ? T("Adresse und Zuordnung bleiben erhalten.", "Keeps its link and placement.") :
      T("Adresse und Titelbild bleiben erhalten.", "Keeps its link and cover."));
  function option(key, visible, checked, text = "") {
    const box = $(key);
    box.parentElement.hidden = !visible;
    box.checked = visible && checked;
    box.parentElement.querySelector("b").textContent = text;
  }
  const preview = $("preview");
  let view = "diff", language, before, hunks;
  function show() {
    root.querySelectorAll("button[data-view]").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === view));
    preview.replaceChildren();
    if (view === "diff") {
      const add = (name, text) => {
        const line = document.createElement("div");
        line.className = "rev-" + name;
        line.textContent = text;
        preview.append(line);
      };
      if (!hunks.length) add("line", T("Der Text ist unverändert.", "The body is unchanged."));
      // Show Markdown's trailing spaces (hard breaks) in this view only.
      const marks = lines => lines.map(line => line.replace(/[ \t]+$/, m => m.replace(/ /g, "·").replace(/\t/g, "⇥")));
      // The full originals are always available, even for thousands of edits.
      for (const part of hunks.slice(0, 100)) {
        add("line", T("Zeile ", "Line ") + part.line);
        if (part.removed.length) add("minus", "− " + marks(part.removed).join("\n− "));
        if (part.added.length) add("plus", "+ " + marks(part.added).join("\n+ "));
      }
      if (hunks.length > 100) add("line", T("Erste 100 Änderungen. Unter „Datei“ siehst du den ganzen Text.", "First 100 edits. Open File for the full text."));
    } else preview.textContent = view === "before" ? before || T("Noch keine Fassung.", "No saved text.") : file.body;
    preview.scrollTop = 0;
  }
  function update() {
    const patch = revisionPatch(row, file, {
      language, title: $("rename").checked, summary: $("summary").checked, tags: $("tags").checked, mirror: $("mirror").checked
    });
    let issue = "";
    if (!Object.keys(patch).length) issue = T("Keine Änderungen.", "No changes.");
    else if (!before && !row["title_" + language] && !patch["title_" + language]) issue = T("Für diese Sprache fehlt noch der Titel.", "Choose a title for this language.");
    else if (file.body.length > (writing ? 150000 : 100000) || JSON.stringify(patch).length > (writing ? 308000 : 299900))
      issue = T("Die Datei ist zu lang.", "The text is too long.");
    else if ($("rename").checked && file.title.length > (writing ? 120 : 140))
      issue = T("Der Titel ist zu lang.", "The file title is too long.");
    else if ($("summary").checked && file.summary.length > 400)
      issue = T("Die Beschreibung ist zu lang.", "The file summary is too long.");
    else if (patch.tags && (patch.tags.length > 8 || patch.tags.some(t => t.length > (writing ? 30 : 32) || !writing && /[<>"'&,]/.test(t))))
      issue = T("Bitte prüfe die Tags in der Datei.", "Check the tags in your file.");
    const note = $("notice");
    note.classList.toggle("warn", !!issue || live);
    note.textContent = issue || (live ? T("Die gespeicherte Fassung ist veröffentlicht. Bestätige die Änderung im nächsten Schritt.", "This version is public. Review and confirm the update in the next step.")
      : "");
    note.hidden = !note.textContent;
    changed({ patch, valid: !issue, language, live, title: titleOf(language) });
  }
  function selectLanguage() {
    language = $("language").value;
    before = normalize(row["body_" + language]);
    $("title").textContent = titleOf(language);
    const savedTitle = row["title_" + language];
    option("mirror", paired(row), false);
    option("rename", file.title && file.title !== savedTitle, !savedTitle || file.titleSource !== "file", file.title);
    option("summary", !writing && file.summary && file.summary !== row["summary_" + language], false, file.summary);
    option("tags", file.tags.length && JSON.stringify(tagsOf(row.tags)) !== JSON.stringify(file.tags), false, file.tags.join(", "));
    hunks = compareLines(before, file.body);
    let removed = 0, added = 0;
    for (const part of hunks) { removed += part.removed.length; added += part.added.length; }
    $("count").textContent = "+" + added + "  −" + removed;
    view = "diff";
    show(); update();
  }
  root.querySelectorAll("[data-view]").forEach(b => b.onclick = () => { view = b.dataset.view; show(); });
  root.onchange = event => event.target === $("language") ? selectLanguage() : update();
  selectLanguage();
}

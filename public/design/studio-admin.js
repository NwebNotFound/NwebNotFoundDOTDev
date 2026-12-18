// Loaded only inside the owner's authenticated administration window.
// Opening the file chooser never uploads a file. Publishing is a separate action.
const API = "/api/admin/studio";
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
const slug = name => name.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g,"")
  .replace(/[^a-z0-9]+/g, "-").slice(0, 60).replace(/^-|-$/g, "");
const basename = name => name.replace(/\.[^.]+$/, "");
const ext = file => file.name.split(".").pop().toLowerCase();

// Keep the owner’s file types distinct, even without color.
const glyphs = {
  project: '<path fill="#14284c" d="M1 1h12v1h1v1h1v12H1z"/><path fill="#2869af" d="M2 2h10v1h1v1h1v10H2z"/><path fill="#ccd6e5" d="M4 2h7v5H4z"/><path fill="#27324a" d="M5 2h2v4H5z"/><path fill="#fff" d="M4 9h8v5H4z"/><path fill="#ee9e32" d="M4 9h8v2H4z"/>',
  loop: '<path fill="#193050" d="M2 2h9V0h2v2h2v4h-2v2h-2V6H4v3H0V4h2zM14 14H5v2H3v-2H1v-4h2V8h2v2h7V7h4v5h-2z"/><path fill="#57d097" d="M2 3h10V2h1v1h1v2h-1v1h-1V5H3v3H1V4h1zM14 13H4v1H3v-1H2v-2h1v-1h1v1h9V8h2v4h-1z"/>',
  track: '<path fill="#202c4c" d="M1 1h14v14H1z"/><path fill="#38496d" d="M2 2h12v12H2z"/><path fill="#ffca55" d="M3 7h1v3H3zM5 4h1v8H5zM7 6h1v4H7zM9 3h1v10H9zM11 5h1v6h-1zM13 7h1v2h-1z"/>',
  drive: '<path fill="#172944" d="M0 5h1V3h1V2h12v1h1v2h1v9H0z"/><path fill="#9caec9" d="M1 8h14v5H1zM2 5h12v2H2z"/><path fill="#ecf1f8" d="M3 3h10v2H3zM2 5h12v1H2zM1 7h14v2H1z"/><path fill="#172944" d="M2 10h8v1H2zM12 10h2v2h-2z"/><path fill="#c6ff6b" d="M12 10h1v1h-1z"/>'
};
function glyph(kind) {
  return `<svg class="sa-icon" aria-hidden="true" viewBox="0 0 16 16" shape-rendering="crispEdges">${glyphs[kind]}</svg>`;
}

function metadata(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), audio = document.createElement("audio");
    const stop = () => { clearTimeout(timer); URL.revokeObjectURL(url); };
    const fail = () => { stop(); reject(new Error("invalid_audio")); };
    const timer = setTimeout(fail, 15000);
    audio.onloadedmetadata = () => {
      if (!(audio.duration > 0 && Number.isFinite(audio.duration))) return fail();
      stop();
      resolve(audio.duration);
    };
    audio.onerror = fail;
    audio.preload = "metadata";
    audio.src = url;
  });
}

// Read PCM samples in small pieces. No full-size duplicate or full-song decode.
function wavePeaks(buffer, offset, fmt, peaks) {
  const view = new DataView(buffer);
  const end = Math.min(fmt.frames, Math.floor((offset + buffer.byteLength - fmt.offset) / fmt.frame));
  const first = Math.max(0, Math.ceil((offset - fmt.offset) / fmt.frame));
  const step = Math.max(1, Math.floor(fmt.frames / 120000));
  for (let i = first; i < end; i += step) {
    const p = i * fmt.frame + fmt.offset - offset;
    const value = fmt.encoding === 3 ? view.getFloat32(p, true) : fmt.bits === 16 ?
      view.getInt16(p, true) / 32768 : fmt.bits === 24 ?
      view.getInt16(p + 1, true) / 32768 : view.getInt32(p, true) / 2147483648;
    const bin = Math.floor(i * peaks.length / fmt.frames);
    if (Number.isFinite(value)) peaks[bin] = Math.min(100, Math.max(peaks[bin], Math.round(Math.abs(value) * 100)));
  }
}

export async function mountStudioAdmin(root, { lang, stamp, signal }) {
  const { LIMIT, STEM_LIMIT, PART, TYPES, sizeLabel, inspect, crc32, pcmWave } = await import("/design/studio-format.js" + stamp);
  const en = lang === "en", T = (a,b) => en ? b : a, $ = s => root.querySelector(s);
  const size = n => sizeLabel(n, lang), home = en ? "/en/music" : "/music";
  const labels = { track: "Track", loop: "Loop", project: T("FLP-Projekt","FLP project") };
  const msg = {
    conflict: T("Diese Version ist veraltet. Studio neu laden.", "This version has changed. Reload Studio."),
    id_taken: T("Diese Adresse ist belegt. Wähle eine andere.", "That address is in use. Choose a different one."),
    terms_required: T("Ergänze die Nutzungsbedingungen für Downloads.", "Add usage terms for downloads."),
    not_cleared: T("Bestätige die Rechte für alle Dateien.", "Confirm that all files are cleared for release."),
    alignment: T("Mix und Stems müssen gleich viele Samples und dieselbe Abtastrate haben.", "The mix and stems need matching sample counts and sample rates."),
    loop_length: T("Loops dürfen höchstens 90 Sekunden lang sein.", "Loops can be up to 90 seconds long."),
    invalid_audio: T("Format nicht erkannt. Exportiere eine PCM-WAV oder MP3 aus FL Studio.", "Unrecognized format. Export a PCM WAV or MP3 from FL Studio."),
    invalid_files: T("Prüfe Dateityp, Größe und Titel.", "Check the file type, size and title."),
    invalid_item: T("Bitte prüfe Titel, Adresse, Tempo und Tags.", "Check the title, address, tempo and tags."),
    stems_too_large: T("Die Stems zusammen dürfen bis zu 216 MiB groß sein.", "Combined stems can be up to 216 MiB."),
    storage_full: T("Nicht genug freier Speicher.", "There isn’t enough space for this upload."),
    wav_only: T("Für Loops, Mix-Downloads und Stems brauchst du WAV-Dateien.", "Use WAV for loops, downloadable mixes and stems."),
    syncing: T("Die Dateien werden noch bereitgestellt. Warte kurz und versuche es erneut.", "Files are still syncing. Try again shortly."),
    not_found: T("Sitzung abgelaufen oder kein Zugriff.", "Session expired or access denied."),
    invalid_tag: T("Nutze die Track-ID und eine Version, etwa -v1.", "Use the track ID with a version such as -v1."),
    release_mismatch: T("GitHub-Release nicht gefunden oder Dateien stimmen nicht überein. Vergleiche Namen, WAVs und ZIP.", "Couldn’t match that public GitHub release. Check the names, WAVs and ZIP."),
    backup_required: T("Bestätige die Sicherung deiner Originale.", "Confirm that your originals are backed up."),
    archive_locked: T("Titel, BPM, Tonart und Nutzungsbedingungen gehören zum Archiv.", "Title, tempo, key and terms are locked to the archived package."),
    checksum: T("Die Datei hat sich geändert. Prüfe den Export und lade ihn erneut hoch.", "The file changed during upload. Check the export and retry."),
    different: T("Wähle die ursprünglichen Dateien in derselben Reihenfolge.", "Choose the original files in the same order."),
  };
  const message = e => msg[e.message] || T("Studio ist gerade nicht erreichbar. Versuche es erneut.", "Studio is unavailable. Try again.");
  // Some native media stacks support public HTTP WAVs, but cannot load a
  // local Blob or attach the session to a private media request. Keep the
  // authenticated download available, without ever creating public URLs.
  const canPreview = !!(window.AudioContext || window.webkitAudioContext) ||
    await metadata(pcmWave(new Float32Array(800),8000)).then(()=>true,()=>false);
  if (signal.aborted) return;
  const listenOffline = T("Zum Anhören die private Datei herunterladen.", "Download the private file to listen on this device.");
  let list, previewURL, busy = false, picked = null, stems = [];
  function stop() {
    root.querySelectorAll("audio").forEach(a => { a.pause(); a.removeAttribute("src"); a.load(); });
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = null;
  }
  signal.addEventListener("abort", stop, { once: true });
  root.addEventListener("error", e => {
    const a = e.target;
    if (a.tagName !== "AUDIO" || !a.hasAttribute("src")) return;
    const hint = document.createElement("small");
    hint.textContent = a.closest(".sa-preview") ? listenOffline :
      T("Keine Vorschau in diesem Browser.", "This browser can’t preview this file.");
    a.replaceWith(hint);
  }, {capture:true, signal});
  root.addEventListener("play", e => {
    document.dispatchEvent(new CustomEvent("nwebos:audio", { detail: root }));
    for (const a of root.querySelectorAll("audio")) if (e.target !== a) a.pause();
  }, { capture: true, signal });
  document.addEventListener("nwebos:audio", e => {
    if (e.detail !== root) root.querySelectorAll("audio").forEach(a => a.pause());
  }, { signal });
  const api = async (path, body, version) => {
    const data = body instanceof ArrayBuffer;
    const options = data ? { method:"PUT", headers: { "Content-Type":"application/octet-stream", "If-Match": String(version) }, body } :
      body ? { method:"POST", headers: { "Content-Type":"application/json" }, body: JSON.stringify(body) } : {};
    const response = await fetch(API + path, { ...options, signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  };
  // Keep the remaining quota precise enough to see the cost of a single stem.
  const spaceLeft = n => n < 1024 ** 3 ? size(n) :
    (n / 1024 ** 2).toLocaleString(lang, { maximumFractionDigits: 1 }) + " MiB";
  const button = (action, text, cls="") => `<button type="button" class="xpbtn ${cls}" data-sa="${action}">${text}</button>`;
  const scroll = () => { root.closest(".admin-scroll").scrollTop = 0; };
  async function overview(next, note = "") {
    stop();
    picked = null; stems = [];
    root.innerHTML = `<p role="status">${T("Bibliothek wird geladen …", "Loading library …")}</p>`;
    try {
      list = await api("");
      if (signal.aborted) return;
      const item = list.items.find(i => i.id === next);
      if (item) return form(item.kind, item, note);
      const free = Math.max(0, list.quota - list.used);
      const add = (kind, label, hint) => `<button type="button" class="sa-create" data-sa="${kind}">
        ${glyph(kind)}<span><b>${label}</b><small>${hint}</small></span></button>`;
      root.innerHTML = `<div class="sa-top">
        ${glyph("drive")}
        <div class="sa-storage"><b>${T("Speicher", "Storage")}</b>
          <span>${size(free)} ${T("frei", "free")}</span>
          <meter aria-label="${T("Belegter Speicher", "Storage used")}" value="${list.used}" max="${list.quota}"></meter>
          <small>${size(list.used)} ${T("von", "of")} ${size(list.quota)} ${T("belegt", "used")}</small>
        </div><a class="xpbtn" href="${home}" data-fresh>${T("Zur Bibliothek", "View library")}</a>
      </div>
      ${note ? `<p role="status">${esc(note)}</p>` : ""}
      <div class="sa-createbar">
        ${add("track",T("Track hochladen","Upload track"),T("Mix und bis zu 8 Stems","Mix and up to 8 stems"))}
        ${add("loop",T("Loop hochladen","Upload loop"),T("WAV bis 90 Sekunden","WAV up to 90 seconds"))}
        ${add("project",T("FLP sichern","Save FLP"),T("Privates FL-Projekt","Private FL project"))}
      </div>
      <h3 class="admin-sec">${T("Meine Dateien","My files")} (${list.items.length})</h3>
      <div class="sa-list">${list.items.map(item => `<button type="button" data-item="${item.id}">
        ${glyph(item.kind)}<span><b>${esc(item.title)}</b><small>${labels[item.kind]} · ${size(item.bytes)}</small></span>
        <b class="sa-state ${item.state === "live" ? "live" : !item.ready ? "partial" : ""}">${item.state === "live" ? "Live" : !item.ready ? T("Unvollständig","Incomplete") : item.kind === "project" ? T("Privat","Private") : T("Entwurf","Draft")}</b>
      </button>`).join("")}</div>
      ${list.items.length ? "" : `<div class="sa-start">${T("Deine hochgeladenen Dateien erscheinen hier. Du entscheidest später, was du veröffentlichst.", "Uploads appear here. You choose what to publish later.")}</div>`}
      <details class="sa-guide" ${list.items.length ? "" : "open"}><summary>${T("Aus FL Studio exportieren", "Exporting from FL Studio")}</summary>
        <p>${T("FLP-Dateien bleiben privat. Für die Wiedergabe in FL Studio unter Datei → Exportieren eine WAV oder MP3 erstellen. Für Stems die Option „Split mixer tracks“ wählen.",
          "FLP files stay private. To share playable audio, choose File → Export in FL Studio and render a WAV or MP3. Choose “Split mixer tracks” for stems.")}</p>
      </details>`;
      scroll();
    } catch (e) {
      if (!signal.aborted) root.innerHTML = `<p role="alert">${esc(message(e))}</p>${button("back",T("Neu laden","Reload"))}`;
    }
  }
  let current, kind;
  function archiveTools(item) {
    if (!item || item.kind !== "track" || item.files.length < 2) return "";
    const repo = "https://github.com/NwebNotFound/studio-files/releases/";
    const ext = (url, name) => `<a class="xpbtn" href="${repo}${url}" target="_blank" rel="noopener noreferrer">${name} ↗︎</a>`;
    if (item.archive) return `<div class="sa-note">${ext("tag/"+item.archive.tag, item.archive.tag)}
      <p>${T("Die vollständigen Stems bleiben auf GitHub öffentlich, auch wenn du den Track hier zurückziehst oder löschst. Titel, BPM, Tonart und Bedingungen sind im Paket festgelegt.",
        "The full stems stay public on GitHub if you withdraw or delete this track here. The package fixes the title, BPM, key and terms.")}</p>
      ${item.archive.pending ? button("archive",T("Speicherbereinigung abschließen", "Finish freeing storage")) : ""}</div>`;
    if (item.state !== "live") return "";
    return `<details class="sa-archive">
      <summary>${T("Speicher freigeben mit GitHub Releases", "Free up space with GitHub Releases")}</summary>
      <p>${T("Lade die Stem-WAVs oben und das ZIP unten herunter. Hänge die unveränderten Dateien an ein neues öffentliches Release an. Verwende den Tag unten.",
        "Download each stem WAV above and the ZIP below. Attach those exact files to a new public release using the tag below.")}</p>
      <div class="sa-actions"><a class="xpbtn" href="${API}/${item.id}/stems.zip" download>${esc(item.id)}-Stems.zip ↓ ${size(item.zipBytes)}</a>
      ${ext("new?tag="+item.id+"-v1", T("GitHub-Release anlegen","Create release on GitHub"))}</div>
      <label>GitHub tag<input name="tag" maxlength="72" value="${item.id}-v1" spellcheck="false"></label>
      <div class="sa-actions">${button("check_archive",T("Dateien prüfen", "Verify files"))}</div>
      <div data-verified></div>
    </details>`;
  }
  function form(type, item = null, note = "") {
    stop();
    kind = type; current = item;
    picked = null; stems = [];
    const m = item || {}, flp = type === "project", live = item?.state === "live";
    const upload = !item || !item.ready, loop = type === "loop";
    const locked = item?.archive ? "readonly" : "";
    const resuming = !!item && upload;
    const field = (name, label, max, extra="") => `<label>${label}<input name="${name}" maxlength="${max}" value="${esc(name === "tags" ? m.tags?.join(", ") : m[name] || "")}" ${extra}></label>`;
    const tracks = list.items.filter(t => t.kind === "track" && t.state === "live");
    const ready = item?.ready && item.state !== "deleting";
    root.innerHTML = `<div class="sa-path">${button("back",T("‹ Dateien","‹ Files"))}${glyph(type)}<strong>${labels[type]} · ${live ? "Live" : T("Privat","Private")}</strong></div>
      <form class="sa-form">
        ${upload ? `<fieldset class="sa-upload"><legend>${item ? T("Upload fortsetzen","Resume upload") : T("Dateien auswählen","Choose files")}</legend>
        <label>${flp ? T("FL-Studio-Projekt (.flp)","FL Studio project (.flp)") : loop ? "Loop · WAV" : "Mix · WAV, MP3, M4A, FLAC, OGG"}
          <input required type="file" name="main" accept="${flp ? ".flp" : loop ? ".wav" : ".wav,.mp3,.m4a,.flac,.ogg"}"></label>
        ${type === "track" ? `<small role="status" data-mix-mode hidden></small><label>${T("Stems · bis zu 8 WAVs (zusammen 216 MiB), gleicher Start und gleiche Länge wie der WAV-Mix", "Stems · up to 8 WAVs (216 MiB total). Match the start and length of the WAV mix.")}<input type="file" name="stems" multiple accept=".wav"></label>` : ""}
        <small>${T("Pro Datei bis zu", "Up to")} ${size(LIMIT)} ${T("·", "per file ·")} ${size(Math.max(0,list.quota-list.used))} ${T("frei", "free")}</small>
        <div data-selection></div></fieldset>` : ""}
        ${ready && type === "track" ? '<p class="sa-note" data-mix-mode hidden></p>' : ""}
        ${ready ? `<div class="sa-preview">${!flp && !canPreview ? `<small>${listenOffline}</small>` : ""}${item.files.map((file,i) => `<div><a href="${API}/${item.id}/${i}?download" download>${esc(file.filename)} ↓ ${size(file.bytes)}</a>
            ${flp || !canPreview || i && m.archive ? "" : `<audio preload="none" controls src="${API}/${item.id}/${i}" aria-label="${esc(file.name)}"></audio>`}</div>`).join("")}</div>` : ""}
        ${resuming ? `<p>${T("Wähle die ursprünglichen Dateien in derselben Reihenfolge. Du kannst die Angaben nach dem Upload bearbeiten.",
          "Select the original files in order. You can edit the details once the upload finishes.")}</p>` : ""}
        <fieldset class="sa-fields" ${live || resuming || m.state === "deleting" ? "disabled" : ""}>
          <legend>${T("Details", "Details")}</legend>
          ${field("title",T("Titel","Title"),120,"required " + locked)}
          ${field("id",T("Kennung für die Adresse","Link ID"),63,'required pattern="[a-z0-9][a-z0-9\\-]{0,62}" ' + (item ? "readonly" : ""))}
          ${flp ? "" : `${field("bpm","BPM",6,'type="number" step="0.01" min="0" max="999" ' + locked)}
          ${field("key",T("Tonart (optional)","Key (optional)"),16,locked)}
          ${field("tags",T("Tags, durch Kommas getrennt","Tags, separated by commas"),360)}
          ${loop ? field("instrument",T("Instrument","Instrument"),40) + `<label>Track<select name="parent"><option value="">${T("Eigenständig","Standalone")}</option>${tracks.map(t => `<option value="${t.id}" ${m.parent === t.id ? "selected" : ""}>${esc(t.title)}</option>`).join("")}</select></label>` : ""}
          <label class="wide">${T("Zum Release", "Release notes")}<textarea name="info" maxlength="800" rows="2">${esc(m.info)}</textarea></label>
          ${loop ? "" : `<label class="wide tick"><input type="checkbox" name="download" ${m.download ? "checked" : ""}>${T("Mix als WAV zum Download anbieten","Offer the mix WAV for download")}</label>`}
          <label class="wide">${T("Nutzungsbedingungen für Downloads", "Usage terms for downloads")}
          <textarea name="terms" ${locked} maxlength="1500" rows="3" placeholder="${T("Kommerzielle Nutzung, Credits, Weitergabe und Content ID", "Commercial use, credit, raw redistribution and Content ID")}">${esc(m.terms)}</textarea></label>
          ${ready && !live ? `<label class="wide tick"><input type="checkbox" name="cleared">${T("Ich darf diese Aufnahme veröffentlichen und alle angebotenen Dateien einzeln weitergeben.", "I have permission to publish this recording and distribute each offered file separately.")}</label>` : ""}`}
        </fieldset>
        ${archiveTools(item)}
        <div class="sa-footer">
        <p data-result role="status">${esc(note)}</p><progress aria-label="Upload" hidden max="1" value="0"></progress>
        <div class="sa-actions">
        ${m.state === "deleting" ? "" : live ? `<a class="xpbtn" href="${home}?${type}=${item.id}">${T("Öffnen", "Open release")}</a>${button("withdraw",T("Zurückziehen","Withdraw"))}` :
          upload ? button("upload", item ? T("Fortsetzen", "Resume") : T("Privat hochladen", "Upload privately"), "go") :
          button("save", T("Speichern","Save")) + (flp ? "" : button("publish", T("Veröffentlichen","Publish"),"go"))}
        ${item && !live ? button("delete",T("Löschen …","Delete …"),"danger") : ""}
        </div></div>
      </form>`;
    scroll();
    const f = $("form");
    f.onsubmit = e => e.preventDefault();
    if (f.elements.tag) f.elements.tag.oninput = () => { $("[data-verified]").replaceChildren(); };
    let automatic = true;
    f.elements.id.oninput = () => { automatic = false; };
    f.elements.title.oninput = () => { if (!item && automatic) f.elements.id.value = slug(f.elements.title.value); };
    // Keep WAV selections in the picker while comparing exports. Hidden
    // options must never reserve space, attach files or grant a download.
    function mixMode(format) {
      const note = $("[data-mix-mode]");
      if (!note) return false;
      const stream = !!format && format !== "wav" && format !== "flp" && Object.hasOwn(TYPES,format);
      for (const control of [f.elements.stems, f.elements.download, f.elements.terms]) {
        if (!control) continue;
        control.closest("label").hidden = stream;
        control.disabled = stream;
      }
      note.hidden = !stream;
      if (!stream) { note.textContent = ""; return false; }
      const advice = format === "mp3" ? "" :
        T(" Für mehr Geräte empfiehlt sich MP3 oder WAV.", " For wider support, export MP3 or WAV.");
      note.textContent = format.toUpperCase() + T(" · Nur Streaming.", " · Streaming only.") +
        (upload ? T(" Stems und Downloads brauchen einen WAV-Mix.", " Stems and downloads need a WAV mix.") : "") + advice;
      return true;
    }
    if (item) mixMode(item.files[0].ext);
    if (upload) {
      const refresh = () => {
        // A validation message belongs to the previous selection. Preserve
        // edited labels only for stems that remain the same file.
        const key = file => JSON.stringify([file.name, file.size, file.lastModified]);
        const stemLabels = new Map(stems.map((file, i) => [key(file), f.elements["stem" + i]?.value]));
        $("[data-result]").textContent = "";
        stop();
        picked = f.elements.main.files[0];
        stems = [...(f.elements.stems?.files || [])];
        const stream = mixMode(picked ? ext(picked) : item?.files[0].ext);
        if (!picked) { $("[data-selection]").replaceChildren(); return; }
        if (!item && !f.elements.title.value) {
          f.elements.title.value = basename(picked.name).slice(0, 120);
          f.elements.title.oninput();
        }
        if (!flp && canPreview) previewURL = URL.createObjectURL(picked);
        const total = stream ? picked.size : [picked,...stems].reduce((n,x) => n+x.size,0);
        const remaining = list.quota - list.used - total;
        // Interrupted uploads already reserve their full size. Do not count them twice.
        const after = resuming ? "" : remaining < 0 ?
          `<span class="sa-short">${size(-remaining)} ${T("fehlen", "over capacity")}</span>` :
          `<span>${T("Danach frei", "Free after upload")} · ${spaceLeft(remaining)}</span>`;
        $("[data-selection]").innerHTML = `<div class="sa-estimate" role="status"><strong>${size(total)} ${T("ausgewählt","selected")}</strong>${after}</div>
          ${flp ? `<p>${T("Eine FLP enthält keine externen Samples oder Plugins.", "An FLP does not bundle external samples or plug-ins.")}</p>` :
            canPreview ? `<audio controls preload="metadata" aria-label="${T("Vorschau","Preview")}" src="${previewURL}"></audio>` : ""}
          ${stems.map((s,i) => `<label ${stream ? "hidden" : ""}><span>${T("Spur","Stem")} ${i+1} · ${size(s.size)}</span><input maxlength="60" ${stream ? "disabled" : ""} name="stem${i}" value="${esc(item?.files[i+1]?.name || stemLabels.get(key(s)) || basename(s.name).slice(0,60))}" ${resuming ? "readonly" : "required"}></label>`).join("")}`;
      };
      f.elements.main.onchange = refresh;
      if (f.elements.stems) f.elements.stems.onchange = refresh;
    }
  }

  async function durationOf(file, type) {
    if (canPreview) {
      try { return await metadata(file); }
      catch { /* A local blob may be unreadable even for a supported stream. */ }
    }
    signal.throwIfAborted();
    const { fileDuration } = await import("/design/studio-timing.js" + stamp);
    const seconds = await fileDuration(file, type, signal);
    if (!seconds) throw new Error("invalid_audio");
    return seconds;
  }

  async function sendFiles(formData, fields) {
    const files = [picked, ...(formData.has("stems") ? stems : [])], infos = [];
    const meter = $("progress"), status = $("[data-result]");
    const total = files.reduce((s,f) => s+f.size,0);
    if (files.length > 9 || files.some(f => f.size < 12 || f.size > LIMIT || !Object.hasOwn(TYPES,ext(f)))) throw new Error("invalid_files");
    if (kind === "project" !== (ext(picked) === "flp")) throw new Error("invalid_audio");
    if ((files.length > 1 || fields.download || kind === "loop") && files.some(f => ext(f) !== "wav")) throw new Error("wav_only");
    if (total - picked.size > STEM_LIMIT) throw new Error("stems_too_large");
    if (!current && list.used + total > list.quota) throw new Error("storage_full");
    meter.hidden = false;
    meter.max = 2 * total;
    meter.value = 0;
    for (const [i, file] of files.entries()) {
      status.textContent = T("Prüfe ", "Checking ") + file.name;
      const type = ext(file), peaks = type === "wav" ? new Array(i ? 120 : 320).fill(0) : [];
      let format, crc = 0;
      for (let offset = 0; offset < file.size; offset += PART) {
        signal.throwIfAborted();
        const chunk = await file.slice(offset, offset + PART).arrayBuffer();
        if (!offset) {
          format = inspect(chunk, file.size, type);
          if (!format) throw new Error("invalid_audio");
          if (kind === "loop" && format.duration > 90) throw new Error("loop_length");
          if (i && (format.rate !== infos[0].rate || format.frames !== infos[0].frames)) throw new Error("alignment");
        }
        if (peaks.length) wavePeaks(chunk, offset, format, peaks);
        crc = crc32(new Uint8Array(chunk), crc);
        meter.value += chunk.byteLength;
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      const duration = kind === "project" ? 0 : format.duration || await durationOf(file, type);
      infos.push({ ...format, name: i ? formData.get("stem" + (i-1)) : labels[kind], bytes: file.size, ext:type, duration, crc, peaks });
    }
    if (current && (infos.length !== current.files.length || infos.some((f,i) => f.bytes !== current.files[i].bytes || f.crc !== current.files[i].checksum))) throw new Error("different");
    signal.throwIfAborted();
    const id = current?.id || fields.id;
    let { version } = current || await api("", { ...fields, files: infos, kind });
    try {
      for (const [i, file] of files.entries()) {
        for (let part = 0; part * PART < file.size; part++) {
          const chunk = file.slice(part*PART, (part+1)*PART);
          status.textContent = T("Lade hoch", "Uploading") + " · " + file.name + " · " + Math.floor((meter.value-total)*100/total) + "%";
          if (part >= (current?.files[i].received || 0)) {
            // Some WebKit builds send bytes from offset zero for disk-backed
            // Blob slices. Materialize just this part before handing it to fetch.
            const result = await api(`/${id}/${i}/${part}`, await chunk.arrayBuffer(), version);
            version = result.version;
          }
          meter.value += chunk.size;
        }
      }
      await overview(id, T("Privat gespeichert.", "Saved privately."));
    } catch (e) {
      if (!signal.aborted) await overview(id, message(e) + " " + T("Wähle die Dateien erneut zum Fortsetzen.", "Reselect your files to resume."));
    }
  }

  root.addEventListener("click", async e => {
    const b = e.target.closest("button");
    if (!b || busy) return;
    if (b.dataset.item) return form(list.items.find(i => i.id === b.dataset.item).kind, list.items.find(i => i.id === b.dataset.item));
    const action = b.dataset.sa;
    if (!action) return;
    if (action === "back") return overview();
    if (Object.hasOwn(labels, action)) return form(action);
    if (action === "delete") {
      b.replaceWith(Object.assign(document.createElement("span"), { className:"sa-confirm" }));
      $(".sa-confirm").innerHTML = esc(T("Dateien endgültig löschen?", "Permanently delete these files?")) + " " +
        button("confirm",T("Löschen","Delete"),"danger") + button("cancel",T("Abbrechen","Cancel"));
      $('[data-sa="cancel"]').focus();
      return;
    }
    if (action === "cancel") {
      // Cancel only the prompt. Keep any unsaved metadata and file selections.
      $(".sa-confirm").outerHTML = button("delete",T("Löschen …","Delete …"),"danger");
      $('[data-sa="delete"]').focus();
      return;
    }
    const f = $("form");
    if (!["confirm","withdraw"].includes(action) && !f.reportValidity()) return;
    const fd = new FormData(f);
    const fields = Object.fromEntries([...fd].filter(([,v]) => typeof v === "string"));
    fields.tags = (fields.tags || "").split(",").map(t => t.trim()).filter(Boolean);
    fields.download = fd.has("download");
    if (current?.terms && !fd.has("terms")) fields.terms = current.terms;
    fields.cleared = fd.has("cleared");
    if (action === "archive" && !current.archive && !fd.has("backup")) {
      $("[data-result]").textContent=msg.backup_required;
      return;
    }
    busy = true;
    const buttons = [...root.querySelectorAll("button:not(:disabled),fieldset:not(:disabled),input[name=tag]:not(:disabled)")];
    buttons.forEach(x => x.disabled = true);
    try {
      if (action === "upload") await sendFiles(fd, fields);
      else if (action === "archive" || action === "check_archive") {
        $("[data-result]").textContent = T("Vergleiche Prüfsummen …", "Comparing checksums …");
        const tag = current.archive?.tag || fields.tag.trim();
        const result = await api("/" + current.id, { action, version:current.version, tag,
          confirm:action === "archive" ? current.id : "", backup: fd.has("backup") || !!current.archive?.pending });
        if (action === "check_archive") {
          $("[data-result]").textContent="";
          $("[data-verified]").innerHTML = `<p>${T("Alle Prüfsummen stimmen. Freier Speicher danach", "All checksums match. Space saved")} · ${size(result.savings)}</p>
            <p>${T("Studio behält den Mix und die ersten 20 Sekunden der Stems. Die vollständigen Stems und das ZIP bleiben öffentlich auf GitHub.",
              "Studio keeps the mix and the first 20 seconds of each stem. Full stems and the ZIP will stay public on GitHub.")}</p>
            <label class="tick"><input type="checkbox" name="backup">${T("Ich habe eine eigene Sicherung. Vollständige Stems aus Studio entfernen.", "I have backed up the originals. Remove full stems from Studio.")}</label>
            ${button("archive",T("GitHub verknüpfen und Speicher freigeben", "Link GitHub and free storage"),"go")}`;
        } else {
          document.dispatchEvent(new Event("nwebos:studio-changed"));
          await overview(current.id, T("Freigegeben", "Freed") + " · " + size(result.savings));
        }
      } else {
        const remove = action === "confirm";
        $("[data-result]").textContent = T("Speichert …", "Saving …");
        await api("/" + current.id, { ...fields, action: remove ? "delete" : action, version: current.version, confirm: remove ? current.id : "" });
        if (action === "publish" || action === "withdraw") document.dispatchEvent(new Event("nwebos:studio-changed"));
        await overview(remove ? "" : current.id, action === "publish" ? T("Veröffentlicht.", "Published.") : T("Gespeichert.", "Saved."));
      }
    } catch (er) {
      if (!signal.aborted && action === "archive") await overview(current.id, message(er));
      else if (!signal.aborted && $("[data-result]")) $("[data-result]").textContent = message(er);
    } finally {
      busy = false;
      buttons.forEach(x => x.disabled = false);
      if ($("progress")) $("progress").hidden = true;
    }
  }, { signal });
  await overview();
}

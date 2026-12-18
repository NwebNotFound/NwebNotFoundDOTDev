// Gallery administration (T-99 part 2, docs/gallery.md "Verwaltung"). Loaded only inside the owner's Verwaltung window
// (public/design/nwebos-admin.js, section "gallery"); the API answers nobody else (src/gallery-admin.js).
//
// Upload: the picture is read and re-encoded in this browser, so camera data, GPS and the original never leave the PC.
// Orientation is applied. The encoding runs in a Web Worker (gallery-encode-worker.js, WebAssembly AVIF/WebP/oxipng
// from /vendor/squoosh/): photos and illustrations get the smallest AVIF or WebP that still looks the same (SSIM target,
// gallery-encode.js) at 1600, 960 (phones) and 400 px; pixel art stays lossless at its native size (smallest of oxipng
// PNG, lossless WebP and the original); animated GIF/WebP stay as they are. Without Worker/WebAssembly the old canvas
// path runs (WebP q0.82 or PNG). Every upload is a draft. Choosing files never uploads anything; "Upload" does.
const API = "/api/admin/gallery";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export async function mountGalleryAdmin(root, { lang, stamp = "", signal }) {
  const U = await import("/design/gallery-upload.js" + stamp);
  const { LIMITS } = U;
  const en = lang === "en", T = (d, e) => (en ? e : d);
  const $ = (s, r = root) => r.querySelector(s), $$ = (s, r = root) => [...r.querySelectorAll(s)];
  const SPR = "/design/nwebos-icons.svg" + stamp;
  const ic = (k, n = 16) => `<svg width="${n}" height="${n}" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="${SPR}#i-${k}"/></svg>`;
  const size = (n) => U.sizeLabel(n, lang);
  const toast = (k, a, b) => window.NwebOS?.toast?.(k, a, b);
  const loc = en ? "en-GB" : "de-DE";
  const dateTime = (ms) => new Date(ms).toLocaleString(loc, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const msg = {
    too_large: T("Zu groß für die Galerie, auch nach dem Verkleinern.", "Too large for the gallery, even after shrinking."),
    animated_too_large: T("Animationen werden nicht neu kodiert und dürfen höchstens " + size(LIMITS.display) + " groß sein.", "Animations are kept as they are and may be at most " + size(LIMITS.display) + "."),
    source_too_large: T("Die Datei ist größer als " + size(LIMITS.source) + ".", "The file is larger than " + size(LIMITS.source) + "."),
    not_image: T("Kein Bild, das der Browser lesen kann (PNG, JPEG, WebP, AVIF oder GIF).", "Not a picture this browser can read (PNG, JPEG, WebP, AVIF or GIF)."),
    invalid_image: T("Der Server hat das Bild nicht erkannt.", "The server didn’t recognise the picture."),
    invalid_dimensions: T("Das Bild hat zu große Abmessungen.", "The picture is too large in pixels."),
    too_many: T("Die Galerie hat schon " + LIMITS.items + " Bilder. Lösche Bilder im Papierkorb endgültig.", "The gallery already has " + LIMITS.items + " pictures. Delete pictures in the trash for good."),
    storage_full: T("Der Galerie-Speicher ist voll. Lösche Bilder im Papierkorb endgültig.", "The gallery storage is full. Delete pictures in the trash for good."),
    invalid_fields: T("Bitte die markierten Felder prüfen.", "Please check the marked fields."),
    conflict: T("In einem anderen Tab geändert. Die Liste wurde neu geladen.", "Changed in another tab. The list was reloaded."),
    withdraw_first: T("Ziehe das Bild zuerst zurück.", "Withdraw the picture first."),
    in_trash: T("Das Bild liegt im Papierkorb. Stelle es zuerst wieder her.", "The picture is in the trash. Restore it first."),
    migration_missing: T("Die Galerie-Tabellen fehlen noch (Migration 0035).", "The gallery tables are missing (migration 0035)."),
    not_found: T("Sitzung abgelaufen oder kein Zugriff.", "Session expired or access denied."),
    rate_limited: T("Zu viele Änderungen in kurzer Zeit. Warte einen Moment.", "Too many changes at once. Wait a moment."),
    bad_origin: T("Anfrage abgelehnt.", "Request refused."),
    offline: T("Keine Verbindung zum Server.", "Couldn’t reach the server."),
  };
  const say = (e) => msg[e] || T("Das hat nicht geklappt. Versuche es erneut.", "That didn’t work. Try again.");
  const STATUS = { draft: T("Entwurf", "Draft"), scheduled: T("Geplant", "Scheduled"), published: T("Veröffentlicht", "Published"), withdrawn: T("Zurückgezogen", "Withdrawn") };
  const STEP = { display: T("sucht die kleinste Datei (groß) …", "finding the smallest file (large) …"), medium: T("sucht die kleinste Datei (Handy) …", "finding the smallest file (phone) …"),
    thumb: T("sucht die kleinste Datei (Vorschau) …", "finding the smallest file (thumbnail) …"), fallback: T("WebP-Fassung für ältere Browser …", "WebP copy for older browsers …") };
  const KIND = { pixel: T("Pixel-Art", "Pixel art"), illustration: T("Bild", "Picture"), animated: T("Animation", "Animation") };

  async function api(method, path = "", body) {
    const form = body instanceof FormData;
    try {
      const r = await fetch(API + path, { method, credentials: "same-origin", signal, cache: method === "GET" ? "no-store" : "default",
        headers: body && !form ? { "content-type": "application/json" } : {}, body: form ? body : body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      return { s: r.status, j };
    } catch (e) { if (signal?.aborted) throw e; return { s: 0, j: { error: "offline" } }; }
  }

  let data = null, folder = "", view = "list", editing = null, queue = [], saveOrder = null;
  const folders = () => (data ? data.collections.filter((c) => !c.smart) : []);
  const folderName = (slug) => { const c = data?.collections.find((x) => x.slug === slug); return c ? (en && c.title_en) || c.title_de : slug; };
  const imgUrl = (key) => API + "/img/" + key;
  const inFolder = (slug) => data.items.filter((i) => i.collection === slug && i.deleted_at == null).sort((a, b) => a.sort - b.sort || a.id - b.id);
  const trashed = () => data.items.filter((i) => i.deleted_at != null);
  const title = (i) => (en && i.title_en) || i.title_de;
  function pill(i) {
    if (i.deleted_at != null) return `<span class="admin-pill off">${T("Papierkorb", "Trash")}</span>`;
    if (i.public) return `<span class="admin-pill live">${STATUS.published}</span>`;
    if (i.status === "scheduled" || (i.status === "published" && i.publish_at > Date.now())) return `<span class="admin-pill draft" title="${esc(dateTime(i.publish_at))}">${STATUS.scheduled}</span>`;
    return `<span class="admin-pill ${i.status === "withdrawn" ? "off" : "draft"}">${STATUS[i.status] || i.status}</span>`;
  }

  async function load(note) {
    const r = await api("GET");
    if (signal?.aborted) return;
    if (r.s !== 200 || !Array.isArray(r.j.items)) { root.innerHTML = `<p role="alert" class="admin-err">${esc(say(r.j.error))}</p><button type="button" class="xpbtn" data-ga="reload">${T("Erneut versuchen", "Try again")}</button>`; return; }
    data = r.j;
    if (!folder || (folder !== "trash" && !folders().some((c) => c.slug === folder))) folder = folders().find((c) => inFolder(c.slug).length)?.slug || "cyberpunk";
    if (view === "edit" && editing) { const fresh = data.items.find((i) => i.id === editing.id); if (fresh) return edit(fresh); }
    list(note);
  }

  /* ---------- storage, folders, drop zone, queue, list ---------- */
  function storage() {
    const u = data.usage, pct = Math.min(100, Math.round((u.bytes / u.quota) * 100));
    return `<div class="ga-store" role="group" aria-label="${T("Speicher", "Storage")}">${ic("gallery", 32)}
      <div><b>${T("Speicher der Galerie", "Gallery storage")}</b>
      <meter min="0" max="${u.quota}" value="${u.bytes}" aria-label="${T("Belegt", "Used")}" ${pct >= 90 ? 'class="hi"' : ""}></meter>
      <small data-ga-usage>${esc(size(u.bytes))} ${T("von", "of")} ${esc(size(u.quota))} ${T("belegt", "used")} · ${u.images} ${T(u.images === 1 ? "Datei" : "Dateien", u.images === 1 ? "file" : "files")}${u.db ? " · " + T("Datenbank gesamt ", "whole database ") + esc(size(u.db)) : ""}</small>
      <small>${T("Pro Bild höchstens ", "Per picture at most ")}${esc(size(LIMITS.display))} + ${T("Vorschau ", "thumbnail ")}${esc(size(LIMITS.thumb))}. ${T("Originale bleiben auf deinem PC oder in Google Drive.", "Originals stay on your PC or in Google Drive.")}</small></div>
      <a class="xpbtn" href="${en ? "/en" : ""}/gallery" data-ga-open>${T("Galerie öffnen", "Open gallery")}</a></div>`;
  }
  function folderBar() {
    const chip = (slug, label, n, extra = "") => `<button type="button" class="admin-chip" data-ga-folder="${esc(slug)}" aria-pressed="${folder === slug}"${extra}>${esc(label)} <em>${n}</em></button>`;
    return `<div class="admin-chips ga-folders" role="group" aria-label="${T("Ordner", "Folders")}">
      ${folders().map((c) => chip(c.slug, (en && c.title_en) || c.title_de, inFolder(c.slug).length, c.hidden ? ` title="${T("Versteckt", "Hidden")}"` : "")).join("")}
      ${chip("trash", T("Papierkorb", "Trash"), trashed().length, ' class="admin-chip ga-trash"')}
      <button type="button" class="admin-chip" data-ga="new-folder">${ic("c-plus")} ${T("Neuer Ordner", "New folder")}</button></div>`;
  }
  function folderInfo() {
    if (folder === "trash") return `<p class="ga-hint">${T("Bilder im Papierkorb sind nicht öffentlich. Du kannst sie wiederherstellen oder endgültig löschen; erst dann wird der Speicher frei.", "Pictures in the trash are not public. Restore them, or delete them for good to free the storage.")}</p>`;
    const c = data.collections.find((x) => x.slug === folder) || {};
    const bits = [];
    if (c.placeholder) bits.push(T("Erscheint öffentlich erst, wenn ein Bild darin veröffentlicht ist.", "Shows publicly once a picture in it is published."));
    if (c.hidden) bits.push(T("Versteckt: nichts aus diesem Ordner ist öffentlich.", "Hidden: nothing in this folder is public."));
    if (c.builtin && c.slug === "nwebos") bits.push(T("Die Desktop-Bilder in diesem Ordner kommen aus dem Code und stehen nicht in dieser Liste.", "The desktop pictures in this folder come from the code and are not in this list."));
    return `<div class="ga-fhead"><h3>${esc(folderName(folder))}</h3>${!c.builtin ? `<button type="button" class="xpbtn" data-ga="rename-folder">${ic("pen")} ${T("Umbenennen", "Rename")}</button>` : ""}</div>${bits.map((b) => `<p class="ga-hint">${esc(b)}</p>`).join("")}`;
  }
  function drop() {
    if (folder === "trash") return "";
    return `<div class="ga-drop" data-ga-drop tabindex="-1"><p><b>${T("Bilder hierher ziehen", "Drop pictures here")}</b> ${T("oder", "or")}
      <label class="xpbtn go"><input type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif" multiple data-ga-pick hidden>${ic("c-plus")} ${T("Bilder auswählen …", "Choose pictures …")}</label></p>
      <small>${T(`Bis zu ${LIMITS.batch} Dateien. Sie werden hier im Browser verkleinert, Kameradaten und Ort fallen weg. Neue Bilder sind Entwürfe in „${folderName(folder)}“.`,
        `Up to ${LIMITS.batch} files. They are shrunk here in the browser; camera data and location are removed. New pictures are drafts in “${folderName(folder)}”.`)}</small></div>
      <div data-ga-queue>${queueHtml()}</div>`;
  }
  function queueHtml() {
    if (!queue.length) return "";
    const busy = queue.some((q) => q.state === "work" || q.state === "up"), sending = queue.some((q) => q.state === "up");
    const ready = queue.filter((q) => q.state === "ready").length;
    return `<h3 class="admin-sec">${T("Zum Hochladen", "To upload")} (${queue.length})</h3><ul class="admin-list ga-queue">${queue.map((q, n) => `<li class="admin-row ga-q ${q.state}" data-q="${n}">
      <span class="ga-th">${q.preview ? `<img src="${q.preview}" alt="" class="${q.kind === "pixel" ? "px" : ""}">` : ""}</span>
      <span class="ga-qm"><input class="admin-in" data-q-title value="${esc(q.meta.title_de)}" maxlength="120" aria-label="${T("Titel", "Title")} · ${esc(q.name)}" ${q.state === "ready" ? "" : "disabled"}>
      <small>${esc(q.name)} · ${q.state === "work" ? (q.step ? esc(STEP[q.step] || q.step) : T("wird verkleinert …", "shrinking …")) : q.error ? `<b class="ga-bad">${esc(q.error)}</b>` : `${esc(size(q.before))} → <strong>${esc(size(q.after))}</strong>${q.how ? ` · <span data-q-how>${esc(q.how)}</span>` : ""} · ${q.w} × ${q.h} · ${esc(KIND[q.kind])}${q.state === "done" ? " · " + T("hochgeladen", "uploaded") : q.state === "up" ? " · " + T("lädt hoch …", "uploading …") : ""}`}</small>${q.state !== "work" && !q.error && q.copies ? `<small class="ga-copies" data-q-copies>${esc(q.copies)}</small>` : ""}</span>
      <span class="end">${q.state === "ready" || q.state === "error" ? `<button type="button" class="admin-ib dz" data-q-drop aria-label="${T("Entfernen", "Remove")} · ${esc(q.name)}">${ic("c-close", 20)}</button>` : ""}</span></li>`).join("")}</ul>
      <div class="ga-qbar"><button type="button" class="xpbtn go" data-ga="upload" ${ready && !sending ? "" : "disabled"}>${T(`${ready} hochladen`, `Upload ${ready}`)}</button>
      <button type="button" class="xpbtn" data-ga="clear" ${busy ? "disabled" : ""}>${T("Liste leeren", "Clear list")}</button></div>`;
  }
  function rows() {
    const list = folder === "trash" ? trashed() : inFolder(folder);
    if (!list.length) return `<p class="admin-empty">${folder === "trash" ? T("Der Papierkorb ist leer.", "The trash is empty.") : T("Noch keine Bilder in diesem Ordner.", "No pictures in this folder yet.")}</p>`;
    const ord = folder !== "trash";
    return `${ord ? `<p class="ga-hint" id="ga-order-hint">${T("Reihenfolge: ziehen, die Pfeile oder Alt+↑/↓ in einer Zeile.", "Order: drag, the arrows or Alt+↑/↓ on a row.")}</p>` : ""}
      <ul class="admin-list ga-list"${ord ? ' aria-describedby="ga-order-hint"' : ""}>${list.map((i, n) => `<li class="admin-row go ga-row" data-id="${i.id}"${ord ? ' draggable="true"' : ""}>
      ${ord ? '<span class="grip" aria-hidden="true"></span>' : ""}<span class="ga-th"><img src="${imgUrl(i.thumb_key)}" alt="" loading="lazy" class="${i.kind === "pixel" ? "px" : ""}"></span>
      <button type="button" class="admin-rowname" data-ga-edit="${i.id}"><b>${esc(title(i))}${i.featured ? ` <span class="ga-star" title="${T("Hervorgehoben", "Featured")}">${ic("star")}</span>` : ""}</b>
      <small>${esc(KIND[i.kind])} · ${i.width} × ${i.height} · ${esc(size((i.display_bytes || 0) + (i.thumb_bytes || 0) + (i.medium_bytes || 0) + (i.fallback_bytes || 0)))}${encLabel(i)}${folder === "trash" ? " · " + esc(folderName(i.collection)) : ""}${i.status === "scheduled" && i.publish_at ? " · " + esc(dateTime(i.publish_at)) : ""}</small></button>
      <span class="end">${pill(i)}${ord ? `<span class="admin-up"><button type="button" class="admin-ib" data-mv="-1" aria-label="${T("Nach oben", "Move up")} · ${esc(title(i))}" ${n ? "" : "disabled"}>${ic("c-up", 20)}</button><button type="button" class="admin-ib" data-mv="1" aria-label="${T("Nach unten", "Move down")} · ${esc(title(i))}" ${n < list.length - 1 ? "" : "disabled"}>${ic("c-down", 20)}</button></span>` : ""}</span></li>`).join("")}</ul>`;
  }
  /** " · AVIF q51" from the stored encoding (src/gallery-admin.js encodingOf). */
  function encLabel(i) {
    let e = {};
    try { e = JSON.parse(i.encoding || "{}") || {}; } catch { e = {}; }
    const d = e.d; if (!d || !d.f) return "";
    const F = { avif: "AVIF", webp: "WebP", png: "PNG", jpeg: "JPEG", gif: "GIF" };
    return " · " + esc((F[d.f] || d.f) + (d.how === "lossless" ? " " + T("verlustfrei", "lossless") : d.how === "original" ? " " + T("(Original)", "(original)") : d.q != null ? " q" + d.q : ""));
  }
  function list(note) {
    view = "list"; editing = null;
    root.innerHTML = `${storage()}${note ? `<p role="status" class="ga-note">${esc(note)}</p>` : '<p role="status" class="ga-note" hidden></p>'}${folderBar()}${folderInfo()}${drop()}<div data-ga-rows>${rows()}</div>`;
    wireList();
  }
  const status = (text) => { const s = $(".ga-note"); if (s) { s.hidden = !text; s.textContent = text || ""; } };
  function wireList() {
    $$("[data-ga-folder]").forEach((b) => (b.onclick = () => { folder = b.dataset.gaFolder; list(); $(`[data-ga-folder="${folder}"]`)?.focus({ preventScroll: true }); }));
    const pick = $("[data-ga-pick]");
    if (pick) pick.onchange = () => { add([...pick.files]); pick.value = ""; };
    const zone = $("[data-ga-drop]");
    if (zone) {
      zone.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); zone.classList.add("on"); } });
      zone.addEventListener("dragleave", () => zone.classList.remove("on"));
      zone.addEventListener("drop", (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); zone.classList.remove("on"); add([...e.dataTransfer.files]); });
    }
    wireQueue();
    wireRows();
  }
  function wireQueue() {
    $$("[data-q-title]").forEach((x) => (x.oninput = () => { const q = queue[+x.closest("[data-q]").dataset.q]; q.meta.title_de = x.value; q.meta.slug = U.slugify(x.value); }));
    $$("[data-q-drop]").forEach((b) => (b.onclick = () => { const n = +b.closest("[data-q]").dataset.q; forget(queue[n]); queue.splice(n, 1); paintQueue(); }));
  }
  function paintQueue() {
    const box = $("[data-ga-queue]");
    if (!box) return;
    const f = document.activeElement?.matches?.("[data-q-title]") ? document.activeElement.closest("[data-q]")?.dataset.q : null;
    box.innerHTML = queueHtml(); wireQueue();
    if (f != null) $(`[data-q="${f}"] [data-q-title]`)?.focus({ preventScroll: true });
  }
  const forget = (q) => { if (q) q.preview = ""; };
  const dataUrl = (blob) => new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = () => ok(""); fr.readAsDataURL(blob); });

  /* ---------- the picture work in this browser ---------- */
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const blobOf = (c, type, q) => new Promise((ok) => c.toBlob((b) => ok(b), type, q));
  async function encode(bmp, s, { smooth, type, quality }) {
    const c = canvas(s.w, s.h), g = c.getContext("2d");
    g.imageSmoothingEnabled = smooth;
    if (smooth) g.imageSmoothingQuality = "high";
    if (type === "image/jpeg") { g.fillStyle = "#fff"; g.fillRect(0, 0, s.w, s.h); }
    g.drawImage(bmp, 0, 0, s.w, s.h);
    let b = await blobOf(c, type, quality);
    if (type === "image/webp" && b && b.type !== "image/webp") return encode(bmp, s, { smooth, type: "image/jpeg", quality: 0.85 });   // Safari cannot write WebP
    return b;
  }

  // The encoder Worker: one for the window, jobs one after another; null once it failed to start (then the canvas path).
  // A job that fails or stalls ends the Worker (a WebAssembly abort leaves its encoder unusable): the next file starts a
  // fresh one. JOB_MS: a 1600 px photo takes well under a minute; five minutes only catches a hung encoder.
  const JOB_MS = 300000;
  let worker, jobs = 0;
  const waiting = new Map();
  const settle = (err) => { for (const job of waiting.values()) { clearTimeout(job.timer); job.no(err); } waiting.clear(); };
  const reset = (w, err) => { settle(err); w.terminate(); if (worker === w) worker = undefined; };
  function encoder() {
    if (worker !== undefined) return worker;
    worker = null;
    if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function" || typeof WebAssembly !== "object") return null;
    try {
      const w = new Worker("/design/gallery-encode-worker.js" + stamp, { type: "module" });
      w.onmessage = (e) => {
        const m = e.data || {}, job = waiting.get(m.id);
        if (!job) return;
        if (m.step) return job.step(m.step);
        waiting.delete(m.id); clearTimeout(job.timer);
        if (m.ok) return job.ok(m.result);
        job.no(new Error(m.error || "encode_failed"));
        if (m.error !== "too_large") reset(w, new Error("encoder_failed"));
      };
      // the script itself did not load or run: no Worker for this window (null), the canvas path from now on
      w.onerror = (e) => { e.preventDefault?.(); settle(new Error("encoder_failed")); w.terminate(); if (worker === w) worker = null; };
      signal?.addEventListener("abort", () => reset(w, new DOMException("aborted", "AbortError")), { once: true });
      worker = w;
    } catch { worker = null; }
    return worker;
  }
  const run = (msg, transfer, step) => new Promise((ok, no) => {
    const w = encoder();
    if (!w) return no(new Error("encoder_missing"));
    const id = ++jobs;
    const timer = setTimeout(() => reset(w, new Error("encoder_timeout")), JOB_MS);
    waiting.set(id, { ok, no, timer, step: step || (() => {}) });
    w.postMessage({ ...msg, id, stamp }, transfer);
  });

  const MIME = { "image/avif": "AVIF", "image/webp": "WebP", "image/png": "PNG", "image/jpeg": "JPEG", "image/gif": "GIF" };
  const fmt = (c) => !c ? "" : `${MIME[c.mime] || c.mime}${c.how === "original" ? " " + T("(Original)", "(original)") : c.how === "lossless" ? " " + T("verlustfrei", "lossless") : c.how === "oxipng" ? " (oxipng)" : c.q != null ? " q" + c.q : ""}`;
  const ssimOf = (c) => c?.score ? " · SSIM " + c.score.y.toLocaleString(loc, { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : "";
  const blob = (c) => c && new Blob([c.bytes], { type: c.mime });

  /** The original without metadata, when it is exactly the pixels of the decoded picture (no turning from EXIF). */
  function ownBytes(bytes, W, H) {
    const info = U.sniffImage(bytes);
    if (!info || info.width !== W || info.height !== H) return null;
    if (info.mime === "image/jpeg" && U.exifOrientation(bytes) !== 1) return null;
    if (info.mime === "image/webp" && /EXIF/.test(String.fromCharCode(...bytes.subarray(12, Math.min(bytes.length, 4096))))) return null;
    if (info.mime === "image/gif" && U.isAnimated(bytes)) return null;
    const clean = U.stripMetadata(bytes);
    return clean ? { bytes: clean, mime: info.mime } : null;
  }

  async function shrink(file, q) {
    if (file.size > LIMITS.source) throw new Error("source_too_large");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bmp;
    try { bmp = await createImageBitmap(new Blob([bytes], { type: file.type }), { imageOrientation: "from-image" }); }
    catch { try { bmp = await createImageBitmap(file); } catch { throw new Error("not_image"); } }
    const W = bmp.width, H = bmp.height;
    let kind = U.isAnimated(bytes) ? "animated" : "illustration";
    if (kind !== "animated" && Math.max(W, H) <= LIMITS.pixelSide) {
      const c = canvas(W, H), g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(bmp, 0, 0);
      if (U.looksPixel(W, H, U.countColors(g.getImageData(0, 0, W, H).data))) kind = "pixel";
    }
    let anim = null;
    if (kind === "animated") {
      if (bytes.length > LIMITS.display) throw new Error("animated_too_large");
      if (Math.max(W, H) > LIMITS.side) throw new Error("invalid_dimensions");
      const clean = U.stripMetadata(bytes);
      if (!clean) throw new Error("not_image");
      anim = { bytes: clean, mime: U.sniffImage(clean).mime, how: "original" };
    }
    const own = kind === "animated" ? null : ownBytes(bytes, W, H);
    let why = "";
    try {
      const copyBmp = await createImageBitmap(bmp);
      const own2 = own && { bytes: own.bytes.slice(), mime: own.mime };
      const r = await run({ op: "encode", bitmap: copyBmp, kind, source: own2, limits: LIMITS }, [copyBmp, ...(own2 ? [own2.bytes.buffer] : [])], (st) => { q.step = st; paintQueue(); });
      bmp.close?.();
      if (anim) r.display = { ...anim, w: W, h: H };
      return worked(r, kind, W, H);
    } catch (e) {
      if (e.message === "too_large" || signal?.aborted) { bmp.close?.(); throw e; }   // anything else: the canvas path below
      if (e.message !== "encoder_missing") why = e.message === "encoder_timeout" ? T("Encoder hing", "encoder stalled") : T("Encoder fehlgeschlagen", "encoder failed");
    }
    // The canvas path: no Worker, OffscreenCanvas or WebAssembly here (or the encoder failed to load).
    const p = U.plan(W, H, kind === "animated" ? "illustration" : kind);
    let display, thumb;
    if (kind === "animated") {
      display = new Blob([anim.bytes], { type: anim.mime });
      thumb = await encode(bmp, p.thumb, { smooth: true, type: "image/webp", quality: 0.8 });
    } else if (kind === "pixel") {
      display = await encode(bmp, p.display, { smooth: false, type: "image/png" });
      if (own && own.bytes.length < display.size) display = new Blob([own.bytes], { type: own.mime });
      thumb = p.thumb && display.size > 48 * 1024 ? await encode(bmp, p.thumb, { smooth: false, type: "image/png" }) : null;
    } else {
      for (const qq of [0.82, 0.74, 0.64, 0.52]) { display = await encode(bmp, p.display, { smooth: true, type: "image/webp", quality: qq }); if (display.size <= LIMITS.display) break; }
      thumb = await encode(bmp, p.thumb, { smooth: true, type: "image/webp", quality: 0.8 });
    }
    bmp.close?.();
    if (!display || display.size > LIMITS.display || (thumb && thumb.size > LIMITS.thumb)) throw new Error("too_large");
    const w = kind === "animated" ? W : p.display.w, h = kind === "animated" ? H : p.display.h;
    return { kind, display, thumb, w, h, how: (why ? why + " → " : "") + T("Canvas", "canvas") + " " + (display.type === "image/png" ? "PNG" : display.type === "image/webp" ? "WebP q82" : display.type), copies: "", enc: null };
  }
  /** The Worker's result as queue entry fields: blobs, the format line and what each copy became. */
  function worked(r, kind, W, H) {
    const d = r.display, m = r.medium, t = r.thumb, f = r.fallback;
    const line = (label, c) => c ? `${label} ${c.w} × ${c.h}: ${fmt(c)} ${size(c.bytes.length)}` : "";
    const copies = [line(T("Handy", "Phone"), m), line(T("Vorschau", "Thumbnail"), t), line(T("Ohne AVIF", "Without AVIF"), f),
      !t && kind === "pixel" ? T("Vorschau = das Bild selbst", "Thumbnail = the picture itself") : ""].filter(Boolean).join(" · ");
    const enc = {};
    for (const [k, c] of [["d", d], ["m", m], ["t", t], ["f", f]]) if (c) enc[k] = { q: c.q ?? null, how: c.how || "", ssim: c.score ? Math.round(c.score.y * 10000) / 10000 : null };
    return { kind, display: blob(d), medium: blob(m), thumb: blob(t), fallback: blob(f), w: kind === "animated" ? W : d.w, h: kind === "animated" ? H : d.h,
      how: fmt(d) + ssimOf(d), copies, enc, ms: r.ms };
  }
  async function add(files) {
    const dest = folder === "trash" ? "personal" : folder;
    const pics = files.slice(0, LIMITS.batch - queue.length);
    if (files.length > pics.length) toast("info", T("Zu viele Dateien", "Too many files"), T(`Höchstens ${LIMITS.batch} auf einmal.`, `At most ${LIMITS.batch} at once.`));
    const items = pics.map((f) => { const t = U.titleFromName(f.name) || T("Bild", "Picture");
      return { name: f.name, file: f, before: f.size, state: "work", meta: { collection: dest, title_de: t, slug: U.slugify(t), created_on: U.dayOf(f.lastModified) } }; });
    queue.push(...items); paintQueue();
    for (const q of items) {
      if (signal?.aborted) return;
      try {
        const r = await shrink(q.file, q);
        // a data: address (the site's CSP allows no blob: pictures); the thumbnail is at most 200 KB
        // "after" is the copy a desktop visitor loads; the line below it lists the others and what is stored in all
        const total = [r.display, r.medium, r.thumb, r.fallback].reduce((n, b) => n + (b ? b.size : 0), 0);
        if (r.enc) r.copies = [r.copies.trim(), total !== r.display.size ? T("gespeichert zusammen ", "stored together ") + size(total) : "",
          r.ms ? (r.ms / 1000).toLocaleString(loc, { maximumFractionDigits: 1 }) + " s" : ""].filter(Boolean).join(" · ");
        Object.assign(q, r, { after: r.display.size, total, state: "ready", step: "", preview: await dataUrl(r.thumb || r.display) });
        q.meta.kind = r.kind;
      } catch (e) { q.state = "error"; q.error = say(e.message); }
      q.file = null;
      paintQueue();
    }
  }
  async function upload() {
    const todo = queue.filter((q) => q.state === "ready");
    let done = 0, failed = 0;
    for (const q of todo) {
      if (signal?.aborted) return;
      q.state = "up"; paintQueue();
      const fd = new FormData();
      fd.append("meta", JSON.stringify({ ...q.meta, source_bytes: q.before, ...(q.enc ? { enc: q.enc } : {}) }));
      fd.append("display", q.display, "display");
      if (q.medium) fd.append("medium", q.medium, "medium");
      if (q.thumb) fd.append("thumb", q.thumb, "thumb");
      if (q.fallback) fd.append("fallback", q.fallback, "fallback");
      const r = await api("POST", "/artworks", fd);
      if (r.s === 201) { q.state = "done"; done++; if (r.j.usage) data.usage = r.j.usage; }
      else { q.state = "error"; q.error = say(r.j.error); failed++; if (r.j.error === "storage_full" || r.j.error === "too_many") { todo.filter((x) => x.state === "ready").forEach((x) => { x.state = "error"; x.error = say(r.j.error); }); paintQueue(); break; } }
      paintQueue();
    }
    queue.filter((q) => q.state === "done").forEach(forget);
    queue = queue.filter((q) => q.state !== "done");
    if (done) toast("ok", T("Hochgeladen", "Uploaded"), T(`${done} ${done === 1 ? "Bild ist" : "Bilder sind"} als Entwurf gespeichert.`, `${done} ${done === 1 ? "picture is" : "pictures are"} saved as drafts.`));
    if (failed) toast("err", T("Nicht alles hochgeladen", "Not everything was uploaded"));
    await load(done ? T(`${done} neue Entwürfe in „${folderName(folder)}“.`, `${done} new drafts in “${folderName(folder)}”.`) : "");
  }

  /* ---------- order: drag, arrows, Alt+↑/↓ ---------- */
  function wireRows() {
    const ul = $(".ga-list");
    if (!ul) return;
    $$("[data-ga-edit]").forEach((b) => (b.onclick = () => edit(data.items.find((i) => i.id === +b.dataset.gaEdit))));
    if (folder === "trash") return;
    const ids = () => $$(".ga-row", ul).map((li) => +li.dataset.id);
    const move = (id, d, focus) => {
      const a = inFolder(folder), i = a.findIndex((x) => x.id === id), j = i + d;
      if (i < 0 || j < 0 || j >= a.length) return;
      [a[i], a[j]] = [a[j], a[i]]; a.forEach((x, n) => (x.sort = n + 1));
      $("[data-ga-rows]").innerHTML = rows(); wireRows();
      const row = $(`.ga-row[data-id="${id}"]`);
      (focus === "row" ? row?.querySelector("[data-ga-edit]") : row?.querySelector(`[data-mv="${d}"]:not(:disabled)`) || row?.querySelector("[data-ga-edit]"))?.focus({ preventScroll: false });
      queueOrder();
    };
    $$("[data-mv]", ul).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); move(+b.closest(".ga-row").dataset.id, +b.dataset.mv); }));
    ul.onkeydown = (e) => {
      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      const li = e.target.closest(".ga-row"); if (!li) return;
      e.preventDefault(); move(+li.dataset.id, e.key === "ArrowUp" ? -1 : 1, "row");
    };
    let drag = null;
    ul.addEventListener("dragstart", (e) => { const li = e.target.closest(".ga-row"); if (!li) return; drag = li; li.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", li.dataset.id); });
    ul.addEventListener("dragover", (e) => {
      if (!drag) return; e.preventDefault();
      const over = e.target.closest(".ga-row"); if (!over || over === drag) return;
      const r = over.getBoundingClientRect();
      ul.insertBefore(drag, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
    });
    ul.addEventListener("drop", (e) => { if (drag) e.preventDefault(); });
    ul.addEventListener("dragend", () => {
      if (!drag) return; drag.classList.remove("drag"); drag = null;
      const order = ids(), a = inFolder(folder);
      if (order.every((id, n) => a[n]?.id === id)) return;
      order.forEach((id, n) => { const x = data.items.find((i) => i.id === id); if (x) x.sort = n + 1; });
      $("[data-ga-rows]").innerHTML = rows(); wireRows(); queueOrder();
    });
  }
  function queueOrder() {
    clearTimeout(saveOrder);
    const col = folder, ids = inFolder(col).map((i) => i.id);
    status(T("Reihenfolge wird gespeichert …", "Saving the order …"));
    saveOrder = setTimeout(async () => {
      const r = await api("POST", "/order", { collection: col, ids });
      if (r.s === 200) { for (const x of r.j.items) { const i = data.items.find((y) => y.id === x.id); if (i) Object.assign(i, x); } status(T("Reihenfolge gespeichert.", "Order saved.")); }
      else { toast("err", T("Reihenfolge nicht gespeichert", "Order not saved"), say(r.j.error)); load(); }
    }, 500);
  }

  /* ---------- folders ---------- */
  function folderForm(c) {
    view = "folder";
    root.innerHTML = `<div class="ga-path"><button type="button" class="xpbtn" data-ga="back">‹ ${T("Zurück", "Back")}</button><strong>${c ? T("Ordner umbenennen", "Rename folder") : T("Neuer Ordner", "New folder")}</strong></div>
      <form class="admin-f ga-form" data-ga-folder-form novalidate>
      <div class="admin-2"><label class="admin-fl"><span>${T("Name (Deutsch)", "Name (German)")}</span><input class="admin-in" name="title_de" maxlength="80" required value="${esc(c?.title_de)}"></label>
      <label class="admin-fl"><span>${T("Name (Englisch)", "Name (English)")}</span><input class="admin-in" name="title_en" maxlength="80" value="${esc(c?.title_en)}"></label></div>
      <div class="admin-2"><label class="admin-fl"><span>${T("Beschreibung (Deutsch)", "Description (German)")}</span><textarea class="admin-in" name="desc_de" maxlength="400" rows="2">${esc(c?.desc_de)}</textarea></label>
      <label class="admin-fl"><span>${T("Beschreibung (Englisch)", "Description (English)")}</span><textarea class="admin-in" name="desc_en" maxlength="400" rows="2">${esc(c?.desc_en)}</textarea></label></div>
      ${c ? `<label class="ga-check"><input type="checkbox" name="hidden" ${c.hidden ? "checked" : ""}><span>${T("Ordner verstecken (nichts darin ist öffentlich)", "Hide the folder (nothing in it is public)")}</span></label>`
        : `<label class="admin-fl"><span>${T("Adresse", "Address")} <em>· /gallery/…</em></span><input class="admin-in" name="slug" maxlength="40" pattern="[a-z0-9][a-z0-9-]*" spellcheck="false"></label>`}
      <p class="admin-err" role="alert" hidden></p>
      <div class="ga-qbar"><button type="submit" class="xpbtn go">${c ? T("Speichern", "Save") : T("Ordner anlegen", "Create folder")}</button></div></form>`;
    const f = $("[data-ga-folder-form]"), slug = f.elements.slug;
    let typed = false;
    if (slug) { slug.oninput = () => (typed = true); f.elements.title_de.addEventListener("input", () => { if (!typed) slug.value = U.slugify(f.elements.title_de.value).slice(0, 40).replace(/-+$/, ""); }); }
    f.elements.title_de.focus();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const body = { title_de: f.elements.title_de.value, title_en: f.elements.title_en.value, desc_de: f.elements.desc_de.value, desc_en: f.elements.desc_en.value };
      if (c) body.hidden = f.elements.hidden.checked; else body.slug = slug.value.trim();
      const r = await api(c ? "PATCH" : "POST", "/collections" + (c ? "/" + c.slug : ""), body);
      if (r.s === 200 || r.s === 201) { if (!c) folder = r.j.collection.slug; toast("ok", c ? T("Gespeichert", "Saved") : T("Ordner angelegt", "Folder created")); view = "list"; return load(); }
      const err = $(".admin-err", f); err.hidden = false;
      err.textContent = r.j.taken ? T("Diese Adresse ist schon vergeben.", "That address is taken.") : say(r.j.error);
    };
  }

  /* ---------- one picture ---------- */
  function edit(i) {
    if (!i) return list();
    view = "edit"; editing = i;
    const trash = i.deleted_at != null;
    const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
    const field = (name, label, val, max, extra = "") => `<label class="admin-fl"><span>${label}</span><input class="admin-in" name="${name}" maxlength="${max}" value="${esc(val)}"${extra}></label>`;
    const area = (name, label, val, max) => `<label class="admin-fl"><span>${label}</span><textarea class="admin-in" name="${name}" maxlength="${max}" rows="3">${esc(val)}</textarea></label>`;
    const box = (name, label, on, hint = "") => `<label class="ga-check"><input type="checkbox" name="${name}"${on ? " checked" : ""}><span>${label}${hint ? ` <small>${hint}</small>` : ""}</span></label>`;
    const st = i.status === "published" && i.publish_at > Date.now() ? "scheduled" : i.status;
    root.innerHTML = `<div class="ga-path"><button type="button" class="xpbtn" data-ga="back">‹ ${esc(trash ? T("Papierkorb", "Trash") : folderName(i.collection))}</button><strong>${esc(title(i))}</strong>${pill(i)}</div>
      <div class="ga-edit"><figure class="ga-big"><img src="${imgUrl(i.display_key)}" alt="" class="${i.kind === "pixel" ? "px" : ""}">
        <figcaption>${i.width} × ${i.height} · ${esc(size(i.display_bytes || 0))}${i.thumb_bytes ? " + " + esc(size(i.thumb_bytes)) : ""}${i.source_bytes ? " · " + T("Datei vorher ", "file before ") + esc(size(i.source_bytes)) : ""}
        ${i.public ? `<br><a href="${en ? "/en" : ""}/gallery/${esc(i.collection)}/${esc(i.slug)}" data-ga-open>${T("Öffentliche Seite ansehen", "View the public page")}</a>` : ""}</figcaption></figure>
      <form class="admin-f ga-form" data-ga-form novalidate><fieldset ${trash ? "disabled" : ""}>
      <div class="admin-2">${field("title_de", T("Titel (Deutsch)", "Title (German)"), i.title_de, 120, " required")}${field("title_en", T("Titel (Englisch)", "Title (English)"), i.title_en, 120)}</div>
      <div class="admin-2">${area("desc_de", T("Beschreibung (Deutsch)", "Description (German)"), i.desc_de, 2000)}${area("desc_en", T("Beschreibung (Englisch)", "Description (English)"), i.desc_en, 2000)}</div>
      <div class="admin-2"><label class="admin-fl"><span>${T("Ordner", "Folder")}</span><select class="admin-in" name="collection">${folders().map((c) => opt(c.slug, (en && c.title_en) || c.title_de, i.collection)).join("")}</select></label>
        ${field("slug", T("Adresse", "Address") + " <em>· /gallery/" + esc(i.collection) + "/…</em>", i.slug, 80, ' spellcheck="false" pattern="[a-z0-9][a-z0-9-]*"')}</div>
      <div class="admin-2">${field("tags", T("Schlagwörter", "Tags") + " <em>· " + T("mit Komma getrennt", "comma separated") + "</em>", (i.tags || "").split(",").filter(Boolean).join(", "), 400)}${field("artist", T("Künstler:in", "Artist"), i.artist, 80)}</div>
      <div class="admin-2"><label class="admin-fl"><span>${T("Entstanden am", "Created on")}</span><input class="admin-in" type="date" name="created_on" value="${esc(i.created_on || "")}"></label>
        <label class="admin-fl"><span>${T("Art", "Kind")}</span><select class="admin-in" name="kind">${["pixel", "illustration", "animated"].map((k) => opt(k, KIND[k], i.kind)).join("")}</select></label></div>
      <div class="admin-2">${field("provenance_de", T("Herkunft (Deutsch)", "Source (German)"), i.provenance_de, 400)}${field("provenance_en", T("Herkunft (Englisch)", "Source (English)"), i.provenance_en, 400)}</div>
      <fieldset class="ga-status"><legend>${T("Sichtbarkeit", "Visibility")}</legend>
        <span class="admin-seg" role="radiogroup" aria-label="${T("Status", "Status")}">${["draft", "scheduled", "published", "withdrawn"].map((s) => `<label><input type="radio" name="status" value="${s}"${s === st ? " checked" : ""}><span>${STATUS[s]}</span></label>`).join("")}</span>
        <label class="admin-fl" data-ga-when ${st === "scheduled" ? "" : "hidden"}><span>${T("Veröffentlichen am", "Publish on")} <em>· ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone || "")}</em></span><input class="admin-in" type="datetime-local" name="publish_at" value="${esc(U.toLocalInput(i.publish_at))}"></label>
      </fieldset>
      <div class="ga-flags">${box("featured", T("Hervorheben (Startseite der Galerie)", "Feature (gallery start page)"), i.featured)}
        ${box("wallpaper_ok", T("Als Desktop-Hintergrund erlauben", "Allow as desktop wallpaper"), i.wallpaper_ok)}
        ${box("download_ok", T("Herunterladen erlauben", "Allow download"), i.download_ok, T("(die Webfassung, nicht das Original)", "(the web copy, not the original)"))}
        ${box("announce", T("In Chirp ankündigen, sobald es öffentlich ist", "Announce in Chirp once it is public"), i.announce > 0, i.announce === 2 ? T("(angekündigt, unter Neuigkeiten)", "(announced, under What’s new)") : T("(als Neuigkeit von NwebOS)", "(as an NwebOS update)"))}</div>
      <p class="admin-err" role="alert" hidden></p>
      <div class="ga-qbar"><button type="submit" class="xpbtn go" data-ga-save>${T("Speichern", "Save")}</button><small>${T("Strg+S speichert, Esc geht zurück.", "Ctrl+S saves, Esc goes back.")}</small></div></fieldset></form></div>
      <div class="admin-danger ga-danger">${trash
        ? `<button type="button" class="xpbtn" data-ga="restore">${ic("c-undo")} ${T("Wiederherstellen", "Restore")}</button><button type="button" class="xpbtn dzo" data-ga="destroy">${ic("c-del")} ${T("Endgültig löschen …", "Delete for good …")}</button><small>${T("Wiederhergestellte Bilder kommen als „Zurückgezogen“ zurück.", "Restored pictures come back as Withdrawn.")}</small>`
        : `<button type="button" class="xpbtn dzo" data-ga="trash" ${i.public ? "disabled" : ""}>${ic("trash")} ${T("In den Papierkorb", "Move to trash")}</button><small>${i.public ? T("Öffentliche Bilder zuerst zurückziehen.", "Withdraw a public picture first.") : T("Aus dem Papierkorb kannst du es wiederherstellen.", "You can restore it from the trash.")}</small>`}</div>`;
    const f = $("[data-ga-form]");
    $$('input[name="status"]', f).forEach((r) => (r.onchange = () => { $("[data-ga-when]").hidden = f.elements.status.value !== "scheduled"; if (f.elements.status.value === "scheduled" && !f.elements.publish_at.value) f.elements.publish_at.value = U.toLocalInput(Date.now() + 3600e3); }));
    f.onsubmit = (e) => { e.preventDefault(); save(); };
    $("h3, .ga-path strong")?.setAttribute("tabindex", "-1");
    $(".ga-path [data-ga=back]")?.focus({ preventScroll: true });
  }
  let saving = false;
  async function save() {
    const f = $("[data-ga-form]"), i = editing;
    if (!f || !i || saving || i.deleted_at != null) return;
    const e = f.elements, st = e.status.value;
    const body = { updated_at: i.updated_at, title_de: e.title_de.value, title_en: e.title_en.value, desc_de: e.desc_de.value, desc_en: e.desc_en.value,
      collection: e.collection.value, slug: e.slug.value.trim(), tags: e.tags.value, artist: e.artist.value, created_on: e.created_on.value || null, kind: e.kind.value,
      provenance_de: e.provenance_de.value, provenance_en: e.provenance_en.value, status: st,
      publish_at: st === "scheduled" ? U.fromLocalInput(e.publish_at.value) : i.publish_at,
      featured: e.featured.checked, wallpaper_ok: e.wallpaper_ok.checked, download_ok: e.download_ok.checked, announce: e.announce.checked };
    const err = $(".admin-err", f);
    if (st === "scheduled" && !body.publish_at) { err.hidden = false; err.textContent = T("Bitte Datum und Uhrzeit für die Veröffentlichung wählen.", "Please choose the date and time to publish."); e.publish_at.focus(); return; }
    saving = true; $("[data-ga-save]").disabled = true;
    const r = await api("PATCH", "/artworks/" + i.id, body);
    saving = false;
    if (signal?.aborted) return;
    const btn = $("[data-ga-save]"); if (btn) btn.disabled = false;
    if (r.s === 200) {
      Object.assign(i, r.j.item); const k = data.items.findIndex((x) => x.id === i.id); if (k >= 0) data.items[k] = i;
      const pub = r.j.item.public;
      toast("ok", T("Gespeichert", "Saved"), pub ? T("Das Bild ist öffentlich.", "The picture is public.") : st === "scheduled" ? T("Geplant für ", "Scheduled for ") + dateTime(i.publish_at) : T("Das Bild ist nicht öffentlich.", "The picture is not public."));
      folder = i.collection; return edit(i);
    }
    if (r.s === 409 && r.j.error === "conflict") { toast("err", say("conflict")); return load(); }
    err.hidden = false;
    const N = { title_de: T("Titel (Deutsch)", "Title (German)"), slug: T("Adresse", "Address"), created_on: T("Entstanden am", "Created on"), publish_at: T("Veröffentlichen am", "Publish on"), collection: T("Ordner", "Folder"), tags: T("Schlagwörter", "Tags") };
    err.textContent = r.j.wallpapers ? T("Ein anderer Hintergrund hat schon diese Adresse. Wähle eine andere, damit er im Ordner „Hintergründe“ eindeutig ist.", "Another wallpaper already has this address. Pick another so it is unique in the Wallpapers folder.") : r.j.taken ? T("Diese Adresse ist in dem Ordner schon vergeben.", "That address is taken in this folder.") : r.j.fields ? say("invalid_fields") + " " + r.j.fields.map((x) => N[x] || x).join(", ") : say(r.j.error);
  }
  async function act(kind) {
    const i = editing; if (!i) return;
    if (kind === "destroy") {
      const ok = await window.NwebOS.ask({ title: T("Endgültig löschen?", "Delete for good?"), icon: ic("c-del", 48), danger: true,
        text: T(`„${title(i)}“ und seine Dateien werden gelöscht. Das lässt sich nicht rückgängig machen.`, `“${title(i)}” and its files are deleted. This cannot be undone.`),
        no: T("Behalten", "Keep"), yes: T("Endgültig löschen", "Delete for good") });
      if (!ok || signal?.aborted) return;
    }
    const r = kind === "destroy" ? await api("DELETE", "/artworks/" + i.id, { confirm: i.slug }) : await api("POST", `/artworks/${i.id}/${kind}`);
    if (r.s !== 200) { toast("err", say(r.j.error)); return load(); }
    toast("ok", { trash: T("Im Papierkorb", "Moved to trash"), restore: T("Wiederhergestellt", "Restored"), destroy: T("Gelöscht", "Deleted") }[kind]);
    folder = kind === "restore" ? i.collection : "trash";
    view = "list"; editing = null;
    await load();
  }

  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ga]"); if (!b || !root.contains(b)) return;
    const a = b.dataset.ga;
    if (a === "reload") return load();
    if (a === "upload") return upload();
    if (a === "clear") { queue.forEach(forget); queue = []; return paintQueue(); }
    if (a === "new-folder") return folderForm(null);
    if (a === "rename-folder") return folderForm(data.collections.find((c) => c.slug === folder));
    if (a === "back") return back();
    if (a === "trash" || a === "restore" || a === "destroy") return act(a);
  }, { signal });
  root.addEventListener("click", (e) => {
    const a = e.target.closest("[data-ga-open]"); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (window.NwebOS?.open) { e.preventDefault(); window.NwebOS.open(a.getAttribute("href"), { fresh: true }); }
  }, { signal });
  signal?.addEventListener("abort", () => { clearTimeout(saveOrder); queue.forEach(forget); }, { once: true });
  function back() { const f = editing?.deleted_at != null ? "trash" : editing?.collection; if (f) folder = f; view = "list"; editing = null; list(); $(`[data-ga-folder="${folder}"]`)?.focus({ preventScroll: true }); return true; }

  root.innerHTML = `<p role="status">${T("Galerie wird geladen …", "Loading the gallery …")}</p>`;
  await load();
  return {
    /** Esc in the Verwaltung: from a picture or a folder form back to the list; in the list the window's own Esc applies. */
    back: () => (view === "edit" || view === "folder" ? back() : false),
    save: () => (view === "edit" ? save() : undefined),
    editing: () => view === "edit" || view === "folder",
  };
}

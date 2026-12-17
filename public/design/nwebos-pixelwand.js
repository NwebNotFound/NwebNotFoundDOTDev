/* Canvas UI. The host supplies the data source and the app lifecycle. */
const SIZE = 128;
const COOLDOWN = 60_000;
const COLORS = ["#1b2238", "#ffffff", "#9aa5b5", "#5e6878", "#e2483d", "#e69a00", "#ffd23f", "#fff3d9",
  "#5fbf4f", "#2f7a2a", "#7fe0d3", "#3d8bf0", "#1d4fb8", "#7a5fd6", "#ff9fb4", "#8a5a32"];
const NAMES = {
  de: ["Tinte", "Weiß", "Hellgrau", "Grau", "Rot", "Orange", "Gelb", "Creme", "Grün", "Dunkelgrün", "Türkis", "Blau", "Dunkelblau", "Lila", "Rosa", "Braun"],
  en: ["Ink", "White", "Light grey", "Grey", "Red", "Orange", "Yellow", "Cream", "Green", "Dark green", "Turquoise", "Blue", "Dark blue", "Purple", "Pink", "Brown"],
};
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
// Same ?v=<AV> stamp as this module (the mount loads it versioned), so the sprite URL changes with every release.
const SPRITE = "/design/nwebos-icons.svg" + new URL(import.meta.url).search;

export function mountPixelwand(root, { lang, source, controls, store, keyboardLaunch, preview = false }) {
  const T = (de, en) => lang === "en" ? en : de;
  const decimal = new Intl.NumberFormat(lang === "en" ? "en" : "de", { maximumFractionDigits: 2 });
  const canvasLabel = T("Pixelwand: Pfeiltasten wählen einen Pixel, Umschalt plus Pfeile verschiebt die Ansicht, Eingabe setzt ihn, Plus und Minus zoomen, 0 passt ein.",
    "Pixel wall: use arrow keys to select a pixel, Shift plus arrows to pan, Enter to place it, plus and minus to zoom, and 0 to fit.");
  const sketchLabel = T("Skizzenblock: Pfeiltasten bewegen den Stift, Eingabe zeichnet, C stempelt eine Katze, Strg+Z macht den letzten Strich rückgängig.",
    "Sketchpad: use arrow keys to move, Enter to draw, C to stamp a cat, and Ctrl+Z to undo.");
  // Both axes inherit the same origin and size as the checkerboard, including
  // during a pinch. Keep them outside the pointer and keyboard surface.
  const ruler = axis => `<div class="pw-scale pw-${axis}" aria-hidden="true"><div>${
    Array.from({ length: 8 }, (_, i) => `<span>${i * 16}</span>`).join("")
  }</div></div>`;
  root.innerHTML = `
    <div class="pw-tools">
      ${controls ? `<div class="pw-tabs">
        <button type="button" class="xpbtn" data-pw="public" aria-pressed="true">${T("Pixelwand", "Shared wall")}</button>
        <button type="button" class="xpbtn" data-pw="sketch" aria-pressed="false">${T("Skizzenblock", "Sketchpad")}</button>
      </div>
      <button type="button" class="xpbtn" data-pw="panel" aria-expanded="false">${T("Details", "Details")}</button>`
        : `<b>${T("Pixelwand", "Pixel wall")}</b>`}
      <button type="button" class="xpbtn" data-pw="out" aria-label="${T("Verkleinern", "Zoom out")}">−</button>
      <input type="range" min="1" max="32" step="0.01" aria-label="${T("Zoomstufe", "Zoom level")}">
      <output class="pw-zoom" aria-hidden="true"></output>
      <button type="button" class="xpbtn" data-pw="in" aria-label="${T("Vergrößern", "Zoom in")}">+</button>
      <button type="button" class="xpbtn" data-pw="fit" title="${T("Ganze Leinwand zeigen", "Fit canvas to window")}">${T("Ganz", "Fit")}</button>
      <button type="button" class="xpbtn" data-pw="grid" title="${T("Pixelraster ab 6×", "Pixel grid at 6× or higher")}" aria-pressed="false">${T("Raster", "Grid")}</button>
    </div>
    ${controls ? `<div class="pw-bench">
      <span class="pw-unit" aria-hidden="true">px</span>${ruler("x")}${ruler("y")}` : ""}
    <div class="pw-stage" role="group" tabindex="0" aria-label="${canvasLabel}">
      <canvas width="${SIZE}" height="${SIZE}" aria-hidden="true"></canvas>
      <span class="pw-grid" aria-hidden="true" hidden></span>
      <span class="pw-cursor" aria-hidden="true" hidden></span>
      <span class="pw-coords" role="status"></span>
      ${controls ? `<span class="pw-hint" role="status">${T("Verbinde …", "Connecting…")}</span>
        <span class="pw-hover" hidden></span>` : ""}
    </div>
    ${controls ? `</div>
    <aside class="pw-panel" aria-label="${T("Details", "Details")}">
      <button type="button" class="xpbtn" data-pw="close">${T("Zurück zur Leinwand", "Back to canvas")}</button>
      <div class="pw-public-info">
        <section>
          <h3 class="pw-stats"></h3>
          <p class="pw-personal"></p>
          <p class="pw-guide"></p>
        </section>
        <section hidden>
          <h3>${T("Zuletzt gesetzt", "Recent pixels")}</h3>
          <div class="pw-recent"></div>
        </section>
        <section>
          <h3>${T("Spielregeln", "House rules")}</h3>
          <p>${T("Keine Hassbotschaften oder privaten Daten. Andere können deinen Pixel übermalen.",
            "No hate or personal information. Others can paint over your pixel.")}</p>
          <details class="pw-privacy">
            <summary>${T("Was wird gespeichert?", "What gets saved?")}</summary>
            <p>${T("Dein Name bleibt privat. Nach sieben Tagen entfernt die stündliche Bereinigung die Zuordnung zu deinem Konto. Deine Anzahl bleibt gespeichert.",
              "Your name stays private. Hourly cleanup unlinks pixels after seven days. Your total stays on your account.")}</p>
          </details>
        </section>
        <button type="button" class="xpbtn" data-pw="report" hidden>${T("Pixel melden", "Report pixel")}</button>
      </div>
      <div class="pw-private-info" hidden>
        <section>
          <h3>${T("Deine Skizze", "Private sketch")}</h3>
          <p>${T("Die Skizze bleibt in diesem Browser. Sie erscheint nie auf der Pixelwand.",
            "Your sketch stays in this browser. It never appears on the shared wall.")}</p>
          <p>${T("Mit der Hand verschiebst du die Ansicht. Zum Zoomen nimm zwei Finger oder das Mausrad.",
            "Use Pan to move around. Pinch or use the mouse wheel to zoom.")}</p>
        </section>
        <section>
          <h3>${T("Nils’ Katzenstempel", "Nils’ cat stamp")}</h3>
          <p>${T("Setzt eine Katze am letzten Strich oder in der Mitte ab.", "Adds a cat at the last point you drew, or in the center.")}</p>
          <button type="button" class="xpbtn" data-pw="cat" aria-keyshortcuts="C">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><use href="${SPRITE}#i-cat"/></svg>
            ${T("Katze stempeln", "Stamp a cat")} <kbd aria-hidden="true">C</kbd>
          </button>
        </section>
      </div>
      <button type="button" class="xpbtn" data-pw="save">${T("Als PNG speichern", "Save as PNG")}</button>
    </aside>` : ""}
    <div class="pw-dock">
      ${controls ? `<div class="pw-brush" aria-hidden="true"></div>` : ""}
      <div class="pw-palette" role="group" aria-label="${T("Palette", "Palette")}"></div>
      <div class="pw-action">
        ${controls ? `<a class="xpbtn discord pw-login" hidden href="/auth/discord/login?next=${encodeURIComponent("/" + lang + "/pixelwand")}">${T("Mit Discord anmelden", "Sign in with Discord")}</a>
        <button class="xpbtn go" type="button" data-pw="retry" hidden>${T("Erneut versuchen", "Retry")}</button>
        <div class="pw-sketch-tools" hidden></div>` : ""}
        <button type="button" class="xpbtn go" data-pw="place" aria-disabled="true">${T("Pixel setzen", "Place pixel")}</button>
        <div class="pw-cooldown" role="timer" hidden><span class="pw-track"><i></i></span><span class="pw-time"></span></div>
        <small class="pw-feedback" role="status"></small>
        ${preview ? `<small class="pw-preview">${T("Lokale Vorschau", "Local preview")}</small>` : ""}
      </div>
    </div>
    ${controls ? `<div class="pw-status">
      <span class="pw-link" role="status"></span>
      <span class="pw-location" aria-hidden="true"></span><span class="pw-detail"></span><span class="pw-dims">128 × 128</span>
    </div>` : ""}`;
  const select = (s) => root.querySelector(s);
  const stage = select(".pw-stage");
  const bench = select(".pw-bench") || stage;
  const brush = select(".pw-brush");
  const canvas = select("canvas");
  const ink = canvas.getContext("2d");
  const grid = select(".pw-grid");
  const gridButton = select('[data-pw="grid"]');
  const cursor = select(".pw-cursor");
  const coords = select(".pw-coords");
  const locationLabel = select(".pw-location");
  const slider = select("input");
  const zoomLabel = select(".pw-zoom");
  const placeButton = select('[data-pw="place"]');
  const feedback = select(".pw-feedback");
  const cooldown = select(".pw-cooldown");
  const counter = cooldown.querySelector(".pw-time");
  const progress = cooldown.querySelector("i");
  let zoom = 1, left = 0, top = 0, fitted = true, picked = null, color = 6;
  let loaded = false, saving = false, deadline = 0, timer = null, wasCooling = false;
  let mode, user, moderator, watcher, view = {}, recent = [], filled = 0;
  let entered = false, lookup = null, inspected = null, lastRead = "", inspectedAt = "";
  let networkWait = false;
  let privateMode = false, paused = false, disconnected = false, accountError = false, viewing = false;
  const cells = new Uint8Array(SIZE * SIZE).fill(255);
  const el = key => select(`[data-pw="${key}"]`);
  const panel = select(".pw-panel");
  const hint = select(".pw-hint");
  const hover = select(".pw-hover");
  const login = select(".pw-login");
  const modeText = {
    "read-only": T("Die Pixelwand ist nur zum Ansehen.", "The pixel wall is read-only."),
    frozen: T("Die Pixelwand macht gerade Pause.", "Pixel placement is paused."),
    disabled: T("Die Pixelwand ist nicht verfügbar.", "The pixel wall is unavailable."),
  };

  const lifetime = new AbortController();
  const { signal } = lifetime;
  const listen = (element, type, listener, options) => element.addEventListener(type, listener, { ...options, signal });

  const hostWindow = root.closest(".win");
  const phone = matchMedia("(max-width:700px)");
  // On phones, only the front window is visible. A restored wall behind a
  // different app should not start a second request for the user's account.
  const behind = () => hostWindow && (hostWindow.classList.contains("min") ||
    (phone.matches && !hostWindow.classList.contains("focus")));
  const prompts = controls?.pixelPrompts(root, T, signal);
  let guiding = false;
  const notify = text => { guiding = false; feedback.textContent = text; };
  const sketch = controls?.pixelSketch({ root, store, T, prompts, notify, render: paintSketch });
  const palette = select(".pw-palette");
  const names = NAMES[lang] || NAMES.de;
  COLORS.forEach((value, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.style.setProperty("--pw-swatch", value);
    button.setAttribute("aria-label", names[i]);
    button.title = names[i];
    button.setAttribute("aria-pressed", String(i === color));
    palette.append(button);
    listen(button, "click", () => {
      palette.children[color].setAttribute("aria-pressed", "false");
      color = i;
      if (privateMode) sketch.pen();
      button.setAttribute("aria-pressed", "true");
      renderSelection();
    });
  });

  function renderSelection() {
    cursor.hidden = !picked || (privateMode && !stage.matches(":focus-visible"));
    if (picked) {
      cursor.style.translate = `${left + picked.x * zoom}px ${top + picked.y * zoom}px`;
      cursor.style.width = cursor.style.height = `${zoom}px`;
      cursor.style.setProperty("--pw-swatch", COLORS[color]);
      locationLabel?.style.setProperty("--pw-swatch", COLORS[at(picked)] || "transparent");
    }
    // Keep an atomic announcement on the focused stage. The status bar
    // separates the location, existing pixel color and time visually.
    const point = picked ? pointText(picked) : "";
    const sample = controls && picked ? label(at(picked)) + " · " + T("Stift ", "Brush ") : "";
    const description = picked ? point + " · " + sample + names[color] : "";
    if (coords.textContent !== description) coords.textContent = description;
    if (controls) {
      if (locationLabel.textContent !== point) locationLabel.textContent = point;
      if (brush.textContent !== names[color]) {
        brush.textContent = names[color];
        brush.style.setProperty("--pw-swatch", COLORS[color]);
      }
      brush.style.setProperty("--pw-sample", picked ? COLORS[at(picked)] || "transparent" : "transparent");
      bench.classList.toggle("pw-picked", !!picked);
      if (picked) {
        bench.style.setProperty("--pw-mark-x", (left + (picked.x + .5) * zoom) + "px");
        bench.style.setProperty("--pw-mark-y", (top + (picked.y + .5) * zoom) + "px");
      }
      status();
    }
    renderPlace();
  }
  function renderView() {
    const size = SIZE * zoom;
    bench.style.setProperty("--pw-dim", size + "px");
    bench.style.setProperty("--pw-x", left + "px");
    bench.style.setProperty("--pw-y", top + "px");
    if (controls) {
      bench.classList.toggle("pw-small", zoom < 2);
      if (zoom < 6) gridButton.setAttribute("aria-pressed", "false");
    }
    canvas.style.transform = `translate(${left}px, ${top}px) scale(${zoom})`;
    grid.hidden = zoom < 6 || gridButton.getAttribute("aria-pressed") !== "true";
    grid.style.translate = `${left}px ${top}px`;
    grid.style.width = grid.style.height = `${size}px`;
    grid.style.backgroundSize = `${zoom}px ${zoom}px`;
    slider.value = zoom;
    zoomLabel.textContent = `${decimal.format(zoom)}×`;
    slider.setAttribute("aria-valuetext", zoomLabel.textContent);
    renderSelection();
  }
  function limitPan() {
    const size = SIZE * zoom;
    // A board that fits stays fully inside. A larger one keeps at least half
    // the viewport covered, so a swipe never leaves a grey stage behind.
    const range = (position, view) => size <= view ? clamp(position, 0, view - size)
      : clamp(position, view / 2 - size, view / 2);
    left = range(left, stage.clientWidth);
    top = range(top, stage.clientHeight);
  }
  function fit() {
    fitted = true;
    const available = Math.min(stage.clientWidth, stage.clientHeight);
    // Favor integer pixels. In a short phone window 2× may be just too tall,
    // so let the drawing use the space between 1× and 2× in quarter steps.
    const scale = (controls ? available - 16 : available * .92) / SIZE;
    zoom = clamp(controls && scale < 2 ? Math.floor(scale * 4) / 4 : Math.floor(scale), 1, 32);
    left = Math.floor((stage.clientWidth - SIZE * zoom) / 2);
    top = Math.floor((stage.clientHeight - SIZE * zoom) / 2);
    renderView();
  }
  function zoomAt(value, from, to = from) {
    const next = clamp(value, 1, 32);
    left = to.x - (from.x - left) * next / zoom;
    top = to.y - (from.y - top) * next / zoom;
    zoom = next;
    fitted = false;
    limitPan();
    renderView();
  }
  const center = () => ({ x: stage.clientWidth / 2, y: stage.clientHeight / 2 });
  function zoomFocus(value, width = stage.clientWidth, height = stage.clientHeight) {
    if (controls && picked) {
      const p = { x: left + (picked.x + .5) * zoom, y: top + (picked.y + .5) * zoom };
      if (p.x >= 0 && p.y >= 0 && p.x < width && p.y < height) {
        return zoomAt(value, p, center());
      }
    }
    zoomAt(value, { x: width / 2, y: height / 2 }, center());
  }
  function keepSelectedVisible() {
    const x = left + (picked.x + .5) * zoom;
    const y = top + (picked.y + .5) * zoom;
    const inset = zoom / 2 + 5;
    left += clamp(x, inset, stage.clientWidth - inset) - x;
    top += clamp(y, inset, stage.clientHeight - inset) - y;
    limitPan();
    renderView();
  }

  const dot = p => p.y * SIZE + p.x;
  const at = p => (privateMode ? sketch.pixels : cells)[dot(p)];
  const label = c => names[c] || T("Leer", "Empty");
  const pointText = p => `x ${p.x} · y ${p.y}`;
  const canWrite = () => mode === "public" && user?.signed && user.eligible && user.blocked_until <= Date.now();
  // Only an explicit selection on a painted cell needs an attribution request.
  // Debounce key repeats and cancel stale lookups on selection changes.
  function inspect() {
    const key = !privateMode && picked && at(picked) !== 255 ? pointText(picked) + "-" + at(picked) + "-" + view.generation : "";
    if (key === lastRead) return;
    lastRead = key;
    inspectedAt = "";
    clearTimeout(lookup);
    inspected?.abort();
    if (!key) return;
    const local = inspected = new AbortController();
    const cell = { ...picked };
    lookup = setTimeout(async () => {
      try {
        const data = await source.inspect(cell, local.signal);
        if (local.signal.aborted || data?.c !== at(cell)) return;
        inspectedAt = " · " + new Date(data.placed_at).toLocaleString(lang, { dateStyle: "short", timeStyle: "short" });
        status();
      } catch { /* Optional metadata never blocks painting. */ }
    }, 200);
  }
  function status() {
    inspect();
    const link = select(".pw-link");
    const linkText = privateMode ? T("Lokal", "Private") : disconnected ? T("Offline", "Offline")
      : !loaded ? T("Verbinde …", "Connecting…") : paused || mode === "frozen" ? T("Pause", "Paused")
      : mode === "public" ? "Live" : mode === "disabled" ? T("Geschlossen", "Closed") : T("Nur lesen", "Read only");
    if (link.textContent !== linkText) link.textContent = linkText;
    link.dataset.live = String(!privateMode && !disconnected && loaded && mode === "public" && !paused);
    let note = "";
    if (!privateMode) {
      if (!disconnected && loaded && picked && zoom < 8 && matchMedia("(pointer: coarse)").matches && canWrite() && !paused && mode === "public")
        note = T("Zoome näher heran, um genau zu setzen.", "Zoom in to place precisely.");
      else if (disconnected) note = loaded ? T("Verbindung unterbrochen. Letzter Stand.", "Offline. Showing the last update.")
        : T("Die Wand ist nicht erreichbar.", "Cannot reach the wall.");
      else if (!loaded) note = T("Verbinde …", "Connecting…");
      else if (mode === "disabled") note = modeText.disabled;
      else if (!filled && !picked) note = mode === "public" && canWrite() && !paused
        ? T("Noch leer. Setze den ersten Pixel!", "Be the first to paint a pixel.")
        : T("Noch leer. Probiere den Skizzenblock aus.", "Empty wall. Try the sketchpad.");
    } else if (!picked && sketch.pixels.every(c => c === 255)) {
      note = T("Zeichne hier. Deine Skizze bleibt privat.", "Draw here. Your sketch stays private.");
    }
    if (hint.textContent !== note) hint.textContent = note;
    hint.hidden = !note;
    const details = select(".pw-detail");
    const text = picked ? label(at(picked)) + inspectedAt :
      privateMode ? (matchMedia("(pointer: coarse)").matches
        ? T("Zwei Finger zum Zoomen", "Pinch to zoom")
        : T("Pfeiltasten · Eingabe zeichnet · Strg+Z", "Arrow keys · Enter to draw · Ctrl+Z to undo")) :
      matchMedia("(pointer: coarse)").matches
        ? T("Ziehen · Zoomen mit zwei Fingern", "Drag to pan · Pinch to zoom")
        : T("Ziehen · Mausrad zoomt · Umschalt+Pfeile", "Drag to pan · Wheel zooms · Shift+arrows");
    if (details.textContent !== text) details.textContent = text;
    el("report").hidden = privateMode || !canWrite() || !picked || at(picked) === 255;
    el("report").disabled = !!(saving || disconnected || viewing);
    el("save").hidden = privateMode ? sketch.pixels.every(c => c === 255) : !filled;
    el("in").disabled = zoom >= 32;
    el("out").disabled = zoom <= 1;
  }
  function authNotice() {
    if (!controls || privateMode) return;
    if (modeText[mode]) return notify(modeText[mode]);
    if (paused) return notify(modeText.frozen);
    if (accountError) return notify(T("Anmeldung konnte nicht geprüft werden.", "Could not check your sign-in."));
    if (!user) return notify(T("Prüfe Anmeldung …", "Checking sign-in…"));
    if (!user.signed) return notify(T("Ein Pixel pro Minute.", "One pixel per minute."));
    if (!user.eligible) return notify(T("Das Discord-Konto muss sieben Tage alt sein.", "Your Discord account must be seven days old."));
    if (!canWrite()) return notify(T("Moderationspause bis ", "A moderator paused your access until ") + new Date(user.blocked_until).toLocaleString(lang));
    guiding = true;
    guidePlacement();
  }
  function guidePlacement() {
    if (!guiding || privateMode) return;
    const hint = !picked ? T("Farbe und Feld wählen. Ein Pixel pro Minute.", "Pick a color and a square. One pixel per minute.")
      : at(picked) === color ? T("Wähle eine andere Farbe oder ein anderes Feld.", "Pick another color or square.")
      : T("Neue Farbe", "New color") + " · " + names[color] + T(" · Ein Pixel pro Minute.", " · One pixel per minute.");
    if (feedback.textContent !== hint) feedback.textContent = hint;
  }
  function renderPlace() {
    clearTimeout(timer);
    const remaining = privateMode ? 0 : Math.max(0, deadline - performance.now());
    const retry = controls && !privateMode && (disconnected || accountError || mode === "disabled");
    cooldown.hidden = remaining === 0 || retry;
    const live = controls && mode === "public";
    const denied = live ? !canWrite() || paused || disconnected || viewing || (picked && at(picked) === color) : source.readOnly || mode !== undefined;
    if (controls) {
      guidePlacement();
      el("retry").hidden = !retry;
      el("retry").disabled = viewing || saving;
      login.hidden = privateMode || retry || !live || !user || user.signed;
      placeButton.hidden = privateMode || retry || (live && (!canWrite() || remaining > 0));
      select(".pw-sketch-tools").hidden = !privateMode;
      if (live) {
        const same = picked && at(picked) === color;
        placeButton.textContent = saving ? T("Bitte warten …", "Please wait…") : same
          ? T("Schon diese Farbe", "Already this color") : T("Pixel setzen", "Place pixel");
      }
    }
    placeButton.setAttribute("aria-disabled", String(!loaded || !picked || saving || !!denied || privateMode || remaining > 0));
    if (remaining > 0) {
      const seconds = Math.ceil(remaining / 1000);
      const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
      counter.textContent = T(`Nächster Pixel in ${time}`, `Next pixel in ${time}`);
      progress.style.setProperty("--pw-progress", clamp(1 - remaining / COOLDOWN, 0, 1));
      if (!wasCooling && !paused) notify(networkWait ? T("Das Netzwerk hat gerade sein Limit erreicht.", "This network reached its limit.")
        : T("Ein Pixel pro Minute.", "One pixel per minute."));
      timer = setTimeout(renderPlace, Math.min(1000, remaining));
    } else if (wasCooling && !privateMode && !paused) notify(T("Du kannst wieder einen Pixel setzen.", "You can place a pixel again."));
    wasCooling = remaining > 0;
  }
  function applyCooldown(data) {
    networkWait = data.scope === "network";
    deadline = performance.now() + clamp(data.next_at - data.now, 0, COOLDOWN);
  }
  function paint({ x, y, c }) {
    if (c === 255) return ink.clearRect(x, y, 1, 1);
    ink.fillStyle = COLORS[c];
    ink.fillRect(x, y, 1, 1);
  }
  const rgb = COLORS.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));
  function redraw(data) {
    const image = ink.createImageData(SIZE, SIZE);
    for (let i = 0; i < data.length; i++) {
      if (data[i] === 255) continue;
      image.data.set(rgb[data[i]], 4 * i);
      image.data[4 * i + 3] = 255;
    }
    ink.putImageData(image, 0, 0);
  }
  function paintSketch() {
    if (!privateMode) return;
    redraw(sketch.pixels);
    renderSelection();
  }
  function jump({ x, y }) {
    if (privateMode) return;
    picked = { x, y };
    const middle = center();
    zoomAt(Math.max(10, zoom), { x: left + (x + .5) * zoom, y: top + (y + .5) * zoom }, middle);
    closePanel();
    stage.focus({ preventScroll: true });
    moderator?.select(picked);
  }
  function activity() {
    if (!controls) return;
    const list = select(".pw-recent");
    list.replaceChildren();
    const guide = select(".pw-guide");
    guide.textContent = modeText[mode] || (paused ? modeText.frozen :
      user?.signed ? (matchMedia("(pointer: coarse)").matches
        ? T("Tippe auf ein Feld, um es zu wählen. Zoome mit zwei Fingern oder +/−. Halte es gedrückt, um es zu melden.",
          "Tap a square to select it. Pinch or use +/− to zoom. Press and hold to report it.")
        : T("Mit den Pfeiltasten wählst du ein Feld. Eingabe setzt den Pixel.",
          "Use the arrow keys to select a square and Enter to place your pixel."))
        : T("Eine Wand für alle, die auf meinem Desktop landen.",
          "One canvas for everyone who lands on my desktop."));
    select(".pw-stats").textContent = filled === 1 ? T("1 Feld belegt", "1 square filled") :
      T(`${filled.toLocaleString(lang)} Felder belegt`, `${filled.toLocaleString(lang)} squares filled`);
    select(".pw-personal").textContent = user?.signed ? T(`${user.total} von dir gesetzt`, `You've placed ${user.total}`) : "";
    list.parentElement.hidden = !recent.length;
    for (const p of recent) {
      const b = document.createElement("button");
      b.type = "button";
      b.style.setProperty("--pw-swatch", COLORS[p.c]);
      b.textContent = pointText(p);
      const time = document.createElement("span");
      time.textContent = p.placed_at ? new Date(p.placed_at).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" }) : T("neu", "new");
      b.title = T("Zum Pixel springen", "Go to pixel");
      b.setAttribute("aria-label", b.title + " · " + label(p.c) + " · " + b.textContent + " · " + time.textContent);
      b.append(time);
      b.addEventListener("click", () => jump(p));
      list.append(b);
    }
  }
  function updateProgress(fresh = false) {
    if (user?.signed) {
      window.NwebOS?.progress?.("pixel", user.total, 10, { account: true });
      if (user.total >= 10) window.NwebOS?.unlock?.("pixel", { account: true, quiet: !fresh || user.total !== 10 });
    }
  }
  async function account(signal) {
    accountError = false;
    try {
      const data = await source.account(signal);
      if (signal.aborted) return;
      user = data;
      if (user.signed) { applyCooldown(user); updateProgress(); }
      else deadline = 0;
    } catch {
      if (signal.aborted) return;
      user = null;
      accountError = true;
    }
    if (user?.owner && !moderator) {
      moderator = controls.pixelModerator(select(".pw-public-info"), {
        T, lang, source, signal: lifetime.signal, prompts, jump, reload: load, notify,
      });
      moderator.select(picked);
    } else if (moderator && !user?.owner) {
      moderator.remove();
      moderator = null;
    }
    activity();
    authNotice();
    renderSelection();
  }
  function applyBoard(data) {
    if (data.disconnected) {
      disconnected = true;
      renderSelection();
      return;
    }
    const before = mode;
    const transition = mode !== data.mode || paused !== !!data.paused || disconnected;
    disconnected = false;
    mode = data.mode;
    paused = !!data.paused;
    view = { generation: data.generation, cursor: data.cursor };
    if (data.reset) {
      cells.fill(255);
      filled = 0;
      recent = [];
      if (!privateMode) ink.clearRect(0, 0, SIZE, SIZE);
    }
    for (const pixel of data.pixels) {
      const index = dot(pixel);
      if (cells[index] === 255 && pixel.c !== 255) filled++;
      if (cells[index] !== 255 && pixel.c === 255) filled--;
      cells[index] = pixel.c;
      if (!privateMode) paint(pixel);
      if (controls && !data.reset) {
        recent = recent.filter(p => dot(p) !== index);
        if (pixel.c !== 255) recent.unshift(pixel);
        recent.length = Math.min(6, recent.length);
      }
    }
    if (data.recent) recent = data.recent;
    if (transition) {
      if (controls) authNotice();
      else notify(modeText[mode] || "");
    }
    if (data.next_at !== undefined) applyCooldown(data);
    loaded = true;
    if (controls && mode !== "public") {
      moderator?.remove(); moderator = null;
      user = null; deadline = 0;
    }
    if (controls && mode === "public" && !viewing && (data.reset || before !== mode)) account(watcher.signal);
    if (controls && mode === "public" && !entered) {
      entered = true;
      // Preserve the chosen square across the OAuth round trip in this tab only.
      try {
        const previous = JSON.parse(sessionStorage.getItem("pw-next"));
        sessionStorage.removeItem("pw-next");
        if (previous?.until > Date.now() && [previous.x, previous.y].every(n => Number.isInteger(n) && n >= 0 && n < SIZE)
            && Number.isInteger(previous.c) && COLORS[previous.c]) {
          palette.children[previous.c].click();
          jump(previous);
        }
      } catch { /* Session storage is optional. */ }
    }
    if (controls && (data.reset || data.pixels.length || transition)) {
      activity();
      if (data.reset) moderator?.refresh();
    }
    renderSelection();
  }

  async function load() {
    watcher?.abort();
    watcher = new AbortController();
    const local = watcher.signal;
    viewing = true;
    renderPlace();
    try {
      const snapshot = await source.load(local);
      if (local.aborted) return;
      applyBoard({ ...snapshot, reset: true });
      source.watch?.(snapshot, applyBoard, local, () => behind() || privateMode);
      if (controls && mode === "public") await account(local);
    } catch {
      if (local.aborted) return;
      disconnected = true;
      if (!privateMode) notify(controls
        ? T("Der Skizzenblock funktioniert offline.", "The sketchpad works offline.")
        : T("Leinwand konnte nicht geladen werden.", "Could not load the canvas."));
    } finally {
      if (!local.aborted) {
        viewing = false;
        renderSelection();
      }
    }
  }
  async function write(report = false) {
    if (saving || privateMode || !picked) return;
    if (report ? el("report").hidden || disconnected : placeButton.getAttribute("aria-disabled") === "true") return;
    const intent = { ...picked, c: color, ...(controls ? view : {}) };
    saving = true;
    notify("");
    renderSelection();
    try {
      if (report && !await prompts.confirm(T("Pixel melden", "Report pixel"),
        pointText(intent) + T(" an die Moderation senden?", " · Send this square to the moderator?"))) return;
      if (controls && !user?.verified) {
        intent.turnstile = await prompts.verify();
        if (!intent.turnstile || signal.aborted) { authNotice(); return; }
      }
      const result = await (report ? source.report(intent, signal) : source.place(intent, signal));
      if (signal.aborted) return;
      if (user) user.verified = true;
      if (report) return notify(T("Gemeldet. Danke!", "Reported. Thank you!"));
      if (user && Number.isInteger(result.total)) { user.total = result.total; updateProgress(result.status === "placed"); }
      if (result.placed && !controls) paint(intent);
      if (result.placed && controls) {
        // Never paint a replay over a more recent edit, or skip intervening changes in a poll.
        if (result.status === "replayed" || result.placementId !== view.cursor + 1 || intent.generation !== view.generation) {
          await load();
        } else {
          applyBoard({ mode, paused, generation: view.generation, cursor: result.placementId, pixels: [{
            x: intent.x, y: intent.y, c: intent.c, placed_at: result.now }] });
        }
      }
      applyCooldown(result);
      if (controls && result.placed) {
        wasCooling = true;
        notify(T("Pixel gesetzt · ", "Pixel placed · ") + pointText(intent));
      }
    } catch (error) {
      if (signal.aborted) return;
      if (controls && ["unauthorized", "stale", "blocked", "frozen", "challenge", "conflict"].includes(error.status)) await load();
      const messages = {
        challenge: T("Prüfung fehlgeschlagen. Bitte erneut versuchen.", "Verification failed. Try again."),
        stale: T("Das Feld hat sich geändert. Prüfe es vor dem Setzen.", "That square changed. Check it before trying again."),
        conflict: T("Bitte prüfe deine Auswahl.", "Please check your selection."),
        slow_down: T("Eine Meldung pro Minute.", "One report per minute."),
      };
      if (!["unauthorized", "blocked", "frozen"].includes(error.status)) notify(messages[error.status] ||
        (report ? T("Meldung fehlgeschlagen. Bitte erneut versuchen.", "Could not report. Try again.")
          : T("Pixel konnte nicht gesetzt werden. Versuch es erneut.", "Could not place the pixel. Try again.")));
    } finally {
      saving = false;
      if (!signal.aborted) renderSelection();
    }
  }
  function place() {
    if (privateMode && picked && sketch.tool !== "pan") { sketch.stroke(picked, color); sketch.finish(); return; }
    return write();
  }
  function closePanel() {
    if (!controls) return;
    root.classList.remove("pw-show");
    el("panel").setAttribute("aria-expanded", "false");
  }
  if (controls) {
    listen(login, "click", () => {
      if (!picked) return;
      try { sessionStorage.setItem("pw-next", JSON.stringify({ ...picked, c: color, until: Date.now() + 600000 })); }
      catch { /* Sign-in still works when storage is disabled. */ }
    });
    listen(el("retry"), "click", () => {
      stage.focus({ preventScroll: true });
      load();
    });
    listen(window, "online", () => {
      if ((disconnected || accountError) && !viewing && !saving && !privateMode && !behind()) load();
    });
    listen(el("report"), "click", () => write(true));
    listen(el("cat"), "click", () => {
      if (!privateMode) return;
      closePanel();
      stage.focus({ preventScroll: true });
      sketch.cat(picked);
    });
    listen(el("save"), "click", () => {
      const a = document.createElement("a");
      a.download = privateMode ? "NwebOS-sketch.png" : "NwebOS-pixelwall.png";
      a.href = canvas.toDataURL("image/png");
      a.click();
    });
    listen(el("panel"), "click", () => {
      const opened = root.classList.toggle("pw-show");
      el("panel").setAttribute("aria-expanded", String(opened));
      if (opened) el("close").focus();
    });
    listen(el("close"), "click", () => { closePanel(); stage.focus(); });
    listen(root, "focusin", event => {
      if (root.classList.contains("pw-show") && !panel.contains(event.target) &&
          !event.target.closest(".pw-dialog") && event.target !== el("panel")) closePanel();
    });
    listen(panel, "keydown", event => {
      if (event.key === "Escape" && root.classList.contains("pw-show")) {
        event.stopPropagation();
        closePanel();
        el("panel").focus();
      }
    });
    function switchMode(local) {
      if (saving || local === privateMode) return;
      privateMode = local;
      if (privateMode) {
        watcher?.abort();
        viewing = false;
      }
      closePanel();
      picked = null;
      hover.hidden = true;
      root.classList.toggle("pw-private", privateMode);
      stage.setAttribute("aria-label", privateMode ? sketchLabel : canvasLabel);
      select(".pw-public-info").hidden = privateMode;
      select(".pw-private-info").hidden = !privateMode;
      el("public").setAttribute("aria-pressed", String(!privateMode));
      el("sketch").setAttribute("aria-pressed", String(privateMode));
      redraw(privateMode ? sketch.pixels : cells);
      fit();
      if (privateMode) notify(T("Privat · Nur in diesem Browser.", "Private · Saved in this browser only."));
      else { authNotice(); load(); }
      stage.focus({ preventScroll: true });
    }
    listen(el("sketch"), "click", () => switchMode(true));
    listen(el("public"), "click", () => switchMode(false));
  }


  const pointers = new Map();
  let drag = null, hold;
  const cellAt = p => {
    const x = Math.floor((p.x - left) / zoom), y = Math.floor((p.y - top) / zoom);
    return x >= 0 && y >= 0 && x < SIZE && y < SIZE ? { x, y } : null;
  };
  function offerReport(p) {
    const cell = cellAt(p);
    if (!cell || !controls || privateMode || !canWrite() || at(cell) === 255) return;
    drag = null;
    picked = cell;
    moderator?.select(picked);
    renderSelection();
    write(true);
  }
  if (controls) {
    listen(stage, "contextmenu", event => {
      if (event.pointerType === "touch") return;
      event.preventDefault();
      offerReport(point(event));
    });
    listen(stage, "pointerleave", () => { hover.hidden = true; });
  }
  const point = (event) => {
    const rect = stage.getBoundingClientRect();
    return { x: event.clientX - rect.left - stage.clientLeft, y: event.clientY - rect.top - stage.clientTop };
  };
  function pinch() {
    const [a, b] = pointers.values();
    return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }
  listen(stage, "pointerdown", (event) => {
    if (event.button !== 0 || pointers.size >= 2) return;
    stage.focus({ preventScroll: true });
    stage.setPointerCapture(event.pointerId);
    const p = point(event);
    pointers.set(event.pointerId, p);
    clearTimeout(hold);
    if (hover) hover.hidden = true;
    if (pointers.size > 1 && privateMode) sketch.finish();
    drag = pointers.size === 1 ? { p, left, top, moved: false } : null;
    if (drag && controls && !privateMode && event.pointerType === "touch") hold = setTimeout(() => offerReport(p), 650);
  });
  listen(stage, "pointermove", (event) => {
    if (!pointers.has(event.pointerId)) {
      if (!hover || event.pointerType !== "mouse" || pointers.size) return;
      const p = point(event), cell = cellAt(p);
      hover.hidden = !cell;
      if (cell) {
        hover.textContent = pointText(cell) + " · " + label(at(cell));
        hover.style.left = clamp(p.x + 14, 2, stage.clientWidth - hover.offsetWidth - 3) + "px";
        hover.style.top = (p.y > 44 ? p.y - 36 : p.y + 16) + "px";
      }
      return;
    }
    const before = pointers.size === 2 ? pinch() : null;
    const p = point(event);
    pointers.set(event.pointerId, p);
    if (before) {
      const after = pinch();
      zoomAt(zoom * after.dist / before.dist, before.center, after.center);
    } else if (drag) {
      const dx = p.x - drag.p.x, dy = p.y - drag.p.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      clearTimeout(hold);
      if (privateMode && sketch.tool !== "pan" && !drag.pan) {
        if (!drag.moved && cellAt(drag.p)) sketch.stroke(cellAt(drag.p), color);
        drag.moved = true;
        const cell = cellAt(p);
        if (cell) { picked = cell; sketch.stroke(cell, color); }
        return;
      }
      drag.moved = true;
      fitted = false;
      left = drag.left + dx;
      top = drag.top + dy;
      limitPan();
      renderView();
    }
  });
  function endPointer(event) {
    if (!pointers.delete(event.pointerId)) return;
    clearTimeout(hold);
    if (privateMode) sketch.finish();
    if (pointers.size === 1) {
      // One finger of a pinch lifted: the other carries on as a pan from where it is.
      const [rest] = pointers.values();
      drag = { p: rest, left, top, moved: true, pan: true };
      return;
    }
    const tapped = drag && !drag.moved && event.type === "pointerup";
    drag = null;
    if (!tapped) return;
    const p = point(event);
    const x = Math.floor((p.x - left) / zoom), y = Math.floor((p.y - top) / zoom);
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
    picked = { x, y };
    if (privateMode && sketch.tool !== "pan") { sketch.stroke(picked, color); sketch.finish(); return; }
    if (!privateMode) moderator?.select(picked);
    // A tap only selects. Zoom stays with wheel, pinch, +/- and the slider.
    renderSelection();
  }
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) listen(stage, name, endPointer);
  listen(stage, "wheel", (event) => {
    if (event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    // Proportional: a trackpad's small deltas ease, three mouse-wheel ticks (100 px) double the zoom.
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1);
    zoomAt(zoom * Math.exp(-clamp(pixels, -240, 240) * Math.LN2 / 300), point(event));
  }, { passive: false });
  listen(stage, "keydown", (event) => {
    if (privateMode && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault(); sketch.undo.click(); return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (privateMode && event.key.toLowerCase() === "c") {
      event.preventDefault(); if (!event.repeat) sketch.cat(picked); return;
    }
    if (event.shiftKey) {
      const step = { ArrowLeft: [64, 0], ArrowRight: [-64, 0], ArrowUp: [0, 64], ArrowDown: [0, -64] }[event.key];
      if (step) {
        event.preventDefault();
        const before = [left, top];
        left += step[0]; top += step[1];
        limitPan();
        // A clamped no-op (board fits) must not drop the auto-fit.
        if (left !== before[0] || top !== before[1]) fitted = false;
        renderView();
        return;
      }
    }
    if (event.key === "0") { event.preventDefault(); fit(); return; }
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (arrow) {
      event.preventDefault();
      const p = picked || { x: SIZE / 2, y: SIZE / 2 };
      picked = { x: clamp(p.x + arrow[0], 0, SIZE - 1), y: clamp(p.y + arrow[1], 0, SIZE - 1) };
      if (!privateMode) moderator?.select(picked);
      keepSelectedVisible();
    } else if (event.key === "+" || event.key === "-" || event.key === "=") {
      event.preventDefault();
      zoomFocus(zoom + (event.key === "-" ? -1 : 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) place();
    }
  });
  listen(slider, "input", () => zoomFocus(+slider.value));
  listen(select('[data-pw="out"]'), "click", () => zoomFocus(zoom - 1));
  listen(select('[data-pw="in"]'), "click", () => zoomFocus(zoom + 1));
  listen(select('[data-pw="fit"]'), "click", fit);
  listen(gridButton, "click", () => {
    const enabled = gridButton.getAttribute("aria-pressed") !== "true";
    gridButton.setAttribute("aria-pressed", String(enabled));
    if (controls && enabled && zoom < 6) zoomFocus(6);
    else renderView();
  });
  listen(placeButton, "click", place);

  // Keep the square that was in view before a rotation. If the visitor
  // panned away from it, keep their current patch of the wall instead.
  let previousWidth, previousHeight;
  const resize = new ResizeObserver(() => {
    if (!stage.clientWidth || !stage.clientHeight) return;
    if (fitted) fit();
    else zoomFocus(zoom, previousWidth, previousHeight);
    previousWidth = stage.clientWidth;
    previousHeight = stage.clientHeight;
  });
  resize.observe(stage);
  if (behind()) {
    // Defer both initial reads until the user actually opens the wall.
    const start = () => {
      if (behind() || signal.aborted) return;
      visibility.disconnect();
      phone.removeEventListener("change", start);
      load();
    };
    const visibility = new MutationObserver(start);
    visibility.observe(hostWindow, { attributes: true, attributeFilter: ["class"] });
    listen(phone, "change", start);
    signal.addEventListener("abort", () => visibility.disconnect(), { once: true });
  } else load();
  if (keyboardLaunch) stage.focus({ preventScroll: true });

  return () => {
    watcher?.abort();
    lifetime.abort();
    resize.disconnect();
    clearTimeout(timer);
    clearTimeout(hold);
    clearTimeout(lookup);
    inspected?.abort();
  };
}

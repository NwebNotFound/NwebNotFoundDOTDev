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

export function mountPixelwand(root, { lang, source, preview = false }) {
  const T = (de, en) => lang === "en" ? en : de;
  const decimal = new Intl.NumberFormat(lang === "en" ? "en" : "de", { maximumFractionDigits: 2 });
  const canvasLabel = T("Pixelwand: Pfeiltasten wählen einen Pixel, Eingabe setzt ihn, Plus und Minus zoomen.",
    "Pixel wall: use arrow keys to select a pixel, Enter to place it, and plus and minus to zoom.");
  root.innerHTML = `
    <div class="pw-tools">
      <b>${T("Pixelwand", "Pixel wall")}</b>
      <button type="button" class="xpbtn" data-pw="out" aria-label="${T("Verkleinern", "Zoom out")}">−</button>
      <input type="range" min="1" max="32" step="0.01" aria-label="${T("Zoomstufe", "Zoom level")}">
      <output class="pw-zoom" aria-hidden="true"></output>
      <button type="button" class="xpbtn" data-pw="in" aria-label="${T("Vergrößern", "Zoom in")}">+</button>
      <button type="button" class="xpbtn" data-pw="fit">${T("Ganz", "Fit")}</button>
      <button type="button" class="xpbtn" data-pw="grid" aria-pressed="false">${T("Raster", "Grid")}</button>
    </div>
    <div class="pw-stage" role="group" tabindex="0" aria-label="${canvasLabel}">
      <canvas width="${SIZE}" height="${SIZE}" aria-hidden="true"></canvas>
      <span class="pw-grid" aria-hidden="true" hidden></span>
      <span class="pw-cursor" aria-hidden="true" hidden></span>
      <span class="pw-coords" role="status"></span>
    </div>
    <div class="pw-dock">
      <div class="pw-palette" role="group" aria-label="${T("Palette", "Palette")}"></div>
      <div class="pw-action">
        <button type="button" class="xpbtn go" data-pw="place" aria-disabled="true">${T("Pixel setzen", "Place pixel")}</button>
        <div class="pw-cooldown" aria-hidden="true" hidden><span class="pw-track"><i></i></span><span class="pw-time"></span></div>
        <small class="pw-feedback" role="status"></small>
        ${preview ? `<small class="pw-preview">${T("Lokale Vorschau", "Local preview")}</small>` : ""}
      </div>
    </div>`;
  const select = (s) => root.querySelector(s);
  const stage = select(".pw-stage");
  const canvas = select("canvas");
  const ink = canvas.getContext("2d");
  const grid = select(".pw-grid");
  const gridButton = select('[data-pw="grid"]');
  const cursor = select(".pw-cursor");
  const coords = select(".pw-coords");
  const slider = select("input");
  const zoomLabel = select(".pw-zoom");
  const placeButton = select('[data-pw="place"]');
  const feedback = select(".pw-feedback");
  const cooldown = select(".pw-cooldown");
  const counter = cooldown.querySelector(".pw-time");
  const progress = cooldown.querySelector("i");
  let zoom = 1, left = 0, top = 0, fitted = true, picked = null, color = 6;
  let loaded = false, saving = false, deadline = 0, timer = null, wasCooling = false;
  let mode;
  const modeText = {
    "read-only": T("Die Pixelwand ist nur zum Ansehen.", "The pixel wall is read-only."),
    frozen: T("Die Pixelwand macht gerade Pause.", "Pixel placement is paused."),
    disabled: T("Die Pixelwand ist nicht verfügbar.", "The pixel wall is unavailable."),
  };

  const lifetime = new AbortController();
  const { signal } = lifetime;
  const listen = (element, type, listener, options) => element.addEventListener(type, listener, { ...options, signal });

  const palette = select(".pw-palette");
  const names = NAMES[lang] || NAMES.de;
  COLORS.forEach((value, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.style.setProperty("--pw-swatch", value);
    button.setAttribute("aria-label", names[i]);
    button.setAttribute("aria-pressed", String(i === color));
    palette.append(button);
    listen(button, "click", () => {
      palette.children[color].setAttribute("aria-pressed", "false");
      color = i;
      button.setAttribute("aria-pressed", "true");
      renderSelection();
    });
  });

  function renderSelection() {
    cursor.hidden = !picked;
    if (picked) {
      cursor.style.translate = `${left + picked.x * zoom}px ${top + picked.y * zoom}px`;
      cursor.style.width = cursor.style.height = `${zoom}px`;
      cursor.style.setProperty("--pw-swatch", COLORS[color]);
    }
    const label = picked ? `x ${picked.x} · y ${picked.y} · ${names[color]}` : "";
    if (coords.textContent !== label) coords.textContent = label;
    renderPlace();
  }
  function renderView() {
    const size = SIZE * zoom;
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
    const edgeX = Math.min(32, stage.clientWidth / 2);
    const edgeY = Math.min(32, stage.clientHeight / 2);
    left = clamp(left, edgeX - size, stage.clientWidth - edgeX);
    top = clamp(top, edgeY - size, stage.clientHeight - edgeY);
  }
  function fit() {
    fitted = true;
    zoom = clamp(Math.floor(Math.min(stage.clientWidth, stage.clientHeight) * .92 / SIZE), 1, 32);
    left = (stage.clientWidth - SIZE * zoom) / 2;
    top = (stage.clientHeight - SIZE * zoom) / 2;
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
  function keepSelectedVisible() {
    const x = left + (picked.x + .5) * zoom;
    const y = top + (picked.y + .5) * zoom;
    const inset = zoom / 2 + 5;
    left += clamp(x, inset, stage.clientWidth - inset) - x;
    top += clamp(y, inset, stage.clientHeight - inset) - y;
    limitPan();
    renderView();
  }

  function renderPlace() {
    clearTimeout(timer);
    const remaining = Math.max(0, deadline - performance.now());
    cooldown.hidden = remaining === 0;
    placeButton.setAttribute("aria-disabled", String(!loaded || !picked || saving || source.readOnly || mode !== undefined || remaining > 0));
    if (remaining > 0) {
      const seconds = Math.ceil(remaining / 1000);
      const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
      counter.textContent = T(`Nächster Pixel in ${time}`, `Next pixel in ${time}`);
      progress.style.setProperty("--pw-progress", clamp(1 - remaining / COOLDOWN, 0, 1));
      if (!wasCooling) feedback.textContent = T("Ein Pixel pro Minute.", "One pixel per minute.");
      timer = setTimeout(renderPlace, Math.min(1000, remaining));
    } else if (wasCooling) feedback.textContent = T("Du kannst wieder einen Pixel setzen.", "You can place a pixel again.");
    wasCooling = remaining > 0;
  }
  function applyCooldown(data) {
    deadline = performance.now() + clamp(data.next_at - data.now, 0, COOLDOWN);
  }
  function paint({ x, y, c }) {
    if (c === 255) {
      ink.clearRect(x, y, 1, 1);
      return;
    }
    ink.fillStyle = COLORS[c];
    ink.fillRect(x, y, 1, 1);
  }
  function applyBoard(data) {
    if (data.reset) ink.clearRect(0, 0, SIZE, SIZE);
    for (const pixel of data.pixels) paint(pixel);
    if (mode !== data.mode) {
      mode = data.mode;
      feedback.textContent = modeText[mode] || "";
    }
    if (data.next_at !== undefined) applyCooldown(data);
    loaded = true;
    renderPlace();
  }
  async function place() {
    if (placeButton.getAttribute("aria-disabled") === "true") return;
    const pixel = { ...picked, c: color };
    saving = true;
    feedback.textContent = "";
    renderPlace();
    try {
      const result = await source.place(pixel, signal);
      if (signal.aborted) return;
      if (result.placed) paint(pixel);
      applyCooldown(result);
    } catch {
      if (!signal.aborted) feedback.textContent = T("Pixel konnte nicht gesetzt werden. Versuch es erneut.", "Could not place the pixel. Try again.");
    } finally {
      saving = false;
      if (!signal.aborted) renderPlace();
    }
  }

  const pointers = new Map();
  let drag = null;
  const point = (event) => {
    const rect = stage.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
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
    drag = pointers.size === 1 ? { p, left, top, moved: false } : null;
  });
  listen(stage, "pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    const before = pointers.size === 2 ? pinch() : null;
    const p = point(event);
    pointers.set(event.pointerId, p);
    if (before) {
      const after = pinch();
      zoomAt(zoom * after.dist / before.dist, before.center, after.center);
    } else if (drag) {
      const dx = p.x - drag.p.x, dy = p.y - drag.p.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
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
    const tapped = drag && !drag.moved && event.type === "pointerup";
    drag = null;
    if (!tapped) return;
    const p = point(event);
    const x = Math.floor((p.x - left) / zoom), y = Math.floor((p.y - top) / zoom);
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
    picked = { x, y };
    if (event.pointerType === "touch" && zoom < 8) zoomAt(10, p);
    else renderSelection();
  }
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) listen(stage, name, endPointer);
  listen(stage, "wheel", (event) => {
    if (event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    zoomAt(zoom * (event.deltaY < 0 ? 1.25 : .8), point(event));
  }, { passive: false });
  listen(stage, "keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (arrow) {
      event.preventDefault();
      const p = picked || { x: SIZE / 2, y: SIZE / 2 };
      picked = { x: clamp(p.x + arrow[0], 0, SIZE - 1), y: clamp(p.y + arrow[1], 0, SIZE - 1) };
      keepSelectedVisible();
    } else if (event.key === "+" || event.key === "-" || event.key === "=") {
      event.preventDefault();
      zoomAt(zoom + (event.key === "-" ? -1 : 1), center());
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) place();
    }
  });
  listen(slider, "input", () => zoomAt(+slider.value, center()));
  listen(select('[data-pw="out"]'), "click", () => zoomAt(zoom - 1, center()));
  listen(select('[data-pw="in"]'), "click", () => zoomAt(zoom + 1, center()));
  listen(select('[data-pw="fit"]'), "click", fit);
  listen(gridButton, "click", () => {
    gridButton.setAttribute("aria-pressed", String(gridButton.getAttribute("aria-pressed") !== "true"));
    renderView();
  });
  listen(placeButton, "click", place);

  const resize = new ResizeObserver(() => {
    if (stage.clientWidth === 0 || stage.clientHeight === 0) return;
    if (fitted) fit();
    else { limitPan(); renderView(); }
  });
  resize.observe(stage);
  source.load(signal).then((snapshot) => {
    if (signal.aborted) return;
    applyBoard(snapshot);
    source.watch?.(snapshot, applyBoard, signal);
  }).catch(() => {
    if (!signal.aborted) feedback.textContent = T("Leinwand konnte nicht geladen werden.", "Could not load the canvas.");
  });

  return () => {
    lifetime.abort();
    resize.disconnect();
    clearTimeout(timer);
  };
}

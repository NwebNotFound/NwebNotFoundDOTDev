// Privileged controls are only built after the signed account endpoint says owner.
// Every action still has to pass an independent Worker session and board check.
const button = (label, action) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "xpbtn";
  b.textContent = label;
  b.addEventListener("click", action);
  return b;
};

export function pixelPrompts(root, T, signal) {
  function prompt(title) {
    const dialog = document.createElement("dialog");
    dialog.className = "pw-dialog";
    dialog.setAttribute("aria-label", title);
    const heading = document.createElement("strong");
    heading.textContent = title;
    dialog.append(heading);
    root.append(dialog);
    const close = () => dialog.close();
    signal.addEventListener("abort", close, { once: true });
    dialog.addEventListener("close", () => {
      signal.removeEventListener("abort", close);
      dialog.remove();
    }, { once: true });
    return dialog;
  }

  function confirm(title, text) {
    return new Promise(resolve => {
      const dialog = prompt(title);
      const paragraph = document.createElement("p");
      paragraph.textContent = text;
      const controls = document.createElement("div");
      controls.append(button(T("Abbrechen", "Cancel"), () => dialog.close()), button(title, () => dialog.close("yes")));
      dialog.append(paragraph, controls);
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes" && !signal.aborted));
      dialog.showModal();
    });
  }

  async function verify() {
    const dialog = prompt(T("Sicherheitsprüfung", "Security check"));
    const status = document.createElement("p");
    const slot = document.createElement("div");
    const controls = document.createElement("div");
    status.setAttribute("role", "status");
    dialog.append(status, slot, controls);
    let id, watchdog, attempt = 0, token;
    const cleanup = () => {
      clearTimeout(watchdog);
      if (id != null) window.turnstile?.remove?.(id);
      id = null;
    };
    const again = button(T("Erneut versuchen", "Try again"), start);
    controls.append(button(T("Abbrechen", "Cancel"), () => dialog.close()), again);
    function fail() {
      if (!dialog.open) return;
      attempt++;
      cleanup();
      window.__tsP = null;
      status.textContent = T("Prüfung nicht geladen. Lass challenges.cloudflare.com zu und versuche es erneut.",
        "Check unavailable. Allow challenges.cloudflare.com and try again.");
      again.hidden = false;
    }
    function start() {
      const current = ++attempt;
      again.hidden = true;
      status.textContent = T("Einmal pro Anmeldung, bevor du den ersten Pixel setzt oder meldest.",
        "Once per sign-in, before you place or report a pixel.");
      watchdog = setTimeout(fail, 15000);
      window.__tsP ||= new Promise((resolve, reject) => {
        if (window.turnstile) return resolve();
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
      window.__tsP.then(() => {
        if (!dialog.open || current !== attempt) return;
        const { sitekey } = JSON.parse(document.getElementById("os-l").textContent);
        const invalid = () => { if (current === attempt) fail(); return true; };
        id = window.turnstile.render(slot, {
          sitekey, action: "pixelwand", theme: "auto", size: slot.clientWidth < 300 ? "compact" : "flexible", retry: "never",
          callback: value => {
            if (!dialog.open || current !== attempt) return;
            token = value;
            dialog.close();
          },
          "error-callback": invalid, "expired-callback": invalid, "timeout-callback": invalid,
        });
        clearTimeout(watchdog);
        watchdog = setTimeout(invalid, 120_000);
      }).catch(() => { if (current === attempt) fail(); });
    }
    return new Promise(resolve => {
      dialog.addEventListener("close", () => { attempt++; cleanup(); resolve(token); });
      dialog.showModal();
      start();
    });
  }
  return { confirm, verify };
}

export function pixelModerator(host, { T, lang, source, signal, prompts, jump, reload, notify }) {
  const region = document.createElement("details");
  region.className = "pw-owner";
  const title = document.createElement("summary");
  title.textContent = T("Moderation", "Moderation");
  const content = document.createElement("div");
  region.append(title, content);
  host.prepend(region);
  let picked = null, anchor = null, sequence = 0, busy = false, current;
  const time = ms => new Date(ms).toLocaleString(lang, { dateStyle: "short", timeStyle: "short" });
  const point = p => "x " + p.x + " · y " + p.y;
  const line = text => {
    const p = document.createElement("p");
    p.textContent = text;
    content.append(p);
  };
  const labels = {
    freeze: T("Wand pausieren", "Pause wall"), unfreeze: T("Wand freigeben", "Resume wall"),
    dismiss: T("Meldung schließen", "Dismiss report"), block: T("24 h sperren", "Block for 24h"),
    unblock: T("Entsperren", "Unblock"), rewind: T("Letzte Stunde zurücknehmen", "Undo their last hour"),
    restore: T("Bereich zurücksetzen", "Restore area"), undo: T("Gruppe rückgängig", "Undo group"),
    correct: T("Pixel korrigieren", "Correct pixel"),
  };
  async function action(kind, label, description, extra = {}) {
    if (busy) return;
    busy = true;
    const view = current;
    const body = { generation: view.generation, cursor: view.cursor, x: picked?.x ?? 64, y: picked?.y ?? 64,
      expectedId: view.cell?.expectedId, ...extra };
    try {
      if (!await prompts.confirm(label, description)) return;
      const result = await source.moderate(kind, body, signal);
      if (signal.aborted) return;
      anchor = null;
      notify(result.changed === 0 ? T("Keine Änderungen.", "No changes.") : T("Gespeichert.", "Saved."));
      await reload();
    } catch (error) {
      if (signal.aborted) return;
      notify(["stale", "no_correction", "conflict"].includes(error.status)
        ? T("Die Auswahl hat sich geändert. Bitte erneut prüfen.", "The selection changed. Review it again.")
        : T("Änderung fehlgeschlagen. Prüfe den aktuellen Stand.", "Could not save. Check the latest state."));
      await reload();
    } finally { busy = false; if (!signal.aborted) refresh(); }
  }
  function display(view) {
    current = view;
    content.replaceChildren();
    title.textContent = T("Moderation", "Moderation") + " (" + view.reports + ")";
    const toggle = view.frozen ? "unfreeze" : "freeze";
    content.append(button(labels[toggle], () => action(toggle, labels[toggle],
      view.frozen ? T("Alle dürfen wieder Pixel setzen.", "Members can place pixels again.")
        : T("Alle sehen weiter die Wand. Niemand kann neue Pixel setzen.", "Everyone can still view the wall. Painting will pause."))));
    content.append(button(T("Aktualisieren", "Refresh"), refresh));
    if (["rewind", "restore"].includes(view.history[0]?.action)) {
      content.append(button(labels.undo, () => action("undo", labels.undo,
        T("Letzte Gruppe zurücknehmen. Neuere Pixel bleiben erhalten.", "Undo the last group, keeping newer pixels."))));
    }
    if (view.reports) {
      line(T("Offene Meldungen", "Open reports"));
      for (const q of view.queue) content.append(button(`${point(q)} (${q.hits})`, () => jump(q)));
    }
    for (const b of view.blocks) {
      content.append(button(labels.unblock + " · " + point(b),
        () => action("unblock", labels.unblock, point(b) + " · " + time(b.until), b)));
    }
    if (picked) {
      const cell = view.cell;
      line(point(picked) + (cell ? " · " + time(cell.placed_at) : ""));
      if (cell) {
        if (view.queue.some(q => q.expectedId === cell.expectedId)) {
          content.append(button(labels.dismiss, () => action("dismiss", labels.dismiss, point(cell))));
        }
        const restore = (label, through) => button(label,
          () => action("correct", label, point(cell), { through }));
        if (cell.prev !== cell.c) content.append(restore(T("Pixel zurücknehmen", "Undo pixel"), cell.expectedId - 1));
        if (cell.c != null && cell.prev != null) content.append(restore(T("Pixel löschen", "Clear pixel"), 0));
        if (cell.canBlock) {
          if (cell.blockedUntil <= Date.now()) {
            content.append(button(labels.block, () => action("block", labels.block,
              T("Wer diesen Pixel gesetzt hat, kann 24 Stunden lang nur zuschauen.",
                "The person who placed this pixel will have view-only access for 24 hours."))));
          }
          if (cell.placed_at > Date.now() - 3600_000) {
            content.append(button(labels.rewind, () => action("rewind", labels.rewind,
              T("Entfernt nur noch sichtbare Pixel dieser Person aus den letzten 60 Minuten.",
                "Remove only this person's still-visible pixels from the last 60 minutes."))));
          }
        }
      }
      if (view.backups.length) {
        content.append(button(anchor ? T("Bereich abbrechen", "Cancel area") : T("Erste Ecke markieren", "Mark first corner"),
          () => { anchor = anchor ? null : { ...picked }; display(view); }));
        if (anchor) {
          const width = Math.abs(anchor.x - picked.x) + 1, height = Math.abs(anchor.y - picked.y) + 1;
          line(point(anchor) + " → " + point(picked) + " · " + width + " × " + height);
          line(T("Zweite Ecke auf der Wand auswählen. Maximal 16 × 16.", "Pick the opposite corner on the wall. Up to 16 × 16."));
          if (width <= 16 && height <= 16) {
            const select = document.createElement("select");
            select.setAttribute("aria-label", T("Sicherung", "Backup"));
            for (const backup of view.backups) select.add(new Option(time(backup.at), backup.at));
            content.append(select, button(labels.restore, () => action("restore", labels.restore,
              point(anchor) + " → " + point(picked) + " · " + time(+select.value),
              { x2: anchor.x, y2: anchor.y, backupAt: +select.value })));
          }
        }
      }
    } else line(T("Wähle einen Pixel für weitere Aktionen.", "Select a pixel for more actions."));
    line(view.backups.length ? T("Sicherung ", "Backup ") + time(view.backups[0].at) : T("Noch keine Sicherung.", "No backup yet."));
    for (const a of view.history.slice(0, 3)) line((labels[a.action] || "") + " · " + time(a.at));
  }

  async function refresh() {
    const n = ++sequence;
    if (signal.aborted || busy) return;
    if (region.open) content.textContent = T("Lade …", "Loading…");
    try {
      const view = await source.review(picked ?? { x: 64, y: 64 }, signal);
      if (!signal.aborted && n === sequence) display(view);
    } catch {
      if (signal.aborted || n !== sequence) return;
      content.replaceChildren(button(T("Erneut laden", "Retry"), refresh));
    }
  }
  region.addEventListener("toggle", () => { if (region.open) refresh(); });
  const updates = setInterval(() => {
    if (!document.hidden && !region.open && region.getClientRects().length) refresh();
  }, 30_000);
  signal.addEventListener("abort", () => clearInterval(updates), { once: true });
  refresh();
  return {
    select(p) { picked = p; if (region.open) refresh(); },
    refresh() { if (region.open) refresh(); },
    remove() { sequence++; clearInterval(updates); region.remove(); },
  };
}

// The scratchpad and its undo stack are entirely local. There is deliberately
// no path from a sketch to a bulk public post.
export function pixelSketch({ root, store, T, prompts, render, notify }) {
  const size = 128;
  const pixels = new Uint8Array(size * size).fill(255);
  try {
    const saved = store?.get("sketch");
    if (saved?.length === pixels.length && /^[a-p.]+$/.test(saved)) {
      for (let i = 0; i < saved.length; i++) pixels[i] = saved[i] === "." ? 255 : saved.charCodeAt(i) - 97;
    }
  } catch { /* The sheet still works for the life of this window. */ }
  let tool = "pen", previous = null;
  const history = [];
  const tools = root.querySelector(".pw-sketch-tools");
  const controls = [];
  const selectTool = key => {
    tool = key;
    for (const b of controls) b.setAttribute("aria-pressed", String(b.dataset.tool === key));
    root.dataset.tool = key;
  };
  for (const [key, title] of [["pen", T("Stift", "Pen")], ["erase", T("Radierer", "Erase")], ["pan", T("Hand", "Pan")]]) {
    const b = button(title, () => selectTool(key));
    b.dataset.tool = key;
    controls.push(b);
    tools.append(b);
  }
  selectTool("pen");
  const save = () => {
    try {
      const encoded = Array.from(pixels, c => c === 255 ? "." : String.fromCharCode(c + 97)).join("");
      store?.set("sketch", encoded);
      if (store && store.get("sketch") !== encoded) notify(T("Speichern nicht möglich. Lade dein PNG herunter.", "Local storage unavailable. Download your PNG."));
    } catch { notify(T("PNG herunterladen, um die Zeichnung zu behalten.", "Download the PNG to keep your drawing.")); }
    undo.disabled = !history.length;
    clear.disabled = pixels.every(c => c === 255);
  };
  const remember = () => {
    if (history.length >= 24) history.shift();
    history.push(pixels.slice());
  };
  const undo = button(T("Zurück", "Undo"), () => {
    if (!history.length) return;
    pixels.set(history.pop());
    save();
    render();
  });
  const clear = button(T("Leeren", "Clear"), async () => {
    if (!await prompts.confirm(T("Leeren", "Clear"), T("Deine lokale Skizze leeren?", "Clear your private sketch?"))) return;
    remember(); pixels.fill(255); save(); render();
  });
  undo.disabled = true;
  clear.disabled = pixels.every(c => c === 255);
  tools.append(undo, clear);
  function stroke({ x, y }, color) {
    if (!previous) { remember(); previous = { x, y }; }
    const width = Math.max(1, Math.abs(x - previous.x), Math.abs(y - previous.y));
    for (let i = 0; i <= width; i++) {
      const a = Math.round(previous.x + i / width * (x - previous.x));
      const b = Math.round(previous.y + i / width * (y - previous.y));
      pixels[b * size + a] = tool === "erase" ? 255 : color;
    }
    previous = { x, y };
    render();
  }
  function finish() { if (previous) { previous = null; save(); } }
  function cat(p) {
    remember();
    const cat = ["kk.....kk", "kwk...kwk", "kwwkkkwwk", "kwwwwwwwk", "kwkwowkwk", "kpwwwwwpk", ".kkkkkkk."];
    const x = Math.max(0, Math.min(119, (p?.x ?? 64) - 4));
    const y = Math.max(0, Math.min(121, (p?.y ?? 64) - 3));
    cat.forEach((row, j) => [...row].forEach((ch, i) => {
      if (ch !== ".") pixels[(y + j) * size + x + i] = { k: 0, w: 1, p: 14, o: 5 }[ch];
    }));
    save(); render(); notify(T("Miau! Strg+Z macht es rückgängig.", "Meow! Ctrl+Z to undo."));
  }
  return { pixels, stroke, finish, cat, undo, get tool() { return tool; }, pen() { selectTool("pen"); } };
}

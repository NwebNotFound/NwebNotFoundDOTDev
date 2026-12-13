/* Browser-only Terminal. Commands operate on fictional files in this window only. */
(function () {
  "use strict";

  const COPY = {
    en: {
      intro: "Type help for commands.", stop: "Stop", path: "Current folder", command: "Command",
      unknown: "Unknown command. Run help for available commands.", usage: "Use",
      missingDir: "Directory not found. Run ls to see available names.",
      missingFile: "File not found. Run ls to see available names.",
      help: "help         List commands\nls           List files and folders\npwd          Show the current folder\ncd <folder>  Open a folder. cd .. = up\ncat <file>   Read a text file\nclear        Clear the transcript\nsysteminfo   Hardware\nexit         Close Terminal",
      readme: "NwebOS • All files are fictional. Type explorer to open the archive. Try cd notes, then ls to see what’s inside.",
      lighthouse: "Field note 01\nThe pixel lighthouse opens at dusk.\nA rainbow-tailed cat just went by. It sounded like “nyan”."
    },
    de: {
      intro: "Gib help für die Befehlsliste ein.", stop: "Stopp", path: "Aktueller Ordner", command: "Befehl",
      unknown: "Unbekannter Befehl. help zeigt die verfügbaren Befehle.", usage: "Beispiel",
      missingDir: "Ordner nicht gefunden. ls zeigt die verfügbaren Namen.",
      missingFile: "Datei nicht gefunden. ls zeigt die verfügbaren Namen.",
      help: "help         Befehle anzeigen\nls           Dateien und Ordner zeigen\npwd          Aktuellen Ordner anzeigen\ncd <ordner>  Ordner öffnen. cd .. = zurück\ncat <datei>  Datei lesen\nclear        Sitzungsverlauf leeren\nsysteminfo   Hardware\nexit         Terminal schließen",
      readme: "NwebOS • Alle Dateien sind erfunden. Mit explorer öffnest du das Archiv. Öffne den Ordner mit cd notes und zeige den Inhalt mit ls.",
      lighthouse: "Notiz 01\nDer Pixel-Leuchtturm öffnet in der Abenddämmerung.\nEine Katze mit Regenbogenschweif kam vorbei. Es klang wie „nyan“."
    }
  };

  const HOME = "~/";
  const NOTES = "~/notes/";
  const FILES = new Map([
    [HOME, new Map([["readme.txt", "readme"], ["cake.txt", "cake"], ["notes/lighthouse.txt", "lighthouse"]])],
    [NOTES, new Map([["lighthouse.txt", "lighthouse"]])]
  ]);
  const USAGE = new Map([
    ["help", "help"], ["ls", "ls"], ["pwd", "pwd"], ["cd", "cd notes"],
    ["cat", "cat readme.txt"], ["clear", "clear"], ["systeminfo", "systeminfo"], ["nyan", "nyan"], ["exit", "exit"], ["boop", "boop"], ["explorer", "explorer"]
  ]);

  function mount(content, ctx) {
    const text = COPY[ctx.lang];
    content.innerHTML = `<div class="terminal">
      <div class="term-output" tabindex="0" role="region" aria-label="Terminal">
        <div class="term-welcome">NwebOS [Version 5.1.2600]<br>${text.intro}</div>
        <div class="term-entries"></div>
        <form class="term-prompt" aria-label="${text.command}">
          <span aria-hidden="true">guest@nweb:<span class="term-path"></span>$</span>
          <input aria-label="${text.command}" autocomplete="off" autocapitalize="off"
            autocorrect="off" spellcheck="false" enterkeyhint="go" maxlength="160">
        </form>
      </div>
      <section class="term-archive" hidden>
        <header><button type="button" data-up>${ctx.lang === "de" ? "Zurück" : "Back"}</button>
          <strong></strong><button type="button" data-leave>${ctx.lang === "de" ? "Beenden" : "Exit"}</button></header>
        <div class="archive-files"></div>
        <p role="status"></p>
      </section>
      <div class="term-show" hidden>
        <div aria-hidden="true"><i></i><b> /\\_/\\<br>( o.o )<br> &gt; ^ &lt;</b></div>
        <button type="button">${text.stop} (Esc)</button>
      </div>
      <div class="term-announcement vh" role="status" aria-atomic="true"></div>
    </div>`;

    const find = (selector) => content.querySelector(selector);
    const input = find("input");
    const path = find(".term-path");
    const output = find(".term-output");
    const entries = find(".term-entries");
    const show = find(".term-show");
    const welcome = find(".term-welcome");
    const announcement = find(".term-announcement");
    const history = [];
    let folder = HOME;
    let historyIndex = 0;
    let draft = "";

    const archive = find(".term-archive");
    const fileList = find(".archive-files");
    const up = find("[data-up]");
    const note = find(".term-archive p");
    const de = ctx.lang === "de";
    const trail = ["yes really", "why are you still searching?", "can you please stop", "there is nothing", "why are you doing this", "please man"];
    let location = "Archive";
    let depth = 0;

    // Fixed labels and callbacks only. Never resolve a path or launch a real file.
    function browse(next, level = 0) {
      location = next;
      depth = level;
      output.inert = true;
      archive.hidden = false;
      up.disabled = next === "Archive";
      find(".term-archive strong").textContent = level ? "Infinite Folder / " + level : next;
      fileList.replaceChildren();
      note.textContent = "";
      function item(label, action, kind = "folder") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "archive-" + kind;
        button.textContent = label;
        button.onclick = action;
        fileList.append(button);
      }
      if (next === "Archive") {
        item("Infinite Folder", () => browse("Infinite Folder", 1));
        item("Steam", () => browse("Steam"));
      } else if (level) {
        item(trail[(level - 1) % trail.length], () => browse(next, level + 1));
      } else if (next === "Steam") {
        for (const game of ["Counter-Strike 2", "Half-Life 3", "Hentai vs Furries"]) {
          item(game, () => browse(game));
        }
      } else if (next === "Counter-Strike 2") {
        item("spinnerbot.exe", (event) => {
          const icon = event.currentTarget;
          icon.classList.remove("spinning");
          void icon.offsetHeight;
          icon.classList.add("spinning");
          note.textContent = de ? "Nur das Symbol dreht sich." : "Only the icon spins.";
        }, "program");
      } else if (next === "Half-Life 3") {
        item("hopeium.txt", () => { note.textContent = de ? "Morgen. Ganz bestimmt." : "Tomorrow. Definitely."; }, "file");
      } else {
        note.textContent = de ? "Hier gibt es wirklich nichts zu sehen." : "There is literally nothing to see here.";
      }
      (fileList.firstElementChild || up).focus({ preventScroll: true });
    }
    up.onclick = () => {
      if (depth > 1) browse(location, depth - 1);
      else browse(depth || location === "Steam" ? "Archive" : "Steam");
    };
    find("[data-leave]").onclick = stopShow;

    function updatePath() {
      path.textContent = folder;
      path.setAttribute("aria-label", text.path + ": " + folder);
    }

    function run(raw) {
      const command = raw.trim();
      const [name, argument, ...extra] = command.split(/\s+/);
      const needsArgument = name === "cd" || name === "cat";
      const issuedFrom = folder;
      let reply;
      let failed = false;

      if (!name) return;
      if (/^(?:sudo\s+)?rm\s+-(?:rf|fr)\s+\/(?:\*)?(?:\s+--no-preserve-root)?$/.test(command)) {
        reply = "fuck you too";
      } else if (!USAGE.has(name)) {
        reply = text.unknown;
        failed = true;
      } else if (needsArgument ? !argument || extra.length > 0 : !!argument) {
        reply = text.usage + ": " + USAGE.get(name);
        failed = true;
      } else {
        switch (name) {
          case "exit": ctx.close(); return;
          case "systeminfo": reply = "NwebOS 5.1.2600\nCPU   Intel 4004\nGPU   NVIDIA GeForce RTX 6090"; break;
          case "boop": reply = "boop!"; break;
          case "explorer": browse("Archive"); reply = "Archive"; break;
          case "nyan":
            reply = "♪ nyan nyan nyan";
            output.inert = true;
            show.hidden = false;
            find(".term-show button").focus({ preventScroll: true });
            break;
          case "help": reply = text.help; break;
          case "ls": reply = folder === HOME ? "readme.txt  notes/  cake.txt" : "lighthouse.txt"; break;
          case "pwd": reply = folder; break;
          case "cd":
            if (argument === ".." || argument === "~" || argument === "~/") folder = HOME;
            else if (folder === HOME && (argument === "notes" || argument === "notes/")) folder = NOTES;
            else failed = true;
            updatePath();
            reply = failed ? text.missingDir : text.path + ": " + folder;
            break;
          case "cat": {
            const file = FILES.get(folder).get(argument);
            failed = !file;
            reply = file === "cake" ? "the cake is a lie." : file ? text[file] : text.missingFile;
            break;
          }
          case "clear":
            entries.replaceChildren();
            welcome.hidden = true;
            announcement.textContent = "";
            return;
        }
      }

      const row = document.createElement("div");
      const echo = document.createElement("p");
      const response = document.createElement("pre");
      echo.className = "term-echo";
      response.className = failed ? "term-error" : "";
      echo.textContent = "guest@nweb:" + issuedFrom + "$" + (raw ? " " + raw : "");
      response.textContent = reply;
      row.append(echo, response);
      if (entries.childElementCount >= 48) entries.firstElementChild.remove();
      entries.append(row);
      output.scrollTop = output.scrollHeight;
      announcement.textContent = reply;
    }

    find("form").addEventListener("submit", (event) => {
      event.preventDefault();
      const raw = input.value;
      if (raw.trim() && raw !== history.at(-1)) {
        history.push(raw);
        if (history.length > 32) history.shift();
      }
      historyIndex = history.length;
      draft = "";
      input.value = "";
      run(raw);
    });
    input.addEventListener("keydown", (event) => {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      if (!history.length || (event.key === "ArrowDown" && historyIndex === history.length)) return;
      event.preventDefault();
      if (historyIndex === history.length) draft = input.value;
      const step = event.key === "ArrowUp" ? -1 : 1;
      historyIndex = Math.max(0, Math.min(history.length, historyIndex + step));
      input.value = historyIndex === history.length ? draft : history[historyIndex];
      input.setSelectionRange(input.value.length, input.value.length);
    });
    function stopShow() {
      archive.hidden = true;
      show.hidden = true;
      output.inert = false;
      input.focus({ preventScroll: true });
    }
    find(".term-show button").onclick = stopShow;
    content.addEventListener("keydown", (event) => {
      if ((!show.hidden || !archive.hidden) && (event.key === "Escape" || (event.ctrlKey && event.key === "c"))) {
        event.preventDefault();
        event.stopPropagation();
        stopShow();
      }
    });
    output.addEventListener("click", () => {
      if (window.getSelection().isCollapsed) input.focus();
    });
    input.addEventListener("focus", () => { output.scrollTop = output.scrollHeight; });
    updatePath();
    if (ctx.keyboardLaunch || (ctx.keyboardLaunch === false && matchMedia("(pointer:fine)").matches)) {
      if (document.activeElement === ctx.window) input.focus({ preventScroll: true });
    }
  }

  window.NwebOS.register("terminal", { mount });
})();

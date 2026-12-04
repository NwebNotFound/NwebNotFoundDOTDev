/* Browser-only Terminal. Commands operate on two fixed, fictional directories. */
(function () {
  "use strict";

  const COPY = {
    en: {
      helpButton: "Help", listButton: "List files", clearButton: "Clear", actions: "Quick commands",
      session: "Session", path: "Current folder", command: "Command", placeholder: "Type a command",
      run: "Run", simulation: "Browser simulation · Fictional files",
      welcome: "Welcome to Terminal", intro: "Try help for commands, or list the sample files.",
      cleared: "Session cleared. Run help for commands.", blank: "Enter a command or choose Help.",
      unknown: "Unknown command. Run help for available commands.", usage: "Use",
      missingDir: "Sample folder not found. Run ls to see available names.",
      missingFile: "Sample file not found. Run ls to see available names.",
      help: "help  ·  List commands\nls    ·  List sample files and folders\npwd   ·  Show the current folder\ncd <folder>  ·  Open a folder. cd .. goes back.\ncat <file>   ·  Read a sample text file\nclear       ·  Clear the transcript",
      readme: "Welcome to the sample files. Try cd notes, then ls to see what’s inside.",
      lighthouse: "Field note 01\nThe pixel lighthouse opens at dusk."
    },
    de: {
      helpButton: "Hilfe", listButton: "Dateien zeigen", clearButton: "Leeren", actions: "Schnellbefehle",
      session: "Sitzung", path: "Aktueller Ordner", command: "Befehl", placeholder: "Befehl eingeben",
      run: "Ausführen", simulation: "Browser-Simulation · Erfundenes Dateisystem",
      welcome: "Willkommen im Terminal", intro: "Mit help findest du Befehle. Mit ls siehst du die Beispieldateien.",
      cleared: "Sitzung geleert. help zeigt die Befehle.", blank: "Gib einen Befehl ein oder wähle Hilfe.",
      unknown: "Unbekannter Befehl. help zeigt die verfügbaren Befehle.", usage: "Beispiel",
      missingDir: "Beispielordner nicht gefunden. ls zeigt die verfügbaren Namen.",
      missingFile: "Beispieldatei nicht gefunden. ls zeigt die verfügbaren Namen.",
      help: "help  ·  Befehle anzeigen\nls    ·  Beispieldateien und Ordner zeigen\npwd   ·  Aktuellen Ordner anzeigen\ncd <ordner>  ·  Ordner öffnen. cd .. führt zurück.\ncat <datei>  ·  Beispieltext lesen\nclear       ·  Sitzungsverlauf leeren",
      readme: "Willkommen bei den Beispieldateien. Öffne den Ordner mit cd notes und zeige den Inhalt mit ls.",
      lighthouse: "Notiz 01\nDer Pixel-Leuchtturm öffnet in der Abenddämmerung."
    }
  };

  const HOME = "~/";
  const NOTES = "~/notes/";
  const FILES = new Map([
    [HOME, new Map([["readme.txt", "readme"], ["notes/lighthouse.txt", "lighthouse"]])],
    [NOTES, new Map([["lighthouse.txt", "lighthouse"]])]
  ]);
  const USAGE = new Map([
    ["help", "help"], ["ls", "ls"], ["pwd", "pwd"], ["cd", "cd notes"],
    ["cat", "cat readme.txt"], ["clear", "clear"]
  ]);

  function mount(content, ctx) {
    const text = COPY[ctx.lang];
    content.innerHTML = `<div class="terminal">
      <div class="term-tools" role="group" aria-label="${text.actions}">
        <button type="button" data-term-run="help">${text.helpButton}</button>
        <button type="button" data-term-run="ls">${text.listButton}</button>
        <button type="button" data-term-run="clear">${text.clearButton}</button>
      </div>
      <div class="term-console">
        <header class="term-head"><b>${text.session}</b><span class="term-path">${HOME}</span></header>
        <div class="term-output" tabindex="0" role="region" aria-label="${text.session}">
          <div class="term-welcome"><strong>${text.welcome}</strong><p>${text.intro}</p></div>
          <p class="term-empty" hidden>${text.cleared}</p>
          <div class="term-entries"></div>
        </div>
        <form class="term-prompt" aria-label="${text.command}">
          <label class="term-field">
            <span aria-hidden="true">$</span>
            <input aria-label="${text.command}" aria-describedby="terminal-simulation" placeholder="${text.placeholder}"
              autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" maxlength="160">
          </label>
          <button type="submit">${text.run}</button>
        </form>
      </div>
      <footer class="term-status" id="terminal-simulation">${text.simulation}</footer>
      <div class="term-announcement" role="status" aria-atomic="true"></div>
    </div>`;

    const find = (selector) => content.querySelector(selector);
    const input = find("input");
    const path = find(".term-path");
    const output = find(".term-output");
    const entries = find(".term-entries");
    const empty = find(".term-empty");
    const welcome = find(".term-welcome");
    const announcement = find(".term-announcement");
    const history = [];
    let folder = HOME;
    let historyIndex = 0;
    let draft = "";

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

      if (!name || !USAGE.has(name)) {
        reply = name ? text.unknown : text.blank;
        failed = true;
      } else if (needsArgument ? !argument || extra.length > 0 : !!argument) {
        reply = text.usage + ": " + USAGE.get(name);
        failed = true;
      } else {
        switch (name) {
          case "help": reply = text.help; break;
          case "ls": reply = folder === HOME ? "readme.txt  notes/" : "lighthouse.txt"; break;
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
            reply = file ? text[file] : text.missingFile;
            break;
          }
          case "clear":
            entries.replaceChildren();
            welcome.hidden = true;
            empty.hidden = false;
            announcement.textContent = text.cleared;
            return;
        }
      }

      welcome.hidden = true;
      empty.hidden = true;
      const row = document.createElement("div");
      const echo = document.createElement("p");
      const response = document.createElement("pre");
      echo.className = "term-echo";
      response.className = failed ? "term-error" : "";
      echo.textContent = issuedFrom + " $" + (raw ? " " + raw : "");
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
    find(".term-tools").addEventListener("click", (event) => {
      const button = event.target.closest("[data-term-run]");
      if (button) {
        button.focus({ preventScroll: true });
        run(button.dataset.termRun);
      }
    });
    updatePath();
    if (ctx.keyboardLaunch && document.activeElement === ctx.window) input.focus({ preventScroll: true });
  }

  window.NwebOS.register("terminal", { mount });
})();

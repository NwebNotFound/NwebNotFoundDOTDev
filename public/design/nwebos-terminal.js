/* Browser-only Terminal. Commands operate on fictional files in this window only. */
(function () {
  "use strict";

  const COPY = {
    en: {
      intro: "Type help for commands.", stop: "Stop", path: "Current folder", command: "Command",
      unknown: "Unknown command. Run help for available commands.", usage: "Use",
      missingDir: "Directory not found. Run ls to see available names.",
      missingFile: "File not found. Run ls to see available names.",
      help: `help         List commands
ls [-a]      Files (-a for all)
pwd          Current folder
cd <folder>  Enter a folder
cd ..        Go up a level
cat <file>   Read a file
explorer     Open the archive
systeminfo   Virtual hardware
history      Recent commands
clear        Clear the screen
exit         Close Terminal

Try cat readme.txt or cd notes
↑ ↓ History   Tab Complete`,
      flight: "Flight log 67\nI asked desktop Search for a barrel roll. Lowercase, no space. It worked.\nTyping just the flight number made the landing a little bumpy.",
      readme: "NwebOS • All files are fictional. Try cd notes, then ls to see what’s inside. Type explorer to open the archive.",
      lighthouse: "Field note 01\nThe pixel lighthouse opens at dusk.\nA rainbow-tailed cat just went by. It sounded like “nyan”.\nFound a radio dial in the notes. Try ls -a.",
      cat: " /\\_/\\\n( -.- )   Sleeping. Please do not boop.",
      dial: "Receiver log • 104.7 MHz\nSomeone’s broadcasting from the lighthouse. Try tune 104.7.",
      static: "kshhhhhh… No signal. The lighthouse keeper left a note.",
      station: "Radio 404 • 104.7 MHz  ▮▮▮▮▮\nBroadcasting live from inside the recycle bin.\nUp next — four minutes of the noise your fridge makes at 3 a.m.",
      play: "For the station jingle, type tune 104.7 play.",
      muted: "Sound is off. The DJ is playing air guitar.",
      proof: `P vs NP, or WHERE IS THAT ONE KICK DRUM
Draft 67. Please stop printing this.

01:03  I need the kick from Tuesday. If you play it to me,
I can tell you in half a second whether it is the right
kick. Finding it has so far taken three hours.

01:11  I have decided this is a maths problem. If I can
check an answer quickly, can I also find one quickly?
The department of computer science has declined to
accept my sample folder as a formal definition of NP.

01:24  My first algorithm was to look in a folder named
KICKS. Inside it I found a folder called GOOD KICKS,
inside that a folder called ACTUALLY GOOD KICKS, and
inside that a photo of a parking meter.

01:39  Second algorithm. Ask the person who made the
track. That person is me. I have left myself a note.
It reads “the other one”.

02:06  Made tea. I can verify that the kettle has boiled
in constant time by touching it. I have found a flaw
in the verification step.

02:41  I wrote a program to sort every file by how much
it sounds like Tuesday. All 8,416 files tied for first.
This includes the parking meter.

03:10  New idea. Assume I have already found the kick.
The rest of the proof fits on a napkin. Peer review
has circled the first sentence eleven times.

03:32  The cat has walked across the keyboard and played
exactly the right kick. The cat refuses to publish the
source code. I am now trying to reproduce the cat.

04:07  Found it. It was a door closing in the next room.

04:08  P vs NP remains open. The door does not.`
    },
    de: {
      intro: "Gib help für die Befehlsliste ein.", stop: "Stopp", path: "Aktueller Ordner", command: "Befehl",
      unknown: "Unbekannter Befehl. help zeigt die verfügbaren Befehle.", usage: "Beispiel",
      missingDir: "Ordner nicht gefunden. ls zeigt die verfügbaren Namen.",
      missingFile: "Datei nicht gefunden. ls zeigt die verfügbaren Namen.",
      help: `help         Befehle
ls [-a]      Dateien (-a alle)
pwd          Aktueller Ordner
cd <ordner>  Ordner öffnen
cd ..        Ordner zurück
cat <datei>  Datei lesen
explorer     Archiv öffnen
systeminfo   Hardware anzeigen
history      Letzte Befehle
clear        Anzeige leeren
exit         Terminal schließen

Tipp  cat readme.txt, cd notes
↑ ↓ Verlauf   Tab Ergänzen`,
      flight: "Flugbuch 67\nDie Desktop-Suche kann eine Fassrolle. Auf Englisch eingeben, klein und ohne Leerzeichen.\nDie Flugnummer allein sorgt für eine holprige Landung.",
      readme: "NwebOS • Alle Dateien sind erfunden. Öffne den Ordner mit cd notes und zeige den Inhalt mit ls. Mit explorer öffnest du das Archiv.",
      lighthouse: "Notiz 01\nDer Pixel-Leuchtturm öffnet in der Abenddämmerung.\nEine Katze mit Regenbogenschweif kam vorbei. Es klang wie „nyan“.\nIn den Notizen steckt ein Frequenzregler. Versuch mal ls -a.",
      cat: " /\\_/\\\n( -.- )   Schläft. Bitte kein boop.",
      dial: "Empfangsprotokoll • 104.7 MHz\nJemand sendet vom Leuchtturm. Versuch mal tune 104.7.",
      static: "Kschhhhhh… Kein Empfang. Der Leuchtturmwärter hat etwas notiert.",
      station: "Radio 404 • 104.7 MHz  ▮▮▮▮▮\nWir senden live aus dem Papierkorb.\nGleich vier Minuten lang das Geräusch deines Kühlschranks um drei Uhr früh.",
      play: "Für den Jingle gib tune 104.7 play ein.",
      muted: "Der Ton ist aus. Der DJ spielt Luftgitarre.",
      proof: `P vs. NP oder WO IST DIESE EINE KICK
Entwurf 67. Bitte nicht mehr ausdrucken.

01:03  Ich suche die Kick vom Dienstag. Spielst du sie
mir vor, weiß ich nach einer halben Sekunde, ob es die
richtige ist. Ich suche seit drei Stunden.

01:11  Ich habe beschlossen, dass das ein mathematisches
Problem ist. Wenn ich eine Lösung schnell prüfen kann,
kann ich sie dann auch schnell finden? Die Informatik
weigert sich, meinen Sample-Ordner als formale Definition
von NP anzuerkennen.

01:24  Mein erster Algorithmus war ein Blick in den
Ordner KICKS. Darin lag der Ordner GUTE KICKS. Darin
der Ordner WIRKLICH GUTE KICKS. Darin ein Foto von
einer Parkuhr.

01:39  Zweiter Algorithmus. Die Person fragen, die den
Track gemacht hat. Diese Person bin ich. Ich habe mir
einen Zettel hinterlassen. Darauf steht „die andere“.

02:06  Tee gekocht. Ob der Wasserkocher heiß ist, kann
ich durch Anfassen in konstanter Zeit prüfen. Ich habe
einen Fehler im Prüfverfahren gefunden.

02:41  Ich habe alle Dateien danach sortieren lassen,
wie sehr sie nach Dienstag klingen. Alle 8.416 Dateien
teilen sich den ersten Platz. Auch die Parkuhr.

03:10  Neue Idee. Angenommen, ich hätte die Kick schon
gefunden. Der Rest des Beweises passt auf eine Serviette.
Der Gutachter hat den ersten Satz elfmal eingekreist.

03:32  Die Katze ist über die Tastatur gelaufen und hat
genau die richtige Kick gespielt. Die Katze weigert sich,
den Quellcode zu veröffentlichen. Ich versuche jetzt,
die Katze zu reproduzieren.

04:07  Gefunden. Es war die Tür im Nebenzimmer.

04:08  Die Frage P vs. NP ist weiter offen. Die Tür zu.`
    }
  };

  const HOME = "~/";
  const NOTES = "~/notes/";
  const FILES = new Map([
    ["readme.txt", "readme"], ["notes/lighthouse.txt", "lighthouse"], ["cake.txt", "cake"],
    ["notes/p-vs-np.txt", "proof"], ["notes/flight.txt", "flight"], [".cat", "cat"], ["notes/.dial", "dial"]
  ]);
  const USAGE = new Map([
    ["help", "help"], ["ls", "ls -a"], ["pwd", "pwd"], ["cd", "cd notes"],
    ["cat", "cat readme.txt"], ["clear", "clear"], ["systeminfo", "systeminfo"],
    ["history", "history"], ["whoami", "whoami"], ["echo", "echo hello"],
    ["explorer", "explorer"], ["exit", "exit"]
  ]);
  const HIDDEN = new Map([["nyan", "nyan"], ["boop", "boop"], ["tune", "tune 104.7"]]);
  const ALIASES = new Map([["dir", "ls"], ["type", "cat"], ["cls", "clear"], ["ver", "systeminfo"]]);
  const FILE_BADGES = new Map([["cake", "cake"], ["proof", "proof"]]);

  function list(folder, hidden) {
    const names = new Set();
    for (const file of FILES.keys()) {
      if (!(HOME + file).startsWith(folder)) continue;
      const name = (HOME + file).slice(folder.length);
      if (!hidden && name.startsWith(".")) continue;
      names.add(name.includes("/") ? name.split("/")[0] + "/" : name);
    }
    return [...names];
  }

  // Resolve only the two pretend folders above. The result is a key into FILES.
  function relative(folder, path) {
    if (path.startsWith("~/")) return path.slice(2);
    if (path.startsWith("/")) return path.slice(1);
    if (path.startsWith("../")) return path.slice(3);
    return folder.slice(2) + path.replace(/^\.\//, "");
  }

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
    let boops = 0;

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
        // WebKit can leave focus on the document after a tap. Keep Escape
        // inside the archive so it returns to the prompt instead of closing Terminal.
        button.onclick = (event) => {
          button.focus({ preventScroll: true });
          action(event);
        };
        fileList.append(button);
      }
      if (next === "Archive") {
        item("Infinite Folder", () => browse("Infinite Folder", 1));
        item("Steam", () => browse("Steam"));
      } else if (level) {
        if (level === trail.length) NwebOS.unlock?.("rabbit");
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
        item("hopeium.txt", () => { NwebOS.unlock?.("hope"); note.textContent = de ? "Morgen. Ganz bestimmt." : "Tomorrow. Definitely."; }, "file");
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
      const [verb, argument, ...extra] = command.split(/\s+/);
      const name = ALIASES.get(verb) || verb;
      const validArgs = name === "echo" || (name === "tune"
        ? argument && (!extra.length || (extra.length === 1 && extra[0] === "play"))
        : name === "cat" || name === "cd" ? argument && !extra.length
        : name === "ls" ? (!argument || argument === "-a") && !extra.length
        : !argument);
      const issuedFrom = folder;
      let reply;
      let failed = false;

      if (!name) return;
      if (/^(?:sudo\s+)?rm\s+-(?:rf|fr)\s+\/(?:\*)?(?:\s+--no-preserve-root)?$/.test(command)) {
        reply = "fuck you too";
      } else if (!USAGE.has(name) && !HIDDEN.has(name)) {
        reply = text.unknown;
        failed = true;
      } else if (!validArgs) {
        reply = text.usage + ": " + (USAGE.get(name) || HIDDEN.get(name));
        failed = true;
      } else {
        switch (name) {
          case "exit": ctx.close(); return;
          case "systeminfo":
            reply = `NwebOS 5.1.2600  [${de ? "virtuell" : "virtual"}]
CPU    Intel 4004
GPU    NVIDIA GeForce RTX 6090
RAM    2 TB
Disk   67 TB
Boot   1 × 3.5" floppy`;
            break;
          case "history": reply = history.map((line, i) => String(i + 1).padStart(2) + "  " + line).join("\n"); break;
          case "whoami": reply = "guest"; break;
          case "echo": reply = command.slice(4).trimStart(); break;
          case "boop":
            reply = ["boop!", "boop!\n /\\_/\\\n( o.o )", "mrrp!\n /\\_/\\\n( ^.^ )"][boops++ % 3];
            break;
          case "tune":
            if (argument !== "104.7" && argument !== "104,7") { reply = text.static; break; }
            reply = text.station;
            if (extra[0] !== "play") reply += "\n" + text.play;
            else if (!NwebOS.prefs().sound) reply += "\n" + text.muted;
            else {
              reply += "\n♪ ♫ ♪";
              [392, 523, 659, 587, 784].forEach((hz, index) => ctx.sound.tone(hz, index * .12, .17, "triangle", .035));
            }
            NwebOS.unlock?.("signal");
            break;
          case "explorer": browse("Archive"); reply = "Archive"; break;
          case "nyan":
            NwebOS.unlock?.("rainbow");
            reply = "♪ nyan nyan nyan";
            output.inert = true;
            show.hidden = false;
            find(".term-show button").focus({ preventScroll: true });
            break;
          case "help": reply = text.help; NwebOS.unlock?.("manual"); break;
          case "ls": reply = list(folder, argument === "-a").join("  "); break;
          case "pwd": reply = folder; break;
          case "cd":
            if (["..", "../", "~", "~/", "/"].includes(argument)) folder = HOME;
            else if (relative(folder, argument).replace(/\/$/, "") === "notes") folder = NOTES;
            else if (argument !== "." && argument !== "./") failed = true;
            updatePath();
            reply = failed ? text.missingDir : text.path + ": " + folder;
            break;
          case "cat": {
            const file = FILES.get(relative(folder, argument));
            if (FILE_BADGES.has(file)) NwebOS.unlock?.(FILE_BADGES.get(file));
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
      // Long reads start at line one. Keep ordinary replies and the prompt together.
      if (row.offsetHeight > output.clientHeight) output.scrollTop += row.getBoundingClientRect().top - output.getBoundingClientRect().top - 6;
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
      if (event.key === "Tab") {
        // Never capture Tab on an empty line or when no further completion is possible.
        const match = input.value.match(/^(?:(cat|cd|type) +)?([^\s]*)$/);
        if (!match || !input.value || input.selectionStart !== input.value.length) return;
        const [, verb, part] = match;
        const choices = !verb ? [...USAGE.keys()] : list(folder, part.startsWith("."));
        const hits = choices.filter(name => name.startsWith(part) && (verb !== "cd" || name.endsWith("/")));
        if (hits.length !== 1 || hits[0] === part) return;
        event.preventDefault();
        input.value = (verb ? verb + " " : "") + hits[0];
        return;
      }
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

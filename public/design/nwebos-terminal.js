/* Browser-only Terminal. Commands operate on fictional files in this window only. */
(function () {
  "use strict";

  const COPY = {
    en: {
      tape: "04:07 · Nils left the recorder on. Three tracks survived.\nThe door is in the Recycle Bin. The cat has the bass. The melody is somewhere between 88 and 108 MHz.\nTry rewind, defrag or fm.",
      recovered: "Side B · Type rewind to load the tape.",
      repair: "Recovering the door kick from Tuesday’s tape.",
      dialOpen: "FM 88–108 MHz",
      intro: "Type help for commands.", stop: "Stop", path: "Current folder", command: "Command",
      ready: "Local shell", count: "Commands", root: "Archive", items: "items", item: "item",
      folder: "Folder", file: "Text file", program: "Program", drive: "Floppy (A:)",
      unknown: "Unknown command. Run help for available commands.", usage: "Use",
      missingDir: "Directory not found. Run ls to see available names.",
      missingFile: "File not found. Run ls to see available names.",
      manual: `NWEBOS(1)       Desk reference       NWEBOS(1)

NAME
  NwebOS · a desktop that fits in a browser

KEYS
  Alt+W    Switch to the next open window
  Esc      Close the top menu or window
  ↑ ↓      Recall a Terminal command
  Tab      Complete a unique name
  Ctrl+C   Stop the cat or leave the archive

DIAGNOSTICS
  cat ~/notes/error.log
  Please keep the cat off the tape deck.`,
      errors: `02:18  Recycle Bin full. Deleted warning.
02:18  Recycle Bin full.
03:32  Cat stepped on the kick drum. Kept take.
04:07  Tape wound all the way to the end.
04:08  Looking for a pencil to rewind it.`,
      help: `help         List commands
man nwebos   Desktop manual
ls [-a]      Files (-a for all)
pwd          Current folder
cd <folder>  Enter a folder
cd ..        Go up a level
cat <file>   Read a file
explorer     Open the archive
systeminfo   Virtual hardware
history      Recent commands
whoami       Current user
echo <text>  Print text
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
      tape: "04:07 · Nils hat die Aufnahme laufen lassen. Drei Spuren sind übrig.\nDie Tür liegt im Papierkorb. Die Katze hat den Bass. Die Melodie liegt irgendwo zwischen 88 und 108 MHz.\nProbiere rewind, defrag oder fm.",
      recovered: "Seite B · Gib rewind ein, um das Band zu laden.",
      repair: "Die Tür-Kick vom Dienstag wird wiederhergestellt.",
      dialOpen: "UKW 88–108 MHz",
      intro: "Gib help für die Befehlsliste ein.", stop: "Stopp", path: "Aktueller Ordner", command: "Befehl",
      ready: "Lokale Shell", count: "Befehle", root: "Archiv", items: "Objekte", item: "Objekt",
      folder: "Ordner", file: "Textdatei", program: "Programm", drive: "Diskette (A:)",
      unknown: "Unbekannter Befehl. help zeigt die verfügbaren Befehle.", usage: "Beispiel",
      missingDir: "Ordner nicht gefunden. ls zeigt die verfügbaren Namen.",
      missingFile: "Datei nicht gefunden. ls zeigt die verfügbaren Namen.",
      manual: `NWEBOS(1)       Handbuch       NWEBOS(1)

NAME
  NwebOS · ein Schreibtisch im Browser

TASTEN
  Alt+W    Zum nächsten offenen Fenster
  Esc      Menü oder Fenster schließen
  ↑ ↓      Letzte Befehle durchgehen
  Tab      Eindeutigen Namen ergänzen
  Strg+C   Katze stoppen oder Archiv verlassen

DIAGNOSE
  cat ~/notes/error.log
  Bitte die Katze vom Kassettendeck nehmen.`,
      errors: `02:18  Papierkorb voll. Warnung gelöscht.
02:18  Papierkorb voll.
03:32  Katze auf die Kick getreten. Take behalten.
04:07  Kassette am Ende angekommen.
04:08  Suche Bleistift zum Zurückspulen (rewind).`,
      help: `help         Befehle
man nwebos   Handbuch
ls [-a]      Dateien (-a alle)
pwd          Aktueller Ordner
cd <ordner>  Ordner öffnen
cd ..        Ordner zurück
cat <datei>  Datei lesen
explorer     Archiv öffnen
systeminfo   Hardware anzeigen
history      Letzte Befehle
whoami       Benutzername
echo <text>  Text ausgeben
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

  const version = new URL(document.currentScript.src).search;
  const BACKUP = "~/.backup/";
  const volumeCommands = ["ls", "cd", "pwd", "cat", "find", "grep", "stat", "file", "strings", "diff", "base64", "open", "explorer"];
  const HOME = "~/";
  const NOTES = "~/notes/";
  const FILES = new Map([
    ["readme.txt", "readme"], ["notes/lighthouse.txt", "lighthouse"], ["cake.txt", "cake"],
    ["notes/p-vs-np.txt", "proof"], ["notes/flight.txt", "flight"], ["notes/error.log", "errors"],
    [".cat", "cat"], ["notes/.dial", "dial"], ["notes/.tuesday", "tape"]
  ]);
  const USAGE = new Map([
    ["help", "help"], ["man", "man nwebos"], ["ls", "ls -a"], ["pwd", "pwd"], ["cd", "cd notes"],
    ["cat", "cat readme.txt"], ["clear", "clear"], ["systeminfo", "systeminfo"],
    ["history", "history"], ["whoami", "whoami"], ["echo", "echo hello"],
    ["explorer", "explorer"], ["exit", "exit"]
  ]);
  const HIDDEN = new Map([["nyan", "nyan"], ["boop", "boop"], ["tune", "tune 104.7"], ["rewind","rewind"], ["defrag","defrag"], ["fm","fm"]]);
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
    if (folder === HOME && hidden) names.add(".backup/");
    return [...names];
  }

  // Resolve only the two pretend folders above. The result is a key into FILES.
  function relative(folder, path) {
    if (path.startsWith("~/")) return path.slice(2);
    if (path.startsWith("/")) return path.slice(1);
    if (path.startsWith("../")) return path.slice(3);
    return folder.slice(2) + path.replace(/^\.\//, "");
  }

  // Local pixel icons only. Even opening a pretend executable never loads an asset.
  const PIXELS = {
    cat: '<path fill="#9ad6ff" d="M1 2h3v2h2v1h4V4h2V2h3v11H1z"/><path fill="#2b435e" d="M2 4h1v1h2v1h6V5h2V4h1v8H2z"/><path fill="#fff" d="M4 8h2v2H4zM10 8h2v2h-2z"/><path fill="#ffbc86" d="M7 10h2v1H7zM2 10h2v1H2zM12 10h2v1h-2z"/>',
    drive: '<path fill="#101c37" d="M1 1h12v1h2v13H1z"/><path fill="#3162bd" d="M2 2h11v1h1v11H2z"/><path fill="#c6d6ef" d="M4 2h7v5H4z"/><path fill="#102c61" d="M5 2h2v4H5z"/><path fill="#fff" d="M4 9h8v5H4z"/><path fill="#f17458" d="M4 9h8v2H4z"/>',
    folder: '<path fill="#8d5508" d="M0 2h7v1h1v1h7v2h1v8H0z"/><path fill="#eaa136" d="M1 3h5v1h1v1h7v2H1z"/><path fill="#fff7c0" d="M1 6h14v7H1z"/><path fill="#ffcf4d" d="M1 7h14v6H1z"/><path fill="#ffde7a" d="M2 7h13v3H2z"/><path fill="#e6a034" d="M1 12h14v1H1z"/>',
    file: '<path fill="#364972" d="M2 0h8v1h1v1h1v1h1v1h1v12H2z"/><path fill="#fff" d="M3 1h6v4h4v10H3z"/><path fill="#84a7d6" d="M4 7h8v1H4zM4 9h8v1H4zM4 11h6v1H4zM10 2h1v1h1v1h-2z"/>',
    program: '<path fill="#17336b" d="M0 1h16v14H0z"/><path fill="#4482ed" d="M1 2h14v12H1z"/><path fill="#fff" d="M1 5h14v9H1zM11 3h1v1h-1zM13 3h1v1h-1z"/><path fill="#189959" d="M5 6h2v1h2v1h2v3H9v1H7v1H5z"/>',
    up: '<path fill="#23661f" d="M1 7h2V5h2V3h2V1h2v2h2v2h2v2h2v2h-5v6H6V9H1z"/><path fill="#50ab32" d="M3 7h1V6h2V4h1V3h2v1h1v2h2v1h1v1H9v6H7V8H3z"/><path fill="#e3ffb5" d="M7 4h1v3H7z"/>'
  };
  function icon(name) {
    return `<svg class="term-ic" aria-hidden="true" viewBox="0 0 16 16" shape-rendering="crispEdges">${PIXELS[name]}</svg>`;
  }

  // Color fixed columns only. Command input and replies always enter the DOM as text.
  function writeReply(node, name, reply) {
    if (name !== "help" && name !== "systeminfo") { node.textContent = reply; return; }
    let table = true;
    reply.split("\n").forEach((line, i) => {
      if (i) node.append("\n");
      if (!line) table = false;
      const match = table && line.match(/^(.+?) {2,}/);
      if (!match || (name === "systeminfo" && !i)) {
        node.append(line);
        return;
      }
      const label = document.createElement("span");
      label.className = "term-label";
      label.textContent = match[1];
      node.append(label, line.slice(match[1].length));
    });
  }

  function mount(content, ctx) {
    const text = COPY[ctx.lang];
    const de = ctx.lang === "de";
    content.innerHTML = `<div class="terminal">
      <div class="term-output" tabindex="0" role="region" aria-label="Terminal">
        <div class="term-welcome">${icon("cat")}<span><b>NwebOS</b> [Version 5.1.2600]<br>${text.intro}</span></div>
        <div class="term-entries"></div>
        <form class="term-prompt" aria-label="${text.command}">
          <span aria-hidden="true">guest@nweb:<span class="term-path"></span>$</span>
          <input aria-label="${text.command}" autocomplete="off" autocapitalize="off"
            autocorrect="off" spellcheck="false" enterkeyhint="go" maxlength="160">
        </form>
      </div>
      <div class="term-status">
        <span>${icon("drive")} ${text.ready}</span>
        <span data-shell-path></span>
        <span>${text.count} <b data-issued>0</b></span>
      </div>
      <section class="term-archive" hidden aria-label="${text.root}">
        <header><button type="button" data-up>${icon("up")}${de ? "Zurück" : "Back"}</button>
          <div class="archive-address">${icon("folder")}<strong></strong></div>
          <button type="button" data-leave>${de ? "Beenden" : "Exit"}</button></header>
        <div class="archive-main">
          <aside><div>${icon("drive")} ${text.drive}</div><span class="archive-tree"></span></aside>
          <div class="archive-body">
            <div class="archive-columns" aria-hidden="true"><span>Name</span><span>${de ? "Typ" : "Type"}</span></div>
            <div class="archive-files"></div>
            <p role="status"></p>
          </div>
        </div>
        <div class="term-status">
          <span data-files></span>
          <span class="archive-hint">${de ? "↑ ↓ Auswählen · Eingabe Öffnen · Esc Beenden" : "↑ ↓ Select · Enter Open · Esc Exit"}</span>
        </div>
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
    let shell;
    const lifetime = new AbortController();
    content.terminalLifetime = lifetime;

    function explore(path) {
      const win = ctx.launch("volume");
      if (path) {
        win.dataset.volumePath = path;
        win.dispatchEvent(new Event("volume-path"));
      }
    }

    async function connect() {
      const [fs, cli] = await Promise.all([
        import("/design/volume/drive.js" + version), import("/design/volume/shell.js" + version)
      ]);
      const drive = await fs.volume();
      if (lifetime.signal.aborted) return;
      shell = cli.shell(fs, drive, explore);
      drive.addEventListener("reset", () => {
        folder = HOME;
        updatePath();
        entries.replaceChildren();
        announcement.textContent = "";
        history.length = historyIndex = 0;
      }, { signal: lifetime.signal });
    }
    let historyIndex = 0;
    let draft = "";

    const archive = find(".term-archive");
    const fileList = find(".archive-files");
    const up = find("[data-up]");
    const note = find(".term-archive p");
    let issued = 0;
    const trail = ["yes really", "why are you still searching?", "can you please stop", "there is nothing", "why are you doing this", "please man"];
    let location = "Archive";
    let depth = 0;
    let boops = 0;

    // Fixed labels and callbacks only. Never resolve a path or launch a real file.
    function lineage(next, level) {
      // Cap the tree at three rows even if somebody opens 2,000 nested folders.
      if (level) return [text.root, "Infinite Folder", level > 1 ? "… / " + level : null].filter(Boolean);
      return next === "Archive" ? [text.root] : next === "Steam" ? [text.root, next] : [text.root, "Steam", next];
    }
    function browse(next, level = 0, selected) {
      location = next;
      depth = level;
      output.inert = true;
      archive.hidden = false;
      up.hidden = next === "Archive";
      const tree = find(".archive-tree");
      tree.replaceChildren();
      const names = lineage(next, level);
      names.forEach((name, i) => {
        const last = i === names.length - 1;
        const entry = document.createElement(last ? "span" : "button");
        if (!last) {
          entry.type = "button";
          entry.onclick = () => i === 0 ? browse("Archive", 0, level ? "Infinite Folder" : "Steam") : browse(names[1], level ? 1 : 0, next);
        }
        entry.innerHTML = icon("folder");
        entry.append(name);
        tree.append(entry);
      });
      const address = find(".term-archive strong");
      address.textContent = level ? "Infinite Folder / " + level : names.at(-1);
      address.title = "A:\\" + names.join("\\");
      fileList.replaceChildren();
      note.textContent = "";
      function item(label, action, kind = "folder") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "archive-" + kind;
        button.dataset.name = label;
        button.innerHTML = icon(kind);
        const title = document.createElement("span");
        const detail = document.createElement("small");
        title.textContent = label;
        detail.textContent = kind === "drive" ? (de ? "Abbild" : "Disk image") : text[kind];
        button.append(title, detail);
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
        item(de ? "Sicherung (E:)" : "Backup (E:)", () => explore(), "drive");
        if (window.NwebSecret) {
          item("TUESDAY.EXE", event=>NwebSecret.open("deck",event.currentTarget),"program");
          item("DEFRAG.EXE", event=>NwebSecret.open("repair",event.currentTarget),"program");
        }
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
      const count = fileList.childElementCount;
      find("[data-files]").textContent = count + " " + (count === 1 ? text.item : text.items);
      const target = Array.from(fileList.children).find(button => button.dataset.name === selected);
      fileList.scrollTop = 0;
      (target || fileList.firstElementChild || up).focus({ preventScroll: true });
      if (target) target.scrollIntoView({ block: "nearest" });
    }
    up.onclick = () => {
      if (depth > 1) browse(location, depth - 1);
      else browse(depth || location === "Steam" ? "Archive" : "Steam", 0, location);
    };
    archive.addEventListener("keydown", (event) => {
      const { key } = event;
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (key === "Backspace" || (event.altKey && key === "ArrowLeft")) {
        event.preventDefault();
        if (!up.hidden) up.click();
        return;
      }
      if (event.altKey || !fileList.contains(event.target)) return;
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
      event.preventDefault();
      const index = Array.prototype.indexOf.call(fileList.children, event.target);
      const last = fileList.childElementCount - 1;
      const next = key === "Home" ? 0 : key === "End" ? last : index + (key === "ArrowDown" ? 1 : -1);
      fileList.children[Math.max(0, Math.min(last, next))].focus();
    });
    find("[data-leave]").onclick = stopShow;

    function updatePath() {
      path.textContent = folder.startsWith(BACKUP) ? "E:" + folder.slice(BACKUP.length - 1) : folder;
      path.classList.toggle("mounted", folder.startsWith(BACKUP));
      path.title = folder;
      find("[data-shell-path]").textContent = folder;
      path.setAttribute("aria-label", text.path + ": " + folder);
    }

    async function run(raw) {
      const command = raw.trim();
      const [verb, argument, ...extra] = command.split(/\s+/);
      const name = ALIASES.get(verb) || verb;
      const validArgs = name === "echo" || (name === "man" ? argument === "nwebos" && !extra.length
        : name === "tune"
        ? argument && (!extra.length || (extra.length === 1 && extra[0] === "play"))
        : name === "cat" || name === "cd" ? argument && !extra.length
        : name === "ls" ? (!argument || ["-a", "-la", "-al"].includes(argument)) && !extra.length
        : !argument);
      const issuedFrom = folder;
      const mounted = folder.startsWith(BACKUP);
      const homePath = argument?.startsWith("~/") && !argument.startsWith(BACKUP) && argument !== "~/.backup";
      const inVolume = mounted ? !homePath : /(?:^|\s)(?:~\/|\/)?\.backup(?:\/|\s|$)/.test(command);
      let reply;
      let failed = false, sideB = false;

      if (!name) return;
      find("[data-issued]").textContent = String(++issued);
      if (/^(?:sudo\s+)?rm\s+-(?:rf|fr)\s+\/(?:\*)?(?:\s+--no-preserve-root)?$/.test(command)) {
        reply = "fuck you too";
      } else if (inVolume && (volumeCommands.includes(name) || (name === "echo" && command.includes("|")))) {
        try {
          if (!shell) {
            input.readOnly = true;
            await connect();
          }
          if (lifetime.signal.aborted) return;
          ({ reply, folder } = shell.execute(folder, command));
          updatePath();
        } catch (error) {
          failed = true;
          reply = shell ? error.message : (de ? "Laufwerk nicht bereit" : "Drive not ready");
        } finally { input.readOnly = false; }
      } else if (!USAGE.has(name) && !HIDDEN.has(name)) {
        reply = text.unknown;
        failed = true;
      } else if (!validArgs) {
        reply = text.usage + ": " + (USAGE.get(name) || HIDDEN.get(name));
        failed = true;
      } else {
        switch (name) {
          case "exit": ctx.close(); return;
          case "rewind":
          case "defrag":
          case "fm": {
            const mode=name==="rewind"?"deck":name==="fm"?"dial":"repair";
            reply=mode==="deck"?text.tape:mode==="dial"?text.dialOpen:text.repair;
            window.NwebSecret?.open(mode,input);
            break;
          }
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
            window.NwebSecret?.foundBass();
            sideB=true;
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
            window.NwebSecret?.foundRadio();
            sideB=true;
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
          case "man":
          case "help":
            reply = name === "man" ? text.manual : text.help;
            if (name === "help" && mounted) reply = shell.help(de);
            NwebOS.unlock?.("manual");
            break;
          case "ls": reply = list(folder, argument?.includes("a")).join("  "); break;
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
            if (file==="tape" || file==="proof") sideB=true;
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
      const source = document.createElement("span");
      source.textContent = issuedFrom;
      echo.append("guest@nweb:", source, "$ ", document.createElement("span"));
      echo.lastChild.textContent = raw;
      if (sideB && window.NwebSecret) reply+="\n"+text.recovered;
      writeReply(response, failed ? "" : name, reply);
      row.append(echo, response);
      if (sideB && window.NwebSecret) {
        const opener=document.createElement("button");
        opener.type="button";
        opener.className="b-load";
        opener.innerHTML=icon("drive");
        opener.append(de?"Studio B öffnen":"Open Studio B");
        opener.onclick=event=>{
          event.stopPropagation();
          NwebSecret.open("deck",input);
        };
        row.append(opener);
      }
      if (entries.childElementCount >= 48) entries.firstElementChild.remove();
      entries.append(row);
      output.scrollTop = output.scrollHeight;
      // Long reads start at line one. Keep ordinary replies and the prompt together.
      if (row.offsetHeight > output.clientHeight) output.scrollTop += row.getBoundingClientRect().top - output.getBoundingClientRect().top - 6;
      announcement.textContent = reply;
    }

    find("form").addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.readOnly) return;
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
      // Bring the prompt back after a long file without stealing scroll while reading.
      if (event.key.length === 1 || ["ArrowUp", "ArrowDown", "Backspace"].includes(event.key)) output.scrollTop = output.scrollHeight;
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === "Tab") {
        // Never capture Tab on an empty line or when no further completion is possible.
        const match = input.value.match(/^(?:(cat|cd|type|man|ls|open|stat|file|strings|base64|find) +)?([^\s]*)$/);
        if (!match || !input.value || input.selectionStart !== input.value.length) return;
        const [, verb, part] = match;
        const mounted = folder.startsWith(BACKUP);
        const choices = !verb ? [...new Set([...USAGE.keys(), ...(mounted ? volumeCommands : [])])]
          : verb === "man" ? ["nwebos"] : mounted ? shell.complete(folder, part, verb === "cd")
          : list(folder, part.startsWith("."));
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
      output.scrollTop = output.scrollHeight;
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

  window.NwebOS.register("terminal", { mount, unmount(content) { content.terminalLifetime?.abort(); } });
})();

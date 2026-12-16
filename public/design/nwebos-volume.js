/* One shell window, three readers. All addresses below belong to the virtual drive. */
(function () {
  "use strict";
  const version = new URL(document.currentScript.src).search;
  const assets = "/design/volume/";
  const sessions = new WeakMap();
  const icons = {
    folder: '<path fill="#985311" d="M0 2h7v2h8v3h1v7H0z"/><path fill="#edac42" d="M1 3h5v2h8v2H1z"/><path fill="#fff5c3" d="M1 6h14v7H1z"/><path fill="#ffca49" d="M1 8h14v5H1z"/>',
    text: '<path fill="#384669" d="M2 0h8v2h2v2h2v12H2z"/><path fill="white" d="M3 1h6v5h4v9H3z"/><path fill="#6390c1" d="M4 7h8v1H4zM4 9h8v1H4zM4 11h6v1H4z"/>',
    mail: '<path fill="#253c6e" d="M0 2h16v12H0z"/><path fill="#f3f6ff" d="M1 3h14v10H1z"/><path fill="#83acdd" d="M1 4h2v2h2v2h6V6h2V4h2v3h-2v2h-2v1H5V9H3V7H1z"/>',
    chat: '<path fill="#164c52" d="M1 2h14v10H8l-4 4v-4H1z"/><path fill="#6ccc82" d="M2 3h12v8H7l-2 2v-2H2z"/><path fill="white" d="M4 5h8v1H4zM4 8h6v1H4z"/>',
    audio: '<path fill="#385273" d="M1 6h4l5-4v12l-5-4H1z"/><path fill="#78acea" d="M2 7h4l3-3v8L6 9H2z"/><path stroke="#5078ba" fill="none" d="M11 5q3 3 0 6m2-8q5 5 0 10"/>',
    image: '<path fill="#3c5279" d="M0 1h16v14H0z"/><path fill="#a5daff" d="M1 2h14v12H1z"/><path fill="#ffc632" d="M3 3h4v4H3z"/><path fill="#438444" d="M1 13l4-5 2 2 4-6 4 5v5H1z"/>',
    locked: '<path stroke="#64758a" stroke-width="2" fill="none" d="M4 9V2h8v7"/><path fill="#975815" d="M1 6h14v10H1z"/><path fill="#f8c64b" d="M2 7h12v8H2z"/><path fill="#5b411b" d="M7 9h2v4H7z"/>',
    drive: '<path fill="#39435c" d="M2 2h12l2 8v4H0v-4z"/><path fill="#c6d3ea" d="M3 3h10l2 7H1z"/><path fill="white" d="M1 11h14v2H1z"/><path fill="#33904c" d="M11 11h3v2h-3z"/>'
  };

  function node(tag, cls, ...children) {
    const n = document.createElement(tag);
    n.className = cls;
    n.append(...children);
    return n;
  }
  function icon(key) {
    const wrap = node("span", "vol-icon");
    wrap.innerHTML = '<svg aria-hidden="true" viewBox="0 0 16 16" shape-rendering="crispEdges">' +
      icons[key] + '</svg>';
    return wrap;
  }
  function button(label, fn, cls = "") {
    const b = node("button", cls, label);
    b.type = "button";
    b.onclick = fn;
    return b;
  }

  async function mount(container, ctx) {
    const controller = new AbortController();
    sessions.set(container, controller);
    const { signal } = controller;
    const t = (en, de) => ctx.lang === "de" ? de : en;
    if (!document.querySelector("link[data-volume]")) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.dataset.volume = "";
      css.href = assets + "view.css" + version;
      document.head.append(css);
    }
    container.textContent = t("Reading E: …", "Lese E: …");
    const { volume, parent } = await import("/design/volume/drive.js" + version);
    const drive = await volume();
    if (signal.aborted) return;
    const { messages, characters, chats } = drive.chapter;
    const folders = { Inbox: t("Inbox", "Posteingang"), Sent: t("Sent", "Gesendet"),
      Drafts: t("Drafts", "Entwürfe"), Trash: t("Trash", "Papierkorb") };
    const tabs = { files: [t("Files", "Dateien"), "folder"], mail: ["Mail", "mail"], chat: ["Finch", "chat"] };
    const initial = () => ({
      files: { dir: "/", all: false, query: "" },
      mail: { folder: "Inbox", query: "" },
      chat: { query: "" }
    });
    let views = initial(), mode = "files";
    const view = () => views[mode];
    const search = node("input", "vol-search");
    search.type = "search";
    search.placeholder = t("Search", "Suchen");
    search.autocomplete = "off";
    const tools = node("div", "vol-tools");
    const nav = node("div", "vol-nav");
    const list = node("div", "vol-list");
    const detail = node("div", "vol-detail");
    const status = node("span", "");
    const back = button(t("‹ Back", "‹ Zurück"), () => {
      view().selected = null;
      render();
      list.querySelector("button")?.focus();
    }, "vol-back");
    const reset = button(t("Reset…", "Zurücksetzen…"), () => {
      if (confirm(t("Forget unlocked files and mail read status on E: only?",
        "Nur auf E: alle Freigaben und den Lesestatus der E-Mails zurücksetzen?"))) drive.reset();
    });
    const main = node("div", "vol-main", list, detail);
    const root = node("div", "volume", nav, node("div", "vol-bar", back, tools, search),
      main, node("div", "vol-status", icon("drive"), status, reset));
    container.replaceChildren(root);
    for (const [key, [title, image]] of Object.entries(tabs)) {
      const b = button(title, () => { mode = key; render(); });
      b.prepend(icon(image));
      b.dataset.view = key;
      nav.append(b);
    }
    search.oninput = () => {
      view().query = search.value;
      view().selected = null;
      render();
    };
    function row(image, title, caption, key, fn) {
      const b = button(node("span", "", node("span", "", title), node("small", "", caption)), fn, "vol-row");
      b.prepend(icon(image));
      b.setAttribute("aria-current", String(view().selected === key));
      list.append(b);
      return b;
    }
    function header(title, caption) {
      detail.append(node("div", "vol-head", node("strong", "", title), node("small", "", caption)));
    }
    function inspect() {
      render();
      detail.tabIndex = -1;
      detail.focus({ preventScroll: true });
    }
    function open(path) {
      const file = drive.get(path);
      if (!file) return;
      const v = views.files;
      if (mode !== "files" || (file.directory && !file.locked) || !v.query) {
        v.dir = file.directory && !file.locked ? path : parent(path);
        v.query = "";
      }
      mode = "files";
      if (file.hidden) v.all = true;
      v.selected = file.directory && !file.locked ? null : path;
      if (v.selected) inspect();
      else {
        render();
        list.querySelector("button")?.focus({ preventScroll: true });
      }
    }
    function password(file) {
      const field = node("input", "");
      field.type = "password";
      field.autocomplete = "new-password";
      field.maxLength = 100;
      field.required = true;
      const submit = button(t("Open", "Öffnen"), null);
      submit.type = "submit";
      const error = node("span", "");
      error.setAttribute("role", "alert");
      const form = node("form", "vol-lock", icon("locked"),
        node("label", "", t("Password", "Passwort"), field), submit, error);
      form.autocomplete = "off";
      form.onsubmit = async event => {
        event.preventDefault();
        submit.disabled = true;
        try {
          const success = await drive.unlock(file.path, field.value);
          if (!form.isConnected) return;
          if (!success) {
            error.textContent = t("Incorrect password.", "Falsches Passwort.");
            field.select();
          } else open(file.path);
        } catch {
          error.textContent = t("Decryption unavailable.", "Entschlüsselung nicht verfügbar.");
        } finally { submit.disabled = false; }
      };
      detail.append(form);
    }

    function files(v) {
      const up = button("↑", () => {
        open(v.query ? v.dir : parent(v.dir));
      });
      up.disabled = v.dir === "/" && !v.query;
      up.setAttribute("aria-label", t("Parent folder", "Übergeordneter Ordner"));
      const address = node("span", "vol-address", "E:" + v.dir);
      address.title = address.textContent;
      const hidden = button(t("Hidden", "Versteckt"), () => {
        v.all = !v.all;
        v.selected = null;
        render();
        tools.lastElementChild.focus();
      });
      hidden.setAttribute("aria-pressed", String(v.all));
      tools.append(up, address, hidden);
      const entries = drive.list(v.dir, { all: v.all, recursive: !!v.query, query: v.query });
      for (const f of entries) {
        const image = f.locked ? "locked" : f.directory ? "folder" : f.kind;
        row(image, f.name, v.query ? f.path : f.modified, f.path, () => open(f.path));
      }
      const file = drive.get(v.selected || v.dir);
      if (!v.selected) {
        header("E:" + v.dir, t("File folder", "Ordner") + " · " + file.modified);
        const summary = node("div", "vol-summary", icon("drive"), node("strong", "", "ELIN  (E:)"),
          node("span", "", entries.length + t(" items", " Objekte")));
        detail.append(summary);
        return;
      }
      header(file.name, [file.path, file.size + " B", t("Created ", "Erstellt ") + file.created,
        t("Modified ", "Geändert ") + file.modified].join(" · "));
      if (file.locked) password(file);
      else if (file.kind === "image") {
        const img = node("img", "");
        img.src = assets + file.asset + version;
        img.alt = file.description;
        detail.append(img);
      } else if (file.kind === "audio") {
        const player = node("audio", "");
        player.controls = true;
        player.preload = "none";
        player.src = assets + file.asset + version;
        player.onplay = () => NwebOS.musicSession(player, true);
        player.onpause = () => NwebOS.musicSession(player, false);
        detail.append(player, node("p", "vol-body", file.description));
      } else detail.append(node("pre", "vol-body", file.body));
    }

    function mail(v, matches) {
      const select = node("select", "");
      select.setAttribute("aria-label", t("Mail folder", "Postfach"));
      if (v.query) select.add(new Option(t("All folders", "Alle Ordner"), "", true, true));
      for (const [key, label] of Object.entries(folders)) {
        select.add(new Option(label, key, false, !v.query && v.folder === key));
      }
      select.onchange = () => {
        Object.assign(v, { folder: select.value, selected: null, query: "" });
        render();
      };
      tools.append(select);
      const results = messages.filter(m => v.query
        ? matches(m.subject, m.body, characters[m.from].name, characters[m.to].name,
          characters[m.from].address, characters[m.to].address, ...(m.attachments || []))
        : m.folder === v.folder).sort((a, b) => b.time.localeCompare(a.time));
      for (const m of results) {
        const peer = m.from === "elin" ? m.to : m.from;
        const b = row("mail", m.subject, characters[peer].name + " · " + m.time, m.id, () => {
          v.selected = m.id;
          drive.markRead(m.id);
          inspect();
        });
        if (m.folder === "Inbox" && !m.read && !drive.read(m.id)) b.classList.add("unread");
      }
      const current = messages.find(m => m.id === v.selected);
      if (!current) return;
      const thread = messages.filter(m => m.thread === current.thread && m !== current);
      for (const m of [current, ...thread]) {
        const address = id => characters[id].name + " <" + characters[id].address + ">";
        header(m.subject, [folders[m.folder], m.time, address(m.from) + " → " + address(m.to)].join("\n"));
        detail.append(node("div", "vol-body", m.body));
        for (const path of m.attachments) detail.append(attachment(path));
      }
    }

    function attachment(path) {
      const file = drive.get(path);
      const b = button(file.name, () => open(path), "vol-attachment");
      b.prepend(icon(file.locked ? "locked" : file.directory ? "folder" : file.kind));
      return b;
    }

    function chat(v, matches) {
      for (const c of [...chats].reverse()) {
        const person = characters[c.contact];
        if (!matches(person.name, person.status, c.date, ...c.lines.map(l => l.text + " " + (l.file || "")))) continue;
        row("chat", person.name + " (Offline)", person.status, c.contact, () => {
          v.selected = c.contact;
          inspect();
          const hit = [...detail.querySelectorAll("p,button")].find(p => matches(p.textContent));
          if (v.query && hit) detail.scrollTop = hit.offsetTop;
        });
      }
      const c = chats.find(c => c.contact === v.selected);
      if (!c) return;
      header(characters[c.contact].name + " · " + c.date, characters[c.contact].status);
      const log = node("div", "vol-log");
      for (const l of c.lines) {
        const name = characters[l.from].name.split(" ")[0];
        log.append(node("p", l.from === "elin" ? "mine" : "", node("small", "", l.time),
          node("b", "", " " + name + ": "), l.text));
        if (l.file) log.append(attachment(l.file));
      }
      detail.append(log);
    }

    function stopPlayback() {
      const player = detail.querySelector("audio");
      if (player) {
        player.pause();
        NwebOS.musicSession(player, false);
      }
    }
    signal.addEventListener("abort", stopPlayback);

    function render() {
      stopPlayback();
      const v = view();
      const scroll = list.scrollTop;
      for (const b of nav.children) b.setAttribute("aria-pressed", String(b.dataset.view === mode));
      root.classList.toggle("reading", !!v.selected);
      tools.replaceChildren();
      list.replaceChildren();
      detail.replaceChildren();
      detail.scrollTop = 0;
      search.value = v.query;
      search.setAttribute("aria-label", search.placeholder + " · " + tabs[mode][0]);
      const matches = (...fields) => fields.some(s => s.toLowerCase().includes(v.query.toLowerCase()));
      ({ files, mail, chat })[mode](v, matches);
      if (!list.childElementCount) list.append(node("p", "vol-body", t("No matches", "Keine Treffer")));
      if (!detail.childElementCount) {
        const label = mode === "mail" ? characters.elin.address : characters.elin.status;
        detail.append(node("div", "vol-summary", icon(tabs[mode][1]), node("strong", "", characters.elin.name), label));
      }
      list.scrollTop = v.selected ? scroll : 0;
      status.textContent = "E:  ·  " + (drive.temporary ? t("Session only", "Nur diese Sitzung") :
        t("Read-only", "Schreibgeschützt")) + "  ·  " + (mode === "chat" ? "Offline" : "23 Oct 2007");
    }

    function requestedPath() {
      const path = ctx.window.dataset.volumePath;
      delete ctx.window.dataset.volumePath;
      if (drive.get(path)) { views.files.query = ""; open(path); }
      else render();
    }
    ctx.window.addEventListener("volume-path", requestedPath, { signal });
    drive.addEventListener("reset", () => {
      views = initial();
      mode = "files";
      render();
    }, { signal });
    requestedPath();
  }
  NwebOS.register("volume", { mount, unmount(el) { sessions.get(el)?.abort(); } });
})();

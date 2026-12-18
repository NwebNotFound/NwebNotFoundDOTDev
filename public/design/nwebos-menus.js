/* NwebOS menu bars: one definition per app, shortcut helpers (docs/nwebos-menus.md, spec T-84).
   This file is data and pure helpers only: public/design/nwebos.js renders the bars, the phone sheet and the shortcut
   sheet, and runs the keys. scripts/nwebos-unit.mjs loads it in Node and checks every tree in both languages.

   A definition is a function of ctx (built by nwebos.js for one window) and returns
   [{ id, label: [de, en], items: [...] }] or { menus: [...], extra: [[label[], keys]], shortcuts: fn }.
   Item fields: id, label [de, en] with & before the access key, type ("item" | "check" | "radio" | "sep"),
   keys (chord, see parse), scope ("window" | "bare"), handled (shown, bound by the app or the shell),
   native (the browser's key: shown, never bound), visible(), enabled(), checked(), run(), cls, icon().
   Shared tails (Close, Minimise, Maximise, Keyboard shortcuts, About) are added by build(), so no app forgets them. */
(function (root) {
  "use strict";
  var defs = {};
  function register(keys, fn) { [].concat(keys).forEach(function (k) { defs[k] = fn; }); }

  /* "&Datei" -> { text: "Datei", key: "d", at: 0 }; "&&" is a literal & */
  function label(s) {
    var out = "", key = "", at = -1;
    for (var i = 0; i < s.length; i++) {
      if (s[i] === "&") {
        if (s[i + 1] === "&") { out += "&"; i++; continue; }
        if (!key && i + 1 < s.length) { key = s[i + 1].toLowerCase(); at = out.length; }
        continue;
      }
      out += s[i];
    }
    return { text: out, key: key, at: at };
  }

  /* Chords: "Mod+Shift+Digit7", "Alt+Shift+ArrowDown", "F2", "Plus", "b", "Escape", or { win, mac }.
     Mod = Ctrl on Windows and Linux, Cmd on a Mac. Letters match the key the user sees (e.key), digits, arrows and
     F-keys the physical key (e.code), so a German layout works (Shift+7 is "/"). */
  var NAMED = /^(Arrow(Up|Down|Left|Right)|F\d{1,2}|Escape|Delete|Enter|Space|Home|End|Plus|Minus|Digit\d|Tab|Backspace)$/;
  function pick(chord, mac) { return chord && typeof chord === "object" ? (mac ? chord.mac : chord.win) : chord; }
  function parse(chord, mac) {
    chord = pick(chord, mac);
    if (!chord) return null;
    var parts = chord.split("+"), key = parts.pop(), c = { mod: false, ctrl: false, alt: false, shift: false, meta: false, key: key };
    parts.forEach(function (p) { c[{ Mod: "mod", Ctrl: "ctrl", Alt: "alt", Shift: "shift", Cmd: "meta", Meta: "meta" }[p]] = true; });
    if (c.mod) { if (mac) c.meta = true; else c.ctrl = true; }
    if (!NAMED.test(key) && key.length === 1) c.key = key.toLowerCase();
    return c;
  }
  /* Printable keys that need Shift on some layouts ("?" is Shift+ß in German, "+" Shift+= in English) ignore Shift. */
  var SHIFTLESS = { "?": 1, "/": 1, Plus: 1, Minus: 1 };
  function matches(chord, e, mac) {
    var c = parse(chord, mac);
    if (!c || !e || e.isComposing || e.key === "Dead" || e.keyCode === 229) return false;
    if (e.getModifierState && e.getModifierState("AltGraph")) return false;
    if (!!e.ctrlKey !== c.ctrl || !!e.altKey !== c.alt || !!e.metaKey !== c.meta) return false;
    if (!SHIFTLESS[c.key] && !!e.shiftKey !== c.shift) return false;
    var k = c.key, d = /^Digit(\d)$/.exec(k);
    if (d) return e.code === k || e.code === "Numpad" + d[1];
    if (k === "Plus") return e.key === "+" || e.code === "NumpadAdd";
    if (k === "Minus") return e.key === "-" || e.key === "−" || e.code === "NumpadSubtract";
    if (k === "Space") return e.code === "Space" || e.key === " ";
    if (NAMED.test(k)) return e.key === k;
    var letter = /^Key([A-Z])$/.exec(k);
    // Alt (Option on a Mac) changes the typed character, so Alt chords use the physical key; others the visible letter.
    if (letter) return c.alt ? e.code === k : (e.key || "").toLowerCase() === letter[1].toLowerCase();
    return (e.key || "").toLowerCase() === k;
  }
  var NAMES = {
    de: { ctrl: "Strg", alt: "Alt", shift: "Umschalt", meta: "Cmd", Escape: "Esc", Delete: "Entf", Enter: "Eingabe", Space: "Leertaste", Home: "Pos1", End: "Ende", Tab: "Tab", Backspace: "Rück" },
    en: { ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: "Cmd", Escape: "Esc", Delete: "Del", Enter: "Enter", Space: "Space", Home: "Home", End: "End", Tab: "Tab", Backspace: "Backspace" }
  };
  var ARROWS = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Plus: "+", Minus: "−" };
  function keyName(k, lang, mac) {
    var d = /^(?:Digit|Key)(\w)$/.exec(k);
    if (d) return d[1];
    if (ARROWS[k]) return ARROWS[k];
    if (mac && { Escape: 1, Delete: 1, Enter: 1, Backspace: 1 }[k]) return { Escape: "esc", Delete: "⌦", Enter: "↩︎", Backspace: "⌫" }[k];
    if (NAMES[lang][k]) return NAMES[lang][k];
    return k.length === 1 ? k.toUpperCase() : k;
  }
  /* The label shown in a menu row: Strg+Umschalt+7 (de), Ctrl+Shift+7 (en), ⌃⌥⇧⌘7 on a Mac. */
  function fmt(chord, lang, mac) {
    var c = parse(chord, mac); if (!c) return "";
    lang = lang === "en" ? "en" : "de";
    var key = keyName(c.key, lang, mac);
    if (mac) return (c.ctrl ? "⌃" : "") + (c.alt ? "⌥" : "") + (c.shift ? "⇧" : "") + (c.meta ? "⌘" : "") + key;
    var n = NAMES[lang], out = [];
    if (c.ctrl) out.push(n.ctrl); if (c.alt) out.push(n.alt); if (c.shift) out.push(n.shift); if (c.meta) out.push(n.meta);
    out.push(key);
    return out.join("+");
  }
  /* aria-keyshortcuts value (ARIA names: Control, Alt, Shift, Meta; keys as KeyboardEvent.key) */
  function aria(chord, mac) {
    var c = parse(chord, mac); if (!c) return "";
    var k = c.key, d = /^(?:Digit|Key)(\w)$/.exec(k);
    k = d ? d[1] : k === "Plus" ? "+" : k === "Minus" ? "-" : k === "Space" ? "Space" : k.length === 1 ? k.toUpperCase() : k;
    return (c.ctrl ? "Control+" : "") + (c.alt ? "Alt+" : "") + (c.shift ? "Shift+" : "") + (c.meta ? "Meta+" : "") + k;
  }

  var TITLES = {
    file: ["&Datei", "&File"], edit: ["&Bearbeiten", "&Edit"], format: ["&Format", "F&ormat"], view: ["&Ansicht", "&View"],
    go: ["&Gehe zu", "&Go"], play: ["&Wiedergabe", "&Playback"], help: ["&Hilfe", "&Help"]
  };
  var ORDER = ["file", "edit", "format", "view"];
  var T = function (ctx, de, en) { return ctx.lang === "en" ? en : de; };
  var sep = { type: "sep" };
  function copyLinkItem(ctx, run) {
    return { id: "copy-link", label: ["&Link kopieren", "Copy &link"], keys: "Alt+Shift+KeyL", handled: true, run: run || function () { ctx.copy(); } };
  }

  /* Help > About: the About app's own title already says it ("Über mich"); other windows get a fixed phrase. A title is data: "&" is escaped. */
  function aboutLabel(title) {
    var t = String(title || "").replace(/&/g, "&&");
    if (/^(Über|About)\s/i.test(title || "")) { var own = /^Über/i.test(title) ? "Ü&" + t.slice(1) + " …" : "&" + t + " …"; return [own, own]; }
    return ["Ü&ber diese Seite …", "&About this window …"];
  }

  /* The full tree for one window: app menus, shared tails, fixed order, invisible items and empty menus removed. */
  function build(k, ctx) {
    var def = defs[k], got = def ? def(ctx) : [], menus = Array.isArray(got) ? got : got.menus || [];
    var byId = {};
    menus = menus.filter(Boolean).map(function (m) { var c = { id: m.id, label: m.label || TITLES[m.id], items: (m.items || []).slice(), phoneFirst: m.phoneFirst }; byId[c.id] = c; return c; });
    function menu(id) { if (!byId[id]) { byId[id] = { id: id, label: TITLES[id], items: [] }; menus.push(byId[id]); } return byId[id]; }
    menu("file").items.push(sep, { id: "close", label: ["S&chließen", "&Close"], keys: "Escape", handled: true, run: ctx.close });
    menu("view").items.push(sep,
      { id: "min", label: ["&Minimieren", "&Minimise"], keys: "Alt+Shift+ArrowDown", handled: true, run: ctx.minimize, phone: false },
      { id: "max", label: ctx.isMax() ? ["&Wiederherstellen", "&Restore"] : ["Ma&ximieren", "Ma&ximise"], keys: "Alt+Shift+ArrowUp", handled: true, cls: "wm-size", run: ctx.toggleMax, phone: false });
    menu("help").items.push(
      { id: "keys", label: ["&Tastenkürzel", "&Keyboard shortcuts"], keys: "F1", handled: true, phone: false, run: ctx.shortcuts },
      { id: "about", label: aboutLabel(ctx.title), run: ctx.about });
    var rank = function (m) { var i = ORDER.indexOf(m.id); return m.id === "help" ? 99 : i < 0 ? 10 : i; };
    menus.sort(function (a, b) { return rank(a) - rank(b); });
    menus.forEach(function (m) {
      var out = [];
      m.items.forEach(function (it) {
        if (!it) return;
        if (it.visible && !it.visible()) return;
        if (it.phone === false && ctx.phone) return;
        if (it.type === "sep" && (!out.length || out[out.length - 1].type === "sep")) return;
        out.push(it);
      });
      while (out.length && out[out.length - 1].type === "sep") out.pop();
      m.items = out;
    });
    return { menus: menus.filter(function (m) { return m.items.length; }), extra: got.extra || [], shortcuts: got.shortcuts || null };
  }

  /* Global window keys (handled in nwebos.js), listed in every shortcut sheet. */
  var GLOBAL = [
    [["Menüleiste öffnen", "Open the menu bar"], ["F10", "Alt+Shift+KeyM"]],
    [["Nächstes Fenster", "Next window"], "Alt+KeyW"],
    [["Vorheriges Fenster", "Previous window"], "Alt+Shift+KeyW"],
    [["Fenster minimieren", "Minimise the window"], "Alt+Shift+ArrowDown"],
    [["Fenster maximieren oder wiederherstellen", "Maximise or restore the window"], "Alt+Shift+ArrowUp"],
    [["Fenster schließen", "Close the window"], "Alt+Shift+KeyX"],
    [["Desktop anzeigen", "Show the desktop"], "Alt+Shift+KeyH"],
    [["Startmenü", "Start menu"], "Alt+Shift+KeyS"],
    [["Link der Seite kopieren", "Copy the page link"], "Alt+Shift+KeyL"],
    [["Diese Liste", "This list"], "F1"],
    [["Menü, Dialog oder Fenster schließen", "Close a menu, dialog or window"], "Escape"]
  ];

  /* ---------- app definitions ---------- */

  // A radio group from buttons the app already has (aria-pressed, aria-selected or aria-current says which is on).
  function radios(ctx, sel, prefix, on, name) {
    return ctx.$$(sel).filter(function (b) { return !b.closest("[hidden]") && !b.hidden; }).map(function (b, i) {
      var text = (name ? name(b) : (b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild.textContent : b.textContent)).trim() || b.getAttribute("aria-label") || "";
      return { id: prefix + i, type: "radio", label: [text, text], dynamic: true, button: b, checked: function () { return on(b); }, run: function () { b.click(); } };
    });
  }
  var pressed = function (b) { return b.getAttribute("aria-pressed") === "true"; };

  register("about", function (ctx) {
    return [
      { id: "file", items: [
        { id: "projects", label: ["&Projekte öffnen", "&Open projects"], run: function () { ctx.open(ctx.path("/portfolio")); } },
        { id: "guestbook", label: ["&Gästebuch öffnen", "Open the &guestbook"], run: function () { ctx.open(ctx.path("/chirp") + "?tab=guestbook"); } },
        sep,
        { id: "github", label: ["Git&Hub-Profil", "Git&Hub profile"], run: function () { window.open("https://github.com/NwebNotFound", "_blank", "noopener"); } }
      ] },
      { id: "edit", items: [{ id: "edit-page", label: ["&Seite bearbeiten …", "&Edit this page …"], visible: function () { return !!ctx.edit; }, run: function () { ctx.edit(); } }] }
    ];
  });

  register("portfolio", function (ctx) {
    var rows = function () { return ctx.$(".projects [data-project-id]"); };
    return [
      { id: "file", items: [
        { id: "share", label: ["Projekt &teilen …", "&Share project …"], visible: rows, run: function () { ctx.$(".projects").dispatchEvent(new Event("nwebos:share-project")); } },
        copyLinkItem(ctx)
      ] },
      { id: "edit", items: [{ id: "edit-projects", label: ["&Projekte bearbeiten …", "&Edit projects …"], visible: function () { return !!ctx.edit; }, run: function () { ctx.edit(); } }] }
    ];
  });

  var BLOG_HELP = function (ctx) {
    if (ctx.$("[data-blog-retry]")) return "";
    if (ctx.$(".bl-empty")) return T(ctx, "Über Datei → Abonnieren erhältst du neue Beiträge im Feedreader. Aktuelle Änderungen findest du in Chirp.", "Use File → Subscribe to get new posts in a feed reader. Recent updates are in Chirp.");
    if (ctx.$$(".bl-main [data-q]").length === 1) return T(ctx, "Wähle den Titel, um den Beitrag zu lesen. Über Datei → Abonnieren erhältst du neue Beiträge im Feedreader.", "Select the post title to read it. Use File → Subscribe to follow new posts in a feed reader.");
    return T(ctx, "Suche nach Titel oder Tag und öffne einen Beitrag über seinen Titel. Datei → Abonnieren öffnet den Blog-Feed für deine Feed-App.", "Search by title or tag and open a post by selecting its title. File → Subscribe opens the Blog feed so you can follow new posts in a feed reader.");
  };
  register("blog", function (ctx) {
    var feed = ctx.take("a.subb[data-sub]"), help = BLOG_HELP(ctx);
    var view = ctx.$(".bl-main [data-cat]") ? ctx.$$(".bl-side:not([hidden]) .cats:not([hidden]) button:not([hidden])").map(function (b, i) {
      var text = (b.firstChild ? b.firstChild.textContent : b.textContent).trim();
      return { id: "topic" + i, type: "radio", label: [text, text], dynamic: true, checked: function () { return b.classList.contains("on"); }, run: function () { b.click(); } };
    }) : [];
    return [
      { id: "file", items: [
        feed && { id: "subscribe", label: ["&Abonnieren", "&Subscribe"], cls: "wm-rss", icon: feed.icon, run: function () { ctx.subscribe("blog", feed.href); } },
        copyLinkItem(ctx),
        { id: "new-post", label: ["&Neuer Beitrag …", "&New post …"], visible: function () { return !!ctx.edit; }, run: function () { ctx.edit(); } }
      ] },
      { id: "edit", items: [
        { id: "search", label: ["Beiträge &suchen", "&Search posts"], keys: "/", scope: "bare", handled: true, visible: function () { return ctx.shown("[data-bq]"); }, run: function () { ctx.$("[data-bq]").focus(); } },
        { id: "reset", label: ["&Filter zurücksetzen", "&Reset filters"], visible: function () { return !!ctx.$("[data-clear]"); }, run: function () { ctx.$("[data-clear]").click(); } }
      ] },
      { id: "view", items: view },
      { id: "help", items: [help && { id: "using", label: ["Blog &verwenden", "&Using the blog"], run: function () { ctx.help(help); } }] }
    ];
  });

  /* Readers: blog post, chapter, text. Plain keys only while no text field has focus. */
  function readerView(ctx) {
    var rd = function () { return ctx.$(".rd"); };
    return [
      { type: "check", id: "paper", label: ["&Nachtpapier", "&Night paper"], keys: "n", scope: "bare", visible: function () { return !!ctx.$("[data-paper]"); }, checked: function () { return pressed(ctx.$("[data-paper]")); }, run: function () { ctx.$("[data-paper]").click(); } },
      { type: "check", id: "toc", label: ["&Inhaltsverzeichnis", "&Contents"], visible: function () { return !!ctx.$(".toc"); }, checked: function () { return ctx.$(".toc").open; }, run: function () { var t = ctx.$(".toc"); t.open = !t.open; } },
      sep,
      { id: "larger", label: ["Schrift &größer", "&Larger text"], keys: "Plus", scope: "bare", visible: function () { return !!ctx.$('[data-fs="1"]'); }, run: function () { ctx.$('[data-fs="1"]').click(); } },
      { id: "smaller", label: ["Schrift &kleiner", "&Smaller text"], keys: "Minus", scope: "bare", visible: function () { return !!ctx.$('[data-fs="-1"]'); }, run: function () { ctx.$('[data-fs="-1"]').click(); } },
      { id: "default-size", label: ["&Standardgröße", "&Default size"], keys: "Digit0", scope: "bare", visible: function () { return !!ctx.$("[data-fs]"); },
        enabled: function () { return !!rd() && !!rd().style.getPropertyValue("--fs"); }, run: function () { rd().style.removeProperty("--fs"); } }
    ];
  }
  function readerFile(ctx) {
    return [
      { id: "copy-link", label: ["&Link kopieren", "Copy &link"], keys: "Alt+Shift+KeyL", handled: true, visible: function () { return !!ctx.$("[data-copy]"); }, run: function () { ctx.$("[data-copy]").click(); } },
      { id: "language", label: ["&Sprache wechseln", "S&witch language"], visible: function () { return !!ctx.$(".rbar a[hreflang]"); }, run: function () { ctx.$(".rbar a[hreflang]").click(); } },
      { id: "epub", label: ["&EPUB laden", "Download &EPUB"], visible: function () { return !!ctx.$(".rexp a[download]"); }, run: function () { ctx.$(".rexp a[download]").click(); } },
      { id: "series-epub", label: ["&Ganze Reihe als EPUB", "Whole &series as EPUB"], visible: function () { return ctx.$$(".rexp a[download]").length > 1; }, run: function () { ctx.$$(".rexp a[download]")[1].click(); } },
      { id: "print", label: ["&Drucken / als PDF …", "&Print / save as PDF …"], keys: "Mod+KeyP", native: true, visible: function () { return !!ctx.$(".rd"); }, run: function () { window.print(); } }
    ];
  }
  register("blog-post", function (ctx) {
    return { menus: [
      { id: "file", items: readerFile(ctx) },
      { id: "view", items: readerView(ctx), phoneFirst: true },
      { id: "go", items: [
        { id: "older", label: ["Ält&erer Beitrag", "&Older post"], keys: "ArrowLeft", scope: "bare", visible: function () { return !!ctx.$(".rd"); }, enabled: function () { return !!ctx.$(".pn2 a[data-prev]"); }, run: function () { ctx.$(".pn2 a[data-prev]").click(); } },
        { id: "newer", label: ["&Neuerer Beitrag", "&Newer post"], keys: "ArrowRight", scope: "bare", visible: function () { return !!ctx.$(".rd"); }, enabled: function () { return !!ctx.$(".pn2 a[data-next]"); }, run: function () { ctx.$(".pn2 a[data-next]").click(); } },
        { id: "all", label: ["A&lle Beiträge", "&All posts"], run: function () { ctx.open(ctx.path("/blog")); } }
      ] }
    ] };
  });
  register(["chapter", "text"], function (ctx) {
    return { menus: [
      { id: "file", items: readerFile(ctx) },
      { id: "view", items: readerView(ctx), phoneFirst: true },
      { id: "go", items: [
        { id: "prev", label: ["&Vorheriges Kapitel", "&Previous chapter"], keys: "ArrowLeft", scope: "bare", visible: function () { return !!ctx.$(".pn2"); }, enabled: function () { return !!ctx.$(".pn2 a[data-prev]"); }, run: function () { ctx.$(".pn2 a[data-prev]").click(); } },
        { id: "next", label: ["&Nächstes Kapitel", "&Next chapter"], keys: "ArrowRight", scope: "bare", visible: function () { return !!ctx.$(".pn2"); }, enabled: function () { return !!ctx.$(".pn2 a[data-next]"); }, run: function () { ctx.$(".pn2 a[data-next]").click(); } },
        { id: "library", label: ["&Zurück zur Bibliothek", "&Back to the library"], run: function () { ctx.open(ctx.path("/writing")); } }
      ] }
    ] };
  });

  register("writing", function (ctx) {
    return [
      { id: "file", items: [
        { id: "subscribe", label: ["&Abonnieren", "&Subscribe"], visible: function () { return !!ctx.$('a[data-sub="writing"]'); }, run: function () { ctx.subscribe("writing", ctx.$('a[data-sub="writing"]').getAttribute("href")); } },
        copyLinkItem(ctx)
      ] },
      { id: "edit", items: [{ id: "manage", label: ["&Texte verwalten …", "&Manage texts …"], visible: function () { return ctx.admin; }, run: function () { ctx.open(ctx.path("/admin/writing")); } }] },
      { id: "view", items: [{ id: "all", label: ["&Alle Texte zeigen", "Show &all texts"], visible: function () { return !!ctx.$(".fchip a"); }, run: function () { ctx.$(".fchip a").click(); } }] }
    ];
  });

  register("chirp", function (ctx) {
    var help = T(ctx, "Home zeigt, was ich veröffentlicht habe: Card Bound, Blog, Musik, Texte und die Pixelwand. Changelog listet Änderungen an Website und Minecraft-Server. Ins Gästebuch schreibst du mit Discord. Unter RSS findest du alle Feeds zum Kopieren.",
      "Home shows what I published: Card Bound, blog, music, writing and the pixel wall. Changelog lists changes to the website and the Minecraft server. Sign the guestbook with Discord. RSS has every feed with a copy button.");
    var write = function () {
      var field = ctx.$("[data-gb-compose] textarea, [data-gb-compose] a[href]");
      if (field && !field.closest("[hidden]")) { field.focus(); return; }
      var tab = ctx.$('.ch-tabs [data-ch-f="guestbook"]'); if (tab) tab.click();
      setTimeout(function () { var f = ctx.$("[data-gb-compose] textarea, [data-gb-compose] a[href]"); if (f) f.focus(); }, 60);
    };
    return [
      { id: "file", items: [
        { id: "subscribe", label: ["&Abonnieren", "&Subscribe"], cls: "wm-rss", icon: function () { var i = ctx.$(".ch-fi svg"); return i && i.cloneNode(true); }, run: function () { ctx.subscribe("changelog", ctx.path("/changelog/feed.xml")); } },
        copyLinkItem(ctx),
        { id: "write", label: ["&Gästebuch-Nachricht schreiben …", "Write a &guestbook message …"], run: write }
      ] },
      { id: "edit", items: [{ id: "moderate", label: ["Mo&derieren …", "&Moderate …"], visible: function () { return !!ctx.edit; }, run: function () { ctx.edit(); } }] },
      { id: "view", items: radios(ctx, ".ch-tabs [data-ch-f], .ch-tabs [data-ch-view]", "tab", function (b) { return b.getAttribute("aria-current") === "page"; }, function (b) { return b.textContent || ""; })
        .map(function (it) { var run = it.run; it.run = function () { run(); var b = it.button; if (b) b.focus({ preventScroll: true }); }; return it; }) },
      { id: "help", items: [{ id: "using", label: ["Chirp &verwenden", "&Using Chirp"], run: function () { ctx.help(help); } }] }
    ];
  });

  /* One news entry (/chirp/post/<id>): the article an RSS item opens. */
  register("chirp-post", function (ctx) {
    var more = function () { return ctx.$(".cp-more a"); }, pr = function () { return ctx.$(".cp-pr a"); };
    return [
      { id: "file", items: [copyLinkItem(ctx)] },
      { id: "go", items: [
        { id: "in-chirp", label: ["&Mehr in Chirp", "&More in Chirp"], visible: function () { return !!more(); }, run: function () { ctx.open(more().getAttribute("href")); } },
        { id: "github", label: ["Auf &GitHub ansehen", "See on &GitHub"], visible: function () { return !!pr(); }, run: function () { window.open(pr().href, "_blank", "noopener"); } }
      ] }
    ];
  });

  /* Gallery (T-99): Explorer folders and the picture viewer. Plain keys only act in the viewer (a reader's keys, Q-45). */
  register("gallery", function (ctx) {
    var shown = function (sel) { return function () { var x = ctx.$(sel); return !!x && !x.hidden && !x.closest("[hidden]"); }; };
    var click = function (sel) { return function () { var x = ctx.$(sel); if (x) x.click(); }; };
    var viewer = function () { return !!ctx.$(".gv"); };
    var zoom = function (id, label, keys) { return { id: "zoom-" + id, label: label, keys: keys, scope: "bare", visible: viewer, enabled: shown('[data-gv-zoom="' + id + '"]'), run: click('[data-gv-zoom="' + id + '"]') }; };
    return [
      { id: "file", items: [
        { id: "wallpaper", label: ["Als Hinter&grund verwenden", "Set as &wallpaper"], visible: shown("[data-gv-wall]"), run: click("[data-gv-wall]") },
        { id: "download", label: ["&Herunterladen", "&Download"], visible: shown("[data-gv-dl]"), run: click("[data-gv-dl]") },
        copyLinkItem(ctx)
      ] },
      { id: "edit", items: [
        { id: "find", label: ["&Suchen …", "&Find …"], keys: "/", scope: "bare", visible: function () { return !!ctx.$("[data-gal-q]"); }, run: function () { ctx.$("[data-gal-q]").focus(); } },
        { id: "favourite", type: "check", label: ["&Favorit", "F&avourite"], keys: "s", scope: "bare", visible: shown("[data-gv-fav]"), checked: function () { return pressed(ctx.$("[data-gv-fav]")); }, run: click("[data-gv-fav]") }
      ] },
      { id: "view", items: [
        { id: "prev", label: ["&Vorheriges Bild", "&Previous picture"], keys: "ArrowLeft", scope: "bare", visible: viewer, enabled: function () { return !!ctx.$("a[data-gv-prev]"); }, run: click("a[data-gv-prev]") },
        { id: "next", label: ["&Nächstes Bild", "&Next picture"], keys: "ArrowRight", scope: "bare", visible: viewer, enabled: function () { return !!ctx.$("a[data-gv-next]"); }, run: click("a[data-gv-next]") },
        sep,
        zoom("in", ["Ver&größern", "Zoom &in"], "Plus"), zoom("out", ["Ver&kleinern", "Zoom &out"], "Minus"), zoom("fit", ["&Einpassen", "&Fit"], "Digit0"),
        { id: "actual", label: ["&Originalgröße", "&Actual size"], keys: "Digit1", scope: "bare", visible: viewer, enabled: shown('[data-gv-zoom="fit"]'), run: function () { var gv = ctx.$(".gv"); if (gv && gv._zoom) gv._zoom.actual(); } },
        sep,
        { id: "slideshow", type: "check", label: ["&Diashow", "&Slideshow"], keys: "p", scope: "bare", visible: shown("[data-gv-show]"), checked: function () { return pressed(ctx.$("[data-gv-show]")); }, run: click("[data-gv-show]") },
        { id: "fullscreen", label: ["Voll&bild", "F&ull screen"], keys: "f", scope: "bare", visible: shown("[data-gv-full]"), run: click("[data-gv-full]") },
        { id: "info", type: "check", label: ["&Infobereich", "Info pan&e"], keys: "i", scope: "bare", visible: shown("[data-gv-info]"), checked: function () { return pressed(ctx.$("[data-gv-info]")); }, run: click("[data-gv-info]") }
      ] },
      { id: "go", items: [
        { id: "folder", label: ["Zum &Ordner", "Back to the &folder"], visible: viewer, run: click("[data-gv-up]") },
        { id: "gallery", label: ["Zur &Galerie", "&Gallery"], run: function () { ctx.open(ctx.path("/gallery")); } },
        { id: "manage", label: ["Galerie &verwalten …", "&Manage the gallery …"], visible: function () { return !!ctx.admin && typeof document !== "undefined" && !!document.querySelector("#app-admin[data-owner]"); }, run: function () { ctx.open(ctx.path("/admin/gallery")); } },
        { id: "favourites", label: ["&Favoriten", "Fa&vourites"], visible: function () { return !!ctx.$("[data-gal-favs]:not([hidden])"); }, run: click("[data-gal-favs] a") }
      ] }
    ];
  });

  register("music", function (ctx) {
    var dock = function (sel) { var b = ctx.$(sel); return b && !b.closest("[hidden]") ? b : null; };
    return [
      { id: "file", items: [copyLinkItem(ctx)] },
      { id: "edit", items: [
        { id: "find", label: ["&Suchen …", "&Find …"], keys: "/", scope: "bare", handled: true, enabled: function () { return !!ctx.$(".ml-find:not([hidden]) input"); }, run: function () { ctx.$(".ml-find input").focus(); } }
      ] },
      { id: "view", items: radios(ctx, '[data-ml="tab"]', "tab", pressed) },
      { id: "play", items: [
        { id: "toggle", label: ["&Wiedergabe / Pause", "&Play / Pause"], keys: "Space", handled: true, enabled: function () { return !!dock('[data-ml="toggle"]'); }, run: function () { dock('[data-ml="toggle"]').click(); } },
        { id: "next", label: ["&Nächster Titel", "&Next track"], enabled: function () { return !!dock('[data-ml="next"]'); }, run: function () { dock('[data-ml="next"]').click(); } },
        { id: "prev", label: ["&Vorheriger Titel", "Pre&vious track"], enabled: function () { return !!dock('[data-ml="prev"]'); }, run: function () { dock('[data-ml="prev"]').click(); } },
        sep,
        { id: "repeat", type: "check", label: ["Wie&derholen", "&Repeat"], enabled: function () { return !!dock('[data-ml="repeat"]'); }, checked: function () { var b = dock('[data-ml="repeat"]'); return !!b && pressed(b); }, run: function () { dock('[data-ml="repeat"]').click(); } },
        { id: "mute", type: "check", label: ["&Stumm", "&Mute"], enabled: function () { return !!dock('[data-ml="device-mute"]'); }, checked: function () { var b = dock('[data-ml="device-mute"]'); return !!b && pressed(b); }, run: function () { dock('[data-ml="device-mute"]').click(); } }
      ] }
    ];
  });

  register("terminal", function (ctx) {
    var run = function (cmd) { return function () { ctx.terminal(cmd); }; };
    return { menus: [
      { id: "file", items: [{ id: "explorer", label: ["&Archiv durchsuchen", "&Browse the archive"], run: run("explorer") }] },
      { id: "edit", items: [
        { id: "copy", label: ["&Kopieren", "&Copy"], keys: "Mod+KeyC", native: true, enabled: function () { return !!String(window.getSelection && window.getSelection()).trim(); }, run: function () { try { document.execCommand("copy"); } catch (e) {} } },
        { id: "clear", label: ["Bildschirm &leeren", "Clear &screen"], run: run("clear") }
      ] },
      { id: "help", items: [
        { id: "commands", label: ["Bef&ehle", "&Commands"], run: run("help") },
        { id: "manual", label: ["&Handbuch", "&Manual"], run: run("man nwebos") },
        { id: "history", label: ["&Verlauf", "&History"], run: run("history") }
      ] }
    ], extra: [
      [["Befehl ausführen", "Run the command"], "Enter"],
      [["Befehl ergänzen", "Complete the command"], "Tab"],
      [["Frühere Befehle", "Earlier commands"], "ArrowUp"]
    ] };
  });

  register("trash", function (ctx) {
    return { menus: [
      { id: "file", items: [
        { id: "empty", label: ["Papierkorb &leeren …", "&Empty Recycle Bin …"], keys: "Delete", visible: function () { var b = ctx.$("[data-trash-empty]"); return !!b && !b.hidden; }, run: function () { ctx.$("[data-trash-empty]").click(); } }
      ] }
    ], extra: [[["Datei wählen", "Choose a file"], "ArrowDown"], [["Notiz lesen", "Read the note"], "Enter"]] };
  });

  var MINES_HELP = ["Decke sichere Felder auf und markiere vermutete Minen. Nutze die Flaggentaste am Touchscreen, einen Rechtsklick oder F. Die Pfeiltasten wechseln das Feld.",
    "Reveal safe cells and flag suspected mines. To flag, use the on-screen flag button, right-click a cell, or press F. Arrow keys move between cells."];
  var FIVE_HELP = ["Errate das Wort mit fünf Buchstaben in sechs Versuchen. Tippe auf die Bildschirmtasten oder nutze die Tastatur und bestätige mit Enter. Die Farben zeigen passende Buchstaben und Positionen. Zuerst kommt das Wort des Tages, für alle dasselbe. Wer es löst, verlängert seine Tage-Serie. Danach geht es endlos weiter.",
    "Guess the five-letter word in six tries. Use the on-screen keys or type, then press Enter. The colors show which letters are in the word and in the right place. First comes the word of the day, the same for everyone. Solving it extends your day streak. After that, play on endlessly."];
  var howTo = function (ctx, text) { return { id: "how", label: ["&Spielanleitung", "&How to play"], run: function () { ctx.help(T(ctx, text[0], text[1])); } }; };
  register("mines", function (ctx) {
    return { menus: [
      { id: "file", items: [{ id: "new", label: ["&Neues Spiel", "&New game"], keys: "F2", enabled: function () { return !!ctx.$(".face"); }, run: function () { ctx.$(".face").click(); } }] },
      { id: "view", items: [{ id: "flag", type: "check", label: ["&Flaggenmodus", "&Flag mode"], visible: function () { return !!ctx.$(".flagm"); }, checked: function () { return pressed(ctx.$(".flagm")); }, run: function () { ctx.$(".flagm").click(); } }] },
      { id: "help", items: [howTo(ctx, MINES_HELP)] }
    ], extra: [[["Feld wechseln", "Move between cells"], "ArrowRight"], [["Feld aufdecken", "Reveal the cell"], "Enter"], [["Flagge setzen", "Place a flag"], "f"]] };
  });
  register("five", function (ctx) {
    return { menus: [
      { id: "file", items: [{ id: "new", label: ["&Neues Wort", "&New word"], keys: "F2", enabled: function () { var b = ctx.$(".fvnew"); return !!b && !b.disabled && !b.hidden; }, run: function () { ctx.$(".fvnew").click(); } },
        { id: "share", label: ["Ergebnis &teilen", "&Share result"], visible: function () { var e = ctx.$(".fvend"); return !!e && !e.hidden; }, run: function () { ctx.$(".fvshare").click(); } }] },
      { id: "view", items: [
        { id: "daily", type: "radio", label: ["&Wort des Tages", "&Word of the day"], visible: function () { return !!ctx.$(".fvback"); }, checked: function () { return !!ctx.$(".fv-daily"); }, run: function () { if (!ctx.$(".fv-daily")) ctx.$(".fvback").click(); } },
        { id: "endless", type: "radio", label: ["E&ndlos", "E&ndless"], visible: function () { return !!ctx.$(".fvback"); }, checked: function () { return !ctx.$(".fv-daily"); }, run: function () { if (ctx.$(".fv-daily")) ctx.$(".fvnew").click(); } },
        sep,
        { id: "de", type: "radio", label: ["&Deutsche Wörter", "&German words"], visible: function () { return !!ctx.$('[data-v="de"]'); }, checked: function () { return ctx.$('[data-v="de"]').getAttribute("aria-pressed") === "true"; }, run: function () { ctx.$('[data-v="de"]').click(); } },
        { id: "en", type: "radio", label: ["&Englische Wörter", "&English words"], visible: function () { return !!ctx.$('[data-v="en"]'); }, checked: function () { return ctx.$('[data-v="en"]').getAttribute("aria-pressed") === "true"; }, run: function () { ctx.$('[data-v="en"]').click(); } }
      ] },
      { id: "help", items: [howTo(ctx, FIVE_HELP)] }
    ], extra: [[["Buchstaben tippen", "Type letters"], "a"], [["Wort prüfen", "Check the word"], "Enter"], [["Buchstaben löschen", "Delete a letter"], "Backspace"]] };
  });

  register("profile", function (ctx) {
    var tabs = radios(ctx, '.p3-tabs [role="tab"]', "tab", function (b) { return b.getAttribute("aria-selected") === "true"; });
    return [
      { id: "file", items: [
        { id: "export", label: ["&Meine Daten herunterladen", "&Download my data"], visible: function () { return !!ctx.$('a[href="/api/profile/export"]'); }, run: function () { ctx.$('a[href="/api/profile/export"]').click(); } },
        { id: "sign-out", label: ["&Abmelden …", "Sign &out …"], visible: function () { return !!ctx.$('[data-egg="logout"]'); }, run: function () { ctx.$('[data-egg="logout"]').click(); } }
      ] },
      { id: "view", items: tabs }
    ];
  });

  var ADMIN = [["", ["&Übersicht", "O&verview"]], ["home", ["&Startseite", "&Home"]], ["projects", ["&Projekte", "&Projects"]], ["changelog", ["&Neuigkeiten", "&News"]],
    ["guestbook", ["&Gästebuch", "&Guestbook"]], ["writing", ["&Texte", "&Writing"]], ["series", ["&Reihen", "S&eries"]], ["studio", ["St&udio", "Stu&dio"]], ["gallery", ["Ga&lerie", "Ga&llery"]]];
  register("admin", function (ctx) {
    return [{ id: "view", items: ADMIN.map(function (s) {
      var p = "/admin" + (s[0] ? "/" + s[0] : "");
      return { id: "section-" + (s[0] || "overview"), type: "radio", label: s[1], checked: function () { var b = ctx.bare(); return s[0] ? b === p || b.indexOf(p + "/") === 0 : b === p; }, run: function () { ctx.open(ctx.path(p)); } };
    }) }];
  });

  /* Editor (admin only). Its own keys stay in nwebos-editor.js; the menu shows them and runs the same buttons. */
  register("blog-edit", function (ctx) {
    var form = function () { var f = ctx.$("[data-form]"); return !!f && !f.hidden; };
    var writing = function () { var e = ctx.$(".ed"); return form() && !!e && e.dataset.paneEd === "w"; };
    var body = function () { return ctx.$("[name=body]"); };
    var tool = function (i) { return function () { var b = ctx.$('[data-md-ins="' + i + '"]'); if (b) b.click(); }; };
    var fmt = function (id, label, i, keys) { return { id: id, label: label, keys: keys, handled: true, enabled: form, run: tool(i) }; };
    var heading = function (d) { return { win: "Ctrl+Shift+Digit" + d, mac: "Cmd+Alt+Digit" + d }; };
    var native = function (cmd) { return function () { var b = body(); if (!b) return; b.focus(); try { document.execCommand(cmd); } catch (e) {} }; };
    var view = function (v, label) { return { id: "view-" + v, type: "radio", label: label, enabled: form, checked: function () { var b = ctx.$('[data-edv="' + v + '"]'); return !!b && pressed(b); }, run: function () { ctx.$('[data-edv="' + v + '"]').click(); } }; };
    return { menus: [
      { id: "file", items: [
        { id: "save", label: ["&Speichern", "&Save"], keys: "Mod+KeyS", handled: true, enabled: form, run: function () { var b = ctx.$("[data-savenow]"); if (b) b.click(); } },
        { id: "preview-link", label: ["&Vorschau-Link kopieren", "Copy &preview link"], visible: function () { var b = ctx.$("[data-plink]"); return !!b && form() && !!b.offsetParent; }, enabled: function () { return !ctx.$("[data-plink]").disabled; }, run: function () { ctx.$("[data-plink]").click(); } },
        { id: "versions", label: ["Ve&rsionen …", "&Versions …"], enabled: form, visible: function () { return !!ctx.$("[data-history]"); }, run: function () { ctx.$("[data-history]").click(); } },
        { id: "image", label: ["&Bild einfügen …", "Insert &image …"], enabled: form, run: tool(5) }
      ] },
      { id: "edit", items: [
        { id: "undo", label: ["&Rückgängig", "&Undo"], keys: "Mod+KeyZ", native: true, enabled: form, run: native("undo") },
        { id: "redo", label: ["&Wiederholen", "&Redo"], keys: { win: "Ctrl+KeyY", mac: "Cmd+Shift+KeyZ" }, native: true, enabled: form, run: native("redo") },
        sep,
        { id: "find", label: ["&Suchen und Ersetzen …", "&Find and replace …"], keys: "Mod+KeyF", handled: true, visible: writing, run: function () { ctx.$("[data-find]").click(); } },
        { id: "select-all", label: ["&Alles auswählen", "Select &all"], keys: "Mod+KeyA", native: true, enabled: form, run: function () { var b = body(); if (b) { b.focus(); b.select(); } } }
      ] },
      { id: "format", items: [
        fmt("bold", ["&Fett", "&Bold"], 0, "Mod+KeyB"),
        fmt("italic", ["&Kursiv", "&Italic"], 1, "Mod+KeyI"),
        fmt("link", ["&Link …", "&Link …"], 4, "Mod+KeyK"),
        fmt("code", ["&Code", "&Code"], 6, "Mod+KeyE"),
        sep,
        fmt("h2", ["Überschrift &2", "Heading &2"], 2, heading(2)),
        fmt("h3", ["Überschrift &3", "Heading &3"], 3, heading(3)),
        { id: "paragraph", label: ["&Normaler Text", "&Normal text"], keys: heading(0), handled: true, enabled: form, run: function () {
          var b = body(); if (!b) return; b.focus();
          b.dispatchEvent(new KeyboardEvent("keydown", { key: "0", code: "Digit0", ctrlKey: !ctx.mac, shiftKey: !ctx.mac, metaKey: ctx.mac, altKey: ctx.mac, bubbles: true, cancelable: true }));
        } },
        sep,
        fmt("ul", ["&Aufzählung", "B&ulleted list"], 8, "Mod+Shift+Digit8"),
        fmt("ol", ["N&ummerierte Liste", "Nu&mbered list"], 9, "Mod+Shift+Digit7"),
        fmt("quote", ["&Zitat", "&Quote"], 7, "Mod+Shift+Digit9")
      ] },
      { id: "view", items: [
        view("md", ["&Text", "&Text"]), view("pv", ["&Vorschau", "&Preview"]), view("meta", ["&Details", "&Details"]),
        sep,
        { id: "focus", type: "check", label: ["&Fokusmodus", "&Focus mode"], keys: "Alt+Shift+KeyF", handled: true, visible: writing, checked: function () { return pressed(ctx.$("[data-focus-btn]")); }, run: function () { ctx.$("[data-focus-btn]").click(); } },
        { id: "live", type: "check", label: ["&Live-Vorschau", "&Live preview"], enabled: form, visible: function () { return !!ctx.$("[data-pvtoggle]"); }, checked: function () { return pressed(ctx.$("[data-pvtoggle]")); }, run: function () { ctx.$("[data-pvtoggle]").click(); } }
      ] }
    ], shortcuts: function () { var b = ctx.$("[data-keys-btn]"); if (b && b.offsetParent && writing()) { b.click(); return true; } return false; } };
  });

  /* One sentence per app for Help → About (both languages). */
  var ABOUT = {
    about: ["Wer Nils ist, woran er baut und wo du ihn findest.", "Who Nils is, what he builds and where to find him."],
    portfolio: ["Alles, woran Nils gerade baut, mit Stand und Link.", "Everything Nils is building, with its status and a link."],
    blog: ["Nils’ Blog: Devlogs, Notizen und Server-Geschichten.", "Nils’ blog: devlogs, notes and server stories."],
    "blog-post": ["Ein Beitrag aus dem Blog, mit Inhaltsverzeichnis und Leseeinstellungen.", "A post from the blog, with contents and reading settings."],
    writing: ["Die Bibliothek: Romane in Kapiteln und kurze Texte.", "The library: novels in chapters and short texts."],
    chapter: ["Der Leser für Kapitel, mit Nachtpapier und Schriftgröße.", "The chapter reader, with night paper and text size."],
    text: ["Der Leser für kurze Texte.", "The reader for short texts."],
    chirp: ["Neuigkeiten, Gästebuch und alle Feeds an einem Ort.", "News, the guestbook and every feed in one place."],
    "chirp-post": ["Eine Neuigkeit aus Chirp, als Artikel zum Lesen.", "One piece of news from Chirp, as an article to read."],
    gallery: ["Bilder aus Nils’ Projekten, mit Ordnern und einem Bildbetrachter.", "Pictures from Nils’ projects, with folders and a picture viewer."],
    music: ["Nils’ Tracks und Loops, mit Player und Beat-Maker.", "Nils’ tracks and loops, with a player and a beat maker."],
    terminal: ["Eine Browser-Simulation mit erfundenen Dateien.", "A browser simulation with fictional files."],
    trash: ["Was von alten Versionen der Seite übrig ist.", "What is left of old versions of the site."],
    mines: ["Minensuche auf einem kleinen Pixelfeld.", "Minesweeper on a small pixel board."],
    five: ["Errate das Wort mit fünf Buchstaben in sechs Versuchen.", "Guess the five-letter word in six tries."],
    profile: ["Dein Konto: Spiele, Abzeichen und Einstellungen.", "Your account: games, badges and settings."],
    admin: ["Nils’ Verwaltung für Inhalte der Seite.", "Nils’ admin for the site’s content."],
    "blog-edit": ["Der Editor für Beiträge und Texte.", "The editor for posts and texts."]
  };
  var api = { register: register, about: ABOUT, defs: defs, label: label, parse: parse, matches: matches, fmt: fmt, aria: aria, build: build, titles: TITLES, global: GLOBAL };
  root.NwebOSMenus = api;
})(typeof window !== "undefined" ? window : globalThis);

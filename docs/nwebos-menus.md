# NwebOS menu bars and shortcuts

Every app window has an XP menu bar (Datei/File, Bearbeiten/Edit, Format, Ansicht/View, app menus, Hilfe/Help). The
menus and their keyboard shortcuts come from one definition per app, so the label, the shortcut shown in the row,
`aria-keyshortcuts`, the shortcut list (F1) and the phone sheet can never drift apart.

| File | Role |
|---|---|
| `public/design/nwebos-menus.js` | Definitions per app (`register(key, fn(ctx))`), chord parsing, matching and labels, the shared tails, About texts. Pure, tested in `scripts/nwebos-unit.mjs`. |
| `public/design/nwebos.js` | Renders the bar (`renderBar`, `openMenu`), keyboard model, window keys (`windowKeys`), phone sheet (`phoneMenu`), shortcut list (`showShortcuts`), About (`showAbout`). |
| `public/design/nwebos-polish.css` | Rows with check column, label and right-aligned shortcut; XP hot row `#316ac5`; phone `⋯`; sheets. |
| `scripts/nwebos-menu-ui.py` | Browser checks (mouse, keyboard, window keys, F1, reader keys, phone sheet, owner rows). |

## Definition

```js
register("mines", function (ctx) {
  return { menus: [
    { id: "file", items: [{ id: "new", label: ["&Neues Spiel", "&New game"], keys: "F2", run: function () { ctx.$(".face").click(); } }] }
  ], extra: [[["Feld wechseln", "Move between cells"], "ArrowRight"]] };
});
```

- `label: [de, en]`, `&` before the access key (exactly one, unique per menu and language; checked by the unit test).
- `type`: `item` (default), `check`, `radio`, `sep`. `checked()`, `enabled()` and `visible()` read the DOM the app already keeps (`aria-pressed`, `hidden`), never a second state.
- `keys`: `Mod+KeyS`, `Alt+Shift+KeyL`, `Mod+Shift+Digit7`, `F2`, `Plus`, `Minus`, `ArrowLeft`, `n`, `/`, or `{ win, mac }`. Mod = Strg/Ctrl, ⌘ on a Mac. Letters with Alt and digits match the physical key, everything else the visible key, so German layouts work. AltGr (Ctrl+Alt) is never a shortcut.
- `scope: "bare"` = a plain key, only while no text field has focus. Only readers and games use plain keys (owner decision Q-45).
- `handled: true` = shown, bound elsewhere (the app's own handler or the shell). `native: true` = the browser's key (print, undo): shown, never bound.
- Admin rows use `visible: () => !!ctx.edit` (or `ctx.admin`): they are absent for visitors, not greyed.
- Shared tails come from `build()`: File › Close (Esc), View › Minimise (Alt+Shift+↓) and Maximise/Restore (Alt+Shift+↑), Help › Keyboard shortcuts (F1) and About … No requests at render time.

## Keys

| Key | Action |
|---|---|
| F10, Alt+Shift+M | activate the bar (no Alt-tap: the browser keeps its own Alt) |
| ←/→, Home/End | move between menu titles; with a menu open, switch menus |
| ↓/↑, Enter, Space | open a menu, move between rows (wraps, skips separators), run a row |
| a letter | the underlined access key runs its row; otherwise jump to the next row starting with it |
| Esc | closes the innermost thing first: menu, then the bar, then (as before) the window |
| Tab | closes the menu and leaves the bar |
| Alt+W / Alt+Shift+W | next / previous window |
| Alt+Shift+↓ / ↑ / X / H / S / L | minimise, maximise or restore, close, show desktop, Start menu, copy the page link |
| F1, ? | shortcut list of the focused window (the editor shows its own list on the writing pane) |

A command chosen in a menu runs with focus on its menu title, so a dialog it opens returns there; after a mouse click
a command that left focus on the menu hands it back to the window content.

## Phones

No bar under 701 px. The `⋯` caption button opens the same tree as a bottom sheet (menu titles as headings, 44 px rows,
check and radio state as `aria-pressed`, no Minimise/Maximise/shortcut rows). Readers list View first.

The phone dock (T-76, DESIGN.md "Phone dock") replaces the taskbar on phones: Start, Fenster/Windows, Suche/Search and
the clock (quick sheet). It is one toolbar: Tab enters it once, ←/→/↑/↓ and Home/End move between the slots, Escape
closes the Windows or quick sheet and returns to its slot. On a phone on its side wider than 700 px there is no Start
button and no launcher field: Search opens the Start menu at its search field, and is named "Suche – Startmenü" /
"Search – Start menu" there.

## New app checklist

1. Add a definition in `nwebos-menus.js` and an About sentence in both languages.
2. Run `node scripts/nwebos-unit.mjs` (access keys, chords, admin rows, both languages).
3. Add a browser check to `scripts/nwebos-menu-ui.py` if the app has its own keys.

# The editor

One window writes every text: blog posts, short texts and series chapters. Open it at [/blog/admin](https://nwebnotfound.dev/en/blog/admin). The list shows all of them, with a filter for the kind once there is more than posts.

It is one editor with one toolbar, the same shortcuts and the same behaviour. Only the storage differs, and the editor adapts to it. Nothing was migrated: posts stay in `blog_posts` (`/api/blog/admin`), short texts and chapters stay in `writing_items` (`/api/admin/writing`).

## What is the same

| | |
|---|---|
| Toolbar | Bold, italic, headings, link, picture, code, quote, bulleted and numbered list, and a button for the shortcut sheet. Every tool names its shortcut in its tooltip. On a phone behind **Format**. |
| Shortcuts | **Ctrl+B**, **Ctrl+I**, **Ctrl+K**, **Ctrl+E** and more, **Ctrl+S** save, **Ctrl+F** find, **F1** the sheet of all shortcuts. **⌘** on a Mac. See [Paste and shortcuts](#paste-and-shortcuts). |
| Find and replace | Literal text, previous and next match, replace one or all, with its own **Undo**. The browser's own undo keeps working for typing and toolbar buttons. |
| Preview | The server's sanitised renderer, side by side or as a full reading view. |
| Count | Words and reading time (200 words a minute) of the language you are editing. |
| Unsent text | Kept in this browser if a save fails, the window closes or a conflict stops it. Next time **Restore** or **Discard** appears. |
| Conflict | Every save sends the version it started from. A second tab that saved first makes this one stop with a banner: **Reload** or **Keep my version**. |
| Files | **Upload files…** (posts), **Update from file…** and **Save .md copy** work as described in [Markdown files](markdown-files.md). |

## What differs

| | Blog post | Short text, chapter |
|---|---|---|
| Fields in **Details** | address, topics, summary, cover, preview link | kind (Chapter or Short text), series, chapter number, address, topics |
| Draft | autosaves 1.5 s after the last change | autosaves 1.5 s after the last change, once title and address are valid |
| Live | autosaves too, the public post changes | **Save** or **Ctrl+S**. Typing stays local, because the text is public on save (D1 budget). |
| Withdraw | Withdraw, or back to draft | Back to draft |
| A chapter in a private series | | cannot be published. **Enable series…** appears in the details. |

A new short text or chapter is a private draft at once with a placeholder title; its address follows the title while it is a draft and until you edit the address, so publishing freezes it. Series are created and edited in **Admin › Writing & chapters**, which also keeps the file import for texts. Opening a text there hands it over to this window. The old address `/admin/writing/<id>` still works and does the same.

## Paste and shortcuts

All of this lives in the text field only (title, summary and the find box keep the browser's own keys). The logic is pure and has its own file, [public/design/editor-text.js](../public/design/editor-text.js), tested in Node by `scripts/editor-text-test.mjs`; the window only applies the result with one `insertText`, so **one Ctrl+Z undoes any of it**. Everything produced is syntax [src/markdown.js](../src/markdown.js) renders: there is no strikethrough, table or task list, so there is no tool or shortcut for them either.

### Paste

- **Ctrl+V** always works. Plain text lands at the caret exactly as copied (the browser's own paste, native undo). A bare picture on the clipboard opens the picture dialog; a picture next to text (Word, Excel) leaves the text.
- **Rich paste.** When the clipboard has `text/html` (a web page, Word, Google Docs, LibreOffice) it becomes Markdown: headings (h1 and h2 become `##`, h3 `###`, h4 to h6 `####`), bold, italic, links, bulleted and numbered lists (nested, a numbered list keeps its start number), quotes, inline code and code blocks (with a language class), paragraphs and horizontal rules. The HTML is parsed with `DOMParser` into an inert document that is never attached to the page, so nothing runs and no picture or tracker is fetched.
  - Dropped: scripts, styles, comments, hidden elements, forms and buttons, `<img>` (nothing, not even the alt text), strikethrough (not supported), underline, colours and fonts.
  - Links: only `http(s):`, `mailto:` and root-relative `/paths`. `javascript:`, `data:`, `//host`, `#anchors` and page-relative paths keep their text and lose the link. `(`, `)` and spaces in an address are percent-encoded.
  - Google Docs: the `<b id="docs-internal-guid-…">` wrapper is not bold; spans with `font-weight: 700` are. Word: its list paragraphs (`mso-list`, the ignored bullet span) become lists with their level; Word's junk is dropped. A heading ignores bold inside it.
  - A line break (`<br>`) becomes a paragraph break, because the renderer has no hard break. A table becomes one paragraph per row, cells separated by ` | `.
  - **Plain text wins** when the HTML adds nothing (same words as the plain text), when it asks for preformatted whitespace (code from an editor), when it is over 1.5 MB, or when conversion fails.
  - A multi-block paste (several paragraphs, a list, a heading) starts on its own line and is separated from the text around it by a blank line; a single paragraph is inserted inline.
- **Ctrl+Shift+V** pastes plain text only (the next paste after it, within two seconds).
- **An address pasted over selected text** makes a link: `[selection](https://…)`. Only a single `http(s)`/`mailto` address, a single-line selection, and not when the selection is itself an address or already inside a link.

### Formatting acts on the selection and toggles

- **Bold, italic, code** (`**x**`, `*x*`, `` `x` ``): a selection that already has the style, sits inside its markers or includes them is unwrapped, so the same key undoes it. The selection stays on the text, so pressing it again toggles. Spaces at the ends of a selection stay outside the markers. Several lines: each line's text is wrapped on its own (a blank line would end the style), list marks, quote marks and heading hashes stay outside.
- Bold next to italic uses the other marker character (`**_x_**`, `*__x__*`) because the renderer cannot read `***x***`.
- **No selection:** the word under the caret is wrapped (or unwrapped), the selection ends up on it; with no word, the markers and a selected placeholder word (`**fett**`) are inserted, so typing replaces it. Chosen because it is what Google Docs and most editors do, and a second press undoes it.
- **Link** (Ctrl+K): the selection (or the word) becomes `[text](https://)` with `https://` selected. A selected address becomes `[Text](address)` with `Text` selected; with nothing there, `[Text](https://)` with `Text` selected.
- **Headings, quote, lists** work on every selected line (a selection ending right after a line break leaves the next line alone): the same kind on all lines removes it, otherwise it is applied (a list kind replaces the other list kind; numbers count per indentation). On an empty line they insert the prefix and a selected placeholder. A caret without selection stays where it was in the line.

### Keys

Ctrl on Windows and Linux, ⌘ on a Mac (labels follow the platform).

| Key | Does |
|---|---|
| Ctrl+B / Ctrl+I / Ctrl+E | bold, italic, inline code |
| Ctrl+K | link |
| Ctrl+Shift+2 / 3 | heading 2, heading 3 (the labelled keys on Windows and Linux; on a Mac ⌥⌘2 / ⌥⌘3, since ⌘⇧3 is a screenshot) |
| Ctrl+Shift+0 | back to a paragraph (removes the heading) |
| Ctrl+Alt+2 / 3 / 0 | an unlabelled alias of the three above (not where AltGr types a character) |
| Ctrl+Shift+7 / 8 / 9 | numbered list, bulleted list, quote |
| Enter on a list or quote line | continues it (`-`, `*`, `+`, `1.`, `>`; a numbered list counts up); in the middle of an item it splits it; on an empty item it ends the list (an indented empty item steps out one level); inside a code fence and with Shift it is a plain Enter |
| Tab / Shift+Tab | indent / outdent list items (two spaces; the lines selected, or the caret's line) |
| Ctrl+V / Ctrl+Shift+V | rich paste / plain paste |
| F1 (Ctrl+/ where it needs no Shift) | the shortcut sheet (Esc or **Close** ends it, the focus returns to where it was) |
| Ctrl+S, Ctrl+F, Alt+Shift+F | save, find and replace, focus mode (unchanged) |

- **Digits use the physical key** (`event.code`), so Ctrl+Shift+7 works on a German keyboard, where Shift+7 types `/`. Because of that, **Ctrl+/ on a German layout is Ctrl+Shift+7** (numbered list). The sheet opens with **F1** or the keyboard button there.
- **AltGr** is Ctrl+Alt on Windows and types `{ } [ ] ² ³` on a German keyboard. Ctrl+Alt shortcuts stand aside when AltGr is down or the key produced another character, so typing `}` never turns into a heading. That is why the labelled heading keys are the Ctrl+Shift ones. On a Mac only ⌘ counts as the shortcut key, so Ctrl+B, Ctrl+E and Ctrl+K keep their Cocoa text-navigation meaning. An IME commit (keyCode 229, also Safari's Enter after compositionend) never continues a list.
- **Phone and tablet:** there is no keyboard, so the sheet shows what each toolbar button does instead; bold, italic and code buttons are `aria-pressed` while the selection (or the word at the caret) already has the style.
- **Tab never traps the keyboard.** It indents only a list item that has another list item above it and stops after one level below the item above (never past three levels). Outside lists, on the first item of a list, and when nothing can be indented, Tab keeps its job and moves the focus on. Shift+Tab outdents an indented item; on an unindented line it moves the focus back.
- **Not offered:** Ctrl+Shift+X strikethrough (the renderer cannot show it), Ctrl+U (underline does not exist in Markdown; the browser keeps it). Browser keys a page cannot override (Ctrl+T, Ctrl+W, Ctrl+N, Ctrl+Tab, Alt+F4) are not used. **Esc** in the text still closes the editor window like every NwebOS window (the unsent text is kept); an open sheet, find bar, dialog or focus mode takes the Esc first.

## Pictures in the text

Press **Image** in the toolbar, paste a picture (Ctrl+V) or drop a file on the text. A dialog asks for the file and an alt text, then puts `![alt](/api/img/<key>)` into the text where the cursor was. It works the same in posts, short texts and chapters, and the text must be open (every new text is a draft from the start, so it always is).

- The browser shrinks the picture to a JPEG, at most 1600 px wide and 2400 px high and 384 KiB, like a cover. The camera data of the original never leaves your computer. PNG and WebP are accepted as source.
- The server checks the JPEG itself (container, size, dimensions) and stores it in D1 (`content_images`, [migration 0033](../migrations/0033_content_images.sql)). The key is the SHA-256 of the bytes, so the same picture twice is stored once. At most 60 pictures per text. Deleting the post or text deletes its pictures.
- A picture is served to everyone only while the post is published or the text is live or archived (and its series is live). Until then only a signed-in admin, or a post's secret preview link, gets it (`private, no-store`; the preview page adds the token to each picture address). The key alone never opens a draft. A public picture is cached for a day (`public, max-age=86400`, revalidated with a cheap 304), so a picture of a post you withdraw can stay in a visitor's browser for at most a day.
- Only paths of exactly this form render as pictures (`/api/img/` and 64 lowercase hex characters). The Markdown renderer still ignores every other image address.
- Pictures that are no longer in the text stay stored until the text is deleted. Pictures in an uploaded `.md` file keep their `/content-assets/...` paths.
- The private preview link of a draft does not show these pictures to other people, because it carries no sign-in. Open the preview while signed in as admin.

## History

**History** (below the text, on a phone under **Details**) lists the earlier versions of the language on screen: date, title, word count and how many words more or fewer than the text in the editor. Click one to see a line diff against the editor (red goes away, green comes back, long unchanged stretches are folded). **Restore this version** asks once more (a live text is public on save), puts the version into the editor and saves it. That is an ordinary save, so the text it replaced is in the history too and the restore can be undone the same way. Escape closes the panel. It is admin only.

- Every save that changes the title or text of a language first keeps the text it replaces ([migration 0034](../migrations/0034_text_versions.sql), `text_versions`, [src/text-versions.js](../src/text-versions.js)), in the same D1 batch and only at the revision the editor saw, so a conflict or a taken address leaves nothing behind.
- To keep D1 writes low a language gets at most one version every five minutes, so a run of autosaves is one step back, not fifty. A restore always keeps the text it replaces. Only the newest 30 per post or text and language are kept, older ones are deleted when a new one is written. A text that was empty is not kept.
- Versions hold text and title only. Pictures, topics, address, series and status are not versioned, and neither is the summary of a post. A picture a version points to stays stored while the post or text exists.
- Deleting the post or text deletes its versions. They never reach a feed, a page or a public URL: the list and a single version are read through `/api/blog/admin/versions` behind the admin and Origin checks (`private, no-store`).
- Size: a version is a full copy of the text (a chapter is at most 150 000 characters), so one text with a long history can hold a few megabytes. The 30-version cap keeps that bounded. Apply migration 0034 before the release that contains it.

## Writing comfort

- **Outline** (the lines button in the toolbar): the headings of the text. Click one to put the caret there and scroll the text; the preview beside the text goes to the same heading. A `#` inside a code fence is not a heading. In a wide window (900 px and more) it stands beside the text and is open by default; in a narrower one it is a sheet over the text (rows of 44 px) that closes after a jump or with Escape. The two states are remembered apart while the window is open.
- **Preview beside the text** (the two-column button): live on a wide window, it scrolls with the text. Switch it off and the text gets the full width. The server renders the preview, so a preview nobody can see sends no request: on a phone the text view, with the preview switched off or in another pane, costs nothing; it renders when it is shown. The choice is kept in this browser. A phone has its own **Text / Preview** switch.
- **Focus mode** (the corners button, **Alt+Shift+F**): only the text, centred in a readable column, in a larger serif. The details, preview, outline and status bar go away; the toolbar is invisible until you hover it or tab into it, and the status text and Save stay. **Esc** or **Leave focus mode** ends it (Esc closes an open find bar or dialog first). On a phone the toolbar is hidden completely in focus mode. Motion is limited to a short fade of the toolbar and is off with reduced motion.
- **Chapter order**: under **Posts**, a series with at least two chapters gets a **Chapter order** panel. Drag a chapter to a new place, or use the arrows on each row (also **Alt+↑ / Alt+↓** on the row; the arrows are the way on a touch screen). Nothing is stored until **Save order**. A note appears when a published chapter would move: its number is part of its public address (`/writing/<series>/<n>`), so old links to it then point at another chapter, and the saved reading progress of that series is reset.

### How the order is stored

`POST /api/admin/series/<id>/reorder` with `{ from: [ids as the editor saw them], order: [ids as wanted] }` (admin, same-origin, `no-store`). Chapter numbers become 1..n in that order, which also closes gaps. The unique index on (`series_id`, `chapter`) is checked row by row, so the chapters that move first step out of the way (+1000, above the 999 limit) and then take their number, all in one D1 batch (one transaction). Only the chapters whose number changes are written (their `version` goes up, so an open editor on one of them sees a conflict instead of overwriting; an open editor window adopts the new number itself). The last statement of the batch fails on purpose if the result is not exactly the wanted order, which happens when a chapter was added, moved or deleted after the editor looked; that rolls everything back and answers 409 (`conflict`), and the panel reloads. `from` that differs from the stored order is a 409 as well. One `admin_log` row (`reorder`, with the previous order) is written; there are no migrations.

## Addresses

- `/blog/admin` the list
- `/blog/admin/<uuid>` a post
- `/blog/admin/writing/<id>` a short text or chapter

## Not here yet

Backlinks and a vault view are deliberately not planned. Creating and editing series (title, status) is still done in **Admin › Writing & chapters**.

# The editor

One window writes every text: blog posts, short texts and series chapters. Open it at [/blog/admin](https://nwebnotfound.dev/en/blog/admin). The list shows all of them, with a filter for the kind once there is more than posts.

It is one editor with one toolbar, the same shortcuts and the same behaviour. Only the storage differs, and the editor adapts to it. Nothing was migrated: posts stay in `blog_posts` (`/api/blog/admin`), short texts and chapters stay in `writing_items` (`/api/admin/writing`).

## What is the same

| | |
|---|---|
| Toolbar | Bold, italic, headings, link, image path, code, quote, list. On a phone behind **Format**. |
| Shortcuts | **Ctrl+B** bold, **Ctrl+I** italic, **Ctrl+K** link, **Ctrl+S** save, **Ctrl+F** find and replace. **⌘** on a Mac. |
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

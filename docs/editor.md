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

A new short text or chapter is a private draft at once with a placeholder title; its address follows the title until you edit the address. Series are created and edited in **Admin › Writing & chapters**, which also keeps the file import for texts. Opening a text there hands it over to this window. The old address `/admin/writing/<id>` still works and does the same.

## Addresses

- `/blog/admin` the list
- `/blog/admin/<uuid>` a post
- `/blog/admin/writing/<id>` a short text or chapter

## Not here yet

Pictures inside the text, version history, a distraction-free mode and reordering chapters. Backlinks and a vault view are deliberately not planned.

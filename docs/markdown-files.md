# Import a Markdown draft

Use the **Blog editor** for a post or **Writing & chapters** for a short text or a chapter. Choose **Import…** and select one file. Your browser reads it locally so you can check the title, language, address and text before you save.

**Saving creates a new, private draft.** If the address or chapter number is taken, choose another one. Publish separately when you’re ready. Your original file stays on your device.

## Keep a local copy

Open a post, chapter or short story. Select the language you want to keep. Choose **Save .md copy** in the Blog editor footer or next to the language buttons in Writing. On a phone, choose **Details** in the Blog editor first. The download includes the current editor text, even before autosave. Choose the other language and download again to keep both versions.

The file contains text and descriptive fields only. Covers stay on the site. Saving a copy leaves publication and preview links unchanged. Importing that copy creates a new draft and requires a free address and, for chapters, an unused chapter number.

## Edit a chapter

The word count and estimated reading time follow the language you’re editing. On a phone, choose **Format** to open the toolbar. **Preview** shows the rendered text. Select a phrase and use **Ctrl+B**, **Ctrl+I** or **Ctrl+K** to make it bold, italic or a link. On a Mac use **⌘** in place of **Ctrl**. For a link, fill in the destination after `https://`.

## Start with a note

Save your note as UTF-8 with a `.md`, `.markdown`, `.mdown` or `.txt` extension. You can select an individual Markdown note from an Obsidian vault. The maximum file size is 600 KiB. Each editor also has limits on the length of the title, text and tags.

```markdown
# A last train home

I recorded the door chime just before the train left.

## First take

The brakes were louder than the chime.
```

The first plain `#` heading becomes the title if it’s the first line with text. The editor leaves formatted headings, code and later headings in the draft. With no title, it suggests one from your filename. For example, `last-train.en.md` suggests **last train** in English. Language hints can end in `.de`, `-de` or `_de` for German, and `.en`, `-en` or `_en` for English.

If the file gives no language hint, the editor uses the language of the interface. **English imports also fill the German fields with a copy of the English text.** This gives German readers a fallback. You can replace that copy with your German translation before publishing.

Only the text comes across. Check any links that point to other notes in your vault. Add a blog cover separately in the [blog editor](blog-and-news.md#adding-a-picture).

## Optional details at the top

You can add a small block of fields called *front matter*. Put `---` on the very first line and again on its own line before the text. Leave field names flush left. Each field is optional.

### Blog post

```markdown
---
title: "Field recording: the last train"
summary: What I kept from a rainy evening at the station.
slug: last-train
language: en
tags: [music, field-recording]
---

I nearly deleted this take.
```

### Chapter

```markdown
---
title: Das leere Abteil
lang: de
kind: story
series: nachtzug
chapter: 3
slug: das-leere-abteil
tags:
  - Reise
  - Bahnhof
---

Am Fenster lag noch ein aufgeschlagenes Buch.
```

For a chapter, check the selected series and chapter number before saving. You can use a series name such as `series: Der Nachtzug` or its short address. If you’re starting a new series, choose that option in the import window. For a standalone short text, use `kind: short` and leave out `series` and `chapter`.

## Publish a chapter

An imported series starts private. In its chapter editor, choose **Enable series…** and confirm. All drafts stay private. Choose **Publish** on the individual chapter when you’re ready. Use the reading link below the address to check the published version. The reader has a **Copy link** button.

If you hid an older series with previously published chapters, use **Writing & chapters → Edit series**. Check the chapter list before switching the series back to **Live**. If earlier publications would become visible, the editor asks before restoring them. To take just one chapter down, choose **Withdraw** in its editor.

## Field guide

- **Title** — `title` takes priority over a heading. A matching plain first heading is removed once so it doesn’t appear twice. Set `keep_heading: true` to keep it. The editor adds this line when you save a copy that starts with a heading.
- **Summary** — use `summary` or `description` for a blog post.
- **Language** — use `language` or `lang`, with `de` or `en`. This takes priority over the filename.
- **Address** — use lower-case letters from a to z, digits and single hyphens for `slug`. Leave out the domain and slashes.
- **Series** — use the name or short address in `series`, up to 80 characters.
- **Chapter** — use a whole number from 1 to 999 for `chapter`.
- **Tags** — use a list in square brackets or one dash per line, as shown above.

Keep each value on one line. For a single quote inside a single-quoted value, write it twice, as in `'Nils''s notebook'`. Put comments on separate lines starting with `#`. Use each field just once, including aliases. If the editor reports a problem with the header, check the closing dashes, quotes and brackets.

Other fields, including publication status, dates, IDs, file paths and preview links, are skipped. Check the preview for missing details. You can always leave the header out and fill in the fields yourself.

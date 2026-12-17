# Publish a Markdown file

Write in Obsidian or any text editor. Keep your original file there. You can finish the whole upload and review without typing into a website editor.

1. For a post, open the [editor](https://nwebnotfound.dev/en/blog/admin) (see [the editor](editor.md)). For a short story or chapter, open [Writing & chapters](https://nwebnotfound.dev/en/admin/writing). Both open their text in the same editor.
2. Choose **Upload files…** or drop one or more files on the list. Review the title, language and text. For a chapter, check the series and number.
3. Choose **Create draft**. The first screen after saving shows the reading preview. Your draft stays private. A private Blog preview link gives anyone with the link access to that post.
4. Choose **Publish** when you’re ready. A new series also needs to be enabled once. Enabling an empty series leaves every draft private.

## Bring in several chapters

Select the Markdown files together. The site reads one at a time in selection order. Each **Create draft** saves only the current file. **Skip file** moves on without saving. **Finish** leaves the remaining files on your device and opens the last text you saved. No draft is published by this process.

Use the same `series` in related files. If you leave out `chapter`, the form suggests the next number, including chapters saved a moment ago. An existing chapter or post can be compared or skipped. **Update from file…** on a specific item still takes one file.

## Replace a saved version

Choose **Update from file…** on the saved item and select your revised note. If you use **Upload files…** and the address or chapter number matches, choose **Compare…** to review that item. Nothing updates by filename alone.

- **Changes** marks removed lines with a minus and new lines with a plus. **Saved** and **File** show each complete version.
- Select the language to update. The other language stays untouched unless the two are identical and you select **Update both matching languages**. A heading or title can replace the old title. A filename on its own won’t rename an existing post.
- Keep the address, cover, chapter number, series and publication date. Tags and the Blog summary change only if you select them.
- Choose **Save changes** for a private version. For a public version choose **Update live…** and then **Update now**. Changes become public at that second confirmation. If someone saved a newer version while you were reviewing, compare again first.

## Obsidian notes

Only the selected files are read. There is no folder access, background sync or upload of linked notes. In Markdown outside code, `%%private comments%%` and `![[local embeds]]` are omitted, `[[Folder/Note|a label]]` becomes `a label`, and a link to another local Markdown note keeps its visible text. Ordinary web links remain links. An unclosed private comment blocks the import.

Check the local preview before saving. Code and plain `.txt` files keep literal text, including comment markers. Keep private details out of the filename, title and visible text. Add a blog cover separately in the [blog editor](blog-and-news.md#adding-a-picture).

## Keep a local copy

Open a post, chapter or short story. Select the language you want to keep. Choose **Save .md copy** in the editor footer. On a phone, choose **Details** first. The download includes the current editor text, even before autosave. Choose the other language and download again to keep both versions.

The file contains text and descriptive fields only. Covers stay on the site. Saving a copy leaves publication and preview links unchanged. You can revise this copy in Obsidian and send it back with **Update from file…**.

## Optional edits on the website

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

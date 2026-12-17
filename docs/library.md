# Bibliothek (the library at /writing)

One shelf with covers (2:3): "Continue reading" on top, then configurable categories (default Harutronic, Card Bound, More writing). A tile opens the book page, the book page opens the reader. Decision and rules: `docs/creative-hub-plan.md`, section "Bibliothek". Code: `src/library.js` (data), `src/library-pages.js` (HTML), `src/library-routes.js` (routes), `src/library-env.js` (test hook).

## The shelf: Continue reading and categories

Code: `src/library-shelf.js` (validation, default, assignment, Continue list; pure), `src/library-pages.js` (`shelfWindow`), editor `editShelf()` in `public/design/nwebos-admin.js` (Verwaltung > Bibliothek-Regal, `/admin/shelf`).

- **Continue reading** (up to 6, most recent first, hidden when empty). Signed in: from `blog_reads` (keys `writing:`, `haru:`, `cb:`, `blog:`), rendered by the server; the tile links to the chapter where the reader stopped and says "Kapitel n von N" or "n %". Guest: the server only sends a hidden placeholder and every tile carries `data-keys`/`data-urls`; `initShelf` in `nwebos-apps.js` builds the section from the positions the reader saved in `localStorage` (`nwebos.pos.<key>` fraction, `nwebos.at.<key>` time of the last scroll). Without JavaScript and without an account nothing is visible. A text counts as finished at 98 %, then it leaves the list.
- **Categories** are one `site_blocks` row, key `library.shelf`, language `*` (no new table, no binding). Without a row the default applies. Per category: `id`, `title` and `note` in German and English (a missing English title uses the German one), `hidden`, `sources` (`site`, `haru`, `cardbound`), `items` (explicit references `series:<slug>`, `text:<slug>`, `haru:<id>`, `cb:<id>`) and `tags`. Caps: 12 categories, 60 characters title, 240 note, 100 items, 12 tags. Exactly one category has `rest: true`, it is last and cannot be hidden.
- **Assignment**: a book sits in exactly one category: explicit item first, then tag, then source, each in category order; everything else lands in the rest category, so nothing disappears. A hidden category takes its books off the shelf (their addresses keep working). An empty category is not drawn. A source that is down or not live yet shows its honest link inside the category that lists it.
- **Saving**: `PATCH /api/admin/home/library.shelf` with `{ lang: "*", version, data: { categories } }`, same rules as the other blocks: admin only, same origin, 400 for invalid data, 409 with the current data for a stale version, no write when nothing changed. The shelf reads the row through the 60 s site data cache (purged by a save).

## Sources

- **Nils**: `writing_series` and `writing_items` in D1. Addresses, RSS GUIDs, EPUB paths and deep links are unchanged.
- **Harutronic**: only what HaruReader publishes. The manifest is `content-manifest.json` on its GitHub Pages site, each text is the Markdown file named by `path`. Items with `published:false`, `listed:false`, `comingSoon` or a future `releaseAt` are skipped. The texts are English and carry a content warning: it is shown on the tile, the book page and before the text, and the German interface says the text is in English. Credit line: Harutronic / HaruReader, with a link to the original.
- **Card Bound**: `/updates/library.json` on the game's site (`{books:[{id,title,summary,publishedAt,url,cover,chapters:[{id,title,paragraphs}]}]}`). While it does not answer, the section shows one honest link to the game's library and no books. The library on the game's site keeps existing; this is an additional way to read, and every book links to the original.

## Caching and cost

At most one subrequest per source per hour: the manifest, each Haru text and the Card Bound JSON are kept in `caches.default` for an hour. A failure is remembered for five minutes, so a dead source costs one fetch per window, not one per visit. Each fetch has a 4 second timeout and a size cap. Nothing is written to D1, no new tables or bindings exist.

## Failure behaviour

A source that does not answer, times out, is too large or returns something malformed shows "Gerade nicht erreichbar / Not reachable right now" with a link to the original. It never produces a 500, and the other sections of the shelf stay intact.

## Safety

External HTML is never trusted. Haru Markdown goes through the sanitiser in `src/markdown.js` on the server; Card Bound paragraphs are escaped plain text. Card Bound cover and link URLs must match the game's host and a strict pattern, otherwise the book gets a blank cover or no link.

HaruReader writes markup for its own reader into the files. `cleanHaruBody` in `src/library.js` removes it before rendering, so the text starts with the story: the `<!-- ambient: ... -->` mood cues, the leading `# Title` (this reader shows the title itself) and the leading `> **Content warning:** ...` quote (shown in the warning box instead; its text is the last fallback after the frontmatter and the manifest). Scene breaks (`* * *`) stay and render as a divider. The files on HaruReader are not changed.

## Covers

- A real cover (400x600 JPEG) is used when one is registered. Otherwise the book gets a blank cloth cover drawn in SVG with the title and author as real text. The cloth colour (one of three) is chosen by a hash of the slug (`clothIndex`), so a book keeps its colour.
- Card Bound's 96x80 pixel plate is shown framed on a blank cloth cover, rendered pixelated.
- **Add a cover for a Haru item**: put a 400x600 JPEG in `public/content-assets/covers/` and add one line to `HARU_COVERS` in `src/library.js`, keyed by the HaruReader item id.
- **Add a cover for one of Nils' series or texts**: set its cover in the studio editor (see `docs/editor.md`); without one it gets the blank cover.

## Reading

Chapter list, "n of N", previous/next, left and right arrow keys, font size, width and theme (kept in `localStorage`), and resume position. Progress keys: `writing:<s>:<n>`, `haru:<id>` and `cb:<id>:<n>`. Everything works without JavaScript.

## Tests

`scripts/library-unit.mjs` runs on fixtures. The e2e starts `scripts/library-fixture-server.mjs` on loopback and passes `LIBRARY_FIXTURE_ORIGIN` through `.dev.vars`; only a loopback origin is accepted and nothing in `wrangler.jsonc` sets it. No test touches the network. The browser check is `scripts/nwebos-library-ui.py`.

## Reader typography (real-text pass)

Checked against the four real HaruReader texts (served from a scratch fixture tree outside the repo). The reader sets a drop cap only when the text opens with a letter and the first paragraph is at least 90 characters (`leadClass` in `src/library-pages.js`); a quotation mark or a one-liner gets small capitals on the first line instead. `* * *` (rendered as `<hr>`) is a centred ornament. A Haru text whose manifest entry has `sequenceId` and `sequenceOrder` offers the next text of that series at the end.

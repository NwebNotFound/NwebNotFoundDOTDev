# Gallery

The Gallery window (`/gallery`) shows pictures from Nils' projects in an XP Explorer folder view with a Picture and Fax Viewer style viewer. Part 1 (T-99) is the data model and the public app; part 2 is the owner's administration in the Verwaltung (see [Verwaltung](#verwaltung)).

| File | Role |
|---|---|
| `migrations/0035_gallery.sql` | `gallery_artworks`, `gallery_images`, `gallery_collections` (additive, local only until Nils says yes) |
| `src/gallery.js` | Built-in folders and pictures, visibility, the D1 query, picture and wallpaper routes, upload helpers (`sniffImage`, `stripMetadata`) |
| `public/design/gallery-view.js` | The views as pure functions, used by the Worker (first view, no-JS page) and the window (every next view) |
| `public/design/nwebos-gallery.js`, `nwebos-gallery.css` | The window module: navigation without requests, zoom, pan, swipe, slideshow, favourites, copy link, wallpaper |
| `public/design/nwebos-menus.js` (`gallery`) | Menus and keys |
| `src/gallery-admin.js` | The owner-only API `/api/admin/gallery/…`, the Chirp note and `announceDue` (cron) |
| `public/design/gallery-upload.js` | Upload limits and the pure upload decisions (title from file name, address, tags, pixel-art and animation detection, sizes), shared by Worker and window |
| `public/design/gallery-admin.js` | The Gallery section of the Verwaltung (loaded only for the owner), styles in `nwebos-admin.css` |
| `scripts/gallery-unit.mjs`, `scripts/gallery-ui.py`, `scripts/gallery-admin-unit.mjs`, `scripts/gallery-admin-ui.py` | Tests (unit with the real SQL in `node:sqlite`; browser via `scripts/e2e.mjs`) |

## Addresses

| Address | Shows |
|---|---|
| `/gallery`, `/en/gallery` | Folders and featured pictures |
| `/gallery?q=…&tag=…` | Search and tag filter (also without JS, a GET form) |
| `/gallery?fav=1` | Favourites (needs JS: they live in the browser) |
| `/gallery/<folder>` | One folder |
| `/gallery/<folder>/<picture>` | The viewer. Prev/next stay in that folder. |
| `/gallery/wallpapers/<picture>` | The same picture inside the Wallpapers folder. Its canonical address is its own folder. The address is the slug alone, so the admin refuses a second wallpaper with an address another wallpaper (built-in ones too) already uses; if one slips through, the first one wins there and the other stays in its own folder. |
| `/api/gallery/img/<key>` | A picture from D1 (public artwork only) |
| `/api/gallery/wall/<folder>/<picture>` | 302 to the picture, while it is public and allowed as a wallpaper |

Unknown folders, unknown pictures, empty placeholder folders and anything not public are the 404 window.

## Folders

Built in (code, `COLLECTIONS`): Cyberpunk, Card Bound, NwebOS, Landscapes, Personal, Wallpapers. Placeholders that stay hidden until they hold a public picture: My Card Bound Collection, Capribi, Harutronic. Wallpapers also gathers every picture from other folders that may be used as a wallpaper. More folders can be added as rows in `gallery_collections` (`hidden = 1` hides the folder and everything in it).

The built-in pictures are files the site already serves (`BUILTIN`, not listed in the Verwaltung): the desktop wallpapers (meadow, Hillside Studio, phone versions), the cat app icon, the phone icon sheet and the Card Bound desktop card. Nothing is written to production for them. Their wallpaper button picks the matching existing desktop paper (`meadow`, `studio`). Downloads are off for all of them (Q-50 default). The artist field is empty until Nils names one.

## Who sees what

An artwork is public when it is not deleted, its folder is shown, and either `status = 'published'` (with `publish_at` empty or past) or `status = 'scheduled'` with a past `publish_at`. `draft` and `withdrawn` are never public. The rule exists once in SQL (`PUBLIC_SQL`) and once in JS (`isPublicRow`); the unit test checks they agree on every fixture row.

Only public artwork reaches the page HTML, the JSON the window uses, the og tags, the picture route, the wallpaper route and the gallery search. There is no gallery feed, sitemap or site-search entry for single pictures yet, so nothing else can leak.

A picture file (`gallery_images`) is served only while a public artwork uses it as thumbnail or display picture, or as original with `download_ok = 1`. The site keeps no originals, so an allowed download is the display copy (with its real file extension). Keys are the SHA-256 of the bytes, so a cached copy is never wrong, only perhaps no longer allowed. Browsers keep a picture for an hour (`public, max-age=3600`, ETag = key) and the edge for ten minutes (Cache API, `max-age=600`). Withdrawing, trashing, deleting or hiding the folder removes it from pages at once (after the 30 s list memo) and drops the edge copies in the data centre the owner's request runs through; elsewhere an edge copy lasts at most ten minutes, and a browser that already loaded the picture may show it for up to an hour. The wallpaper redirect is cached for ten minutes.

## Storage

Pictures are stored in D1 like the editor's pictures (`content_images`, migration 0033): SHA-256 key, bytes in their own table, public only through a public owner. A separate table is needed because `content_images` requires a post or text as owner and only holds JPEG up to 384 KiB; pixel art needs lossless PNG and animations GIF or WebP. A row holds at most 1,900,000 bytes (D1 limit 2 MB). No R2 (creative hub plan: own PC, no R2). Uploads strip metadata twice: the browser re-encodes, and the Worker runs `stripMetadata` (JPEG APP1/APP13/comments, PNG text/time/EXIF chunks, GIF comments, WebP EXIF/XMP) on every stored file, tested in `gallery-unit.mjs` and `gallery-admin-unit.mjs`.

## Window

- Folder pane on the left (a strip on phones), thumbnails on the right, XP status bar. Without JS this is a plain page; the zoom, slideshow, favourites, share and wallpaper buttons are hidden there.
- Viewer: the picture fitted to the stage. Pixel art scales by whole numbers with `image-rendering: pixelated`. Zoom with the wheel, a pinch, the buttons or `+` `-` `0` `1`; drag to pan; double-click toggles fit; swipe sideways for prev/next.
- Keys (all in the menu definition, so the menu, F1 and the phone sheet list them): ← → prev/next, `+` `-` `0` `1` zoom, `p` slideshow, `f` full screen, `i` info panel, `s` favourite, `/` search, Alt+Shift+L copy link.
- Slideshow: 4.5 s per picture, 7 s and no fade with reduced motion. It waits while the tab is hidden or the window minimised and stops on any other navigation.
- Animated work shows its still thumbnail under the system's reduced-motion setting (a `<picture>` source, also without JS) and under the site's own setting (the module).
- Favourites: `localStorage["nwebos.gallery.fav"]`. Signed in, they travel in the `desk` sync namespace as `g:<folder>/<slug>` cells next to the wallpaper (docs/profile-sync.md).
- Set as wallpaper: built-in pictures use the existing desktop paper; other pictures store `g:<folder>/<slug>` (or `gp:` for pixel art). The desktop loads `/api/gallery/wall/…`; if the picture is withdrawn the blue colour shows.
- Moving between folders and pictures costs no request: the page carries the public data as JSON and `gallery-view.js` renders the next view.

## Cost

One D1 batch (two small SELECTs, no BLOBs) per gallery page, kept 30 s per Worker instance. Pictures: one indexed lookup plus the BLOB on a cache miss, a lookup only for a 304, nothing on an edge-cache hit. No polling, no timers outside the slideshow.

Administration: the list is one batch without BLOBs (sizes come from `length()`), an upload is one request and one batch, a save one batch; the order is one statement per folder. The hourly cron adds one indexed SELECT for due Chirp notes. Picture work happens in the owner's browser, not in the Worker (no image service, free tier).

## Verwaltung

**Verwaltung › Galerie** (`/admin/gallery`, also **Galerie verwalten …** in the Gallery window's Go menu) is for the site owner only: the Verwaltung's admin check plus `PIXELWAND_OWNER_DISCORD_ID`, like Studio. Everyone else gets the 404 window and a 404 from the API. Every write needs the site's own `Origin` and counts against a per-isolate guard of 120 writes a minute. Admin answers are `private, no-store`; the owner's previews of drafts come from `/api/admin/gallery/img/<key>` (`private`, never a shared cache).

### Upload

Drop pictures on the box or choose them (PNG, JPEG, WebP, GIF, up to 30 at once, up to 40 MB each). Nothing is sent until **Upload**. In the browser, before anything leaves the PC:

| Picture | Becomes |
|---|---|
| Pixel art (at most 2048 px and 256 colours) | Lossless PNG at its native size; a nearest-neighbour thumbnail when it is larger than 400 px (otherwise it is its own thumbnail); kind `pixel` |
| Photo or illustration | WebP at quality 0.82 (lower steps if needed), long side at most 1600 px, plus a 400 px WebP thumbnail; JPEG where the browser cannot write WebP (Safari); kind `illustration` |
| Animated GIF or WebP | Kept as it is (so it stays animated) up to 1.5 MB and 1600 px, plus a still WebP thumbnail; kind `animated` |

The orientation is applied (`imageOrientation: "from-image"`), and re-encoding on a canvas drops EXIF, GPS and every other text block. The list shows each file's size before and after, its pixel size and the detected kind. The title comes from the file name (`neon_street-02.png` → "Neon street 02"), the address from the title, the date from the file's date, the folder is the one that is open. Every upload is a **draft**; the Worker ignores any other status in the upload.

The Worker checks everything again: it sniffs the bytes, strips metadata (JPEG: APP1/APP13/APP3-12/APP15 and comments, also between progressive scans, and everything after the end of the image such as appended thumbnails, MPF or motion-photo data; GIF: comments, plain text and application blocks except the loop), checks the pixel size the header declares and the file size, and stores the copies under their SHA-256 (the same bytes are stored once). A taken address gets `-2`, `-3` ….

### Limits and storage

`public/design/gallery-upload.js` `LIMITS`: display copy 1.5 MB, thumbnail 200 KB, one request 1.8 MB, all gallery pictures together 200 MB (D1's free plan allows 500 MB per database; the rest stays for the site), at most 500 artworks in all, trash included (`507 too_many`; the public pages and the admin list read that many rows). An upload body is read with a cap, so a request without `Content-Length` cannot make the Worker buffer more than 1.8 MB. The top of the section shows the gallery's use, the number of files and, when D1 reports it, the size of the whole database. A full budget refuses new bytes (`507 storage_full`); re-using stored bytes still works. The originals stay on Nils' PC and in his Google Drive; the site never stores them (`original_key` stays empty).

### Editing

Each picture: title and description in German and English, folder, address, tags, artist, created on, kind, source in both languages, and:

- **Visibility**: Draft, Scheduled (with a date and time in the browser's time zone), Published, Withdrawn. Published keeps its first publication time. A scheduled picture appears at its time on the next page build (within 30 s).
- **Feature**, **Allow as desktop wallpaper**, **Allow download** (the web copy).
- **Announce in Chirp once it is public**: one What's new entry (`changelog`, area `website`, label New, `source = gallery:<id>`), titled "Neu in der Galerie: …" / "New in the Gallery: …", text from the description or a sentence naming the folder. It is written when the picture is public: at once, or for a scheduled picture by the hourly cron (and whenever the owner opens the section). Withdrawing, trashing or unticking turns the entry back into a draft, so it leaves Chirp and every feed with the picture; publishing again brings the same entry back. Deleting for good removes it. Gallery pictures have no feed of their own.
- **Ctrl+S** saves, **Esc** goes back to the list (the Verwaltung's keys).

Folders: **New folder** adds a row to `gallery_collections` (name and description in both languages, address). Extra folders can be renamed and hidden; the built-in folders live in code and cannot be renamed here. Hiding a folder takes the Chirp entries of its pictures back to draft (and drops their edge copies); showing it again writes them once more.

Order: drag a row, use its arrows, or **Alt+↑ / Alt+↓** on a row. The order saves half a second after the last move (`POST /api/admin/gallery/order`, the whole folder in one statement).

### Safe delete

A public picture must be withdrawn first. **Move to trash** hides it (`deleted_at`) and keeps everything; the **Trash** folder lists it. **Restore** brings it back as Withdrawn. **Delete for good** works only from the trash, asks once more, and removes the row, its hidden Chirp entry and every picture file no other artwork uses. Every publish, withdraw, trash, restore, delete and folder change is written to `admin_log` (section `gallery`).

### API

All under `/api/admin/gallery`, owner only: `GET` (everything incl. drafts and trash, folders, use, limits), `POST /artworks` (multipart: `meta` JSON, `display`, optional `thumb`), `GET|PATCH|DELETE /artworks/<id>` (PATCH needs the `updated_at` it started from, else 409; DELETE needs `{ confirm: <address> }` and the trash), `POST /artworks/<id>/trash|restore`, `POST /order`, `POST /collections`, `PATCH /collections/<slug>`, `GET /img/<key>`.

## Not built yet

Related literature beyond plain links (the API keeps `links`, the editor does not show them). A link from the Chirp entry to the picture (release entries have no link field; the text names the folder). Sitemap entries (the site has no sitemap).

# Gallery

The Gallery window (`/gallery`) shows pictures from Nils' projects in an XP Explorer folder view with a Picture and Fax Viewer style viewer. This is part 1 (T-99): the data model and the public app. Uploading and editing in the Verwaltung come in part 2.

| File | Role |
|---|---|
| `migrations/0035_gallery.sql` | `gallery_artworks`, `gallery_images`, `gallery_collections` (additive, local only until Nils says yes) |
| `src/gallery.js` | Built-in folders and pictures, visibility, the D1 query, picture and wallpaper routes, upload helpers (`sniffImage`, `stripMetadata`) |
| `public/design/gallery-view.js` | The views as pure functions, used by the Worker (first view, no-JS page) and the window (every next view) |
| `public/design/nwebos-gallery.js`, `nwebos-gallery.css` | The window module: navigation without requests, zoom, pan, swipe, slideshow, favourites, copy link, wallpaper |
| `public/design/nwebos-menus.js` (`gallery`) | Menus and keys |
| `scripts/gallery-unit.mjs`, `scripts/gallery-ui.py` | Tests (unit with the real SQL in `node:sqlite`; browser via `scripts/e2e.mjs`) |

## Addresses

| Address | Shows |
|---|---|
| `/gallery`, `/en/gallery` | Folders and featured pictures |
| `/gallery?q=…&tag=…` | Search and tag filter (also without JS, a GET form) |
| `/gallery?fav=1` | Favourites (needs JS: they live in the browser) |
| `/gallery/<folder>` | One folder |
| `/gallery/<folder>/<picture>` | The viewer. Prev/next stay in that folder. |
| `/gallery/wallpapers/<picture>` | The same picture inside the Wallpapers folder. Its canonical address is its own folder. |
| `/api/gallery/img/<key>` | A picture from D1 (public artwork only) |
| `/api/gallery/wall/<folder>/<picture>` | 302 to the picture, while it is public and allowed as a wallpaper |

Unknown folders, unknown pictures, empty placeholder folders and anything not public are the 404 window.

## Folders

Built in (code, `COLLECTIONS`): Cyberpunk, Card Bound, NwebOS, Landscapes, Personal, Wallpapers. Placeholders that stay hidden until they hold a public picture: My Card Bound Collection, Capribi, Harutronic. Wallpapers also gathers every picture from other folders that may be used as a wallpaper. More folders can be added as rows in `gallery_collections` (`hidden = 1` hides the folder and everything in it).

The built-in pictures are files the site already serves (`BUILTIN`): the desktop wallpapers (meadow, Hillside Studio, phone versions), the cat app icon, the phone icon sheet and the Card Bound desktop card. Nothing is written to production for them. Their wallpaper button picks the matching existing desktop paper (`meadow`, `studio`). Downloads are off for all of them (Q-50 default). The artist field is empty until Nils names one.

## Who sees what

An artwork is public when it is not deleted, its folder is shown, and either `status = 'published'` (with `publish_at` empty or past) or `status = 'scheduled'` with a past `publish_at`. `draft` and `withdrawn` are never public. The rule exists once in SQL (`PUBLIC_SQL`) and once in JS (`isPublicRow`); the unit test checks they agree on every fixture row.

Only public artwork reaches the page HTML, the JSON the window uses, the og tags, the picture route, the wallpaper route and the gallery search. There is no gallery feed, sitemap or site-search entry for single pictures yet, so nothing else can leak.

A picture file (`gallery_images`) is served only while a public artwork uses it as thumbnail or display picture, or as original with `download_ok = 1`. Public answers are cached for a day (`public, max-age=86400`, ETag = key, edge cache through the Cache API). Withdrawing a piece therefore removes it from pages at once (after the 30 s list memo) and from caches within a day.

## Storage

Pictures are stored in D1 like the editor's pictures (`content_images`, migration 0033): SHA-256 key, bytes in their own table, public only through a public owner. A separate table is needed because `content_images` requires a post or text as owner and only holds JPEG up to 384 KiB; pixel art needs lossless PNG and animations GIF or WebP. A row holds at most 1,900,000 bytes (D1 limit 2 MB). No R2 (creative hub plan: own PC, no R2). Part 2 enforces upload limits and strips metadata with `stripMetadata` (JPEG APP1/APP13/comments, PNG text/time/EXIF chunks, GIF comments, WebP EXIF/XMP), tested in `gallery-unit.mjs`.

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

## Not in part 1

Upload, editing, ordering, featured selection, safe delete and recovery, storage view and limits, Chirp announcement (part 2, Verwaltung). Related literature beyond plain links. Sitemap entries (the site has no sitemap).

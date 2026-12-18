# Blog, Chirp and RSS

The Blog editor and Writing both accept [Markdown files](markdown-files.md). Review the file, then choose **Create draft**. Publishing is a separate step.

English readers can subscribe to [Blog in English](https://nwebnotfound.dev/en/blog/feed.xml). [The original subscription](https://nwebnotfound.dev/blog/feed.xml) keeps its existing German links. The English feed falls back to the original for posts without an English body. Both use the current published cover, if any, and support conditional requests.

**Dates and language in the Blog feed.** Every item has a `pubDate`: the first publication, else the time of the last change, else creation; an item never prints `null`. (Until 18 Dec every item did: the full time was handed to a day-only formatter. GUIDs and titles were never affected.) `dc:language` is the language of the text served, found from its words (`detectLang` in `src/blog.js`), not from the column: English text in a German field says `en`. The channel `<language>` stays the feed's own language. Only the Blog feed had this fault; the Chirp, What's New, topic and "Your feed" feeds build their dates from the stored timestamp.

**A post is an article page.** `/blog/<slug>` (and `/en`) is a document, like a news article: one `<article>` with h1, byline (Nils), `<time>`, cover, summary as lede, body, tags and neighbours, `BlogPosting` JSON-LD and `og:`/`article:` tags, no desktop script. That is what a feed reader (Feeeed, Safari Reader, Readability) shows. The desktop reader window (reactions, reading progress, contents) is `/blog/<slug>?view=desktop`, the page the shell fetches for its own windows (request header `x-nwebos-section`) and the page of a draft preview (`?preview=`). The page has a link "Open in the NwebOS desktop".

## Adding a picture

Open the [blog editor](https://nwebnotfound.dev/en/blog/admin) and open a post. Choose **Cover** next to Summary. On a phone, open **Details → Cover**. Drop a JPEG, PNG or WebP into the dialog or use **Choose picture**.

The editor shows the proposed size and a local preview. Write a short description for people using screen readers. **Apply** saves the picture. **Cancel** leaves the post alone. If the post is already live, applying a picture or removing it changes the public post immediately.

- The editor recompresses the picture locally as a JPEG up to 1440 × 960 and 384 KiB. It leaves out camera metadata and flattens transparency on white. Keep your original file.
- A cover is optional. The blog crops a thumbnail for the list. The reader and full preview show the picture at its original proportions.
- When you share a published post, the website supplies its title, summary and optional cover. Use the link button in the reader to share the current language. Reading apps choose their own layout and may keep an older preview until they refresh.
- **Cover → Remove → Remove picture** leaves the text intact. To change only the description, edit the field and press **Apply**. The stored JPEG stays byte-for-byte identical.
- A private preview link also grants access to the matching picture. Changing the link invalidates the old one. Withdrawal removes public access to the post and cover on the next request. People can still keep copies they already downloaded.

## Writing and publishing

**Ctrl+F** or **Cmd+F** in the editor opens Find and Replace. Search is literal. Use **Full preview** to read the current language. **Posts** lets you filter and sort entries and open the live page of a published one.

Text autosaves while you write. Editing a published post updates the live text. To revise privately, return the post to draft first. A conflict means another tab saved a different version. Compare your unsaved text before choosing which version to keep.

A confirmed public edit refreshes open Blog, reader and search windows in the same browser. Only a change notification crosses tabs. A visitor using a different browser gets current posts on a new visit.

## Reading the blog

The Blog window is the blog's own profile in Chirp's look (Nils preferred it to an early-browser frame). On top: the banner, the cat, **Nils' Blog** with the official mark, `@blog`, the tagline, the number of posts and the latest day, **Open in Chirp** (opens `/chirp/@blog`) and **RSS**. Below: the categories as Chirp-style tabs, then search, the monthly **Archive** and tags. A post opening in the list's window takes its place and size.

- Each post is a timeline row: the cat, Nils with the mark, `@blog`, day, reading time and category; the title, the excerpt, the cover as a large picture (posts without a cover show none), its tags (a tag filters the list) and the actions **Read post**, the blog's own heart count and **Copy link**. Giving a heart, star or sun happens in the post; Chirp's own heart button works only inside Chirp, so the list does not show it.
- The reader keeps the reading column, the bar with **All posts**, text size, language and link. Its head is a Chirp post (cat, Nils, `@blog`, day, reading time), then the title and tags. At the end: the author box (About me, @blog in Chirp, RSS), **Read next** (up to three posts with the same category or tags, then the newest) and Older/Newer.
- Without JavaScript the same pages work: tabs, search, archive and tags are one normal form or plain links (`/blog?q=…&topic=…&tag=…&month=YYYY-MM`) filtered on the server. Addresses, feed GUIDs and dates did not change.
- Cost: the list makes the same single read as before. The reader reads the published list once for Older, Newer and Read next.

## Chirp

[Chirp](https://nwebnotfound.dev/en/chirp) replaces the What’s New and Guestbook windows. It is one timeline: Card Bound articles, blog posts, music, writing, the pixel wall, website and Minecraft server releases and guestbook posts, newest day first. Each post shows its source’s picture and name, its text and plain actions underneath.

A Gallery picture can announce itself here: **Verwaltung › Galerie** writes one What’s new entry (“Neu in der Galerie: …”) when the picture goes public and turns it back into a draft when the picture is withdrawn ([gallery.md](gallery.md#editing)).

Filter words above the timeline narrow it down. Each has its own address and works without JavaScript, because the server hides the other posts:

- **All** (`/chirp`) shows everything.
- **Following** (`/chirp?f=following`) shows the sources a visitor follows (see below).
- **Games** (`/chirp?f=games`) shows Card Bound in its original English.
- **Music** (`/chirp?f=music`) shows Studio releases. A track or loop plays right in the timeline, one at a time across Chirp. Nothing loads before Play. Without JavaScript the browser’s own player is shown.
- **Reading** (`/chirp?f=reading`) shows blog posts and writing.
- **Updates** (`/chirp?f=updates`) shows website, server and pixel wall releases with their labels and pull request links.
- **Guestbook** (`/chirp?f=guestbook`) shows only visitor posts.

When one source publishes three or more items on the same day, the timeline shows one post such as “Card Bound: 16 updates”. Select **Show all** to open the items in place.

Three icons on the right open the tools:

- **Search** (`/chirp?tab=search&q=words`) searches names, titles and texts of every post, including guestbook posts. It works without JavaScript.
- **Saved** (`/chirp?tab=saved`) lists posts a visitor marked with the bookmark. The list stays in that browser (`nwebos.chirp.saved`) and is never sent to the server.
- **Subscribe (RSS)** (`/chirp?tab=rss`) lists every existing feed with a copy button. The guestbook has no feed.

### Profiles

Each official source has its own profile page in the same Chirp window. A filter shows posts only; it no longer carries profile cards.

| Handle | Address | Shows |
|---|---|---|
| `@nwebos` | `/chirp/@nwebos` | website releases, the Minecraft server and the pixel wall |
| `@music` | `/chirp/@music` | Studio releases |
| `@blog` | `/chirp/@blog` | blog posts |
| `@writing` | `/chirp/@writing` | writing |
| `@cardbound` | `/chirp/@cardbound` | Card Bound articles (English) |

All also exist under `/en/`. The handles are a fixed table (`HANDLE` in `src/chirp.js`), never taken from the address. A name or picture on any post opens that profile. In the window this is a history entry with no request: the five profiles are already in the page, hidden, and the window shows one plus the rows of its sources. **Back to Chirp**, the browser’s Back button and a filter leave the profile; Back to Chirp restores the filter the visitor came from and returns focus to the link that opened it.

The header has a banner, a picture, the name with the official mark, the handle, a short text, three numbers and the actions **Follow** (JavaScript only; a note in the visitor’s browser, `nwebos.chirp.follow`), the source’s own page, **RSS** and **Copy link** (JavaScript only). The numbers come from the timeline already loaded: posts (`30+` when the source’s newest 30 are all there, never an invented total), hearts (left out until heart data exists) and the latest date. There is no follower count: that needs a server counter and Nils’ decision. Banner and emblem use existing art (the meadow wallpaper cropped per profile, the app icon at 4x) until the banners of A-9 exist.

One post per profile can be pinned. The pin shows as a real row (same look as the timeline, labelled Pinned) at the top of the header; its hearts and replies stay on the row in the timeline, so each post has one set of buttons. `chirp.pins` accepts `website`, `cardbound`, `blog`, `music` and `stories` (entry ids `release-<n>`, `cardbound:…`, `blog-<slug>`, `music-<id>`, `stories-<id>`). The Verwaltung pins only website and Card Bound posts so far. A withdrawn entry shows no pin.

A profile page costs what `/chirp` costs: the same public timeline read. No new table, no extra query, and opening a profile in the window makes no request.

Head tags are per profile: title `Blog (@blog) · Chirp · NwebOS`, the bio as description, canonical and language alternates on `/chirp/@blog`, the existing share card, and the profile’s feed as an alternate link. An unknown handle is a 404 window. `/chirp/@Blog` and `/chirp/@blog/` redirect (301) to the lowercase address without a slash.

**Name and mark.** The official mark and the name are one inline run (`chirpName` in `src/chirp.js`, `.ch-nm`). The mark is 1.2 cap-heights tall and sits between the lowercase and the capital centre of the name’s own font, so it follows any size, zoom or fallback font. The name link has no underline at rest; a 1px underline appears on hover (fine pointers only) and on keyboard focus, which also gets the 2px ring.

Every post with an ID has its own address, `/chirp?post=<id>`. Guestbook posts use `gb-<number>`. The link icon copies it. Opening it shows All, opens the group and marks the post. A post that has been withdrawn or has left the list gets a short note instead.

### Posting, replies and hearts

The composer sits above the timeline. Signed out, it explains that posts and Discord names are public and offers **Sign in with Discord**. Signed in, it asks “What’s on your mind?”. Turnstile loads when the field is first used, not when Chirp opens. Each Discord account can post at most three times in ten minutes. A fourth gets a friendly wait message, and the draft stays in the field. Moderation in [Admin](https://nwebnotfound.dev/en/admin/guestbook) is unchanged. With the Guestbook filter on, **Edit** opens it.

Signed-in visitors can reply to and heart every post, Nils’ own posts included. A reply goes through the same composer. A line above the text names the post, and **Cancel** or Escape returns to a new post. A reply to a guestbook post is stored with `parent_id`. A reply to an official post is stored with `about` set to that post’s ID and appears under it. If that post leaves the timeline, the reply stays as a guestbook post marked “Replying to an older post”. After posting, Chirp reloads the timeline and shows the new post, switching to All if a filter hid it.

Old addresses still work. `/changelog` and `/guestbook`, with or without `/de` or `/en`, redirect permanently to Chirp. `?tab=guestbook` opens the Guestbook filter, `?tab=changelog` opens Updates, and `?area=website|music|blog|stories|cardbound` redirects (301) to that source’s profile, `?area=server` and `?area=pixelwall` open Updates. A link with `?post=` always shows the post. An old `…?f=reading#prof-blog` link opens the profile once the page has loaded (the server cannot see the fragment); without JavaScript it shows the filter. Links to a day, such as `/changelog#2026-12-16`, open All at that day. Windows saved in a browser before Chirp reopen as Chirp. The feeds, `/api/changelog`, `/api/guestbook`, Admin and [mc.nwebnotfound.dev/changelog](https://mc.nwebnotfound.dev/changelog) keep their addresses.

Apply `migrations/0028_blog_covers.sql` once before the release. It adds a separate table to the existing D1 database. The regular schema check verifies its columns before deploying the Worker.

## What appears automatically

Chirp and the What’s New [RSS feed](https://nwebnotfound.dev/en/changelog/feed.xml) use the same public timeline. Published posts, playable Studio releases and published writing link to the original item. Release notes (website, Minecraft server, pixel wall, and notes filed under blog, music or writing) link to their own article page, `/chirp/post/<id>` (see below). Each source contributes up to 30 entries. The feed contains the newest 30 combined, one item per entry, including items that the timeline groups. The browser checks the open Chirp window on focus and every two minutes. It keeps the last readable version during connection failures.

- A live release note dated after today (Europe/Berlin) stays off Chirp, the API and both feeds until that day.

- Creating or editing a draft does not publish an announcement. Private FL Studio files, previews, hidden series, archived stories and withdrawn releases stay out of automatic entries.
- Keep the existing German and English release notes in each website pull request under **Changelog**. Use **none** for internal work. GitHub validates the text.
- A successful production run of `bash scripts/deploy.sh` publishes notes from merged pull requests included in the deployed revision. A dry run, a failed upload or a merge by itself makes no website announcement.
- If the Worker deployment succeeds but publishing the notes fails, rerun `node scripts/publish-changelog.mjs --remote --deployed-head <full-deployed-commit>` from a checkout containing the deployed history. Verify the commit against the deployment log. The publisher preserves editor changes and withdrawn notes, and reuses the same source ID on retry.
- Manual release notes remain available in Admin. Use them for updates that have no post or deployment of their own.
- Choose one area from `site`, `mc`, `blog`, `music`, `stories` or `pixelwall` in the PR block. Add a separate `type: new`, `type: improved` or `type: fixed` line when appropriate. Admin offers the same labels. The area decides the Chirp filter: `site`, `mc` and `pixelwall` land in Updates, `blog` and `stories` in Reading, `music` in Music. Readers can share a view such as `/en/chirp?f=music`.
- Editing a new release preserves its feed identity. The upgrade keeps the old feed identifiers for unchanged entries. Two distinct entries can share a day and title.

### News articles and what a feed reader shows

Each release note has a page of its own: `/chirp/post/release-980`, `/en/chirp/post/release-980`. It is a plain document, not the desktop (T-97, Nils read it in Feeeed): a Luna window on the wallpaper with the article in a white reading well, a blue bar with NwebOS, Chirp and `DE | EN`, and **Open in the NwebOS desktop** (`/chirp?post=<id>`) underneath. It loads only `public/design/nwebos-article.css` and the theme script, no shell, so Safari Reader, Feeeed and other reader views convert it, and it works without JavaScript. The article (`newsPost` in `src/nwebos-apps.js`, page in `newsDocument`, `src/nwebos.js`) is one `<article>`: the title (`h1`), the byline (the source, linked to its Chirp profile, the date in the page language, the type), then in one block the source's share picture (with width, height and alt text) and real paragraphs, the pull request and **More in Chirp**. It has no other posts, no visitor posts and no replies. Title, description, canonical, `og:*` (`og:type` article), `article:published_time`, `article:author` and a schema.org `NewsArticle` (JSON-LD) belong to the entry. The article stays inside `#apps > section.app[data-app=chirp-post]`, so the shell can still open the address as a window.

The text of a release note is written from what the release stores, nothing else (`newsStory`):

- **Lede:** the subline of the PR's `## Changelog` block as a sentence (a lower-case first word gets a capital, a missing full stop is added), one paragraph per line.
- **Facts:** type, source and day, e.g. "An improvement for NwebOS, released on 18 December 2026.", and the pull request with its link when there is one. Entries that come from the Minecraft changelog mirror add that they are also in the changelog on mc.nwebnotfound.dev.
- **About the source:** one sentence per source in Nils' words, from the Projects folder and the share cards (`NEWS_ABOUT`).

A release only stores a title and one subline, so an article is short (about 350 to 450 characters). A longer text would need a longer changelog block and a place to store it; see T-97 in the plan.

- The ID is the entry's permanent ID, the same one `/chirp?post=` uses. The old Minecraft changelog mirror has no ID. Its entries use their day-and-title slug, the one in their feed GUID (`2026-11-06-neue-startseite`). Titles differ by language, so the slug of the other language redirects (302) to the matching entry, and these pages have no language alternates.
- A publication ID (`blog-…`, `music-…`, `stories-…`, `cardbound:…`) redirects (302) to its own page. Drafts, withdrawn and future entries, guestbook posts (`gb-…`) and unknown IDs are a 404 window.
- Cost: the page reads the same public timeline as the feeds. A release note needs only the changelog rows, other IDs the publications too. It adds no query and no table. Cache headers are the same as Chirp's.

Every news feed item (combined, topic and Your feed, RSS and Atom) carries:

- a clean summary sentence (`description`, Atom `summary`) for the reader's grey line, at most 240 characters: a release's lede, a blog post's own summary,
- the source as author (`dc:creator`, Atom `author`),
- the article as HTML (`content:encoded`, Atom `content`), like any news site's item: the picture first (`<figure>`), then paragraphs. A release note carries the same lede, facts and source paragraph as its page, then **Read on nwebnotfound.dev**, the pull request and **More in Chirp**. A blog post carries its summary and cover (`blog_covers`, through `/api/blog/cover`), its reading time, when it was published and a link to the post, never its body. Music and writing carry their line (track and BPM, series and chapter), when they were published and a link. Card Bound articles carry the game's first paragraph and cover,
- a picture: `media:content` and `media:thumbnail`, plus an `enclosure` with the real file size (`SHARE_BYTES` in `src/share.js`, checked by `scripts/feed-unit.mjs`). It is the source's share picture or a Card Bound article's own cover.
- The channel has the NwebOS cat as its icon (`<image>`, Atom `icon`/`logo`).

Titles, GUIDs, Atom IDs and dates did not change. `scripts/fixtures/feed-identity.json` holds them as they were before this change, and `scripts/feed-unit.mjs` compares every feed variant against it.

## Feeds by topic

Music, the pixel wall and NwebOS (website changes) each have a feed of their own, at `/changelog/music/feed.xml`, `/changelog/pixelwall/feed.xml` and `/changelog/nwebos/feed.xml`. Add `/en` in front for English. Each lists the newest 30 entries of that source. An entry has the same permanent ID as in the combined feed. The guestbook has no feed.

**Your feed** (Chirp, Following): what a visitor follows, as one feed. Follows live in the browser (`nwebos.chirp.follow`, and the `chirp` sync namespace when signed in), so the address carries them: `/chirp/feed.xml?f=blog,music` (RSS) and `/chirp/atom.xml?f=blog,music` (Atom), with `/en` in front for English. `f` is a comma list of `blog`, `cardbound`, `music`, `pixelwall`, `server`, `stories`, `website`. Only the canonical address is served (sorted, no repeats, no other parameters, no `/de/`); anything else answers `301` to it, so one selection is one cache entry. An unknown source, the guestbook or an empty selection answers `400`. Entries, permanent IDs, dates and links come from the same rows as the other news feeds (`changelogFeed` in `src/nwebos-apps.js`), newest 30; drafts, future posts and visitor posts are never in it. Cache: `public, max-age=120, s-maxage=120` with an ETag, and the Worker keeps the answer in the Cloudflare cache for two minutes, so a withdrawn entry can stay in this feed for up to that long (the other news feeds revalidate on every request). Nothing about the visitor is stored on the server. The address changes when the visitor follows or unfollows, so the dialog says to add it to the feed app again. In Chirp, **Following → Your feed** opens the Subscribe sheet with that address (copy, open in a feed app, Feedly, Inoreader, Atom link); it only shows with JavaScript and at least one followed source that has a feed.

## Card Bound

[Chirp for Card Bound](https://nwebnotfound.dev/en/chirp/@cardbound) shows articles from the [public game feed](https://cardbound.nwebnotfound.dev/feed.xml) in their original English. The same articles enter the [German](https://nwebnotfound.dev/changelog/feed.xml) and [English](https://nwebnotfound.dev/en/changelog/feed.xml) What’s New feeds. Their links, dates and permanent IDs match the originals. The Blog and Writing feeds remain separate.

The **RSS** tab in Chirp lists the game’s feed for all updates and its topic feeds (news, patch notes, cards, expansions, lore and stories). **File → Subscribe** opens the combined What’s New feed. Choose **Games** to see only the game. The [game’s updates page](https://cardbound.nwebnotfound.dev/updates) has every article.

Publish or withdraw articles in the game. The main site checks its public RSS on demand, with a two-minute cache per Cloudflare location. No login, scheduled import, database copy or manual announcement is needed. If the game feed is unavailable, the site continues to serve its own news and checks the game again on a request after 20 seconds. Tests on localhost do not contact production.

## First deployment with release labels

Apply `migrations/0029_changelog_type.sql` once before the release. The added column is nullable. Earlier versions of the site can still read the existing timeline.

## First deployment with covers

Apply `migrations/0028_blog_covers.sql` once before the release. It adds a separate table to the existing D1 database. The regular schema check verifies its columns before deploying the Worker.

## Guestbook replies and hearts

A reply is an ordinary row in `entries` with `parent_id` set (one level). Reports, hiding, the limit of three posts per ten minutes, the data export and account deletion therefore apply to replies too. Hiding an entry hides its replies, deleting it deletes them. Hearts live in `entry_hearts`, one per account and entry. The count is public, who left a heart is not. Neither reaches RSS or Discord.

Apply `migrations/0030_guestbook_replies.sql` once before the release. It is additive. An earlier version of the site can still read the table, but lists replies as ordinary entries.

## Hearts and replies on official posts

Hearts on official posts live in `post_hearts`, one per account and post ID (`release-<n>`, `blog-<slug>`, `music-<id>`, `stories-<slug>` or `cardbound:updates:<slug>`). An account can give at most 2000. The count is public, who left a heart is not. The data export lists them as `chirp_hearts`, and account deletion removes them. Neither hearts nor replies reach RSS or Discord.

The timeline, hearts and reply counts come from one public read. The open window refreshes it on focus and every two minutes with an ETag, so an unchanged timeline costs a 304 and no rendering in the browser. The hearts an account gave are fetched once per visit, not on every refresh.

Apply `migrations/0031_chirp_posts.sql` once before the release, after a fresh backup, with `d1 execute --remote --file`. It adds the column `entries.about` and the table `post_hearts`. Nothing existing changes. An earlier version of the site ignores both. Until the migration is there, Chirp shows no heart or reply buttons on official posts.

## First deployment with pictures in the text

Apply `migrations/0033_content_images.sql` once before the release (additive: one new table and indexes). `scripts/schema-check.sh` verifies the columns before deploying the Worker. The table holds JPEG BLOBs, so it is part of every D1 export (see `docs/BACKUP.md`).

Apply `migrations/0034_text_versions.sql` too (additive: one table `text_versions`, one index). It keeps the text each save replaces, at most 30 per post or text and language, and is read only through the admin editor (`docs/editor.md`, History).

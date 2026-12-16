# Blog, Chirp and RSS

The Blog editor and Writing both accept [Markdown files](markdown-files.md). Review the file, then choose **Create draft**. Publishing is a separate step.

English readers can subscribe to [Blog in English](https://nwebnotfound.dev/en/blog/feed.xml). [The original subscription](https://nwebnotfound.dev/blog/feed.xml) keeps its existing German links. The English feed falls back to the original for posts without an English body. Both use the current published cover, if any, and support conditional requests.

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

## Chirp

[Chirp](https://nwebnotfound.dev/en/chirp) replaces the What’s New and Guestbook windows. It has six tabs, and each has its own address:

- **Home** (`/chirp`) lists publications: Card Bound articles, blog posts, music, writing and the pixel wall. When one source publishes three or more items on the same day, Home shows one row such as “Card Bound · 16 updates”. Select it to expand the items in place. Home shows no pull request numbers.
- **Changelog** (`/chirp?tab=changelog`) lists website and Minecraft server releases with their labels and pull request links.
- **Guestbook** (`/chirp?tab=guestbook`) shows the latest entries. Visitors sign in with Discord to write one. Turnstile and moderation in [Admin](https://nwebnotfound.dev/en/admin/guestbook) are unchanged. Each Discord account can post at most three entries in ten minutes. A fourth gets a friendly wait message, and the draft stays in the field.
- **RSS** (`/chirp?tab=rss`) lists every existing feed with a copy button. The guestbook has no feed.
- **Search** (`/chirp?tab=search&q=words`) searches the titles and texts listed on Home and Changelog. Guestbook entries are never searched. It works without JavaScript.
- **Saved** (`/chirp?tab=saved`) lists entries a visitor marked with **Save**. The list stays in that browser (`nwebos.chirp.saved`) and is never sent to the server.

Choosing **Card Bound** on Home or **Website** on Changelog shows that source's official profile: banner, picture, a short text, its links and its feed. **Follow** is a note in the visitor's browser (`nwebos.chirp.follow`). When a followed source has something newer, its button gets a dot until the visitor opens it. There is no account, no follower count and no request.

Every entry with a feed ID has its own address, `/chirp?post=<id>`. **Link** under the source tag copies it. Opening it selects the right tab, opens the group and marks the entry. An entry that has been withdrawn or has left the list gets a short note instead.

Old addresses still work. `/changelog` and `/guestbook`, with or without `/de` or `/en`, redirect permanently to the matching Chirp tab and keep `?area=`. Links to a day, such as `/changelog#2026-12-16`, open the tab that has that day. Windows saved in a browser before Chirp reopen as Chirp. The feeds, `/api/changelog`, `/api/guestbook`, Admin and [mc.nwebnotfound.dev/changelog](https://mc.nwebnotfound.dev/changelog) keep their addresses.

## What appears automatically

Chirp and the What’s New [RSS feed](https://nwebnotfound.dev/en/changelog/feed.xml) use the same public timeline. Published posts, playable Studio releases and published writing link to the original item. Each source contributes up to 30 entries. The feed contains the newest 30 combined, one item per entry, including items that Home groups. The browser checks the open Chirp window on focus and every two minutes. It keeps the last readable version during connection failures.

- A live release note dated after today (Europe/Berlin) stays off Chirp, the API and both feeds until that day.

- Creating or editing a draft does not publish an announcement. Private FL Studio files, previews, hidden series, archived stories and withdrawn releases stay out of automatic entries.
- Keep the existing German and English release notes in each website pull request under **Changelog**. Use **none** for internal work. GitHub validates the text.
- A successful production run of `bash scripts/deploy.sh` publishes notes from merged pull requests included in the deployed revision. A dry run, a failed upload or a merge by itself makes no website announcement.
- If the Worker deployment succeeds but publishing the notes fails, rerun `node scripts/publish-changelog.mjs --remote --deployed-head <full-deployed-commit>` from a checkout containing the deployed history. Verify the commit against the deployment log. The publisher preserves editor changes and withdrawn notes, and reuses the same source ID on retry.
- Manual release notes remain available in Admin. Use them for updates that have no post or deployment of their own.
- Choose one area from `site`, `mc`, `blog`, `music`, `stories` or `pixelwall` in the PR block. Add a separate `type: new`, `type: improved` or `type: fixed` line when appropriate. Admin offers the same labels. Home shows a filter for each source that has entries. Readers can share a view such as `/en/chirp?area=music`.
- Editing a new release preserves its feed identity. The upgrade keeps the old feed identifiers for unchanged entries. Two distinct entries can share a day and title.

## Feeds by topic

Music, the pixel wall and NwebOS (website changes) each have a feed of their own, at `/changelog/music/feed.xml`, `/changelog/pixelwall/feed.xml` and `/changelog/nwebos/feed.xml`. Add `/en` in front for English. Each lists the newest 30 entries of that source. An entry has the same permanent ID as in the combined feed. The guestbook has no feed.

## Card Bound

[Chirp for Card Bound](https://nwebnotfound.dev/en/chirp?area=cardbound) shows articles from the [public game feed](https://cardbound.nwebnotfound.dev/feed.xml) in their original English. The same articles enter the [German](https://nwebnotfound.dev/changelog/feed.xml) and [English](https://nwebnotfound.dev/en/changelog/feed.xml) What’s New feeds. Their links, dates and permanent IDs match the originals. The Blog and Writing feeds remain separate.

The **RSS** tab in Chirp lists the game’s feed for all updates and its topic feeds (news, patch notes, cards, expansions, lore and stories). **File → Subscribe** opens the combined What’s New feed. On Home, choose **Card Bound** to see only the game. The [game’s updates page](https://cardbound.nwebnotfound.dev/updates) has every article.

Publish or withdraw articles in the game. The main site checks its public RSS on demand, with a two-minute cache per Cloudflare location. No login, scheduled import, database copy or manual announcement is needed. If the game feed is unavailable, the site continues to serve its own news and checks the game again on a request after 20 seconds. Tests on localhost do not contact production.

## First deployment with release labels

Apply `migrations/0029_changelog_type.sql` once before the release. The added column is nullable. Earlier versions of the site can still read the existing timeline.

## First deployment with covers

Apply `migrations/0028_blog_covers.sql` once before the release. It adds a separate table to the existing D1 database. The regular schema check verifies its columns before deploying the Worker.

## Guestbook replies and hearts

A reply is an ordinary row in `entries` with `parent_id` set (one level). Reports, hiding, the limit of three posts per ten minutes, the data export and account deletion therefore apply to replies too. Hiding an entry hides its replies, deleting it deletes them. Hearts live in `entry_hearts`, one per account and entry. The count is public, who left a heart is not. Neither reaches RSS or Discord.

Apply `migrations/0030_guestbook_replies.sql` once before the release. It is additive. An earlier version of the site can still read the table, but lists replies as ordinary entries.

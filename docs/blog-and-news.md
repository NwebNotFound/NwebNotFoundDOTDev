# Blog and What’s New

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

## What appears automatically

[What’s New](https://nwebnotfound.dev/en/changelog) and its [RSS feed](https://nwebnotfound.dev/en/changelog/feed.xml) use the same public timeline. Published posts, playable Studio releases and published writing link to the original item. Each source contributes up to 30 entries. The feed contains the newest 30 combined. The browser checks the active window on focus and every two minutes. It keeps the last readable version during connection failures.

- Creating or editing a draft does not publish an announcement. Private FL Studio files, previews, hidden series, archived stories and withdrawn releases stay out of automatic entries.
- Keep the existing German and English release notes in each website pull request under **Changelog**. Use **none** for internal work. GitHub validates the text.
- A successful production run of `bash scripts/deploy.sh` publishes notes from merged pull requests included in the deployed revision. A dry run, a failed upload or a merge by itself makes no website announcement.
- If the Worker deployment succeeds but publishing the notes fails, rerun `node scripts/publish-changelog.mjs --remote --deployed-head <full-deployed-commit>` from a checkout containing the deployed history. Verify the commit against the deployment log. The publisher preserves editor changes and withdrawn notes, and reuses the same source ID on retry.
- Manual release notes remain available in Admin. Use them for updates that have no post or deployment of their own.
- Choose one area from `site`, `mc`, `blog`, `music`, `stories` or `pixelwall` in the PR block. Add a separate `type: new`, `type: improved` or `type: fixed` line when appropriate. Admin offers the same labels. The optional Music, Writing and Pixel Wall filters appear when they have entries. Readers can share a view such as `/en/changelog?area=music`.
- Editing a new release preserves its feed identity. The upgrade keeps the old feed identifiers for unchanged entries. Two distinct entries can share a day and title.

## Card Bound

[What’s New for Card Bound](https://nwebnotfound.dev/en/changelog?area=cardbound) shows articles from the [public game feed](https://cardbound.nwebnotfound.dev/feed.xml) in their original English. The same articles enter the [German](https://nwebnotfound.dev/changelog/feed.xml) and [English](https://nwebnotfound.dev/en/changelog/feed.xml) What’s New feeds. Their links, dates and permanent IDs match the originals. The Blog and Writing feeds remain separate.

Choose **Card Bound RSS** in What’s New for just the game, or **File → Subscribe** for the combined feed. In the timeline, choose **Card Bound** under **More** when several optional filters are present. The [game’s updates page](https://cardbound.nwebnotfound.dev/updates) offers individual topics.

Publish or withdraw articles in the game. The main site checks its public RSS on demand, with a two-minute cache per Cloudflare location. No login, scheduled import, database copy or manual announcement is needed. If the game feed is unavailable, the site continues to serve its own news and checks the game again on a request after 20 seconds. Tests on localhost do not contact production.

## First deployment with release labels

Apply `migrations/0029_changelog_type.sql` once before the release. The added column is nullable. Earlier versions of the site can still read the existing timeline.

## First deployment with covers

Apply `migrations/0028_blog_covers.sql` once before the release. It adds a separate table to the existing D1 database. The regular schema check verifies its columns before deploying the Worker.

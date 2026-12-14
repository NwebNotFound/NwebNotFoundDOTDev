# NwebNotFound Studio

Open [Studio](https://nwebnotfound.dev/en/admin/studio) using the owner's Discord account. The site checks the session, the verified admin link and the configured owner on every admin request. A signed-out visitor goes to Discord. Other accounts cannot access Studio. Visitors can use [Music](https://nwebnotfound.dev/en/music) without signing in.

## From FL Studio to a release

1. **Save FLP** stores a private project file. Keep your local projects, samples and plug-ins backed up. A project file alone cannot play in a browser and cannot be published through Studio.
2. In FL Studio use **File → Export**. Export a full WAV if you want to offer the mix for download or use stems. For a stream alone Studio also accepts MP3, M4A, FLAC and Ogg. Playback of compressed formats depends on the listener's browser.
3. For stems, export the same full-song range with **Split mixer tracks**. Select up to eight WAVs from that export. Check the mix and stems have the same starting point, sample count and sample rate. Give each stem a useful name. Loops use a WAV of 90 seconds or less.
4. Pick **Upload track** or **Upload loop**, add the files and details, then **Upload privately**. If the upload is interrupted, select its incomplete entry and reselect the original files in the original order. Files are checked locally before resuming.
5. Check the draft audio. Enter the usage terms for every download, including credit, commercial use, raw redistribution and Content ID. Confirm you have the right to publish the recording and separately redistribute each download. Click **Publish**. A loop can be linked to a published track.
6. **Withdraw** removes the item from the site and disables public media requests. You can edit a withdrawn release and republish. Delete only after withdrawing and saving your own backup.

The per-file limit is 192 MiB. Combined stems may total 216 MiB. Studio reserves the whole upload against its 4 GiB cap, including incomplete uploads. The account shares a [5 GB free SQLite allowance](https://developers.cloudflare.com/durable-objects/platform/pricing/) across Durable Objects. The cap leaves headroom for database pages and other objects. Daily request and compute limits also apply. An owner should keep original exports separately.

## Picking a mix for phones

- **MP3** is a compact option for streaming. A **PCM WAV** mix also allows stems and a free mix download.
- **M4A, Ogg and FLAC** depend on the browser and the codec used for the export. For these and MP3, Studio offers streaming only. Switching from WAV to a compressed mix excludes the stems, download permission and terms from that upload. Switching back before uploading restores your selections.
- If the browser can’t preview a local file, Studio can read timing from common MP3, M4A, Ogg Vorbis, Opus and FLAC exports. This is a duration check. Listen to the private copy before publishing. The original bytes stay intact.
- When a listener’s browser reports no format support, the track link and release details are still available. Choose **Copy link** and open it in a different browser. If the browser advertises support but playback fails, you can retry.

## Listening on a phone

Open [Music](https://nwebnotfound.dev/en/music) and tap **Play**. You can try the beat maker even before any songs are available. The pattern and the WAV it plays stay on your device.

- After an interruption, tap **Play** again to continue. If a browser blocks its audio engine, **Retry** can start the native player with a fresh tap.
- When the browser controls output volume, use the device buttons or the in-app **Mute** button. The desktop sound switch controls interface effects.
- A phone that cannot play a private preview inline can still download the file after the owner signs in.

## Optional public GitHub downloads

Only use this for stems you intend to keep public. It is separate from direct uploads.

1. Open a published track in Studio. In **Free up space with GitHub Releases**, download each named stem WAV and the original all-stems ZIP. Save your own backup.
2. Create a public [studio-files release](https://github.com/NwebNotFound/studio-files/releases/new). Use the exact tag shown or the next version of that tag. Attach the unchanged files with their original names. Do not upload drafts, FLPs, secrets or uncleared material. Publish the release on GitHub.
3. Enter the matching tag in Studio. Choose **Verify files** to compare filenames, sizes and SHA-256 digests, including the ZIP's README. Check the space savings. A second confirmation switches downloads and frees space. Studio never needs a GitHub access token.
4. Studio retains the full mix and enough complete storage chunks for the first 20 seconds of each stem. Short stems may save no space. The mixer can use a shorter excerpt on memory-constrained devices. If interrupted after the link switches, reopen the track and choose **Finish freeing storage**.
5. Keep the GitHub release available. Withdrawing or deleting in Studio does not remove a GitHub release or copies that visitors have downloaded. Title, tempo, key and reuse terms stay attached to the original ZIP. Create a new version for changes to that package.

## Operations

The main D1 database holds the catalog in `studio_items` from `migrations/0026_studio.sql`. Each upload has a fresh SQLite Durable Object accessed only through `STUDIO_AUDIO`. The object accepts bounded chunks and streams ranges and store-only ZIPs. The site reserves bytes atomically in D1, uses revision checks on changes, and checks server-side CRCs before completing a file. The online owner binding is shared with Pixel Wall. Keep catalog audio and project files out of the site repository. The six small built-in Beat Maker sounds in `public/design/kit` are generated from the browser synth by `node scripts/studio-kit.mjs`. Browsers without Web Audio use those sounds and native 20-second stem previews. The visitor's beat pattern stays on the device.

Use `node scripts/studio-archive-test.mjs` for a local SQLite and simulated GitHub exercise. The full `node scripts/e2e.mjs` suite adds owner, non-owner and guest HTTP and browser coverage. These tests use generated audio. Do not publish it to test the live site.

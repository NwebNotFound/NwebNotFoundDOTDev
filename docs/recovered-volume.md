# Recovered volume

## Try it locally

Use Node 22 and Wrangler 4 from the e2e workflow. From a clean checkout, initialise an isolated local database and start the main site.

```sh
npx wrangler d1 execute DB --local --persist-to .wrangler/volume --file schema.sql
npx wrangler dev --local --local-upstream nwebnotfound.dev --persist-to .wrangler/volume
```

Open the local address printed by Wrangler. For Web Crypto use localhost, a loopback address, or HTTPS. Open Terminal and type `explorer`. Open the E: disk image. The other entry is `ls -a`, then `cd .backup` and `help`. The English and German desktops share the same English source documents.

## Where things live

- `src/nwebos.js` lists the volume in `EXTRA` with no route, shortcut or search result. `ctx.launch(key)` in `public/design/nwebos.js` reuses the shell window, its taskbar entry, restore behaviour and focus management.
- `public/design/nwebos-terminal.js` keeps the original virtual home, commands and Studio B callbacks. The mounted command handler lives in `public/design/volume/shell.js`. It accepts a limited grammar of literal arguments and text pipes. The viewer handles passwords so they stay out of terminal history.
- `public/design/nwebos-volume.js` registers one module. Files, Mail and Finch have independent selections, search terms and navigation within this window. A terminal open puts the requested path on the window and dispatches `volume-path`. The module consumes the path on mount too, so opening a file works during a cold load.
- `public/design/volume/drive.js` exports a per-page shared promise. Both importers append the shell's asset version to the same module URL. The drive indexes frozen entries by virtual path. Messages and chats hold references to those paths. Only bundled media names from the chapter become asset URLs. File text and search strings are never HTML.
- `public/design/volume/autumn.json` contains released material. `scripts/volume-links.json` is an offline consistency index of source IDs for dated events and deductions. It contains no answer strings or unreleased plot. The runtime never reads this index. The sources do not control access.

## Add evidence

Use unique, case-sensitive absolute paths. Add each parent folder to `files`, including empty folders. Dates use the fictional computer's local wall clock in `YYYY-MM-DD HH:mm` format. Creation defaults to modification. A leading dot hides an entry, and `hidden` can override the default. Keep names simple for terminal completion.

```json
[
  { "path": "/Samples", "kind": "folder", "modified": "2007-04-04 10:00" },
  { "path": "/Samples/paint.txt", "created": "2007-03-20 15:00", "modified": "2007-04-04 10:00", "body": "Two coats on the landing." }
]
```

Text is UTF-8. For `image` and `audio`, put a local SVG or WAV under `public/design/volume/` and set `asset` to its basename, `size` to its byte count and `description` to an accessible equivalent. Avoid external references, active SVG content and metadata from real devices. Audio needs a user gesture. Decrypted archives are virtual directories. Archive members have paths relative to the archive and can include folders.

To extend the filesystem, implement new metadata or indexing in `Drive`. Use `resolve`, `parent`, `get` and `list` for lookups. Add a renderer in the reader, a terminal representation if needed, and fixtures covering locked and hidden behaviour. Keep the virtual drive separate from browser file APIs, uploads and system commands.

## Add correspondence

1. Give each character a short ID in `characters` and supply `name`, a fictional `.example` address, and a `status` for Finch contacts. The local identity is `elin`.
2. Each mail record has a unique `id`, a `thread` equal to the first message's ID, `time`, character IDs `from` and `to`, `subject`, `body`, `folder` and an array of absolute `attachments` paths. Valid folders are `Inbox`, `Sent`, `Drafts` and `Trash`. Use `read: true` for already read mail. Mail search spans folders.
3. Add a Finch chat with a `contact`, a `date` and chronological `lines`. Each line contains `time` (HH:mm), `from`, `text` and optionally a `file` path for a completed transfer. Each chat represents a saved session. The chapter uses one session per contact.
4. Reference paths, mail IDs and chat contact IDs in the offline index. Keep these identifiers distinct. Correct dates, believable reasons for writing and ordinary non-puzzle details matter as much as puzzle coverage.

## Create a protected resource

Write the private account of events first, outside the checkout. Identify several independent sources that establish a unique answer, including formatting conventions such as leading zeros. Have a second reader solve it without the private account. Keep public input data free of complete passwords. Include a text equivalent for visual or audio evidence.

Prepare a private JSON object with `file` (public metadata with an absolute path and kind), `password`, and `payload`. Use a string payload for `text` or an array of relative file records for `archive`. Pipe it to the authoring tool from outside the repository.

```sh
node scripts/seal-volume.mjs < "$HOME/private/record.json"
```

Append only the resulting encrypted record to `locks`. Never add an unencrypted copy to `files`. Add a `puzzles` entry in the offline index with the protected `resource` and its source IDs. Interpretive deductions can omit `resource`. Record dates and sources of relevant events in `events`. Keep explanations, test keys and future chapters outside Git.

The sole unlock condition is successful authenticated decryption. Passwords are normalised with NFKC, lowercased and stripped of whitespace. Each record uses a random 16-byte salt, PBKDF2-SHA-256 (210,000 iterations), AES-256-GCM and a fresh 12-byte IV. This protects casual players from source spoilers. Short answers can be guessed offline. People with browser access can inspect unlocked content and saved keys. Never use this mechanism for personal data, real credentials or information that must remain confidential.

## Saves and future chapters

`nwebos.volume.v1` stores derived keys by path and read message IDs in localStorage. No password guesses or decrypted text are saved. The drive restores each record independently and ignores invalid keys. With unavailable storage the current session still works. Reset in the volume clears its own key, hides unlocked evidence again and cancels pending unlocks. Desktop preferences, achievements and Studio B use separate storage.

For a new release, add records with stable paths and IDs. Preserve prior salts and ciphertext when possible. Resealing with a fresh salt invalidates the previous saved key for that record. For larger chapters, add a release manifest to the lazy loader, merge the released data before indexing and keep the module URL identical for all readers. A change to key derivation, normalisation or save structure needs a versioned reader and a migration or explicit reset path.

## Tests

```sh
node scripts/nwebos-unit.mjs
node scripts/volume-unit.mjs
VOLUME_KEYS_FILE="$HOME/private/keys.json" node scripts/volume-unit.mjs
node scripts/e2e.mjs
```

The optional private file maps absolute locked paths to passwords. The private run rotates the real chapter's solve order, starting with every lock in turn. The public tests use throwaway ciphertext and a synthetic UI file. The e2e runner provides the local host mapping and runs `scripts/nwebos-volume-ui.py` in Chromium, plus WebKit with `E2E_WEBKIT=1`. Set `E2E_SCREENS_DIR` to capture both window sizes. Check the original terminal and Studio B suites on changes to discovery, focus or keyboard handling.

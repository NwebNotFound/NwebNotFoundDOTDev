# Backups and restore

The site keeps its data in one D1 database (`nwebnotfound-guestbook`, binding `DB`): guestbook entries, sessions, profiles, blog posts, blog covers, the pictures inside posts and texts (`content_images`, JPEG BLOBs, at most 384 KiB each), the version history of posts and texts (`text_versions`, at most 30 text copies per item and language), short texts and chapters, projects, the changelog, the editable page blocks and the Minecraft tables. Studio audio lives in the `StudioMedia` Durable Object and is not part of the SQL export. Everything else (code, icons, the built-in texts) is in Git.

Both safety nets below are free on the Workers Free plan. Every command that touches production (`--remote`, `time-travel restore`) needs Nils' go-ahead in the current conversation.

## 1. D1 Time Travel (the first choice)

D1 keeps a continuous history of the database. On the Free plan it reaches back 7 days. It restores the whole database to a minute of your choice.

```
npx wrangler d1 time-travel info DB --timestamp 2026-12-16T15:00:00Z
npx wrangler d1 time-travel restore DB --timestamp 2026-12-16T15:00:00Z
```

- `info` is read-only and prints the bookmark for that moment.
- `restore` replaces the live database and prints the bookmark of the state it replaced. Keep that line: restoring to it undoes the restore.
- Everything written after the chosen moment is gone from the live database, including guestbook entries and sign-ins. Take an export (section 2) first when the database still answers.

## 2. SQL export (for anything older than 7 days)

```
bash scripts/backup-d1.sh --remote
```

It writes `backups/d1-<UTC time>.sql` and checks that the main tables are in it. The folder is git-ignored: the file holds personal data (guestbook entries, session rows, profile settings), so it stays on Nils' machine and is never committed, uploaded or pasted anywhere. The export blocks the database for a moment, so run it at a quiet time.

When to run it: before a deploy that changes the schema or rewrites rows, and about once a month otherwise.

## 3. Checking that a backup can be restored

A backup counts only after it has been loaded once. This uses a throwaway local database and never touches production:

```
npx wrangler d1 execute DB --local --persist-to .wrangler/restore-check --file backups/d1-<time>.sql
npx wrangler d1 execute DB --local --persist-to .wrangler/restore-check --command "SELECT (SELECT COUNT(*) FROM entries) AS entries, (SELECT COUNT(*) FROM blog_posts) AS posts, (SELECT COUNT(*) FROM projects) AS projects"
```

Compare the counts with what the site shows, then delete `.wrangler/restore-check`.

## 4. Restoring from an export

Use this only when Time Travel cannot reach the moment you need. Restoring into the live database is destructive, so:

1. Take a fresh export of the current state.
2. Load the old export into a local database (section 3) and copy out only the rows you need.
3. Write those rows back with a reviewed `wrangler d1 execute DB --remote --file <fix>.sql`.

Do not load a whole export over the live database: it would also bring back expired sessions and drop newer entries.

## Not covered yet

- Studio audio (`StudioMedia`). The original files are on Nils' PC.
- Card Bound's saves live in that Worker's own Durable Objects. See the Card Bound repository.

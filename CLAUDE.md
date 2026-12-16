@AGENTS.md

## Notes for Claude Code

- The sibling checkout `../cardbound` (Card Bound, private) and the workspace notes in `../CLAUDE.md` describe how the two projects connect. Do not edit Card Bound from this repo's tasks unless the task spans both.
- Browser checks of this site: use the local e2e harness or `wrangler dev`, never production accounts.
- Several local servers may run at once (e2e defaults to 8799). Pick a free port and stop only processes you started.

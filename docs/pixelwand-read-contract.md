# Pixelwand read contract

These helpers use the local D1 model from #170. No Worker handler imports them. The candidate schema stays under `scripts/fixtures` until a remote migration has separate approval.

- `readPixelSnapshot` returns a row-major 128×128 byte array and the matching placement sequence. Values 0–15 are palette indexes and 255 is blank. The board and sequence come from one SQL read, so later placements can be applied starting after that sequence.
- `readPixelDiff` takes an exclusive `after` sequence, an optional inclusive `through`, and a page size from 1 to 512 (default 128). It returns `{x,y,c}` changes in placement order. Keep the first page’s `through` while `hasMore` is true. When paging finishes, use the returned `cursor` for the next poll and omit `through`. Sequence gaps and equal timestamps do not affect ordering. A cursor beyond the current history returns `resync`, requiring a new snapshot.
- `readPixelAttribution` returns `null` for a blank cell. For an occupied cell, it returns coordinates, palette color, placement time rounded down to the minute, and `anonymous`. None of the helpers reads Discord profile data or returns account, request, or network identifiers.

Before enabling public reads, review the cache window and bandwidth, and define how readers detect restored history or any future retention cutoff. A snapshot generation or equivalent invalidation mechanism is needed if recovery can reuse sequence numbers. Public attribution beyond `anonymous` needs an approved source of display names and a privacy review.

Before enabling public placement, enforce Discord eligibility and Turnstile verification, derive network keys from the trusted request address, and review expiry and idle cleanup of network keys. Complete ban/freeze/report moderation, backup and recovery review, then obtain explicit approval for the remote schema and route activation.

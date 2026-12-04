# Pixelwand placement eligibility

`placeEligiblePixel` is an internal boundary exercised only with local fixtures. No public Worker route uses it. Its caller will supply a parsed intent with `requestId`, `x`, `y`, `c` and an optional Turnstile token. Retries reuse their request ID. The boundary only accepts same-origin POSTs on the canonical main site.

A server-verified Discord session and an account at least seven days old are required. The first challenge is verified for the main hostname and the dedicated `pixelwand` action. A successful challenge grants only that Discord session. The write transaction rechecks the grant and the active session before recording any placement. A failed placement can be retried without another challenge.

The network limit accepts only direct Cloudflare ingress with platform metadata and a valid `CF-Connecting-IP`. It rejects Worker subrequests and ignores forwarding headers and all client-supplied actor fields. Equivalent IPv6 forms are canonicalized, including IPv4-mapped addresses. The boundary needs its own `PIXELWAND_NETWORK_PEPPER` with at least 32 bytes of random material, provisioned only after review. Missing platform input or secret disables placement. The existing HMAC helper uses this dedicated key, with no fallback to another site secret. No address is sent to Siteverify by this boundary.

Only an accepted placement records a network digest in the short-lived admission table. Entries expire from the limit after 60 seconds and are pruned on placement attempts. The Siteverify replay table contains only token digests and independent claim IDs, with a five-minute expiry and pruning on verification. Session grants are removed with their session. Before release, review the direct-ingress guarantees and Pseudo IPv4 configuration, key rotation across the rate window, and scheduled cleanup of expired rows during idle periods.

Moderation (ban, freeze and reports), recovery and backup, and the public read/cache review remain separate. The schema under `scripts/fixtures` needs explicit remote migration approval before any activation.

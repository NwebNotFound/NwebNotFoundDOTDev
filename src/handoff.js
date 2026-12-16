// Shared sign-in for connected apps (first: Card Bound on its own subdomain).
//
// The website is the one place that talks to Discord with the client secret. A connected app
// sends the browser here with its own single-use `state`. If this browser already has a website
// session, we answer with a short-lived ticket signed by an Ed25519 key. The app verifies it with
// the public key only, binds it to the state it issued (so the ticket is single-use and cannot be
// carried to another browser), and then creates its own host-only session for the same Discord ID.
//
// Nothing secret leaves this Worker: no website cookie, no Discord token, no shared HMAC secret.
// Return destinations come from a fixed list, never from the request.

const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export const TICKET_SECONDS = 60;
export const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;

// App id → its public origin. Local development may add loopback origins through
// HANDOFF_DEV_ORIGINS ("cardbound=http://127.0.0.1:4173"); production values never come from a request.
const APPS = { cardbound: "https://cardbound.nwebnotfound.dev" };
const CALLBACK = "/auth/nweb/callback";

export function appOrigin(env, app) {
  if (!Object.hasOwn(APPS, app)) return null;
  for (const pair of String(env.HANDOFF_DEV_ORIGINS || "").split(",")) {
    const [id, origin] = pair.split("=").map((s) => s && s.trim());
    if (id === app && /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(origin || "")) return origin;
  }
  return APPS[app];
}

export const handoffReady = (env) => typeof env.HANDOFF_SIGNING_KEY === "string" && env.HANDOFF_SIGNING_KEY.length > 40;

let keyCache = null;
async function signingKey(env) {
  if (keyCache && keyCache.raw === env.HANDOFF_SIGNING_KEY) return keyCache.key;
  const key = await crypto.subtle.importKey("pkcs8", unb64u(env.HANDOFF_SIGNING_KEY), { name: "Ed25519" }, false, ["sign"]);
  keyCache = { raw: env.HANDOFF_SIGNING_KEY, key };
  return key;
}

export async function mintTicket(env, { user, aud, state, now = Math.floor(Date.now() / 1000), issuer }) {
  const payload = {
    v: 1,
    iss: issuer,
    aud,
    sub: String(user.id),
    name: String(user.name || user.username || "").slice(0, 32),
    st: state,
    iat: now,
    exp: now + TICKET_SECONDS,
    jti: b64u(crypto.getRandomValues(new Uint8Array(16))),
  };
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign({ name: "Ed25519" }, await signingKey(env), enc.encode(body));
  return `${body}.${b64u(sig)}`;
}

const answer = (location) => new Response(null, {
  status: 303,
  headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" },
});

// An unknown app never gets a redirect (no open redirect): a short page in the visitor's language instead.
const refused = (req) => {
  const en = !/^de\b/i.test(req.headers.get("accept-language") || "de");
  const body = en
    ? `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Sign-in link not valid</title><p>This sign-in link is not valid. <a href="/">Back to NwebOS</a></p>`
    : `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Anmeldelink ungültig</title><p>Dieser Anmeldelink ist ungültig. <a href="/">Zurück zu NwebOS</a></p>`;
  return new Response(body, { status: 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
};

// GET /auth/handoff?app=cardbound&state=…[&silent=1]
// - signed in on the website: back to the app with a ticket
// - signed out, silent: back to the app with handoff=none (the app shows its own front door)
// - signed out, interactive: through the normal website Discord login, then back here
export async function handoff(req, env, url, { getUser, issuer }) {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET" } });
  const app = url.searchParams.get("app") || "";
  const state = url.searchParams.get("state") || "";
  const silent = url.searchParams.get("silent") === "1";
  const origin = appOrigin(env, app);
  if (!origin) return refused(req);
  // a known app with a damaged sign-in link: back to the app, which shows its own front door
  if (!STATE_RE.test(state)) { const home = new URL(CALLBACK, origin); home.searchParams.set("handoff", "none"); return answer(home.toString()); }
  const back = new URL(CALLBACK, origin);
  back.searchParams.set("state", state);
  if (silent) back.searchParams.set("silent", "1");   // lets the app stay quiet even if this attempt was replaced
  if (!handoffReady(env)) { back.searchParams.set("handoff", "unavailable"); return answer(back.toString()); }
  const user = await getUser(req, env);
  if (!user) {
    if (silent) { back.searchParams.set("handoff", "none"); return answer(back.toString()); }
    const again = `/auth/handoff?${new URLSearchParams({ app, state })}`;
    return answer(`/auth/discord/login?${new URLSearchParams({ next: again })}`);
  }
  back.searchParams.set("ticket", await mintTicket(env, { user, aud: origin, state, issuer }));
  return answer(back.toString());
}

#!/usr/bin/env node
// Shared sign-in for connected apps (src/handoff.js). Runs alone: node scripts/handoff-unit.mjs
//   1. signed in → 303 to the app's fixed callback with a ticket the app's public key verifies
//   2. signed out + silent → back to the app with handoff=none, never a Discord prompt
//   3. signed out + click → the normal website login, returning to the handoff
//   4. unknown apps, bad states and missing keys never redirect anywhere else
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { handoff, appOrigin, TICKET_SECONDS } from "../src/handoff.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const env = { HANDOFF_SIGNING_KEY: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url") };
const ISS = "https://nwebnotfound.dev";
const STATE = "s".repeat(43);
const user = { id: "123456789012345678", name: "Example", username: "example" };
const call = (query, who = user, e = env, method = "GET") =>
  handoff(new Request(`${ISS}/auth/handoff?${query}`, { method }), e, new URL(`${ISS}/auth/handoff?${query}`), { getUser: async () => who, issuer: ISS });

// 1. Ticket
{
  const r = await call(`app=cardbound&state=${STATE}`);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("referrer-policy"), "no-referrer");
  const to = new URL(r.headers.get("location"));
  assert.equal(to.origin + to.pathname, "https://cardbound.nwebnotfound.dev/auth/nweb/callback");
  assert.equal(to.searchParams.get("state"), STATE);
  const [body, sig] = to.searchParams.get("ticket").split(".");
  assert.ok(verify(null, Buffer.from(body), publicKey, Buffer.from(sig, "base64url")), "signature verifies with the public key");
  const claims = JSON.parse(Buffer.from(body, "base64url").toString());
  assert.equal(claims.iss, ISS);
  assert.equal(claims.aud, "https://cardbound.nwebnotfound.dev");
  assert.equal(claims.sub, user.id);
  assert.equal(claims.st, STATE);
  assert.equal(claims.exp - claims.iat, TICKET_SECONDS);
  assert.ok(!JSON.stringify(claims).includes("token"), "no Discord token or website session in the ticket");
  const again = new URL((await call(`app=cardbound&state=${STATE}`)).headers.get("location")).searchParams.get("ticket");
  assert.notEqual(JSON.parse(Buffer.from(again.split(".")[0], "base64url")).jti, claims.jti, "every ticket has its own id");
}
// 2. Quiet check while signed out
{
  const to = new URL((await call(`app=cardbound&state=${STATE}&silent=1`, null)).headers.get("location"));
  assert.equal(to.origin, "https://cardbound.nwebnotfound.dev");
  assert.equal(to.searchParams.get("handoff"), "none");
  assert.equal(to.searchParams.get("ticket"), null);
  assert.equal(to.searchParams.get("silent"), "1", "the app learns it was a quiet check");
}
// 3. Deliberate sign-in while signed out
{
  const to = (await call(`app=cardbound&state=${STATE}`, null)).headers.get("location");
  assert.ok(to.startsWith("/auth/discord/login?next="), to);
  assert.equal(new URLSearchParams(to.split("?")[1]).get("next"), `/auth/handoff?app=cardbound&state=${STATE}`);
}
// 4. Refusals
for (const q of ["app=evil&state=" + STATE, "app=__proto__&state=" + STATE, "app=&state=" + STATE]) {
  const r = await call(q);
  assert.equal(r.status, 400, q);
  assert.equal(r.headers.get("location"), null, q);
  assert.match(await r.text(), /Anmeldelink ungültig|Sign-in link not valid/, q);
}
// a known app with a damaged state goes back to that app's fixed callback, with no ticket
for (const q of ["app=cardbound&state=short", "app=cardbound&state=" + "a".repeat(200), "app=cardbound&state=" + STATE.slice(0, 40) + "%2F.."]) {
  const to = new URL((await call(q)).headers.get("location"));
  assert.equal(to.origin + to.pathname, "https://cardbound.nwebnotfound.dev/auth/nweb/callback", q);
  assert.equal(to.searchParams.get("handoff"), "none", q);
  assert.equal(to.searchParams.get("ticket"), null, q);
}
assert.equal((await call(`app=cardbound&state=${STATE}`, user, env, "POST")).status, 405);
{
  const to = new URL((await call(`app=cardbound&state=${STATE}`, user, {})).headers.get("location"));
  assert.equal(to.searchParams.get("handoff"), "unavailable", "without a key the app falls back to its own login");
  assert.equal(to.searchParams.get("ticket"), null);
}
// Local origins only through the explicit development list, and only loopback.
assert.equal(appOrigin({ HANDOFF_DEV_ORIGINS: "cardbound=http://127.0.0.1:4173" }, "cardbound"), "http://127.0.0.1:4173");
assert.equal(appOrigin({ HANDOFF_DEV_ORIGINS: "cardbound=https://evil.example" }, "cardbound"), "https://cardbound.nwebnotfound.dev");
assert.equal(appOrigin({}, "toString"), null);
console.log("handoff-unit: ok");

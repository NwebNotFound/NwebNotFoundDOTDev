import { safeDecode } from "./safe-decode.js";

export const COOKIE = "nnf_session";
export const authReady = (env) => !!(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET && env.SESSION_SECRET);
const enc = new TextEncoder();
export const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function hmac(secret, data) { const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(data))); }
export function safeEq(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
export async function sign(env, v) { return `${v}.${await hmac(env.SESSION_SECRET, v)}`; }
export async function unsign(env, s) { if (!s || !env.SESSION_SECRET) return null; const i = s.lastIndexOf("."); if (i < 1) return null; const v = s.slice(0, i); return safeEq(s.slice(i + 1), await hmac(env.SESSION_SECRET, v)) ? v : null; }
// Kaputte Cookies (ohne "=" oder mit ungültiger %-Folge, z. B. von einer Nachbar-Subdomain gesetzt) werden
// übersprungen statt die ganze Anfrage mit einem URIError abzubrechen.
export const cookies = (req) => { const o = {}; for (const c of (req.headers.get("cookie") || "").split(/;\s*/)) { const i = c.indexOf("="); if (i < 1) continue; const k = c.slice(0, i), v = safeDecode(c.slice(i + 1)); if (v != null && !(k in o)) o[k] = v; } return o; };

export const avatarUrl = (id, av) => av ? `https://cdn.discordapp.com/avatars/${id}/${av}.png?size=128` : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(id) >> 22n) % 6n)}.png`;

export async function getUser(req, env) {
  if (!authReady(env)) return null;
  const sid = await unsign(env, cookies(req)[COOKIE]); if (!sid) return null;
  const row = await env.DB.prepare("SELECT discord_id, username, global_name, avatar FROM sessions WHERE id = ? AND expires_at > datetime('now')").bind(sid).first();
  if (!row) return null;
  return { id: row.discord_id, name: row.global_name || row.username, username: row.username, avatar: avatarUrl(row.discord_id, row.avatar), sid };
}

// /api/me: the session, the verified Minecraft name and the saved preferences in ONE D1 round trip (was three
// sequential queries). Same result as getUser + mc_links + user_prefs. If the join fails (a table is missing on an old
// local database) the previous sequential path runs, whose optional parts tolerate a missing table.
export const ME_SQL = "SELECT s.discord_id, s.username, s.global_name, s.avatar, l.mc_name AS mc_name, p.discord_id AS pref_id, p.lang, p.theme, p.sound, p.boot, p.reduced_motion FROM sessions s LEFT JOIN mc_links l ON l.discord_id = s.discord_id AND l.verified = 1 LEFT JOIN user_prefs p ON p.discord_id = s.discord_id WHERE s.id = ? AND s.expires_at > datetime('now')";
export async function getUserWithPrefs(req, env) {
  if (!authReady(env)) return { user: null, mc_name: null, prefs: null };
  const sid = await unsign(env, cookies(req)[COOKIE]); if (!sid) return { user: null, mc_name: null, prefs: null };
  let row;
  try { row = await env.DB.prepare(ME_SQL).bind(sid).first(); }
  catch {
    const user = await getUser(req, env);
    if (!user) return { user: null, mc_name: null, prefs: null };
    const l = await env.DB.prepare("SELECT mc_name FROM mc_links WHERE discord_id = ? AND verified = 1").bind(String(user.id)).first().catch(() => null);
    const prefs = await env.DB.prepare("SELECT lang, theme, sound, boot, reduced_motion FROM user_prefs WHERE discord_id = ?").bind(String(user.id)).first().catch(() => null);
    return { user, mc_name: l?.mc_name || null, prefs: prefs || null };
  }
  if (!row) return { user: null, mc_name: null, prefs: null };
  const user = { id: row.discord_id, name: row.global_name || row.username, username: row.username, avatar: avatarUrl(row.discord_id, row.avatar), sid };
  const prefs = row.pref_id == null ? null : { lang: row.lang, theme: row.theme, sound: row.sound, boot: row.boot, reduced_motion: row.reduced_motion };
  return { user, mc_name: row.mc_name || null, prefs };
}

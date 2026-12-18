// Fünf: word of the day, daily streak and the opt-in Discord reminder (T-101, docs/five-daily.md).
// One word per Berlin day and language for everyone. The answer never reaches the client before the round ends: the
// Worker grades every guess (POST /api/five/daily/guess) and reveals the word only when the round is over. Guests keep
// their round and streak in the browser, but only as tokens the Worker signed (HMAC, key derived from SESSION_SECRET):
// a guest's earlier guesses and day streak are whatever the Worker graded, never what the browser claims. Signed-in
// players keep both on the server (migration 0036: five_daily, five_streak).
// Cost (D1 free tier, #126): a guest costs no D1 query at all; a signed-in player one read per open and one batched
// write per guess. The reminder runs inside the existing hourly cron and does nothing outside 16:00-16:59 Berlin.

/** Wort des Tages #1: the Berlin day of the launch (19 Dec 2026). The schedule, the "#N" in the game and the streak day
 *  numbers all count from it; changing it after launch renumbers every day and breaks running streaks, so never change
 *  it again. Days before it (a deploy the evening before) are treated as #1 as well (dayOf clamps), so the game already
 *  shows #1 and that round simply carries into the launch day. Keep public/design/nwebos-games.js EPOCH5 in step. */
export const EPOCH_DATE = "2026-12-19";
const EPOCH = Date.parse(EPOCH_DATE + "T00:00:00Z");
const TZ = "Europe/Berlin";
export const MAX_GUESSES = 6;
/** Reminders: Berlin hours in which the cron may send them (Nils, Q-52: around 16:00 and not later; the hourly cron
 *  runs at :23) and the shortest streak worth a message. Both can be overridden by vars. */
export const REMIND_HOURS = [16];
export const REMIND_MIN_STREAK = 2;
export const REMIND_BATCH = 20;   // per cron run: 20 service-binding calls stay far below the free plan's 50 subrequests
const LETTERS = { de: /^[A-ZÄÖÜ]{5}$/, en: /^[A-Z]{5}$/ };
export const LANGS = ["de", "en"];

const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
function parts(now) {
  const o = {};
  for (const p of fmt.formatToParts(new Date(now))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o;
}
/** The Berlin calendar date ("2026-12-18") and hour of an instant. */
export function berlinDate(now = Date.now()) { const p = parts(now); return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`; }
export function berlinHour(now = Date.now()) { return parts(now).hour % 24; }
/** The day number of an instant: #1 on EPOCH_DATE (and any day before it), +1 every Berlin midnight. */
export function dayOf(now = Date.now()) { return Math.max(1, Math.round((Date.parse(berlinDate(now) + "T00:00:00Z") - EPOCH) / 864e5) + 1); }
export function dateOfDay(day) { return new Date(EPOCH + (day - 1) * 864e5).toISOString().slice(0, 10); }
/** The instant of the next Berlin midnight (when the next word starts). Handles the DST switch days. */
export function nextWordAt(now = Date.now()) {
  const p = parts(now);
  const target = Date.UTC(p.year, p.month - 1, p.day + 1);   // next local midnight, written as if it were UTC
  const offset = (at) => { const q = parts(at); return Date.UTC(q.year, q.month - 1, q.day, q.hour % 24, q.minute, q.second) - Math.floor(at / 1000) * 1000; };
  let guess = target - offset(now);
  guess = target - offset(guess);
  return guess;
}

/* ---------- the schedule ----------
   Secret-free but not guessable at a glance: each language walks through its whole [daily] list (a hand-curated subset
   of the guess list: common, pleasant base forms, see docs/five-daily.md; endless keeps drawing from [solutions]) in an
   order that is reshuffled every cycle (Fisher-Yates driven by a small PRNG seeded from "fuenf:<lang>:<cycle>:<list length>"). No
   word repeats within a cycle. The code is public, so anyone can compute the schedule from the source; the point is that
   the game's page and API never carry it. Changing the [daily] list reshuffles the remaining schedule (see the docs). */
function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
function mulberry(a) { return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const PERMS = new Map();
function perm(lang, cycle, len) {
  const key = lang + ":" + cycle + ":" + len;
  let p = PERMS.get(key);
  if (p) return p;
  p = Array.from({ length: len }, (_, i) => i);
  const r = mulberry(fnv("fuenf:" + key));
  for (let i = len - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  if (PERMS.size > 16) PERMS.clear();
  PERMS.set(key, p);
  return p;
}
/** The index into the solution list for a day (pure). */
export function dailyIndex(len, lang, day) {
  const i = Math.max(0, day - 1), cycle = Math.floor(i / len);
  return perm(lang, cycle, len)[i % len];
}
/** The word of the day: from the curated [daily] list (falls back to [solutions] only for lists without one, e.g. tests). */
export function dailyWord(lists, lang, day) { const sol = lists.daily && lists.daily.length ? lists.daily : lists.sol; return sol[dailyIndex(sol.length, lang, day)]; }

/** Grade one guess: "t" right place, "o" in the word elsewhere, "s" not in the word (same rule as the client). */
export function marks(guess, answer) {
  const g = guess.split(""), a = answer.split(""), res = ["s", "s", "s", "s", "s"];
  for (let i = 0; i < 5; i++) if (g[i] === a[i]) { res[i] = "t"; a[i] = null; }
  for (let i = 0; i < 5; i++) if (res[i] !== "t") { const j = a.indexOf(g[i]); if (j > -1) { res[i] = "o"; a[j] = null; } }
  return res.join("");
}

/** Parse a word list file (public/design/fuenf-words-<lang>.txt) like the client does. */
export function parseList(txt) {
  let sec = "";
  const sol = [], daily = [], ok = new Set();
  for (let line of String(txt).split("\n")) {
    line = line.trim();
    if (!line || line[0] === "#") continue;
    if (line[0] === "[") { sec = line; continue; }
    for (const w of line.split(/\s+/)) {
      if (w.length !== 5) continue;
      if (sec === "[daily]") { daily.push(w); continue; }   // words of the day only; each is also a guess (unit test)
      ok.add(w); if (sec === "[solutions]") sol.push(w);
    }
  }
  return sol.length ? { sol, ok, daily } : null;
}
const LISTS = new Map();
/** The word lists, read once per isolate from the static assets (a free ASSETS binding call, no D1). */
export async function loadLists(env, lang) {
  if (env.FIVE_LISTS) return env.FIVE_LISTS[lang] || null;   // unit tests
  if (LISTS.has(lang)) return LISTS.get(lang);
  if (!env.ASSETS) return null;
  const r = await env.ASSETS.fetch(new Request(`https://assets.local/design/fuenf-words-${lang}.txt`)).catch(() => null);
  const list = r && r.ok ? parseList(await r.text()) : null;
  if (list) LISTS.set(lang, list);
  return list;
}

/* ---------- the streak (pure) ----------
   A day counts when its word of the day was SOLVED (in German or English); playing and missing does not count but
   also does not end the streak until that day is over. `last` = the day number of the last solved daily. */
export function solveStreak(row, day) {
  const r = { current: row?.current || 0, best: row?.best || 0, last: row?.last ?? null };
  if (r.last === day) return r;
  r.current = r.last === day - 1 ? r.current + 1 : 1;
  r.last = day;
  r.best = Math.max(r.best, r.current);
  return r;
}
/** What the streak shows today: still running when the last solved day is today or yesterday. */
export function liveStreak(row, day) {
  if (!row) return { current: 0, best: 0, today: false };
  const alive = row.last != null && row.last >= day - 1;
  return { current: alive ? row.current || 0 : 0, best: row.best || 0, today: row.last === day };
}

const okWord = (lists, lang, w) => typeof w === "string" && LETTERS[lang].test(w) && lists.ok.has(w);
const parseGuesses = (s) => String(s || "").split(",").filter(Boolean);
const token = () => { const b = new Uint8Array(18); crypto.getRandomValues(b); return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const noTable = (e) => /no such table/i.test(String(e?.message || e));

/* ---------- signed guest state ----------
   A guest's round and streak travel as "<value>.<HMAC>" tokens. The key is derived from SESSION_SECRET with its own
   label (like src/ip-hash.js), so no new secret is needed. Without SESSION_SECRET guests cannot play the daily. */
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => { const b = atob(s.replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
let KEY = null;
async function sealKey(env) {
  const secret = env.SESSION_SECRET;
  if (!secret) return null;
  if (KEY && KEY.secret === secret) return KEY.key;
  const H = { name: "HMAC", hash: "SHA-256" };
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), H, false, ["sign"]);
  const raw = await crypto.subtle.sign("HMAC", base, enc.encode("nnf-five-daily-guest-v1"));
  const key = await crypto.subtle.importKey("raw", raw, H, false, ["sign", "verify"]);
  KEY = { secret, key };
  return key;
}
export async function seal(env, v) { const k = await sealKey(env); return k ? v + "." + b64u(await crypto.subtle.sign("HMAC", k, enc.encode(v))) : null; }
export async function unseal(env, s) {
  if (typeof s !== "string" || s.length > 160) return null;
  const i = s.lastIndexOf(".");
  const k = i > 0 ? await sealKey(env) : null;
  if (!k) return null;
  try { return (await crypto.subtle.verify("HMAC", k, unb64u(s.slice(i + 1)), enc.encode(s.slice(0, i)))) ? s.slice(0, i) : null; } catch { return null; }
}
const roundTok = (env, day, lang, guesses) => seal(env, `r1|${day}|${lang}|${guesses.join(",")}`);
/** The guesses of a signed round token for this day and language, or null. */
async function readRound(env, tok, day, lang) {
  const p = (await unseal(env, tok))?.split("|");
  return p && p.length === 4 && p[0] === "r1" && Number(p[1]) === day && p[2] === lang ? parseGuesses(p[3]) : null;
}
const streakTok = (env, s) => seal(env, `s1|${s.current}|${s.best}|${s.last}`);
/** A signed guest streak { current, best, last }, or null. */
async function readStreak(env, tok) {
  const p = (await unseal(env, tok))?.split("|");
  if (!p || p.length !== 4 || p[0] !== "s1") return null;
  const [c, b, l] = p.slice(1).map(Number);
  return [c, b, l].every((x) => Number.isInteger(x) && x >= 0) ? { current: c, best: b, last: l } : null;
}

/** A round as the client sees it. The answer only once the round is over. */
export function roundView(guesses, answer) {
  const m = guesses.map((g) => marks(g, answer));
  const solved = guesses.includes(answer), done = solved || guesses.length >= MAX_GUESSES;
  return { guesses, marks: m, solved, done, ...(done ? { answer } : {}) };
}

export function makeFiveDaily({ json, getUser, MAIN }) {
  const head = (now) => { const day = dayOf(now); return { day, date: dateOfDay(day), next: nextWordAt(now), now, max: MAX_GUESSES }; };
  const sameOrigin = (req) => req.headers.get("origin") === `https://${MAIN}`;
  const streakRow = (env, id) => env.DB.prepare("SELECT current, best, last_day AS last, remind FROM five_streak WHERE discord_id = ?").bind(id).first();
  const writeStreak = (env, id, s, lang, now) => env.DB.prepare(`INSERT INTO five_streak (discord_id, current, best, last_day, lang, remind, stop, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)
    ON CONFLICT(discord_id) DO UPDATE SET current=excluded.current, best=excluded.best, last_day=excluded.last_day, lang=excluded.lang, updated_at=excluded.updated_at`)
    .bind(id, s.current, s.best, s.last, lang, token(), now);
  const view = (row, day) => ({ ...liveStreak(row, day), remind: row?.remind || 0 });

  async function rounds(env, id, day) {
    const { results } = await env.DB.prepare("SELECT lang, guesses FROM five_daily WHERE discord_id = ? AND day = ?").bind(id, day).all();
    const out = { de: null, en: null };
    for (const r of results || []) {
      if (!LANGS.includes(r.lang)) continue;
      const lists = await loadLists(env, r.lang);
      if (lists) out[r.lang] = roundView(parseGuesses(r.guesses), dailyWord(lists, r.lang, day));
    }
    return out;
  }
  async function award(env, id, now) {
    const r = await env.DB.prepare("INSERT OR IGNORE INTO user_badges (discord_id, badge, earned_at) VALUES (?, 'wordsmith', ?)").bind(id, now).run().catch(() => null);
    return r?.meta?.changes ? ["wordsmith"] : [];
  }

  return {
    /** GET /api/five/daily: today's number, when the next word comes, and (signed in) both rounds + the streak. */
    async today(req, env, now = Date.now()) {
      if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
      const base = head(now), priv = { "cache-control": "private, no-store" };
      const u = await getUser(req, env).catch(() => null);
      if (!u) return json({ ...base, signed: false }, 200, priv);
      const id = String(u.id);
      try {
        const [st, state] = await Promise.all([streakRow(env, id), rounds(env, id, base.day)]);
        return json({ ...base, signed: true, state, streak: view(st, base.day) }, 200, priv);
      } catch (e) {
        if (noTable(e)) return json({ ...base, signed: false, unavailable: true }, 200, priv);   // Worker before migration 0036: play as a guest
        throw e;
      }
    },

    /** POST /api/five/daily/guess { lang, day, guess, prior? }: grades one guess. */
    async guess(req, env, now = Date.now()) {
      if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
      if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
      const raw = await req.text().catch(() => "");
      if (raw.length > 600) return json({ error: "too large" }, 413);
      let b = null; try { b = JSON.parse(raw); } catch { /* 400 below */ }
      const lang = b?.lang;
      if (!b || !LANGS.includes(lang) || typeof b.guess !== "string") return json({ error: "invalid" }, 400);
      const base = head(now);
      if (b.day !== base.day) return json({ error: "day", ...base }, 409);
      const lists = await loadLists(env, lang);
      if (!lists) return json({ error: "unavailable" }, 503);
      const g = b.guess.toUpperCase();
      if (!okWord(lists, lang, g)) return json({ error: "word" }, 422);
      const answer = dailyWord(lists, lang, base.day);
      const asGuest = async () => {
        // Guest: the earlier guesses come back as the round token this endpoint signed after the last guess (none for
        // the first guess). A browser cannot claim guesses it never made, so the answer only comes back after the
        // round really ended here. Nothing is stored. A solve also returns the next signed day streak.
        if (!(await sealKey(env))) return json({ error: "unavailable" }, 503);
        const prior = b.tok == null ? [] : await readRound(env, b.tok, base.day, lang);
        if (!prior) return json({ error: "token" }, 400);
        const was = roundView(prior, answer);
        if (was.done) return json({ error: "done", state: was }, 409);
        const state = roundView([...prior, g], answer);
        const out = { ok: true, mark: state.marks.at(-1), state, tok: await roundTok(env, base.day, lang, state.guesses), ...base };
        if (state.solved) {
          const s = solveStreak(await readStreak(env, b.stk), base.day);
          out.streak = liveStreak(s, base.day);
          out.stk = await streakTok(env, s);
        }
        return json(out);
      };
      const u = await getUser(req, env).catch(() => null);
      if (!u) return asGuest();
      const id = String(u.id);
      try {
        const [row, st0] = await Promise.all([
          env.DB.prepare("SELECT guesses FROM five_daily WHERE discord_id = ? AND day = ? AND lang = ?").bind(id, base.day, lang).first(),
          streakRow(env, id),
        ]);
        const before = row ? parseGuesses(row.guesses) : [];
        const was = roundView(before, answer);
        if (was.done) return json({ error: "done", state: was, streak: view(st0, base.day) }, 409);
        const state = roundView([...before, g], answer);
        const text = state.guesses.join(",");
        // Optimistic: a second tab that guessed meanwhile makes this write miss; the client reloads the round.
        const stmts = [row
          ? env.DB.prepare("UPDATE five_daily SET guesses = ?, solved = ?, done = ?, updated_at = ? WHERE discord_id = ? AND day = ? AND lang = ? AND guesses = ?")
            .bind(text, state.solved ? 1 : 0, state.done ? 1 : 0, now, id, base.day, lang, row.guesses)
          : env.DB.prepare("INSERT OR IGNORE INTO five_daily (discord_id, day, lang, guesses, solved, done, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(id, base.day, lang, text, state.solved ? 1 : 0, state.done ? 1 : 0, now)];
        let st = st0, s = null;
        if (state.solved) {
          // Same transaction as the round (D1 batch), and only when this round write landed: a solve always counts.
          s = solveStreak(st0, base.day);
          const landed = [id, base.day, lang, text];
          stmts.push(env.DB.prepare(`INSERT INTO five_streak (discord_id, current, best, last_day, lang, remind, stop, updated_at)
            SELECT ?, ?, ?, ?, ?, 0, ?, ? WHERE EXISTS (SELECT 1 FROM five_daily WHERE discord_id = ? AND day = ? AND lang = ? AND guesses = ? AND solved = 1)
            ON CONFLICT(discord_id) DO UPDATE SET current=excluded.current, best=excluded.best, last_day=excluded.last_day, lang=excluded.lang, updated_at=excluded.updated_at`)
            .bind(id, s.current, s.best, s.last, lang, token(), now, ...landed));
          stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO user_badges (discord_id, badge, earned_at)
            SELECT ?, 'wordsmith', ? WHERE EXISTS (SELECT 1 FROM five_daily WHERE discord_id = ? AND day = ? AND lang = ? AND guesses = ? AND solved = 1)`)
            .bind(id, now, ...landed));
        }
        const res = await env.DB.batch(stmts);
        if (!res[0].meta?.changes) return json({ error: "conflict", state: (await rounds(env, id, base.day))[lang] }, 409);
        const unlocked = s && res[2]?.meta?.changes ? ["wordsmith"] : [];
        if (s) st = { ...s, remind: st0?.remind || 0 };
        return json({ ok: true, mark: state.marks.at(-1), state, streak: view(st, base.day), ...(unlocked.length ? { unlocked } : {}), ...base });
      } catch (e) {
        if (noTable(e)) return asGuest();   // Worker before migration 0036: the client plays as a guest (see today())
        throw e;
      }
    },

    /** POST /api/five/daily/merge { stk, tok: { de, en } }: a guest's daily progress joins the account after sign-in.
     *  Only what this Worker signed counts: today's round tokens and the guest's signed day streak. A browser cannot
     *  claim a longer streak or a round it never played, and no answer comes back for a round that did not end here. */
    async merge(req, env, now = Date.now()) {
      if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
      if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
      const u = await getUser(req, env).catch(() => null);
      if (!u) return json({ error: "unauthorized" }, 401);
      const raw = await req.text().catch(() => "");
      if (raw.length > 1000) return json({ error: "too large" }, 413);
      let b = null; try { b = JSON.parse(raw); } catch { /* 400 below */ }
      if (!b || typeof b !== "object") return json({ error: "invalid" }, 400);
      const id = String(u.id), { day } = head(now), st = [];
      try {
        const [cur, have] = await Promise.all([streakRow(env, id), rounds(env, id, day)]);
        let solvedToday = false, solvedLang = null;
        for (const lang of LANGS) {
          if (have[lang] || b.tok?.[lang] == null) continue;
          const words = await readRound(env, b.tok[lang], day, lang);
          const lists = words && words.length ? await loadLists(env, lang) : null;
          if (!lists) continue;
          const v = roundView(words, dailyWord(lists, lang, day));
          st.push(env.DB.prepare("INSERT OR IGNORE INTO five_daily (discord_id, day, lang, guesses, solved, done, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(id, day, lang, words.join(","), v.solved ? 1 : 0, v.done ? 1 : 0, now));
          if (v.solved) { solvedToday = true; solvedLang = lang; }
        }
        const local = await readStreak(env, b.stk);
        let s = { current: cur?.current || 0, best: cur?.best || 0, last: cur?.last ?? null };
        if (local && local.last <= day) {
          s.best = Math.max(s.best, local.best, local.current);
          if (local.last >= day - 1 && local.current > liveStreak(s, day).current) { s.current = local.current; s.last = local.last; }
        }
        if (solvedToday) s = solveStreak(s, day);
        s.best = Math.max(s.best, s.current);
        const changed = !cur || s.current !== cur.current || s.best !== cur.best || s.last !== cur.last;
        if (changed && (s.current || s.best)) st.push(writeStreak(env, id, s, solvedLang || (b.lang === "en" ? "en" : "de"), now));
        if (st.length) await env.DB.batch(st);
        const unlocked = solvedToday ? await award(env, id, now) : [];
        return json({ ok: true, state: await rounds(env, id, day), streak: view({ ...s, remind: cur?.remind || 0 }, day), ...(unlocked.length ? { unlocked } : {}) });
      } catch (e) {
        if (noTable(e)) return json({ error: "unavailable" }, 503);
        throw e;
      }
    },

    /** POST /api/five/remind { on }: the opt-in for the Discord reminder (signed in only). */
    async remind(req, env, now = Date.now()) {
      if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
      if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
      const u = await getUser(req, env).catch(() => null);
      if (!u) return json({ error: "unauthorized" }, 401);
      const b = await req.json().catch(() => null);
      if (!b || typeof b.on !== "boolean") return json({ error: "invalid" }, 400);
      try {
        await env.DB.prepare(`INSERT INTO five_streak (discord_id, current, best, last_day, lang, remind, stop, updated_at) VALUES (?, 0, 0, NULL, ?, ?, ?, ?)
          ON CONFLICT(discord_id) DO UPDATE SET remind = excluded.remind, stop = COALESCE(five_streak.stop, excluded.stop), updated_at = excluded.updated_at`)
          .bind(String(u.id), b.lang === "en" ? "en" : "de", b.on ? 1 : 0, token(), now).run();
        return json({ ok: true, remind: b.on ? 1 : 0 });
      } catch (e) {
        if (noTable(e)) return json({ error: "unavailable" }, 503);
        throw e;
      }
    },

    /** /five/stop?t=<token>: the stop link of every reminder. GET only asks (Discord and mail scanners open links);
     *  the button POSTs the same token. The token is random per player and says nothing about the account. */
    async stop(req, env, url, lang) {
      const en = lang === "en", T = (de, e) => (en ? e : de);
      const t = req.method === "POST" ? new URLSearchParams(await req.text().catch(() => "")).get("t") : url.searchParams.get("t");
      const valid = typeof t === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(t);
      let body;
      if (req.method === "POST") {
        let n = 0;
        if (valid) n = (await env.DB.prepare("UPDATE five_streak SET remind = 0, updated_at = ? WHERE stop = ? AND remind <> 0").bind(Date.now(), t).run().catch(() => null))?.meta?.changes || 0;
        const known = n || (valid && await env.DB.prepare("SELECT 1 FROM five_streak WHERE stop = ?").bind(t).first().catch(() => null));
        body = known ? `<h1>${T("Erinnerungen sind aus", "Reminders are off")}</h1><p>${T("Cinder schreibt dir keine Fünf-Erinnerungen mehr. Im Profil unter Einstellungen kannst du sie wieder einschalten.", "Cinder won’t send you Five reminders any more. You can turn them back on in your profile settings.")}</p>`
          : `<h1>${T("Link nicht gefunden", "Link not found")}</h1><p>${T("Dieser Abmelde-Link ist ungültig. Im Profil unter Einstellungen kannst du die Erinnerung ausschalten.", "This stop link is not valid. You can turn the reminder off in your profile settings.")}</p>`;
      } else if (req.method === "GET" || req.method === "HEAD") {
        body = valid ? `<h1>${T("Fünf-Erinnerungen ausschalten?", "Turn off Five reminders?")}</h1><p>${T("Cinder erinnert dich auf Discord, wenn deine Serie beim Wort des Tages bald reißt.", "Cinder reminds you on Discord when your word-of-the-day streak is about to break.")}</p>
<form method="post" action="/five/stop${en ? "?lang=en" : ""}"><input type="hidden" name="t" value="${t}"><button type="submit">${T("Erinnerungen ausschalten", "Turn reminders off")}</button></form>`
          : `<h1>${T("Link nicht gefunden", "Link not found")}</h1><p>${T("Dieser Abmelde-Link ist ungültig.", "This stop link is not valid.")}</p>`;
      } else return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD, POST" } });
      const html = `<!doctype html><html lang="${en ? "en" : "de"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${T("Fünf-Erinnerungen", "Five reminders")} · NwebOS</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#3a6ea5;font:15px/1.5 Tahoma,Verdana,system-ui,sans-serif;color:#1b2238}
main{max-width:420px;margin:16px;background:#ece9d8;border:3px solid #0a246a;border-radius:8px 8px 4px 4px;padding:0 0 16px;box-shadow:0 8px 24px #0006}
main>b{display:block;background:linear-gradient(#0a5fd8,#0842a8);color:#fff;padding:6px 12px;border-radius:4px 4px 0 0}h1{font-size:18px;margin:14px 16px 6px}p,form{margin:6px 16px}
button,a.b{display:inline-block;font:inherit;padding:8px 14px;min-height:44px;border:1px solid #003c74;border-radius:3px;background:#f4f3ee;color:#1b2238;cursor:pointer;text-decoration:none}
button:focus-visible,a:focus-visible{outline:2px solid #0a246a;outline-offset:2px}a{color:#0b4fb3}</style></head>
<body><main><b>${T("Fünf", "Five")}</b>${body}<p><a class="b" href="${en ? "/en" : ""}/five">${T("Zu Fünf", "Open Five")}</a></p></main></body></html>`;
      return new Response(req.method === "HEAD" ? null : html, { status: valid || req.method === "GET" ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
    },
  };
}

/** The cron part (hourly, src/worker.js scheduled): at 16:23 Berlin (Nils, Q-52: around 16:00, never later), players
 *  who opted in, whose streak is at least `min` days and who have not solved today's word get one Discord DM through
 *  Cinder. The day is marked BEFORE the call, so an overlapping run never sends twice. A failed call ("error") clears
 *  the mark again: with the default single hour nothing retries it (no later DM that day), but an extra hour in
 *  FIVE_REMIND_HOURS would, and Cinder drops a repeat for the same player and day.
 *  `send(item)` resolves to "sent" | "closed" | "error". Off (no work, no query) without the CINDER binding + secret. */
export async function fiveReminders(env, now = Date.now(), send = cinderSender(env)) {
  if (!send) return { off: true };
  const hours = String(env.FIVE_REMIND_HOURS || "").split(",").filter((x) => x.trim() !== "").map(Number).filter((h) => Number.isInteger(h) && h >= 0 && h < 24);
  const hour = berlinHour(now);
  if (!(hours.length ? hours : REMIND_HOURS).includes(hour)) return { skipped: hour };
  const day = dayOf(now), min = Math.max(1, Number(env.FIVE_REMIND_MIN_STREAK) || REMIND_MIN_STREAK);
  let rows;
  try {
    ({ results: rows } = await env.DB.prepare(`SELECT s.discord_id AS id, s.current, s.stop, COALESCE(p.lang, s.lang) AS lang FROM five_streak s
      LEFT JOIN user_prefs p ON p.discord_id = s.discord_id
      WHERE s.remind = 1 AND s.last_day = ? AND s.current >= ? AND COALESCE(s.reminded_day, 0) < ? ORDER BY s.current DESC LIMIT ?`).bind(day - 1, min, day, REMIND_BATCH).all());
  } catch (e) { if (noTable(e)) return { off: true }; throw e; }
  const out = { day, sent: 0, closed: 0, failed: 0 };
  for (const r of rows || []) {
    const claim = await env.DB.prepare("UPDATE five_streak SET reminded_day = ? WHERE discord_id = ? AND COALESCE(reminded_day, 0) < ?").bind(day, r.id, day).run();
    if (!claim.meta?.changes) continue;   // another run took it
    const result = await send({ user: String(r.id), lang: r.lang === "en" ? "en" : "de", day, streak: r.current, stop: r.stop || "" }).catch(() => "error");
    if (result === "sent") out.sent++;
    else if (result === "closed") {
      out.closed++;
      // DMs closed (or no shared server): pause instead of knocking every evening. The profile says so; turning it on again resets it.
      await env.DB.prepare("UPDATE five_streak SET remind = 2 WHERE discord_id = ? AND remind = 1").bind(r.id).run().catch(() => {});
    } else {
      out.failed++;
      await env.DB.prepare("UPDATE five_streak SET reminded_day = NULL WHERE discord_id = ? AND reminded_day = ?").bind(r.id, day).run().catch(() => {});
    }
  }
  return out;
}

/** The Cinder call over the service binding (docs/five-daily.md). null when the binding or the secret is missing. */
export function cinderSender(env) {
  if (!env.CINDER || typeof env.CINDER.fetch !== "function" || !env.CINDER_SECRET) return null;
  return async (item) => {
    const r = await env.CINDER.fetch("https://cinder.internal/internal/five-reminder", {
      method: "POST", headers: { "content-type": "application/json", "x-cinder-secret": env.CINDER_SECRET }, body: JSON.stringify(item),
    });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.sent) return "sent";
    if (j?.reason === "closed") return "closed";
    return "error";
  };
}

/** Old rounds are only needed for today (and yesterday, for a player near midnight): drop the rest once a day. */
export async function fivePurge(env, now = Date.now()) {
  if (berlinHour(now) !== 4) return 0;
  const r = await env.DB.prepare("DELETE FROM five_daily WHERE day < ?").bind(dayOf(now) - 2).run().catch(() => null);
  return r?.meta?.changes || 0;
}

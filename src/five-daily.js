// Fünf: word of the day, daily streak and the opt-in Discord reminder (T-101, docs/five-daily.md).
// One word per Berlin day and language for everyone. The answer never reaches the client before the round ends: the
// Worker grades every guess (POST /api/five/daily/guess) and reveals the word only when the round is over. Guests keep
// their round and streak in the browser and send their earlier guesses with each new one (stateless check); signed-in
// players keep both on the server (migration 0036: five_daily, five_streak).
// Cost (D1 free tier, #126): a guest costs no D1 query at all; a signed-in player one read per open and one or two
// writes per guess. The reminder runs inside the existing hourly cron and does nothing outside 21:00-22:59 Berlin.

/** Wort des Tages #1 is the Berlin day 2026-12-18. */
export const EPOCH_DATE = "2026-12-18";
const EPOCH = Date.parse(EPOCH_DATE + "T00:00:00Z");
const TZ = "Europe/Berlin";
export const MAX_GUESSES = 6;
/** Reminders: Berlin hours in which the cron may send them (about three hours before midnight, a second pass at 22:xx
 *  for anyone the first run did not reach) and the shortest streak worth a message. Both can be overridden by vars. */
export const REMIND_HOURS = [21, 22];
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
/** The day number of an instant: #1 on EPOCH_DATE, +1 every Berlin midnight. */
export function dayOf(now = Date.now()) { return Math.round((Date.parse(berlinDate(now) + "T00:00:00Z") - EPOCH) / 864e5) + 1; }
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
   Secret-free but not guessable at a glance: each language walks through its whole solution list in an order that is
   reshuffled every cycle (Fisher-Yates driven by a small PRNG seeded from "fuenf:<lang>:<cycle>:<list length>"). No
   word repeats within a cycle. The code is public, so anyone can compute the schedule from the source; the point is that
   the game's page and API never carry it. Changing a solution list reshuffles the remaining schedule (see the docs). */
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
export function dailyWord(lists, lang, day) { const sol = lists.sol; return sol[dailyIndex(sol.length, lang, day)]; }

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
  const sol = [], ok = new Set();
  for (let line of String(txt).split("\n")) {
    line = line.trim();
    if (!line || line[0] === "#") continue;
    if (line[0] === "[") { sec = line; continue; }
    for (const w of line.split(/\s+/)) { if (w.length !== 5) continue; ok.add(w); if (sec === "[solutions]") sol.push(w); }
  }
  return sol.length ? { sol, ok } : null;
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
      if (raw.length > 400) return json({ error: "too large" }, 413);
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
      const asGuest = () => {
        // Guest: the earlier guesses come from the browser. Each must be a listed word and not the answer (a solved
        // round is over), at most five of them. Nothing is stored.
        const prior = Array.isArray(b.prior) ? b.prior.map((w) => String(w).toUpperCase()) : [];
        if (prior.length >= MAX_GUESSES || !prior.every((w) => okWord(lists, lang, w))) return json({ error: "invalid" }, 400);
        if (prior.includes(answer)) return json({ error: "done", state: roundView(prior, answer) }, 409);
        const state = roundView([...prior, g], answer);
        return json({ ok: true, mark: state.marks.at(-1), state, ...base });
      };
      const u = await getUser(req, env).catch(() => null);
      if (!u) return asGuest();
      const id = String(u.id);
      try {
        const row = await env.DB.prepare("SELECT guesses FROM five_daily WHERE discord_id = ? AND day = ? AND lang = ?").bind(id, base.day, lang).first();
        const before = row ? parseGuesses(row.guesses) : [];
        const was = roundView(before, answer);
        if (was.done) return json({ error: "done", state: was, streak: view(await streakRow(env, id), base.day) }, 409);
        const state = roundView([...before, g], answer);
        const text = state.guesses.join(",");
        // Optimistic: a second tab that guessed meanwhile makes this write miss; the client reloads the round.
        const w = row
          ? await env.DB.prepare("UPDATE five_daily SET guesses = ?, solved = ?, done = ?, updated_at = ? WHERE discord_id = ? AND day = ? AND lang = ? AND guesses = ?")
            .bind(text, state.solved ? 1 : 0, state.done ? 1 : 0, now, id, base.day, lang, row.guesses).run()
          : await env.DB.prepare("INSERT OR IGNORE INTO five_daily (discord_id, day, lang, guesses, solved, done, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(id, base.day, lang, text, state.solved ? 1 : 0, state.done ? 1 : 0, now).run();
        if (!w.meta?.changes) return json({ error: "conflict", state: (await rounds(env, id, base.day))[lang] }, 409);
        let st = await streakRow(env, id), unlocked = [];
        if (state.solved) {
          const s = solveStreak(st, base.day);
          await writeStreak(env, id, s, lang, now).run();
          st = { ...s, remind: st?.remind || 0 };
          unlocked = await award(env, id, now);
        }
        return json({ ok: true, mark: state.marks.at(-1), state, streak: view(st, base.day), ...(unlocked.length ? { unlocked } : {}), ...base });
      } catch (e) {
        if (noTable(e)) return asGuest();   // Worker before migration 0036: the client plays as a guest (see today())
        throw e;
      }
    },

    /** POST /api/five/daily/merge { streak: { current, best, last }, today: { de: [guesses], en: [...] } }: a guest's
     *  daily progress joins the account after sign-in. Today's rounds are replayed and checked like guesses; the streak
     *  can only be as long as the word of the day exists (day number), and a claimed solve today needs today's round. */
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
      const int = (v, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(n, hi) : 0; };
      try {
        const [cur, have] = await Promise.all([streakRow(env, id), rounds(env, id, day)]);
        let solvedToday = false, solvedLang = null;
        for (const lang of LANGS) {
          const list = b.today?.[lang];
          if (have[lang] || !Array.isArray(list) || !list.length || list.length > MAX_GUESSES) continue;
          const lists = await loadLists(env, lang);
          const words = list.map((w) => String(w).toUpperCase());
          if (!lists || !words.every((w) => okWord(lists, lang, w))) continue;
          const answer = dailyWord(lists, lang, day), hit = words.indexOf(answer);
          const kept = hit > -1 ? words.slice(0, hit + 1) : words;
          const v = roundView(kept, answer);
          st.push(env.DB.prepare("INSERT OR IGNORE INTO five_daily (discord_id, day, lang, guesses, solved, done, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(id, day, lang, kept.join(","), v.solved ? 1 : 0, v.done ? 1 : 0, now));
          if (v.solved) { solvedToday = true; solvedLang = lang; }
        }
        const local = b.streak && typeof b.streak === "object" ? b.streak : null;
        let s = { current: cur?.current || 0, best: cur?.best || 0, last: cur?.last ?? null };
        if (local) {
          const lc = Math.min(int(local.current, day), day), lb = Math.min(int(local.best, day), day);
          // A claimed solve today without today's round counts as "solved yesterday": the streak stays alive.
          let ll = local.last == null ? null : Math.min(int(local.last, day), day);
          if (ll === day && !solvedToday) ll = day - 1;
          s.best = Math.max(s.best, lb, lc);
          const mine = liveStreak(s, day).current;
          if (ll != null && ll >= day - 1 && lc > mine) { s.current = ll === day ? lc : Math.min(lc, day - 1); s.last = ll; }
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
        body = known ? `<h1>${T("Erinnerungen sind aus", "Reminders are off")}</h1><p>${T("Cinder schreibt dir keine Fünf-Erinnerungen mehr. Du kannst sie in Fünf oder im Profil wieder einschalten.", "Cinder won’t send you Five reminders any more. You can turn them back on in Five or in your profile.")}</p>`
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

/** The cron part (hourly, src/worker.js scheduled): about three hours before midnight, players who opted in, whose
 *  streak is at least `min` days and who have not solved today's word get one Discord DM through Cinder. The day is
 *  marked BEFORE the call, so a retry or an overlapping run never sends twice; a failed call is not retried that day.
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
    } else out.failed++;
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

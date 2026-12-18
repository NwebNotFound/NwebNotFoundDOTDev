// Fünf word of the day (T-101, src/five-daily.js): schedule, grading, streak, the API handlers on a local D1 copy and
// the reminder cron with a mock Cinder. No network, no Discord. Run: node scripts/five-daily-unit.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { makeD1, sqliteAvailable } from "./d1-sqlite.mjs";
import {
  EPOCH_DATE, berlinDate, berlinHour, dayOf, dateOfDay, nextWordAt, dailyIndex, dailyWord, marks, parseList, solveStreak, liveStreak,
  roundView, makeFiveDaily, fiveReminders, cinderSender, fivePurge, loadLists,
} from "../src/five-daily.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

/* ---------- calendar ---------- */
const at = (iso) => Date.parse(iso);
eq(berlinDate(at("2026-12-18T00:30:00+01:00")), "2026-12-18", "Berlin date just after midnight");
eq(berlinDate(at("2026-12-17T23:30:00Z")), "2026-12-18", "23:30 UTC is already the next Berlin day in winter");
eq(dayOf(at("2026-12-18T12:00:00+01:00")), 1, "#1 on the epoch day");
eq(dayOf(at("2026-12-19T00:00:01+01:00")), 2, "#2 one second after midnight");
eq(dateOfDay(1), EPOCH_DATE, "dateOfDay(1)");
eq(dateOfDay(dayOf(at("2027-07-01T12:00:00+02:00"))), "2027-07-01", "dateOfDay round trip in summer");
eq(nextWordAt(at("2026-12-18T21:00:00+01:00")), at("2026-12-19T00:00:00+01:00"), "next word: winter midnight");
eq(nextWordAt(at("2027-03-27T12:00:00+01:00")), at("2027-03-28T00:00:00+01:00"), "next word: before the spring switch");
eq(nextWordAt(at("2027-03-28T12:00:00+02:00")), at("2027-03-29T00:00:00+02:00"), "next word: on the spring switch day");
eq(nextWordAt(at("2027-10-31T12:00:00+01:00")), at("2027-11-01T00:00:00+01:00"), "next word: on the autumn switch day");
eq(berlinHour(at("2026-12-18T21:23:00+01:00")), 21, "Berlin hour");

/* ---------- lists, schedule, grading ---------- */
const real = { de: parseList(fs.readFileSync(ROOT + "public/design/fuenf-words-de.txt", "utf8")), en: parseList(fs.readFileSync(ROOT + "public/design/fuenf-words-en.txt", "utf8")) };
ok(real.de.sol.length >= 1000 && real.en.sol.length >= 1000, "real solution lists parse");
for (const lang of ["de", "en"]) {
  const len = real[lang].sol.length, seen = new Set();
  for (let d = 1; d <= len; d++) seen.add(dailyIndex(len, lang, d));
  eq(seen.size, len, `${lang}: no word repeats within one cycle`);
  eq(dailyIndex(len, lang, 5), dailyIndex(len, lang, 5), `${lang}: deterministic`);
  ok(dailyIndex(len, lang, len + 1) !== undefined, `${lang}: second cycle exists`);
  const firstTen = Array.from({ length: 10 }, (_, i) => dailyIndex(len, lang, i + 1));
  ok(firstTen.some((x, i) => x !== i), `${lang}: not the list order`);
}
ok(dailyWord(real.de, "de", 1) !== dailyWord(real.en, "en", 1), "DE and EN differ");
eq(marks("APFEL", "APFEL"), "ttttt", "all right");
eq(marks("LLAMA", "HALLO"), "oooss", "duplicate letters: each answer letter used once");
eq(marks("EERIE", "THEME"), "ossst", "duplicate E: exact first, then one 'elsewhere'");
const v = roundView(["SONNE"], "APFEL");
ok(!("answer" in v) && !v.done, "an unfinished round never carries the answer");
eq(roundView(["SONNE", "APFEL"], "APFEL").answer, "APFEL", "a solved round reveals");
eq(roundView(Array(6).fill("SONNE"), "APFEL").answer, "APFEL", "six misses reveal");

/* ---------- streak ---------- */
eq(solveStreak(null, 5), { current: 1, best: 1, last: 5 }, "first solve");
eq(solveStreak({ current: 3, best: 4, last: 4 }, 5), { current: 4, best: 4, last: 5 }, "yesterday solved: +1");
eq(solveStreak({ current: 4, best: 4, last: 5 }, 5), { current: 4, best: 4, last: 5 }, "same day twice (DE and EN): unchanged");
eq(solveStreak({ current: 9, best: 9, last: 3 }, 5), { current: 1, best: 9, last: 5 }, "a missed day restarts");
eq(liveStreak({ current: 4, best: 6, last: 4 }, 5), { current: 4, best: 6, today: false }, "alive until today ends");
eq(liveStreak({ current: 4, best: 6, last: 3 }, 5).current, 0, "broken after a whole day without a solve");

/* ---------- handlers on a local D1 ---------- */
if (!sqliteAvailable) console.log("five-daily-unit: node:sqlite missing, handler checks skipped");
else {
const json = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const MAIN = "nwebnotfound.dev";
const USERS = { a: { id: "111111111111111111" }, b: { id: "222222222222222222" } };
const getUser = async (req) => USERS[req.headers.get("x-user")] || null;
const api = makeFiveDaily({ json, getUser, MAIN });
const DB = makeD1();
const env = { DB, FIVE_LISTS: real };
const NOW = at("2026-12-20T15:00:00+01:00"), DAY = dayOf(NOW);   // #3
const ansDe = dailyWord(real.de, "de", DAY), ansEn = dailyWord(real.en, "en", DAY);
const wrongDe = real.de.sol.find((w) => w !== ansDe && marks(w, ansDe) !== "ttttt");
const wrongs = real.de.sol.filter((w) => w !== ansDe).slice(0, 6);
const R = (path, { method = "GET", body, user, origin = `https://${MAIN}` } = {}) => new Request("https://nwebnotfound.dev" + path, {
  method, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  headers: { "content-type": "application/json", ...(origin ? { origin } : {}), ...(user ? { "x-user": user } : {}) },
});
const J = async (res) => ({ s: res.status, j: await res.json().catch(() => null), h: res.headers });

// guest: today, a guess, no answer before the end, and the end reveals it
let r = await J(await api.today(R("/api/five/daily"), env, NOW));
eq([r.s, r.j.day, r.j.signed, r.j.date], [200, DAY, false, "2026-12-20"], "guest GET");
ok(!JSON.stringify(r.j).includes(ansDe) && !JSON.stringify(r.j).includes(ansEn), "GET never carries an answer");
eq(r.h.get("cache-control"), "private, no-store", "GET is private");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", body: { lang: "de", day: DAY, guess: wrongDe } }), env, NOW));
eq([r.s, r.j.mark, r.j.state.done], [200, marks(wrongDe, ansDe), false], "guest guess graded");
ok(!JSON.stringify(r.j).includes(ansDe) || wrongDe === ansDe, "no answer in an unfinished guest round");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", body: { lang: "de", day: DAY, guess: "QQQQQ" } }), env, NOW));
eq(r.s, 422, "unlisted word refused");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", body: { lang: "de", day: DAY - 1, guess: wrongDe } }), env, NOW));
eq([r.s, r.j.error, r.j.day], [409, "day", DAY], "yesterday's day number: 409 with today");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", origin: "https://evil.example", body: { lang: "de", day: DAY, guess: wrongDe } }), env, NOW));
eq(r.s, 403, "cross-site POST refused");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", body: { lang: "de", day: DAY, guess: wrongs[5], prior: wrongs.slice(0, 5) } }), env, NOW));
eq([r.s, r.j.state.done, r.j.state.answer], [200, true, ansDe], "guest: the sixth miss reveals");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", body: { lang: "de", day: DAY, guess: wrongDe, prior: wrongs.slice(0, 6) } }), env, NOW));
eq(r.s, 400, "guest: no seventh guess");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", body: { lang: "de", day: DAY, guess: wrongDe, prior: [ansDe] } }), env, NOW));
eq([r.s, r.j.error], [409, "done"], "guest: a solved round is over");
eq(DB.raw.prepare("SELECT COUNT(*) AS c FROM five_daily").get().c, 0, "guests store nothing");

// signed in: the round lives on the server, a solve extends the streak and awards Wordsmith once
DB.raw.prepare("INSERT INTO five_streak (discord_id, current, best, last_day, lang, remind, updated_at) VALUES (?, 2, 5, ?, 'de', 0, 1)").run(USERS.a.id, DAY - 1);
r = await J(await api.today(R("/api/five/daily", { user: "a" }), env, NOW));
eq([r.j.signed, r.j.state, r.j.streak], [true, { de: null, en: null }, { current: 2, best: 5, today: false, remind: 0 }], "signed GET");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "de", day: DAY, guess: wrongDe, prior: [ansDe] } }), env, NOW));
eq([r.s, r.j.state.guesses], [200, [wrongDe]], "signed: the browser's prior guesses are ignored");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "de", day: DAY, guess: ansDe } }), env, NOW));
eq([r.s, r.j.state.solved, r.j.state.answer, r.j.streak.current, r.j.streak.today, r.j.unlocked], [200, true, ansDe, 3, true, ["wordsmith"]], "signed solve: streak 3, Wordsmith");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "de", day: DAY, guess: wrongDe } }), env, NOW));
eq([r.s, r.j.error, r.j.state.answer], [409, "done", ansDe], "signed: no guess after the end");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "en", day: DAY, guess: ansEn } }), env, NOW));
eq([r.j.streak.current, r.j.unlocked], [3, undefined], "solving EN the same day does not count twice");
r = await J(await api.today(R("/api/five/daily", { user: "a" }), env, NOW));
eq([r.j.state.de.answer, r.j.state.de.guesses.length, r.j.state.en.solved], [ansDe, 2, true], "signed GET restores both rounds");

// merge: guest progress joins account b
r = await J(await api.merge(R("/api/five/daily/merge", { method: "POST", user: "b", body: { streak: { current: 50, best: 60, last: DAY }, today: { de: [wrongDe, ansDe, wrongDe] } } }), env, NOW));
eq([r.s, r.j.state.de.guesses, r.j.streak.current, r.j.streak.best], [200, [wrongDe, ansDe], DAY, DAY], "merge: replayed round, streak capped at the day number");
r = await J(await api.merge(R("/api/five/daily/merge", { method: "POST", user: "b", body: { streak: { current: 2, best: 2, last: DAY } } }), env, NOW));
eq(r.j.streak.current, DAY, "merge again changes nothing");
r = await J(await api.merge(R("/api/five/daily/merge", { method: "POST", body: {} }), env, NOW));
eq(r.s, 401, "merge needs a session");
const fresh = { id: "333333333333333333" }; USERS.c = fresh;
r = await J(await api.merge(R("/api/five/daily/merge", { method: "POST", user: "c", body: { streak: { current: 2, best: 2, last: DAY } } }), env, NOW));
eq([r.j.streak.current, r.j.streak.today], [2, false], "merge: a claimed solve today without the round counts as yesterday's");

// reminder opt-in and the stop link
r = await J(await api.remind(R("/api/five/remind", { method: "POST", user: "a", body: { on: true } }), env, NOW));
eq([r.s, r.j.remind], [200, 1], "opt in");
r = await J(await api.remind(R("/api/five/remind", { method: "POST", body: { on: true } }), env, NOW));
eq(r.s, 401, "opt in needs a session");
const stopA = DB.raw.prepare("SELECT stop FROM five_streak WHERE discord_id = ?").get(USERS.a.id).stop;
ok(/^[A-Za-z0-9_-]{16,64}$/.test(stopA), "random stop token");
let page = await api.stop(new Request("https://nwebnotfound.dev/five/stop?t=" + stopA), env, new URL("https://nwebnotfound.dev/five/stop?t=" + stopA), "de");
let html = await page.text();
ok(page.status === 200 && /<form method="post"/.test(html) && !html.includes(USERS.a.id), "GET asks, POST acts, no id on the page");
eq(DB.raw.prepare("SELECT remind FROM five_streak WHERE discord_id = ?").get(USERS.a.id).remind, 1, "GET changes nothing (link previews)");
page = await api.stop(new Request("https://nwebnotfound.dev/five/stop", { method: "POST", body: "t=" + stopA, headers: { "content-type": "application/x-www-form-urlencoded" } }), env, new URL("https://nwebnotfound.dev/five/stop"), "en");
html = await page.text();
ok(/Reminders are off/.test(html), "POST turns it off (EN)");
eq(DB.raw.prepare("SELECT remind FROM five_streak WHERE discord_id = ?").get(USERS.a.id).remind, 0, "remind = 0 after stop");
page = await api.stop(new Request("https://nwebnotfound.dev/five/stop", { method: "POST", body: "t=nope" }), env, new URL("https://nwebnotfound.dev/five/stop"), "de");
ok(page.status === 400 && /nicht gefunden/.test(await page.text()), "invalid token: 400");

/* ---------- the cron ---------- */
DB.raw.exec("DELETE FROM five_streak");
const ins = DB.raw.prepare("INSERT INTO five_streak (discord_id, current, best, last_day, lang, remind, reminded_day, stop, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)");
const T = (h) => at(`2026-12-20T${String(h).padStart(2, "0")}:23:00+01:00`);
ins.run("400000000000000001", 4, 4, DAY - 1, "de", 1, null, "stoptoken-aaaaaaaaaaaa");   // due
ins.run("400000000000000002", 4, 4, DAY, "de", 1, null, "stoptoken-bbbbbbbbbbbb");       // solved today
ins.run("400000000000000003", 1, 4, DAY - 1, "de", 1, null, "stoptoken-cccccccccccc");   // streak too short
ins.run("400000000000000004", 6, 6, DAY - 1, "en", 0, null, "stoptoken-dddddddddddd");   // not opted in
ins.run("400000000000000005", 3, 3, DAY - 2, "de", 1, null, "stoptoken-eeeeeeeeeeee");   // already broken
ins.run("400000000000000006", 9, 9, DAY - 1, "en", 1, null, "stoptoken-ffffffffffff");   // DMs closed
ins.run("400000000000000007", 2, 2, DAY - 1, "de", 1, DAY, "stoptoken-gggggggggggg");    // already reminded today
DB.raw.prepare("INSERT INTO user_prefs (discord_id, lang, updated_at) VALUES ('400000000000000001', 'en', 1)").run();
const sent = [];
const send = async (item) => { sent.push(item); return item.user === "400000000000000006" ? "closed" : "sent"; };
eq(await fiveReminders(env, T(20), send), { skipped: 20 }, "20:23: too early, no query");
eq(sent.length, 0, "nothing sent at 20:23");
let res = await fiveReminders(env, T(21), send);
eq([res.sent, res.closed, sent.map((x) => x.user).sort()], [1, 1, ["400000000000000001", "400000000000000006"]], "21:23: only the due ones");
eq(sent.find((x) => x.user === "400000000000000001"), { user: "400000000000000001", lang: "en", day: DAY, streak: 4, stop: "stoptoken-aaaaaaaaaaaa" }, "item: profile language wins");
eq(DB.raw.prepare("SELECT remind FROM five_streak WHERE discord_id = '400000000000000006'").get().remind, 2, "DMs closed: paused");
res = await fiveReminders(env, T(22), send);
eq([res.sent, sent.length], [0, 2], "22:23: at most one per day");
eq(await fiveReminders({ DB }, T(21)), { off: true }, "no CINDER binding: off");
eq(cinderSender({ CINDER: { fetch() {} } }), null, "binding without secret: off");
const calls = [];
const binding = { fetch: async (url, init) => { calls.push({ url, init }); return Response.json(JSON.parse(init.body).user.endsWith("1") ? { sent: true } : { sent: false, reason: "closed" }); } };
const via = cinderSender({ CINDER: binding, CINDER_SECRET: "x".repeat(24) });
eq([await via({ user: "41" }), await via({ user: "42" })], ["sent", "closed"], "service binding answers mapped");
eq([calls[0].url, calls[0].init.headers["x-cinder-secret"]], ["https://cinder.internal/internal/five-reminder", "x".repeat(24)], "path + secret header");
const failing = cinderSender({ CINDER: { fetch: async () => new Response("no", { status: 404 }) }, CINDER_SECRET: "y".repeat(24) });
eq(await failing({ user: "1" }), "error", "an old Cinder (404) is an error, not closed");

DB.raw.prepare("INSERT INTO five_daily (discord_id, day, lang, guesses, updated_at) VALUES ('x', ?, 'de', '', 1)").run(DAY - 5);
eq(await fivePurge(env, at("2026-12-20T12:00:00+01:00")), 0, "purge only at 04:xx");
eq(await fivePurge(env, at("2026-12-20T04:23:00+01:00")), 1, "purge drops old rounds");

// missing tables (Worker before migration 0036): signed-in players play as guests, the cron is off
const bare = { DB: makeD1({ schema: false }), FIVE_LISTS: real };
r = await J(await api.today(R("/api/five/daily", { user: "a" }), bare, NOW));
eq([r.s, r.j.signed, r.j.unavailable], [200, false, true], "no tables: GET answers as guest");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "de", day: DAY, guess: wrongDe } }), bare, NOW));
eq(r.s, 200, "no tables: guess graded as a guest");
eq(await fiveReminders({ ...bare, CINDER: binding, CINDER_SECRET: "z".repeat(24) }, T(21)), { off: true }, "no tables: cron off");
eq(await loadLists({}, "de"), null, "no ASSETS: no lists");

}
console.log(`five-daily-unit: ${n} checks ok`);

// Fünf word of the day (T-101, src/five-daily.js): schedule, grading, streak, the API handlers on a local D1 copy and
// the reminder cron with a mock Cinder. No network, no Discord. Run: node scripts/five-daily-unit.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { makeD1, sqliteAvailable } from "./d1-sqlite.mjs";
import {
  EPOCH_DATE, berlinDate, berlinHour, dayOf, dateOfDay, nextWordAt, dailyIndex, dailyWord, marks, parseList, solveStreak, liveStreak,
  roundView, makeFiveDaily, fiveReminders, cinderSender, fivePurge, loadLists, seal, unseal,
} from "../src/five-daily.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

/* ---------- calendar ---------- */
const at = (iso) => Date.parse(iso);
eq(berlinDate(at("2026-12-18T00:30:00+01:00")), "2026-12-18", "Berlin date just after midnight");
eq(berlinDate(at("2026-12-17T23:30:00Z")), "2026-12-18", "23:30 UTC is already the next Berlin day in winter");
eq(EPOCH_DATE, "2026-12-19", "launch day is #1");
eq(dayOf(at("2026-12-19T00:00:00+01:00")), 1, "#1 from launch midnight (Berlin)");
eq(dayOf(at("2026-12-19T23:59:59+01:00")), 1, "#1 all launch day");
eq(dayOf(at("2026-12-18T20:00:00+01:00")), 1, "the evening before launch already shows #1");
eq(dayOf(at("2026-12-01T12:00:00+01:00")), 1, "any day before launch counts as #1, never 0 or negative");
eq(dayOf(at("2026-12-19T23:30:00Z")), 2, "23:30 UTC on launch day is already #2 in Berlin");
eq(dayOf(at("2026-12-20T00:00:01+01:00")), 2, "#2 one second after midnight");
eq(dateOfDay(1), EPOCH_DATE, "dateOfDay(1)");
eq(dateOfDay(dayOf(at("2027-07-01T12:00:00+02:00"))), "2027-07-01", "dateOfDay round trip in summer");
eq(nextWordAt(at("2026-12-18T21:00:00+01:00")), at("2026-12-19T00:00:00+01:00"), "next word: winter midnight");
eq(nextWordAt(at("2027-03-27T12:00:00+01:00")), at("2027-03-28T00:00:00+01:00"), "next word: before the spring switch");
eq(nextWordAt(at("2027-03-28T12:00:00+02:00")), at("2027-03-29T00:00:00+02:00"), "next word: on the spring switch day");
eq(nextWordAt(at("2027-10-31T12:00:00+01:00")), at("2027-11-01T00:00:00+01:00"), "next word: on the autumn switch day");
eq(berlinHour(at("2026-12-18T16:23:00+01:00")), 16, "Berlin hour");

/* ---------- lists, schedule, grading ---------- */
const real = { de: parseList(fs.readFileSync(ROOT + "public/design/fuenf-words-de.txt", "utf8")), en: parseList(fs.readFileSync(ROOT + "public/design/fuenf-words-en.txt", "utf8")) };
ok(real.de.sol.length >= 1000 && real.en.sol.length >= 1000, "real solution lists parse");
/* the curated [daily] lists: only common, pleasant base forms (docs/five-daily.md) */
const BAD = ["PRINT", "APPLE", "KLAUS", "JUDEN", "HAMAS", "MESSI", "HÖCKE", "HORST", "TESLA", "KRIEG", "MORDE", "TÖTEN", "TOTEN", "OPFER", "TÄTER", "KREBS",
  "TUMOR", "VIRUS", "BOMBE", "ISLAM", "POLEN", "GROKO", "SKYPE", "LINUX", "EINEM", "IHREN", "WURDE", "POWER", "STORE", "PARTY"];
for (const lang of ["de", "en"]) {
  const d = real[lang].daily;
  ok(d.length >= 365, `${lang}: at least a year of daily words (${d.length})`);
  eq(new Set(d).size, d.length, `${lang}: no duplicate daily words`);
  eq(d.filter((w) => !(lang === "de" ? /^[A-ZÄÖÜ]{5}$/ : /^[A-Z]{5}$/).test(w)), [], `${lang}: every daily word has five letters`);
  eq(d.filter((w) => !real[lang].ok.has(w)), [], `${lang}: every daily word is a valid guess`);
  if (lang === "de") eq(d.filter((w) => BAD.includes(w)), [], "de: blocklisted words are not daily words");
  else eq(d.filter((w) => ["APPLE", "PRINT", "HENRY", "LAURA", "DEATH", "DRUGS", "CRIME", "BOMBS", "KILLS", "VIRUS", "WALES"].includes(w)), [], "en: blocklisted words are not daily words");
  for (let i = 1; i <= 30; i++) ok(d.includes(dailyWord(real[lang], lang, i)), `${lang}: day ${i} comes from [daily]`);
}
/* everyday words the first build had missed are valid guesses now; the offensive filter still holds */
ok(real.de.ok.size >= 9150 && real.en.ok.size >= 15870, `guess lists grew (${real.de.ok.size} DE, ${real.en.ok.size} EN)`);
ok(real.de.daily.length >= 450 && real.en.daily.length >= 466, `daily lists grew (${real.de.daily.length} DE, ${real.en.daily.length} EN)`);
for (const w of ["GABEL", "JACKE", "NEBEL", "FLUSS", "MONAT", "KNOPF", "MAUER", "TASSE", "NICHT", "LICHT", "WEISS", "GROSS", "BESEN", "KANNE"]) ok(real.de.ok.has(w), `de: ${w} is a valid guess`);
for (const w of ["GABEL", "NEBEL", "FLUSS", "MAUER", "KNOPF", "JACKE"]) ok(real.de.daily.includes(w), `de: ${w} can be a word of the day`);
for (const w of ["EMOJI", "INBOX", "LATTE", "PESTO", "RAMEN", "DECAF"]) ok(real.en.ok.has(w), `en: ${w} is a valid guess`);
for (const w of ["NAZIS", "NAZIR", "AFTER", "FRANK", "JAUCH"]) ok(!real.de.ok.has(w), `de: ${w} stays out of the guesses`);
for (const w of ["NOODS", "NAZIS"]) ok(!real.en.ok.has(w), `en: ${w} stays out of the guesses`);
ok(!real.de.daily.some((w) => BAD.includes(w)) && !real.en.daily.includes("APPLE"), "sample bad words absent");
eq(dailyWord({ sol: ["ALPHA"], ok: new Set(["ALPHA"]), daily: [] }, "de", 1), "ALPHA", "no [daily]: falls back to [solutions]");
for (const lang of ["de", "en"]) {
  const len = real[lang].daily.length, seen = new Set();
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
const env = { DB, FIVE_LISTS: real, SESSION_SECRET: "s".repeat(40) };
const NOW = at("2026-12-21T15:00:00+01:00"), DAY = dayOf(NOW);   // #3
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
eq([r.s, r.j.day, r.j.signed, r.j.date], [200, DAY, false, "2026-12-21"], "guest GET");
ok(!JSON.stringify(r.j).includes(ansDe) && !JSON.stringify(r.j).includes(ansEn), "GET never carries an answer");
eq(r.h.get("cache-control"), "private, no-store", "GET is private");
const guess = async (body, extra = {}, e = env) => J(await api.guess(R("/api/five/daily/guess", { method: "POST", body, ...extra }), e, NOW));
r = await guess({ lang: "de", day: DAY, guess: wrongDe });
eq([r.s, r.j.mark, r.j.state.done], [200, marks(wrongDe, ansDe), false], "guest guess graded");
ok(!JSON.stringify(r.j).includes(ansDe) || wrongDe === ansDe, "no answer in an unfinished guest round");
ok(typeof r.j.tok === "string" && (await unseal(env, r.j.tok)) === `r1|${DAY}|de|${wrongDe}`, "guest: the round comes back as a signed token");
const tok1 = r.j.tok;
r = await guess({ lang: "de", day: DAY, guess: "QQQQQ" });
eq(r.s, 422, "unlisted word refused");
r = await guess({ lang: "de", day: DAY - 1, guess: wrongDe });
eq([r.s, r.j.error, r.j.day], [409, "day", DAY], "yesterday's day number: 409 with today");
r = await guess({ lang: "de", day: DAY, guess: wrongDe }, { origin: "https://evil.example" });
eq(r.s, 403, "cross-site POST refused");
// review finding (high): five made-up misses plus one guess used to reveal the answer in one request
r = await guess({ lang: "de", day: DAY, guess: wrongs[5], prior: wrongs.slice(0, 5) });
eq([r.s, r.j.state.guesses.length, r.j.state.done, "answer" in r.j.state], [200, 1, false, false], "guest: claimed prior guesses are ignored, no answer");
r = await guess({ lang: "de", day: DAY, guess: wrongs[5], tok: `r1|${DAY}|de|${wrongs.slice(0, 5).join(",")}.AAAA` });
eq([r.s, r.j.error], [400, "token"], "guest: a forged round token is refused");
r = await guess({ lang: "de", day: DAY, guess: wrongs[5], tok: await seal({ SESSION_SECRET: "other".repeat(8) }, `r1|${DAY}|de|${wrongs.slice(0, 5).join(",")}`) });
eq(r.s, 400, "guest: a token signed with another key is refused");
r = await guess({ lang: "en", day: DAY, guess: real.en.sol[0], tok: tok1 });
eq(r.s, 400, "guest: a DE token does not count for EN");
// a real guest round: six misses, each step carries the last signed token
let tok = null;
for (let i = 0; i < 6; i++) { r = await guess({ lang: "de", day: DAY, guess: wrongs[i], ...(tok ? { tok } : {}) }); tok = r.j.tok; if (i < 5) ok(!("answer" in r.j.state), "guest: no answer before the end " + i); }
eq([r.s, r.j.state.done, r.j.state.answer, r.j.stk], [200, true, ansDe, undefined], "guest: the sixth real miss reveals, no streak");
r = await guess({ lang: "de", day: DAY, guess: wrongDe, tok });
eq([r.s, r.j.error], [409, "done"], "guest: no seventh guess");
// a guest solve returns the next signed streak; an old streak token continues it
const stkOld = await seal(env, `s1|4|7|${DAY - 1}`);
r = await guess({ lang: "de", day: DAY, guess: ansDe, tok: tok1, stk: stkOld });
eq([r.s, r.j.state.solved, r.j.streak, await unseal(env, r.j.stk)], [200, true, { current: 5, best: 7, today: true }, `s1|5|7|${DAY}`], "guest solve: signed streak +1");
const guestRound = r.j.tok, guestStk = r.j.stk;
r = await guess({ lang: "de", day: DAY, guess: wrongDe, tok: guestRound });
eq([r.s, r.j.error], [409, "done"], "guest: a solved round is over");
r = await guess({ lang: "de", day: DAY, guess: ansDe, stk: `s1|90|90|${DAY - 1}.AAAA` });
eq(r.j.streak.current, 1, "guest: a forged streak token starts at 1");
r = await guess({ lang: "de", day: DAY, guess: wrongDe }, {}, { ...env, SESSION_SECRET: "" });
eq(r.s, 503, "guest: no SESSION_SECRET, no daily");
eq(DB.raw.prepare("SELECT COUNT(*) AS c FROM five_daily").get().c, 0, "guests store nothing");

// signed in: the round lives on the server, a solve extends the streak and awards Wordsmith once
DB.raw.prepare("INSERT INTO five_streak (discord_id, current, best, last_day, lang, remind, updated_at) VALUES (?, 2, 5, ?, 'de', 0, 1)").run(USERS.a.id, DAY - 1);
r = await J(await api.today(R("/api/five/daily", { user: "a" }), env, NOW));
eq([r.j.signed, r.j.state, r.j.streak], [true, { de: null, en: null }, { current: 2, best: 5, today: false, remind: 0 }], "signed GET");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "de", day: DAY, guess: wrongDe, prior: [ansDe] } }), env, NOW));
eq([r.s, r.j.state.guesses, r.j.tok], [200, [wrongDe], undefined], "signed: the browser's prior guesses are ignored, no token");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "de", day: DAY, guess: ansDe } }), env, NOW));
eq([r.s, r.j.state.solved, r.j.state.answer, r.j.streak.current, r.j.streak.today, r.j.unlocked], [200, true, ansDe, 3, true, ["wordsmith"]], "signed solve: streak 3, Wordsmith");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "de", day: DAY, guess: wrongDe } }), env, NOW));
eq([r.s, r.j.error, r.j.state.answer], [409, "done", ansDe], "signed: no guess after the end");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "en", day: DAY, guess: ansEn } }), env, NOW));
eq([r.j.streak.current, r.j.unlocked], [3, undefined], "solving EN the same day does not count twice");
r = await J(await api.today(R("/api/five/daily", { user: "a" }), env, NOW));
eq([r.j.state.de.answer, r.j.state.de.guesses.length, r.j.state.en.solved], [ansDe, 2, true], "signed GET restores both rounds");

// merge: guest progress joins account b, only as signed tokens
r = await J(await api.merge(R("/api/five/daily/merge", { method: "POST", user: "b", body: { stk: guestStk, tok: { de: guestRound } } }), env, NOW));
eq([r.s, r.j.state.de.guesses, r.j.state.de.answer, r.j.streak.current, r.j.streak.best, r.j.unlocked], [200, [wrongDe, ansDe], ansDe, 5, 7, ["wordsmith"]], "merge: signed round and signed streak");
r = await J(await api.merge(R("/api/five/daily/merge", { method: "POST", user: "b", body: { stk: guestStk } }), env, NOW));
eq(r.j.streak.current, 5, "merge again changes nothing");
r = await J(await api.merge(R("/api/five/daily/merge", { method: "POST", body: {} }), env, NOW));
eq(r.s, 401, "merge needs a session");
USERS.c = { id: "333333333333333333" };
// review finding: claimed streaks and unplayed rounds used to be accepted (and returned the answer)
r = await J(await api.merge(R("/api/five/daily/merge", { method: "POST", user: "c", body: { streak: { current: 50, best: 60, last: DAY }, today: { de: [wrongDe, ansDe] }, stk: `s1|50|60|${DAY}.AAAA`, tok: { de: `r1|${DAY}|de|${ansDe}.AAAA` } } }), env, NOW));
eq([r.s, r.j.streak.current, r.j.streak.best, r.j.state.de], [200, 0, 0, null], "merge: unsigned claims count for nothing, no answer");
r = await J(await api.merge(R("/api/five/daily/merge", { method: "POST", user: "c", body: { tok: { de: await seal(env, `r1|${DAY - 1}|de|${wrongDe}`) } } }), env, NOW));
eq(r.j.state.de, null, "merge: yesterday's round token is not today's round");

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
const T = (h) => at(`2026-12-21T${String(h).padStart(2, "0")}:23:00+01:00`);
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
eq(await fiveReminders(env, T(15), send), { skipped: 15 }, "15:23: too early, no query");
eq(await fiveReminders(env, T(17), send), { skipped: 17 }, "17:23: later than 16:00 (Nils, Q-52), no query");
eq(sent.length, 0, "nothing sent outside 16:xx");
let res = await fiveReminders(env, T(16), send);
eq([res.sent, res.closed, sent.map((x) => x.user).sort()], [1, 1, ["400000000000000001", "400000000000000006"]], "16:23: only the due ones");
eq(sent.find((x) => x.user === "400000000000000001"), { user: "400000000000000001", lang: "en", day: DAY, streak: 4, stop: "stoptoken-aaaaaaaaaaaa" }, "item: profile language wins");
eq(DB.raw.prepare("SELECT remind FROM five_streak WHERE discord_id = '400000000000000006'").get().remind, 2, "DMs closed: paused");
res = await fiveReminders(env, T(16), send);
eq([res.sent, sent.length], [0, 2], "a second 16:xx run: at most one per day");
// a failed call clears the day's mark, so an extra hour from FIVE_REMIND_HOURS could retry it (Cinder dedupes)
ins.run("400000000000000008", 3, 3, DAY - 1, "de", 1, null, "stoptoken-hhhhhhhhhhhh");
res = await fiveReminders(env, T(16), async () => "error");
eq([res.failed, DB.raw.prepare("SELECT reminded_day FROM five_streak WHERE discord_id = '400000000000000008'").get().reminded_day], [1, null], "error: mark cleared");
res = await fiveReminders({ ...env, FIVE_REMIND_HOURS: "16,17" }, T(17), send);
eq([res.sent, sent.at(-1).user], [1, "400000000000000008"], "an extra hour retries the failed one");
eq(await fiveReminders({ DB }, T(16)), { off: true }, "no CINDER binding: off");
eq(cinderSender({ CINDER: { fetch() {} } }), null, "binding without secret: off");
const calls = [];
const binding = { fetch: async (url, init) => { calls.push({ url, init }); return Response.json(JSON.parse(init.body).user.endsWith("1") ? { sent: true } : { sent: false, reason: "closed" }); } };
const via = cinderSender({ CINDER: binding, CINDER_SECRET: "x".repeat(24) });
eq([await via({ user: "41" }), await via({ user: "42" })], ["sent", "closed"], "service binding answers mapped");
eq([calls[0].url, calls[0].init.headers["x-cinder-secret"]], ["https://cinder.internal/internal/five-reminder", "x".repeat(24)], "path + secret header");
const failing = cinderSender({ CINDER: { fetch: async () => new Response("no", { status: 404 }) }, CINDER_SECRET: "y".repeat(24) });
eq(await failing({ user: "1" }), "error", "an old Cinder (404) is an error, not closed");

DB.raw.prepare("INSERT INTO five_daily (discord_id, day, lang, guesses, updated_at) VALUES ('x', ?, 'de', '', 1)").run(DAY - 5);
eq(await fivePurge(env, at("2026-12-21T12:00:00+01:00")), 0, "purge only at 04:xx");
eq(await fivePurge(env, at("2026-12-21T04:23:00+01:00")), 1, "purge drops old rounds");

// missing tables (Worker before migration 0036): signed-in players play as guests, the cron is off
const bare = { DB: makeD1({ schema: false }), FIVE_LISTS: real, SESSION_SECRET: env.SESSION_SECRET };
r = await J(await api.today(R("/api/five/daily", { user: "a" }), bare, NOW));
eq([r.s, r.j.signed, r.j.unavailable], [200, false, true], "no tables: GET answers as guest");
r = await J(await api.guess(R("/api/five/daily/guess", { method: "POST", user: "a", body: { lang: "de", day: DAY, guess: wrongDe } }), bare, NOW));
eq(r.s, 200, "no tables: guess graded as a guest");
eq(await fiveReminders({ ...bare, CINDER: binding, CINDER_SECRET: "z".repeat(24) }, T(16)), { off: true }, "no tables: cron off");
eq(await loadLists({}, "de"), null, "no ASSETS: no lists");

}
console.log(`five-daily-unit: ${n} checks ok`);

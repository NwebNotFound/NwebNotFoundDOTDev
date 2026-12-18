#!/usr/bin/env node
// Unit tests for the Verwaltung data side (src/admin.js): validation, the /api/admin router (admin only, 404 for
// everyone else, Origin, versions -> 409, admin_log, guestbook hide/delete) and the windows' D1-or-fallback render.
// Runs alone (`node scripts/admin-unit.mjs`) and is imported by scripts/e2e.mjs so CI runs it.
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanBlock, cleanProject, cleanNews, makeAdmin, siteData, publicProjects, purgeSite, ADMIN_RATE } from "../src/admin.js";
import { nwebosPage, DEFAULT_BLOCKS } from "../src/nwebos.js";
import { changelog, changelogFeed, newsArticle } from "../src/nwebos-apps.js";

// ---- validation ----
assert.deepEqual(cleanBlock("home.hero", "de", { eyebrow: " Hi ", name: "Nils", lead: "Text" }), { eyebrow: "Hi", name: "Nils", lead: "Text" });
assert.equal(cleanBlock("home.hero", "de", { name: "", lead: "x" }), null, "name required");
assert.equal(cleanBlock("home.hero", "*", { name: "Nils", lead: "x" }), null, "hero has no '*' language");
assert.equal(cleanBlock("home.xp", "*", { value: 1.5 }), null);
assert.deepEqual(cleanBlock("home.xp", "*", { value: 0.643 }), { value: 0.64 });
assert.deepEqual(cleanBlock("chirp.pins", "*", { website: "release-7" }), { website: "release-7", cardbound: "", blog: "", music: "", stories: "" });
assert.deepEqual(cleanBlock("chirp.pins", "*", { blog: "blog-my-post", music: "music-t1", stories: "stories-x.1" }), { website: "", cardbound: "", blog: "blog-my-post", music: "music-t1", stories: "stories-x.1" }, "Blog, Music and Writing can pin too");
for (const bad of [{ website: "7" }, { website: "release-7\"><b>" }, { cardbound: "release-7" }, { cardbound: 5 }, { blog: "music-x" }, { blog: "blog-x\"><b>" }, { stories: "blog-x" }]) assert.equal(cleanBlock("chirp.pins", "*", bad), null);
assert.equal(cleanBlock("home.facts", "de", { rows: Array(9).fill({ k: "a", v: "b" }) }), null, "max 8 rows");
assert.deepEqual(cleanBlock("home.facts", "en", { rows: [{ icon: "<x>", k: "Likes", v: "summer" }] }), { rows: [{ icon: "heart", k: "Likes", v: "summer" }] });
assert.equal(cleanBlock("nope", "de", {}), null);
assert.equal(cleanProject({ title_de: "A", status: "live", progress: 10, href: "/about" }).val.published, 0);
assert.deepEqual(cleanProject({ title_de: "A", status: "x", progress: 11, href: "javascript:alert(1)" }).err.sort(), ["href", "progress", "status"]);
assert.ok(cleanProject({ title_de: "A", status: "neu", progress: 0, href: "https://mc.nwebnotfound.dev/" }).val);
assert.deepEqual(cleanNews({ day: "2026-02-30", area: "website", title_de: "x" }).err, ["day"]);
assert.equal(cleanNews({ day: "2026-11-08", area: "blog", title_de: "x" }).val.status, "draft", "new news are drafts");

// ---- render: fallback = today's texts; D1 rows win ----
const pageOf = (site, lang = "de") => nwebosPage({ lang, app: "about", path: "/about", site });
const fb = pageOf(null);
assert.ok(fb.includes("<h1>Hi, ich bin Nils.</h1>") && fb.includes("#i-heart") && fb.includes("Mag</dt><dd>Pixel-Art, gemütliche Spiele, Sommer</dd>") && fb.includes('<em class="st live">Live</em>') && !fb.includes('title="100%"'), "fallback bio and app status without invented progress");
const site = { blocks: { "home.hero": { de: { name: "Nils <b>", lead: "Ich [[baue|1]] Dinge." } }, "home.facts": { de: { rows: [{ icon: "site", k: "Baut", v: "Neues" }] } }, "about.text": { de: { md: "**fett** <script>x</script>" } } },
  projects: [{ icon: "blog", title_de: "Neu-Projekt", title_en: null, status: "idee", progress: 2, text_de: "t", text_en: null, href: "javascript:x" }], changelog: null };
const d1 = pageOf(site), d1en = pageOf(site, "en");
assert.ok(d1.includes("Hi, ich bin Nils &lt;b&gt;.") && d1.includes("<p>Ich baue Dinge.</p>") && d1.includes("Baut</dt><dd>Neues</dd>") && !d1.includes("Mag</dt>"), "D1 blocks render, escaped, markers plain");
assert.ok(d1.includes("<strong>fett</strong>") && !d1.includes("<script>x"), "about.text Markdown sanitised");
assert.ok(d1.includes("Neu-Projekt") && d1.includes('<em class="st Idee">Idee</em>') && !d1.includes("Diese Website"), "D1 projects replace PROJ");
assert.ok(d1en.includes("Neu-Projekt") && d1en.includes('<em class="st Idee">Idea</em>') && d1en.includes("<h1>Hi, I'm Nils.</h1>"), "EN falls back per field: project title, hero default");
const withoutLink = pageOf({ projects: [{ ...site.projects[0], title_de: "Prototyp", href: "" }] });
assert.match(withoutLink, /<li><div class="project-note">.*?<b>Prototyp<\/b>/);
const game = { ...site.projects[0], id: 7, title_de: "CardBound", title_en: "CardBound", status: "bald", href: "" };
for (const lang of ["en", "de"]) {
  const live = { ...game, title_de: "Card Bound", title_en: "Card Bound", status: "live", href: "https://cardbound.nwebnotfound.dev/" };
  const desktop = projects => nwebosPage({ lang, site: { projects } });
  const html = desktop([live]);
  const row = html.split('<li data-project-id="7">')[1].split("</li>")[0];
  assert.ok(html.includes(`class="dicon" href="${live.href}" target="_blank" rel="noopener noreferrer"`));
  assert.ok(html.split('class="progs"')[1].includes(`href="${live.href}" target="_blank"`));
  assert.ok(html.includes('id="ic-cardbound"') && html.includes('"ic":"cardbound"'), "site search shows the shortcut");
  assert.ok(row.includes(`href="${live.href}" target="_blank"`) && row.includes("Playtest") && row.includes("v0.6.0"));
  assert.ok(row.includes(`href="${lang === "en" ? "/en" : ""}/chirp/@cardbound"`) && row.includes('data-sub="cardbound"'));
  assert.doesNotMatch(row, /project-progress|iframe/);
  for (const projects of [[], [game], [{ ...live, status:"bald" }], [{ ...live, href:live.href+"test" }]]) {
    assert.doesNotMatch(desktop(projects), /ic-cardbound|"ic":"cardbound"|class="game-launch"|card-bound\.png/);
  }
}
for (const lang of ["de", "en"]) {
  const card = overrides => pageOf({ projects: [{ ...game, ...overrides }] }, lang)
    .split('<li data-project-id="7">')[1]?.split("</li>")[0];
  const note = card({});
  assert.match(note, /^<div class="project-note">.*<b>CardBound<\/b>/, "public projects do not need a playable destination");
  assert.doesNotMatch(note, /<a\b|data-open=/, "no empty link or accidental Pixel Mines launch");
  assert.ok(note.includes(lang === "de" ? "Geplant" : "Planned"));
  assert.doesNotMatch(note, /progressbar|project-progress|\d+%/, "the status says it all: no progress bar");
  assert.match(card({ href: "/blog" }), new RegExp('^<a href="' + (lang === "de" ? "" : "/en") + '/blog" data-open="blog">'));
  for (const progress of [0, 10]) assert.doesNotMatch(card({ progress }), /progressbar|\d+%/);
  const project = nwebosPage({ lang, pixelwand: true, site: { projects: [
    { ...site.projects[0], title_de: "Minecraft", text_de: "Eigener Text", href: "https://mc.nwebnotfound.dev/", status: "live" },
    { ...site.projects[0], title_de: "Pixelwand", icon:"portfolio", progress:1, href: "/pixelwand", status: "idee" },
    { ...site.projects[0], title_de: "Musik", icon:"music", progress:3, href: "/music", status: "bald" }
  ] } });
  assert.match(project, /Eigener Text<\/small><\/span>.*?<em class="st paused">/);
  assert.match(project, /Pixelwand<\/b>.*?<em class="st live">Live/);
  assert.match(project, /Musik<\/b>.*?<em class="st open">/);
  assert.match(project, /3 (Projekte|projects), 1 live/);
  assert.doesNotMatch(project, /class="project-progress"/, "automatic app availability never invents a progress percentage");
  const released = nwebosPage({ lang, app:"portfolio", site:{liveAreas:new Set(["blog","music","stories"])} });
  for (const app of ["blog","music","writing"]) {
    assert.ok(released.split('class="project-catalog"')[1].split('data-open="' + app + '"')[1].split("</li>")[0].includes('class="st live">Live'));
  }
  const manual = nwebosPage({ lang, app:"portfolio", site:{liveAreas:new Set(["blog"]), projects:[
    { ...site.projects[0], title_de:"Blog", text_de:"Eigene Notiz", href:"/blog", status:"neu",progress:5 },
    { ...site.projects[0], id:101, icon:"writing", title_de:"Mein Roman", text_de:"Entwurf", href:"/writing", status:"bald",progress:3 },
    { ...site.projects[0], id:102, icon:"music", title_de:"Tape", text_de:"B-Seite", href:"/music", status:"bald",progress:3 },
    { ...site.projects[0], id:103, icon:"portfolio", title_de:"Zweites Bild", text_de:"Test", href:"/pixelwand", status:"idee",progress:1 },
  ]} });
  for (const id of [101,102,103]) {
    const custom = manual.split('data-project-id="' + id + '"')[1].split("</li>")[0];
    const expected = id === 103 ? ["Idee", "Idea"] : ["Geplant", "Planned"];
    assert.ok(custom.includes(`>${expected[lang === "de" ? 0 : 1]}</em>`), "keep the author's status even when linking to a known app");
    assert.doesNotMatch(custom, /aria-valuenow|progressbar/, "no progress bar on a custom row either");
  }
  assert.match(manual, /Eigene Notiz<\/small><\/span>.*?<em class="st neu">(?:In Arbeit|WIP)<\/em>/);
}
assert.ok(!withoutLink.match(/<ul class="files">.*?<\/ul>/s)[0].includes('href="" data-open="mines"') && !d1.includes('href="javascript:x"'));
assert.ok(!pageOf({ projects: [] }).includes("Diese Website"), "an empty published catalog is not the seed");
const day = new Date("2026-11-08T10:00:00Z");
const rows = [{ day: "2026-11-08", area: "blog", title_de: "D1-Neuigkeit", title_en: "D1 news", text_de: "Satz.", text_en: null, status: "live" }];
assert.ok(changelog("de", day, rows).includes("D1-Neuigkeit") && !changelog("de", day, rows).includes("Blog mit Editor"), "news from D1 replace SITE_LOG");
assert.ok(changelog("de", day).includes("Blog mit Editor"), "fallback SITE_LOG");
const dates = Array.from({ length: 14 }, (_, i) => ({ ...rows[0], day: "2026-12-" + String(i + 1).padStart(2, "0"), title_de: "News " + i }));
for (const lang of ["de", "en"]) {
  const timeline = changelog(lang, day, dates);
  // 18 Dec: an item links to its own article (/chirp/post/<id>), no longer to the day on the timeline. Each one resolves to
  // the entry with that title, which is also on the timeline.
  const links = [...changelogFeed(lang, day, dates).matchAll(/<title>([^<]+)<\/title>\s*<link>https:\/\/nwebnotfound\.dev(?:\/en)?\/chirp\/post\/([^<]+)<\/link>/g)];
  assert.ok(links.length >= 14);
  for (const [, name, id] of links) {
    assert.equal(newsArticle(lang, day, dates, [], decodeURIComponent(id))?.e?.title, name, "the article is the item");
    assert.ok(timeline.includes(name), "the entry is on the timeline");
  }
}
// #143 review: an English title never gets the German subline; a row without any English shows the German one
assert.ok(changelogFeed("en", day, rows).includes("D1 news") && !changelogFeed("en", day, rows).includes("Satz."), "feed from D1, EN title without the German subline");
assert.ok(changelogFeed("en", day, [{ ...rows[0], title_en: null }]).includes("Satz."), "feed from D1, no English at all: the German row");
assert.deepEqual(DEFAULT_BLOCKS["home.xp"]["*"], { value: 0.64 });
// before migration 0019 (no tables): the windows get nulls and keep today's texts, nothing throws
purgeSite();
const noTables = { DB: { prepare: () => ({}), batch: async () => { throw new Error("D1_ERROR: no such table: site_blocks"); } } };
assert.deepEqual(await siteData(noTables, 1), { blocks: {}, changelog: null });
assert.deepEqual(await publicProjects(noTables), [], "storage failure cannot resurrect withdrawn seed cards");
purgeSite();

// ---- router against a real SQLite behind a small D1 shim ----
let sqlite = null;
try { sqlite = await import("node:sqlite"); } catch { console.log("admin-unit: node:sqlite unavailable, API part skipped (e2e covers it over HTTP)"); }
if (sqlite) {
  const db = new sqlite.DatabaseSync(":memory:");
  db.exec(fs.readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  db.exec("INSERT INTO mc_links (discord_id, mc_name, mc_uuid, has_role, verified, updated_at) VALUES ('1','Nils','00000000-0000-4000-8000-000000000001',1,1,0),('2','Seller','00000000-0000-4000-8000-000000000002',1,1,0)");
  db.exec("INSERT INTO mc_player_ranks (uuid, name, rank, color, weight, updated_at) VALUES ('00000000000040008000000000000001','Nils','admin','c',100,0),('00000000-0000-4000-8000-000000000002','Seller','vip','6',40,0)");
  db.exec("INSERT INTO entries (name, message, discord_id) VALUES ('A','hallo','7'),('B','spam','8')");
  const stmt = (sql) => { const st = db.prepare(sql); let a = []; const o = { sql, bind(...x) { a = x; return o; }, first: async () => st.get(...a) ?? null, all: async () => ({ results: st.all(...a) }), run: async () => ({ meta: { changes: Number(st.run(...a).changes) } }), _exec: () => (/^\s*(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql) ? { results: st.all(...a), meta: {} } : { meta: { changes: Number(st.run(...a).changes) } }) }; return o; };
  const env = { DB: { prepare: stmt, batch: async (list) => { db.exec("BEGIN"); try { const r = list.map((s) => s._exec()); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } } } };
  const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", ...h } });
  const users = { a: { id: "1", name: "Nils" }, v: { id: "2", name: "Seller" } };
  const A = makeAdmin({ json, getUser: async (req) => users[req.headers.get("x-u")] || null, MAIN: "nwebnotfound.dev", defaults: { blocks: DEFAULT_BLOCKS } });
  let clock = 1_000_000;
  const call = async (method, path, { u = "a", body, origin = "https://nwebnotfound.dev" } = {}) => {
    const url = new URL("https://nwebnotfound.dev" + path);
    const headers = { ...(u ? { "x-u": u } : {}), ...(origin ? { origin } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) };
    const res = await A.api(url.pathname, new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, url, (clock += 1000));
    return { s: res.status, j: await res.json().catch(() => null), h: res.headers };
  };
  const logN = () => db.prepare("SELECT COUNT(*) AS n FROM admin_log").get().n;

  // only admins; everyone else gets a 404 (also for unknown sections), writes need the Origin
  for (const u of [null, "v"]) for (const [m, p] of [["GET", "/api/admin/projects"], ["POST", "/api/admin/projects"], ["GET", "/api/admin/guestbook"]]) assert.equal((await call(m, p, { u, body: m === "POST" ? { title_de: "x" } : undefined })).s, 404, `${u} ${m} ${p}`);
  assert.equal((await call("GET", "/api/admin/nope")).s, 404);
  assert.equal((await call("POST", "/api/admin/projects", { origin: "https://evil.example", body: { title_de: "x", status: "live", progress: 1 } })).s, 403);
  const g = await call("GET", "/api/admin/projects");
  assert.equal(g.s, 200); assert.match(g.h.get("cache-control"), /private, no-store/);

  // projects: create (sort appended), save with version, stale version -> 409, delete; each write logged
  const c1 = await call("POST", "/api/admin/projects", { body: { title_de: "Eins", status: "live", progress: 10, href: "/about", icon: "about" } });
  const c2 = await call("POST", "/api/admin/projects", { body: { title_de: "Zwei", status: "bald", progress: 3 } });
  assert.equal(c1.s, 201); assert.equal(c2.j.item.sort, c1.j.item.sort + 1);
  assert.deepEqual(await publicProjects(env), [], "existing drafts are private and suppress the seed");
  assert.equal((await call("POST", "/api/admin/projects", { body: { title_de: "", status: "live", progress: 1 } })).s, 400);
  const sv = await call("PATCH", `/api/admin/projects/${c1.j.item.id}`, { body: { published: 1, text_de: "Neu", version: 1 } });
  assert.equal(sv.s, 200); assert.equal(sv.j.item.version, 2); assert.equal(sv.j.item.title_de, "Eins", "PATCH merges into the row");
  const stale = await call("PATCH", `/api/admin/projects/${c1.j.item.id}`, { body: { text_de: "Alt", version: 1 } });
  assert.equal(stale.s, 409); assert.equal(stale.j.item.text_de, "Neu", "409 carries the current row");
  const same = await call("PATCH", `/api/admin/projects/${c1.j.item.id}`, { body: { text_de: "Neu", version: 2 } });
  assert.ok(same.j.unchanged, "an identical save writes nothing");
  assert.equal((await call("DELETE", `/api/admin/projects/${c1.j.item.id}`, { body:{ version:1 } })).s, 409);
  assert.equal((await call("DELETE", `/api/admin/projects/${c2.j.item.id}`, { body:{} })).s, 400);
  assert.equal((await call("DELETE", `/api/admin/projects/${c2.j.item.id}`, { body:{ version:1 } })).s, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM projects").get().n, 1);
  const del = db.prepare("SELECT before_json FROM admin_log WHERE section='projects' AND action='delete'").get();
  assert.ok(del && JSON.parse(del.before_json).title_de === "Zwei", "delete keeps the row in admin_log");
  assert.equal(logN(), 1, "only the delete is logged (creates, saves, the 400, 409 and no-op are not)");

  // news: drafts are not public; publish -> live in siteData (purged at once), withdraw -> draft again
  const n1 = await call("POST", "/api/admin/changelog", { body: { day: "2026-11-08", area: "website", title_de: "Verwaltung", text_de: "Neu." } });
  purgeSite(); let sd = await siteData(env, clock);
  assert.equal(sd.changelog, null, "only a draft: the window keeps SITE_LOG (a first draft must not empty it)");
  const pub = await call("POST", `/api/admin/changelog/${n1.j.item.id}/publish`, { body: { version: 1 } });
  assert.equal(pub.j.item.status, "live");
  sd = await siteData(env, clock);
  assert.equal(sd.changelog[0].title_de, "Verwaltung", "publish purges the cache");
  assert.equal((await call("POST", `/api/admin/changelog/${n1.j.item.id}/withdraw`, { body: { version: 1 } })).s, 409, "withdraw with the old version");
  sd = await siteData(env, clock + 1000);
  assert.deepEqual((await publicProjects(env)).map((r) => r.title_de), ["Eins"]);
  // going live is logged however it is sent: PATCH status, or created straight as live; withdraw via PATCH too
  const pubs = () => db.prepare("SELECT action FROM admin_log WHERE section = 'changelog' ORDER BY id").all().map((r) => r.action).join(",");
  const n2 = await call("POST", "/api/admin/changelog", { body: { day: "2026-11-07", area: "blog", title_de: "Zwei", status: "draft" } });
  await call("PATCH", `/api/admin/changelog/${n2.j.item.id}`, { body: { status: "live", version: 1 } });
  await call("PATCH", `/api/admin/changelog/${n2.j.item.id}`, { body: { status: "draft", version: 2 } });
  await call("POST", "/api/admin/changelog", { body: { day: "2026-11-06", area: "blog", title_de: "Drei", status: "live" } });
  await call("PATCH", `/api/admin/changelog/${n2.j.item.id}`, { body: { text_de: "nur Text", version: 3 } });
  assert.equal(pubs(), "publish,publish,withdraw,publish", "publish (URL), publish + withdraw (PATCH status), publish (created live); a text save adds nothing");

  // text blocks: create needs version 0, then each save the current version
  const h0 = await call("GET", "/api/admin/home");
  assert.equal(h0.j.blocks["home.hero"].de, null); assert.equal(h0.j.defaults["home.hero"].de.name, "Nils");
  assert.equal((await call("PATCH", "/api/admin/home/home.hero", { body: { lang: "de", version: 0, data: { name: "Nils", lead: "Neu" } } })).s, 200);
  assert.equal((await call("PATCH", "/api/admin/home/home.hero", { body: { lang: "de", version: 0, data: { name: "Nils", lead: "Zweiter Tab" } } })).s, 409);
  const h2 = await call("PATCH", "/api/admin/home/home.hero", { body: { lang: "de", version: 1, data: { name: "Nils", lead: "Neuer" } } });
  assert.equal(h2.j.version, 2);
  assert.equal((await call("PATCH", "/api/admin/home/home.hero", { body: { lang: "de", version: 2, data: { name: "", lead: "x" } } })).s, 400);
  assert.equal((await siteData(env, clock)).blocks["home.hero"].de.lead, "Neuer");
  const same2 = await call("PATCH", "/api/admin/home/home.hero", { body: { lang: "de", version: 2, data: { name: "Nils", lead: "Neuer" } } });
  assert.ok(same2.j.unchanged && same2.j.version === 2, "an identical text autosave writes nothing");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM admin_log WHERE section = 'home'").get().n, 0, "text saves add no admin_log rows");

  // guestbook: hide (not public, reversible), delete; filters and counts
  const spam = db.prepare("SELECT id FROM entries WHERE message='spam'").get().id;
  db.exec(`UPDATE entries SET reported = 1 WHERE id = ${spam}`);
  let gb = await call("GET", "/api/admin/guestbook?filter=reported");
  assert.equal(gb.j.items.length, 1); assert.equal(gb.j.counts.reported, 1);
  assert.equal((await call("POST", `/api/admin/guestbook/${spam}/hide`)).s, 200);
  assert.deepEqual({ ...db.prepare(`SELECT hidden, reported FROM entries WHERE id = ${spam}`).get() }, { hidden: 1, reported: 0 }, "hiding clears the report");
  gb = await call("GET", "/api/admin/guestbook?filter=hidden");
  assert.equal(gb.j.items[0].message, "spam");
  assert.equal((await call("POST", `/api/admin/guestbook/${spam}/unhide`)).s, 200);
  db.exec(`INSERT INTO entries (name, message, discord_id, parent_id) VALUES ('C','antwort','9',${spam}); INSERT INTO entry_hearts SELECT id, '9', 0 FROM entries WHERE message IN ('spam', 'antwort')`);
  gb = await call("GET", "/api/admin/guestbook?filter=all");
  assert.equal(gb.j.items.find(x => x.message === "antwort").reply_to, "B", "a reply names its entry");
  assert.equal((await call("DELETE", `/api/admin/guestbook/${spam}`)).s, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entry_hearts").get().n, 0, "replies and hearts go with the entry");
  const gdel = JSON.parse(db.prepare("SELECT before_json FROM admin_log WHERE section = 'guestbook' AND action = 'delete'").get().before_json);
  assert.ok(!("message" in gdel) && !("discord_id" in gdel) && !("name" in gdel) && gdel.id === spam, "a deleted entry leaves no message or Discord id in admin_log");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entries").get().n, 1);
  assert.equal((await call("GET", "/api/admin/guestbook?filter=x")).s, 400);

  // Series activation from the chapter form cannot make other texts public.
  {
    const make = async (path, body) => call("POST", "/api/admin/" + path, { body });
    const update = async (path, body) => call("PATCH", "/api/admin/" + path, { body });
    const series = await make("series", { slug:"train", title_de:"Zug", status:"draft" });
    assert.equal(series.s, 201);
    const parent = "series/" + series.j.item.id;
    // Keep an independent Worker cache warm. Purging this editor's copy has
    // no effect on a reader on another isolate.
    const remote = await import("../src/writing.js?reader");
    const list = () => remote.writingIndex(env, "de", [], clock);
    const rss = async () => (await remote.writingFeeds(env, [], clock)).find(f => f.path === "/writing/feed.xml")?.xml || "";
    assert.deepEqual(await list(), []);
    const chapter = { slug:"chapter-seven", series_id:series.j.item.id, chapter:7, title_de:"Einsteigen", body_de:"Sieben", status:"live" };
    assert.equal((await make("writing", chapter)).j.error, "private_series");
    const draft = await make("writing", { ...chapter, status:"draft" });
    const target = "writing/" + draft.j.item.id;
    assert.equal((await update(target, { status:"live", version:1 })).j.error, "private_series");
    assert.equal((await update(parent, { status:"live", onlyDrafts:true, version:1 })).s, 200);
    assert.equal((await call("GET", "/api/admin/" + target)).j.item.status, "draft");
    const before = logN();
    assert.equal((await update(target, { status:"live", version:1 })).s, 200);
    assert.equal(logN(), before + 1);
    const visible = await list();
    assert.equal(visible[0].title, "Einsteigen");
    assert.equal(await list(), visible, "reuse the bodies when the visibility and versions still match");
    assert.match(await rss(), /Einsteigen/);
    assert.equal((await call("GET", "/api/admin/overview")).j.writing.live, 1);
    assert.equal((await update(parent, { status:"draft", version:2 })).s, 200);
    const overview = (await call("GET", "/api/admin/overview")).j;
    assert.equal(overview.writing.live, 0);
    const hiddenRSS = await rss();
    assert.match(hiddenRSS, /<rss /, "a hidden story leaves a valid empty channel");
    assert.doesNotMatch(hiddenRSS, /<item>|Einsteigen|chapter-seven/);
    const built = [{ slug: "old-public-chapter" }];
    assert.deepEqual(await remote.writingIndex(env, "de", built, clock), [], "never bring back pre-migration stories after hiding the only series");
    assert.deepEqual(await remote.writingIndex(env, "en", built, clock), []);
    assert.deepEqual(await list(), []);
    assert.ok(overview.recent.some(r => r.section === "writing" && r.status === "hidden"));
    const blocked = await update(parent, { status:"live", onlyDrafts:true, version:3 });
    assert.equal(blocked.s, 409);
    assert.equal(blocked.j.error, "series_has_publications");
    assert.equal((await call("GET", "/api/admin/" + parent)).j.item.status, "draft");
    assert.equal((await update(parent, { status:"live", version:3 })).s, 200);
    assert.equal((await make("writing", { ...chapter, slug:"chapter-nine", chapter:9 })).s, 201);
    assert.equal((await list()).length, 2);
    assert.equal((await update(parent, { title_de:"Am Gleis", version:4 })).s, 200);
    assert.equal((await list())[0].seriesTitle, "Am Gleis");
    assert.equal((await update(target, { title_de:"Abfahrt", version:2 })).s, 200);
    assert.match(await rss(), /Abfahrt/);
    assert.equal((await update(target, { status:"draft", version:3 })).s, 200);
    assert.equal((await list()).length, 1);
    assert.doesNotMatch(await rss(), /Abfahrt/);
  }
  // Chapter order of a series (drag and drop in the editor): renumbered in one batch under the unique (series_id, chapter) index.
  {
    const mk = async (path, body) => call("POST", "/api/admin/" + path, { body });
    const sid = (await mk("series", { slug: "order-book", title_de: "Reihenfolge", status: "live" })).j.item.id;
    const ids = [];
    for (const n of [1, 2, 3, 5]) ids.push((await mk("writing", { slug: "order-" + n, series_id: sid, chapter: n, title_de: "K" + n, body_de: "x", status: "draft" })).j.item.id);
    const [a, b, c, d] = ids;
    const chapters = () => db.prepare("SELECT id, chapter, version FROM writing_items WHERE series_id = ? ORDER BY chapter").all(sid).map((r) => ({ ...r }));
    const path = `/api/admin/series/${sid}/reorder`;
    db.prepare("INSERT INTO blog_reads (discord_id, post_id, pct, updated_at) VALUES ('2','writing:order-book:2',50,1),('2','writing:other:2',50,1)").run();
    const before = logN();
    // a swap would break the unique index row by row; the result is also compacted (1,2,3,5 -> 1..4)
    const r = await call("POST", path, { body: { from: [a, b, c, d], order: [c, a, d, b] } });
    assert.equal(r.s, 200); assert.equal(r.j.moved, 4);
    assert.deepEqual(chapters().map((x) => x.id), [c, a, d, b]); assert.deepEqual(chapters().map((x) => x.chapter), [1, 2, 3, 4]);
    assert.ok(chapters().every((x) => x.version === 2), "a moved chapter gets a new version, so an open editor sees a conflict");
    assert.equal(logN(), before + 1, "one admin_log row");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM blog_reads WHERE post_id LIKE 'writing:order-book:%'").get().n, 0, "reading progress of that series is dropped");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM blog_reads WHERE post_id = 'writing:other:2'").get().n, 1, "other series are untouched");
    // the unchanged ones are not written
    const v = chapters().map((x) => x.version);
    const same = await call("POST", path, { body: { from: [c, a, d, b], order: [c, a, d, b] } });
    assert.equal(same.s, 200); assert.ok(same.j.unchanged); assert.deepEqual(chapters().map((x) => x.version), v);
    const one = await call("POST", path, { body: { from: [c, a, d, b], order: [a, c, d, b] } });
    assert.equal(one.j.moved, 2, "swapping two moves two");
    // stale / wrong input: nothing changes
    assert.equal((await call("POST", path, { body: { from: [c, a, d, b], order: [b, a, c, d] } })).s, 409, "from is out of date");
    assert.equal((await call("POST", path, { body: { from: [a, c, d, b], order: [a, c, d] } })).s, 400, "length mismatch");
    assert.equal((await call("POST", path, { body: { from: [a, c, d], order: [a, c, d] } })).s, 409, "a chapter is missing");
    assert.equal((await call("POST", path, { body: { from: [a, c, d, b], order: [a, c, d, d] } })).s, 400, "duplicate");
    assert.equal((await call("POST", path, { body: { from: [a, c, d, b], order: [a, c, d, 99999] } })).s, 409, "foreign id");
    assert.equal((await call("POST", path, { body: { order: [a] } })).s, 400);
    assert.deepEqual(chapters().map((x) => x.id), [a, c, d, b]);
    assert.equal((await call("POST", path, { u: "v", body: { from: [a, c, d, b], order: [b, a, c, d] } })).s, 404, "admin only");
    assert.equal((await call("POST", path, { origin: "https://evil.example", body: { from: [a, c, d, b], order: [b, a, c, d] } })).s, 403);
    assert.equal((await call("GET", path)).s, 405);
    assert.equal((await call("POST", `/api/admin/writing/${a}/reorder`, { body: { from: [a], order: [a] } })).s, 405, "only a series reorders");
    // a chapter added after the editor looked: the last statement of the batch fails and everything is rolled back
    const e = (await mk("writing", { slug: "order-new", series_id: sid, chapter: 9, title_de: "Neu", body_de: "x" })).j.item.id;
    assert.equal((await call("POST", path, { body: { from: [a, c, d, b], order: [b, a, c, d] } })).s, 409);
    assert.deepEqual(chapters().map((x) => x.chapter), [1, 2, 3, 4, 9]);
    assert.equal((await call("POST", path, { body: { from: [a, c, d, b, e], order: [e, b, a, c, d] } })).s, 200);
    assert.deepEqual(chapters().map((x) => x.id), [e, b, a, c, d]);
    db.exec(`DELETE FROM writing_items WHERE series_id = ${sid}; DELETE FROM writing_series WHERE id = ${sid}`);
  }
  // runaway guard: more than ADMIN_RATE.max writes a minute -> 429 (reads are not counted)
  assert.equal((await call("DELETE", `/api/admin/projects/${c1.j.item.id}`, { body:{ version:2 } })).s, 200);
  assert.deepEqual(await publicProjects(env), [], "removing the final project must not revive the starter cards");
  assert.deepEqual((await call("GET", "/api/admin/projects")).j, { items:[], configured:true });
  const A2 = makeAdmin({ json, getUser: async () => users.a, MAIN: "nwebnotfound.dev" });
  let last = 0;
  for (let i = 0; i <= ADMIN_RATE.max; i++) { const url = new URL("https://nwebnotfound.dev/api/admin/projects/999999"); last = (await A2.api(url.pathname, new Request(url, { method: "DELETE", headers: { origin: "https://nwebnotfound.dev" } }), env, url, 5_000_000)).status; }
  assert.equal(last, 429);
}
console.log("admin-unit ok");

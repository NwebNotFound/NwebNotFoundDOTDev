// The Bibliothek data layer (T-83): one shelf for the site's own texts, the Card Bound library and what
// HaruReader publishes. Pure functions plus one cached fetch helper; nothing here touches D1 or renders HTML.
//   - Everything from outside is validated strictly (shapes, id patterns, size caps) and normalised. A bad book is
//     dropped, never the whole list, and never trusted as HTML. Haru text goes through the Markdown sanitiser later
//     (src/markdown.js); Card Bound paragraphs are plain text that the page escapes.
//   - Fetches run through caches.default for an hour (failures for five minutes), with a timeout and a byte cap.
//     `fetch` and `cache` are injectable, so tests never reach the network.
import { escapeHtml } from "./markdown.js";

export const HARU_BASE = "https://nwebnotfound.github.io/HaruReader/";
export const HARU_MANIFEST_URL = HARU_BASE + "content-manifest.json";
export const HARU_HOME = "https://nwebnotfound.github.io/HaruReader/";
export const CARDBOUND_HOST = "https://cardbound.nwebnotfound.dev";
export const CARDBOUND_LIBRARY_URL = CARDBOUND_HOST + "/updates/library.json";
export const CARDBOUND_LIBRARY_PAGE = CARDBOUND_HOST + "/updates";

export const LIBRARY_TTL_MS = 60 * 60 * 1000;
export const LIBRARY_FAIL_TTL_MS = 5 * 60 * 1000;
export const LIBRARY_TIMEOUT_MS = 4000;
export const LIBRARY_MAX_BYTES = 2 * 1024 * 1024;

export const LIMITS = {
  haruItems: 200, title: 200, preview: 600, tag: 40, tags: 12, warning: 500, haruText: 400 * 1024, frontmatter: 4096,
  cbBooks: 50, cbChapters: 120, cbParagraphs: 600, cbParagraph: 6000, cbSummary: 1000, cbTotalChars: 1_500_000,
};

/** Harutronic's own covers, by HaruReader item id. Everything else gets a blank cloth cover. */
export const HARU_COVERS = {
  "src-stories-last-stop-md": { src: "/content-assets/covers/haru-last-stop.jpg", width: 400, height: 600 },
  "src-skits-shots-in-suarmi-md": { src: "/content-assets/covers/haru-shots-in-suarmi.jpg", width: 400, height: 600 },
};

const ID_SEQ = /^[a-z0-9][a-z0-9-]{0,79}$/;
const ID_HARU = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const ID_CB = /^[a-z0-9][a-z0-9-]{0,79}$/;
const PATH_HARU = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._\/-]{0,200}\.md$/;
const CB_COVER = /^https:\/\/cardbound\.nwebnotfound\.dev\/[A-Za-z0-9._\/-]{1,200}\.png$/;
const CB_URL = /^https:\/\/cardbound\.nwebnotfound\.dev\/[A-Za-z0-9._~\/?#=&%+-]{0,300}$/;
// Control characters and lone surrogates out; text stays text.
// eslint-disable-next-line no-control-regex
const CLEAN_INLINE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufffe\uffff]/g;

const str = (v, max) => (typeof v === "string" ? v.replace(CLEAN_INLINE, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
/* A content warning is shown as plain text: decode the common entities, then drop HTML tags and Markdown
 * emphasis (**, __, `, a leading quote marker). Output is still escaped where it is printed. */
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };
export const warnText = (v, max) => typeof v === "string"
  ? str(v.replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (_, k) => ENT[k]).replace(/<[^>]*>?/g, "").replace(/\*\*|__|`/g, "").replace(/^\s*>\s?/, "").replace(/^content warning:\s*/i, ""), max)
  : "";
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const posInt = (v, max = 1e9) => (Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), max) : 0);
const WORDS_PER_MINUTE = 200;
export const minutesFor = (words) => Math.max(1, Math.ceil(posInt(words) / WORDS_PER_MINUTE));

/* ---- progress keys (blog_reads.post_id; the Worker's validation must accept these shapes) ---- */
export const siteKey = (series, n) => `writing:${series}:${n}`;
export const haruKey = (id) => `haru:${id}`;
export const cbKey = (id, n) => `cb:${id}:${n}`;
export const READ_KEY = /^(?:blog:[a-z0-9-]{1,80}|writing:[a-z0-9-]{1,80}:\d{1,3}|haru:[A-Za-z0-9][A-Za-z0-9._-]{0,119}|cb:[a-z0-9][a-z0-9-]{0,79}:\d{1,3})$/;

/* ---- blank cover colour ---- */
export const CLOTH_COLOURS = 3;
/** FNV-1a over the slug -> 0, 1 or 2. Stable, so a book keeps its cloth. */
export function clothIndex(slug) {
  let h = 0x811c9dc5;
  for (const ch of String(slug ?? "")) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h % CLOTH_COLOURS;
}

/* ---- frontmatter (HaruReader's Markdown) ---- */
function scalar(raw) {
  const t = raw.trim();
  if (t === "") return "";
  if (/^"(?:[^"\\]|\\.)*"$/.test(t)) { try { return JSON.parse(t); } catch { return t.slice(1, -1); } }
  if (/^'(?:[^']|'')*'$/.test(t)) return t.slice(1, -1).replace(/''/g, "'");
  if (/^(?:true|yes)$/i.test(t)) return true;
  if (/^(?:false|no)$/i.test(t)) return false;
  if (/^(?:null|~)$/i.test(t)) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
  if (t.startsWith("[") && t.endsWith("]")) return t.slice(1, -1).split(",").map((x) => scalar(x)).filter((x) => x !== "");
  return t;
}
/** `{ meta, body }`. No frontmatter -> empty meta and the whole text as body. Never throws; keys are lower-cased
 *  and only a flat subset of YAML (scalars, inline lists, "- item" lists) is understood. */
export function parseFrontmatter(text) {
  const src = String(text ?? "").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (!/^---[ \t]*\n/.test(src)) return { meta: {}, body: src.trim() };
  const lines = src.split("\n");
  let end = -1;
  for (let i = 1; i < lines.length; i++) if (/^---[ \t]*$/.test(lines[i])) { end = i; break; }
  if (end < 0) return { meta: {}, body: src.trim() };
  const meta = {};
  let listKey = null, used = 0;
  for (const line of lines.slice(1, end)) {
    used += line.length + 1;
    if (used > LIMITS.frontmatter) { meta.__truncated = true; break; }   // later keys (hide flags) were not read: fail closed
    if (/^\s*(?:#.*)?$/.test(line)) continue;
    const item = /^\s+-\s+(.*)$/.exec(line) || (listKey && /^-\s+(.*)$/.exec(line));
    if (item && listKey) { if (Array.isArray(meta[listKey])) meta[listKey].push(scalar(item[1])); continue; }
    const kv = /^([A-Za-z][A-Za-z0-9_-]{0,40}):(?:\s+(.*))?$/.exec(line);
    if (!kv) { listKey = null; continue; }
    const key = kv[1].toLowerCase();
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    if (kv[2] === undefined || kv[2].trim() === "") { meta[key] = []; listKey = key; } else { meta[key] = scalar(kv[2]); listKey = null; }
  }
  for (const k of Object.keys(meta)) if (Array.isArray(meta[k]) && !meta[k].length) meta[k] = "";
  return { meta, body: lines.slice(end + 1).join("\n").replace(/^\n+/, "").trim() };
}

/* ---- HaruReader visibility ---- */
const dateMs = (v) => {
  if (v instanceof Date) return v.getTime();
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(v.trim())) return null;
  const t = Date.parse(v.trim());
  return Number.isFinite(t) ? t : null;
};
const truthy = (v) => v === true || (typeof v === "number" && v !== 0 && Number.isFinite(v)) || (typeof v === "string" && /^(?:true|yes|1|on)$/i.test(v.trim()));
const falsy = (v) => v === false || v === 0 || (typeof v === "string" && /^(?:false|no|0|off)$/i.test(v.trim()));
const HIDING_STATUS = /^(?:draft|unpublished|private|hidden|unlisted|coming[ _-]?soon|scheduled)$/i;
/** True when a manifest item or frontmatter says "not yet" or "not for lists": published:false/0, listed:false/0,
 *  comingSoon/draft truthy (also 1), status: draft|unpublished|..., visibility: private|hidden|..., a releaseAt in the
 *  future (or one that cannot be read), or frontmatter that was cut at the size cap. Keys are matched case-insensitively. */
export function haruHidden(obj, now = Date.now()) {
  if (!isObj(obj)) return true;
  if (obj.__truncated === true) return true;
  const g = (name) => { for (const k of Object.keys(obj)) if (k.toLowerCase() === name.toLowerCase()) return obj[k]; return undefined; };
  if (falsy(g("published")) || falsy(g("listed"))) return true;
  if (truthy(g("comingSoon")) || truthy(g("draft")) || truthy(g("hidden")) || truthy(g("unlisted"))) return true;
  for (const k of ["status", "visibility"]) { const v = g(k); if (typeof v === "string" && HIDING_STATUS.test(v.trim())) return true; }
  const rel = g("releaseAt");
  if (rel !== undefined && rel !== null && rel !== "" && rel !== false) {
    const t = dateMs(rel);
    if (t === null || t > now) return true;
  }
  return false;
}

/** HaruReader manifest -> visible items, validated. The text is fetched later from `textUrl`. */
export function normaliseHaruManifest(json, now = Date.now()) {
  const items = isObj(json) && Array.isArray(json.items) ? json.items.slice(0, LIMITS.haruItems) : [];
  const out = [], seen = new Set();
  for (const it of items) {
    if (!isObj(it) || haruHidden(it, now)) continue;
    const id = typeof it.id === "string" ? it.id : "";
    const path = typeof it.path === "string" ? it.path : "";
    const title = str(it.title, LIMITS.title);
    if (!ID_HARU.test(id) || !PATH_HARU.test(path) || !title || seen.has(id)) continue;
    seen.add(id);
    const words = posInt(Number(it.words), 5_000_000);
    const tags = (Array.isArray(it.tags) ? it.tags : []).map((t) => str(t, LIMITS.tag)).filter(Boolean).slice(0, LIMITS.tags);
    out.push({
      id, title, kind: str(it.kind, 40) || "story", path, textUrl: HARU_BASE + path,
      preview: str(it.preview ?? it.excerpt, LIMITS.preview), words, minutes: minutesFor(words), tags,
      contentWarning: warnText(it.contentWarning, LIMITS.warning) || null, canon: it.canon === true,
      lang: "en", cover: HARU_COVERS[id] || null, originalUrl: HARU_HOME,
      ...(typeof it.sequenceId === "string" && ID_SEQ.test(it.sequenceId) && posInt(Number(it.sequenceOrder), 999) ? { sequence: it.sequenceId, seqOrder: posInt(Number(it.sequenceOrder), 999) } : {}),
    });
  }
  return out;
}

/** The Markdown renderer is built for our own texts (build time). Foreign text gets a cheap guard first: quote nesting
 *  is capped (deeper `>` chains recurse) and a very long line is cut into paragraphs (inline emphasis matching is
 *  quadratic in paragraph length). Ordinary prose is far below both limits and passes through unchanged. */
export const MD_MAX_QUOTE = 4, MD_MAX_LINE = 1200;
export function guardMarkdown(md) {
  const out = [];
  for (let line of String(md ?? "").split("\n")) {
    const q = /^((?: {0,3}>)+)[ \t]?/.exec(line);
    if (q) { const depth = (q[1].match(/>/g) || []).length; if (depth > MD_MAX_QUOTE) line = "> ".repeat(MD_MAX_QUOTE) + line.slice(q[0].length).replace(/^(?:>[ \t]*)+/, ""); }
    while (line.length > MD_MAX_LINE) {
      let cut = line.lastIndexOf(" ", MD_MAX_LINE);
      if (cut < MD_MAX_LINE / 2) cut = MD_MAX_LINE;
      out.push(line.slice(0, cut), "");
      line = line.slice(cut).trimStart();
    }
    out.push(line);
  }
  return out.join("\n");
}

/** HaruReader's files carry markup for its own reader. Our reader shows the title and the warning itself, so the
 *  text starts at the story: `<!-- ambient: ... -->` cues (HaruReader's background mood) go, and so do a leading
 *  `# Title` and a leading `> **Content warning:** ...` quote. Returns { body, warning } (the quote's text, if any). */
export function cleanHaruBody(body) {
  const lines = String(body ?? "").replace(/<!--[\s\S]*?-->/g, "").split("\n");
  let i = 0, warning = null;
  const skipBlank = () => { while (i < lines.length && !lines[i].trim()) i++; };
  skipBlank();
  if (i < lines.length && /^ {0,3}# /.test(lines[i])) { i++; skipBlank(); }
  if (i < lines.length && /^ {0,3}>\s*\*\*\s*content warning\s*:?\s*\*\*/i.test(lines[i])) {
    const quote = [];
    while (i < lines.length && /^ {0,3}>/.test(lines[i])) quote.push(lines[i++].replace(/^ {0,3}>\s?/, ""));
    warning = quote.join(" ").replace(/^\s*\*\*\s*content warning\s*:?\s*\*\*\s*:?\s*/i, "").replace(/\s+/g, " ").trim() || null;
    skipBlank();
  }
  // a cue on its own line leaves an empty line behind: collapse runs of blank lines
  const rest = lines.slice(i).join("\n").replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n").trim();
  return { body: rest, warning };
}

/** One Haru text: frontmatter checked again (the manifest can lag the file). `hidden: true` -> treat as missing. */
export function parseHaruText(text, item, now = Date.now()) {
  if (typeof text !== "string" || text.length > LIMITS.haruText) return { hidden: true, meta: {}, body: "" };
  const { meta, body } = parseFrontmatter(text);
  if (haruHidden(meta, now) || !body) return { hidden: true, meta: {}, body: "" };
  const clean = cleanHaruBody(body);
  if (!clean.body) return { hidden: true, meta: {}, body: "" };
  const warning = warnText(meta.contentwarning ?? meta["content-warning"], LIMITS.warning) || item?.contentWarning || warnText(clean.warning, LIMITS.warning) || null;
  return { hidden: false, meta, body: guardMarkdown(clean.body), contentWarning: warning };
}

/* ---- Card Bound library.json ---- */
/** {books:[{id,title,summary,publishedAt,url,cover,chapters:[{id,title,paragraphs:[string]}]}]} -> books.
 *  Strict: unknown shapes drop the book, over-long input is cut at the caps, a chapter without text is skipped. */
export function normaliseCardBound(json) {
  const books = isObj(json) && Array.isArray(json.books) ? json.books.slice(0, LIMITS.cbBooks) : [];
  const out = [], seen = new Set();
  let total = 0;
  for (const b of books) {
    if (!isObj(b) || typeof b.id !== "string" || !ID_CB.test(b.id) || seen.has(b.id)) continue;
    const title = str(b.title, LIMITS.title);
    if (!title || !Array.isArray(b.chapters)) continue;
    const chapters = [];
    for (const c of b.chapters.slice(0, LIMITS.cbChapters)) {
      if (!isObj(c) || !Array.isArray(c.paragraphs)) continue;
      const paragraphs = [];
      for (const p of c.paragraphs.slice(0, LIMITS.cbParagraphs)) {
        if (typeof p !== "string") continue;
        const t = p.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\ufffe\uffff]/g, "").trim().slice(0, LIMITS.cbParagraph);
        if (!t) continue;
        if (total + t.length > LIMITS.cbTotalChars) break;
        total += t.length;
        paragraphs.push(t);
      }
      if (!paragraphs.length) continue;
      const n = chapters.length + 1;
      chapters.push({ n, id: typeof c.id === "string" && ID_CB.test(c.id) ? c.id : String(n), title: str(c.title, LIMITS.title) || `${n}`, paragraphs });
    }
    if (!chapters.length) continue;
    seen.add(b.id);
    const published = typeof b.publishedAt === "string" ? Date.parse(b.publishedAt) : NaN;
    const words = chapters.reduce((s, c) => s + c.paragraphs.reduce((w, p) => w + (p.match(/\S+/g) || []).length, 0), 0);
    out.push({
      id: b.id, title, summary: str(b.summary, LIMITS.cbSummary), publishedAt: Number.isFinite(published) ? published : null,
      originalUrl: typeof b.url === "string" && CB_URL.test(b.url) ? b.url : CARDBOUND_LIBRARY_PAGE,
      // 96x80 landscape pixel art on the game's own host; anything else becomes a blank cover
      cover: typeof b.cover === "string" && CB_COVER.test(b.cover) ? { src: b.cover, width: 96, height: 80, pixel: true } : null,
      contentWarning: warnText(b.contentWarning, LIMITS.warning) || null,
      chapters, words, minutes: minutesFor(words), lang: "en",
    });
  }
  return out;
}

/* ---- cached fetch ---- */
const failKey = (url) => `${url}${url.includes("?") ? "&" : "?"}__library_fail=1`;
// Isolate-level memo, one per cache object (so tests with their own fake cache stay apart). It answers repeat views
// without touching the Cache API or re-parsing 2 MB of JSON, and it still limits fetches when the Cache API does
// nothing (workers.dev). Entries expire by their own fetch time, never later than the cache would.
const MEMO_MAX = 8;
const memos = new WeakMap();
const memoOf = (cache) => { let m = memos.get(cache); if (!m) { m = new Map(); memos.set(cache, m); } return m; };
const setMemo = (memo, url, e) => { memo?.delete(url); if (memo && memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value); memo?.set(url, e); return e; };

/** Read a response body as text, but stop (and report null) once more than `maxBytes` bytes have arrived. */
async function readCapped(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== "function") {
    const t = await res.text();
    return new TextEncoder().encode(t).length > maxBytes ? null : t;
  }
  const reader = res.body.getReader(), dec = new TextDecoder();
  let n = 0, text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > maxBytes) { try { await reader.cancel(); } catch { /* ignore */ } return null; }
    text += dec.decode(value, { stream: true });
  }
  return text + dec.decode();
}

/** Fetch `url` as text through the cache. Resolves `{ ok, text, value?, cached }` or `{ ok:false, reason, cached? }`, never throws.
 *  A fresh failure is remembered for LIBRARY_FAIL_TTL_MS, with its original reason, so a dead source costs at most one
 *  fetch per window. No request ever waits on another request's fetch (a Worker I/O promise must not cross requests).
 *  opts: fetch (default globalThis.fetch), cache (default globalThis.caches?.default), ttlMs, failTtlMs, timeoutMs,
 *  maxBytes, parse (text -> value, memoised with the entry; a throw means "invalid-json"). */
export function cachedText(url, opts = {}) {
  const f = opts.fetch || globalThis.fetch?.bind(globalThis);
  const cache = opts.cache !== undefined ? opts.cache : globalThis.caches?.default || null;
  return load(url, f, cache, opts);
}
function answer(e, cached, parse) {
  if (!e.ok) return { ok: false, reason: e.reason, cached };
  if (!parse) return { ok: true, text: e.text, cached };
  if (!("value" in e) && !e.bad) { try { e.value = parse(e.text); } catch { e.bad = true; } }
  return e.bad ? { ok: false, reason: "invalid-json", cached } : { ok: true, text: e.text, value: e.value, cached };
}
async function load(url, f, cache, { ttlMs = LIBRARY_TTL_MS, failTtlMs = LIBRARY_FAIL_TTL_MS, timeoutMs = LIBRARY_TIMEOUT_MS, maxBytes = LIBRARY_MAX_BYTES, parse = null } = {}) {
  const memo = cache ? memoOf(cache) : null;
  const t0 = Date.now();
  const fresh = (e) => t0 - e.at < (e.ok ? ttlMs : failTtlMs);
  const m = memo?.get(url);
  if (m && fresh(m)) return answer(m, true, parse);
  try {
    const hit = await cache?.match(new Request(url));
    if (hit) {
      const at = Number(hit.headers.get("x-library-at"));
      const e = { at: Number.isFinite(at) && at > 0 ? at : t0, ok: true, text: await hit.text() };
      return answer(setMemo(memo, url, e), true, parse);
    }
    const bad = await cache?.match(new Request(failKey(url)));
    if (bad) {
      const at = Number(bad.headers.get("x-library-at"));
      const e = { at: Number.isFinite(at) && at > 0 ? at : t0, ok: false, reason: bad.headers.get("x-library-reason") || "recent-failure" };
      return answer(setMemo(memo, url, e), true, parse);
    }
  } catch { /* a broken cache must not break the page */ }
  const remember = async (key, body, ttl, extra = {}) => {
    try { await cache?.put(new Request(key), new Response(body, { headers: { "cache-control": `public, max-age=${Math.ceil(ttl / 1000)}`, "x-library-at": String(t0), ...extra } })); } catch { /* ignore */ }
  };
  const fail = async (reason) => { await remember(failKey(url), "x", failTtlMs, { "x-library-reason": reason }); return answer(setMemo(memo, url, { at: t0, ok: false, reason }), false, parse); };
  if (typeof f !== "function") return { ok: false, reason: "no-fetch" };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    // redirect:"manual": a redirect (even from the trusted host) is a failure, never followed to another host
    const res = await f(url, { signal: ctl.signal, redirect: "manual", headers: { accept: "application/json, text/markdown, text/plain;q=0.9" } });
    if (!res || !res.ok) return await fail(`status-${res?.status ?? 0}`);
    const declared = Number(res.headers?.get?.("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) return await fail("too-large");
    const text = await readCapped(res, maxBytes);
    if (text === null) return await fail("too-large");
    await remember(url, text, ttlMs);
    return answer(setMemo(memo, url, { at: t0, ok: true, text }), false, parse);
  } catch (e) {
    return await fail(e?.name === "AbortError" ? "timeout" : "network");
  } finally { clearTimeout(timer); }
}

/** Manifest + items. `{ ok, items, reason }`; ok:false means "not reachable right now" (the page links the original). */
export async function loadHaruManifest(opts = {}) {
  // parsed JSON is memoised with the cache entry; visibility (releaseAt vs now) is applied per request
  const r = await cachedText(HARU_MANIFEST_URL, { ...opts, parse: JSON.parse });
  if (!r.ok) return { ok: false, items: [], reason: r.reason };
  return { ok: true, items: normaliseHaruManifest(r.value, opts.now ?? Date.now()) };
}
/** One Haru text by manifest item (the id decides the URL, never the caller's path). */
export async function loadHaruText(item, opts = {}) {
  if (!item || !PATH_HARU.test(item.path || "")) return { ok: false, reason: "bad-item" };
  const r = await cachedText(HARU_BASE + item.path, { ...opts, maxBytes: LIMITS.haruText });
  if (!r.ok) return { ok: false, reason: r.reason };
  const t = parseHaruText(r.text, item, opts.now ?? Date.now());
  return t.hidden ? { ok: false, reason: "hidden" } : { ok: true, ...t };
}
/** Card Bound library. A 404 (route not shipped yet) is `{ ok:false, reason:"status-404" }`: the shelf shows one honest link. */
export async function loadCardBound(opts = {}) {
  // parse + normalise once per cache entry, not once per request
  const r = await cachedText(CARDBOUND_LIBRARY_URL, { ...opts, parse: (t) => normaliseCardBound(JSON.parse(t)) });
  if (!r.ok) return { ok: false, books: [], reason: r.reason };
  return { ok: true, books: r.value };
}

/* ---- the shelf ---- */
/** Where a reader should pick up: the first chapter with progress below 100, else the first chapter after the last
 *  finished one, else null (nothing read, or everything finished). progress: { key: pct }. */
export function continueAt(keys, progress = {}) {
  let lastDone = -1;
  for (let i = 0; i < keys.length; i++) {
    const p = Number(progress[keys[i]]) || 0;
    if (p > 0 && p < 100) return { index: i, key: keys[i], pct: p };
    if (p >= 100) lastDone = i;
  }
  return lastDone >= 0 && lastDone < keys.length - 1 ? { index: lastDone + 1, key: keys[lastDone + 1], pct: 0 } : null;
}

const prefix = (lang) => (lang === "en" ? "/en" : "");
/**
 * Combined shelf: three sections in a fixed order (Nils, Card Bound, Harutronic).
 *   site      { series:[{slug,title,chapters:[{n,title,slug}]}], shorts:[{slug,title,minutes?}] }  (as built for the Texte window)
 *   cardbound { ok, books } from loadCardBound, or null when not asked
 *   haru      { ok, items } from loadHaruManifest, or null
 *   progress  { "writing:s:1": 40, ... }  (reader's blog_reads)
 * Tiles carry data only (title, kind, href, cover or blank colour, counts, warning, continue hint); pages localise and render.
 */
export function buildShelf({ site = {}, cardbound = null, haru = null, progress = {}, lang = "de" } = {}) {
  const base = prefix(lang);
  const blank = (slug, title, author) => ({ colour: clothIndex(slug), title, author });
  const nils = [];
  for (const s of site.series || []) {
    if (!s.chapters?.length) continue;
    const keys = s.chapters.map((c) => siteKey(s.slug, c.n));
    nils.push({
      source: "site", id: s.slug, slug: s.slug, kind: "novel", title: s.title, href: `${base}/writing/series/${s.slug}`,
      cover: s.cover || null, blank: s.cover ? null : blank(`site:${s.slug}`, s.title, "Nils"),
      chapters: s.chapters.length, minutes: s.minutes || null, lang: s.lang || lang, warning: null,
      resume: continueAt(keys, progress), original: null, keys, tags: s.tags || [],
      urls: s.chapters.map((c) => `${base}/writing/${s.slug}/${c.n}`),
    });
  }
  for (const t of site.shorts || []) {
    const key = `blog:${t.slug}`;
    nils.push({
      source: "site", id: t.slug, slug: t.slug, kind: "short", title: t.title, href: `${base}/writing/${t.slug}`,
      cover: t.cover || null, blank: t.cover ? null : blank(`site:${t.slug}`, t.title, "Nils"),
      chapters: 1, minutes: t.minutes || null, lang: t.lang || lang, warning: null,
      resume: continueAt([key], progress), original: null, key, keys: [key], tags: t.tags || [], urls: [`${base}/writing/${t.slug}`],
    });
  }
  const cb = { source: "cardbound", id: "cardbound", title: "Card Bound", ok: !!cardbound?.ok, tiles: [], fallback: null, reason: cardbound?.reason || null };
  if (cardbound?.ok && cardbound.books.length) {
    cb.tiles = cardbound.books.map((b) => ({
      source: "cardbound", id: b.id, slug: b.id, kind: "book", title: b.title, href: `${base}/writing/cardbound/${b.id}`,
      cover: b.cover, blank: blank(`cb:${b.id}`, b.title, "Card Bound"), plate: !!b.cover,
      chapters: b.chapters.length, minutes: b.minutes, lang: "en", warning: b.contentWarning || null, summary: b.summary,
      resume: continueAt(b.chapters.map((c) => cbKey(b.id, c.n)), progress), original: b.originalUrl, publishedAt: b.publishedAt,
      keys: b.chapters.map((c) => cbKey(b.id, c.n)), tags: [],
      urls: b.chapters.map((c) => `${base}/writing/cardbound/${b.id}/${c.n}`),
    }));
  } else {
    // route not live yet, empty, or unreachable: one honest link, no invented books
    cb.fallback = { href: CARDBOUND_LIBRARY_PAGE, state: cardbound && !cardbound.ok && cardbound.reason !== "status-404" ? "unreachable" : "original" };
  }
  const hs = { source: "haru", id: "haru", title: "Harutronic", ok: !!haru?.ok, tiles: [], fallback: null, reason: haru?.reason || null };
  if (haru?.ok) {
    hs.tiles = haru.items.map((i) => ({
      source: "haru", id: i.id, slug: i.id, kind: i.kind, title: i.title, href: `${base}/writing/haru/${i.id}`,
      cover: i.cover, blank: i.cover ? null : blank(`haru:${i.id}`, i.title, "Harutronic"),
      chapters: 1, minutes: i.minutes, lang: "en", warning: i.contentWarning, summary: i.preview,
      resume: continueAt([haruKey(i.id)], progress), original: i.originalUrl, tags: i.tags, keys: [haruKey(i.id)], urls: [`${base}/writing/haru/${i.id}/read`],
    }));
  } else {
    hs.fallback = { href: HARU_HOME, state: "unreachable" };
  }
  return { sections: [{ source: "site", id: "nils", title: "Nils", tiles: nils, ok: true }, cb, hs] };
}

/** Blank cover as inline SVG (title and author as real text, so it works without CSS or images). The caller
 *  passes the 0..2 colour; the palette lives in the stylesheet via class `cloth-<n>`. The title is wrapped to what
 *  fits inside the frame (144 wide): at most 4 lines, or 2 smaller ones below a Card Bound plate (`plate: true`);
 *  longer titles end in an ellipsis (the full title is the aria-label and the text under the tile). */
export function blankCoverSvg(title, author, colour = 0, { plate = false } = {}) {
  const perLine = plate ? 15 : 12, maxLines = plate ? 2 : 4, y0 = plate ? 188 : 122, step = plate ? 17 : 25;
  const words = String(title ?? "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cut = false;
  for (let w of words) {
    if (w.length > perLine) w = w.slice(0, perLine - 1) + "\u2026";
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + " " + w).length <= perLine) lines[lines.length - 1] = last + " " + w;
    else if (lines.length < maxLines) lines.push(w);
    else { cut = true; break; }
  }
  if (cut && lines.length) { const l = lines[lines.length - 1]; lines[lines.length - 1] = (l.length >= perLine ? l.slice(0, perLine - 1) : l) + "\u2026"; }
  const text = lines.map((l, i) => `<text x="100" y="${y0 + i * step}" text-anchor="middle" class="bc-t">${escapeHtml(l)}</text>`).join("");
  return `<svg class="blank-cover cloth-${colour % CLOTH_COLOURS}${plate ? " bc-plate" : ""}" viewBox="0 0 200 300" role="img" aria-label="${escapeHtml(title)}" focusable="false">`
    + `<rect class="bc-bg" width="200" height="300"/><rect class="bc-spine" width="14" height="300"/><rect class="bc-frame" x="28" y="36" width="144" height="228" fill="none"/>`
    + `${text}<text x="100" y="250" text-anchor="middle" class="bc-a">${escapeHtml(author)}</text></svg>`;
}

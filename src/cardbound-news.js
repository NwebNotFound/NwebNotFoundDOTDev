// Card Bound's public RSS is the only source. No account data, previews,
// request headers or cookies ever cross from the desktop to the game.
export const CARD_BOUND_FEED = "https://cardbound.nwebnotfound.dev/feed.xml";
// Covers are content-addressed PNGs on the game's own host. Nothing else may become an image source.
const coverUrl = /^https:\/\/cardbound\.nwebnotfound\.dev\/updates\/covers\/[0-9a-f]{64}\.png$/;
const article = /^https:\/\/cardbound\.nwebnotfound\.dev\/updates\/([a-z0-9][a-z0-9-]{0,159})$/;
const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
const maxBytes = 256 * 1024;
const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = s => s.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});/g, (_, key) => {
  if (key in entities) return entities[key];
  const n = Number(key.slice(1).replace(/^x/, "0x"));
  return n <= 0x10ffff ? String.fromCodePoint(n) : "";
});
const plain = s => s.replace(/[\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff]/gu, " ").replace(/\s+/g, " ").trim();

export function isCardBoundPost(e) {
  const slug = article.exec(e.href)?.[1];
  return e.area === "cardbound" && !!slug && e.id === "cardbound:updates:" + slug;
}

// Read the game's fixed RSS 2.0 format, including its escaped first paragraph.
// Ignore all embedded links and markup. Only canonical article URLs with matching
// permanent IDs can become links, and only the game's own cover files become images.
export function cardBoundItems(xml, now = Date.now()) {
  if (!/<rss\b/.test(xml) || !/<channel>/.test(xml) || !/<\/channel>\s*<\/rss>\s*$/.test(xml) || /<!/.test(xml)) return [];
  const items = new Map();
  for (const item of xml.split("<item>").slice(1)) {
    const end = item.indexOf("</item>");
    if (end < 0) continue;
    const fields = item.slice(0, end);
    const href = /<link>([^<]+)<\/link>/.exec(fields)?.[1];
    const id = /<guid isPermaLink="false">([^<]+)<\/guid>/.exec(fields)?.[1];
    const entry = { area: "cardbound", href, id };
    if (!isCardBoundPost(entry) || /<(?:status|draft|preview)\b/i.test(fields)) continue;
    const date = /<pubDate>([^<]+)<\/pubDate>/.exec(fields)?.[1];
    const published_at = Date.parse(date);
    if (!(published_at > 0 && published_at <= now) || new Date(published_at).toUTCString() !== date) continue;
    const title = plain(decode(/<title>([^<]+)<\/title>/.exec(fields)?.[1] || ""));
    if (!title || title.length > 200 || items.has(id)) continue;
    const description = decode(/<description>([^<]*)<\/description>/.exec(fields)?.[1] || "");
    const paragraph = /^<p>([^<]*)<\/p>/.exec(description)?.[1] || "";
    // Some readers treat RSS descriptions as HTML after XML decoding.
    const summary = plain(decode(paragraph));
    const text = /[<>]/.test(summary) ? "" : [...summary].slice(0, 500).join("");
    const cover = /<media:thumbnail url="([^"]+)"/.exec(fields)?.[1] || "";
    items.set(id, { ...entry, day: day.format(published_at), title, text, published_at, ...(coverUrl.test(cover) ? { cover } : {}) });
  }
  // Keep the game's editorial ordering on releases with the same timestamp.
  return [...items.values()].sort((a, b) => b.published_at - a.published_at).slice(0, 30);
}

async function readFeed(fetcher) {
  const res = await fetcher(CARD_BOUND_FEED, {
    headers: { accept: "application/rss+xml" }, redirect: "manual", signal: AbortSignal.timeout(1500)
  });
  if (res.status !== 200 || !/^application\/rss\+xml\b/i.test(res.headers.get("content-type")) ||
      Number(res.headers.get("content-length")) > maxBytes) {
    await res.body?.cancel();
    return [];
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let xml = "", size = 0;
  for await (const chunk of res.body) {
    if ((size += chunk.byteLength) > maxBytes) return [];
    xml += decoder.decode(chunk, { stream: true });
  }
  return cardBoundItems(xml + decoder.decode());
}

// Cache only sanitized game rows across both languages and both renderers.
// Keep failures short-lived and always let the site's own news through.
export async function cardBoundNews(cache = globalThis.caches?.default, fetcher = fetch) {
  const key = new Request("https://nwebnotfound.dev/__cache/cardbound-rss-v2");
  try {
    const cached = await cache?.match(key);
    if (cached) return await cached.json();
  } catch { /* A missing cache should not block the public feed. */ }
  const items = await readFeed(fetcher).catch(() => []);
  try {
    await cache?.put(key, Response.json(items, { headers: {
      "cache-control": "public, max-age=" + (items.length ? 120 : 20)
    } }));
  } catch { /* A successful response is still usable without the cache. */ }
  return items;
}

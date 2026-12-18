// Fixture for scripts/feed-identity-unit.mjs: every kind of entry the news feeds carry. The snapshot next to it
// (feed-identity.json) was taken from the feed renderer BEFORE the article pages (18 Dec) and must never change:
// GUIDs, Atom ids, dates and titles are what readers use to know an item.
export const NOW = new Date("2026-12-16T12:00:00Z");
const row = (id, day, area, de, en, type = "new", pr = null, text = ["Ein Satz & mehr.", "One sentence & more."]) =>
  ({ id, day, area, title_de: de, title_en: en, text_de: text[0], text_en: text[1], status: "live", change_type: type, pr_url: pr });
export const ROWS = [
  row(980, "2026-12-16", "website", "Chirp-Profile", "Chirp profiles", "new", "https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/220"),
  row(979, "2026-12-16", "website", "Menüs in jedem Fenster", "Menus in every window", "improved"),
  row(978, "2026-12-16", "server", "Ränge auf Discord", "Ranks on Discord", "fixed"),
  row(977, "2026-12-15", "pixelwall", "Pixelwand wieder offen", "Pixel wall open again", "fixed"),
  row(976, "2026-12-15", "blog", "Blog mit Bildern", "Blog with pictures", "new"),
  row(975, "2026-12-15", "music", "Player im Feed", "Player in the feed", "improved"),
  row(974, "2026-12-14", "stories", "Leser mit Nachtpapier", null, "new"),
  // legacy rows (no change type): their GUID is the day-and-title slug, two share a title
  row(900, "2026-12-01", "website", "Holiday", "Holiday", null),
  row(901, "2026-12-01", "pixelwall", "Holiday", "Holiday", null),
  row(902, "2026-11-20", "website", "Ein sehr langer Titel, der weit über sechzig Zeichen hinausgeht und weiter", "A very long title that goes well beyond sixty characters and keeps going", null),
];
export const EXTRA = [
  { day: "2026-12-16", area: "cardbound", title: "Patch 0.9", text: "Poison is lethal now.", href: "https://cardbound.nwebnotfound.dev/updates/patch-0-9", id: "cardbound:updates:patch-0-9", published_at: Date.parse("2026-12-16T09:00:00Z"), cover: "https://cardbound.nwebnotfound.dev/updates/covers/" + "a".repeat(64) + ".png" },
  { day: "2026-12-15", area: "cardbound", title: "No cover", text: "Plain.", href: "https://cardbound.nwebnotfound.dev/updates/no-cover", id: "cardbound:updates:no-cover", published_at: Date.parse("2026-12-15T09:00:00Z") },
  // summary and photo came later (T-97): they only fill the item's body, never its identity
  { day: "2026-12-16", area: "blog", title: "Ein Post", text: "3 Min. Lesezeit", href: "/blog/ein-post", id: "blog-ein-post", published_at: Date.parse("2026-12-16T08:00:00Z"),
    summary: "Worum es geht.", photo: { path: "/api/blog/cover/ein-post?v=k1", width: 1200, height: 800, alt: "Ein Bild" } },
  { day: "2026-12-14", area: "music", title: "Track A", text: "Track, 120 BPM", href: "/music?track=track-a", id: "music-track-a", published_at: Date.parse("2026-12-14T08:00:00Z") },
  { day: "2026-12-13", area: "stories", title: "Kapitel 1", text: "Reihe, Kapitel 1", href: "/writing/reihe/1", id: "stories-reihe-1", published_at: Date.parse("2026-12-13T08:00:00Z") },
];

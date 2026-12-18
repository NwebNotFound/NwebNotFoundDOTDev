// Gallery uploads (T-99 part 2, docs/gallery.md "Upload"): limits and the pure decisions the admin window makes before a
// picture leaves the browser. Shared by the Worker (src/gallery-admin.js checks the same limits) and the admin window
// (public/design/gallery-admin.js does the canvas work). No DOM here, so scripts/gallery-unit.mjs tests it in Node.

/** Free tier (Q-50, Nils 18 Dec): only web-sized copies live on the site, the originals stay in Nils' Google Drive.
 *  D1 holds at most 2 MB per row and 500 MB per database on the free plan, so the gallery keeps to its own budget. */
export const LIMITS = {
  quota: 200 * 1024 * 1024,      // all gallery pictures together (display copies + thumbnails)
  display: 1500 * 1024,          // one display copy (also an animated GIF/WebP, which is kept as it is)
  medium: 700 * 1024,            // the 960 px copy phones load, and the WebP copy for browsers without AVIF
  thumb: 200 * 1024,             // one thumbnail
  request: 3200 * 1024,          // one upload request: display + medium + fallback + thumbnail + the form
  source: 40 * 1024 * 1024,      // the file Nils picks (it is only read in the browser)
  side: 1600,                    // long side of a display copy (photos and illustrations)
  mediumSide: 960,               // long side of the phone copy
  thumbSide: 400,                // long side of a thumbnail
  pixelThumbReuse: 48 * 1024,    // pixel art up to this size is its own thumbnail (= PIXEL_THUMB_REUSE in gallery-encode.js)
  pixelSide: 2048,               // pixel art keeps its native size up to this
  pixelColors: 256,              // at most this many colours (and small enough) counts as pixel art
  batch: 30,                     // files per drop
  items: 500,                    // artworks in all (trash included): the public pages and the admin list read this many
};
export const KINDS = ["pixel", "illustration", "animated"];
export const STATUSES = ["draft", "scheduled", "published", "withdrawn"];

/** A readable title from a file name: "neon_street-02.png" → "Neon street 02". */
export function titleFromName(name) {
  const base = String(name || "").replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_.]+/g, " ").replace(/-+/g, " ").replace(/\s+/g, " ").trim();
  const t = base.slice(0, 120);
  return t ? t[0].toLocaleUpperCase("de-DE") + t.slice(1) : "";
}

/** The address part of a title: lowercase a-z, 0-9 and hyphens, German umlauts spelled out. */
export function slugify(s) {
  const out = String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
  return out || "bild";
}

/** `slug`, or `slug-2`, `slug-3` … when it is taken (a Set or array of slugs in the same folder). */
export function uniqueSlug(slug, taken) {
  const has = (s) => (taken instanceof Set ? taken.has(s) : (taken || []).includes(s));
  if (!has(slug)) return slug;
  for (let i = 2; i < 1000; i++) { const s = slug.slice(0, 80 - String(i).length - 1) + "-" + i; if (!has(s)) return s; }
  return slug.slice(0, 70) + "-" + Date.now().toString(36);
}

/** Tags as the gallery stores them: lowercase slugs, comma separated, at most 12. */
export function cleanTags(v) {
  const raw = (Array.isArray(v) ? v : String(v || "").split(",")).map((t) => String(t).trim().toLowerCase());
  // a tag with no letter or digit is dropped (slugify would turn it into the fallback "bild")
  const keep = raw.filter((t) => /[a-z0-9äöüß]/.test(t)).map((t) => slugify(t).slice(0, 40).replace(/-+$/, ""));
  return [...new Set(keep)].slice(0, 12).join(",");
}

/** YYYY-MM-DD of a time stamp in Europe/Berlin (the file's date becomes the suggested "created on"). */
export function dayOf(ms) {
  const d = new Date(Number(ms) || Date.now());
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
}
export const okDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;

/** True for a GIF with more than one frame or an animated WebP (ANIM chunk / animation flag). */
export function isAnimated(b) {
  if (!(b instanceof Uint8Array) || b.length < 16) return false;
  const ascii = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    if (ascii(12, 4) === "VP8X" && (b[20] & 0x02)) return true;
    for (let i = 12; i + 8 <= b.length;) {
      const t = ascii(i, 4), len = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
      if (t === "ANIM" || t === "ANMF") return true;
      i += 8 + len + (len & 1);
    }
    return false;
  }
  if (ascii(0, 4) !== "GIF8") return false;
  let i = 13, frames = 0;
  if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 7) + 1));
  const blocks = (j) => { while (j < b.length && b[j] !== 0) j += b[j] + 1; return j + 1; };
  while (i < b.length) {
    const t = b[i];
    if (t === 0x3b) break;
    if (t === 0x2c) {
      if (++frames > 1) return true;
      let j = i + 10;
      if (b[i + 9] & 0x80) j += 3 * (1 << ((b[i + 9] & 7) + 1));
      i = blocks(j + 1); continue;
    }
    if (t === 0x21) { i = blocks(i + 2); continue; }
    break;
  }
  return false;
}

/** Distinct colours in RGBA pixel data, counting stops after `limit + 1` (fully transparent pixels count as one). */
export function countColors(data, limit = LIMITS.pixelColors) {
  const seen = new Set();
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    seen.add(a === 0 ? -1 : ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | a) >>> 0);
    if (seen.size > limit) break;
  }
  return seen.size;
}

/** Pixel art: small enough and few colours. `colors` is the count from countColors. */
export const looksPixel = (w, h, colors) => Math.max(w, h) <= LIMITS.pixelSide && colors <= LIMITS.pixelColors;

const fit = (w, h, max) => { const s = Math.min(1, max / Math.max(w, h)); return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }; };
/** The sizes a picture is stored at. Pixel art keeps its native size and gets a thumbnail shrunk by a whole number (so
 *  every pixel stays square; none when it is already small: the display copy is the thumbnail); everything else fits
 *  1600 px and a 400 px thumbnail. */
export function plan(w, h, kind) {
  if (kind === "pixel") {
    const f = Math.ceil(Math.max(w, h) / LIMITS.thumbSide);
    const thumb = f <= 1 ? null : { w: Math.max(1, Math.floor(w / f)), h: Math.max(1, Math.floor(h / f)) };
    return { display: { w, h }, thumb, smooth: false };
  }
  return { display: fit(w, h, LIMITS.side), thumb: fit(w, h, LIMITS.thumbSide), smooth: true };
}

/** "1,2 MB" / "1.2 MB", "840 KB". */
export function sizeLabel(n, lang = "de") {
  const v = Number(n) || 0, loc = lang === "en" ? "en-GB" : "de-DE";
  if (v < 1024) return v + " B";
  if (v < 1024 * 1024) return Math.round(v / 1024).toLocaleString(loc) + " KB";
  return (v / 1024 / 1024).toLocaleString(loc, { maximumFractionDigits: 1 }) + " MB";
}

/** `datetime-local` value ↔ ms, in the browser's own time zone. */
export const toLocalInput = (ms) => { if (!ms) return ""; const d = new Date(ms), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
export const fromLocalInput = (s) => { if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(s || ""))) return null; const t = new Date(s).getTime(); return Number.isFinite(t) ? t : null; };

/* ---------- what a picture is and how its private metadata goes (the Worker runs this on every stored file too) ---------- */
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
/** { mime, width, height } from the bytes themselves, or null. */
export function sniffImage(b) {
  if (!(b instanceof Uint8Array) || b.length < 24) return null;
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && ascii(b, 12, 4) === "IHDR") return { mime: "image/png", width: be32(b, 16), height: be32(b, 20) };
  if (ascii(b, 0, 4) === "GIF8") return { mime: "image/gif", width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const t = ascii(b, 12, 4);
    if (t === "VP8X") return { mime: "image/webp", width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (t === "VP8 " && b.length >= 30) return { mime: "image/webp", width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
    if (t === "VP8L" && b.length >= 25) { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { mime: "image/webp", width: 1 + (v & 0x3fff), height: 1 + ((v >>> 14) & 0x3fff) }; }
    return null;
  }
  if (ascii(b, 4, 4) === "ftyp") { const a = avifInfo(b); return a && !a.meta && !a.bad ? { mime: "image/avif", width: a.width, height: a.height } : null; }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) return { mime: "image/jpeg", width: (b[i + 7] << 8) | b[i + 8], height: (b[i + 5] << 8) | b[i + 6] };
      i += 2 + len;
    }
  }
  return null;
}
/** AVIF (ISOBMFF, still image): { width, height, meta, bad } from the ftyp brands and the boxes inside meta. `meta` is
 *  true when the file carries Exif, XMP or any other metadata item; `bad` when it is not a still AVIF the gallery stores
 *  (an image sequence, unknown top-level boxes, broken sizes). null when it is not AVIF at all. The browser encoder
 *  (public/design/gallery-encode-worker.js) writes neither Exif nor XMP, so such a file is refused, not rewritten. */
export function avifInfo(b) {
  if (!(b instanceof Uint8Array) || b.length < 16 || ascii(b, 4, 4) !== "ftyp") return null;
  const boxes = (from, to) => {
    const out = [];
    for (let i = from; i + 8 <= to;) {
      let size = be32(b, i), head = 8;
      const type = ascii(b, i + 4, 4);
      if (size === 1) { if (i + 16 > to || be32(b, i + 8) !== 0) return null; size = be32(b, i + 12); head = 16; }
      else if (size === 0) size = to - i;
      if (size < head || i + size > to) return null;
      out.push({ type, start: i, body: i + head, end: i + size });
      i += size;
    }
    return out;
  };
  const top = boxes(0, b.length);
  if (!top || top[0]?.type !== "ftyp") return null;
  const ft = top[0], brands = [];
  for (let i = ft.body; i + 4 <= ft.end; i += 4) if (i !== ft.body + 4) brands.push(ascii(b, i, 4));
  if (!brands.includes("avif")) return null;
  const res = { width: 0, height: 0, meta: false, bad: false };
  if (brands[0] !== "avif" && !brands.includes("mif1")) res.bad = true;
  const metaBox = top.find((x) => x.type === "meta");
  if (!metaBox || top.some((x) => !["ftyp", "meta", "mdat", "free", "skip"].includes(x.type))) res.bad = true;
  if (!metaBox) return res;
  const inner = boxes(metaBox.body + 4, metaBox.end);   // meta is a FullBox: version and flags first
  if (!inner) { res.bad = true; return res; }
  for (const x of inner) {
    if (x.type === "iinf") {
      const v = b[x.body], n = v === 0 ? (b[x.body + 4] << 8) | b[x.body + 5] : be32(b, x.body + 4);
      const list = boxes(x.body + (v === 0 ? 6 : 8), x.end);
      if (!list || list.length !== n) { res.bad = true; continue; }
      for (const e of list) {
        if (e.type !== "infe") { res.bad = true; continue; }
        const ev = b[e.body], at = e.body + 4 + (ev >= 3 ? 4 : 2) + 2;
        if (ev < 2 || at + 4 > e.end) { res.bad = true; continue; }
        const it = ascii(b, at, 4);
        if (it === "Exif" || it === "mime" || it === "uri ") res.meta = true;      // XMP travels as a "mime" item
        else if (!["av01", "grid", "iden", "iovl", "tmap"].includes(it)) res.bad = true;
      }
    } else if (x.type === "iprp") {
      const ipco = (boxes(x.body, x.end) || []).find((y) => y.type === "ipco");
      for (const p of (ipco && boxes(ipco.body, ipco.end)) || []) {
        if (p.type === "ispe" && p.body + 12 <= p.end) {
          const w = be32(b, p.body + 4), h = be32(b, p.body + 8);
          if (w * h > res.width * res.height) { res.width = w; res.height = h; }
        }
      }
    } else if (x.type === "uuid" || x.type === "xml " || x.type === "bxml") res.meta = true;
  }
  if (!res.width || !res.height) res.bad = true;
  return res;
}

/** The EXIF orientation of a JPEG (1-8; 1 when there is none). A file with another value is shown turned, so its own
 *  bytes cannot be kept once the EXIF block is gone. */
export function exifOrientation(b) {
  if (!(b instanceof Uint8Array) || b[0] !== 0xff || b[1] !== 0xd8) return 1;
  for (let i = 2; i + 4 < b.length;) {
    if (b[i] !== 0xff) return 1;
    const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (m === 0xda || m === 0xd9) return 1;
    if (m === 0xe1 && ascii(b, i + 4, 4) === "Exif") {
      const t = i + 10, le = b[t] === 0x49;
      const u16 = (o) => (le ? b[t + o] | (b[t + o + 1] << 8) : (b[t + o] << 8) | b[t + o + 1]);
      const u32 = (o) => (le ? (b[t + o] | (b[t + o + 1] << 8) | (b[t + o + 2] << 16) | (b[t + o + 3] << 24)) >>> 0 : be32(b, t + o));
      if (t + 8 > b.length) return 1;
      const ifd = u32(4), n = t + ifd + 2 <= b.length ? u16(ifd) : 0;
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (t + e + 12 > b.length) break;
        if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
      }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
}

const concat = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
/** The same picture without camera, location, author or editing metadata: JPEG APP1 (EXIF/XMP), APP13 (IPTC) and
 *  comments and anything after the end of the image (appended thumbnails, MPF or motion-photo data); PNG text, time and
 *  EXIF chunks; GIF comments, plain text and unknown application blocks (the loop block stays);
 *  WebP EXIF and XMP chunks. An AVIF is kept only when it has no metadata items (see avifInfo). Pixels and colour
 *  profiles are untouched. Returns null for anything it cannot parse. */
export function stripMetadata(b) {
  const kind = sniffImage(b)?.mime;
  if (kind === "image/avif") return b;   // sniffImage only accepts a still AVIF without Exif/XMP items
  if (kind === "image/png") {
    const keep = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "acTL", "fcTL", "fdAT"]);
    const parts = [b.subarray(0, 8)];
    for (let i = 8; i < b.length;) {
      if (i + 12 > b.length) return null;
      const len = be32(b, i), type = ascii(b, i + 4, 4), end = i + 12 + len;
      if (end > b.length) return null;
      if (keep.has(type)) parts.push(b.subarray(i, end));
      i = end;
      if (type === "IEND") break;
    }
    return concat(parts);
  }
  if (kind === "image/jpeg") {
    const parts = [b.subarray(0, 2)];
    let i = 2;
    while (i + 2 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xd9) { parts.push(b.subarray(i, i + 2)); return concat(parts); }   // end of image: anything after it goes
      if (i + 4 > b.length) return null;
      if (m === 0xda) {
        // A scan: its header, then entropy-coded data up to the next marker that is not a stuffed byte (FF00) or a
        // restart (FFD0-FFD7). Progressive files have several scans with tables between them.
        const len = (b[i + 2] << 8) | b[i + 3];
        let j = i + 2 + len;
        while (j + 1 < b.length && !(b[j] === 0xff && b[j + 1] !== 0 && !(b[j + 1] >= 0xd0 && b[j + 1] <= 0xd7) && b[j + 1] !== 0xff)) j++;
        if (j + 1 >= b.length) { parts.push(b.subarray(i)); return concat(parts); }   // cut short: keep what is there
        parts.push(b.subarray(i, j)); i = j; continue;
      }
      const len = (b[i + 2] << 8) | b[i + 3], end = i + 2 + len;
      if (end > b.length) return null;
      if (!(m === 0xe1 || m === 0xed || m === 0xfe || (m >= 0xe3 && m <= 0xec) || m === 0xef)) parts.push(b.subarray(i, end));
      i = end;
    }
    return null;
  }
  if (kind === "image/webp") {
    const parts = [];
    for (let i = 12; i < b.length;) {
      if (i + 8 > b.length) return null;
      const type = ascii(b, i, 4), len = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0, end = i + 8 + len + (len & 1);
      if (i + 8 + len > b.length) return null;
      if (type !== "EXIF" && type !== "XMP ") {
        const chunk = b.slice(i, Math.min(end, b.length));
        if (type === "VP8X") chunk[8] &= ~0x0c;   // clear the EXIF and XMP flags
        parts.push(chunk);
      }
      i = end;
    }
    const body = concat(parts), head = new Uint8Array(12);
    head.set(b.subarray(0, 12)); const size = body.length + 4;
    head[4] = size & 255; head[5] = (size >> 8) & 255; head[6] = (size >> 16) & 255; head[7] = (size >>> 24) & 255;
    return concat([head, body]);
  }
  if (kind === "image/gif") {
    let i = 13;
    if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 7) + 1));
    const parts = [b.subarray(0, i)];
    const blocks = (j) => { while (j < b.length && b[j] !== 0) j += b[j] + 1; return j + 1; };
    while (i < b.length) {
      const t = b[i];
      if (t === 0x3b) { parts.push(b.subarray(i, i + 1)); return concat(parts); }
      if (t === 0x2c) {
        let j = i + 10;
        if (b[i + 9] & 0x80) j += 3 * (1 << ((b[i + 9] & 7) + 1));
        j = blocks(j + 1);
        parts.push(b.subarray(i, j)); i = j; continue;
      }
      if (t === 0x21) {
        const label = b[i + 1], j = blocks(i + 2);
        const loop = label === 0xff && ascii(b, i + 3, 11) === "NETSCAPE2.0";
        if (label === 0xf9 || loop) parts.push(b.subarray(i, j));   // graphic control and the loop block; text and comments go
        i = j; continue;
      }
      return null;
    }
    return null;
  }
  return null;
}

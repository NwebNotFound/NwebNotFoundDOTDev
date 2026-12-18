// Gallery encoding decisions (T-99, Nils 18 Dec: "the smallest size possible while still retaining quality").
// Pure functions shared by the encoder Web Worker (public/design/gallery-encode-worker.js) and the unit tests
// (scripts/gallery-encode-unit.mjs): the sizes a picture is stored at, a perceptual score (SSIM on luma, chroma and
// alpha), the quality search and the size picker. No DOM, no WebAssembly here.

/** "Looks the same" at normal viewing: SSIM of the luma at the stored size. Chroma and alpha get a little more room,
 *  because the eye is less sensitive to them (4:2:0 AVIF/WebP trade exactly that). */
export const TARGET = { y: 0.985, c: 0.975, a: 0.99 };

/** Long sides of the stored copies. A copy is never larger than the source; a medium copy only exists when it saves
 *  something (the source is clearly larger than it). */
export const SIDES = { display: 1600, medium: 960, thumb: 400 };
/** Pixel art at most this large (bytes) is its own thumbnail: a separate shrunken copy would cost more than it saves. */
export const PIXEL_THUMB_REUSE = 48 * 1024;

const fit = (w, h, max) => { const s = Math.min(1, max / Math.max(w, h)); return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }; };

/** The copies of a picture: display (≤ 1600), medium (≤ 960, phones) and thumb (≤ 400). Pixel art keeps its native size
 *  and only gets a thumbnail shrunk by a whole number (every pixel stays square), none when it is small. */
export function planSizes(w, h, kind) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (kind === "pixel") {
    const f = Math.ceil(Math.max(w, h) / SIDES.thumb);
    return { display: { w, h }, medium: null, thumb: f <= 1 ? null : { w: Math.max(1, Math.floor(w / f)), h: Math.max(1, Math.floor(h / f)) }, smooth: false };
  }
  const display = fit(w, h, SIDES.display);
  const long = Math.max(display.w, display.h);
  // 960 px only pays off when the display copy is at least a quarter larger (else phones just take the display copy)
  const medium = long >= SIDES.medium * 1.25 ? fit(w, h, SIDES.medium) : null;
  const thumb = long > SIDES.thumb ? fit(w, h, SIDES.thumb) : null;
  return { display, medium, thumb, smooth: true };
}

/* ---------- perceptual score ---------- */
/** RGBA → Y, Cb, Cr (BT.601, 0-255) composited over white, and the alpha plane when anything is transparent. */
export function planes(rgba, w, h) {
  const n = w * h, y = new Float32Array(n), cb = new Float32Array(n), cr = new Float32Array(n);
  let a = null;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const al = rgba[p + 3] / 255, bg = 255 * (1 - al);
    const r = rgba[p] * al + bg, g = rgba[p + 1] * al + bg, b = rgba[p + 2] * al + bg;
    y[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    cb[i] = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    cr[i] = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    if (rgba[p + 3] !== 255) { if (!a) a = new Float32Array(n).fill(255); a[i] = rgba[p + 3]; }
  }
  return { y, cb, cr, a };
}

/** Mean SSIM of two planes (0-255) over 8×8 windows every 4 px (Wang et al. 2004 constants). 1 = identical. Planes
 *  smaller than a window are compared as one window. */
export function ssimPlane(a, b, w, h, win = 8, step = 4) {
  if (a.length !== b.length || a.length !== w * h) throw new Error("plane size");
  const C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2;
  const ww = Math.min(win, w), wh = Math.min(win, h);
  let sum = 0, count = 0;
  const xs = [], ys = [];
  for (let x = 0; x + ww <= w; x += step) xs.push(x);
  for (let y = 0; y + wh <= h; y += step) ys.push(y);
  if (xs[xs.length - 1] !== w - ww) xs.push(w - ww);   // the right and bottom edges are always covered
  if (ys[ys.length - 1] !== h - wh) ys.push(h - wh);
  const n = ww * wh;
  for (const y0 of ys) for (const x0 of xs) {
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let y = y0; y < y0 + wh; y++) {
      let i = y * w + x0;
      for (let x = 0; x < ww; x++, i++) { const p = a[i], q = b[i]; sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q; }
    }
    const ma = sa / n, mb = sb / n;
    const va = Math.max(0, saa / n - ma * ma), vb = Math.max(0, sbb / n - mb * mb), cov = sab / n - ma * mb;
    sum += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
    count++;
  }
  return count ? sum / count : 1;
}

/** Halve a plane (2×2 average): chroma is compared at half size, as 4:2:0 stores it. */
export function halve(p, w, h) {
  const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = 2 * y * w + 2 * x, r = Math.min(1, w - 1 - 2 * x), d = Math.min(1, h - 1 - 2 * y) * w;
    out[y * W + x] = (p[i] + p[i + r] + p[i + d] + p[i + d + r]) / 4;
  }
  return { p: out, w: W, h: H };
}

/** A reference prepared once per size, so every search step only converts the candidate. */
export function reference(rgba, w, h) { return { w, h, ...planes(rgba, w, h) }; }

/** Luma is compared at full size up to this many pixels: a 1600 × 1600 display copy is judged at the resolution
 *  visitors see (averaging 2×2 first would hide exactly the fine texture AVIF and WebP smooth away). Only a larger
 *  plane, which no stored copy is, gets halved. */
export const LUMA_FULL = 1600 * 1600;

/** Score of a decoded candidate against the reference: { y, c, a } (a is 1 for opaque pictures). */
export function score(ref, rgba) {
  const t = planes(rgba, ref.w, ref.h);
  let { w, h } = ref, ry = ref.y, ty = t.y;
  while (w * h > LUMA_FULL) { const A = halve(ry, w, h), B = halve(ty, w, h); ry = A.p; ty = B.p; w = A.w; h = A.h; }
  const y = ssimPlane(ry, ty, w, h);
  const hc = (p) => halve(p, ref.w, ref.h);
  const cb1 = hc(ref.cb), cb2 = hc(t.cb), cr1 = hc(ref.cr), cr2 = hc(t.cr);
  const c = Math.min(ssimPlane(cb1.p, cb2.p, cb1.w, cb1.h), ssimPlane(cr1.p, cr2.p, cr1.w, cr1.h));
  const ra = ref.a || null, ta = t.a || null;
  const a = !ra && !ta ? 1 : ssimPlane(ra || new Float32Array(ref.w * ref.h).fill(255), ta || new Float32Array(ref.w * ref.h).fill(255), ref.w, ref.h);
  return { y, c, a };
}
export const passes = (s, target = TARGET) => !!s && s.y >= target.y && s.c >= target.c && s.a >= target.a;

/* ---------- quality search and picker ---------- */
/**
 * The lowest quality whose result still passes, by bisection over whole numbers in [lo, hi] (the score rises with the
 * quality, near enough). `encode(q)` → Promise<Uint8Array>, `measure(bytes)` → Promise<score>. `hint` (a quality that
 * passed at another size) is tried first so the search usually needs fewer steps. When even `hi` fails, the result of
 * `hi` comes back with ok: false. Returns { q, bytes, score, ok, steps }.
 */
export async function searchQuality({ lo, hi, encode, measure, target = TARGET, hint = null, maxSteps = 8 }) {
  let best = null, top = null, steps = 0;
  const tried = new Map();
  const tryQ = async (q) => {
    if (tried.has(q)) return tried.get(q);
    const bytes = await encode(q), s = await measure(bytes);
    steps++;
    const r = { q, bytes, score: s, ok: passes(s, target) };
    tried.set(q, r);
    if (r.ok && (!best || q < best.q)) best = r;
    return r;
  };
  let a = lo, b = hi;
  if (hint != null && hint > lo && hint < hi) { const r = await tryQ(Math.round(hint)); if (r.ok) b = r.q - 1; else a = r.q + 1; }
  while (a <= b && steps < maxSteps) {
    const m = (a + b) >> 1, r = await tryQ(m);
    if (r.ok) b = m - 1; else a = m + 1;
  }
  if (best) return { ...best, steps };
  top = await tryQ(hi);
  return { ...top, steps };
}

/** The candidate to keep: the smallest that passes and fits `limit`; if none passes, the best-scoring one that fits.
 *  `cands`: [{ bytes: Uint8Array, ok, score? , ... }]. Returns the candidate or null. */
export function pickSmallest(cands, limit = Infinity) {
  const fits = cands.filter((c) => c && c.bytes && c.bytes.length > 0 && c.bytes.length <= limit);
  const good = fits.filter((c) => c.ok !== false);
  if (good.length) return good.reduce((m, c) => (c.bytes.length < m.bytes.length ? c : m));
  if (!fits.length) return null;
  const val = (c) => (c.score ? Math.min(c.score.y, c.score.c + 0.01, c.score.a) : 0);
  return fits.reduce((m, c) => (val(c) > val(m) || (val(c) === val(m) && c.bytes.length < m.bytes.length) ? c : m));
}

/** "AVIF q56" / "WebP lossless" / "PNG (oxipng)" for the queue. */
export function describe(c) {
  if (!c) return "";
  const f = { "image/avif": "AVIF", "image/webp": "WebP", "image/png": "PNG", "image/jpeg": "JPEG", "image/gif": "GIF" }[c.mime] || c.mime;
  if (c.how) return `${f} ${c.how}`;
  return c.q != null ? `${f} q${c.q}` : f;
}

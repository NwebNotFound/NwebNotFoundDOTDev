// Gallery encoder (T-99, docs/gallery.md "Upload"): runs as a module Web Worker of the owner's upload queue
// (public/design/gallery-admin.js), so the window stays responsive while a picture is encoded. Encoders are the
// self-hosted WebAssembly builds in /vendor/squoosh/ (README.txt there: versions, licences), loaded on first use.
//
// Photos and illustrations: the display (≤ 1600) and medium (≤ 960, phones) copies are encoded as AVIF and as WebP at
// the lowest quality whose SSIM against the resized picture still reaches TARGET (gallery-encode.js), and the smaller
// of the two is kept. The thumbnail (≤ 400) is WebP only: every browser shows it, so the grid never needs a fallback
// copy (an AVIF thumbnail would send browsers without AVIF to the 960 px copy). Pixel art: lossless only (oxipng PNG with palette reduction, lossless WebP, the stripped
// original), the smallest wins, nearest neighbour for the thumbnail. Animations stay as they are (the WebP build here
// cannot write animations); only their still thumbnail is encoded.
//
// Message in:  { id, stamp, bitmap: ImageBitmap (orientation applied), kind, source?: { bytes, mime } (the original
//                without metadata, offered when its pixels are exactly the bitmap's), limits }
// Messages out: { id, step: "…" } while working, then { id, ok: true, result } or { id, ok: false, error }.
let E = null, stamp = "";
const enc = { avif: null, webp: null, oxi: null };

async function avif() {
  if (!enc.avif) enc.avif = import("/vendor/squoosh/avif_enc.js" + stamp).then((m) => m.default({ noInitialRun: true }));
  return enc.avif;
}
async function webp() {
  if (!enc.webp) enc.webp = import("/vendor/squoosh/webp_enc.js" + stamp).then((m) => m.default({ noInitialRun: true }));
  return enc.webp;
}
async function oxi() {
  if (!enc.oxi) enc.oxi = import("/vendor/squoosh/squoosh_oxipng.js" + stamp).then(async (m) => { await m.default(); return m; });
  return enc.oxi;
}

// Options as in @jsquash/avif and @jsquash/webp (meta.js defaults), so the WebAssembly builds get every field they read.
const AVIF = { quality: 50, qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0, speed: 6, subsample: 1, chromaDeltaQ: false, sharpness: 0, tune: 0, enableSharpYUV: false, bitDepth: 8, lossless: false };
const WEBP = { quality: 75, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0, filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0, alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0 };

const copy = (out) => { if (!out) throw new Error("encode_failed"); return new Uint8Array(out); };
async function encAvif(img, quality, speed) {
  const m = await avif();
  const o = { ...AVIF, quality, speed, qualityAlpha: img.opaque ? -1 : Math.min(100, quality + 10) };
  return copy(m.encode(new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength), img.width, img.height, o));
}
async function encWebp(img, opts) {
  const m = await webp();
  return copy(m.encode(new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength), img.width, img.height, { ...WEBP, ...opts }));
}

/** RGBA of the bitmap at w×h: smooth (high quality) for photos, nearest neighbour for pixel art. */
function pixels(bitmap, w, h, smooth) {
  const c = new OffscreenCanvas(w, h), g = c.getContext("2d", { willReadFrequently: true });
  g.imageSmoothingEnabled = smooth;
  if (smooth) g.imageSmoothingQuality = "high";
  g.drawImage(bitmap, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h);
  let opaque = true;
  for (let i = 3; i < d.data.length; i += 4) if (d.data[i] !== 255) { opaque = false; break; }
  return { data: d.data, width: w, height: h, opaque };
}
/** Decode a candidate with the browser's own decoder (what visitors see) and score it against the reference. */
async function measure(ref, bytes, mime) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
  const c = new OffscreenCanvas(ref.w, ref.h), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, ref.w, ref.h); bmp.close?.();
  return E.score(ref, g.getImageData(0, 0, ref.w, ref.h).data);
}

/** AVIF: a quick search at speed 9, then the final quality at speed 6 (smaller files, slower) checked again. */
async function bestAvif(img, ref, hint) {
  const fast = await E.searchQuality({ lo: 20, hi: 90, hint, encode: (q) => encAvif(img, q, 9), measure: (b) => measure(ref, b, "image/avif") });
  const fine = await E.searchQuality({ lo: Math.max(20, fast.q - 8), hi: fast.q, maxSteps: 4, encode: (q) => encAvif(img, q, 6), measure: (b) => measure(ref, b, "image/avif") });
  const pick = fine.ok ? fine : fast;
  return { mime: "image/avif", q: pick.q, bytes: pick.bytes, score: pick.score, ok: pick.ok };
}
/** WebP: search with method 4, then the same quality with method 6 (same look, usually a few per cent smaller). */
async function bestWebp(img, ref, hint) {
  const s = await E.searchQuality({ lo: 30, hi: 95, hint, encode: (q) => encWebp(img, { quality: q, method: 4 }), measure: (b) => measure(ref, b, "image/webp") });
  const b6 = await encWebp(img, { quality: s.q, method: 6 });
  if (b6.length < s.bytes.length) { const sc = await measure(ref, b6, "image/webp"); if (E.passes(sc) || !s.ok) return { mime: "image/webp", q: s.q, bytes: b6, score: sc, ok: E.passes(sc) }; }
  return { mime: "image/webp", q: s.q, bytes: s.bytes, score: s.score, ok: s.ok };
}

/** A WebP copy at most `limit` bytes for browsers without AVIF: the searched one when it fits, else the highest quality
 *  that fits (a detailed photo whose 960 px WebP at TARGET is larger than the limit). Null when even q30 does not fit. */
async function fitWebp(img, ref, found, limit) {
  if (found && found.bytes.length <= limit) return found;
  for (let q = Math.min(90, found?.q ?? 80) - 6; q >= 30; q -= 6) {
    const b = await encWebp(img, { quality: q, method: 6 });
    if (b.length <= limit) { const sc = await measure(ref, b, "image/webp"); return { mime: "image/webp", q, bytes: b, score: sc, ok: E.passes(sc) }; }
  }
  return null;
}

async function photo(msg, say) {
  const { bitmap, kind, limits } = msg;
  // The original only competes in a format the server stores for illustrations (a still GIF is no illustration copy).
  const source = msg.source && msg.source.mime !== "image/gif" ? msg.source : null;
  const W = bitmap.width, H = bitmap.height, plan = E.planSizes(W, H, "illustration");
  const out = { kind, w: plan.display.w, h: plan.display.h };
  let hintA = null, hintW = null;
  const sizes = kind === "animated" ? [["thumb", plan.thumb || plan.display]] : [["thumb", plan.thumb], ["medium", plan.medium], ["display", plan.display]];
  const webps = {}, made = {};
  for (const [name, s] of sizes) {
    if (!s) continue;
    say(name);
    const img = pixels(bitmap, s.w, s.h, true), ref = E.reference(img.data, s.w, s.h);
    made[name] = { img, ref };
    const cands = [];
    // Thumbnails (and an animation's still frame, the reduced-motion picture) are WebP, which every browser shows.
    if (kind !== "animated" && name !== "thumb") { const a = await bestAvif(img, ref, hintA); hintA = a.q; cands.push(a); }
    const w = await bestWebp(img, ref, hintW); hintW = w.q; cands.push(w); webps[name] = w;
    if (name === "display" && source && s.w === W && s.h === H) cands.push({ mime: source.mime, bytes: source.bytes, ok: true, how: "original" });
    const limit = name === "display" ? limits.display : name === "medium" ? limits.medium : limits.thumb;
    const pick = E.pickSmallest(cands, limit);
    if (!pick) throw new Error("too_large");
    out[name] = { ...pick, w: s.w, h: s.h, tried: cands.map((c) => ({ mime: c.mime, q: c.q ?? null, how: c.how || "", size: c.bytes.length, ok: c.ok !== false })) };
  }
  // Browsers without AVIF (Safari before 16) get one WebP copy: the medium one, or the display one when there is none.
  const big = out.medium ? "medium" : "display";
  if (out[big] && out[big].mime === "image/avif") {
    say("fallback");
    const f = await fitWebp(made[big].img, made[big].ref, webps[big], limits.medium);
    if (!f) throw new Error("too_large");   // the server needs this copy: say so now, not at upload time
    out.fallback = { ...f, w: out[big].w, h: out[big].h };
  }
  return out;
}

async function lossless(img, extra) {
  const o = await oxi();
  const level = img.width * img.height > 1500000 ? 2 : 4;
  const cands = [{ mime: "image/png", how: "oxipng", bytes: copy(o.optimise_raw(img.data, img.width, img.height, level, false, true)), ok: true }];
  cands.push({ mime: "image/webp", how: "lossless", bytes: await encWebp(img, { quality: 100, method: 6, lossless: 1, exact: 0 }), ok: true });
  if (extra) cands.push(...extra);
  return cands;
}
async function pixel(msg, say) {
  const { bitmap, source, limits } = msg;
  const W = bitmap.width, H = bitmap.height, plan = E.planSizes(W, H, "pixel");
  say("display");
  const img = pixels(bitmap, W, H, false);
  const extra = [];
  if (source) {
    extra.push({ mime: source.mime, how: "original", bytes: source.bytes, ok: true });
    if (source.mime === "image/png") { const o = await oxi(); try { extra.push({ mime: "image/png", how: "oxipng", bytes: copy(o.optimise(source.bytes, 4, false, true)), ok: true }); } catch { /* keep the others */ } }
  }
  const cands = await lossless(img, extra);
  const display = E.pickSmallest(cands, limits.display);
  if (!display) throw new Error("too_large");
  const out = { kind: "pixel", w: W, h: H, display: { ...display, w: W, h: H, tried: cands.map((c) => ({ mime: c.mime, how: c.how, size: c.bytes.length, ok: true })) } };
  // A small picture is its own thumbnail: the grid scales it down with nearest neighbour, and nothing is stored twice.
  if (plan.thumb && display.bytes.length > E.PIXEL_THUMB_REUSE) {
    say("thumb");
    const t = pixels(bitmap, plan.thumb.w, plan.thumb.h, false), tc = await lossless(t);
    const thumb = E.pickSmallest(tc, limits.thumb);
    if (!thumb) throw new Error("too_large");
    out.thumb = { ...thumb, w: plan.thumb.w, h: plan.thumb.h, tried: tc.map((c) => ({ mime: c.mime, how: c.how, size: c.bytes.length, ok: true })) };
  }
  return out;
}

self.onmessage = async (e) => {
  const msg = e.data || {};
  const { id } = msg;
  const say = (step) => self.postMessage({ id, step });
  try {
    stamp = msg.stamp || "";
    if (!E) E = await import("/design/gallery-encode.js" + stamp);
    if (msg.op === "warm") { await Promise.all([avif(), webp(), oxi()]); self.postMessage({ id, ok: true }); return; }
    const t0 = Date.now();
    let result;
    try { result = msg.kind === "pixel" ? await pixel(msg, say) : await photo(msg, say); }
    finally { msg.bitmap?.close?.(); }
    result.ms = Date.now() - t0;
    const transfer = ["display", "medium", "thumb", "fallback"].map((k) => result[k]?.bytes?.buffer).filter((b, i, a) => b && a.indexOf(b) === i);
    self.postMessage({ id, ok: true, result }, transfer);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err?.message || err) });
  }
};

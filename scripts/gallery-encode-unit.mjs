#!/usr/bin/env node
// Gallery size pass (T-99, Nils 18 Dec: "smallest size possible while still retaining quality"): the pure encoding
// decisions (public/design/gallery-encode.js: sizes, SSIM, quality search, size picker), AVIF sniffing and metadata
// refusal and EXIF orientation (public/design/gallery-upload.js), the stored encoding summary (src/gallery-admin.js)
// and the public <picture>/srcset markup (src/gallery.js, public/design/gallery-view.js). No WebAssembly, no network.
//   node scripts/gallery-encode-unit.mjs
import assert from "node:assert/strict";
import * as E from "../public/design/gallery-encode.js";
import * as U from "../public/design/gallery-upload.js";
import { encodingOf } from "../src/gallery-admin.js";
import { rowToItem, shareImage } from "../src/gallery.js";
import { render, VIEW_SIZES } from "../public/design/gallery-view.js";

/* ---------- sizes ---------- */
{
  const p = E.planSizes(4000, 3000, "illustration");
  assert.deepEqual(p.display, { w: 1600, h: 1200 }); assert.deepEqual(p.medium, { w: 960, h: 720 }); assert.deepEqual(p.thumb, { w: 400, h: 300 });
  const small = E.planSizes(800, 600, "illustration");
  assert.deepEqual(small.display, { w: 800, h: 600 }, "never upscaled"); assert.equal(small.medium, null, "no medium when the display copy is near 960");
  assert.deepEqual(small.thumb, { w: 400, h: 300 });
  assert.deepEqual(E.planSizes(1200, 630, "illustration").medium, { w: 960, h: 504 }, "1200 px: a medium copy pays off");
  assert.equal(E.planSizes(1100, 600, "illustration").medium, null, "1100 px: not enough difference");
  assert.equal(E.planSizes(300, 200, "illustration").thumb, null, "a small picture is its own thumbnail");
  const px = E.planSizes(512, 288, "pixel");
  assert.deepEqual(px.display, { w: 512, h: 288 }); assert.equal(px.medium, null); assert.deepEqual(px.thumb, { w: 256, h: 144 }, "whole-number shrink");
  assert.equal(E.planSizes(320, 200, "pixel").thumb, null);
  assert.equal(E.PIXEL_THUMB_REUSE, U.LIMITS.pixelThumbReuse, "client and server agree when pixel art is its own thumbnail");
  assert.equal(E.SIDES.medium, U.LIMITS.mediumSide); assert.equal(E.SIDES.display, U.LIMITS.side); assert.equal(E.SIDES.thumb, U.LIMITS.thumbSide);
}

/* ---------- SSIM ---------- */
const rnd = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
function image(w, h, f) { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b, a = 255] = f(x, y), i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; } return d; }
const W = 96, H = 64;
const base = image(W, H, (x, y) => [128 + 100 * Math.sin(x / 5), 128 + 90 * Math.cos(y / 4), (x * y) % 255]);
const noisy = (amp, seed = 7) => { const r = rnd(seed), d = base.slice(); for (let i = 0; i < d.length; i++) if (i % 4 !== 3) d[i] = d[i] + (r() - 0.5) * 2 * amp; return d; };
{
  const ref = E.reference(base, W, H);
  const same = E.score(ref, base);
  assert.equal(same.y, 1); assert.equal(same.c, 1); assert.equal(same.a, 1);
  assert.ok(E.passes(same));
  const s2 = E.score(ref, noisy(2)), s8 = E.score(ref, noisy(8)), s30 = E.score(ref, noisy(30));
  assert.ok(s2.y < 1 && s2.y > s8.y && s8.y > s30.y, `more noise, lower SSIM: ${s2.y} ${s8.y} ${s30.y}`);
  assert.ok(E.passes(s2), "±2 levels of noise is invisible"); assert.ok(!E.passes(s30), "±30 levels is not");
  // symmetric and bounded
  const a = E.planes(base, W, H).y, b = E.planes(noisy(10), W, H).y;
  assert.ok(Math.abs(E.ssimPlane(a, b, W, H) - E.ssimPlane(b, a, W, H)) < 1e-12);
  assert.ok(E.ssimPlane(a, b, W, H) <= 1 && E.ssimPlane(a, b, W, H) > 0);
  // a flat grey picture compared with itself and with a slightly brighter one
  const flat = new Float32Array(W * H).fill(100), flat2 = new Float32Array(W * H).fill(103);
  assert.equal(E.ssimPlane(flat, flat, W, H), 1); assert.ok(E.ssimPlane(flat, flat2, W, H) > 0.99);
  // a plane smaller than one window
  assert.equal(E.ssimPlane(new Float32Array(6).fill(5), new Float32Array(6).fill(5), 3, 2), 1);
  assert.throws(() => E.ssimPlane(a, b.subarray(1), W, H), /plane size/);
  // colour shift only: luma near 1, chroma catches it
  const tinted = image(W, H, (x, y) => { const i = (y * W + x) * 4; return [base[i] + 12, base[i + 1] - 6, base[i + 2] - 25]; });
  const t = E.score(ref, tinted);
  assert.ok(t.c < t.y, "a colour cast lowers the chroma score more than the luma one");
  // transparency: a changed alpha channel is seen
  const alphaRef = image(W, H, (x, y) => [200, 50, 50, (x * 8) % 256]), alphaBad = image(W, H, (x, y) => [200, 50, 50, 255 - ((x * 8) % 256)]);
  const ar = E.reference(alphaRef, W, H);
  assert.equal(E.score(ar, alphaRef).a, 1); assert.ok(E.score(ar, alphaBad).a < 0.9);
  // halve averages 2×2 and handles odd sizes
  const h = E.halve(new Float32Array([0, 4, 8, 4, 8, 12, 0, 0, 0]), 3, 3);
  assert.equal(h.w, 1); assert.equal(h.h, 1); assert.equal(h.p[0], 4);
  // a 1600 px display copy is judged at full size: identical stays 1, and 1-px detail that an encoder smoothed away
  // (stripes → flat grey) fails, though a 2×2 average of both would look identical
  const bw = 1600, bh = 1000, big = image(bw, bh, (x, y) => [x % 256, y % 256, (x + y) % 256]);
  assert.equal(E.score(E.reference(big, bw, bh), big).y, 1);
  assert.ok(E.LUMA_FULL >= 1600 * 1600);
  const stripes = image(bw, bh, (x) => (x % 2 ? [255, 255, 255] : [0, 0, 0])), grey = image(bw, bh, () => [128, 128, 128]);
  assert.ok(E.score(E.reference(stripes, bw, bh), grey).y < 0.5, "fine texture lost at 1600 px must fail");
}

/* ---------- quality search ---------- */
{
  // A fake codec: bytes grow with quality, SSIM reaches the target at q >= 57.
  const calls = [];
  const encode = async (q) => { calls.push(q); return new Uint8Array(100 + q * 10); };
  const measure = async (b) => { const q = (b.length - 100) / 10; return { y: q >= 57 ? 0.986 : 0.97, c: 0.99, a: 1 }; };
  const r = await E.searchQuality({ lo: 20, hi: 90, encode, measure });
  assert.equal(r.q, 57, "lowest passing quality"); assert.equal(r.ok, true); assert.equal(r.bytes.length, 670);
  assert.ok(r.steps <= 8 && calls.length === r.steps, `bisection: ${r.steps} steps`);
  calls.length = 0;
  const h = await E.searchQuality({ lo: 20, hi: 90, encode, measure, hint: 58 });
  assert.equal(h.q, 57); assert.equal(calls[0], 58, "the hint is tried first");
  // never passes: the highest quality comes back, marked
  const no = await E.searchQuality({ lo: 20, hi: 90, encode, measure: async () => ({ y: 0.5, c: 0.5, a: 1 }) });
  assert.equal(no.q, 90); assert.equal(no.ok, false);
  // always passes: the lowest
  assert.equal((await E.searchQuality({ lo: 20, hi: 90, encode, measure: async () => ({ y: 1, c: 1, a: 1 }) })).q, 20);
  // step cap
  const capped = await E.searchQuality({ lo: 0, hi: 100, encode, measure, maxSteps: 2 });
  assert.ok(capped.steps <= 3);
}

/* ---------- picker ---------- */
{
  const c = (n, ok = true, extra = {}) => ({ bytes: new Uint8Array(n), ok, ...extra });
  const avif = c(25000, true, { mime: "image/avif" }), webp = c(47000, true, { mime: "image/webp" }), orig = c(30000, true, { mime: "image/jpeg", how: "original" });
  assert.equal(E.pickSmallest([webp, avif, orig]), avif, "smallest passing wins");
  assert.equal(E.pickSmallest([webp, c(10, false), orig]), orig, "a smaller file that fails the target loses");
  assert.equal(E.pickSmallest([webp, avif], 20000), null, "nothing fits the limit");
  assert.equal(E.pickSmallest([c(9000, false, { score: { y: 0.98, c: 0.98, a: 1 } }), c(8000, false, { score: { y: 0.97, c: 0.99, a: 1 } })]).bytes.length, 9000, "none passes: best score");
  assert.equal(E.pickSmallest([]), null); assert.equal(E.pickSmallest([null, c(0)]), null);
  // the 13 KB pixel PNG case: the original (13,751 B) must win over a bigger canvas PNG, and a smaller lossless copy over both
  const px = [c(26000, true, { how: "canvas" }), c(13751, true, { how: "original" })];
  assert.equal(E.pickSmallest(px).how, "original");
  assert.equal(E.pickSmallest([...px, c(9738, true, { how: "lossless" })]).how, "lossless");
  assert.equal(E.describe({ mime: "image/avif", q: 51 }), "AVIF q51"); assert.equal(E.describe({ mime: "image/webp", how: "lossless" }), "WebP lossless");
}

/* ---------- AVIF: sniffing, metadata items, orientation ---------- */
const enc = new TextEncoder();
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const box = (type, ...parts) => { const body = parts.flatMap((p) => [...p]); return Uint8Array.from([...u32(8 + body.length), ...enc.encode(type), ...body]); };
const full = (type, v, ...parts) => box(type, [v, 0, 0, 0], ...parts);
function avif({ items = ["av01"], w = 37, h = 21, brands = ["avif", "mif1", "miaf"], extraTop = [] } = {}) {
  const infes = items.map((t, i) => full("infe", 2, [0, i + 1, 0, 0], enc.encode(t), [0]));
  const iinf = full("iinf", 0, [0, items.length], ...infes);
  const ispe = full("ispe", 0, u32(w), u32(h));
  const meta = full("meta", 0, full("hdlr", 0, new Uint8Array(4), enc.encode("pict"), new Uint8Array(13)), iinf, box("iprp", box("ipco", ispe)));
  const ftyp = box("ftyp", enc.encode(brands[0]), [0, 0, 0, 0], ...brands.map((b) => enc.encode(b)));
  return Uint8Array.from([...ftyp, ...meta, ...extraTop.flatMap((b) => [...b]), ...box("mdat", [1, 2, 3, 4])]);
}
{
  const ok = avif();
  assert.deepEqual(U.sniffImage(ok), { mime: "image/avif", width: 37, height: 21 });
  assert.equal(U.stripMetadata(ok), ok, "a clean AVIF is stored as it is");
  assert.deepEqual(U.avifInfo(ok), { width: 37, height: 21, meta: false, bad: false });
  assert.deepEqual(U.sniffImage(avif({ items: ["av01", "av01"], w: 1600, h: 900 })), { mime: "image/avif", width: 1600, height: 900 }, "colour + alpha item");
  const exif = avif({ items: ["av01", "Exif"] }), xmp = avif({ items: ["av01", "mime"] });
  assert.equal(U.avifInfo(exif).meta, true); assert.equal(U.sniffImage(exif), null, "an AVIF with Exif is refused"); assert.equal(U.stripMetadata(exif), null);
  assert.equal(U.sniffImage(xmp), null, "and with XMP");
  assert.equal(U.sniffImage(avif({ extraTop: [box("uuid", new Uint8Array(20))] })), null, "unknown top-level box (XMP in a uuid box)");
  assert.equal(U.sniffImage(avif({ extraTop: [box("moov")] })), null, "an image sequence");
  assert.equal(U.sniffImage(avif({ brands: ["heic", "mif1"] })), null, "HEIC is not AVIF");
  assert.equal(U.sniffImage(avif({ w: 0, h: 0 })), null, "no size");
  const cut = avif().slice(0, 60);
  assert.equal(U.sniffImage(cut), null, "truncated");
  assert.equal(U.avifInfo(new Uint8Array(30)), null);
  // EXIF orientation of a JPEG
  const jpeg = (o, le = true) => {
    const tiff = le ? [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, o, 0, 0, 0, 0, 0, 0, 0, 0, 0]
      : [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0, 0, 0];
    const app1 = [...enc.encode("Exif"), 0, 0, ...tiff];
    return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, ((app1.length + 2) >> 8) & 255, (app1.length + 2) & 255, ...app1, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
  };
  assert.equal(U.exifOrientation(jpeg(6)), 6); assert.equal(U.exifOrientation(jpeg(3, false)), 3); assert.equal(U.exifOrientation(jpeg(1)), 1);
  assert.equal(U.exifOrientation(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])), 1); assert.equal(U.exifOrientation(avif()), 1);
}

/* ---------- stored encoding, public markup ---------- */
{
  const p = (mime, key) => ({ mime, key });
  const e = JSON.parse(encodingOf({ d: { q: 51, ssim: 0.98537, how: "" }, m: { q: 54, ssim: 2 }, t: { q: "x", how: "evil" }, f: { q: 79 } },
    { d: p("image/avif"), m: p("image/avif"), t: p("image/webp"), f: p("image/webp") }));
  assert.deepEqual(e, { d: { f: "avif", q: 51, ssim: 0.9854 }, m: { f: "avif", q: 54 }, t: { f: "webp" }, f: { f: "webp", q: 79 } }, "format from the bytes, numbers checked");
  assert.equal(encodingOf(null, { d: p("image/png") }), '{"d":{"f":"png"}}');

  const K = (c) => c.repeat(64);
  const row = { collection: "cyberpunk", slug: "neon", title_de: "Neon", kind: "illustration", width: 1600, height: 900, thumb_key: K("a"), display_key: K("b"), medium_key: K("c"), fallback_key: K("d"),
    encoding: JSON.stringify({ d: { f: "avif" }, m: { f: "avif" }, t: { f: "avif" }, f: { f: "webp" } }), status: "published", sort: 1, download_ok: 0 };
  const it = rowToItem(row);
  assert.equal(it.m, "/api/gallery/img/" + K("c")); assert.equal(it.mw, 960); assert.equal(it.av, "tmd"); assert.equal(it.fb, "/api/gallery/img/" + K("d"));
  assert.deepEqual(shareImage(it), { src: "/api/gallery/img/" + K("d"), w: 960, h: 540 }, "og:image is the WebP copy, with its size");
  const plain = rowToItem({ ...row, medium_key: null, fallback_key: null, encoding: JSON.stringify({ d: { f: "webp" }, t: { f: "webp" } }) });
  assert.equal(plain.av, ""); assert.equal(plain.fb, ""); assert.equal(plain.m, "");
  assert.deepEqual(shareImage(plain), { src: plain.d, w: 1600, h: 900 });
  const mixed = rowToItem({ ...row, fallback_key: null, encoding: JSON.stringify({ d: { f: "avif" }, m: { f: "webp" }, t: { f: "avif" } }) });
  assert.equal(mixed.fb, mixed.m, "a WebP medium copy stands in for browsers without AVIF");
  const old = rowToItem({ ...row, medium_key: undefined, fallback_key: undefined, encoding: undefined });
  assert.equal(old.av, ""); assert.equal(old.m, "", "rows without the new columns behave as before");

  const data = { collections: [{ slug: "cyberpunk", de: "Cyberpunk", en: "Cyberpunk", sort: 1, count: 1 }], items: [it] };
  const view = render(data, "de", { c: "cyberpunk", s: "neon" }).html;
  assert.ok(view.includes(`<picture><source type="image/avif" srcset="${it.m} 960w, ${it.d} 1600w" sizes="${VIEW_SIZES}">`), "viewer: AVIF source with both sizes");
  assert.ok(view.includes(`src="${it.fb}"`) && view.includes(`data-gv-hires="${it.d}"`), "viewer: WebP img for older browsers");
  const grid = render(data, "de", { c: "cyberpunk" }).html;
  assert.ok(grid.includes(`<picture><source type="image/avif" srcset="${it.t}"><img class="" src="${it.fb}"`), "grid: AVIF thumbnail with the WebP copy as img");
  const d2 = { ...data, items: [{ ...plain, m: "/api/gallery/img/" + K("c"), mw: 960 }] };
  const v2 = render(d2, "en", { c: "cyberpunk", s: "neon" }).html;
  assert.ok(v2.includes(`srcset="/api/gallery/img/${K("c")} 960w, ${plain.d} 1600w"`) && !v2.includes("<picture>"), "no AVIF: a plain img with srcset");
  assert.ok(/\(max-width: 700px\) 320px/.test(VIEW_SIZES), "phones are told ~320 px, so a 3× screen still takes the 960 px copy");
}
console.log("gallery encode unit ok");

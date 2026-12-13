// Shared by the uploader and the Worker. Only parse headers, never run project data.
export const PART = 6 * 1024 * 1024;
export const STEM_LIMIT = 216 * 1024 * 1024;
export const LIMIT = 192 * 1024 * 1024;
export const TYPES = Object.freeze({ wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4",
  ogg: "audio/ogg", flac: "audio/flac", flp: "application/octet-stream" });
const magic = (bytes, i, name) => [...name].every((c, j) => bytes[i + j] === c.charCodeAt(0));
export function inspect(buffer, size, ext) {
  const b = new Uint8Array(buffer);
  if (b.length < 12) return null;
  switch (ext) {
    case "flp": return magic(b, 0, "FLhd") ? {} : null;
    case "mp3": return magic(b, 0, "ID3") || (b[0] === 255 && (b[1] & 224) === 224) ? {} : null;
    case "m4a": return magic(b, 4, "ftyp") ? {} : null;
    case "ogg": return magic(b, 0, "OggS") ? {} : null;
    case "flac": return magic(b, 0, "fLaC") ? {} : null;
    case "wav": break;
    default: return null;
  }
  if (!magic(b, 0, "RIFF") || !magic(b, 8, "WAVE")) return null;
  const v = new DataView(buffer);
  let fmt;
  for (let i = 12; i + 8 <= b.length;) {
    const n = v.getUint32(i + 4, true), step = i + 8;
    if (step + n > size) return null;
    if (magic(b, i, "fmt ") && n >= 16 && step + n <= b.length) {
      let encoding = v.getUint16(step, true);
      if (encoding === 65534 && n >= 40) encoding = v.getUint16(step + 24, true);
      const channels = v.getUint16(step + 2, true), rate = v.getUint32(step + 4, true);
      const bits = v.getUint16(step + 14, true), frame = channels * bits / 8;
      if (![1, 2].includes(channels) || rate < 8000 || rate > 192000 ||
          !(encoding === 1 && [16, 24, 32].includes(bits) || encoding === 3 && bits === 32) ||
          frame !== v.getUint16(step + 12, true)) return null;
      fmt = { rate, bits, channels, encoding, frame };
    } else if (magic(b, i, "data") && fmt && n > 0 && n % fmt.frame === 0) {
      const frames = n / fmt.frame;
      return { ...fmt, frames, offset: step, duration: frames / fmt.rate };
    }
    i = step + n + n % 2;
  }
  return null;
}

// A self-contained, sample-aligned excerpt. Avoid decoding multi-minute stems on phones.
export function excerpt(header, bytes) {
  const v = new DataView(bytes);
  v.setUint32(4, bytes.byteLength - 8, true);
  v.setUint32(header.offset - 4, bytes.byteLength - header.offset, true);
  return bytes;
}
export function sizeLabel(bytes, lang) {
  const level = bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : bytes >= 1024 ? 1 : 0;
  return (bytes / 1024 ** level).toLocaleString(lang, { maximumFractionDigits: 1 }) + [" B", " KiB", " MiB", " GiB"][level];
}
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
export function crc32(bytes, prev = 0) {
  let n = ~prev;
  for (const byte of bytes) n = table[(n ^ byte) & 255] ^ (n >>> 8);
  return ~n >>> 0;
}

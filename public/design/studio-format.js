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

// Encode the generated instrument sounds and locally exported patterns.
export function pcmWave(samples, rate, channels = 1) {
  const data = new ArrayBuffer(44 + samples.length*2), dv = new DataView(data);
  const tag = (i,s) => [...s].forEach((c,j) => dv.setUint8(i+j,c.charCodeAt(0)));
  const u32 = (i,v) => dv.setUint32(i,v,true), u16 = (i,v) => dv.setUint16(i,v,true);
  tag(0,"RIFF"); u32(4,data.byteLength-8); tag(8,"WAVEfmt "); u32(16,16);
  u16(20,1); u16(22,channels); u32(24,rate); u32(28,rate*channels*2); u16(32,channels*2); u16(34,16);
  tag(36,"data"); u32(40,data.byteLength-44);
  for (let i=0;i<samples.length;i++) dv.setInt16(44+2*i, Math.round(Math.max(-1, Math.min(1, samples[i]))*32767), true);
  return new Blob([data],{type:"audio/wav"});
}

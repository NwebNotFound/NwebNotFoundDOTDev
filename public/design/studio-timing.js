// Owner uploads only. Some native players can stream an HTTP track, but
// reject the same file as a local blob. Read timing without decoding audio
// or sending the file anywhere. An unknown layout stays an import error.
const read = async (file, start, length) =>
  new Uint8Array(await file.slice(start, start + length).arrayBuffer());
const matches = (bytes, at, text) => {
  for (let i=0; i<text.length; i++) if (bytes[at+i] !== text.charCodeAt(i)) return false;
  return true;
};

// Xing/Info may carry a LAME-compatible gapless tag after the optional
// counts, seek table and quality field. Both ends are measured in samples.
function gapless(bytes, index, end) {
  const flags = bytes[index+7];
  const tag = index+8 + (flags&1 ? 4 : 0) + (flags&2 ? 4 : 0) + (flags&4 ? 100 : 0) + (flags&8 ? 4 : 0);
  if (tag+24 > end || !["LAME","Lavf","Lavc"].some(s => matches(bytes,tag,s))) return 0;
  const n = (bytes[tag+21]<<16) + (bytes[tag+22]<<8) + bytes[tag+23];
  return (n >> 12) + (n & 4095);
}

// Walk MPEG Layer III frame lengths, including variable bitrate exports.
// The first frame can contain a seek index instead of audio.
async function mp3(file, head, signal) {
  let pos = 0, samplesTotal = 0, rate = 0, count = 0, bytes = head, start = 0;
  if (matches(head,0,"ID3")) {
    if (head.slice(6,10).some(v => v & 128)) return 0;
    pos = 10 + head.slice(6,10).reduce((n,b) => n*128+b, 0);
    if (head[3] === 4 && (head[5] & 16)) pos += 10;
  }
  const high = [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320];
  const low = [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
  while (pos < file.size) {
    if (pos + (count ? 4 : 192) > start + bytes.length) {
      signal?.throwIfAborted();
      start = pos;
      bytes = await read(file, start, 256*1024);
    }
    const p = pos - start;
    if (file.size - pos === 128 && matches(bytes,p,"TAG")) break;
    const version = (bytes[p+1] >> 3) & 3, v1 = version === 3;
    if (bytes[p] !== 255 || (bytes[p+1] & 0xe6) !== 0xe2 || version === 1) return 0;
    const kbps = (v1 ? high : low)[bytes[p+2] >> 4];
    const hz = [44100,48000,32000][(bytes[p+2] >> 2) & 3] / (v1 ? 1 : version === 2 ? 2 : 4);
    if (!kbps || !hz || p+4 > bytes.length || (rate && hz !== rate)) return 0;
    rate = hz;
    const samples = v1 ? 1152 : 576;
    const length = Math.floor(samples * 125 * kbps / hz) + ((bytes[p+2] >> 1) & 1);
    if (pos + length > file.size) return 0;
    const mono = (bytes[p+3] >> 6) === 3;
    const index = p + 4 + (v1 ? (mono ? 17 : 32) : (mono ? 9 : 17));
    if (!count && (matches(bytes,index,"Xing") || matches(bytes,index,"Info"))) {
      samplesTotal -= gapless(bytes,index,p+length);
    } else if (count || !matches(bytes,p+36,"VBRI")) {
      samplesTotal += samples;
    }
    count++;
    pos += length;
  }
  return count >= 2 ? samplesTotal / rate : 0;
}

// ISO base media boxes. Skip artwork and the entire media payload by size.
// Read a single audio track's movie duration, including any edit list.
async function m4a(file, signal) {
  let budget = 128;
  async function box(type, from=0, end=file.size) {
    for (let at=from; at+8<=end && budget-- > 0;) {
      signal?.throwIfAborted();
      const bytes = await read(file, at, 16), v = new DataView(bytes.buffer);
      const n = v.getUint32(0), header = n === 1 ? 16 : 8;
      if (at + header > end) return;
      const length = n === 1 ? Number(v.getBigUint64(8)) : n || end-at;
      if (length < header || length > end-at) return;
      if (matches(bytes,4,type)) return [at+header,at+length];
      at += length;
    }
  }
  const movie = await box("moov"), data = await box("mdat");
  if (!movie || !data || data[0] === data[1]) return 0;
  const header = await box("mvhd", ...movie), track = await box("trak", ...movie);
  const media = track && await box("mdia", ...track), handler = media && await box("hdlr", ...media);
  if (!header || !handler || handler[1]-handler[0] < 12 ||
      !matches(await read(file,handler[0],12),8,"soun")) return 0;
  const bytes = await read(file, header[0], Math.min(32,header[1]-header[0]));
  const v = new DataView(bytes.buffer), wide = bytes[0] === 1;
  if (bytes[0] > 1 || bytes.length < (wide ? 32 : 20)) return 0;
  const units = wide ? Number(v.getBigUint64(24)) : v.getUint32(16);
  return units / v.getUint32(wide ? 20 : 12);
}

// One Vorbis or Opus stream. Its final page carries the ending sample
// position. A complete Ogg page is at most 65,307 bytes.
async function ogg(file, head) {
  const offset = 27 + head[26], header = new DataView(head.buffer);
  if (head[4] !== 0 || !(head[5] & 2) || !head[26] || offset+19 > head.length) return 0;
  const opus = matches(head,offset,"OpusHead");
  if (!opus && !matches(head,offset,"\x01vorbis")) return 0;
  const rate = opus ? 48000 : header.getUint32(offset+12,true);
  const skip = opus ? header.getUint16(offset+10,true) : 0;
  const tail = head.length === file.size ? head : await read(file,file.size-65307,65307);
  const v = new DataView(tail.buffer);
  for (let i=tail.length-28; i>=0; i--) {
    if (!matches(tail,i,"OggS") || tail[i+4] !== 0 || !(tail[i+5] & 4) ||
        v.getUint32(i+14,true) !== header.getUint32(14,true)) continue;
    const end = i+27+tail[i+26];
    if (end >= tail.length || end + tail.subarray(i+27,end).reduce((n,b)=>n+b,0) !== tail.length) continue;
    return (Number(v.getBigInt64(i+6,true)) - skip) / rate;
  }
  return 0;
}

export async function fileDuration(file, ext, signal) {
  signal?.throwIfAborted();
  const head = await read(file,0,65536);
  if (head.length < 12) return 0;
  let seconds = 0;
  if (ext === "mp3") seconds = await mp3(file,head,signal);
  if (ext === "m4a" && matches(head,4,"ftyp")) seconds = await m4a(file,signal);
  if (ext === "ogg" && matches(head,0,"OggS")) seconds = await ogg(file,head);
  if (ext === "flac" && matches(head,0,"fLaC") && head.length > 42) {
    // The first STREAMINFO block stores a 20-bit rate and a 36-bit sample count.
    const v = new DataView(head.buffer);
    if ((v.getUint32(4) & 0x7fffffff) !== 34) return 0;
    let at = 42, header = head[4];
    for (let i=0; !(header & 128); i++) {
      if (i >= 128 || at+4 > file.size) return 0;
      signal?.throwIfAborted();
      const block = await read(file,at,4);
      header = block[0];
      if (!(header & 127) || (header & 127) === 127) return 0;
      at += 4 + (new DataView(block.buffer).getUint32(0) & 0xffffff);
    }
    if (file.size-at < 8) return 0;
    const frame = await read(file,at,2);
    if (frame[0] !== 255 || (frame[1] & 254) !== 248) return 0;
    const rate = v.getUint32(18) >>> 12;
    const samples = (head[21] & 15) * 2**32 + v.getUint32(22);
    seconds = samples / rate;
  }
  return Number.isFinite(seconds) && seconds > 0 && seconds <= 3600 ? seconds : 0;
}

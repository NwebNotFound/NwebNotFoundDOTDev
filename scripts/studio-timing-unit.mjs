// Header layouts for the private uploader. No codec or recording required.
import assert from "node:assert/strict";
import { fileDuration } from "../public/design/studio-timing.js";

const join = (...parts) => Buffer.concat(parts.map(p => Buffer.from(p)));
const length = (ext, ...parts) => fileDuration(new Blob(parts), ext);
const zero = n => Buffer.alloc(n);
const be = n => { const out = zero(4); out.writeUInt32BE(n); return out; };
const le = n => { const out = zero(4); out.writeUInt32LE(n); return out; };

// Layer III with ID3v2, an index frame, two different bitrates, padding and ID3v1.
const index = join([255,251,144,0],zero(32),"Xing",zero(377));
const a = join([255,251,144,0],zero(413)), b = join([255,251,162,0],zero(519));
const tag = join("ID3",[4,0,0,0,0,1,7],zero(135));
assert.equal(await length("mp3",tag,index,a,b,"TAG",zero(125)), 2304/44100);
const gapless = Buffer.from(index);
gapless.write("LAME",44);
gapless.writeUIntBE(576*4096 + 384,44+21,3);
assert.equal(await length("mp3",gapless,a,b), (2304-576-384)/44100);
assert.equal(await length("mp3",tag,index,a,b.subarray(0,-1)), 0);
assert.equal(await length("mp3",tag,a,zero(18)), 0);
const lowerRate = join([255,243,128,0],zero(204));
assert.equal(await length("mp3",lowerRate,lowerRate), 1152/22050);
const frames = new Array(850).fill(a);
assert(Math.abs(await length("mp3",...frames) - frames.length*1152/44100) < 1e-8);
assert.equal(await length("mp3","ID3",zero(38)), 0);

// M4A with the movie header after a large audio payload.
const box = (k,...data) => {
  const b = join(...data);
  return join(be(8+b.length),k,b);
};
const ftyp = box("ftyp","M4A ",zero(8));
const movie = (kind,v) => box("moov",
  box("mvhd",[v],zero(v ? 19 : 11),be(1000),zero(v ? 4 : 0),be(5250)),
  box("trak",box("mdia",box("hdlr",zero(8),kind))));
const data = box("mdat",zero(70000));
assert.equal(await length("m4a",ftyp,data,movie("soun",0)), 5.25);
assert.equal(await length("m4a",ftyp,movie("soun",1),data), 5.25);
assert.equal(await length("m4a",ftyp,data,movie("vide",0)), 0);
assert.equal(await length("m4a",ftyp,be(1),"moov",be(12),be(4)),0);
assert.equal(await length("m4a",ftyp,box("mdat"),movie("soun",0)),0);

const flac = join("fLaC",[128,0,0,34],zero(10),be(48000*4096),be(240000),zero(16),[255,248],zero(12));
assert.equal(await length("flac",flac),5);
assert.equal(await length("flac",flac.subarray(0,42)),0);
const page = (type,serial,position,payload) => join("OggS",[0,type],le(position),zero(4),
  le(serial),zero(8),[1,payload.length],payload);
const vorbis = page(2,7,0,join([1],"vorbis",zero(4),[2],le(44100),zero(14)));
const opus = page(2,9,0,join("OpusHead",[1,2,56,1],le(48000),zero(3)));
assert.equal(await length("ogg",vorbis,zero(70000),page(4,7,441000,zero(5))),10);
assert.equal(await length("ogg",opus,page(4,9,48000+312,zero(5))),1);
assert.equal(await length("ogg",vorbis,page(4,8,441000,zero(5))),0);
assert.equal(await length("ogg",opus,page(0,9,48000+312,zero(5))),0);
assert.equal(await length("ogg",opus,page(4,9,48000*4000,zero(5))),0);

for (const [type,raw] of [["flac",flac.subarray(0,42)],["mp3",index],["ogg",vorbis],["m4a",ftyp]]) {
  for (let n=0; n < raw.length; n+=5) assert.equal(await length(type,raw.subarray(0,n)),0);
  await assert.rejects(fileDuration(new Blob([raw]),type,AbortSignal.abort()),{name:"AbortError"});
}
console.log("Studio: bounded timing reads for MP3, M4A, FLAC, Vorbis and Opus, truncation and cancellation OK");

// ZIP "store" streams the existing WAVs, without a second copy of the release in storage.
import { crc32 } from "../public/design/studio-format.js";
const utf8 = new TextEncoder();
const record = (len) => {
  const data = new Uint8Array(len), v = new DataView(data.buffer);
  return { data, u16: (i, n) => v.setUint16(i, n, true), u32: (i, n) => v.setUint32(i, n, true) };
};

export function archivePlan(item) {
  const { id, meta } = item;
  const readme = utf8.encode([meta.title + " · NwebNotFound", "https://nwebnotfound.dev/en/music?track=" + id,
    [meta.bpm ? meta.bpm + " BPM" : "", meta.key].filter(Boolean).join(" · "),
    "", "Import all WAVs at the same start position.", "", "Usage / Nutzung", meta.terms, ""].join("\r\n"));
  const entries = [{ name: "README.txt", bytes: readme.length, crc: crc32(readme), data: readme },
    ...item.files.slice(1).map((file, i) => ({ name: file.filename, bytes: file.bytes, crc: file.crc, file: i + 1 }))];
  let offset = 0;
  for (const e of entries) {
    const name = utf8.encode(e.name);
    const head = record(30 + name.length);
    head.u32(0, 0x04034b50); head.u16(4, 20); head.u16(6, 0x800);
    head.u16(12, 0x21); // 1980-01-01
    head.u32(14, e.crc); head.u32(18, e.bytes); head.u32(22, e.bytes);
    head.u16(26, name.length); head.data.set(name, 30);
    const dir = record(46 + name.length);
    dir.u32(0, 0x02014b50); dir.u16(4, 20);
    dir.data.set(head.data.subarray(4, 30), 6); dir.u32(42, offset);
    dir.data.set(name, 46);
    e.head = head.data; e.dir = dir.data;
    offset += e.head.length + e.bytes;
  }
  const end = record(22), dirSize = entries.reduce((s, f) => s + f.dir.length, 0);
  end.u32(0, 0x06054b50); end.u16(8, entries.length); end.u16(10, entries.length);
  end.u32(12, dirSize); end.u32(16, offset);
  return { bytes: offset + dirSize + end.data.length, entries, end: end.data };
}

export async function* archiveStream(plan, parts) {
  for (const e of plan.entries) {
    yield e.head;
    if (e.data) yield e.data;
    else yield* parts(e.file);
  }
  for (const e of plan.entries) yield e.dir;
  yield plan.end;
}

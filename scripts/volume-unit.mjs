// Public coverage uses generated fixtures. Optional private verification reads
// passwords from a file outside the repository and never logs them.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import * as fs from "../public/design/volume/drive.js";
import { shell } from "../public/design/volume/shell.js";
import { seal } from "./seal-volume.mjs";

const chapter = JSON.parse(readFileSync(new URL("../public/design/volume/autumn.json", import.meta.url)));
const { events, puzzles } = JSON.parse(readFileSync(new URL("./volume-links.json", import.meta.url)));
const drive = new fs.Drive(chapter);
const paths = new Set();
const references = new Set();
for (const file of [...chapter.files, ...chapter.locks.map(l => l.file)]) {
  const { path } = file;
  assert.equal(fs.resolve("/", path), path);
  assert(!paths.has(path), path);
  paths.add(path);
  const entry = drive.get(path);
  assert(Object.isFrozen(entry) && drive.get(fs.parent(path)).directory, path);
  assert(entry.created <= entry.modified && !isNaN(Date.parse(entry.modified.replace(" ", "T"))));
  if (entry.kind === "image" || entry.kind === "audio") {
    assert.match(entry.asset, /^[a-z0-9-]+\.(svg|wav)$/);
    assert.equal(statSync(new URL("../public/design/volume/" + entry.asset, import.meta.url)).size, entry.size);
  }
  if (entry.locked) assert.equal(entry.body, undefined);
  references.add(path);
}
for (const mail of chapter.messages) {
  assert(chapter.characters[mail.from] && chapter.characters[mail.to]);
  assert(chapter.messages.some(m => m.id === mail.thread));
  for (const path of mail.attachments) assert(drive.get(path), path);
  assert(!references.has(mail.id));
  references.add(mail.id);
}
for (const c of chapter.chats) {
  assert(chapter.characters[c.contact].status);
  assert(c.lines.every(l => l.from === "elin" || l.from === c.contact));
  for (const l of c.lines) if (l.file) assert(drive.get(l.file), l.file);
  references.add(c.contact);
}
for (const link of [...events, ...puzzles]) {
  for (const source of link.sources) assert(references.has(source), source);
  if (link.resource) {
    assert(drive.get(link.resource).locked);
    assert(link.sources.every(s => !drive.get(s)?.locked), "no lock dependencies");
  }
}
assert.deepEqual(new Set(puzzles.map(p => p.resource).filter(Boolean)), new Set(chapter.locks.map(l => l.file.path)));

const root = "~/.backup/";
let opened;
const cli = shell(fs, drive, path => { opened = path; });
const run = line => cli.execute(root, line).reply;
assert.equal(fs.resolve("/Home", "../../../.."), "/");
assert.equal(cli.execute("~/", "cd .backup").folder, root);
assert.equal(run("cd .."), "~/");
assert.equal(run("pwd"), root);
assert.match(run("ls -la Home"), /\.sync\.log/);
assert.doesNotMatch(run("ls Home"), /\.sync\.log/);
assert.match(run('find . -name "*.csv" | grep Pictures'), /roll9/);
assert.match(run("grep -ir 'chair' College"), /essay/);
assert.equal(run("cat Music/duet.txt | base64 | base64 -d"), drive.get("/Music/duet.txt").body);
assert.match(run("strings Pictures/estuary.svg"), /red ferry/);
assert.match(run("stat Search/leaflet.txt"), /Created: .*\nModified:/);
assert.match(run("file Home/friday.msg"), /encrypted/);
assert.match(run("diff Search/.leaflet.bak Search/leaflet.txt"), /- .+\n\+ .+/);
assert.equal(run("diff Home/shop.txt Home/shop.txt"), "");
assert.equal(run('echo "a|b" | grep b'), "a|b");
assert.deepEqual(cli.complete(root, "Home/S", true).filter(f => f.startsWith("Home/S")), ["Home/Summer/"]);
run("open Home/shop.txt");
assert.equal(opened, "/Home/shop.txt");
for (const command of ["cat Home/friday.msg", "ls Tide/week42.pak", "cat ../../etc/passwd", "echo x | eval",
  "cat Music", "base64 -d Home/shop.txt", "open / | grep a", "cat <script>", "constructor", "cd bad"]) {
  assert.throws(() => run(command));
}

const modified = "2007-01-01 10:00";
await assert.rejects(seal({ file: { path: "/bad", modified, kind: "text", body: "private" },
  password: "example", payload: "example" }));
await assert.rejects(seal({ file: { path: "/bad", modified, kind: "archive" },
  password: "example", payload: [{ path: "../outside" }] }));
const fixture = { files: [{ path: "/", kind: "folder", modified }], locks: [
  await seal({ file: { path: "/a", kind: "text", modified }, password: "One two", payload: "private text" }),
  await seal({ file: { path: "/b", kind: "archive", modified }, password: "three",
    payload: [{ path: "note", modified, body: "inside" }] })
] };
function storage() {
  const map = new Map([["nwebos.other", "preserve"]]);
  return { getItem: key => map.get(key), setItem: (key, value) => map.set(key, value), removeItem: key => map.delete(key) };
}
const store = storage();
const first = new fs.Drive(fixture, store);
assert.equal(first.get("/b/note"), undefined);
assert(await first.unlock("/b", "three"));
assert(!await first.unlock("/a", "bad"));
assert.equal(first.get("/b/note").body, "inside");
assert(await first.unlock("/a", "ONETWO"));
first.markRead("sample");
assert.doesNotMatch(store.getItem(fs.stateKey), /three|onetwo|private text|inside/i);
const broken = storage();
const partial = JSON.parse(store.getItem(fs.stateKey));
partial.keys["/a"] = "broken key";
broken.setItem(fs.stateKey, JSON.stringify(partial));
const recovery = new fs.Drive(fixture, broken);
await recovery.restore();
assert(recovery.get("/a").locked && recovery.get("/b/note").body === "inside");
const noStorage = new fs.Drive(fixture, { setItem() { throw new Error("quota"); } });
assert(await noStorage.unlock("/b", "three"));
assert(noStorage.temporary && noStorage.get("/b/note"));
const restored = new fs.Drive(fixture, store);
await restored.restore();
assert(restored.read("sample"));
assert.equal(restored.get("/a").body, "private text");
assert.equal(restored.list("/", { recursive: true, query: "inside" })[0], restored.get("/b/note"));
const late = restored.unlock("/a", "onetwo");
restored.reset();
assert.equal(await late, false);
assert(restored.get("/a").locked && !restored.read("sample") && !restored.get("/b/note"));
assert.equal(store.getItem(fs.stateKey), undefined);
assert.equal(store.getItem("nwebos.other"), "preserve");
store.setItem(fs.stateKey, "{");
await restored.restore();
assert(await restored.unlock("/a", "onetwo"));

if (process.env.VOLUME_KEYS_FILE) {
  const answers = JSON.parse(readFileSync(process.env.VOLUME_KEYS_FILE));
  const publicData = JSON.stringify(chapter).normalize("NFKC").toLowerCase().replace(/\s/g, "");
  for (const answer of Object.values(answers)) {
    assert(!publicData.includes(answer.normalize("NFKC").toLowerCase().replace(/\s/g, "")), "answer in public data");
  }
  // Each lock goes first once. Never open a clue or set a prerequisite flag.
  for (let i = 0; i < chapter.locks.length; i++) {
    const saved = storage();
    const d = new fs.Drive(chapter, saved);
    for (const { file } of [...chapter.locks.slice(i), ...chapter.locks.slice(0, i)]) {
      assert(!await d.unlock(file.path, "incorrect"));
      assert(await d.unlock(file.path, answers[file.path]), file.path);
      assert(!d.get(file.path).locked);
      if (file.kind === "archive") assert(d.list(file.path).every(f => f.body) && d.list(file.path).length);
      else assert(d.get(file.path).body);
    }
    const again = new fs.Drive(chapter, saved);
    await again.restore();
    for (const { file } of chapter.locks) assert(!again.get(file.path).locked);
  }
  console.log("Volume: chapter unlock rotations and reload OK");
}
console.log("Volume: references, shell, encryption, reset and restoration OK");

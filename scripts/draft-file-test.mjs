// Standalone, in-memory tests. No editor, account or network required.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { draftCopy, parseDraft, readDraftFile } from "../public/design/draft-file.js";

const max = 600 * 1024;
const file = (data, name = "draft.md") => new File([data], name, { type: "application/octet-stream" });
const header = (fields, body = "Body") => "---\n" + fields + "\n---\n" + body;
const bad = (code, text) => assert.throws(() => parseDraft(text, "note.md"), { code });
const empty = { title:"", body:"Body", summary:"", tags:[], slug:"", language:"", series:"", chapter:null, kind:"", ignored:[] };
assert.deepEqual(parseDraft("Body"), empty);

// Line endings, indentation, intentional hard breaks and emoji survive selection.
const body = "\r\n\tCode 🐈\r\nZug  \r\n\r\n## Abschnitt\r\n---\r\n";
const note = "\ufeff---\r\n# a comment\r\ntitle: Nachtzug 🚆\r\nlang: DE\r\n---\r\n" + body;
for (const ext of ["md", "MARKDOWN", "MdOwN", "txt"]) {
  const name = "My note.en." + ext;
  assert.deepEqual(await readDraftFile(file(note, name)), { ...empty, title:"Nachtzug 🚆", language:"de", body });
}
assert.equal(parseDraft("Before\rAfter\r").body, "Before\rAfter\r");
assert.equal(parseDraft("\ufeff☀️").body, "☀️");
const heading = parseDraft("\n  # Früh am Morgen 🎧 ##\n\n  First line  \nLast\n", "notes/obsidian/Fallback.en.md");
assert.equal(heading.title, "Früh am Morgen 🎧");
assert.equal(heading.language, "en");
assert.equal(heading.body, "\n\n  First line  \nLast\n");
assert.equal(parseDraft("# C#\r\nBody").title, "C#");
assert.deepEqual(parseDraft("Body", "C:\\Notes\\On-the_road_DE.MD"), { ...empty, title:"On the road", language:"de" });
assert.deepEqual(parseDraft("Body", "Projekt 4.2-en.txt"), { ...empty, title:"Projekt 4.2", language:"en" });
assert.equal(parseDraft("Body", "Meine Notiz.md").title, "Meine Notiz");
assert.equal(parseDraft("Body", "Obsidian - My note.en.md").title, "Obsidian My note");
assert.equal(parseDraft(header("title: Title", "# Title\nBody")).body, "Body");
assert.equal(parseDraft(header("title: Title", "# Subtitle\nBody")).body, "# Subtitle\nBody");
for (const text of [
  "---\nA divider and real prose.\n---\nBody",
  "---\n\n# A heading\n---\nBody",
  "---\nhttps://example.test/a\n",
  "A sentence.\n\n# A later heading\n",
  "    # Indented code\n\nBody", "~~~\n# Fenced code\n~~~", "#hashtag\nBody",
  "## A section\nBody", "# **Styled** heading\nBody", "# [[Obsidian link]]\nBody",
  "# [Linked](https://example.test)\nBody", "# <img src='x'>\nBody"
]) {
  const draft = parseDraft(text, "My Note.md");
  assert.equal(draft.title, "My Note");
  assert.equal(draft.body, text);
}

// Only documented fields are suggestions. Quoted commas stay inside one tag.
const chapter = parseDraft(header([
  'title: "Morning: \\"blue\\" hour"',
  "description: 'Nils''s notebook'",
  'tags: ["first, second", \'Tom\\s\', 🚉, "O\'Brien"]',
  "language: en", "kind: story", "slug: blue-hour", "chapter: 02", "series: night-train",
  "status: published", "published: true", "draft: false", "id: 42", "preview_token: secret",
  "cover: ../../secret", "author:", "  id: 15", "  role: editor", "path: /admin",
  "__proto__: {bad: yes}", "constructor: false", "prototype: 12", "aliases:", "- Older note"
].join("\n")));
assert.deepEqual(chapter, {
  title:'Morning: "blue" hour', body:"Body", summary:"Nils's notebook", tags:["first, second","Tom\\s","🚉","O'Brien"],
  slug:"blue-hour", language:"en", series:"night-train", chapter:2, kind:"story",
  ignored:["status","published","draft","id","preview_token","cover","author","path","__proto__","constructor","prototype","aliases"]
});
assert.equal({}.bad, undefined);
assert.doesNotMatch(JSON.stringify(chapter), /secret|editor|Older note/);
assert.deepEqual(parseDraft("---\nkind: short\ntags:\n  - Straße\n  - 'a, b'\n  - music\n...\nBody"),
  { ...empty, kind:"short", tags:["Straße","a, b","music"] });
assert.deepEqual(parseDraft(header("tags:\n- Sound\n- Köln\nsummary: Eine Nacht")).tags, ["Sound","Köln"]);
assert.deepEqual(parseDraft(header("tags: []")).tags, []);
assert.deepEqual(parseDraft(header("tags: one, two")).tags, ["one","two"]);
assert.deepEqual(parseDraft(header("title: Nacht\nstatus: live\nstatus: hidden")).ignored, ["status"]);
assert.deepEqual(parseDraft(header("kind: chapter\nlang: fr\nslug: /secret\nchapter: 1000\nseries: ../hidden")), {
  ...empty, ignored:["kind","lang","slug","chapter","series"]
});
assert.deepEqual(parseDraft(header("slug: //example.test\nid: 7")).ignored, ["slug","id"]);
for (const n of ["-1", "3.14", "0", "1e2", "99999999999999999999999"]) {
  assert.deepEqual(parseDraft(header("chapter: " + n)), { ...empty, ignored:["chapter"] });
}
assert.equal(parseDraft(header("chapter: 999")).chapter, 999);
for (const name of ["The Last Platform", "Die Rückfahrt: Am Gleis", "a".repeat(80)]) {
  assert.equal(parseDraft(header("series: " + name)).series, name);
}
for (const name of ["a".repeat(81), "../notes", "C:\\private", "https://example.test", "file:secret.md"]) {
  assert.deepEqual(parseDraft(header("series: " + name)), { ...empty, ignored:["series"] });
}

// Import the repository's existing notes as drafts, including their legacy fields.
const fixture = name => parseDraft(readFileSync(new URL("./fixtures/content/" + name, import.meta.url), "utf8"), name);
assert.equal(fixture("story-serie-01.md").series, "test-fixture-serie");
assert.equal(fixture("story-serie-01.md").chapter, 1);
assert.ok(fixture("blog-test-hello.md").ignored.includes("draft"));
assert.match(fixture("blog-test-unsafe.md").body, /<script>/);

// Keep every character for editor review, including lengths over an editor's field limits.
const over = "ü".repeat(900);
const many = Array.from({length: 12}, (_, n) => "tag-" + n);
const large = parseDraft(header("title: " + over + "\nsummary: " + over + "\ntags: [" + many.join(",") + "]", "x".repeat(160000)));
assert.equal(large.title, over);
assert.equal(large.summary, over);
assert.deepEqual(large.tags, many);
assert.equal(large.body.length, 160000);
const boundary = "🌒".repeat(max / 4);
assert.equal((await readDraftFile(file(boundary))).body, boundary);
bad("size", boundary + "!");
await assert.rejects(readDraftFile(file(boundary + "!")), { code:"size" });
await assert.rejects(readDraftFile({ name:"large.md", size:max + 1 }), { code:"size" });
await assert.rejects(readDraftFile({ name:"large.md", size:1, arrayBuffer:async () => new ArrayBuffer(max + 1) }), { code:"size" });
for (const wrong of ["text", "draft.md.html", "draft.zip", "chapter.docx", "draft.mdx"]) {
  await assert.rejects(readDraftFile(file("Body", wrong)), { code:"extension" });
}
for (const bytes of [[0xff,0xfe,65,0], [0xc3,0x28], [0x80], [65,0,66], [0xed,0xa0,0x80]]) {
  await assert.rejects(readDraftFile(file(Uint8Array.from(bytes))), { code:"encoding" });
}
bad("encoding", "\ud800");
bad("encoding", "text\x1b");
for (const s of ["", "  \t\n", "\ufeff\n", "# Only a title\n", header("title: Only metadata", "\n")]) bad("empty", s);
for (const s of [
  "---\ntitle: Missing close\nBody", header("  title: Indented"), header("title: Bad\nBroken field"),
  header('{"id": 7, "preview_token":"secret"}'), header("- status: live"), header('"title": Broken'),
  header("title: A\nTitle: B"), header("lang: de\nlanguage: en"), header("summary: A\ndescription: B"),
  header('title: "not closed'), header("title: 'not closed"), header('title: "ok" extra'),
  header("tags: [a, , b]"), header("tags: [missing end"), header('tags: ["unclosed]'),
  header("tags: [a,]"), header("tags:\n - good\n - [nested]"), header("tags: [1, {x: 2}]"),
  header("chapter: {number: 1}"), header("summary: |\n  multi"), header("title: !!js/function")
]) bad("metadata", s);
// Downloads are portable, language-specific Markdown. No private fields leak
// through serializing the whole record, even if a future caller passes more.
{
  const sample = { title: "Test \"Bahn\" & Rock'n'Roll", language: "en", slug: "hello-world",
    body: "## Station\n\n    indented\n\n**two**  \nlines\n", tags: ["day", "nice trip"],
    summary: "Sound of the S-Bahn", preview_token: "do-not-export", status: "published", id: 33 };
  const original = draftCopy(sample);
  assert.equal(original.name, "blog-hello-world.en.md");
  assert.doesNotMatch(original.text, /do-not-export|published|preview_token|status:|id: /);
  const parsed = parseDraft(original.text);
  for (const k of ["title", "language", "slug", "summary", "tags", "body"]) assert.deepEqual(parsed[k], sample[k]);
  const chapter = draftCopy({ ...sample, kind: "story", series: "night-shift", chapter: 8 });
  assert.equal(chapter.name, "chapter-hello-world.en.md");
  assert.equal(parseDraft(chapter.text).series, "night-shift");
  assert.equal(parseDraft(chapter.text).chapter, 8);
  assert.equal(parseDraft(chapter.text).summary, "");
  const short = draftCopy({ ...sample, language: "de", slug: "/secret.txt", kind: "short", title: "First\nstatus: live" });
  assert.equal(short.name, "short.de.md");
  assert.doesNotMatch(short.text, /secret.txt|\nstatus:/);
  assert.equal(parseDraft(short.text).kind, "short");
  for (const note of ["# Same title", "\n# Same title\nWords\n", "# Inside\nOther text"]) {
    const saved = draftCopy({ ...sample, body: note, title: "Same title" });
    assert.equal(parseDraft(saved.text).body, note);
  }
}
console.log("draft-file-test ok");

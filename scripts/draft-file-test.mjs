// Standalone, in-memory tests. No editor, account or network required.
import { compareLines, paired, revisionPatch } from "../public/design/draft-review.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { draftCopy, parseDraft, readDraftFile } from "../public/design/draft-file.js";

const max = 600 * 1024;
const file = (data, name = "draft.md") => new File([data], name, { type: "application/octet-stream" });
const header = (fields, body = "Body") => "---\n" + fields + "\n---\n" + body;
const bad = (code, text) => assert.throws(() => parseDraft(text, "note.md"), { code });
const empty = { title:"", titleSource:"file", body:"Body", summary:"", tags:[], slug:"", language:"", series:"", chapter:null, kind:"", ignored:[] };
assert.deepEqual(parseDraft("Body"), empty);

// Line endings, indentation, intentional hard breaks and emoji survive selection.
const body = "\r\n\tCode 🐈\r\nZug  \r\n\r\n## Abschnitt\r\n---\r\n";
const note = "\ufeff---\r\n# a comment\r\ntitle: Nachtzug 🚆\r\nlang: DE\r\n---\r\n" + body;
for (const ext of ["md", "MARKDOWN", "MdOwN", "txt"]) {
  const name = "My note.en." + ext;
  assert.deepEqual(await readDraftFile(file(note, name)), { ...empty, title:"Nachtzug 🚆", titleSource:"metadata", language:"de", body });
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
  "## A section\nBody", "# **Styled** heading\nBody",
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
  titleSource:"metadata",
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

// Obsidian note cleanup runs in the file reader, including on re-upload.
// Title provenance lets the editor distinguish a fallback from a deliberate rename.
{
  const text = [
    "%%open task: an unpublished paragraph%%",
    "# [[Vault/Names/Hello.md#Salutation|Hello]]",
    "Meet [[Notes/May%20day.md#Section]].  ",
    "%%draft paragraph", "still private%%",
    "Try [[Folder\\Lesson.markdown|this one]] and [[Topic\\|a table label]].",
    "![[Attachments/Unpublished.png|350]]",
    "Next: [[#Heading]] and [[folder/Title#^block]].",
    "Before  %%secret%%  after.  "
  ].join("\r\n");
  const expected = [
    "", "Meet May day.  ", "", "", "Try this one and a table label.", "",
    "Next: Heading and Title.", "Before    after.  "
  ].join("\r\n");
  for (const ext of ["md", "MARKDOWN", "MdOwN"]) {
    const result = await readDraftFile(file(text, "Archive.de." + ext));
    assert.equal(result.title, "Hello");
    assert.equal(result.titleSource, "heading");
    assert.equal(result.body, expected);
    assert.deepEqual(result.cleanup, { comments:3, links:6, embeds:1 });
    assert.doesNotMatch(JSON.stringify(result), /secret|Attachments|Vault|Unpublished|private/);
  }
  assert.equal(parseDraft("# [[Obsidian link]]\nBody", "My Note.md").title, "Obsidian link");
  assert.equal(parseDraft("Words", "Obsidian.en.md").titleSource, "file");
  assert.equal(parseDraft("Simple text", "note.md").cleanup, undefined);
  const plain = "Keep %%literal%% and [[text]] here.";
  assert.equal(parseDraft(plain, "original.TXT").body, plain);
  assert.equal(parseDraft("%%private%%\r\nBody", "tmp.md").body, "\r\nBody");
  for (const note of ["Body %%pending", "A %%first%% B %%unclosed", "%%secret\nmore", "Body %%%"]) {
    bad("comment", note);
  }
  bad("empty", "%%private%%\n![[a.png]]");
  await assert.rejects(readDraftFile(file("Body %%unfinished")), { code:"comment" });
}

{
  const details = [
    "title: [[Vault/Book\\|The Book]]",
    'summary: "An %%internal%% [[Characters/Guide|introduction]]"',
    'tags: ["[[Topics/Books.md]]", "%%hidden%%", "notes", "![[Drawing.png]]"]',
    "aliases:", "  - [[secret/from another folder]]",
    "date created: secret", "obsidian:", "  vault: secret", "status: public", "preview_token: secret"
  ].join("\n");
  const result = parseDraft(header(details, "# The Book\nA page."), "new.md");
  assert.equal(result.titleSource, "metadata");
  assert.equal(result.title, "The Book");
  assert.equal(result.body, "A page.");
  assert.equal(result.summary, "An  introduction");
  assert.deepEqual(result.tags, ["Books","notes"]);
  assert.deepEqual(result.cleanup, { comments:2, links:3, embeds:1 });
  assert.deepEqual(result.ignored, ["aliases","date created","obsidian","status","preview_token"]);
  assert.doesNotMatch(JSON.stringify(result), /Vault|Topics|internal|Characters|secret|hidden|Drawing/);
  assert.equal(parseDraft(header("title: %%secret%%", "# Next best\nText")).titleSource, "heading");
  assert.equal(parseDraft(header("title: Title", "# Title\nText")).titleSource, "metadata");
  assert.deepEqual(parseDraft(header("tags:\n  - [[notes/tag]]\n  - %%private%%")).tags, ["tag"]);
  const labeled = parseDraft(header("series: [[private/Series|Our Book]]\ndescription: [[private/text|One]] of three."));
  assert.equal(labeled.series, "Our Book");
  assert.equal(labeled.summary, "One of three.");
  bad("comment", header('summary: "a %%comment"'));
  bad("comment", header('tags: [read, "%%private"]'));
  const saved = draftCopy({ title: "Record", body: "# [[Vault/Record]]\n%%secret%%Public ![[file]]", language:"en" });
  const clean = parseDraft(saved.text, saved.name);
  assert.equal(clean.body, "# Record\nPublic ");
  assert.equal(clean.titleSource, "metadata");
  assert.deepEqual(clean.cleanup, { comments:1, links:1, embeds:1 });
}

{
  const web = "[Read](https://site.test/Notes/Example.md#name)  ![pic](https://site.test/pic.png) [Home](/en) [Up](#top)";
  const links = [
    "A [visible label](Folder/secret.md) and [another](<../secret note (copy).md#link> \"private\").",
    "[Here](obsidian://open?vault=secret&file=record) and [there](file:///Users/secret/record.txt)",
    "Skip ![hidden](file:///Users/secret/photo.png) and ![[secret.pdf#page=5]]",
    "Go [east](secret%2Fnote%2Emd) or [west](C:\\secret\\west.md)",
    "[[secret/docs/Book.mdown]] and [secret/Book.md](secret/Book.md)",
    "A <file:///Users/secret/Notes and records.pdf> and obsidian://open?vault=secret.",
    "[id]: ../secret.md", "[web]: https://site.test/article.md", web
  ].join("\n");
  const result = parseDraft(links);
  assert.equal(result.body, [
    "A visible label and another.", "Here and there", "Skip  and ", "Go east or west", "Book and Book",
    "A  and .", "", "[web]: https://site.test/article.md", web
  ].join("\n"));
  assert.deepEqual(result.cleanup, { comments:0, links:11, embeds:2 });
  assert.doesNotMatch(result.body, /secret|obsidian:|file:|private/);
  assert.equal(parseDraft(web).body, web);
  const navigation = "[Up](../about) [More](./writing) ![Cover](/content-assets/cover.jpg)";
  assert.equal(parseDraft(navigation).body, navigation);
  assert.equal(parseDraft("See ![Image](Attachments/secret.png) here").body, "See  here");
  assert.equal(parseDraft("See 'file:///Users/Private Folder/secret.md' here").body, "See  here");
  assert.equal(parseDraft("[[Folder%2FSecret%2F50% Note.md]]").body, "50% Note");
  assert.equal(parseDraft("[[Folder/Secret|[Visible](https://site.test)]]").body, "Visible");
  assert.equal(parseDraft("[See [this](Private/A.md)](https://site.test)").body, "[See this](https://site.test)");
  assert.equal(parseDraft("[See [this](Private/A.md)](Private/B.md)").body, "See this");
}

{
  const code = [
    "Literal \x60%%not a comment%% [[illustration]]\x60 and \x60\x60\x60a \x60 [[literal]]\x60\x60\x60",
    "\x60two lines", "[[not a link]] %%example%%\x60",
    "\x60\x60\x60\x60md", "%%open", "\x60\x60\x60", "![[image.png]]", "\x60\x60\x60\x60",
    "  ~~~", "[Foo](folder/demo.md) file:///a.md", "  ~~~",
    "> \x60\x60\x60", "> %%demo%%", "> \x60\x60\x60"
  ].join("\r\n");
  const clean = parseDraft(code + "\r\n%%private%%Done.");
  assert.equal(clean.body, code + "\r\nDone.");
  assert.deepEqual(clean.cleanup, { comments:1, links:0, embeds:0 });
  assert.equal(parseDraft("Missing \x60end %%private%% here").body, "Missing \x60end  here");
  assert.equal(parseDraft("A [\x60literal\x60](folder/file.md)").body, "A \x60literal\x60");
  assert.equal(parseDraft("~~~\n%%sample%% never closes").cleanup, undefined);
  const nested = "- \x60\x60\x60md\n  %%example%%\n  \x60\x60\x60\n";
  assert.equal(parseDraft(nested + "%%secret%%after").body, nested + "after");
}

// Large malformed notes are common when importing interrupted exports.
// Exercise the full byte limit without imposing timing assumptions on CI.
{
  const notes = "[[notes/A.md]]".repeat(35000);
  assert.equal(parseDraft(notes).body, "A".repeat(35000));
  const open = "[x](".repeat(max / 4);
  assert.equal(parseDraft(open).body, open);
  const unbalanced = "[[".repeat((max - 2) / 2) + "%%";
  bad("comment", unbalanced);
  const redacted = "A" + "%".repeat(max - 4);
  assert.equal(parseDraft(redacted).body, "A");
  const ticks = Array.from({length:1050}, (_, i) => "x" + "\x60".repeat(i + 1)).join("");
  assert.equal(parseDraft(ticks + "%%hidden%%").body, ticks);
}
console.log("draft-file-test ok");

// File comparison is local, with sparse anchors and explicit choices for
// metadata, languages and translations. The API version is supplied by the
// host editor independently of any front matter.
{
  const note = parseDraft("---\nstatus: live\nslug: different\nchapter: 37\ntitle: New\ntags: [new]\nsummary: Replacement\n---\nNext", "note.en.md");
  const row = {slug:"same", title_de:"Alt", title_en:"Old", body_en:"Previous", body_de:"Vorher", summary_en:"Keep", summary_de:"Bleibt", tags:["old"]};
  assert.equal(paired(row), false);
  assert.deepEqual(revisionPatch(row, note, { language:"en", mirror:true }), { body_en:"Next" });
  assert.deepEqual(revisionPatch(row, note, { language:"de", title:true, tags:true, summary:true }),
    { title_de:"New", body_de:"Next", tags:["new"], summary_de:"Replacement" });
  const twin = {title_de:"Old", title_en:"Old", body_de:"Previous", body_en:"Previous", tags:'["new"]'};
  assert.equal(paired(twin), true);
  assert.deepEqual(revisionPatch(twin, note, { language:"en", title:true, tags:true, mirror:true, summary:true }),
    { title_de:"New", title_en:"New", body_de:"Next", body_en:"Next" });
  assert.deepEqual(revisionPatch({...row, body_en:"Next"}, note, {language:"en"}), {});
  assert.deepEqual(compareLines("one\r\ntwo\r\n", "one\ntwo\n"), []);
  assert.deepEqual(compareLines("A\nB\nC\nD\nE", "A\nC\nZ\nD\nE"), [
    {line:2, removed:["B"], added:[]}, {line:3, removed:[], added:["Z"]}
  ]);
  assert.deepEqual(compareLines("", "Hello"), [{line:1, removed:[], added:["Hello"]}]);
  assert.deepEqual(compareLines("x\n".repeat(74999)+"a", "x\n".repeat(74999)+"b"),
    [{line:75000, removed:["a"], added:["b"]}]);
  // Applying each displayed change must reconstruct any target, regardless
  // of duplicate lines, inserted runs and moved paragraphs.
  let seed = 937;
  const rand = () => (seed = seed * 16807 % 2147483647);
  const sample = () => Array.from({length:rand()%30+1}, () => "abcdefg1234567890"[rand()%17]).join("\n");
  for (let i=0;i<500;i++) {
    const start = sample(), end = sample(), rebuilt = start.split("\n");
    for (const {line, removed, added} of compareLines(start,end)) {
      assert.deepEqual(rebuilt.splice(line-1,removed.length,...added), removed);
    }
    assert.equal(rebuilt.join("\n"),end);
  }
  console.log("draft revisions: exact diffs, full-length chapters, separate translations, opt-in metadata");
}

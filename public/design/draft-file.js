// Read one local note. Return text and suggestions only. File metadata never
// names a record to update, sets a publication state or triggers any requests.
const LIMIT = 600 * 1024;
const EXT = /\.(?:md|markdown|mdown|txt)$/i;
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff]/u;
const KEYS = new Set(["keep_heading", "title", "summary", "slug", "tags", "language", "series", "chapter", "kind"]);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

export async function readDraftFile(file) {
  if (typeof file?.name !== "string" || !EXT.test(file.name)) fail("extension");
  if (file.size > LIMIT) fail("size");
  let bytes, text;
  try { bytes = await file.arrayBuffer(); } catch { fail("encoding"); }
  if (bytes.byteLength > LIMIT) fail("size");
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { fail("encoding"); }
  return parseDraft(text, file.name);
}

// Offsets let us remove only the header and title line, without rewriting the
// rest of the author's file (including CRLF, indentation and hard line breaks).
function* lines(text) {
  const re = /([^\r\n]*)(?:\r\n?|\n|$)/g;
  let m;
  while ((m = re.exec(text)) && m[0]) yield { line: m[1], start: m.index, end: re.lastIndex };
}

// A single line of plain or quoted text. In a tag list split only unquoted
// commas. No YAML aliases, typed values, nested objects or multiline strings.
function values(raw, list = false) {
  let s = raw.trim();
  if (list && s.startsWith("[")) {
    if (!s.endsWith("]")) fail("metadata");
    s = s.slice(1, -1).trim();
  }
  if (!s) return [];
  const result = [];
  let i = 0;
  while (i < s.length) {
    while (s[i] === " " || s[i] === "\t") i++;
    const first = s[i];
    let value = "";
    if (first === "'" || first === '"') {
      i++;
      let closed = false;
      while (i < s.length) {
        const c = s[i++];
        if (c === first) {
          if (c === "'" && s[i] === "'") i++;
          else { closed = true; break; }
        } else if (first === '"' && c === "\\") {
          if (s[i] !== '"' && s[i] !== "\\") fail("metadata");
          value += s[i++];
          continue;
        }
        value += c;
      }
      if (!closed) fail("metadata");
      while (s[i] === " " || s[i] === "\t") i++;
    } else {
      if (/^[\[\]{}!&*|>]/.test(first)) fail("metadata");
      const start = i;
      while (i < s.length && (!list || s[i] !== ",")) i++;
      value = s.slice(start, i);
      if (list && /[\[\]{}]/.test(value)) fail("metadata");
    }
    value = value.trim();
    if (list && !value) fail("metadata");
    result.push(value);
    if (i === s.length) break;
    if (!list || s[i++] !== "," || i === s.length) fail("metadata");
  }
  return result;
}

function readHeader(text, draft) {
  if (!/^---[ \t]*(?:\r\n?|\n)/.test(text)) return text;
  const seen = new Set(), ignored = new Set();
  let field = "", skip = false, blockTags = false;
  for (const { line, start, end } of lines(text)) {
    if (!start) continue;
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) {
      if (!field) return text;
      draft.ignored = [...ignored];
      return text.slice(end);
    }
    if (/^[ \t]*(?:#|$)/.test(line)) continue;
    const pair = /^([\p{L}_][\p{L}\p{N}_.-]*):[ \t]*([^\r\n]*)$/u.exec(line);
    if (!pair || (!field && /^(?:https?|ftp):\/\//i.test(line))) {
      // A horizontal rule followed by ordinary Markdown is part of the note.
      if (!field) {
        // A malformed or indented field must not turn a private header into text.
        if (!pair && /^[ \t]*(?:\{[^:]*|(?:-[ \t]+)?["']?[\p{L}_][\p{L}\p{N}_.-]*["']?[ \t]*):/u.test(line)) {
          fail("metadata");
        }
        return text;
      }
      if (skip && /^(?:[ \t]|-[ \t])/.test(line)) continue;
      const item = blockTags && /^[ \t]*-[ \t]+([^\r\n]+)$/.exec(line);
      if (!item) fail("metadata");
      const [tag] = values(item[1]);
      if (!tag) fail("metadata");
      draft.tags.push(tag);
      continue;
    }

    const [, name, raw] = pair;
    const key = name.toLowerCase();
    field = key === "lang" ? "language" : key === "description" ? "summary" : key;
    skip = !KEYS.has(field);
    blockTags = false;
    if (skip) { ignored.add(name); continue; }
    if (seen.has(field)) fail("metadata");
    seen.add(field);
    if (field === "tags") {
      blockTags = !raw.trim();
      draft.tags = values(raw, true);
      continue;
    }
    const [value] = values(raw);
    if (!value) continue;
    const lower = value.toLowerCase();
    if (field === "keep_heading") {
      if (lower === "true") draft.keepHeading = true;
      else if (lower !== "false") ignored.add(name);
    } else if (field === "chapter") {
      if (/^\d+$/.test(value) && +value >= 1 && +value <= 999) draft.chapter = +value;
      else ignored.add(name);
    } else if (field === "language" || field === "kind") {
      const allowed = field === "language" ? ["de", "en"] : ["short", "story"];
      if (allowed.includes(lower)) draft[field] = lower;
      else ignored.add(name);
    } else if (field === "series" && (value.length > 80 || /[\\/<>\t]|^\.{1,2}$|^[a-z][a-z0-9+.-]*:\S/i.test(value))) {
      ignored.add(name);
    } else if (field === "slug" && !SLUG.test(value)) {
      ignored.add(name);
    } else draft[field] = value;
  }
  if (field) fail("metadata");
  return text;
}

export function parseDraft(text, filename = "") {
  if (typeof filename !== "string" || (filename && !EXT.test(filename))) fail("extension");
  if (typeof text !== "string") fail("encoding");
  if (text.length > LIMIT || new TextEncoder().encode(text).byteLength > LIMIT) fail("size");
  if (CONTROL.test(text)) fail("encoding");
  const draft = { title: "", body: "", summary: "", tags: [], slug: "", language: "",
    series: "", chapter: null, kind: "", ignored: [] };
  let body = readHeader(text.replace(/^\ufeff/, ""), draft);
  const keepHeading = draft.keepHeading;
  delete draft.keepHeading;
  for (const { line, start, end } of lines(body)) {
    if (keepHeading) break;
    if (!line.trim()) continue;
    const h1 = /^ {0,3}#[ \t]+([^\r\n]+)$/.exec(line);
    const heading = h1?.[1].trim().replace(/[ \t]#+$/, "").trimEnd();
    if (heading && !/^[#]+$|[\x60*_[\]\\<>]|~~/.test(heading) && (!draft.title || draft.title === heading)) {
      draft.title = heading;
      body = body.slice(0, start) + body.slice(end);
    }
    break;
  }
  if (!body.trim()) fail("empty");
  draft.body = body;
  let name = filename.split(/[\\/]/).pop().replace(EXT, "").trim();
  const suffix = /[._-](de|en)$/i.exec(name);
  if (suffix) {
    if (!draft.language) draft.language = suffix[1].toLowerCase();
    name = name.slice(0, suffix.index);
  }
  if (!draft.title) draft.title = name.replace(/[ _-]+/g, " ").trim();
  return draft;
}

// Save exactly one editor language. Never serialize the editor's record,
// preview token, local path, publication settings or authenticated images.
export function draftCopy({ title, slug, language, summary, tags, kind, series, chapter, body }) {
  const languageCode = language === "en" ? "en" : "de";
  const type = kind === "story" ? "chapter" : kind === "short" ? "short" : "blog";
  const path = SLUG.test(slug || "") ? slug : "";
  const line = s => String(s ?? "").replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();
  const header = ["---"];
  for (const [k,v] of Object.entries({
    title, language: languageCode, slug: path, summary: type === "blog" ? summary : "",
    kind: type === "blog" ? "" : kind, series: type === "chapter" ? series : ""
  })) {
    if (line(v)) header.push(k + ": " + JSON.stringify(line(v)));
  }
  if (type === "chapter" && Number.isInteger(chapter) && chapter > 0) header.push("chapter: " + chapter);
  const words = (tags || []).map(line).filter(Boolean);
  if (words.length) header.push("tags: " + JSON.stringify(words));
  // An intentional first heading may match the title, or be the only line.
  if (/^\s*#[ \t]/.test(body)) header.push("keep_heading: true");
  header.push("---", body);
  return { name: type + (path ? "-" + path : "") + "." + languageCode + ".md", text: header.join("\n") };
}

// Bind before the tap. Safari may discard the download gesture after an await.
export function bindDraftCopy(button, read) {
  button.onclick = () => {
    const file = draftCopy(read());
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([file.text], {type: "text/markdown;charset=utf-8"}));
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  };
  button.hidden = false;
}

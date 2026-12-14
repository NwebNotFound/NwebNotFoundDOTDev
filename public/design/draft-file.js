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
  // Obsidian allows a note link as a property. Treat it as text only.
  if ((!list && /^!?\[(?:[^\]]*\]\(|\[[^\[\]]*\]\])/.test(s)) || /^!?\[\[[^\[\]]*\]\]$/.test(s)) return [s];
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

function readHeader(text, draft, clean) {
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
    const pair = /^([\p{L}_][\p{L}\p{N}_. -]*):[ \t]*([^\r\n]*)$/u.exec(line);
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
    const [input] = values(raw);
    if (field === "series" && /^(?:obsidian|file):/i.test(input)) { ignored.add(name); continue; }
    const value = input && ["title","summary","series"].includes(field) ? clean(input).trim() : input;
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

// A matching run of backticks can span adjacent lines, but never a blank
// line or a fence. Index runs once so many unmatched openers stay linear.
const FENCE = /^ {0,3}(?:>[ \t]?)*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)?(\x60{3,}|~{3,})([^\r\n]*)$/;
function inlineEnds(text) {
  if (!text.includes("\x60")) return null;
  const ends = new Uint32Array(text.length), previous = new Map();
  for (const { line, start } of lines(text)) {
    if (!line.trim()) { previous.clear(); continue; }
    const fence = FENCE.exec(line);
    if (fence && (fence[1][0] === "~" || !fence[2].includes("\x60"))) { previous.clear(); continue; }
    for (const m of line.matchAll(/\x60+/g)) {
      const n = m[0].length, at = start + m.index;
      if (previous.has(n)) ends[previous.get(n)] = at + n;
      previous.set(n, at);
    }
  }
  return ends;
}

function decoded(s) {
  try { return decodeURIComponent(s); }
  catch { return s.replace(/%(?:2f|5c|2e|23|3a|3f)/gi, code => decodeURIComponent(code)); }
}
function localTarget(raw, image = false) {
  const target = decoded(raw.trim().replace(/^</, ""));
  if (/^(?:https?:|mailto:|tel:|data:|\/\/)/i.test(target)) return false;
  return (image && /^[^/#]/.test(target))
    || /^(?:obsidian:|file:|[a-z]:[\\/]|\\\\|~[\\/]|\/(?:Users|home)\/)/i.test(target)
    || /\.(?:md|mdown|markdown)(?:[?#>\s]|$)/i.test(target);
}
function basename(raw) {
  const name = decoded(raw.trim());
  if (CONTROL.test(name) || /^(?:obsidian|file):/i.test(name)) return "";
  const visible = name.startsWith("#") ? name.slice(1) : name.split(/[?#]/, 1)[0].split(/[\\/]/).pop();
  return visible.startsWith("^") ? "" : visible.replace(EXT, "").trim();
}

function cleanLinks(text, tally) {
  text = text.replace(/(!?)\[\[((?:[^\[\]\r\n]|\[[^\[\]\r\n]*\])*)\]\]/g, (_, embed, target) => {
    if (embed) { tally.embeds++; return ""; }
    tally.links++;
    const split = target.indexOf("|"), alias = split < 0 ? "" : target.slice(split + 1).trim();
    if (alias) {
      const label = /^\[([^\[\]]+)\]\(.*\)$/.exec(alias)?.[1] || alias;
      return /[\\/]/.test(decoded(label)) || localTarget(label) ? basename(label) : label;
    }
    return basename(split < 0 ? target : target.slice(0, split));
  });
  // Reference destinations have no display text of their own.
  text = text.replace(/^ {0,3}\[[^\]\r\n]+\]:[ \t]*([^\r\n]*)/gm, (line, target) => {
    if (!localTarget(target)) return line;
    tally.links++;
    return "";
  });

  if (text.includes("](")) {
    // Match balanced destinations, including Obsidian's "(copy)" filenames.
    // Avoid repeatedly searching for a closing bracket in a malformed note.
    const close = new Uint32Array(text.length), squares = [], parens = [];
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "\\" && /[()[\]\\]/.test(text[i + 1])) { i++; continue; }
      if (text[i] === "[") squares.push(i);
      if (text[i] === "]" && squares.length) close[squares.pop()] = i;
      if (text[i] === "(") parens.push(i);
      if (text[i] === ")" && parens.length) close[parens.pop()] = i;
    }
    const chunks = [];
    let last = 0;
    for (let i = 0; i < text.length; i++) {
      // Process nested labels too, but never reinterpret a web destination.
      if (text[i] === "]" && close[i]) {
        chunks.push(text.slice(last, i));
        last = close[i] + 1;
        i = last - 1;
        continue;
      }
      if (text[i] === "(" && text[i-1] === "]" && close[i]) { i = close[i]; continue; }
      if (text[i] !== "[" || !close[i]) continue;
      const open = close[i] + 1;
      if (text[open] !== "(" || !close[open]) continue;
      const end = close[open], image = text[i - 1] === "!";
      if (!localTarget(text.slice(open + 1, end), image)) continue;
      chunks.push(text.slice(last, image ? i - 1 : i));
      if (image) tally.embeds++;
      else {
        tally.links++;
        const inner = text.indexOf("[", i + 1);
        if (inner !== -1 && inner < close[i]) {
          close[close[i]] = end;
          last = i + 1;
          continue;
        }
        const label = text.slice(i + 1, open - 1);
        chunks.push(localTarget(label) ? basename(label) : label);
      }
      last = end + 1;
      i = end;
    }
    text = chunks.join("") + text.slice(last);
  }

  // Autolinks and pasted vault URLs can contain the vault name and a full
  // local path. Leave actual web URLs (including links to .md files) intact.
  return text.replace(/https?:\/\/[^\s<>\x00]+|<(?:obsidian|file):[^<>\r\n\x00]+>|(["'])(?:obsidian|file):[^\r\n\x00]*?\1|\b(?:obsidian|file):[^\s<>"'\x00]+/gi, token => {
    if (/^https?:/i.test(token)) return token;
    tally.links++;
    let end = token.length;
    while (end && ".,;:!?)]".includes(token[end-1])) end--;
    return token.slice(end);
  });
}

// Code is literal. Mask it with markers that cannot occur in accepted text,
// remove private comments locally, then simplify links in the remaining prose.
function cleanNote(text, tally) {
  if (!text || !/%%|\[\[|\]\(|\]:|\b(?:obsidian|file):/i.test(text)) return text;
  const ticks = inlineEnds(text), chunks = [], literals = [];
  let last = 0, fence = "", opening = 0;
  function keep(start, end) {
    chunks.push(text.slice(last, start), "\0" + literals.length + "\0");
    literals.push(text.slice(start, end));
    last = end;
  }
  for (const { line, start, end } of lines(text)) {
    if (end <= last) continue;
    const mark = start >= last && FENCE.exec(line);
    if (fence) {
      if (mark && mark[1].startsWith(fence) && !mark[2].trim()) {
        keep(opening, start + line.length);
        fence = "";
      }
      continue;
    }
    if (mark && (mark[1][0] === "~" || !mark[2].includes("\x60"))) {
      fence = mark[1];
      opening = start;
      continue;
    }
    for (let i = Math.max(start, last); i < end; i++) {
      if (ticks?.[i]) {
        let j = i;
        while (text[j - 1] === "\\") j--;
        if ((i - j) % 2 === 0) { keep(i, ticks[i]); i = last - 1; }
      } else if (text[i] === "%" && text[i + 1] === "%") {
        const close = text.indexOf("%%", i + 2);
        if (close < 0) fail("comment");
        chunks.push(text.slice(last, i), text.slice(i + 2, close).replace(/[^\r\n]+/g, ""));
        tally.comments++;
        last = close + 2;
        i = last - 1;
      }
    }
  }
  if (fence) keep(opening, text.length);
  chunks.push(text.slice(last));
  return cleanLinks(chunks.join(""), tally).replace(/\x00(\d+)\x00/g, (_, n) => literals[n]);
}

export function parseDraft(text, filename = "") {
  if (typeof filename !== "string" || (filename && !EXT.test(filename))) fail("extension");
  if (typeof text !== "string") fail("encoding");
  if (text.length > LIMIT || new TextEncoder().encode(text).byteLength > LIMIT) fail("size");
  if (CONTROL.test(text)) fail("encoding");
  const draft = { title: "", body: "", summary: "", tags: [], slug: "", language: "",
    series: "", chapter: null, kind: "", ignored: [] };
  const cleanup = { comments: 0, links: 0, embeds: 0 };
  const clean = /\.txt$/i.test(filename) ? s => s : s => cleanNote(s, cleanup);
  let body = clean(readHeader(text.replace(/^\ufeff/, ""), draft, clean));
  const keepHeading = draft.keepHeading;
  delete draft.keepHeading;
  draft.tags = draft.tags.map(tag => clean(tag).trim()).filter(Boolean);
  draft.titleSource = draft.title ? "metadata" : "file";
  for (const { line, start, end } of lines(body)) {
    if (keepHeading) break;
    if (!line.trim()) continue;
    const h1 = /^ {0,3}#[ \t]+([^\r\n]+)$/.exec(line);
    const heading = h1?.[1].trim().replace(/[ \t]#+$/, "").trimEnd();
    if (heading && !/^[#]+$|[\x60*_[\]\\<>]|~~/.test(heading) && (!draft.title || draft.title === heading)) {
      if (!draft.title) draft.titleSource = "heading";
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
  if (!draft.title) draft.title = clean(name).replace(/[ _-]+/g, " ").trim();
  if (cleanup.comments || cleanup.links || cleanup.embeds) draft.cleanup = cleanup;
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

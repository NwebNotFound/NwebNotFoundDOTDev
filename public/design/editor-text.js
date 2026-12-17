// Pure text logic of the editor window (public/design/nwebos-editor.js, docs/editor.md "Paste and shortcuts").
// No DOM, no state: every function takes the textarea's value and selection and answers with an `edit`
//   { from, to, text, sel: [start, end] }
// meaning "replace value[from, to) with text, then select sel (offsets in the NEW value)", or with null when it
// has nothing to do (the key then keeps its native job). The editor applies an edit with one insertText call, so
// one Ctrl+Z undoes it. htmlToMarkdown takes any DOM-like node (the editor passes an inert DOMParser body, the
// unit test a tiny stand-in), so this file also runs in Node.
//
// Everything produced is syntax src/markdown.js renders: no ~~strike~~, tables, task lists or raw HTML.

export const applyEdit = (value, edit) => value.slice(0, edit.from) + edit.text + value.slice(edit.to);

/** Narrow an edit to what really changes (common head and tail dropped), never splitting a surrogate pair. */
export function shrinkEdit(value, edit) {
  const old = value.slice(edit.from, edit.to), neu = edit.text;
  let head = 0, tail = 0;
  const max = Math.min(old.length, neu.length);
  while (head < max && old[head] === neu[head]) head++;
  if (head && /[\ud800-\udbff]/.test(old[head - 1])) head--;
  while (tail < max - head && old[old.length - 1 - tail] === neu[neu.length - 1 - tail]) tail++;
  if (tail && /[\udc00-\udfff]/.test(old[old.length - tail])) tail--;
  return { from: edit.from + head, to: edit.to - tail, text: neu.slice(head, neu.length - tail), sel: edit.sel };
}

const isLetter = (ch) => !!ch && /[\p{L}\p{N}]/u.test(ch);
const MARK = /[*_`]/;
const lineStart = (v, i) => v.lastIndexOf("\n", i - 1) + 1;
const lineEnd = (v, i) => { const n = v.indexOf("\n", i); return n < 0 ? v.length : n; };

function wordAt(v, pos) {
  let a = pos, b = pos;
  while (a > 0 && isLetter(v[a - 1])) a--;
  while (b < v.length && isLetter(v[b])) b++;
  return a === b ? null : [a, b];
}

/* ---- inline styles: bold, italic, code --------------------------------------------------------------------- */

const count = (s, c) => { let n = 0; for (const x of s) if (x === c) n++; return n; };

// Which marker character ("*" or "_" or "`") already makes the text bold/italic/code, given the marker characters
// directly in front of (L) and behind (R) it. Bold needs two, italic an odd number (three stars are both).
function presence(style, L, R) {
  const chars = style === "code" ? ["`"] : ["*", "_"];
  for (const c of chars) {
    const n = Math.min(count(L, c), count(R, c));
    if (style === "bold" ? n >= 2 : style === "italic" ? n % 2 === 1 : n >= 1) return c;
  }
  return null;
}
const takes = (style) => (style === "bold" ? 2 : 1);

// Remove k markers c from L (the outermost, leftmost ones) and from R (rightmost ones).
function peel(L, R, c, k) {
  let l = L.split(""), r = R.split("");
  for (let n = 0, i = 0; n < k && i < l.length; i++) if (l[i] === c) { l.splice(i, 1); i--; n++; }
  for (let n = 0, i = r.length - 1; n < k && i >= 0; i--) if (r[i] === c) { r.splice(i, 1); n++; }
  return [l.join(""), r.join("")];
}

// The marker to add. A bold or italic next to the other kind uses the other character, so nesting renders:
// **_x_** and *__x__* work in the renderer, ***x*** does not.
function markerFor(style, L, R) {
  if (style === "code") return "`";
  const stars = /\*/.test(L + R), unders = /_/.test(L + R);
  const c = stars && !unders ? "_" : "*";
  return c.repeat(takes(style));
}

function codeWrap(inner) {
  let run = 0;
  for (const m of inner.matchAll(/`+/g)) run = Math.max(run, m[0].length);
  if (!run) return ["`", "`"];
  const t = "`".repeat(run + 1);
  return [t + " ", " " + t];
}

/**
 * Bold, italic or inline code on the selection, as a toggle.
 *  - a selection that is already styled, or sits inside the markers (or includes them), is unwrapped;
 *  - spaces at the ends of the selection stay outside the markers;
 *  - a selection over several lines styles each line's text (a paragraph break would end the style);
 *  - no selection: the word under the caret, else the markers around a selected placeholder.
 */
export function toggleInline(value, s, e, style, placeholder) {
  if (s === e) {
    const w = wordAt(value, s);
    if (!w) {
      const [open, close] = style === "code" ? codeWrap(placeholder) : [markerFor(style, "", ""), markerFor(style, "", "")];
      return { from: s, to: s, text: open + placeholder + close, sel: [s + open.length, s + open.length + placeholder.length] };
    }
    [s, e] = w;
  }
  if (value.slice(s, e).includes("\n")) return multiLine(value, s, e, style);
  while (s < e && /\s/.test(value[s])) s++;
  while (e > s && /\s/.test(value[e - 1])) e--;
  if (s >= e) return null;
  // A selection that includes the markers counts as being inside them.
  const inner0 = value.slice(s, e), ml = /^[*_`]*/.exec(inner0)[0].length, mr = /[*_`]*$/.exec(inner0)[0].length;
  if (ml + mr < inner0.length && balancedInside(inner0, ml, mr)) { s += ml; e -= mr; }
  let ls = s, re = e;
  while (ls > 0 && MARK.test(value[ls - 1])) ls--;
  while (re < value.length && MARK.test(value[re])) re++;
  const L = value.slice(ls, s), R = value.slice(e, re), inner = value.slice(s, e);
  // Markers glued to letters ("2*3*4", "snake_case") are literal characters, not a style.
  const has = style !== "code" && (isLetter(value[ls - 1]) || isLetter(value[re])) ? null : presence(style, L, R);
  if (has) {
    const [l2, r2] = peel(L, R, has, takes(style));
    return { from: ls, to: re, text: l2 + inner + r2, sel: [ls + l2.length, ls + l2.length + inner.length] };
  }
  // The renderer reads no italic with a * or _ inside, so there is nothing valid to write: leave the text alone.
  if (style === "italic" && /[*_]/.test(inner)) return null;
  const [open, close] = style === "code" ? codeWrap(inner) : [markerFor(style, L, R + inner), markerFor(style, L, R + inner)];
  return { from: s, to: e, text: open + inner + close, sel: [s + open.length, s + open.length + inner.length] };
}

// The markers at both ends of a selection only belong to one styled span when the text between them keeps its own
// markers in pairs: "**a** and **b**" has a closer after the first "a", so its outer pairs are two spans, not one.
function balancedInside(text, ml, mr) {
  const inner = text.slice(ml, text.length - mr);
  for (const c of new Set(text.slice(0, ml) + text.slice(text.length - mr))) {
    let depth = 0;
    for (const m of inner.matchAll(new RegExp("\\" + c + "+", "g"))) {
      const before = inner[m.index - 1], after = inner[m.index + m[0].length];
      const open = (!before || /\s/.test(before)) && after && !/\s/.test(after);
      const close = before && !/\s/.test(before) && (!after || /\s/.test(after));
      if (open) depth++; else if (close && --depth < 0) return false;
    }
    if (depth !== 0) return false;
  }
  return true;
}

const LEADING = /^(\s*(?:>\s?)*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?(?:#{1,6}[ \t]+)?)/;

function multiLine(value, s, e, style) {
  const parts = value.slice(s, e).split("\n");
  const rows = parts.map((line, i) => {
    const atStart = i > 0 || s === lineStart(value, s);
    const lead = atStart ? LEADING.exec(line)[1] : /^\s*/.exec(line)[0];
    const rest = line.slice(lead.length), text = rest.replace(/\s+$/, "");
    return { lead, text, tail: rest.slice(text.length) };
  });
  const lines = rows.filter((r) => r.text);
  if (!lines.length) return null;
  const peelLine = (r) => {
    const ml = /^[*_`]*/.exec(r.text)[0], mr = /[*_`]*$/.exec(r.text)[0];
    if (ml.length + mr.length >= r.text.length) return null;
    return { ml, mr, core: r.text.slice(ml.length, r.text.length - mr.length) };
  };
  const present = lines.map((r) => { const p = peelLine(r); return p && presence(style, p.ml, p.mr); });
  const all = present.every(Boolean);
  const out = rows.map((r) => {
    if (!r.text) return r.lead + r.text + r.tail;
    const p = peelLine(r);
    if (all) {
      const [l2, r2] = peel(p.ml, p.mr, presence(style, p.ml, p.mr), takes(style));
      return r.lead + l2 + p.core + r2 + r.tail;
    }
    if (p && presence(style, p.ml, p.mr)) return r.lead + r.text + r.tail;
    const [open, close] = style === "code" ? codeWrap(r.text) : [markerFor(style, "", ""), markerFor(style, "", "")];
    return r.lead + open + r.text + close + r.tail;
  });
  const text = out.join("\n");
  return { from: s, to: e, text, sel: [s, s + text.length] };
}

/* ---- link ---------------------------------------------------------------------------------------------------- */

// Characters of an address that Markdown would read as syntax (the renderer runs its emphasis rules over the whole
// line, href included) are written as %XX, which every browser treats as the same address.
const URL_ESC = /[ ()<>"\\*_`\[\]]/g;
const pct = (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0");
const URL_ONLY = /^(?:https?:\/\/[^\s<>"]+|mailto:[^\s<>"]+)$/i;

/** A clipboard text that is exactly one web or mail address, made safe for a Markdown link; else null. */
export function asUrl(text) {
  const t = String(text ?? "").trim();
  if (!t || t.length > 2000 || !URL_ONLY.test(t) || /[\u0000-\u001f\u007f-\u009f]/.test(t)) return null;
  return t.replace(URL_ESC, pct);
}

/** Ctrl+K: [text](https://) with the address selected. Without text: the word under the caret, else a placeholder. */
export function makeLink(value, s, e, placeholder) {
  if (s === e) {
    const w = wordAt(value, s);
    if (!w) {
      const text = `[${placeholder}](https://)`;
      return { from: s, to: s, text, sel: [s + 1, s + 1 + placeholder.length] };
    }
    [s, e] = w;
  }
  while (s < e && /\s/.test(value[s])) s++;
  while (e > s && /\s/.test(value[e - 1])) e--;
  if (s >= e) return null;
  const picked = value.slice(s, e).replace(/\s*\n\s*/g, " ").replace(/[\[\]]/g, (c) => (c === "[" ? "(" : ")"));
  const url = asUrl(picked);
  if (url) {
    const text = `[${placeholder}](${url})`;
    return { from: s, to: e, text, sel: [s + 1, s + 1 + placeholder.length] };
  }
  const text = `[${picked}](https://)`;
  return { from: s, to: e, text, sel: [s + text.length - 9, s + text.length - 1] };
}

/** Pasting one address over selected text makes the selection the link text. */
export function pasteUrlOverSelection(value, s, e, pasted) {
  const url = asUrl(pasted);
  if (!url || s === e) return null;
  while (s < e && /\s/.test(value[s])) s++;
  while (e > s && /\s/.test(value[e - 1])) e--;
  const picked = value.slice(s, e);
  if (s >= e || picked.includes("\n") || /[\[\]]/.test(picked) || asUrl(picked) || /\]\($/.test(value.slice(0, s))) return null;
  const text = `[${picked}](${url})`;
  return { from: s, to: e, text, sel: [s + text.length, s + text.length] };
}

/* ---- lines: headings, quote, lists --------------------------------------------------------------------------- */

const LINE = /^(\s*(?:>[ ]?)*)(?:([-*+])[ \t]+|(\d{1,9})([.)])[ \t]+)?(?:(#{1,6})[ \t]+)?([\s\S]*)$/;
function parseLine(line) {
  const m = LINE.exec(line);
  return { lead: m[1], bullet: m[2] || "", num: m[3] || "", delim: m[4] || "", hashes: m[5] || "", text: m[6] };
}
const indentOf = (lead) => lead.replace(/^((?:\s*)).*$/, "$1").replace(/>.*/, "").length;

function lineBlock(value, s, e) {
  const a = lineStart(value, s);
  const b = lineEnd(value, e > s && value[e - 1] === "\n" ? e - 1 : e);
  return { a, b, lines: value.slice(a, b).split("\n") };
}

// The prefix a kind puts on a blank line, with the placeholder after it.
const BLANK = { h2: "## ", h3: "### ", quote: "> ", ul: "- ", ol: "1. " };

/**
 * Headings (h2, h3, back to paragraph "p"), quote, bulleted (ul) and numbered (ol) lists on the selected lines.
 * The same kind on every line removes it, otherwise it is applied to every line.
 */
export function toggleLines(value, s, e, kind, placeholder) {
  const { a, b, lines } = lineBlock(value, s, e);
  const parsed = lines.map(parseLine);
  const live = parsed.filter((p) => p.text.trim() || p.bullet || p.num);
  if (!live.length) {
    if (kind === "p") return null;
    const lead = /^\s*/.exec(lines[0])[0];
    const text = lead + BLANK[kind] + placeholder;
    return { from: a, to: a + lines[0].length, text, sel: [a + lead.length + BLANK[kind].length, a + text.length] };
  }
  const level = kind === "h2" ? 2 : kind === "h3" ? 3 : 0;
  const rebuild = (p, marker, hashes, lead = p.lead) => lead + marker + (hashes ? hashes + " " : "") + p.text;
  const marker = (p) => (p.bullet ? p.bullet + " " : p.num ? p.num + p.delim + " " : "");
  let out;
  if (kind === "h2" || kind === "h3") {
    const same = live.every((p) => p.hashes.length === level && !p.bullet && !p.num);
    out = parsed.map((p) => (!p.text.trim() && !p.bullet && !p.num) ? null : rebuild(p, "", same ? "" : "#".repeat(level), same ? p.lead : p.lead.replace(/>[ ]?/g, (q) => q)));
  } else if (kind === "p") {
    out = parsed.map((p) => (p.hashes ? rebuild(p, marker(p), "") : null));
  } else if (kind === "quote") {
    const same = live.every((p) => p.lead.includes(">"));
    out = parsed.map((p, i) => {
      if (!lines[i].trim()) return null;
      if (same) return rebuild(p, marker(p), p.hashes, p.lead.replace(/>[ ]?/, ""));
      return p.lead.includes(">") ? null : "> " + lines[i];
    });
  } else {
    const wantNum = kind === "ol";
    const same = live.every((p) => wantNum ? !!p.num : !!p.bullet);
    const counters = new Map();
    out = parsed.map((p) => {
      if (!p.text.trim() && !p.bullet && !p.num) return null;
      const depth = indentOf(p.lead);
      if (same) return rebuild(p, "", p.hashes, p.lead.replace(/^\s+/, ""));
      for (const k of [...counters.keys()]) if (k > depth) counters.delete(k);
      let mark = "- ";
      if (wantNum) { const n = (counters.get(depth) || 0) + 1; counters.set(depth, n); mark = n + ". "; }
      return rebuild(p, mark, "");
    });
  }
  const texts = out.map((t, i) => (t == null ? lines[i] : t));
  const text = texts.join("\n");
  if (text === lines.join("\n")) return null;
  let sel;
  if (s === e) {
    const col = s - a, old = lines[0], neu = texts[0];
    const oldP = old.length - old.replace(LEADING, "").length, newP = neu.length - neu.replace(LEADING, "").length;
    const c = col >= oldP ? col - oldP + newP : Math.min(col, newP);
    sel = [a + Math.min(c, neu.length), a + Math.min(c, neu.length)];
  } else sel = [a, a + text.length];
  return { from: a, to: b, text, sel };
}

/* ---- Enter and Tab in lists and quotes ------------------------------------------------------------------------ */

const ITEM = /^(\s*)((?:>[ ]?)*)(?:([-*+])|(\d{1,9})([.)]))[ \t]+/;

function insideFence(value, upto) {
  let open = null;
  for (const line of value.slice(0, upto).split("\n")) {
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (!m) continue;
    if (!open) open = m[1][0];
    else if (m[1][0] === open && /^ {0,3}(`{3,}|~{3,})\s*$/.test(line)) open = null;
  }
  return !!open;
}

/** Enter on a list or quote line continues it; on an empty item it ends the list (an indented one steps out one level). */
export function onEnter(value, s, e) {
  if (s !== e) return null;
  const ls = lineStart(value, s), le = lineEnd(value, s), line = value.slice(ls, le);
  const mItem = ITEM.exec(line), mQuote = /^(\s*)((?:>[ ]?)+)/.exec(line);
  const m = mItem || mQuote;
  if (!m || insideFence(value, ls)) return null;
  const prefixLen = m[0].length;
  if (s - ls < prefixLen) return null;
  const body = line.slice(prefixLen);
  if (!body.trim()) {
    let neu;
    if (mItem && mItem[1].length >= 2 && !mItem[2]) neu = line.replace(/^( {1,2}|\t)/, "");
    else if (mItem && mItem[2]) neu = mItem[1] + mItem[2];
    else if (mQuote) neu = mQuote[1] + mQuote[2].replace(/>[ ]?$/, "");
    else neu = "";
    neu = neu.replace(/\s+$/, (w) => (neu === w ? "" : w));
    return { from: ls, to: le, text: neu, sel: [ls + neu.length, ls + neu.length] };
  }
  let next = m[1] + (mItem ? mItem[2] : m[2]);
  if (mItem) {
    const delim = mItem[5];
    next += mItem[3] ? mItem[3] + " " : (parseInt(mItem[4], 10) + 1) + delim + " ";
  }
  const text = "\n" + next;
  return { from: s, to: s, text, sel: [s + text.length, s + text.length] };
}

const MAX_INDENT = 6;
const widthOf = (ws) => ws.replace(/\t/g, "    ").length;

/** Tab / Shift+Tab on list lines indent or outdent them; null (focus moves on) anywhere else, on the first item
 *  of a list, past three levels and, for Shift+Tab, on a line without indentation. */
export function onTab(value, s, e, back) {
  const { a, b, lines } = lineBlock(value, s, e);
  const items = lines.map((l) => /^(\s*)(?:[-*+]|\d{1,9}[.)])[ \t]+/.exec(l));
  const idx = lines.map((l, i) => i).filter((i) => lines[i].trim());
  if (!idx.length || idx.some((i) => !items[i])) return null;
  let out;
  if (back) {
    if (!idx.some((i) => widthOf(items[i][1]) > 0)) return null;
    out = lines.map((l, i) => (items[i] && widthOf(items[i][1]) ? l.replace(/^( {1,2}|\t)/, "") : l));
  } else {
    const prev = a > 0 ? value.slice(lineStart(value, a - 1), a - 1) : "";
    const pm = /^(\s*)(?:[-*+]|\d{1,9}[.)])[ \t]+/.exec(prev);
    if (!pm || widthOf(pm[1]) < widthOf(items[idx[0]][1])) return null;
    if (idx.some((i) => widthOf(items[i][1]) + 2 > MAX_INDENT)) return null;
    out = lines.map((l, i) => (items[i] ? "  " + l : l));
  }
  const text = out.join("\n");
  if (s === e) {
    const d = out[0].length - lines[0].length, c = Math.max(a, s + d);
    return { from: a, to: b, text, sel: [c, c] };
  }
  return { from: a, to: b, text, sel: [a, a + text.length] };
}

/* ---- pasted HTML to Markdown --------------------------------------------------------------------------------- */

/** An address that may end up in a link: http(s), mailto and root-relative paths. Else null. */
export function safeUrl(raw) {
  let u = String(raw ?? "").trim();
  if (!u || u.length > 2000 || /[\u0000-\u001f\u007f-\u009f]/.test(u)) return null;
  if (!/^(?:https?:\/\/|mailto:)/i.test(u) && (/^[a-z][a-z0-9+.-]*:/i.test(u) || !u.startsWith("/") || u.startsWith("//"))) return null;
  if (/^https?:\/\/$/i.test(u)) return null;
  return u.replace(URL_ESC, pct);
}

const SKIP = new Set(["SCRIPT", "STYLE", "HEAD", "TITLE", "META", "LINK", "NOSCRIPT", "TEMPLATE", "IFRAME", "OBJECT", "EMBED", "SVG",
  "CANVAS", "XML", "BUTTON", "SELECT", "OPTION", "INPUT", "TEXTAREA", "IMG", "PICTURE", "VIDEO", "AUDIO", "MAP", "APPLET", "FRAME",
  "FRAMESET", "BASE", "AREA", "SOURCE", "TRACK", "DIALOG", "MATH"]);
const BLOCK = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BODY", "CENTER", "DD", "DETAILS", "DIV", "DL", "DT", "FIELDSET", "FIGCAPTION", "FIGURE",
  "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HGROUP", "HR", "HTML", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION",
  "SUMMARY", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL", "BLOCKQUOTE", "CAPTION", "LEGEND"]);

const tagOf = (n) => String(n.nodeName || "").toUpperCase();
const styleOf = (n) => (n.nodeType === 1 && n.getAttribute ? String(n.getAttribute("style") || "") : "").toLowerCase();
const css = (style, prop) => { const m = new RegExp("(?:^|;)\\s*" + prop + "\\s*:\\s*([^;]+)").exec(style); return m ? m[1].trim() : ""; };
const kids = (n) => Array.from(n.childNodes || []);

function hidden(n) {
  const st = styleOf(n);
  return (n.hasAttribute && n.hasAttribute("hidden")) || /display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all/.test(st) || /mso-list\s*:\s*ignore/.test(st);
}
function hasBlock(n) {
  return kids(n).some((c) => c.nodeType === 1 && !SKIP.has(tagOf(c)) && !hidden(c) && (BLOCK.has(tagOf(c)) || hasBlock(c)));
}

function fmtFor(el, f) {
  const tag = tagOf(el), st = styleOf(el), g = { ...f };
  const fw = css(st, "font-weight"), fs = css(st, "font-style"), ff = css(st, "font-family");
  const guid = /^docs-internal-guid/i.test(String(el.getAttribute?.("id") || ""));
  if (tag === "B" || tag === "STRONG") g.b = !guid && !/^(normal|lighter|[1-5]00)$/.test(fw);
  else if (/^(bold|bolder|[6-9]00)$/.test(fw)) g.b = true;
  else if (/^(normal|lighter|[1-5]00)$/.test(fw)) g.b = false;
  if (tag === "I" || tag === "EM" || tag === "CITE" || tag === "DFN" || tag === "VAR") g.i = !/^normal$/.test(fs);
  else if (/^(italic|oblique)/.test(fs)) g.i = true;
  else if (fs === "normal") g.i = false;
  if (tag === "CODE" || tag === "KBD" || tag === "SAMP" || tag === "TT" || /monospace|courier|consolas|menlo|monaco/.test(ff)) g.c = true;
  if (tag === "A") { const u = safeUrl(el.getAttribute("href")); if (u) g.href = u; }
  return g;
}

const cleanText = (t) => String(t).replace(/[\u200b\u200c\u200d\ufeff\u00ad]/g, "").replace(/[\s\u00a0]+/g, " ");

function inlineInto(node, runs, f) {
  if (node.nodeType === 3) { const t = cleanText(node.nodeValue ?? node.data ?? ""); if (t) runs.push({ t, ...f }); return; }
  if (node.nodeType !== 1 || SKIP.has(tagOf(node)) || hidden(node)) return;
  const tag = tagOf(node);
  if (tag === "BR") { runs.push({ br: true }); return; }
  if (/(^| )apple-interchange-newline( |$)/.test(String(node.getAttribute?.("class") || ""))) return;
  if (tag === "PRE") { runs.push({ t: rawText(node).replace(/\s+/g, " ").trim(), ...f, c: true }); return; }
  const block = BLOCK.has(tag);
  if (block) runs.push({ br: true });
  const g = fmtFor(node, f);
  for (const c of kids(node)) inlineInto(c, runs, g);
  if (block) runs.push({ br: true });
}

function rawText(node) {
  let out = "";
  for (const c of kids(node)) {
    if (c.nodeType === 3) out += c.nodeValue ?? c.data ?? "";
    else if (c.nodeType === 1 && !SKIP.has(tagOf(c)) && !hidden(c)) out += tagOf(c) === "BR" ? "\n" : rawText(c);
  }
  return out;
}

const WORDCH = /[A-Za-z0-9_]/;

// Runs of one block as one line of Markdown. Spaces stay outside the markers; a marker next to a letter would not
// render (the renderer wants a boundary), so such a run stays plain.
function renderRuns(runs, noBold) {
  const merged = [];
  for (const r of runs) {
    const b = noBold ? false : r.b;
    const last = merged[merged.length - 1];
    if (last && last.b === !!b && last.i === !!r.i && last.c === !!r.c && last.href === r.href) last.t += r.t;
    else merged.push({ t: r.t, b: !!b, i: !!r.i, c: !!r.c, href: r.href });
  }
  const groups = [];
  for (const r of merged) {
    const g = groups[groups.length - 1];
    if (g && g.href === r.href) g.runs.push(r);
    else groups.push({ href: r.href, runs: [r] });
  }
  const plain = (rs, trail) => {
    let s = "";
    rs.forEach((r, k) => {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.t), core = m[2];
      if (!core || (!r.b && !r.i && !r.c)) { s += r.t; return; }
      const prev = s.slice(-1), nextCh = (rs[k + 1]?.t ?? trail ?? "")[0] || "";
      const touchPrev = !m[1] && !!prev && WORDCH.test(prev), touchNext = !m[3] && !!nextCh && WORDCH.test(nextCh);
      if (r.c) { const [o, c] = codeWrap(core); s += m[1] + o + core + c + m[3]; return; }
      let t = core;
      const canBold = r.b && !touchPrev && !touchNext, canIt = r.i && !touchPrev && !touchNext && !/[*_]/.test(core);
      if (canIt) t = "_" + t + "_";
      if (canBold) t = "**" + t + "**";
      s += m[1] + t + m[3];
    });
    return s;
  };
  let out = "";
  for (const g of groups) {
    if (!g.href) { out += plain(g.runs, ""); continue; }
    const label = plain(g.runs.map((r) => ({ ...r })), "").replace(/\s+/g, " ").trim().replace(/[\[\]]/g, (c) => (c === "[" ? "(" : ")"));
    const lead = /^\s/.test(g.runs[0].t) ? " " : "", tail = /\s$/.test(g.runs[g.runs.length - 1].t) ? " " : "";
    out += label ? lead + "[" + label + "](" + g.href + ")" + tail : lead + tail;
  }
  return out.replace(/ {2,}/g, " ").replace(/^\s+|\s+$/g, "");
}

// Split runs at line breaks into groups (each a paragraph).
function splitBreaks(runs) {
  const groups = [[]];
  for (const r of runs) { if (r.br) groups.push([]); else groups[groups.length - 1].push(r); }
  return groups;
}
const oneLine = (runs, noBold) => splitBreaks(runs).map((g) => renderRuns(g, noBold)).filter(Boolean).join(" ");

const LIST_PARA = /mso-list\s*:\s*(?!none)[^;]*?level(\d+)/i;
const msoLevel = (n) => { const m = LIST_PARA.exec(styleOf(n)); return m ? Math.min(parseInt(m[1], 10), 6) : 0; };
const msoOrdered = (n) => {
  let mark = "";
  const walk = (x) => { for (const c of kids(x)) { if (c.nodeType !== 1) continue; if (/mso-list\s*:\s*ignore/.test(styleOf(c))) { mark = mark || rawText(c); } else walk(c); } };
  walk(n);
  return /^\s*(?:\d+|[A-Za-z]{1,3}|[ivxlcdm]+)[.)]\s*$/i.test(mark.replace(/[\u00a0\s]+/g, " "));
};

function listLines(listNode, f, depth) {
  const lines = [];
  const ordered = tagOf(listNode) === "OL";
  let n = parseInt(listNode.getAttribute("start") || "1", 10);
  if (!(n >= 0 && n < 1e9)) n = 1;
  for (const li of kids(listNode)) {
    if (li.nodeType !== 1 || tagOf(li) === "SCRIPT" || hidden(li)) continue;
    const g = fmtFor(li, f), runs = [], nested = [];
    const take = (node, h) => {
      if (node.nodeType !== 1) { inlineInto(node, runs, h); return; }
      const t = tagOf(node);
      if (SKIP.has(t) || hidden(node)) return;
      if (t === "UL" || t === "OL") { nested.push(...listLines(node, h, Math.min(depth + 1, 5))); return; }
      const h2 = fmtFor(node, h);
      if (BLOCK.has(t) || hasBlock(node)) { runs.push({ br: true }); for (const c of kids(node)) take(c, h2); runs.push({ br: true }); return; }
      inlineInto(node, runs, h);
    };
    if (tagOf(li) === "LI") for (const c of kids(li)) take(c, g);
    else take(li, f);
    const text = oneLine(runs, false);
    if (text) lines.push("  ".repeat(depth) + (ordered ? n++ + ". " : "- ") + text);
    lines.push(...nested);
  }
  return lines;
}

function tableRows(node, f) {
  const rows = [];
  const walk = (n) => {
    for (const c of kids(n)) {
      if (c.nodeType !== 1 || hidden(c) || SKIP.has(tagOf(c))) continue;
      const t = tagOf(c);
      if (t === "TR") {
        const cells = [];
        for (const cell of kids(c)) {
          if (cell.nodeType !== 1 || !/^(TD|TH)$/.test(tagOf(cell)) || hidden(cell)) continue;
          const runs = []; inlineInto(cell, runs, fmtFor(cell, f));
          const txt = oneLine(runs, true);
          cells.push(txt);
        }
        while (cells.length && !cells[cells.length - 1]) cells.pop();
        const row = cells.join(" | ").trim();
        if (row) rows.push(row);
      } else walk(c);
    }
  };
  walk(node);
  return rows;
}

function fence(text, lang) {
  const t = text.replace(/\r\n?/g, "\n").replace(/^\n/, "").replace(/\s+$/, "");
  if (!t.trim()) return "";
  const bad = (ch) => new RegExp("^ {0,3}" + ch + "{3,}\\s*$", "m").test(t);
  const f = bad("`") ? (bad("~") ? "~~~~" : "~~~") : "```";
  return f + (lang || "") + "\n" + t + "\n" + f;
}
const langOf = (node) => {
  const own = String(node.getAttribute?.("class") || "") + " " + kids(node).filter((c) => c.nodeType === 1).map((c) => String(c.getAttribute?.("class") || "")).join(" ");
  const m = /(?:^|\s)(?:language|lang)-([A-Za-z0-9_+-]{1,20})(?:\s|$)/.exec(own);
  return m ? m[1] : "";
};

function blocksOf(node, f, out, st) {
  let runs = [];
  const flush = () => {
    for (const g of splitBreaks(runs)) { const p = renderRuns(g); if (p) out.push(p); }
    runs = [];
  };
  const kidsList = kids(node);
  for (let k = 0; k < kidsList.length; k++) {
    const c = kidsList[k];
    if (c.nodeType === 3) { inlineInto(c, runs, f); continue; }
    if (c.nodeType !== 1 || SKIP.has(tagOf(c)) || hidden(c)) continue;
    const tag = tagOf(c);
    if (/(^| )apple-interchange-newline( |$)/.test(String(c.getAttribute?.("class") || ""))) continue;
    if (msoLevel(c) && tag === "P") {
      flush();
      const items = [];
      while (k < kidsList.length) {
        const x = kidsList[k];
        if (x.nodeType === 3 && !x.nodeValue.trim()) { k++; continue; }
        if (x.nodeType !== 1 || !msoLevel(x)) break;
        const r = []; inlineInto(x, r, fmtFor(x, f));
        items.push({ depth: msoLevel(x) - 1, ordered: msoOrdered(x), text: oneLine(r, false) });
        k++;
      }
      k--;
      const counters = [];
      const lines = items.filter((i) => i.text).map((i) => {
        counters.length = i.depth + 1;
        const n = (counters[i.depth] = (counters[i.depth] || 0) + 1);
        return "  ".repeat(i.depth) + (i.ordered ? n + ". " : "- ") + i.text;
      });
      if (lines.length) out.push(lines.join("\n"));
      continue;
    }
    if (!BLOCK.has(tag)) {
      if (hasBlock(c)) { flush(); blocksOf(c, fmtFor(c, f), out, st); }
      else inlineInto(c, runs, f);
      continue;
    }
    flush();
    if (/^H[1-6]$/.test(tag)) {
      const r = []; inlineInto(c, r, fmtFor(c, f));
      const t = oneLine(r, true), lvl = Number(tag[1]);
      if (t) out.push((lvl <= 2 ? "##" : lvl === 3 ? "###" : "####") + " " + t);
    } else if (tag === "UL" || tag === "OL") {
      const lines = listLines(c, f, 0);
      if (lines.length) out.push(lines.join("\n"));
    } else if (tag === "BLOCKQUOTE") {
      const inner = [];
      blocksOf(c, fmtFor(c, f), inner, st);
      if (inner.length) out.push(inner.join("\n\n").split("\n").map((l) => (l ? "> " + l : ">")).join("\n"));
    } else if (tag === "PRE") {
      const code = fence(rawText(c), langOf(c));
      if (code) out.push(code);
    } else if (tag === "HR") {
      out.push("---");
    } else if (tag === "TABLE") {
      out.push(...tableRows(c, f));
    } else if (tag === "LI") {
      const lines = listLines({ nodeName: "UL", getAttribute: () => null, childNodes: [c] }, f, 0);
      if (lines.length) out.push(lines.join("\n"));
    } else {
      blocksOf(c, fmtFor(c, f), out, st);
    }
  }
  flush();
  return out;
}

/** Clean Markdown (only what src/markdown.js renders) from a DOM-like node; "" when nothing useful is in it. */
export function htmlToMarkdown(root) {
  const out = [];
  blocksOf(root, {}, out, {});
  return out.join("\n\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const norm = (s) => String(s ?? "").replace(/[\s\u00a0\u200b\ufeff]+/g, " ").trim();

/** The text for a paste: the Markdown from the clipboard's HTML, or "" when plain text is the better answer (the HTML
 *  adds no formatting, is code that must keep its whitespace, or is too big). `parse(html)` returns an inert body. */
export function pasteMarkdown(html, plain, parse) {
  if (!html || html.length > 1500000 || /white-space\s*:\s*pre/i.test(html)) return "";
  let md = "";
  try { md = htmlToMarkdown(parse(html)); } catch { return ""; }
  if (!md || norm(md) === norm(plain)) return "";
  return md;
}

const BLOCKISH = /^(?:#{1,6}[ \t]|[-*+][ \t]|\d{1,9}[.)][ \t]|>|---$|~~~|```)/;

/** The edit for putting converted Markdown at the selection: block markdown starts on its own line. */
export function pasteEdit(value, s, e, md) {
  const multi = md.includes("\n") || BLOCKISH.test(md);
  const before = value.slice(0, s), after = value.slice(e);
  const lead = !multi || !before.trim() && !/[^\n]$/.test(before) || /\n\n$/.test(before) || !before ? "" : /\n$/.test(before) ? "\n" : "\n\n";
  const trail = !multi || !after.trim() ? "" : /^\n\n/.test(after) ? "" : /^\n/.test(after) ? "\n" : "\n\n";
  const text = lead + md + trail;
  const caret = s + lead.length + md.length;
  return { from: s, to: e, text, sel: [caret, caret] };
}

// Pure tests of public/design/editor-text.js (paste conversion, toggles, lists). No browser: HTML is parsed by a
// tiny stand-in DOM below; the real DOMParser path is covered by scripts/nwebos-editor-ui.py.
import assert from "node:assert/strict";
import * as X from "../public/design/editor-text.js";
import { renderMarkdown } from "../src/markdown.js";

const VOID = new Set(["br", "hr", "img", "meta", "link", "input", "col", "area", "base", "source"]);
function parseHtml(html) {
  const root = mk("BODY", {}); const stack = [root]; const top = () => stack[stack.length - 1];
  const re = /<!--[\s\S]*?-->|<!\[[^\]]*\]>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g; let m;
  const ent = (s) => s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  while ((m = re.exec(html))) {
    if (m[0].startsWith("<!")) { top().childNodes.push({ nodeType: 8 }); continue; }
    if (m[4] !== undefined) { top().childNodes.push({ nodeType: 3, nodeValue: ent(m[4]) }); continue; }
    const name = m[2].toUpperCase();
    if (m[1]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i].nodeName === name) { stack.length = i; break; } continue; }
    const attrs = {}; for (const a of m[3].matchAll(/([\w:-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()] = ent(a[2] ?? a[3] ?? a[4] ?? "");
    const el = mk(name, attrs); top().childNodes.push(el);
    if (!VOID.has(name.toLowerCase()) && !m[3].endsWith("/")) stack.push(el);
    if (name === "SCRIPT" || name === "STYLE") { const e = html.indexOf("</", re.lastIndex); el.childNodes.push({ nodeType: 3, nodeValue: html.slice(re.lastIndex, e) }); re.lastIndex = e; }
  }
  return root;
}
function mk(nodeName, attrs) { return { nodeType: 1, nodeName, childNodes: [], getAttribute: (k) => (k in attrs ? attrs[k] : null), hasAttribute: (k) => k in attrs }; }
const conv = (h) => X.htmlToMarkdown(parseHtml(h));

// ---- HTML to Markdown
assert.equal(conv("<h1>Titel</h1><p>Ein <b>fetter</b> und <i>schiefer</i> Satz.</p>"), "## Titel\n\nEin **fetter** und _schiefer_ Satz.");
assert.equal(conv("<h3>A</h3><h4>B</h4>"), "### A\n\n#### B");
assert.equal(conv('<p><a href="https://x.de/a_(b)">Link</a> <a href="javascript:alert(1)">weg</a> <a href="/rel">rel</a> <a href="#toc">anker</a> <a href="//evil.com">p</a> <a href="data:text/html,x">d</a></p>'),
  "[Link](https://x.de/a%5F%28b%29) weg [rel](/rel) anker p d");
assert.equal(conv("<p>a<script>alert(1)</script><style>p{}</style><!-- c -->b</p>"), "ab");
assert.equal(conv('<p>Bild <img src="https://evil/x.png" alt="x"> hier</p>'), "Bild hier");
assert.equal(conv("<ul><li>Eins<ul><li>Zwei</li></ul></li><li>Drei</li></ul><ol start=3><li>a</li><li>b</li></ol>"), "- Eins\n  - Zwei\n- Drei\n\n3. a\n4. b");
assert.equal(conv("<blockquote><p>Zitat</p><p>Zwei</p></blockquote>"), "> Zitat\n>\n> Zwei");
assert.equal(conv('<p>Nutze <code>a*b</code> hier</p><pre><code class="language-js">let x = 1;\n  y();</code></pre>'), "Nutze `a*b` hier\n\n```js\nlet x = 1;\n  y();\n```");
assert.equal(conv("<p>eins<br>zwei</p>"), "eins\n\nzwei");
assert.equal(conv("<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>"), "A | B\n\n1 | 2");
assert.equal(conv("<p>x</p><hr><p>y</p>"), "x\n\n---\n\ny");
assert.equal(conv("<p>u<del>durch</del></p>"), "udurch");
assert.equal(conv("<h2><b>Fett im Titel</b></h2>"), "## Fett im Titel");
assert.equal(conv("<p>Hel<b>lo</b> <b>Welt</b></p>"), "Hello **Welt**");
assert.equal(conv("<p><b>a</b><b>b</b> <b><i>c</i></b></p>"), "**ab** **_c_**");
// Google Docs: the wrapper <b> is not bold, spans with weight 700 are
assert.equal(conv(`<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1234-abcd"><p dir="ltr" style="margin:0"><span style="font-size:11pt;font-weight:400">Normal </span><span style="font-size:11pt;font-weight:700">fett</span><span style="font-style:italic"> schief</span></p><ul><li dir="ltr"><p dir="ltr"><span style="font-weight:400">Punkt</span></p></li></ul></b><br class="Apple-interchange-newline">`),
  "Normal **fett** _schief_\n\n- Punkt");
// Word: lists are MsoListParagraph with an ignored marker span; comments and o:p are dropped
const word = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{mso-style-name:x}</style></head><body><!--StartFragment--><p class=MsoNormal style='margin:0'><b style='mso-bidi-font-weight:normal'><span style='font-size:14pt'>Wichtig</span></b><o:p></o:p></p><p class=MsoListParagraphCxSpFirst style='margin-left:36.0pt;text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>1.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;</span></span><![endif]>Erstens<o:p></o:p></p><p class=MsoListParagraphCxSpLast style='margin-left:72.0pt;text-indent:-18.0pt;mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>o<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;</span></span><![endif]>Unter<o:p></o:p></p><p class=MsoNormal>Ende</p><!--EndFragment--></body></html>`;
assert.equal(conv(word), "**Wichtig**\n\n1. Erstens\n  - Unter\n\nEnde");
assert.equal(conv('<p style="display:none">geheim</p><p>offen</p>'), "offen");
// pasteMarkdown picks plain text when HTML adds nothing, keeps code whitespace, caps size
const parse = parseHtml;
assert.equal(X.pasteMarkdown("<p>nur Text</p>", "nur Text", parse), "");
assert.equal(X.pasteMarkdown("<div style='white-space:pre'><span style='font-weight:700'>a</span>  b</div>", "a  b", parse), "");
assert.equal(X.pasteMarkdown("<b>x</b>", "x", parse), "**x**");
assert.equal(X.pasteMarkdown("<script>1</script>", "", parse), "");
assert.equal(X.pasteMarkdown("<p>" + "a".repeat(1600000) + "</p>", "a", parse), "");
// every output renders as intended
assert.equal(renderMarkdown(conv("<p>x <b>y</b> <i>z</i> <b><i>w</i></b></p>")), "<p>x <strong>y</strong> <em>z</em> <strong><em>w</em></strong></p>");

// a crafted Word list level cannot blow up the indent
assert.ok(conv('<p style="mso-list:l0 level200000000 lfo1">x</p>').length < 40);

// ---- URL
assert.equal(X.asUrl(" https://a.de/x_(1) "), "https://a.de/x%5F%281%29");
assert.equal(X.asUrl("https://x.com/*a*/_b_"), "https://x.com/%2Aa%2A/%5Fb%5F");
assert.equal(conv('<p><a href="https://x.com/*a*/-_b_">t</a></p>'), "[t](https://x.com/%2Aa%2A/-%5Fb%5F)");
assert.ok(!renderMarkdown("[t](https://x.com/%2Aa%2A/%5Fb%5F)").includes("<em>"));
assert.equal(X.asUrl("javascript:alert(1)"), null);
assert.equal(X.asUrl("https://a.de mehr"), null);
const T1 = (v, s, e, u) => { const ed = X.pasteUrlOverSelection(v, s, e, u); return ed && X.applyEdit(v, ed); };
assert.equal(T1("sieh Wort hier", 5, 9, "https://a.de"), "sieh [Wort](https://a.de) hier");
assert.equal(T1("sieh  Wort  hier", 5, 11, "https://a.de"), "sieh  [Wort](https://a.de)  hier");
assert.equal(T1("abc", 1, 1, "https://a.de"), null);
assert.equal(T1("a\nb", 0, 3, "https://a.de"), null);
assert.equal(T1("abc", 0, 3, "kein link"), null);

// ---- inline toggles
const run = (v, s, e, fn) => { const ed = fn(v, s, e); if (!ed) return null; const n = X.applyEdit(v, ed); const sh = X.shrinkEdit(v, ed); assert.equal(X.applyEdit(v, sh), n, "shrink keeps the result"); return [n, n.slice(...ed.sel)]; };
const B = (v, s, e) => run(v, s, e, (a, b, c) => X.toggleInline(a, b, c, "bold", "fett"));
const I = (v, s, e) => run(v, s, e, (a, b, c) => X.toggleInline(a, b, c, "italic", "kursiv"));
const C = (v, s, e) => run(v, s, e, (a, b, c) => X.toggleInline(a, b, c, "code", "code"));
assert.deepEqual(B("ein Wort hier", 4, 8), ["ein **Wort** hier", "Wort"]);
assert.deepEqual(B("ein **Wort** hier", 6, 10), ["ein Wort hier", "Wort"]);   // toggle off, inside markers
assert.deepEqual(B("ein **Wort** hier", 4, 12), ["ein Wort hier", "Wort"]);   // toggle off, markers selected
assert.deepEqual(B("ein  Wort  hier", 3, 10), ["ein  **Wort**  hier", "Wort"]);   // spaces stay outside
assert.deepEqual(I("ein Wort", 4, 8), ["ein *Wort*", "Wort"]);
assert.deepEqual(I("ein *Wort*", 5, 9), ["ein Wort", "Wort"]);
assert.deepEqual(I("ein **Wort**", 6, 10), ["ein **_Wort_**", "Wort"]);   // nesting that renders
assert.deepEqual(B("ein *Wort*", 5, 9), ["ein *__Wort__*", "Wort"]);
assert.deepEqual(I("**_Wort_**", 3, 7), ["**Wort**", "Wort"]);
assert.deepEqual(B("**_Wort_**", 3, 7), ["_Wort_", "Wort"]);
// two separate bold spans are not one: the outer markers stay, the selection is wrapped like plain text
assert.deepEqual(B("**a** und **b**", 0, 15), ["__**a** und **b**__", "**a** und **b**"]);
{ const r = B("*a **b** c*", 3, 10); assert.equal(r[0].replace(/[^*_]/g, "").length % 2, 0, "balanced markers"); assert.ok(!/\*\*__b\*\*/.test(r[0]), r[0]); }
assert.deepEqual(B("**a **n** b**", 0, 13), ["a **n** b", "a **n** b"]);   // really one span with a nested one
// literal markers are not a style
assert.deepEqual(I("2*3*4", 2, 3), ["2*_3_*4", "3"]);   // the asterisks are text, not an italic to remove
assert.equal(I("snake_case here", 0, 15), null);
assert.deepEqual(C("ein Wort", 4, 8), ["ein `Wort`", "Wort"]);
assert.deepEqual(C("ein `Wort`", 5, 9), ["ein Wort", "Wort"]);
assert.deepEqual(C("a`b", 0, 3), ["`` a`b ``", "a`b"]);
assert.deepEqual(B("ein Wort hier", 6, 6), ["ein **Wort** hier", "Wort"]);   // caret in a word wraps the word
assert.deepEqual(B("ein **Wort** hier", 8, 8), ["ein Wort hier", "Wort"]);
assert.deepEqual(B("ein  hier", 4, 4), ["ein **fett** hier", "fett"]);   // placeholder selected
assert.deepEqual(B("", 0, 0), ["**fett**", "fett"]);
assert.equal(B("   ", 0, 3), null);
// several lines: each line's text, quotes and list marks stay outside
assert.deepEqual(B("eins\n\nzwei", 0, 10), ["**eins**\n\n**zwei**", "**eins**\n\n**zwei**"]);
assert.equal(B("**eins**\n\n**zwei**", 0, 18)[0], "eins\n\nzwei");
assert.equal(B("- a\n- b", 0, 7)[0], "- **a**\n- **b**");
assert.equal(B("> a\n> b", 0, 7)[0], "> **a**\n> **b**");
assert.equal(B("**a**\nb", 0, 7)[0], "**a**\n**b**");   // mixed: wrap the rest
assert.equal(renderMarkdown(B("ein  Wort  hier", 3, 10)[0]), "<p>ein  <strong>Wort</strong>  hier</p>");

// ---- link
const L = (v, s, e) => run(v, s, e, (a, b, c) => X.makeLink(a, b, c, "Text"));
assert.deepEqual(L("ein Wort", 4, 8), ["ein [Wort](https://)", "https://"]);
assert.deepEqual(L("ein Wort", 6, 6), ["ein [Wort](https://)", "https://"]);
assert.deepEqual(L("ein ", 4, 4), ["ein [Text](https://)", "Text"]);
assert.deepEqual(L("sieh https://a.de", 5, 17), ["sieh [Text](https://a.de)", "Text"]);
assert.deepEqual(L("a  b", 0, 4), ["[a  b](https://)", "https://"]);

// ---- lines
const LN = (v, s, e, k) => run(v, s, e, (a, b, c) => X.toggleLines(a, b, c, k, "Punkt"));
assert.deepEqual(LN("Hallo", 2, 2, "h2"), ["## Hallo", ""]);
assert.equal(LN("## Hallo", 4, 4, "h2")[0], "Hallo");
assert.equal(LN("## Hallo", 4, 4, "h3")[0], "### Hallo");
assert.equal(LN("### Hallo", 4, 4, "p")[0], "Hallo");
assert.equal(LN("a\nb\nc", 0, 5, "ul")[0], "- a\n- b\n- c");
assert.equal(LN("- a\n- b\nc", 0, 9, "ul")[0], "- a\n- b\n- c");
assert.equal(LN("- a\n- b", 0, 7, "ul")[0], "a\nb");
assert.equal(LN("a\nb\nc", 0, 5, "ol")[0], "1. a\n2. b\n3. c");
assert.equal(LN("- a\n- b", 0, 7, "ol")[0], "1. a\n2. b");
assert.equal(LN("1. a\n2. b", 0, 9, "ol")[0], "a\nb");
assert.equal(LN("1. a\n  - b\n  - c\n2. d", 0, 21, "ol")[0], "1. a\n  1. b\n  2. c\n2. d");
assert.equal(LN("a\nb", 0, 3, "quote")[0], "> a\n> b");
assert.equal(LN("> a\n> b", 0, 7, "quote")[0], "a\nb");
assert.equal(LN("a\n\nb", 0, 4, "ul")[0], "- a\n\n- b");
assert.equal(LN("a\nb\n", 0, 4, "ul")[0], "- a\n- b\n");   // selection ending after a newline excludes the next line
assert.deepEqual(LN("", 0, 0, "ul"), ["- Punkt", "Punkt"]);
assert.deepEqual(LN("x\n\ny", 2, 2, "h2"), ["x\n## Punkt\ny", "Punkt"]);
assert.equal(LN("", 0, 0, "p"), null);
assert.equal(renderMarkdown(LN("a\nb", 0, 3, "ol")[0]), "<ol><li>a</li><li>b</li></ol>");

// ---- Enter
const EN = (v, s) => { const ed = X.onEnter(v, s, s); return ed && [X.applyEdit(v, ed), ed.sel[0]]; };
assert.deepEqual(EN("- a", 3), ["- a\n- ", 6]);
assert.deepEqual(EN("1. a", 4), ["1. a\n2. ", 8]);
assert.deepEqual(EN("9) a", 4), ["9) a\n10) ", 9]);
assert.deepEqual(EN("  - a", 5), ["  - a\n  - ", 10]);
assert.deepEqual(EN("> a", 3), ["> a\n> ", 6]);
assert.deepEqual(EN("- ab", 3), ["- a\n- b", 6]);   // splits the item
assert.deepEqual(EN("- a\n- ", 6), ["- a\n", 4]);   // empty item ends the list
assert.deepEqual(EN("- a\n  - ", 8), ["- a\n- ", 6]);   // empty nested item steps out
assert.deepEqual(EN("> a\n> ", 6), ["> a\n", 4]);
assert.equal(EN("- a", 1), null);   // caret inside the marker
assert.equal(EN("text", 4), null);
assert.equal(EN("```\n- a", 7), null);   // inside a fence
assert.equal(EN("**fett**", 8), null);
assert.equal(X.onEnter("- a", 0, 3), null);

// ---- Tab
const TB = (v, s, e, back) => { const ed = X.onTab(v, s, e, back); return ed && X.applyEdit(v, ed); };
assert.equal(TB("- a\n- b", 7, 7, false), "- a\n  - b");
assert.equal(TB("- a", 3, 3, false), null);   // first item: Tab keeps moving focus
assert.equal(TB("text\n- a", 8, 8, false), null);
assert.equal(TB("- a\n  - b\n    - c\n      - d", 27, 27, false), null);   // depth cap
assert.equal(TB("- a\n  - b", 9, 9, true), "- a\n- b");
assert.equal(TB("- a\n- b", 7, 7, true), null);   // nothing to outdent: Shift+Tab moves focus
assert.equal(TB("plain", 2, 2, false), null);
assert.equal(TB("- a\n- b\n- c", 4, 11, false), "- a\n  - b\n  - c");
assert.equal(TB("- a\n  - b\n  - c", 4, 15, true), "- a\n- b\n- c");

// ---- paste insertion
assert.deepEqual(X.pasteEdit("ab", 1, 1, "x"), { from: 1, to: 1, text: "x", sel: [2, 2] });
assert.equal(X.applyEdit("vor nach", 4, 4, "") && X.applyEdit("vor nach", X.pasteEdit("vor nach", 4, 4, "- a\n- b")), "vor \n\n- a\n- b\n\nnach");
assert.equal(X.applyEdit("", X.pasteEdit("", 0, 0, "## T")), "## T");
console.log("editor-text-test ok");

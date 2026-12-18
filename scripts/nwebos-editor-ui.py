#!/usr/bin/env python3
"""NwebOS blog editor window (public/design/nwebos-editor.js) in a real browser: admin only (guest -> sign-in,
non-admin -> 404 window), new post, autosave, server preview, tags, publish, the post's address in the window,
a stale second tab gets the conflict banner instead of overwriting, phone Text/Vorschau switch.
Args: BASE ADMIN_COOKIE [OTHER_COOKIE]  (name=value; OTHER = signed in, not admin)."""
import os
import re
import struct
import sys
import zlib
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright, expect

BASE, ADMIN = sys.argv[1], sys.argv[2]
OTHER = sys.argv[3] if len(sys.argv) > 3 else ""
H = "nwebnotfound.dev"
SHOTS = os.environ.get("E2E_SCREENS_DIR", "")


def ctx_for(br, width, cookie="", night=False):
    c = br.new_context(viewport={"width": width, "height": 800 if width > 700 else (932 if width > 400 else 812)}, has_touch=width < 700, color_scheme="dark" if night else "light")
    c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','gast');%s}catch(e){}" % ("localStorage.setItem('summer-theme','summer-night');" if night else ""))
    if cookie:
        n, v = cookie.split("=", 1)
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True},
                       # a German device: another context of the same account (the English check below) must not turn it English
                       # through the synced account language (docs/profile-sync.md)
                       {"name": "nnf_lang", "value": "de", "domain": H, "path": "/", "secure": True}])

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != H:
            r.abort(); return
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0))

    c.route("**/*", route)
    return c


def png(width, height, rgb):
    """A small solid-colour PNG, no imaging library needed."""
    raw = b"".join(b"\x00" + bytes(rgb) * width for _ in range(height))
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def shot(pg, name):
    if SHOTS:
        pg.wait_for_timeout(300); pg.screenshot(path=os.path.join(SHOTS, name))


def watch_changes(pg):
    pg.evaluate("""() => {
        window.publicChanges = [];
        document.addEventListener('nwebos:blog-changed', e => publicChanges.push(e.target === document && e.detail === undefined));
    }""")


def find_and_replace(pg, win):
    body = win.locator("[name=body]")
    sample = "Nils.*[] ← nils.*[] → NILS.*[]"
    body.fill(sample)
    body.press("Control+f")
    query = win.locator("[data-query]")
    expect(query).to_be_focused()
    query.fill("nils.*[]")
    expect(win.locator("[data-matches]")).to_have_text("1 von 3")
    query.press("Enter")
    selected = "t => t.value.slice(t.selectionStart, t.selectionEnd)"
    assert body.evaluate(selected) == "nils.*[]"
    query.press("Shift+Enter")
    assert body.evaluate(selected) == "Nils.*[]"
    win.locator("[data-prev]").click()
    assert body.evaluate(selected) == "NILS.*[]"
    win.locator("[data-case]").click()
    expect(win.locator("[data-matches]")).to_have_text("1 von 1")
    win.locator("[data-case]").click()
    literal = "$& $1 \\+"
    win.locator("[data-sub]").fill(literal)
    win.locator("[data-replace-all]").click()
    assert body.input_value() == f"{literal} ← {literal} → {literal}"
    body.press("Control+z")
    expect(body).to_have_value(sample)
    win.locator("[data-sub]").fill("")
    win.locator("[data-replace]").click()
    assert len(body.input_value()) == len(sample) - len("nils.*[]")
    win.locator("[data-undo]").click()
    expect(body).to_have_value(sample)
    pg.keyboard.press("Escape")
    expect(win.locator("[data-find-pane]")).to_be_hidden()
    expect(body).to_be_focused()


SEL = "t => t.value.slice(t.selectionStart, t.selectionEnd)"


def clip(pg, plain=None, html=None):
    """Put text and/or HTML on the real clipboard (the page needs focus and the permission)."""
    pg.evaluate("""async ([p, h]) => { const items = {};
        if (p != null) items['text/plain'] = new Blob([p], { type: 'text/plain' });
        if (h != null) items['text/html'] = new Blob([h], { type: 'text/html' });
        await navigator.clipboard.write([new ClipboardItem(items)]); }""", [plain, html])


def synth_paste(body, plain, html):
    """A paste event with exactly this clipboard (the real clipboard sanitises HTML itself, so hostile fixtures go this way)."""
    return body.evaluate("""(t, [p, h]) => { const dt = new DataTransfer(); if (p != null) dt.setData('text/plain', p); if (h != null) dt.setData('text/html', h);
        const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); t.focus(); t.dispatchEvent(ev); return ev.defaultPrevented; }""", [plain, html])


def put(body, text, a=None, b=None):
    """Set the text and the selection (a..b, default the caret at the end), focus the field."""
    body.evaluate("(t, [v, a, b]) => { t.focus(); t.value = v; t.dispatchEvent(new Event('input', { bubbles: true })); t.setSelectionRange(a ?? v.length, b ?? a ?? v.length); }", [text, a, b])


def shortcuts_check(pg, win, c, br):
    """Paste, formatting toggles, list keys and the shortcut sheet through real keyboard input."""
    c.grant_permissions(["clipboard-read", "clipboard-write"], origin="https://" + H)
    body = win.locator("[name=body]")
    # toolbar: every button names its shortcut; 10 buttons, one more for the shortcut sheet
    tips = [win.locator(f'[data-md-ins="{i}"]').get_attribute("title") for i in range(10)]
    assert win.locator("[data-md-ins]").count() == 10
    for i, key in ((0, "Strg+B"), (1, "Strg+I"), (2, "Strg+Umschalt+2"), (4, "Strg+K"), (6, "Strg+E"), (7, "Strg+Umschalt+9"), (8, "Strg+Umschalt+8"), (9, "Strg+Umschalt+7")):
        assert key in tips[i] and key.split("+")[-1] in (win.locator(f'[data-md-ins="{i}"]').get_attribute("aria-label") or ""), (i, tips[i])
    assert win.locator("[data-keys-btn]").get_attribute("aria-label") == "Tastenkürzel"
    # A. plain Ctrl+V: text at the caret with newlines and tabs, one Ctrl+Z removes it
    put(body, "Anfang Ende", 7)
    clip(pg, "a\tb\nc")
    pg.keyboard.press("Control+v")
    assert body.input_value() == "Anfang a\tb\ncEnde", repr(body.input_value())
    body.press("Control+z")
    assert body.input_value() == "Anfang Ende"
    # B. rich paste from the real clipboard: one undo step, Ctrl+Shift+V pastes the plain text
    html = '<meta charset="utf-8"><h2>Titel</h2><p>Hallo <b>fett</b> und <a href="https://example.com/x">Link</a></p><ul><li>Eins<ul><li>Zwei</li></ul></li></ul>'
    put(body, "")
    clip(pg, "Titel\nHallo fett und Link\nEins\nZwei", html)
    pg.keyboard.press("Control+v")
    assert body.input_value() == "## Titel\n\nHallo **fett** und [Link](https://example.com/x)\n\n- Eins\n  - Zwei", repr(body.input_value())
    body.press("Control+z")
    assert body.input_value() == "", "one undo removes the whole rich paste"
    pg.keyboard.press("Control+Shift+v")
    assert body.input_value() == "Titel\nHallo fett und Link\nEins\nZwei", repr(body.input_value())
    pg.keyboard.press("Control+v")   # and the next ordinary paste is rich again
    assert "**fett**" in body.input_value()
    # B. fixtures: Google Docs, Word, a web page with hostile parts
    put(body, "")
    docs = ('<meta charset=\'utf-8\'><b style="font-weight:normal;" id="docs-internal-guid-8f3a1c2e-7fff"><p dir="ltr" style="line-height:1.38"><span style="font-size:11pt;font-weight:400">Nicht fett, </span>'
            '<span style="font-size:11pt;font-weight:700">aber das hier</span></p><ol><li dir="ltr"><p dir="ltr"><span style="font-weight:400">Erstens</span></p></li><li dir="ltr"><p dir="ltr"><span>Zweitens</span></p></li></ol></b>')
    assert synth_paste(body, "Nicht fett, aber das hier\nErstens\nZweitens", docs)
    assert body.input_value() == "Nicht fett, **aber das hier**\n\n1. Erstens\n2. Zweitens", repr(body.input_value())
    put(body, "")
    word = ("<html xmlns:o='urn:schemas-microsoft-com:office:office'><head><style>p.MsoNormal{mso-style-name:x}</style></head><body><!--StartFragment-->"
            "<p class=MsoNormal><b style='mso-bidi-font-weight:normal'>Wichtig</b><o:p></o:p></p>"
            "<p class=MsoListParagraphCxSpFirst style='margin-left:36.0pt;text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>1.<span>&nbsp;&nbsp;</span></span><![endif]>Erstens<o:p></o:p></p>"
            "<p class=MsoListParagraphCxSpLast style='margin-left:72.0pt;text-indent:-18.0pt;mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>o<span>&nbsp;&nbsp;</span></span><![endif]>Unter<o:p></o:p></p><!--EndFragment--></body></html>")
    assert synth_paste(body, "Wichtig\n1. Erstens\no Unter", word)
    assert body.input_value() == "**Wichtig**\n\n1. Erstens\n  - Unter", repr(body.input_value())
    put(body, "")
    web = ('<div><script>window.pwned=1</script><style>p{color:red}</style><h1 onclick="x()">Seite</h1><p>Siehe <a href="javascript:window.pwned=2">böse</a> und <a href="https://ok.de/a b">gut</a>.<img src="https://tracker.example/p.gif" alt="t"></p>'
           '<blockquote>Zitat</blockquote><pre><code class="language-js">let a = 1;\n  b();</code></pre><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></div>')
    assert synth_paste(body, "Seite\nSiehe böse und gut.\nZitat\nlet a = 1;\n  b();\nA\tB\n1\t2", web)
    v = body.input_value()
    assert v == "## Seite\n\nSiehe böse und [gut](https://ok.de/a%20b).\n\n> Zitat\n\n```js\nlet a = 1;\n  b();\n```\n\nA | B\n\n1 | 2", repr(v)
    assert pg.evaluate("window.pwned") is None and "javascript" not in v and "<" not in v
    shot(pg, "editor-richpaste-1280.png")
    # a plain-looking HTML fragment stays the browser's own paste; HTML only with no text still lands
    put(body, "")
    assert not synth_paste(body, "nur Text", "<p>nur Text</p>")
    assert synth_paste(body, None, "<p>nur <i>html</i></p>") and body.input_value() == "nur _html_"
    # C. an address pasted over a selection becomes a link; elsewhere it stays an address
    put(body, "sieh Wort hier", 5, 9)
    clip(pg, "https://example.com/seite")
    pg.keyboard.press("Control+v")
    assert body.input_value() == "sieh [Wort](https://example.com/seite) hier", body.input_value()
    body.press("Control+z")
    assert body.input_value() == "sieh Wort hier" and body.evaluate(SEL) == "Wort"
    put(body, "sieh ")
    pg.keyboard.press("Control+v")
    assert body.input_value() == "sieh https://example.com/seite"
    # D/E. formatting toggles with the keyboard; the selection survives so the same key undoes the style
    put(body, "ein  Wort  hier", 3, 10)
    body.press("Control+b")
    assert body.input_value() == "ein  **Wort**  hier" and body.evaluate(SEL) == "Wort", body.input_value()
    body.press("Control+b")
    assert body.input_value() == "ein  Wort  hier" and body.evaluate(SEL) == "Wort"
    body.press("Control+b"); body.press("Control+z")
    assert body.input_value() == "ein  Wort  hier", "Ctrl+Z restores the text"
    assert body.evaluate(SEL) in ("Wort", "  Wort "), body.evaluate(SEL)
    put(body, "ein Wort", 4, 8)
    body.press("Control+i"); assert body.input_value() == "ein *Wort*"
    body.press("Control+b"); assert body.input_value() == "ein *__Wort__*", body.input_value()
    body.press("Control+i"); body.press("Control+b"); assert body.input_value() == "ein Wort", body.input_value()
    body.press("Control+e"); assert body.input_value() == "ein `Wort`"
    body.press("Control+e"); assert body.input_value() == "ein Wort"
    put(body, "eins\n\nzwei", 0, 10)
    body.press("Control+b"); assert body.input_value() == "**eins**\n\n**zwei**", body.input_value()
    body.press("Control+b"); assert body.input_value() == "eins\n\nzwei"
    put(body, "vor ", 4)
    body.press("Control+b")
    assert body.input_value() == "vor **fett**" and body.evaluate(SEL) == "fett", "no selection, no word: a selected placeholder"
    pg.keyboard.type("stark")
    assert body.input_value() == "vor **stark**", "typing replaces the placeholder"
    put(body, "ein Wort", 6, 6)
    body.press("Control+b"); assert body.input_value() == "ein **Wort**", "the word at the caret"
    put(body, "ein Wort", 4, 8)
    body.press("Control+k"); assert body.input_value() == "ein [Wort](https://)" and body.evaluate(SEL) == "https://"
    pg.keyboard.type("example.org"); assert body.input_value() == "ein [Wort](example.org)"
    # headings, quote, lists toggle on the lines; Ctrl+Alt and the Ctrl+Shift twin both work
    put(body, "Titel", 2)
    body.press("Control+Alt+2"); assert body.input_value() == "## Titel"
    body.press("Control+Alt+2"); assert body.input_value() == "Titel"
    body.press("Control+Shift+3"); assert body.input_value() == "### Titel"
    body.press("Control+Alt+0"); assert body.input_value() == "Titel"
    put(body, "a\nb\nc", 0, 5)
    body.press("Control+Shift+8"); assert body.input_value() == "- a\n- b\n- c", body.input_value()
    body.press("Control+Shift+7"); assert body.input_value() == "1. a\n2. b\n3. c", body.input_value()
    body.press("Control+Shift+7"); assert body.input_value() == "a\nb\nc"
    body.press("Control+Shift+9"); assert body.input_value() == "> a\n> b\n> c"
    body.press("Control+z"); assert body.input_value() == "a\nb\nc"
    # Enter continues, an empty item ends the list; numbers count up
    put(body, "")
    pg.keyboard.type("- eins"); pg.keyboard.press("Enter"); pg.keyboard.type("zwei"); pg.keyboard.press("Enter")
    assert body.input_value() == "- eins\n- zwei\n- ", repr(body.input_value())
    pg.keyboard.press("Enter"); assert body.input_value() == "- eins\n- zwei\n", repr(body.input_value())
    put(body, "")
    pg.keyboard.type("1. a"); pg.keyboard.press("Enter"); pg.keyboard.type("b"); pg.keyboard.press("Enter")
    assert body.input_value() == "1. a\n2. b\n3. "
    put(body, ""); pg.keyboard.type("> z"); pg.keyboard.press("Enter"); assert body.input_value() == "> z\n> "
    put(body, ""); pg.keyboard.type("Text"); pg.keyboard.press("Enter"); assert body.input_value() == "Text\n", "a plain line: native Enter"
    # Tab: in a list under another item it indents (and Shift+Tab undoes it); everywhere else the focus moves on
    put(body, "- a\n- b")
    body.press("Tab"); assert body.input_value() == "- a\n  - b" and body.evaluate("t => document.activeElement === t")
    body.press("Shift+Tab"); assert body.input_value() == "- a\n- b" and body.evaluate("t => document.activeElement === t")
    body.press("Tab"); body.press("Tab")
    assert body.input_value() == "- a\n  - b" and not body.evaluate("t => document.activeElement === t"), "an item nests one level under the item above, then Tab moves the focus"
    put(body, "kein Listenpunkt"); body.press("Tab")
    assert body.input_value() == "kein Listenpunkt" and not body.evaluate("t => document.activeElement === t"), "Tab outside lists never traps focus"
    put(body, "- erster"); body.press("Tab")
    assert body.input_value() == "- erster" and not body.evaluate("t => document.activeElement === t"), "the first item cannot be indented: Tab moves on"
    put(body, "- a"); body.press("Shift+Tab")
    assert body.input_value() == "- a" and not body.evaluate("t => document.activeElement === t"), "Shift+Tab at the left edge moves back"
    # the renderer shows what the shortcuts wrote
    put(body, "")
    pg.keyboard.type("Ein "); body.press("Control+b"); pg.keyboard.type("Fett"); pg.keyboard.press("ArrowRight"); pg.keyboard.press("ArrowRight"); pg.keyboard.type(" Ende")
    assert body.input_value() == "Ein **Fett** Ende", body.input_value()
    # German keyboard: "/" is Shift+7, so Ctrl+"/" arrives as Ctrl+Shift+Digit7 and must stay the numbered list
    put(body, "eins"); body.focus()
    body.evaluate("t => t.dispatchEvent(new KeyboardEvent('keydown', {key: '/', code: 'Digit7', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true}))")
    assert body.input_value() == "1. eins" and not win.locator("[data-keys-dialog]").is_visible(), body.input_value()
    # AltGr on a German Windows keyboard is Ctrl+Alt: it types the character, it is not a heading key
    put(body, "x"); body.focus()
    assert body.evaluate("t => t.dispatchEvent(new KeyboardEvent('keydown', {key: '\u00b2', code: 'Digit2', ctrlKey: true, altKey: true, bubbles: true, cancelable: true}))") is True
    assert body.input_value() == "x"
    # an IME commit (Safari: Enter with keyCode 229 after compositionend) never continues a list
    put(body, "- a"); body.evaluate("t => { t.setSelectionRange(3, 3); t.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', code: 'Enter', keyCode: 229, bubbles: true, cancelable: true})); }")
    assert body.input_value() == "- a", body.input_value()
    # the toolbar shows the state: bold on the word at the caret is "pressed", plain text is not
    put(body, "ein **Wort** hier"); body.evaluate("t => { t.focus(); t.setSelectionRange(7, 7); }"); pg.wait_for_timeout(120)
    assert win.locator('[data-md-ins="0"]').get_attribute("aria-pressed") == "true" and win.locator('[data-md-ins="1"]').get_attribute("aria-pressed") == "false"
    body.evaluate("t => t.setSelectionRange(1, 1)"); pg.wait_for_timeout(120)
    assert win.locator('[data-md-ins="0"]').get_attribute("aria-pressed") == "false"
    # the shortcut sheet: Ctrl+/ and F1 open it, Escape closes only it, the focus returns, the window stays
    sheet = win.locator("[data-keys-dialog]")
    body.focus(); pg.keyboard.press("Control+/")
    expect(sheet).to_be_visible()
    assert pg.evaluate("document.activeElement.closest('[data-keys-dialog]') !== null")
    assert sheet.locator("kbd").count() >= 20 and "Strg+Umschalt+7" in sheet.inner_text() and "Nur Text einfügen" in sheet.inner_text()
    assert "Strg+Alt+2" not in sheet.inner_text() and "Strg+Umschalt+2" in sheet.inner_text() and "Rückgängig" not in sheet.inner_text(), sheet.inner_text()
    shot(pg, "editor-keys-1280.png")
    pg.keyboard.press("Escape")
    expect(sheet).to_be_hidden(); expect(body).to_be_focused()
    assert pg.locator('.win[aria-label="Editor"]').count() == 1 and win.locator("[name=title]").is_visible(), "Escape closed only the sheet"
    pg.keyboard.press("F1"); expect(sheet).to_be_visible()
    sheet.locator(".xpbtn[data-keys-close]").click(); expect(sheet).to_be_hidden(); expect(body).to_be_focused()
    win.locator("[data-keys-btn]").click(); expect(sheet).to_be_visible()
    pg.keyboard.press("Escape"); expect(sheet).to_be_hidden(); expect(win.locator("[data-keys-btn]")).to_be_focused()
    # the old ones keep working
    put(body, "x")
    body.press("Control+f"); expect(win.locator("[data-find-pane]")).to_be_visible(); pg.keyboard.press("Escape")
    expect(win.locator("[data-find-pane]")).to_be_hidden()
    # the sheet at 1280 and on a phone, day and night: inside the screen, readable, 44px close button, Escape and focus return
    editor_url = pg.url
    for width, night in ((1280, True), (390, False), (390, True)):
        c2 = ctx_for(br, width, ADMIN, night=night); p2 = c2.new_page()
        if width < 700: p2.set_viewport_size({"width": 390, "height": 844})
        p2.goto(editor_url, wait_until="load")
        w2 = p2.locator('.win[aria-label="Editor"]'); w2.locator("[name=title]").wait_for(state="visible", timeout=10000)
        name = f"{width}-{'night' if night else 'day'}"
        if width < 700:
            w2.locator("[data-format]").click(); shot(p2, f"editor-format-menu-{name}.png")
            assert w2.locator("[data-md-ins]").count() == 10
            small = p2.evaluate("() => [...document.querySelectorAll('.win.focus .edtools button')].filter(b => { const r = b.getBoundingClientRect(); return r.width < 40 || r.height < 40; }).length")
            assert small == 0, "phone format buttons stay 44px"
            w2.locator("[data-format]").click()
        w2.locator("[data-keys-btn]").click()
        sh2 = w2.locator("[data-keys-dialog]"); expect(sh2).to_be_visible()
        box = sh2.bounding_box()
        assert box["x"] >= 0 and box["y"] >= 0 and box["x"] + box["width"] <= width + 0.5 and box["y"] + box["height"] <= p2.viewport_size["height"] + 0.5, ("sheet inside the screen", box)
        assert sh2.evaluate("d => d.scrollWidth <= d.clientWidth + 1"), "no sideways scroll in the sheet"
        assert p2.evaluate("document.documentElement.scrollWidth") <= width
        if width < 700:
            assert sh2.locator(".xpbtn[data-keys-close]").bounding_box()["height"] >= 40
            assert p2.evaluate("(() => { const d = document.querySelector('[data-keys-dialog]'); return [...d.querySelectorAll('dt,dd,p,h3')].every(e => e.getBoundingClientRect().right <= d.getBoundingClientRect().right + 0.5); })()")
        if night:
            low = p2.evaluate("""() => { const lum = (c) => { const [r, g, b] = c.match(/[0-9.]+/g).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
                const bg = (e) => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return 'rgb(255,255,255)'; };
                return [...document.querySelectorAll('[data-keys-dialog] :is(dt,dd,p,h3,kbd)')].filter(e => e.textContent.trim()).map(e => { const a = lum(getComputedStyle(e).color), b = lum(bg(e)), r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); return [e.tagName, e.textContent.slice(0, 20), +r.toFixed(2)]; }).filter(x => x[2] < 4.5); }""")
            assert not low, ("sheet contrast", name, low)
        shot(p2, f"editor-keys-{name}.png")
        p2.keyboard.press("Escape"); expect(sh2).to_be_hidden()
        expect(w2.locator("[data-keys-btn]")).to_be_focused()
        c2.unroute_all(behavior="ignoreErrors"); c2.close()
    print("PASS editor: paste (plain, rich, Word, Docs, web, address over selection), toggles, list keys, Tab rule, shortcut sheet")


with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"
    br = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
    errs = []

    # guest: sign in first (302 to Discord login), nothing rendered
    c = ctx_for(br, 1280); pg = c.new_page()
    seen = []
    pg.on("response", lambda r: seen.append((r.status, r.headers.get("location", ""))) if urlsplit(r.url).path == "/blog/admin" else None)
    pg.goto(f"https://{H}/blog/admin", wait_until="commit")
    assert seen and seen[0][0] == 302 and seen[0][1].startswith("/auth/discord/login"), seen
    c.unroute_all(behavior="ignoreErrors"); c.close()
    # signed in, not admin: the 404 window
    if OTHER:
        c = ctx_for(br, 1280, OTHER); pg = c.new_page()
        r = pg.goto(f"https://{H}/blog/admin", wait_until="load")
        assert r.status == 404 and pg.locator(".win.focus .nf").count() == 1 and pg.locator(".ed").count() == 0, r.status
        c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS editor: guest -> sign-in, non-admin -> 404 window")

    # admin: new post, autosave, preview, tags, publish
    c = ctx_for(br, 1280, ADMIN); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    r = pg.goto(f"https://{H}/blog/admin", wait_until="load")
    assert r.status == 200 and "no-store" in (r.headers.get("cache-control") or "")
    win = pg.locator('.win[aria-label="Editor"]')
    win.locator("[data-new]").wait_for()
    assert win.locator(".edtop [data-publish]").is_hidden() and win.locator(".edtop [data-plink]").is_hidden()
    win.locator("[data-new]").click()
    win.locator("[name=title]").wait_for(state="visible")
    pid = urlsplit(pg.url).path.rsplit("/", 1)[-1]
    assert urlsplit(pg.url).path.startswith("/blog/admin/") and len(pid) == 36, pg.url
    watch_changes(pg)
    find_and_replace(pg, win)
    win.locator("[name=title]").fill("Editor im Fenster")
    win.locator("[name=slug]").fill("editor-im-fenster")
    win.locator("[name=summary]").fill("Der Editor als NwebOS-Fenster.")
    body = win.locator("[name=body]")
    body.fill("## Erster Teil\n\nText im Fenster.\n\n<img src=x onerror=alert(1)>")
    body.evaluate("t => { const i = t.value.indexOf('Fenster'); t.setSelectionRange(i, i + 7); }")
    win.locator('[data-md-ins="0"]').click()
    assert "Text im **Fenster**." in body.input_value(), "formatting preserves the selection"
    win.locator("[data-tagin]").fill("nwebos"); win.locator("[data-tagin]").press("Enter")
    pg.wait_for_function("() => /Automatisch gespeichert/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    assert pg.evaluate("publicChanges") == [], "saving a draft must not refresh public windows"
    win.locator("[data-wide]").click()
    expect(win.locator("[data-reading-title]")).to_have_text("Editor im Fenster")
    expect(win.locator("[data-rendered] h2").first).to_contain_text("Erster Teil")
    assert body.is_hidden() and win.locator("[data-rendered] img[onerror]").count() == 0
    pg.keyboard.press("Escape")
    expect(body).to_be_focused()
    english = ctx_for(br, 1280, ADMIN)
    en_page = english.new_page()
    en_page.goto(f"https://{H}/en/blog/admin/{pid}")
    en_page.locator(".ed [name=title]").wait_for()
    assert en_page.locator(".ed select[name=category]").count() == 0
    assert en_page.locator(".ed [data-tagin]").get_attribute("placeholder") == "Topic + Enter"
    assert en_page.locator(".ed [data-ep=w]").inner_text() == "Write"
    assert "nwebos" in en_page.locator(".ed .tagsin").inner_text()
    assert "Summer Edition" not in en_page.content()
    english.unroute_all(behavior="ignoreErrors"); english.close()
    # Design QA #119 1b: DE/EN carry aria-pressed; a draft offers no "Zurück zu Entwurf"/"Zurückziehen"
    assert win.locator('[data-lang="de"]').get_attribute("aria-pressed") == "true" and win.locator('[data-lang="en"]').get_attribute("aria-pressed") == "false"
    assert win.locator("[data-status=draft]").is_hidden() and win.locator("[data-status=withdrawn]").is_hidden()
    # F5 and a deep link (with an editor window saved in localStorage by an earlier version): the editor mounts, no error
    pg.evaluate("(id) => localStorage.setItem('nwebos.wins', JSON.stringify([{k:'blog-edit',p:'/blog/admin/'+id,x:100,y:40,w:900,h:560,z:5}]))", pid)
    perr = []; pg.on("pageerror", lambda e: perr.append(str(e)))
    pg.reload(wait_until="load")
    win = pg.locator('.win[aria-label="Editor"]'); win.locator("[name=title]").wait_for(state="visible", timeout=10000)
    assert win.locator("[name=title]").input_value() == "Editor im Fenster" and pg.locator('.win[aria-label="Editor"]').count() == 1 and not perr, perr
    assert "braucht JavaScript" not in win.inner_text()
    assert "#nwebos" in win.locator("[data-tags]").inner_text()
    assert "Wörter" in win.locator("[data-wc]").inner_text()
    shot(pg, "editor-1280.png")
    watch_changes(pg)
    win.locator(".edtop [data-publish]").click()
    pg.wait_for_function("() => document.querySelector('[data-pill]').textContent === 'Veröffentlicht'", timeout=10000)
    assert win.locator("[data-status=draft]").is_visible() and win.locator("[data-status=withdrawn]").is_visible(), "published: back to draft / withdraw"
    expect(win.locator(".edlive")).to_be_visible()
    assert pg.evaluate("publicChanges") == [True]
    slug = win.locator("[name=slug]")
    slug.fill("editor-im-fenster-neu")
    slug.press("Control+s")
    pg.wait_for_function("() => publicChanges.length === 2")
    win.locator("[data-ep=l]").click()
    live = win.locator("[data-rows] tr", has_text="Editor im Fenster").locator("[data-live]")
    expect(live).to_have_attribute("href", "/blog/editor-im-fenster-neu")
    assert live.get_attribute("data-fresh") is not None
    win.locator("[data-ep=w]").click()
    slug.fill("editor-im-fenster")
    slug.press("Control+s")
    pg.wait_for_function("() => publicChanges.length === 3")
    assert pg.evaluate("publicChanges") == [True] * 3, "public saves emit a plain notification, no post data"
    # the published post is the reader window
    pub = c.new_page()
    rp = pub.goto(f"https://{H}/blog/editor-im-fenster", wait_until="load")
    assert rp.status == 200 and pub.locator("#app-blog-post article h1").inner_text() == "Editor im Fenster"   # a public post is an article page for reader views (blog-article-ui.py); the window is ?view=desktop
    pub.close()
    print("PASS editor: new post, autosave, sanitised preview, tags, publish, post address in the window")

    shortcuts_check(pg, win, c, br)

    # pictures in the text: toolbar button -> dialog -> upload -> Markdown at the cursor; paste opens the same dialog
    body = win.locator("[name=body]")
    body.fill("Vorher.\n\nNachher.")
    body.evaluate("t => t.setSelectionRange(8, 8)")
    win.locator('[data-md-ins="5"]').click()
    dlg = win.locator("[data-img-dialog]")
    expect(dlg).to_be_visible()
    expect(dlg.locator("[data-img-apply]")).to_be_disabled()
    dlg.locator("[data-img-file]").set_input_files({"name": "foto.png", "mimeType": "image/png", "buffer": png(40, 30, (200, 80, 40))})
    expect(dlg.locator("[data-img-apply]")).to_be_enabled(timeout=10000)
    expect(dlg.locator("[data-img-preview]")).to_be_visible()
    dlg.locator("[data-img-alt]").fill("Ein roter Test [Bild]")
    shot(pg, "editor-picture-dialog-1280.png")
    dlg.locator("[data-img-apply]").click()
    expect(dlg).to_be_hidden(timeout=10000)
    text = body.input_value()
    m = re.search(r"!\[Ein roter Test  Bild\]\(/api/img/([0-9a-f]{64})\)", text)
    assert m and text.startswith("Vorher.\n\n!["), ("picture inserted on its own paragraph", text)
    assert text.endswith(")\n\nNachher.") or ")\n\nNachher." in text, text
    expect(body).to_be_focused()
    key = m.group(1)
    win.locator("[data-wide]").click()
    img = win.locator("[data-rendered] img")
    expect(img).to_have_attribute("src", f"/api/img/{key}")
    pg.wait_for_function("() => { const i = document.querySelector('[data-rendered] img'); return i && i.complete && i.naturalWidth === 40; }", timeout=10000)
    pg.keyboard.press("Escape")
    # paste: a clipboard image opens the dialog with the picture already prepared; Escape cancels and writes nothing
    before = body.input_value()
    body.evaluate("""t => { const c = document.createElement('canvas'); c.width = 8; c.height = 8; const x = c.getContext('2d'); x.fillStyle = '#2a6'; x.fillRect(0,0,8,8);
        return new Promise(done => c.toBlob(b => { const d = new DataTransfer(); d.items.add(new File([b], 'clip.png', {type: 'image/png'}));
        t.dispatchEvent(new ClipboardEvent('paste', {clipboardData: d, bubbles: true, cancelable: true})); done(); }, 'image/png')); }""")
    expect(dlg).to_be_visible()
    expect(dlg.locator("[data-img-apply]")).to_be_enabled(timeout=10000)
    pg.keyboard.press("Escape")
    expect(dlg).to_be_hidden()
    assert body.input_value() == before, "cancelling inserts nothing"
    # text copied from Word, Excel or a web page brings a rendered picture along: the text is pasted, no dialog
    kept = body.evaluate("""t => { const c = document.createElement('canvas'); c.width = 8; c.height = 8;
        return new Promise(done => c.toBlob(b => { const d = new DataTransfer(); d.items.add(new File([b], 'cells.png', {type: 'image/png'})); d.setData('text/plain', 'Zelle A1');
        const e = new ClipboardEvent('paste', {clipboardData: d, bubbles: true, cancelable: true}); t.dispatchEvent(e); done(!e.defaultPrevented); }, 'image/png')); }""")
    assert kept, "a paste with text is left to the browser"
    pg.wait_for_timeout(200); expect(dlg).to_be_hidden()
    # a non-image file dropped on the text is refused with a message, not opened by the browser
    pg.wait_for_function("() => /✓/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    pg.wait_for_timeout(2500)
    body.evaluate("""t => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a.txt', {type: 'text/plain'})); t.dispatchEvent(new DragEvent('drop', {dataTransfer: d, bubbles: true, cancelable: true})); }""")
    expect(win.locator("[data-as]")).to_contain_text("kein Bild")
    # the post is live and autosaves: a visitor sees the picture (cached for a day), a draft's picture stays private
    win.locator(".edtop [data-savebtn]").click()
    pg.wait_for_function("() => /✓/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    anon = ctx_for(br, 1280); ap = anon.new_page()
    ap.goto(f"https://{H}/blog/editor-im-fenster", wait_until="load")
    shown = ap.locator(f'#app-blog-post img[src="/api/img/{key}"]')
    expect(shown).to_have_count(1)
    ap.wait_for_function("k => { const i = document.querySelector('#app-blog-post img[src=\"/api/img/' + k + '\"]'); return i && i.complete && i.naturalWidth === 40; }", arg=key, timeout=10000)
    anon.unroute_all(behavior="ignoreErrors"); anon.close()
    print("PASS editor: picture button, upload, Markdown at the cursor, paste dialog, preview, public post shows it")

    # history (migration 0034): the text the first saves replaced is kept; compare against the editor, restore in two clicks
    win.locator("[data-history]").click()
    hist = win.locator("[data-hist]")
    expect(hist).to_be_visible()
    items = hist.locator("[data-hist-list] button")
    expect(items).to_have_count(1)
    expect(items.first).to_be_focused()
    assert win.locator(".split").is_hidden() and win.locator("[data-history]").get_attribute("aria-expanded") == "true"
    items.first.click()
    expect(hist.locator("[data-hist-diff] .ln[data-t]").first).to_be_visible()
    assert hist.locator("[data-hist-diff] ins.ln").count() + hist.locator("[data-hist-diff] del.ln").count() >= 1, "the diff marks added and removed lines"
    kept = pg.evaluate("""async (id) => { const l = await (await fetch('/api/blog/admin/versions?post=' + id)).json(); return (await (await fetch('/api/blog/admin/versions/' + l.versions[0].id)).json()).body; }""", pid)
    assert "Fenster" in kept, kept
    shot(pg, "editor-history-1280.png")
    pg.keyboard.press("Escape")
    expect(hist).to_be_hidden(); expect(win.locator("[data-history]")).to_be_focused()
    win.locator("[data-history]").click(); items.first.click()
    win.locator("[data-hist-restore]").click()
    expect(win.locator("[data-hist-restore]")).to_contain_text("Ja, wiederherstellen")   # a live post is public on save: asks once more
    win.locator("[data-hist-restore]").click()
    expect(hist).to_be_hidden()
    assert win.locator("[name=body]").input_value() == kept, "the kept text is back in the editor"
    pg.wait_for_function("() => /Fassung vom .* wiederhergestellt|Automatisch gespeichert|Gespeichert/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    pg.wait_for_timeout(600)
    win.locator("[data-history]").click()
    expect(hist.locator("[data-hist-list] button")).to_have_count(2)   # the text the restore replaced is in the history too, so it can be undone
    win.locator("[data-hist-close]").click()
    expect(win.locator("[name=body]")).to_be_visible()
    print("PASS editor: history lists the kept versions, diff against the editor, Escape closes, restore asks twice and is itself a save")

    # writing comfort: outline beside the text (click to jump), preview beside the text with its own switch, focus mode
    body = win.locator("[name=body]")
    long_text = "# Titel\n\n" + "\n\n".join(["Absatz %d. " % i + "Wort " * 40 for i in range(30)]) + "\n\n## Zweiter Teil\n\nText davor.\n\n```\n# kein Kapitel\n```\n\n### Unterpunkt\n\n" + "\n\n".join(["Ende %d. " % i + "Wort " * 40 for i in range(10)])
    body.fill(long_text)
    outline_btn = win.locator("[data-outline-btn]")
    expect(win.locator("[data-outline]")).to_be_visible()   # wide window: beside the text
    assert outline_btn.get_attribute("aria-expanded") == "true"
    expect(win.locator("[data-outline-list] button")).to_have_text(["Titel", "Zweiter Teil", "Unterpunkt"])   # a # inside a code fence is no heading
    assert win.locator("[data-outline-close]").is_hidden(), "beside the text there is no close button"
    pg.wait_for_function("() => document.querySelector('[data-rendered] h2')", timeout=10000)
    body.evaluate("t => { t.scrollTop = 0; }"); win.locator("[data-pv]").evaluate("e => { e.scrollTop = 0; }"); pg.wait_for_timeout(100)
    before = body.evaluate("t => t.scrollTop")
    win.locator("[data-outline-list] button", has_text="Zweiter Teil").click()
    expect(body).to_be_focused()
    assert body.evaluate("t => t.scrollTop") > before + 100, "the click scrolled the text"
    assert body.evaluate("t => t.value.slice(0, t.selectionStart).split('\\n').pop()") == "## Zweiter Teil", "the caret stands at the heading"
    assert win.locator("[data-pv]").evaluate("e => e.scrollTop") > 50, "the preview beside the text went there too"
    shot(pg, "editor-outline-1280.png")
    outline_btn.click(); expect(win.locator("[data-outline]")).to_be_hidden(); assert outline_btn.get_attribute("aria-expanded") == "false"
    outline_btn.click(); expect(win.locator("[data-outline]")).to_be_visible()
    # the preview beside the text: switch it off and no render request is made while typing
    renders = []; pg.on("request", lambda r: renders.append(r.url) if r.url.endswith("/api/blog/admin/render") else None)
    pvt = win.locator("[data-pvtoggle]"); assert pvt.get_attribute("aria-pressed") == "true"
    pvt.click(); expect(win.locator("[data-pv]")).to_be_hidden(); assert pvt.get_attribute("aria-pressed") == "false"
    body.press("End"); body.type(" mehr"); pg.wait_for_timeout(900)
    assert not renders, ("preview off: no render request", renders)
    pvt.click(); expect(win.locator("[data-pv]")).to_be_visible()
    pg.wait_for_function("() => document.querySelector('[data-rendered]').textContent.includes('mehr')", timeout=10000)
    # focus mode: only the text; Esc leaves; the toolbar is there on keyboard focus
    win.locator("[data-focus-btn]").click()
    assert win.locator(".ed").get_attribute("data-focus") is not None and win.locator("[data-focus-btn]").get_attribute("aria-pressed") == "true"
    expect(win.locator("[data-focus-exit]")).to_be_visible(); expect(body).to_be_focused()
    for sel in (".meta", "[data-pv]", ".edbar", "[data-outline]", ".edtop [data-publish]"):
        assert win.locator(sel).first.is_hidden(), ("hidden in focus mode", sel)
    box = body.bounding_box(); wb = win.locator(".edmain").bounding_box()
    assert abs((box["x"] + box["width"] / 2) - (wb["x"] + wb["width"] / 2)) < 4 and box["width"] < wb["width"] - 100, ("the text is centred", box, wb)
    pg.mouse.move(640, 600); body.focus(); pg.wait_for_timeout(350)
    assert win.locator(".tool").evaluate("e => getComputedStyle(e).opacity") == "0", "the toolbar rests invisible until hover or focus"
    win.locator(".tool").hover(); pg.wait_for_timeout(350); assert win.locator(".tool").evaluate("e => getComputedStyle(e).opacity") == "1", "and shows on hover"
    pg.mouse.move(640, 600); body.focus(); pg.wait_for_timeout(350)
    win.locator("[data-find]").focus(); pg.wait_for_timeout(350); assert win.locator(".tool").evaluate("e => getComputedStyle(e).opacity") == "1", "the toolbar shows on keyboard focus"
    shot(pg, "editor-focus-1280.png")
    body.focus(); body.press("Control+f"); expect(win.locator("[data-find-pane]")).to_be_visible()
    pg.keyboard.press("Escape"); assert win.locator(".ed").get_attribute("data-focus") is not None, "Esc closes the find bar first"
    body.focus(); pg.keyboard.press("Escape")
    assert win.locator(".ed").get_attribute("data-focus") is None; expect(body).to_be_focused()
    body.press("Alt+Shift+F"); assert win.locator(".ed").get_attribute("data-focus") is not None
    win.locator("[data-focus-exit]").click(); assert win.locator(".ed").get_attribute("data-focus") is None
    # reduced motion: no transition on the toolbar
    pg.emulate_media(reduced_motion="reduce"); win.locator("[data-focus-btn]").click()
    assert win.locator(".tool").evaluate("e => parseFloat(getComputedStyle(e).transitionDuration) === 0")
    win.locator("[data-focus-exit]").click(); pg.emulate_media(reduced_motion="no-preference")
    print("PASS editor: outline beside the text (click jumps, code fences ignored), preview switch saves requests, focus mode (centred, toolbar on focus, Esc, reduced motion)")

    # a stale second tab: the other tab saved first, this one gets the conflict banner and writes nothing
    c2 = ctx_for(br, 1280, ADMIN); pg2 = c2.new_page()
    pg2.goto(f"https://{H}/blog/admin/{pid}", wait_until="load")
    w2 = pg2.locator('.win[aria-label="Editor"]'); w2.locator("[name=body]").wait_for(state="visible")
    win.locator("[name=body]").fill("## Erster Teil\n\nNeuer Text aus Tab 1.")
    pg.wait_for_function("() => /Automatisch gespeichert/.test(document.querySelector('[data-as]').textContent) && !/Ungespeichert/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    pg.wait_for_timeout(1800)
    watch_changes(pg2)
    w2.locator("[name=body]").fill("Alter Tab überschreibt?")
    w2.locator("[data-conflict]").wait_for(state="visible", timeout=10000)
    assert pg2.evaluate("publicChanges") == [], "no public notification for a failed save"
    shot(pg2, "x-editor-conflict-1280.png")
    w2.locator("[data-reload]").click()
    pg2.wait_for_function("() => document.querySelector('[name=body]').value.includes('Neuer Text aus Tab 1')", timeout=10000)
    assert w2.locator("[data-conflict]").is_hidden()
    # second round: tab 1 saves again, tab 2 conflicts and keeps its own version on purpose
    win.locator("[name=body]").fill("## Erster Teil\n\nZweiter Text aus Tab 1.")
    pg.wait_for_timeout(2500)
    w2.locator("[name=body]").fill("## Erster Teil\n\nMeine Fassung aus Tab 2.")
    w2.locator("[data-conflict]").wait_for(state="visible", timeout=10000)
    w2.locator("[data-keep]").click()
    pg2.wait_for_function("() => /Automatisch gespeichert/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    check = c2.new_page(); check.goto(f"https://{H}/blog/admin/{pid}", wait_until="load")
    check.wait_for_function("() => (document.querySelector('[name=body]') || {}).value === '## Erster Teil\\n\\nMeine Fassung aus Tab 2.'", timeout=10000)
    c2.unroute_all(behavior="ignoreErrors"); c2.close()
    print("PASS editor: stale tab gets the conflict banner; Neu laden shows the newer text; meine Fassung behalten stores it")

    # list tab
    win.locator('[data-ep="l"]').click()
    assert win.locator("[data-rows] tr", has_text="Editor im Fenster").locator(".pill").inner_text() == "Veröffentlicht"
    other = win.locator("[data-rows] [data-edit]:not([data-edit='%s'])" % pid).first.get_attribute("data-edit")
    # list (feat-blog-editor): status filter with counts, title/tag search, Zurückziehen on a published row
    pg.goto(f"https://{H}/blog/admin/{pid}", wait_until="load")   # fresh base (tab 2 saved meanwhile)
    win = pg.locator('.win[aria-label="Editor"]'); win.locator("[name=body]").wait_for(state="visible"); win.locator('[data-ep="l"]').click()
    watch_changes(pg)
    order = win.locator("[data-order]")
    order.select_option("az")
    assert win.locator("[data-rows] td:first-child b").evaluate_all("""rows => {
        const labels = rows.map(b => b.textContent);
        return labels.length >= 2 && labels.every((s, i) => !i ||
          labels[i-1].localeCompare(s, "de", { numeric:true, sensitivity:"base" }) <= 0);
    }""")
    order.select_option("recent")
    win.locator('.lfil [data-lf="published"]').click()
    assert all(x.inner_text() == "Veröffentlicht" for x in win.locator("[data-rows] .pill").all()) and int(win.locator('[data-lc="published"]').inner_text()) >= 1
    win.locator("[data-ls]").fill("nwebos")   # the tag of this test's post
    assert win.locator("[data-rows] tr", has_text="Editor im Fenster").count() == 1 and win.locator("[data-rows] tr").count() == 1
    win.locator("[data-rows] tr", has_text="Editor im Fenster").locator('[data-row-status="withdrawn"]').click()
    pg.wait_for_function("() => /Zurückgezogen/.test(document.querySelector('[data-pill]').textContent)", timeout=10000)
    expect(win.locator("[data-live]")).to_have_count(0)
    assert pg.evaluate("publicChanges") == [True], "withdrawal refreshes the public list"
    win.locator('[data-ep="l"]').click(); win.locator("[data-ls]").fill(""); win.locator('.lfil [data-lf=""]').click()
    win.locator("[data-rows] tr", has_text="Editor im Fenster").locator('[data-row-status="published"]').click()
    pg.wait_for_function("() => /Veröffentlicht/.test(document.querySelector('[data-pill]').textContent)", timeout=10000)
    assert pg.evaluate("publicChanges") == [True, True], "republishing refreshes the public list"
    # a failed create says so readably and the button stays usable (Design QA #119 1b)
    pg.route("**/api/blog/admin/posts", lambda r: r.fulfill(status=500, body='{"error":"x"}') if r.request.method == "POST" else r.fallback())
    win.locator("[data-new]").click()
    pg.wait_for_function("() => /nochmal versuchen/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    assert win.locator("[data-new]").is_enabled() and ": x" not in win.locator("[data-as]").inner_text()
    pg.unroute("**/api/blog/admin/posts")

    # Gatekeeper #119 (2): a failed save keeps the post open; Bearbeiten and + Neuer Beitrag wait for it
    win.locator('[data-ep="w"]').click()
    pg.route("**/api/blog/admin/posts/%s" % pid, lambda r: r.abort() if r.request.method == "PUT" else r.fallback())
    win.locator("[name=body]").fill("## Erster Teil\n\nOffline geschrieben.")
    pg.wait_for_function("() => /offline/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    win.locator('[data-ep="l"]').click(); win.locator("[data-rows] [data-edit='%s']" % other).click()
    pg.wait_for_function("() => /Erst speichern/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    assert urlsplit(pg.url).path.endswith(pid), "still on the unsaved post"
    win.locator("[data-new]").click(); pg.wait_for_timeout(600)
    assert urlsplit(pg.url).path.endswith(pid), "+ Neuer Beitrag waits for the unsaved text"
    # (3) closing the window keeps the unsent text; the next open offers it back
    win.locator(".wb.x").click()
    pg.unroute("**/api/blog/admin/posts/%s" % pid)
    pg.goto(f"https://{H}/blog/admin/{pid}", wait_until="load")
    win = pg.locator('.win[aria-label="Editor"]'); win.locator("[data-draft]").wait_for(state="visible", timeout=10000)
    win.locator("[data-draft-restore]").click()
    # the draft saves on the base it was written on: unchanged post -> saved; changed meanwhile -> 409 banner, keep on purpose
    assert win.locator("[name=body]").input_value().endswith("Offline geschrieben.")
    pg.wait_for_function("() => !document.querySelector('[data-conflict]').hidden || /Automatisch gespeichert/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    if win.locator("[data-conflict]").is_visible():
        win.locator("[data-keep]").click()
    pg.wait_for_function("() => document.querySelector('[name=body]').value.includes('Offline geschrieben') && /Automatisch gespeichert/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    assert win.locator("[data-draft]").is_hidden()
    # (4) another post's address in the same window: the module mounts again (no JS placeholder, no dead editor)
    pg.evaluate("(id) => { const a = document.createElement('a'); a.href = '/blog/admin/' + id; a.id = 'gotoB'; document.querySelector('#desk').appendChild(a); }", other)
    pg.locator("#gotoB").dispatch_event("click")
    pg.wait_for_function("(id) => location.pathname.endsWith(id) && document.querySelector('.win[aria-label=\"Editor\"] [name=body]') && !/braucht JavaScript/.test(document.querySelector('.win[aria-label=\"Editor\"] .wc').textContent)", arg=other, timeout=10000)
    pg.locator('.win[aria-label="Editor"] [name=body]').wait_for(state="visible", timeout=10000)
    assert pg.locator('.win[aria-label="Editor"]').count() == 1 and "/" + other in urlsplit(pg.url).path
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS editor: failed save blocks Bearbeiten/Neu, unsent text survives the close, another post's address remounts the editor")

    # (1) signed out with a saved editor window: the desktop stays, no trip to the Discord login
    c = ctx_for(br, 1280); pg = c.new_page()
    pg.add_init_script("localStorage.setItem('nwebos.wins', JSON.stringify([{k:'blog-edit',p:'/blog/admin/%s',x:100,y:40,w:900,h:560,z:5}]))" % pid)
    pg.goto(f"https://{H}/", wait_until="load"); pg.wait_for_timeout(1500)
    assert urlsplit(pg.url).netloc == H and urlsplit(pg.url).path == "/" and pg.locator("#desk").is_visible() and pg.locator('.win[aria-label="Editor"]').count() == 0, pg.url
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS editor: a saved editor window is never restored (signed out: desktop, not the login)")

    # ---- one editor for writing too: a short text and a chapter in the same window, the same toolbar and shortcuts ----
    c = ctx_for(br, 1280, ADMIN); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"https://{H}/blog/admin", wait_until="load")
    api = lambda m, path, body=None: pg.evaluate("([m, p, b]) => fetch(p, { method: m, credentials: 'include', headers: b ? { 'content-type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined }).then(r => r.json())", [m, path, body])
    win = pg.locator('.win[aria-label="Editor"]'); win.locator("[data-new-kind=short]").wait_for(timeout=10000)
    ser = api("POST", "/api/admin/series", {"slug": "editor-test-reihe", "title_de": "Editor-Testreihe", "status": "live"})["item"]
    pg.reload(wait_until="load"); win = pg.locator('.win[aria-label="Editor"]'); win.locator("[data-new-kind=short]").wait_for(timeout=10000)
    win.locator("[data-new-kind=short]").click(); win.locator("[name=title]").wait_for(state="visible", timeout=10000)
    wid = urlsplit(pg.url).path.rsplit("/", 1)[-1]
    assert urlsplit(pg.url).path.endswith("/blog/admin/writing/" + wid) and wid.isdigit(), pg.url
    # the same toolbar as a post, details with kind, series and chapter instead of summary, cover and preview link
    assert win.locator("[data-md-ins]").count() == 10 and win.locator("[data-find]").is_visible()
    assert win.locator("[name=summary]").is_hidden() and win.locator("[data-ed-cover]").is_hidden() and win.locator(".edtop [data-plink]").is_hidden() and win.locator("[data-rotate]").is_hidden()
    assert win.locator("[data-kind]").is_visible() and win.locator('[data-k="short"]').get_attribute("aria-pressed") == "true" and win.locator("[data-chf]").is_hidden() and win.locator("[data-serf]").is_hidden()
    assert win.locator(".edtop [data-savebtn]").is_enabled() and win.locator("[name=title]").evaluate("e => document.activeElement === e")
    win.locator("[name=title]").fill("Editor Kurztext")
    assert win.locator("[name=slug]").input_value() == "editor-kurztext", "the address follows the title of a new draft"
    body = win.locator("[name=body]")
    body.fill("Ein Anfang mit Wort.")
    body.evaluate("t => { const i = t.value.indexOf('Wort'); t.setSelectionRange(i, i + 4); }")
    body.press("Control+b"); assert body.input_value() == "Ein Anfang mit **Wort**."
    body.evaluate("t => { const i = t.value.indexOf('Anfang'); t.setSelectionRange(i, i + 6); }")
    body.press("Control+k"); assert "[Anfang](https://)" in body.input_value()
    body.fill("Ein Anfang mit Wort. Und Nils.*[] und nils.*[]")
    find_and_replace(pg, win)
    body.fill("Ein Anfang mit Wort. Zweiter Satz.")
    pg.wait_for_function("() => /Automatisch gespeichert/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=10000)
    expect(win.locator("[data-wc]")).to_contain_text("6 Wörter")
    row = api("GET", f"/api/admin/writing/{wid}")["item"]
    assert row["status"] == "draft" and row["kind"] == "short" and row["slug"] == "editor-kurztext" and row["body_de"] == "Ein Anfang mit Wort. Zweiter Satz.", row
    win.locator("[data-wide]").click(); expect(win.locator("[data-reading-title]")).to_have_text("Editor Kurztext"); pg.keyboard.press("Escape")
    # a short text becomes a chapter in the details; the series and the next number are filled in
    win.locator('[data-k="story"]').click()
    expect(win.locator("[data-chf]")).to_be_visible(); win.locator("select[name=series]").select_option(value=str(ser["id"]))
    assert win.locator("[name=chapter]").input_value() == "1", "next free chapter number"
    pg.wait_for_function("() => /Automatisch gespeichert/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=10000)
    row = api("GET", f"/api/admin/writing/{wid}")["item"]
    assert row["kind"] == "story" and row["series_id"] == ser["id"] and row["chapter"] == 1, row
    # publish: the series is live, so the chapter goes live
    win.locator(".edtop [data-publish]").click()
    pg.wait_for_function("() => document.querySelector('[data-pill]').textContent === 'Veröffentlicht'", timeout=10000)
    expect(win.locator(".edlive")).to_contain_text("Strg+S"); assert win.locator("[data-status=withdrawn]").is_hidden() and win.locator("[data-status=draft]").is_visible()
    # live: typing is not sent, Speichern or Strg+S sends it
    body.fill("Ein Anfang mit Wort. Dritter Satz.")
    expect(win.locator("[data-as]")).to_contain_text("Strg+S"); pg.wait_for_timeout(2200)
    assert api("GET", f"/api/admin/writing/{wid}")["item"]["body_de"] == "Ein Anfang mit Wort. Zweiter Satz.", "a live text is not autosaved"
    win.locator(".edtop [data-savebtn]").click()
    pg.wait_for_function("() => /Gespeichert/.test(document.querySelector('.win.focus [data-as]').textContent) && !/Strg/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=10000)
    assert api("GET", f"/api/admin/writing/{wid}")["item"]["body_de"].endswith("Dritter Satz.")
    shot(pg, "editor-writing-1280.png")
    # unsent text of a live item survives a reload: Wiederherstellen brings it back, Verwerfen drops it
    body.fill("Ein Anfang mit Wort. Vierter Satz, nur lokal.")
    pg.wait_for_timeout(1200)
    pg.on("dialog", lambda d: d.accept())   # the unsent text asks before the page is left
    pg.reload(wait_until="load"); win = pg.locator('.win[aria-label="Editor"]'); win.locator("[data-draft]").wait_for(state="visible", timeout=10000)
    assert win.locator("[name=body]").input_value().endswith("Dritter Satz.")
    win.locator("[data-draft-restore]").click(); expect(win.locator("[name=body]")).to_have_value("Ein Anfang mit Wort. Vierter Satz, nur lokal.")
    assert api("GET", f"/api/admin/writing/{wid}")["item"]["body_de"].endswith("Dritter Satz."), "restoring a live text does not publish it"
    # a second tab changed the item first: Strg+S stops with the conflict banner, Meine Fassung behalten writes on purpose
    api("PATCH", f"/api/admin/writing/{wid}", {"version": api("GET", f"/api/admin/writing/{wid}")["item"]["version"], "body_de": "Fremder Text."})
    win.locator("[name=body]").press("Control+s")
    win.locator("[data-conflict]").wait_for(state="visible", timeout=10000)
    assert api("GET", f"/api/admin/writing/{wid}")["item"]["body_de"] == "Fremder Text.", "a stale tab writes nothing"
    win.locator("[data-keep]").click()
    pg.wait_for_function("() => /Gespeichert/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=10000)
    assert api("GET", f"/api/admin/writing/{wid}")["item"]["body_de"] == "Ein Anfang mit Wort. Vierter Satz, nur lokal."
    # the list shows both kinds with the kind filter; Zurück zu Entwurf takes the chapter offline
    win.locator('[data-ep="l"]').click()
    expect(win.locator("[data-rows] .edkind").first).to_contain_text("Kapitel 1 · Editor-Testreihe"); win.locator("[data-kf]").wait_for(state="visible")
    win.locator("[data-kf]").select_option("story"); assert win.locator("[data-rows] tr").count() >= 1 and all("Kapitel" in x for x in win.locator("[data-rows] .edkind").all_inner_texts())
    win.locator("[data-rows] tr", has_text="Editor Kurztext").locator('[data-row-status="draft"]').click()
    pg.wait_for_timeout(900)
    assert api("GET", f"/api/admin/writing/{wid}")["item"]["status"] == "draft"
    # phone: kind, series and chapter number sit in the details, full width, no horizontal scroll
    for width in (375, 430):
        pc = ctx_for(br, width, ADMIN); pp = pc.new_page(); pp.on("pageerror", lambda e: errs.append(str(e)))
        pp.goto(f"https://{H}/blog/admin/writing/{wid}", wait_until="load")
        pw = pp.locator('.win[aria-label="Editor"]'); pw.locator("[name=body]").wait_for(state="visible", timeout=10000)
        assert pp.evaluate("document.documentElement.scrollWidth") <= width
        # focus mode hides the bottom bar: Save moves to the top, because a published text only saves on Save
        pw.locator("[data-focus-btn]").click(); assert pw.locator(".ed").get_attribute("data-focus") is not None
        sb = pw.locator("[data-savebtn]"); expect(sb).to_be_visible(); bb = sb.bounding_box(); assert bb["height"] >= 44 and bb["width"] >= 44, bb
        pw.locator("[data-focus-exit]").click(); assert pw.locator(".ed").get_attribute("data-focus") is None
        pw.locator('[data-edv="meta"]').click()
        for sel in ("select[name=series]", "[name=chapter]", "[name=slug]"):
            fb = pw.locator(sel).bounding_box(); assert fb["height"] >= 40 and fb["width"] >= width * 0.4, (sel, fb)
        assert pw.locator("[data-kind]").is_visible() and pw.locator("[name=summary]").is_hidden() and pw.locator("[data-ed-cover]").is_hidden()
        assert pp.evaluate("document.documentElement.scrollWidth") <= width
        shot(pp, f"editor-writing-details-{width}.png")
        pc.unroute_all(behavior="ignoreErrors"); pc.close()
    # a chapter needs a title and an address: nothing half-stored, and it says why
    win.locator('[data-ep="w"]').click(); win.locator("[name=title]").fill("")
    expect(win.locator("[data-as]")).to_contain_text("Titel (DE) fehlt")
    win.locator("[name=title]").fill("Editor Kurztext")
    pg.wait_for_function("() => /Automatisch gespeichert/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=10000)
    # delete both again through the editor's own delete, then the series
    win.locator(".edfoot [data-delete-post]").click(); pg.locator(".ask [data-yes]").click()
    pg.wait_for_function("() => /gelöscht/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=10000)
    assert api("GET", f"/api/admin/writing/{wid}").get("error") == "not_found"
    assert api("DELETE", f"/api/admin/series/{ser['id']}", {"version": api("GET", f"/api/admin/series/{ser['id']}")["item"]["version"]}).get("deleted") == 1
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS editor: writing in the same window: toolbar, Strg+B/K, find and replace, details (kind, series, chapter), draft autosave, live save with Strg+S, unsent text restore, conflict, list kinds, phone details")

    # ---- chapter order: drag and drop or the arrows, saved once; the unique chapter index never gets in the way ----
    c = ctx_for(br, 1280, ADMIN); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"https://{H}/blog/admin", wait_until="load")
    api = lambda m, path, body=None: pg.evaluate("([m, p, b]) => fetch(p, { method: m, credentials: 'include', headers: b ? { 'content-type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined }).then(r => r.json())", [m, path, body])
    win = pg.locator('.win[aria-label="Editor"]'); win.locator("[data-new-kind=short]").wait_for(timeout=10000)
    ser = api("POST", "/api/admin/series", {"slug": "editor-order-reihe", "title_de": "Ordnungsreihe", "status": "live"})["item"]
    chs = [api("POST", "/api/admin/writing", {"slug": f"editor-order-{n}", "series_id": ser["id"], "chapter": n, "kind": "story", "title_de": f"Kapitel-{n}", "body_de": "x", "status": "live" if n == 1 else "draft"})["item"] for n in (1, 2, 3, 4)]
    chap = lambda: [x["title_de"] for x in sorted(api("GET", "/api/admin/writing")["items"], key=lambda r: r["chapter"] or 0) if x["series_id"] == ser["id"]]
    pg.reload(wait_until="load"); win = pg.locator('.win[aria-label="Editor"]'); win.locator("[data-order-pane]").wait_for(state="visible", timeout=10000)
    items = win.locator("[data-order-list] li")
    expect(items).to_have_count(4); assert win.locator("[data-order-save]").is_disabled()
    names = lambda: [t.split(":")[1].split(" (")[0].strip() for t in items.evaluate_all("els => els.map(e => e.getAttribute('aria-label'))")]
    assert names() == ["Kapitel-1", "Kapitel-2", "Kapitel-3", "Kapitel-4"], names()
    # arrows: the focus stays on the row, a status line says where it went
    items.nth(2).locator('[data-omove="up"]').click()
    assert names() == ["Kapitel-1", "Kapitel-3", "Kapitel-2", "Kapitel-4"]
    expect(win.locator("[data-order-say]")).to_contain_text("Platz 2 von 4")
    assert win.locator("[data-order-list] li").nth(1).locator('[data-omove="up"]').evaluate("e => e === document.activeElement")
    # keyboard: Alt+ArrowDown on the row
    items.nth(1).focus(); pg.keyboard.press("Alt+ArrowDown"); pg.keyboard.press("Alt+ArrowDown")
    assert names() == ["Kapitel-1", "Kapitel-2", "Kapitel-4", "Kapitel-3"], names()
    # drag and drop: the last one goes to the top
    items.nth(3).drag_to(items.nth(0), target_position={"x": 80, "y": 4})
    assert names()[0] == "Kapitel-3", names()
    assert win.locator("[data-order-save]").is_enabled() and win.locator("[data-order-reset]").is_enabled()
    expect(win.locator("[data-order-warn]")).to_be_visible()   # chapter 1 is published and moves: its address changes
    win.locator("[data-order-reset]").click(); assert names() == ["Kapitel-1", "Kapitel-2", "Kapitel-3", "Kapitel-4"] and win.locator("[data-order-save]").is_disabled()
    assert win.locator("[data-order-warn]").is_hidden()
    items.nth(3).locator('[data-omove="up"]').click(); items.nth(2).locator('[data-omove="up"]').click(); items.nth(1).locator('[data-omove="up"]').click()
    assert names() == ["Kapitel-4", "Kapitel-1", "Kapitel-2", "Kapitel-3"]
    win.locator("[data-order-save]").click()
    expect(win.locator("[data-order-say]")).to_contain_text("Reihenfolge gespeichert")
    assert chap() == ["Kapitel-4", "Kapitel-1", "Kapitel-2", "Kapitel-3"], chap()
    nums = sorted(x["chapter"] for x in api("GET", "/api/admin/writing")["items"] if x["series_id"] == ser["id"]); assert nums == [1, 2, 3, 4], nums
    assert win.locator("[data-order-save]").is_disabled(), "saved: nothing pending"
    # another tab changed the series meanwhile: a stale arrangement is refused and the list reloads
    items.nth(0).locator('[data-omove="down"]').click()
    api("POST", f"/api/admin/series/{ser['id']}/reorder", {"from": [x["id"] for x in sorted([x for x in api("GET", "/api/admin/writing")["items"] if x["series_id"] == ser["id"]], key=lambda r: r["chapter"])], "order": [chs[0]["id"], chs[1]["id"], chs[2]["id"], chs[3]["id"]]})
    win.locator("[data-order-save]").click()
    expect(win.locator("[data-order-say]")).to_contain_text("inzwischen geändert")
    pg.wait_for_function("() => (document.querySelectorAll('[data-order-list] li')[1] || {getAttribute(){}}).getAttribute('aria-label') === 'Kapitel 2: Kapitel-2'", timeout=10000)
    expect(win.locator("[data-order-save]")).to_be_disabled()
    assert names() == ["Kapitel-1", "Kapitel-2", "Kapitel-3", "Kapitel-4"], names()
    shot(pg, "editor-order-1280.png")
    # phone: the arrows are 44px, nothing scrolls sideways
    pc = ctx_for(br, 375, ADMIN); pp = pc.new_page(); pp.on("pageerror", lambda e: errs.append(str(e)))
    pp.goto(f"https://{H}/blog/admin", wait_until="load")
    pw = pp.locator('.win[aria-label="Editor"]'); pw.locator("[data-order-pane]").wait_for(state="visible", timeout=10000)
    assert pp.evaluate("document.documentElement.scrollWidth") <= 375
    small = [b.bounding_box() for b in pw.locator("[data-order-list] button").all() if b.bounding_box()["height"] < 40 or b.bounding_box()["width"] < 40]
    assert not small, ("order arrows below 40px", small)
    assert pw.locator("[data-order-list]").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    shot(pp, "editor-order-375.png")
    pc.unroute_all(behavior="ignoreErrors"); pc.close()
    for ch in api("GET", "/api/admin/writing")["items"]:
        if ch["series_id"] == ser["id"]: api("DELETE", f"/api/admin/writing/{ch['id']}", {"version": ch["version"]})
    api("DELETE", f"/api/admin/series/{ser['id']}", {"version": api("GET", f"/api/admin/series/{ser['id']}")["item"]["version"]})
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS editor: chapter order by arrows, Alt+arrows and drag and drop, saved once, stale arrangement refused, phone targets")

    # effective hit area (an absolute ::after overlay counts, tap rule (c)) and text contrast, as in nwebos-phone-ui.py
    HIT = r"""(sels) => { const out = []; for (const s of sels) for (const el of document.querySelectorAll(s)) { if (!el.offsetParent) continue; const r = el.getBoundingClientRect(); let L = r.left, T = r.top, R = r.right, B = r.bottom;
      const c = getComputedStyle(el, "::after"); if (c.content !== "none" && c.position === "absolute") { L += parseFloat(c.left) || 0; T += parseFloat(c.top) || 0; R -= parseFloat(c.right) || 0; B -= parseFloat(c.bottom) || 0; }
      if (R - L < 40 || B - T < 40) out.push([s, (el.getAttribute("aria-label") || el.textContent).trim().slice(0, 20), Math.round(R - L) + "x" + Math.round(B - T)]); } return out; }"""
    CONTRAST = r"""(sels) => { const L = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
      const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const a = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); if (c.startsWith("rgb(") || (a[3] || 0) > 0.5) return c; } return "rgb(255,255,255)"; };
      const out = []; for (const s of sels) for (const el of document.querySelectorAll(s)) { if (!el.offsetParent || !(el.textContent.trim() || el.value)) continue; const a = L(getComputedStyle(el).color), b = L(bg(el)); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (r < 4.5) out.push([s, (el.textContent || el.value).trim().slice(0, 30), r.toFixed(2)]); } return out; }"""
    # phone (Planner 07.11.): one column, full-width fields, Text/Vorschau tabs, status + Veröffentlichen in a sticky
    # bottom bar, DE/EN segmented, no horizontal scroll; 375 and 430, day and night
    for width in (375, 430):
        for night in (False, True):
            c = ctx_for(br, width, ADMIN, night); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(f"https://{H}/blog/admin/{pid}", wait_until="load")
            win = pg.locator('.win[aria-label="Editor"]'); win.locator("[name=body]").wait_for(state="visible")
            # Server preferences win over localStorage for the owner. Apply this
            # contrast case after /api/me settles, without changing the account.
            pg.wait_for_function("() => !!window.__me?.user")
            pg.evaluate("theme => document.documentElement.dataset.theme = theme", "summer-night" if night else "summer-day")
            assert pg.locator(".win.focus").bounding_box()["width"] == width and pg.evaluate("document.documentElement.scrollWidth") <= width, "no horizontal scroll"
            bar = win.locator(".edbar")
            assert bar.is_visible() and bar.locator("[data-publish]").is_visible() and win.locator(".edtop [data-publish]").is_hidden(), "actions in the bottom bar"
            wb = pg.locator(".win.focus").bounding_box(); bb = bar.bounding_box()
            assert abs((bb["y"] + bb["height"]) - (wb["y"] + wb["height"])) <= 8, ("bar sits at the bottom of the window", bb, wb)
            # Schreiben: title + text; the bar offers Entwurf speichern + Veröffentlichen (feat-blog-editor phone)
            tw = win.locator("[name=title]").bounding_box(); assert tw["height"] >= 40 and tw["width"] >= width - 40, ("title full width", tw)
            assert win.locator("[data-tags]").is_hidden() and win.locator("[name=category]").count() == 0 and bar.locator("[data-savenow]").is_visible()
            name = f"editor-{'night' if night else 'day'}-{width}"
            # Design QA #119 round 3: the bar's buttons stay on one line; the tabs are 40px; footer links have a separator
            for bt in bar.locator(".xpbtn").all():
                if bt.is_visible():
                    assert bt.evaluate("e => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects().length <= 1 && e.getBoundingClientRect().height <= 48; }"), ("bar button wraps", bt.inner_text(), width)
            small = pg.evaluate(HIT, [".win.focus .tabs button", ".win.focus .wt .wb", ".win.focus .segm button"])
            assert not small, ("tap targets below 40px", width, small)
            toggle = win.locator("[data-format]")
            toggle.click()
            assert win.locator(".edtools").is_visible()
            assert win.locator(".tool").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
            assert not pg.evaluate(HIT, [".win.focus [data-format]", ".win.focus .edtools button"])
            pg.keyboard.press("Escape")
            assert toggle.is_visible() and toggle.get_attribute("aria-expanded") == "false"
            win.locator("[data-find]").click()
            win.locator("[data-query]").fill("Offline")
            assert win.locator(".edfind").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
            assert not pg.evaluate(HIT, [".win.focus [data-find]", ".win.focus .edfind button", ".win.focus .edfind input"])
            pg.keyboard.press("Escape")
            expect(win.locator("[name=body]")).to_be_focused()
            # Design QA r4: white on the green buttons and (night) the footer links >= 4.5:1, day and night
            low = pg.evaluate(CONTRAST, [".win.focus .xpbtn.go"] + ([".win.focus .edfoot .lnk"] if night else []))
            assert not low, ("button/link contrast", width, night, low)
            # Beiträge list: the status filter fits the window (wraps), every label readable
            win.locator('.tabs [data-ep="l"]').click(); win.locator(".edl .lfil button").first.wait_for()
            fit = pg.evaluate("(() => { const w = document.querySelector('.win.focus').getBoundingClientRect(); return [...document.querySelectorAll('.win.focus .edl .lfil button')].filter(b => b.offsetParent).every(b => { const r = b.getBoundingClientRect(); return r.right <= w.right + 0.5 && b.scrollWidth <= b.clientWidth + 1; }); })()")
            assert not pg.evaluate(HIT, [".win.focus [data-order]", ".win.focus [data-live]"])
            low = pg.evaluate(CONTRAST, [".win.focus .edl .xpbtn.go", ".win.focus .edl .lfil button", ".win.focus .edl .pill"])
            assert fit and not low, ("list filter fits + contrast", width, night, fit, low)
            if SHOTS: shot(pg, f"editor-list-{'night' if night else 'day'}-{width}.png")
            win.locator('.tabs [data-ep="w"]').click(); win.locator("[name=body]").wait_for(state="visible")
            if night:
                low = pg.evaluate(CONTRAST, [".win.focus .tabs button", ".win.focus .as", ".win.focus .meta .ttl", ".win.focus [name=body]", ".win.focus .edfoot span", ".win.focus .segm button"])
                assert not low, ("editor night contrast", width, low)
                assert pg.evaluate("(() => { const m = getComputedStyle(document.querySelector('.win.focus [name=body]')).backgroundColor.match(/[0-9.]+/g).map(Number); return m[0] + m[1] + m[2] < 150; })()"), "night: the text field is dark"
            shot(pg, name + ".png")
            # Details: address, optional topics, language, summary, preview link
            win.locator('[data-edv="meta"]').click()
            for sel in ("[name=slug]", "[data-tags]", "[name=summary]"):
                fb = win.locator(sel).bounding_box(); assert fb["height"] >= 40 and fb["width"] >= width * 0.5, (sel, fb)
            assert win.locator(".meta .seg [data-lang]").count() == 2 and win.locator(".mplink").is_visible() and win.locator("[name=body]").is_hidden() and win.locator("[name=title]").is_hidden()
            assert pg.evaluate("document.documentElement.scrollWidth") <= width
            small = pg.evaluate(HIT, [".win.focus .tagsin input", ".win.focus .tagsin>span button", ".win.focus .meta .seg button", ".win.focus .mplink"])
            assert not small, ("details tap targets below 40px", width, small)
            if night:
                low = pg.evaluate(CONTRAST, [".win.focus .meta>label", ".win.focus .meta input", ".win.focus .meta select", ".win.focus .tagsin>span", ".win.focus .sum"])
                assert not low, ("details night contrast", width, low)
            shot(pg, name + "-details.png")
            # history on a phone: the panel takes the details' place, list above the diff, 44px targets, no sideways scroll
            win.locator("[data-history]").click()
            expect(win.locator("[data-hist]")).to_be_visible()
            win.locator("[data-hist-list] button").first.click()
            expect(win.locator("[data-hist-diff]")).to_be_visible()
            assert pg.evaluate("document.documentElement.scrollWidth") <= width
            small = pg.evaluate(HIT, [".win.focus .edhist button"])
            assert not small, ("history tap targets below 40px", width, small)
            if night:
                low = pg.evaluate(CONTRAST, [".win.focus .edhist .hint", ".win.focus .edhist button", ".win.focus .edhist .edhhead", ".win.focus .edhdiff .tx", ".win.focus .edhdiff .gap"])
                assert not low, ("history night contrast", width, low)
            shot(pg, name + "-history.png")
            win.locator("[data-hist-close]").click()
            # outline on a phone: a sheet over the text, 44px rows, a jump closes it, Esc closes it too; focus mode is only the text
            win.locator('[data-edv="md"]').click()
            win.locator("[name=body]").fill("# Eins\n\nText.\n\n## Zwei\n\nMehr Text.")
            assert win.locator("[data-outline]").is_hidden() and win.locator("[data-pvtoggle]").is_hidden()
            win.locator("[data-outline-btn]").click()
            expect(win.locator("[data-outline]")).to_be_visible(); expect(win.locator("[data-outline-list] button").first).to_be_focused()
            assert win.locator("[data-outline-btn]").get_attribute("aria-expanded") == "true"
            small = pg.evaluate(HIT, [".win.focus [data-outline-btn]", ".win.focus [data-focus-btn]", ".win.focus .edoutline button"])
            assert not small, ("outline tap targets below 40px", width, small)
            assert pg.evaluate("document.documentElement.scrollWidth") <= width
            if night:
                low = pg.evaluate(CONTRAST, [".win.focus .edoutline button", ".win.focus .edohead"])
                assert not low, ("outline night contrast", width, low)
            shot(pg, name + "-outline.png")
            pg.keyboard.press("Escape"); expect(win.locator("[data-outline]")).to_be_hidden(); expect(win.locator("[data-outline-btn]")).to_be_focused()
            win.locator("[data-outline-btn]").click(); win.locator("[data-outline-list] button", has_text="Zwei").click()
            expect(win.locator("[data-outline]")).to_be_hidden(); expect(win.locator("[name=body]")).to_be_focused()
            assert win.locator("[name=body]").evaluate("t => t.value.slice(0, t.selectionStart).endsWith('## Zwei')")
            win.locator("[data-focus-btn]").click()
            expect(win.locator("[data-focus-exit]")).to_be_visible(); assert win.locator(".tool").is_hidden() and win.locator(".edbar").is_hidden()
            small = pg.evaluate(HIT, [".win.focus [data-focus-exit]"]); assert not small, ("focus exit below 40px", small)
            hit = pg.evaluate("""() => { const w = document.querySelector('.win.focus'), r = (e) => e && e.getClientRects().length ? e.getBoundingClientRect() : null;
                const t = r(w.querySelector('.edfoot>span')); if (!t) return [];
                return [...w.querySelectorAll('.edfocusfmt,[data-focus-exit]')].map(r).filter(Boolean).filter((b) => b.left < t.right && t.left < b.right && b.top < t.bottom && t.top < b.bottom).map((b) => [b.left, b.top]); }""")
            assert not hit, ("focus mode: a floating button covers the word count", width, hit)
            shot(pg, name + "-focus.png")
            win.locator("[data-focus-exit]").click(); assert win.locator(".tool").is_visible()
            win.locator('[data-edv="pv"]').click()
            assert win.locator("[data-pv]").is_visible() and win.locator("[name=body]").is_hidden(), "phone: preview instead of text"
            expect(win.locator("[data-reading-title]")).to_have_text("Editor im Fenster")
            shot(pg, name + "-preview.png")
            c.unroute_all(behavior="ignoreErrors"); c.close()
    assert not errs, errs
    print("PASS editor 375/430 day+night: one column, full-width fields, bottom action bar, Text/Vorschau tabs, no horizontal scroll")
    br.close()

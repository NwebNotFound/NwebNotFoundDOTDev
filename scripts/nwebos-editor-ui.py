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
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True}])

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
    assert rp.status == 200 and pub.locator("#app-blog-post .post h1").inner_text() == "Editor im Fenster"
    pub.close()
    print("PASS editor: new post, autosave, sanitised preview, tags, publish, post address in the window")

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
    # a non-image file dropped on the text is refused with a message, not opened by the browser
    pg.wait_for_function("() => /✓/.test(document.querySelector('[data-as]').textContent)", timeout=10000)
    pg.wait_for_timeout(2500)
    body.evaluate("""t => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a.txt', {type: 'text/plain'})); t.dispatchEvent(new DragEvent('drop', {dataTransfer: d, bubbles: true, cancelable: true})); }""")
    expect(win.locator("[data-as]")).to_contain_text("kein Bild")
    # the post is live and autosaves: a visitor sees the picture (immutable cache), a draft's picture stays private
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
    assert win.locator("[data-md-ins]").count() == 9 and win.locator("[data-find]").is_visible()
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
            win.locator('[data-edv="pv"]').click()
            assert win.locator("[data-pv]").is_visible() and win.locator("[name=body]").is_hidden(), "phone: preview instead of text"
            expect(win.locator("[data-reading-title]")).to_have_text("Editor im Fenster")
            shot(pg, name + "-preview.png")
            c.unroute_all(behavior="ignoreErrors"); c.close()
    assert not errs, errs
    print("PASS editor 375/430 day+night: one column, full-width fields, bottom action bar, Text/Vorschau tabs, no horizontal scroll")
    br.close()

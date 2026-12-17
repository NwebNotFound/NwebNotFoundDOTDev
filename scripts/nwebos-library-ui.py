#!/usr/bin/env python3
"""Bibliothek (T-83) in a real browser: the shelf at 1280/430/375 in day and night without horizontal overflow, a tile
opens the book window without a page load, the Haru content warning is visible before the text, the reader remembers
font size / wide column / paper in localStorage, the arrow keys move between chapters, tap targets are 44px on a phone,
the shelf works without JavaScript. The Worker reads fixtures from the e2e's loopback server (no network).
Continue reading: a signed-in reader (cookie, args[3]) sees the books they started on top from the
server, a guest from the positions saved in the browser (localStorage), nothing without JavaScript; the Verwaltung page
Args: BASE [SHOTS_DIR [COOKIE]]. (The Verwaltung part is scripts/nwebos-shelf-admin-ui.py: it needs an admin and runs earlier.)"""
import os
import sys
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
SHOTS = sys.argv[2] if len(sys.argv) > 2 else ""
COOKIE = sys.argv[3] if len(sys.argv) > 3 else ""
H = "nwebnotfound.dev"
fails = []


def check(cond, msg):
    print(("  ok  " if cond else "  FAIL ") + msg)
    if not cond:
        fails.append(msg)


def ctx_for(br, width, night=False, js=True, cookie="", storage=None):
    c = br.new_context(viewport={"width": width, "height": 800 if width > 700 else 760}, java_script_enabled=js)
    extra = "".join("localStorage.setItem(%r,%r);" % (k, v) for k, v in (storage or {}).items())
    c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','gast');%s%s}catch(e){}" % ("localStorage.setItem('summer-theme','summer-night');" if night else "", extra))
    if cookie:
        n, v = cookie.split("=", 1)
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True}])

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != H:
            r.abort(); return   # the cover plate of Card Bound lives on another host: blocked, the cloth cover stays
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0))

    c.route("**/*", route)
    return c


def done(c):
    c.unroute_all(behavior="ignoreErrors")   # a route still fetching when the page closes must not fail the next context
    c.close()


def shot(pg, name):
    if SHOTS:
        pg.wait_for_timeout(400); pg.screenshot(path=os.path.join(SHOTS, name))


with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"
    br = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
    for width in (1280, 430, 375):
        for night in (False, True):
            c = ctx_for(br, width, night)
            pg = c.new_page()
            pg.goto("https://%s/writing" % H); pg.wait_for_selector(".shelf .tile")
            tag = "%d %s" % (width, "night" if night else "day")
            check(pg.locator(".shelf .tile").count() >= 5, "%s: shelf shows the tiles" % tag)
            over = pg.evaluate("() => { const w = document.querySelector('.win.focus .wc, .wc') || document.body; return [w.scrollWidth, w.clientWidth]; }")
            check(over[0] <= over[1] + 1, "%s: no horizontal overflow %s" % (tag, over))
            ratio = pg.evaluate("() => { const b = document.querySelector('.shelf .cover').getBoundingClientRect(); return b.height / b.width; }")
            check(abs(ratio - 1.5) < 0.05, "%s: covers are 2:3 (%.2f)" % (tag, ratio))
            check(pg.locator(".shelf .tile a").first.bounding_box()["height"] >= 44, "%s: tiles are at least 44px tall" % tag)
            # the small grey lines under a cover (kind, length, warning) stay readable in both themes (WCAG AA 4.5:1)
            cr = pg.evaluate("""() => { const lum = (c) => { const m = c.match(/[\\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * m[0] + .7152 * m[1] + .0722 * m[2]; };
                const bgOf = (e) => { for (; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; if (b && !/rgba\\(.*, 0\\)$|transparent/.test(b)) return b; } return 'rgb(255,255,255)'; };
                const e = document.querySelector('.shelf .tm'); const f = getComputedStyle(e).color, b = bgOf(e); const [x, y] = [lum(f), lum(b)].sort((p, q) => q - p);
                return [(x + .05) / (y + .05), f, b]; }""")
            check(cr[0] >= 4.5, "%s: shelf meta text contrast %.2f (%s on %s)" % (tag, cr[0], cr[1], cr[2]))
            shot(pg, "library-shelf-%d-%s.png" % (width, "n" if night else "d"))
            c.close()

    c = ctx_for(br, 1280)
    pg = c.new_page()
    pg.goto("https://%s/writing" % H); pg.wait_for_selector(".shelf .tile")
    pg.locator('.wc .tile a[href="/writing/haru/src-stories-last-stop-md"]').click()
    pg.wait_for_selector('.wc .lbook[data-source="haru"]')
    check(pg.url.endswith("/writing/haru/src-stories-last-stop-md"), "tile opens the book window and the address follows")
    check(pg.locator(".wc .lbook .cw").is_visible() and "FIXTURE warning" in pg.locator(".wc .lbook .cw").inner_text(), "book page: content warning visible")
    pg.locator(".wc .lbook .btns a").click()
    pg.wait_for_selector(".wc .rd[data-lib=haru] .drop")
    warn_y = pg.locator(".wc .rd .cw").bounding_box()["y"]; text_y = pg.locator(".wc .rd .drop").bounding_box()["y"]
    check(pg.locator(".wc .rd .cw").is_visible() and warn_y < text_y, "reader: warning sits above the text")
    fs0 = float(pg.evaluate("() => parseFloat(getComputedStyle(document.querySelector('.wc .rd')).getPropertyValue('--fs'))") or 14)
    pg.locator(".wc .rd [data-fs='1']").click(); pg.locator(".wc .rd [data-width]").click(); pg.locator(".wc .rd [data-paper]").click()
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('nwebos.reader') || '{}')")
    check(saved.get("fs") == fs0 + 1 and saved.get("wide") is True and saved.get("paper") == "night", "reader prefs saved in localStorage %s" % saved)
    pg.reload(); pg.wait_for_selector(".wc .rd[data-lib=haru] .drop")
    check(pg.locator(".wc .rd.wide").count() == 1 and pg.locator(".wc .rd.npaper").count() == 1, "reader prefs restored after reload")
    c.close()

    # book pages and readers at 375 and 1280, German and English, day and night: no horizontal scroll, warning visible
    for width in (375, 1280):
        for lang in ("de", "en"):
            for night in (False, True):
                c = ctx_for(br, width, night)
                pg = c.new_page()
                tag = "%d %s %s" % (width, lang, "night" if night else "day")
                pre = "/en" if lang == "en" else ""
                for path, sel, name in (("/writing/haru/src-stories-last-stop-md", ".wc .lbook[data-source=haru]", "haru-book"),
                                        ("/writing/cardbound/fixture-book", ".wc .lbook[data-source=cardbound]", "cb-book"),
                                        ("/writing/haru/src-stories-last-stop-md/read", ".wc .rd[data-lib=haru] .drop", "haru-read"),
                                        ("/writing/cardbound/fixture-book/1", ".wc .rd[data-lib=cardbound] .drop", "cb-read")):
                    pg.goto("https://%s%s%s" % (H, pre, path)); pg.wait_for_selector(sel)
                    over = pg.evaluate("() => { const w = document.querySelector('.wc') || document.body; return [w.scrollWidth, w.clientWidth, document.documentElement.scrollWidth, innerWidth]; }")
                    check(over[0] <= over[1] + 1 and over[2] <= over[3] + 1, "%s %s: no horizontal overflow %s" % (tag, name, over))
                    if "haru" in name:
                        check(pg.locator(".wc .cw").first.is_visible() and "FIXTURE warning" in pg.locator(".wc .cw").first.inner_text(), "%s %s: content warning visible" % (tag, name))
                        note = pg.locator(".wc .arch").first.inner_text()
                        check(("Englisch" in note) if lang == "de" else ("English" in note), "%s %s: says the text is English" % (tag, name))
                    if "read" in name:
                        check("%s" % pg.locator(".wc .rd .rbar .tbtn").first.bounding_box()["height"] > "0", "%s %s: bar rendered" % (tag, name))
                    if night or lang == "de":
                        shot(pg, "library-%s-%d-%s-%s.png" % (name, width, lang, "n" if night else "d"))
                c.close()

    # chapters: arrow keys, tap targets on a phone
    c = ctx_for(br, 375)
    pg = c.new_page()
    pg.goto("https://%s/writing/cardbound/fixture-book/2" % H); pg.wait_for_selector(".wc .rd[data-lib=cardbound] .drop")
    for sel in (".wc .rd .rbar .tbtn", ".wc .rd .pn2 a"):
        boxes = [b.bounding_box() for b in pg.locator(sel).all() if b.is_visible()]
        check(boxes and all(b["height"] >= 43.5 for b in boxes), "phone: %s are 44px high" % sel)
    pg.locator(".wc .rd .rscroll").focus(); pg.keyboard.press("ArrowRight")
    pg.wait_for_function("() => location.pathname.endsWith('/fixture-book/3')")
    check(True, "ArrowRight opens the next chapter")
    pg.locator(".wc .rd .rscroll").focus(); pg.keyboard.press("ArrowLeft")
    pg.wait_for_function("() => location.pathname.endsWith('/fixture-book/2')")
    check(True, "ArrowLeft goes back")
    shot(pg, "library-reader-375.png")
    c.close()

    # no JavaScript: the shelf and a reader are plain pages
    c = ctx_for(br, 1280, js=False)
    pg = c.new_page()
    pg.goto("https://%s/writing" % H)
    check(pg.locator(".shelf .tile").count() >= 5 and "FIXTURE warning" in pg.content(), "without JavaScript: shelf and warnings are in the page")
    pg.goto("https://%s/writing/haru/src-stories-last-stop-md/read" % H)
    html = pg.content()
    check(0 < html.index("FIXTURE warning") < html.index("FIXTURE-TEXT-ONE"), "without JavaScript: warning before text")
    c.close()

    # ---- Continue reading: signed in (server progress), guest (browser positions), no JavaScript ----
    def cont_checks(pg, tag, who):
        sec = pg.locator(".wc [data-shelf-cont]")
        check(sec.is_visible(), "%s %s: Continue reading is visible" % (tag, who))
        check(pg.locator(".wc [data-shelf-cont] h2").inner_text() in ("Weiterlesen", "Continue reading"), "%s %s: heading" % (tag, who))
        tiles = pg.locator(".wc [data-shelf-cont] .tile")
        check(tiles.count() == 2, "%s %s: two started books (%d)" % (tag, who, tiles.count()))
        first_cat = pg.locator(".wc .shelf-sec[data-shelf]").first.bounding_box()["y"]
        check(sec.bounding_box()["y"] < first_cat, "%s %s: sits above the categories" % (tag, who))
        hints = [t.inner_text() for t in pg.locator(".wc [data-shelf-cont] .cont").all()]
        check(len(hints) == 2 and "Kapitel 2 von 3" in hints[1] and "%" in hints[0], "%s %s: hints say chapter and percent %s" % (tag, who, hints))
        check(pg.locator('.wc [data-shelf-cont] a[href="/writing/cardbound/fixture-book/2"]').count() == 1 and pg.locator('.wc [data-shelf-cont] a[href="/writing/haru/src-stories-last-stop-md/read"]').count() == 1, "%s %s: tiles link to where the reader stopped" % (tag, who))
        check(pg.locator(".wc [data-shelf-cont] .cover").first.bounding_box()["height"] > 100 and pg.locator(".wc [data-shelf-cont] .tile a").first.bounding_box()["height"] >= 44, "%s %s: covers and 44px targets" % (tag, who))
        over = pg.evaluate("() => { const w = document.querySelector('.wc') || document.body; return [w.scrollWidth, w.clientWidth]; }")
        check(over[0] <= over[1] + 1, "%s %s: no horizontal overflow %s" % (tag, who, over))

    if COOKIE:
        for width in (1280, 375):
            for night in (False, True):
                c = ctx_for(br, width, night, cookie=COOKIE)
                pg = c.new_page(); tag = "%d %s" % (width, "night" if night else "day")
                pg.goto("https://%s/writing" % H); pg.wait_for_selector(".shelf .tile")
                cont_checks(pg, tag, "signed in")
                shot(pg, "library-continue-%d-%s.png" % (width, "n" if night else "d"))
                done(c)
        c = ctx_for(br, 1280, cookie=COOKIE)
        pg = c.new_page(); pg.goto("https://%s/writing" % H); pg.wait_for_selector(".wc [data-shelf-cont] .tile")
        pg.locator('.wc [data-shelf-cont] a[href="/writing/haru/src-stories-last-stop-md/read"]').click()
        pg.wait_for_selector(".wc .rd[data-lib=haru] .drop")
        check(pg.url.endswith("/writing/haru/src-stories-last-stop-md/read"), "Continue tile opens the reader straight away")
        done(c)
        c = ctx_for(br, 1280, js=False, cookie=COOKIE)
        pg = c.new_page(); pg.goto("https://%s/writing" % H)
        check(pg.content().count("Weiterlesen · ") == 2 and pg.locator(".shelf [data-shelf-cont]").first.is_visible(), "signed in, without JavaScript: Continue reading is in the page")
        done(c)

    store = {"nwebos.pos.cb:fixture-book:2": "0.4000", "nwebos.at.cb:fixture-book:2": "1000", "nwebos.pos.haru:src-stories-last-stop-md": "0.5500", "nwebos.at.haru:src-stories-last-stop-md": "2000"}
    for width in (1280, 375):
        for night in (False, True):
            c = ctx_for(br, width, night, storage=store)
            pg = c.new_page(); tag = "%d %s" % (width, "night" if night else "day")
            pg.goto("https://%s/writing" % H); pg.wait_for_selector(".shelf .tile")
            pg.wait_for_selector(".wc [data-shelf-cont]:not([hidden])")
            cont_checks(pg, tag, "guest")
            check(pg.locator(".wc [data-shelf-cont] .tile").first.locator("a").get_attribute("href") == "/writing/haru/src-stories-last-stop-md/read", "%s guest: most recently read first" % tag)
            shot(pg, "library-continue-guest-%d-%s.png" % (width, "n" if night else "d"))
            done(c)
    c = ctx_for(br, 1280)
    pg = c.new_page(); pg.goto("https://%s/writing" % H); pg.wait_for_selector(".shelf .tile")
    check(not pg.locator(".wc [data-shelf-cont]").is_visible(), "guest without saved positions: no Continue section")
    done(c)
    c = ctx_for(br, 1280, js=False, storage=store)
    pg = c.new_page(); pg.goto("https://%s/writing" % H)
    check(not pg.locator(".wc [data-shelf-cont]").is_visible(), "guest without JavaScript: the section is simply absent")
    done(c)
    c = ctx_for(br, 1280)   # English guest, positions via the reader itself: reading saves the position, the shelf shows it
    pg = c.new_page(); pg.goto("https://%s/en/writing/haru/src-stories-last-stop-md/read" % H); pg.wait_for_selector(".wc .rd[data-lib=haru] .drop")
    pg.evaluate("() => { const s = document.querySelector('.wc .rd .rscroll'); s.style.maxHeight = '120px'; s.style.overflow = 'auto'; s.scrollTop = Math.round((s.scrollHeight - s.clientHeight) * 0.5); s.dispatchEvent(new Event('scroll')); }")
    pg.wait_for_function("() => localStorage.getItem('nwebos.at.haru:src-stories-last-stop-md')", timeout=4000)
    pg.goto("https://%s/en/writing" % H); pg.wait_for_selector(".wc [data-shelf-cont]:not([hidden])")
    check(pg.locator(".wc [data-shelf-cont] h2").inner_text() == "Continue reading" and pg.locator(".wc [data-shelf-cont] .tile").count() == 1 and "Continue" in pg.locator(".wc [data-shelf-cont] .cont").inner_text(), "English guest: reading a text puts it under Continue reading")
    done(c)

    br.close()

if fails:
    print("FAILED:", *fails, sep="\n  ")
    sys.exit(1)

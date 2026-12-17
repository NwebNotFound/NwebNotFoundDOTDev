"""The Bibliothek shelf in the Verwaltung (/admin/shelf) in a real browser, as an admin: the categories are listed, the catch-all
cannot be moved or deleted, Alt+arrow and the arrow buttons reorder, boxes and fields are 44px, saving works and the shelf at
/writing follows in German and English (titles are shown as text), then the default is restored. Args: BASE SHOTS_DIR ADMIN_COOKIE."""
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
# ---- configured shelf: order and hiding as saved in the Verwaltung ----
    def order(pg):
        return pg.evaluate("() => [...document.querySelectorAll('.wc .shelf-sec[data-shelf]')].map((e) => e.dataset.shelf)")
    for width in (1280, 375):
        c = ctx_for(br, width, cookie=COOKIE)
        pg = c.new_page(); tag = str(width)
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        pg.goto("https://%s/admin/shelf" % H)
        try:
            pg.wait_for_selector("[data-cats] .admin-cat")
        except Exception:
            print("admin page problems:", errs, pg.locator(".win.focus .wc").first.inner_text()[:300]); raise
        check(pg.locator("[data-cats] .admin-cat").count() == 3, "%s admin: three default categories" % tag)
        check(pg.locator("[data-cats] .admin-cat").last.locator("[data-cdel]").count() == 0 and pg.locator("[data-cats] .admin-cat").last.locator("[data-cup]").is_disabled(), "%s admin: the catch-all category cannot be moved or deleted" % tag)
        small = pg.evaluate("() => [...document.querySelectorAll('.admin-cat button, .admin-cat summary, .admin-cat .admin-in')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).length")
        if width == 375:   # phone targets (the checkboxes grow their tap area with an overlay; scripts/nwebos-guard-ui.py measures that)
            check(small == 0, "%s admin: buttons and fields are 44px (%d too small)" % (tag, small))
        over = pg.evaluate("() => { const w = document.querySelector('.admin-scroll'); return [w.scrollWidth, w.clientWidth]; }")
        check(over[0] <= over[1] + 1, "%s admin: no horizontal overflow %s" % (tag, over))
        shot(pg, "library-admin-shelf-%d-d.png" % width)
        # keyboard: Alt+Down on a title field moves the category
        pg.locator('[data-ci="0"] [data-f="title.de"]').focus(); pg.keyboard.press("Alt+ArrowDown")
        check(pg.locator('[data-ci="1"] [data-f="title.de"]').input_value() == "Harutronic" and pg.locator('[data-ci="1"] [data-f="title.de"]').evaluate("e => document.activeElement === e"), "%s admin: Alt+Down moves the category and keeps focus" % tag)
        pg.locator('[data-ci="1"] [data-cup]').click()
        check(pg.locator('[data-ci="0"] [data-f="title.de"]').input_value() == "Harutronic", "%s admin: the arrow button moves it back" % tag)
        # rename, hide one, add one, save; the shelf follows
        pg.locator('[data-ci="0"] [data-cdown]').click()
        pg.locator('[data-ci="1"] [data-f="title.de"]').fill("Hell & <Dunkel>")
        pg.locator('[data-ci="1"] [data-f="title.en"]').fill("Bright & <Dark>")
        pg.locator("[data-addcat]").click(); pg.locator('[data-ci="2"] [data-f="title.de"]').fill("Mein Regal"); pg.locator('[data-ci="2"] [data-f="title.en"]').fill("My shelf")
        pg.locator('[data-ci="2"] [data-src="site"]').check()
        check(pg.locator("[data-save]").inner_text().startswith("Nicht gespeichert"), "%s admin: shows unsaved changes" % tag)
        pg.locator("[data-primary]").click(); pg.wait_for_function("() => document.querySelector('[data-save]').dataset.state === 'saved' && !document.querySelector('.admin-err')")
        shot(pg, "library-admin-shelf-saved-%d-d.png" % width)
        pg.goto("https://%s/writing" % H); pg.wait_for_selector(".shelf .tile")
        o = order(pg)
        check(o[0] == "cardbound" and len(o) == 3 and "more" not in o, "%s shelf: follows the saved order %s" % (tag, o))
        check(pg.locator(".wc .shelf-sec[data-shelf] h2").nth(1).inner_text() == "Hell & <Dunkel>" and pg.locator(".wc .shelf-sec[data-shelf] h2").nth(2).inner_text() == "Mein Regal", "%s shelf: titles are shown as text (escaped)" % tag)
        pg.goto("https://%s/en/writing" % H); pg.wait_for_selector(".shelf .tile")
        check(pg.locator(".wc .shelf-sec[data-shelf] h2").nth(1).inner_text() == "Bright & <Dark>", "%s shelf: English title" % tag)
        shot(pg, "library-shelf-configured-%d-d.png" % width)
        # restore the default
        pg.goto("https://%s/admin/shelf" % H); pg.wait_for_selector("[data-cats] .admin-cat")
        pg.once("dialog", lambda d: d.accept())
        pg.locator("[data-defcat]").click(); pg.locator("[data-primary]").click()
        pg.wait_for_function("() => document.querySelector('[data-save]').dataset.state === 'saved'")
        pg.goto("https://%s/writing" % H); pg.wait_for_selector(".shelf .tile")
        check(order(pg) == ["haru", "cardbound", "more"], "%s shelf: default restored %s" % (tag, order(pg)))
        done(c)
    c = ctx_for(br, 375, True, cookie=COOKIE)
    pg = c.new_page(); pg.goto("https://%s/admin/shelf" % H); pg.wait_for_selector("[data-cats] .admin-cat")
    shot(pg, "library-admin-shelf-375-n.png"); done(c)

    br.close()

if fails:
    print("FAILED:", *fails, sep="\n  ")
    sys.exit(1)

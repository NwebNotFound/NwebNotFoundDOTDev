#!/usr/bin/env python3
"""Gallery (T-99) in a browser against local Wrangler/D1 with the e2e fixtures (scripts/e2e.mjs seeds cyberpunk/e2e-*).
Args: BASE [VISITOR_COOKIE]. Screenshots go to GALLERY_SHOTS or E2E_SCREENS_DIR when set.
Covers: addresses and refresh, the no-JS pages, the window (folders, viewer, keys from the menu definition, zoom, pan,
info, favourites, slideshow toggle, copy link, wallpaper, download), DE/EN, day/night and a 390 px phone with a swipe."""
import os
import sys
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
HOST = "nwebnotfound.dev"
SITE = f"https://{HOST}"
SHOTS = os.environ.get("GALLERY_SHOTS") or os.environ.get("E2E_SCREENS_DIR")
failures = []


def check(cond, msg):
    print(("  ✓ " if cond else "  ✗ ") + msg)
    if not cond:
        failures.append(msg)


def new_page(browser, width, *, js=True, night=False, lang=None, motion="reduce"):
    mobile = width < 700
    ctx = browser.new_context(viewport={"width": width, "height": 844 if mobile else 800}, has_touch=mobile, is_mobile=mobile,
                              reduced_motion=motion, java_script_enabled=js, locale="en-GB" if lang == "en" else "de-DE")
    if js:
        ctx.add_init_script(
            "localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','me');"
            + ("localStorage.setItem('summer-theme','summer-night')" if night else "localStorage.setItem('summer-theme','summer-day')"))
    try:
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=SITE)
    except Exception:
        pass

    def proxy(route):
        url = urlsplit(route.request.url)
        if url.hostname != HOST:
            return route.abort()
        headers = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        path = url.path + ("?" + url.query if url.query else "")
        # Chromium sends the target of a fulfilled redirect to the real network, so the wallpaper redirect is followed here.
        follow = 2 if url.path.startswith("/api/gallery/wall/") else 0
        route.fulfill(response=route.fetch(url=BASE + path, headers=headers, max_redirects=follow))

    ctx.route("**/*", proxy)
    return ctx, ctx.new_page()


def close(ctx):
    ctx.unroute_all(behavior="ignoreErrors")
    ctx.close()


def shot(pg, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOTS, f"gallery-{name}.png"))


def ready(pg, viewer=False):
    pg.wait_for_selector("#wins .win .gal", timeout=15000)
    pg.wait_for_function("() => !!window.NwebOSGallery")
    if viewer:
        pg.wait_for_selector("#wins .gv-stage.gv-js", timeout=15000)
    else:
        pg.wait_for_timeout(150)


def path(pg):
    u = urlsplit(pg.url)
    return u.path + ("?" + u.query if u.query else "")


def run(p):
    browser = p.chromium.launch()

    # 1. Without JavaScript: plain pages, every link a real address.
    ctx, pg = new_page(browser, 1280, js=False)
    r = pg.goto(SITE + "/gallery")
    check(r.status == 200 and pg.locator(".gal-tree a[href='/gallery/nwebos']").count() == 1 and pg.locator(".gal-folders li").count() >= 6, "no-JS: /gallery lists the folders")
    check(pg.locator(".gal-tree [data-gal-favs]").is_hidden(), "no-JS: no favourites folder")
    pg.click(".gal-tree a[href='/gallery/nwebos']")
    pg.wait_for_url("**/gallery/nwebos")
    check(pg.locator(".gal-grid li").count() == 8, "no-JS: the NwebOS folder shows its 8 pictures")
    pg.click(".gal-grid a[href='/gallery/nwebos/meadow-day']")
    pg.wait_for_url("**/gallery/nwebos/meadow-day")
    check(pg.locator("img.gv-img").is_visible() and pg.locator(".gv-nojs").is_visible() and pg.locator("[data-gv-zoom]").first.is_hidden(), "no-JS: the picture, a note, no dead buttons")
    pg.click("a[data-gv-next]")
    pg.wait_for_url("**/gallery/nwebos/meadow-night")
    check("Wiese bei Nacht" in pg.locator(".gv-info h1").inner_text(), "no-JS: next picture by link")
    pg.fill("[data-gal-q]", "wiese")
    pg.press("[data-gal-q]", "Enter")
    pg.wait_for_url("**/gallery?q=wiese*")
    check(pg.locator(".gal-grid li").count() == 2, "no-JS: search form")
    r = pg.goto(SITE + "/gallery/cyberpunk/e2e-draft")
    check(r.status == 404 and "Entwurf" not in pg.content(), "no-JS: a draft is a 404")
    r = pg.goto(SITE + "/en/gallery/cyberpunk/e2e-neon")
    check(r.status == 200 and "1 December 2026" in pg.content() and pg.locator("a[data-gv-dl][download]").count() == 1, "no-JS: English page with download")
    close(ctx)

    # 2. The window on a desktop (German, day).
    ctx, pg = new_page(browser, 1280)
    pg.goto(SITE + "/gallery")
    ready(pg)
    pg.evaluate("window.__keep = 1")
    check(pg.locator("#wins .win.focus .wm").count() == 1, "window has a menu bar")
    shot(pg, "1280-de-day-root")
    pg.click("#wins .gal-tree a[href='/gallery/nwebos']")
    pg.wait_for_url("**/gallery/nwebos")
    check(pg.evaluate("window.__keep") == 1 and pg.locator("#wins .gal-grid li").count() == 8, "folder opens in the window without a page load")
    pg.click("#wins .gal-grid a[href='/gallery/nwebos/hillside-studio-day']")
    pg.wait_for_url("**/gallery/nwebos/hillside-studio-day")
    pg.wait_for_selector("#wins .gv-stage.gv-js")
    check(pg.evaluate("document.activeElement && document.activeElement.matches('[data-gv-stage]')"), "viewer takes focus")
    check(pg.evaluate("getComputedStyle(document.querySelector('#wins .gv-img')).imageRendering") == "pixelated", "pixel art is not smoothed")
    check(pg.locator("#wins .gv-stage").get_attribute("data-zoom") == "fit", "picture starts fitted")
    shot(pg, "1280-de-day-viewer")
    hist = pg.evaluate("history.length")
    pg.keyboard.press("ArrowRight")
    pg.wait_for_url("**/gallery/nwebos/hillside-studio-night")
    check("bei Nacht" in pg.locator("#wins .gv-info h1").inner_text(), "→ next picture")
    check(pg.evaluate("history.length") == hist, "paging replaces the history entry (Back leaves the picture)")
    pg.keyboard.press("ArrowLeft")
    pg.wait_for_url("**/gallery/nwebos/hillside-studio-day")
    check(pg.evaluate("window.__keep") == 1, "← previous picture, still no page load")
    pg.keyboard.press("+")
    z1 = pg.locator("#wins .gv-stage").get_attribute("data-zoom")
    pg.keyboard.press("-")
    pg.keyboard.press("-")
    z2 = pg.locator("#wins .gv-stage").get_attribute("data-zoom")
    pg.keyboard.press("0")
    z3 = pg.locator("#wins .gv-stage").get_attribute("data-zoom")
    check(z1 not in ("fit", None) and z2 != z1 and z3 == "fit", f"+ / - / 0 zoom ({z1}, {z2}, {z3})")
    pg.keyboard.press("+")
    pg.keyboard.press("+")
    box = pg.locator("#wins .gv-stage").bounding_box()
    before = pg.evaluate("document.querySelector('#wins .gv-img').style.transform")
    pg.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    pg.mouse.down()
    pg.mouse.move(box["x"] + box["width"] / 2 - 80, box["y"] + box["height"] / 2 - 30, steps=5)
    pg.mouse.up()
    after = pg.evaluate("document.querySelector('#wins .gv-img').style.transform")
    check(before != after, "drag pans a zoomed picture")
    pg.mouse.move(box["x"] + 60, box["y"] + 60)
    pg.mouse.wheel(0, 400)
    check(pg.locator("#wins .gv-stage").get_attribute("data-zoom") != z1, "wheel zooms")
    pg.keyboard.press("0")
    pg.keyboard.press("i")
    check(pg.locator("#wins [data-gv-infopane]").is_hidden(), "i hides the info panel")
    pg.keyboard.press("i")
    check(pg.locator("#wins [data-gv-infopane]").is_visible(), "i shows it again")
    pg.keyboard.press("s")
    check(pg.locator("#wins [data-gv-fav]").get_attribute("aria-pressed") == "true"
          and "nwebos/hillside-studio-day" in pg.evaluate("localStorage.getItem('nwebos.gallery.fav') || ''"), "s marks a favourite (stored in this browser)")
    pg.keyboard.press("p")
    on = pg.locator("#wins [data-gv-show]").get_attribute("aria-pressed")
    pg.keyboard.press("p")
    check(on == "true" and pg.locator("#wins [data-gv-show]").get_attribute("aria-pressed") == "false", "p starts and stops the slideshow")
    pg.keyboard.press("ArrowRight")
    pg.wait_for_url("**/hillside-studio-night")
    pg.go_back()
    pg.wait_for_url("**/gallery/nwebos")
    pg.wait_for_timeout(200)
    check(pg.locator("#wins .gal-grid li").count() == 8 and pg.evaluate("window.__keep") == 1, "browser Back from a picture shows its folder in the window")
    pg.go_forward()
    pg.wait_for_url("**/hillside-studio-night")
    ready(pg, viewer=True)
    pg.click("#wins [data-gv-stage]")
    pg.keyboard.press("+")
    pg.keyboard.press("Escape")
    check(pg.locator("#wins .gv-stage").get_attribute("data-zoom") == "fit" and pg.locator("#wins .gv").count() == 1, "Escape first undoes the zoom")
    pg.keyboard.press("Escape")
    pg.wait_for_url("**/gallery/nwebos")
    check(pg.locator("#wins .win .gal-grid").count() == 1, "then Escape goes to the folder, the window stays open")
    pg.click("#wins .gal-grid a[href='/gallery/nwebos/hillside-studio-day']")
    pg.wait_for_url("**/gallery/nwebos/hillside-studio-day")
    ready(pg, viewer=True)
    pg.click("#wins [data-gal-up]")
    pg.wait_for_url("**/gallery/nwebos")
    check(pg.locator("#wins [data-gal-favs]").is_visible(), "favourites folder appears")
    pg.click("#wins [data-gal-favs] a")
    pg.wait_for_url("**/gallery?fav=1")
    check(pg.locator("#wins .gal-grid a[data-gal-item='nwebos/hillside-studio-day']").count() == 1, "favourites folder lists the picture")
    pg.fill("#wins [data-gal-q]", "wiese")
    pg.press("#wins [data-gal-q]", "Enter")
    pg.wait_for_url("**/gallery?q=wiese")
    check(pg.locator("#wins .gal-grid li").count() == 2 and pg.evaluate("window.__keep") == 1, "search in the window")
    pg.fill("#wins [data-gal-q]", "")
    pg.select_option("#wins [data-gal-tag]", "pixel-art")
    pg.wait_for_url("**tag=pixel-art*")
    check(pg.locator("#wins .gal-grid li").count() >= 1, "tag filter")
    # copy link, wallpaper, download on the e2e picture (a real reload: direct address)
    pg.goto(SITE + "/gallery/cyberpunk/e2e-neon")
    ready(pg, viewer=True)
    check(pg.locator("#wins [data-gv-share]").is_hidden(), "secondary actions sit in the More menu")
    pg.click("#wins .gv-more summary")
    check(pg.locator("#wins [data-gv-share]").is_visible() and pg.locator("#wins a[data-gv-dl]").is_visible(), "More opens with Copy link and Download")
    pg.keyboard.press("Escape")
    check(pg.locator("#wins [data-gv-share]").is_hidden() and pg.evaluate("document.activeElement.matches('.gv-more summary')") and pg.locator("#wins .gv").count() == 1,
          "Escape closes More (focus on More, the picture stays)")
    pg.click("#wins .gv-more summary")
    pg.click("#wins [data-gv-share]")
    pg.wait_for_timeout(300)
    try:
        clip = pg.evaluate("navigator.clipboard.readText()")
    except Exception:
        clip = ""
    check(clip.endswith("/gallery/cyberpunk/e2e-neon"), f"copy link ({clip})")
    check(pg.locator("#wins .gv-more[open]").count() == 0, "an action closes More")
    pg.click("#wins .gv-more summary")
    pg.click("#wins [data-gv-wall]")
    check(pg.evaluate("localStorage.getItem('nwebos.wallpaper')") == "gp:cyberpunk/e2e-neon"
          and pg.evaluate("document.querySelector('#desk .desktop-scene').dataset.paper") == "gallery", "set as wallpaper (pixel picture)")
    check(pg.evaluate("fetch('/api/gallery/wall/cyberpunk/e2e-neon').then(r => r.ok && r.headers.get('content-type'))") == "image/png", "the wallpaper address serves the picture")
    check(pg.locator("#wins a[data-gv-dl][download]").count() == 1, "download where allowed")
    pg.reload()
    ready(pg, viewer=True)
    check(pg.evaluate("document.querySelector('#desk .desktop-scene').dataset.paper") == "gallery" and "E2E Neonkopf" in pg.locator("#wins .gv-info h1").inner_text(), "refresh keeps the picture and the wallpaper")
    pg.goto(SITE + "/gallery/nwebos/meadow-day")
    ready(pg, viewer=True)
    check(pg.locator("#wins a[data-gv-dl]").count() == 0, "no download unless allowed")
    pg.click("#wins .gv-more summary")
    pg.click("#wins [data-gv-wall]")
    check(pg.evaluate("localStorage.getItem('nwebos.wallpaper')") == "meadow" and pg.evaluate("document.querySelector('#desk .desktop-scene').dataset.paper") == "meadow", "a built-in picture picks the matching desktop paper")
    # Start menu and search
    pg.click("#startb")
    check(pg.locator("#startm a[data-open='gallery']").count() == 1, "Start menu entry")
    pg.fill("#smq", "galerie")
    pg.wait_for_timeout(300)
    check("Galerie" in pg.locator("#smres").inner_text(), "search finds the Gallery")
    pg.keyboard.press("Escape")
    close(ctx)

    # 3. Screens and language: DE/EN × day/night at 1280 and 390.
    for lang in ("de", "en"):
        for night in (False, True):
            for width in (1280, 390):
                tag = f"{width}-{lang}-{'night' if night else 'day'}"
                pre = "/en" if lang == "en" else ""
                ctx, pg = new_page(browser, width, night=night, lang=lang)
                pg.goto(SITE + pre + "/gallery")
                ready(pg)
                over = pg.evaluate("document.documentElement.scrollWidth - innerWidth")
                check(over <= 0, f"{tag}: no horizontal scrolling ({over})")
                if not (lang == "de" and not night and width == 1280):
                    shot(pg, f"{tag}-root")
                pg.goto(SITE + pre + "/gallery/nwebos/hillside-studio-night")
                ready(pg, viewer=True)
                # On a phone the info starts closed (a sheet behind the Info button): the text is in the page all the same.
                txt = pg.locator("#wins .gv-info").text_content() + pg.locator("#wins .gal-status").text_content()
                check(("Picture 4 of 8" in txt and "13 December 2026" in txt) if lang == "en" else ("Bild 4 von 8" in txt and "13. Dezember 2026" in txt), f"{tag}: viewer text and date in the page language")
                rows = pg.evaluate("(() => { const c = [...document.querySelectorAll('#wins .gv-tools > *')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }); return c.length ? Math.round((Math.max(...c) - Math.min(...c)) / 20) + 1 : 0; })()")
                check(rows == 1, f"{tag}: the toolbar is one row ({rows})")
                if width < 700:
                    check(pg.locator("#wins [data-gv-infopane]").is_hidden() and pg.locator("#wins [data-gv-info]").get_attribute("aria-pressed") == "false", f"{tag}: the info starts closed on a phone")
                    small = pg.evaluate("[...document.querySelectorAll('#wins .gv-tools .xpbtn')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44).length")
                    check(small == 0, f"{tag}: viewer buttons are 44 px targets")
                if not (lang == "de" and not night and width == 1280):
                    shot(pg, f"{tag}-viewer")
                if width < 700 and lang == "de" and not night:
                    pg.locator("#wins [data-gv-stage]").evaluate("""s => { const r = s.getBoundingClientRect(), y = r.top + r.height / 2;
                        const ev = (t, x) => s.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, button: 0 }));
                        ev('pointerdown', r.left + r.width * .8); ev('pointermove', r.left + r.width * .5); ev('pointerup', r.left + r.width * .2); }""")
                    pg.wait_for_url("**/gallery/nwebos/hillside-studio-phone-day")
                    check(True, f"{tag}: swipe left shows the next picture")
                close(ctx)

    # 4. Phone held sideways with the studio paper: the Gallery icon is one more desktop shortcut; every shortcut and the
    # cat on the fence stay on screen and tappable (nwebos-desktop.css slides the landscape left in this size).
    ctx = browser.new_context(viewport={"width": 390, "height": 340}, has_touch=True, is_mobile=True, reduced_motion="reduce", locale="de-DE")
    ctx.add_init_script("localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','me');localStorage.setItem('nwebos.wallpaper','studio')")
    ctx.route("**/*", lambda route: route.abort() if urlsplit(route.request.url).hostname != HOST else route.fulfill(response=route.fetch(
        url=BASE + urlsplit(route.request.url).path, headers={**{k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}, "host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})))
    pg = ctx.new_page()
    pg.goto(SITE + "/")
    pg.wait_for_selector('.desktop-scene[data-paper="studio"] [data-hill-cat]', state="visible", timeout=15000)
    pg.wait_for_timeout(300)
    hidden = pg.evaluate("""() => { const bar = document.querySelector('.task').getBoundingClientRect();
        return [...document.querySelectorAll('.dicon,[data-hill-cat]')].filter(el => { const b = el.getBoundingClientRect();
            return !(b.left >= 0 && b.right <= innerWidth && b.bottom <= bar.top + 1 && el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))); })
            .map(el => el.textContent.trim() || el.getAttribute('aria-label') || 'cat'); }""")
    check(not hidden and pg.locator(".dicon[data-open='gallery']").count() == 1, f"390x340 landscape: Gallery icon, every shortcut and the cat tappable {hidden}")
    shot(pg, "desktop-390x340-landscape-studio")
    close(ctx)
    browser.close()
    webkit(p)


def webkit(p):
    """5. iPhone Safari (WebKit, mobile): fullscreen is not available there, the picture must still show; held sideways
    the picture keeps most of the window; thumbnails stay inside their frames. Skipped when WebKit is not installed."""
    try:
        browser = p.webkit.launch()
    except Exception as e:
        print(f"  - WebKit not available, skipped ({str(e).splitlines()[0][:80]})")
        return
    for (w, h) in ((390, 844), (844, 390), (667, 375)):
        tag = f"webkit {w}x{h}"
        ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=True, is_mobile=True, reduced_motion="reduce", locale="en-GB")
        ctx.add_init_script("localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','me')")

        def proxy(route):
            url = urlsplit(route.request.url)
            if url.hostname != HOST:
                return route.abort()
            headers = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
            headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
            route.fulfill(response=route.fetch(url=BASE + url.path + ("?" + url.query if url.query else ""), headers=headers, max_redirects=0))
        ctx.route("**/*", proxy)
        pg = ctx.new_page()
        pg.goto(SITE + "/en/gallery/nwebos")
        ready(pg)
        bad = pg.evaluate("""[...document.querySelectorAll('#wins .gal-th')].filter(f => { const b = f.getBoundingClientRect(), i = f.querySelector('img');
            if (!i) return false; const r = i.getBoundingClientRect(); return r.width < 4 || r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1; }).length""")
        check(bad == 0, f"{tag}: every thumbnail stays inside its frame ({bad})")
        pg.goto(SITE + "/en/gallery/nwebos/meadow-day")
        ready(pg, viewer=True)
        pg.wait_for_timeout(300)
        m = pg.evaluate("""() => { const i = document.querySelector('#wins .gv-img'), s = document.querySelector('#wins .gv-stage'), c = document.querySelector('#wins .win .wc');
            const r = (e) => e.getBoundingClientRect();
            return { hidden: i.hidden || getComputedStyle(i).display === 'none', iw: r(i).width, ih: r(i).height, sh: r(s).height, ch: r(c).height,
                fs: !!document.fullscreenEnabled, fullBtn: !!document.querySelector('#wins button[data-gv-full]:not([hidden])') }; }""")
        check(not m["hidden"] and m["iw"] > 100 and m["ih"] > 60, f"{tag}: the picture shows ({m['iw']:.0f}x{m['ih']:.0f}, fullscreen {m['fs']})")
        if w > h:
            check(m["sh"] >= 0.68 * h, f"{tag}: the stage has most of the screen height ({m['sh']:.0f} of {h})")
        else:
            # Paging never moves the toolbar: Next stays under the thumb whatever the shape of the picture.
            ys = []
            for _ in range(3):
                ys.append(round(pg.locator("#wins .gv-tools").bounding_box()["y"]))
                pg.locator("#wins a[data-gv-next]").tap()
                pg.wait_for_timeout(250)
            check(len(set(ys)) == 1, f"{tag}: the toolbar stays put while paging {ys}")
            # A double tap zooms in and back (read from the pointer events, not dblclick).
            sb = pg.locator("#wins .gv-stage").bounding_box()
            for _ in range(2):
                pg.touchscreen.tap(sb["x"] + sb["width"] / 2, sb["y"] + sb["height"] / 2)
                pg.wait_for_timeout(120)
            pg.wait_for_timeout(150)
            check(pg.locator("#wins .gv-stage").get_attribute("data-zoom") != "fit", f"{tag}: a double tap zooms in")
            pg.locator("#wins [data-gv-zoom='fit']").tap()
            pg.locator("#wins [data-gv-show]").tap()
            st = pg.evaluate("(() => { const b = document.querySelector('#wins [data-gv-show]'); return [b.getAttribute('aria-pressed'), getComputedStyle(b).backgroundImage, b.querySelector('use').getAttribute('href')]; })()")
            check(st[0] == "true" and st[1] == "none" and st[2].endswith("#i-c-pause"), f"{tag}: a running slideshow shows as pressed with a pause icon {st}")
            pg.locator("#wins [data-gv-show]").tap()
        shot(pg, f"webkit-{w}x{h}-viewer")
        # Full screen: iPhone Safari has no Fullscreen API, so the window covers the screen itself.
        if w > h:
            pg.locator("#wins .gv-tools .gv-fullb").tap()
        else:
            pg.locator("#wins .gv-more summary").tap()
            pg.locator("#wins .gv-mi[data-gv-full]").tap()
        pg.wait_for_timeout(300)
        f = pg.evaluate("(() => { const i = document.querySelector('#wins .gv-img').getBoundingClientRect(), s = document.querySelector('#wins .gv-stage').getBoundingClientRect(); return { fs: !!document.fullscreenElement, imm: !!document.querySelector('#wins .win.gv-imm'), sh: s.height, sw: s.width }; })()")
        check((f["fs"] or f["imm"]) and f["sh"] >= h - 4 and f["sw"] >= w - 8, f"{tag}: Full screen gives the picture the whole screen {f}")
        pg.keyboard.press("Escape")
        pg.wait_for_timeout(200)
        check(pg.locator("#wins .win.gv-imm").count() == 0 and pg.locator("#wins .gv").count() == 1, f"{tag}: Escape leaves full screen, the picture stays")
        close(ctx)
    browser.close()


with sync_playwright() as p:
    run(p)
if failures:
    print(f"{len(failures)} gallery check(s) failed")
    sys.exit(1)
print("gallery-ui ok")

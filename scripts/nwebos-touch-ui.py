#!/usr/bin/env python3
"""Projects sizing and shell taps. WebKit mode emulates touch on the host OS, not native iOS gestures."""
import json
import os
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1]
HOST = "nwebnotfound.dev"
ENGINE = os.environ.get("NWEBOS_TOUCH_ENGINE", "chromium")
WIDE = {"width": 1370, "height": 800}
SAVED_NARROW = [{"k": "portfolio", "p": "/portfolio", "x": 330, "y": 70, "w": 360, "h": 430, "z": 1}]


def new_page(browser, width, height, *, touch=False, stored=None):
    ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=touch,
                              is_mobile=touch, reduced_motion="reduce")
    state = json.dumps(stored or [])
    ctx.add_init_script(f"""if (!sessionStorage.seeded) {{
        sessionStorage.seeded = '1';
        localStorage.setItem('nwebos.booted', '1');
        localStorage.setItem('nwebos.mute', '1');
        localStorage.setItem('nwebos.wins', JSON.stringify({state}));
    }}""")

    def proxy(route):
        url = urlsplit(route.request.url)
        if url.hostname != HOST:
            return route.abort()
        if url.path == "/mc-icon/v2/grass_block":
            return route.fulfill(content_type="image/svg+xml",
                                 body='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>')
        headers = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        url_path = url.path + ("?" + url.query if url.query else "")
        route.fulfill(response=route.fetch(url=BASE + url_path, headers=headers, max_redirects=0))

    ctx.route("**/*", proxy)
    return ctx, ctx.new_page()


def close(ctx):
    ctx.unroute_all(behavior="ignoreErrors")
    ctx.close()


def projects(page, width, sidebar):
    window = page.get_by_role("dialog", name="Projects", exact=True)
    expect(window).to_be_visible()
    assert abs(window.bounding_box()["width"] - width) < 1
    panel = window.locator(".wc")
    assert panel.evaluate("e => e.scrollWidth - e.clientWidth") <= 1, "Projects must not clip horizontally"
    tasks = window.locator(".tasks")
    files = window.locator(".files")
    expect(files).to_be_visible()
    if sidebar:
        expect(tasks).to_be_visible()
        assert tasks.bounding_box()["x"] < files.bounding_box()["x"], "wide Projects puts tasks beside the list"
    elif tasks.is_visible():
        list_box = files.bounding_box()
        assert tasks.bounding_box()["y"] >= list_box["y"] + list_box["height"], "narrow desktop keeps project tasks below the list"
    return window


def tap_once(page, target):
    expect(target).to_be_visible()
    assert target.evaluate("el => getComputedStyle(el).touchAction") == "manipulation"
    target.evaluate("(el) => { window.tapClicks = 0; el.addEventListener('click', () => ++window.tapClicks); }")
    x = target.bounding_box()
    page.touchscreen.tap(x["x"] + x["width"] / 2, x["y"] + x["height"] / 2)
    page.wait_for_function("() => window.tapClicks === 1")


with sync_playwright() as pw:
    browser = getattr(pw, ENGINE).launch()
    for stored in (None, SAVED_NARROW):
        ctx, pg = new_page(browser, 375, 812, stored=stored)
        pg.goto(f"https://{HOST}/en/portfolio")
        projects(pg, 375, False)
        pg.set_viewport_size(WIDE)
        width = 360 if stored else 640
        win = projects(pg, width, not stored)
        pg.reload()
        win = projects(pg, width, not stored)
        if stored:
            # A user can still resize a restored window and recover the wider layout.
            grip = win.locator(".wr").bounding_box()
            x, y = grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2
            pg.mouse.move(x, y)
            pg.mouse.down()
            pg.mouse.move(x + 280, y, steps=6)
            pg.mouse.up()
            projects(pg, 640, True)
            pg.reload()
            projects(pg, 640, True)
        close(ctx)
    ctx, pg = new_page(browser, 1370, 800)
    pg.goto(f"https://{HOST}/en")
    pg.locator('.dicon[data-open="portfolio"]').press("Enter")
    win = projects(pg, 640, True)
    win.locator(".wt .tt").dblclick()
    assert win.evaluate("el => el.classList.contains('max')"), "mouse double-click still maximises"
    win.locator(".wb.mx").click()
    projects(pg, 640, True)
    close(ctx)
    print(f"PASS {ENGINE}: fresh Projects, restored width on resize/reload, mouse drag/maximise, keyboard open")

    for width, height in ((375, 812), (390, 844), (812, 375), (844, 390)):
        portrait = width < height
        ctx, pg = new_page(browser, width, height, touch=True)
        pg.goto(f"https://{HOST}/en")
        assert pg.evaluate("matchMedia('(pointer:coarse)').matches")
        targets = pg.locator(".dicons .dicon").evaluate_all("""icons => icons.map(el => {
            const r = el.getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth &&
                r.top >= 0 && r.bottom <= document.querySelector('.task').getBoundingClientRect().top;
        })""")
        assert targets and all(targets), "launcher icons must fit above the taskbar"
        shortcut = pg.locator('.dicon[data-open="portfolio"]')
        tap_once(pg, shortcut)
        win = projects(pg, width if portrait else 640, not portrait)
        old_catalog = win.locator(".explorer").element_handle()
        assert win.locator(".wt").evaluate("el => getComputedStyle(el).touchAction") == "auto"
        assert win.locator(".wc").evaluate("el => getComputedStyle(el).touchAction") == "auto"
        if ENGINE == "chromium" and width == 375:
            cdp = ctx.new_cdp_session(pg)
            def pinch_points(distance):
                return [{"x": 180 - distance, "y": 260, "id": 0}, {"x": 180 + distance, "y": 260, "id": 1}]
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": pinch_points(32)})
            for distance in (42, 54, 68, 84):
                cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": pinch_points(distance)})
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            pg.wait_for_function("() => visualViewport.scale > 1", timeout=2500)
            print(f"PASS chromium emulated pinch enlarged the visual viewport scale to {pg.evaluate('visualViewport.scale'):.2f}")
            cdp.send("Emulation.setPageScaleFactor", {"pageScaleFactor": 1})
            pg.wait_for_function("() => visualViewport.scale === 1", timeout=2500)

        if portrait:
            search_button = pg.locator("[data-msearch]")
            search_button.evaluate("""el => el.addEventListener('click', () => {
                window.focusedInTap = document.activeElement.id === 'hq';
            })""")
            tap_once(pg, search_button)
            assert pg.evaluate("window.focusedInTap"), "Search focus must be in the initiating tap"
            field, results = pg.locator("#hq"), pg.locator("#hres")
        else:
            button = pg.locator("#startb")
            assert button.bounding_box()["height"] >= 44
            tap_once(pg, button)
            menu = pg.locator("#startm")
            field, results = pg.locator("#smq"), pg.locator("#smres")
            box, field_box = menu.bounding_box(), field.bounding_box()
            assert box["y"] >= 0 and field_box["y"] >= 0
            assert field_box["y"] + field_box["height"] <= height
            assert field.evaluate("e => getComputedStyle(e).fontSize") == "16px"
        expect(field).to_be_focused()
        viewport_scale = pg.evaluate("visualViewport.scale")
        for _ in range(2):
            field.tap()
        pg.wait_for_timeout(350)
        assert pg.evaluate("visualViewport.scale") == viewport_scale, "rapid taps on Search must preserve zoom"
        expect(field).to_be_visible()
        expect(field).to_be_focused()
        field.fill("Projects")
        # Search refreshes the already-open catalog in place. The dialog stays visible
        # while its children are replaced, so wait for the old catalog to detach.
        catalog_url = f"https://{HOST}/en/portfolio"
        with pg.expect_response(lambda r: r.url == catalog_url and r.request.resource_type == "fetch") as refresh:
            tap_once(pg, results.get_by_role("button", name="Projects", exact=False).first)
        assert refresh.value.ok, "Search must fetch the public Projects catalog"
        pg.wait_for_function("old => !old.isConnected", arg=old_catalog)
        old_catalog.dispose()
        win = projects(pg, width if portrait else 640, not portrait)
        header_close = win.locator(".wb.x")
        if not portrait:
            box = header_close.bounding_box()
            assert min(box["width"], box["height"]) >= 44
        tap_once(pg, header_close)
        expect(win).to_have_count(0)

        if portrait:
            tap_once(pg, pg.locator("[data-quick]"))
            expect(pg.locator(".qs")).to_be_visible()
        else:
            lang = pg.locator(".tray .lang [hreflang=en]").bounding_box()
            assert min(lang["width"], lang["height"]) >= 44
            # Test swiping last. Compositor scrolling can continue after touchEnd, so later
            # Search taps must not share a menu that is still moving or being reset.
            pg.locator("#startb").click()
            expect(menu).to_be_visible()
            if ENGINE == "chromium":
                cdp = ctx.new_cdp_session(pg)
                cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 130, "y": 260}]})
                for y in (242, 217, 180, 130):
                    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": 130, "y": y}]})
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
                pg.wait_for_function("() => document.getElementById('startm').scrollTop > 0", timeout=2500)
            else:
                assert menu.evaluate("e => { e.scrollTop = e.scrollHeight; return e.scrollTop > 0; }")
            expect(menu).to_be_visible()
            expect(pg.locator(".win")).to_have_count(0)

        meta = pg.locator('meta[name="viewport"]').get_attribute("content").lower()
        assert "user-scalable" not in meta and "maximum-scale" not in meta
        close(ctx)
        print(f"PASS {ENGINE} touch emulation {width}x{height}: launcher, Search, taskbar, one click per tap, window chrome")

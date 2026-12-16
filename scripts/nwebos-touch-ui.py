#!/usr/bin/env python3
"""Projects sizing and shell taps. WebKit mode emulates touch on the host OS, not native iOS gestures."""
import json
import os
import re
import sys
from urllib.parse import urlsplit

from browser_routes import close_static_context, static_routes
from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1]
HOST = "nwebnotfound.dev"
ENGINE = os.environ.get("NWEBOS_TEST_ENGINE") or os.environ.get("NWEBOS_TOUCH_ENGINE", "chromium")
WIDE = {"width": 1370, "height": 800}
SAVED_NARROW = [{"k": "portfolio", "p": "/portfolio", "x": 330, "y": 70, "w": 360, "h": 430, "z": 1}]


def new_page(browser, width, height, *, touch=False, stored=None, motion="reduce"):
    ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=touch,
                              is_mobile=touch, reduced_motion=motion)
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

    static_routes(ctx, proxy)
    return ctx, ctx.new_page()


def projects(page, width, sidebar):
    window = page.get_by_role("dialog", name="Projects", exact=True)
    expect(window).to_be_visible()
    assert abs(window.bounding_box()["width"] - width) < 1
    panel = window.locator(".wc")
    assert panel.evaluate("e => e.scrollWidth - e.clientWidth") <= 1, "Projects must not clip horizontally"
    expect(window.locator(".project-catalog")).to_be_visible()
    assert window.evaluate("""(win, sidebar) => {
        const tasks = win.querySelector(".tasks").getBoundingClientRect();
        const catalog = win.querySelector(".project-catalog").getBoundingClientRect();
        return tasks.width > 0 && (sidebar ? tasks.right <= catalog.left : tasks.bottom <= catalog.top);
    }""", sidebar), "Project links sit beside the catalog when wide and above it when narrow"
    assert window.evaluate("""win => [...win.querySelectorAll(".wt .wb, .wm-trigger, .projects a")]
        .filter(el => el.offsetWidth).every(el => {
            const mouseChrome = el.matches(".wt .wb,.wm-trigger") &&
                matchMedia("(min-width:701px) and (hover:hover) and (pointer:fine)").matches &&
                !matchMedia("(any-pointer:coarse)").matches;
            const size = mouseChrome ? 26 : 44;
            return el.offsetWidth >= size && el.offsetHeight >= size;
        })"""), "Projects keeps 44px touch targets and compact mouse window controls"
    return window


def tap_once(page, target):
    expect(target).to_be_visible()
    assert target.evaluate("el => getComputedStyle(el).touchAction") == "manipulation"
    target.evaluate("(el) => { window.tapClicks = 0; el.addEventListener('click', () => ++window.tapClicks); }")
    x = target.bounding_box()
    page.touchscreen.tap(x["x"] + x["width"] / 2, x["y"] + x["height"] / 2)
    page.wait_for_function("() => window.tapClicks === 1")


def search_eggs(browser, width, reduced, lang):
    phone = width == 375
    ctx, page = new_page(browser, width, 812, touch=phone,
                         motion="reduce" if reduced else "no-preference")
    page.goto(f"https://{HOST}/" + ("en" if lang == "en" else ""))
    if phone:
        search_box = page.locator(".hsearch").bounding_box()
        first_icon = page.locator(".dicon").first.bounding_box()
        assert first_icon["y"] >= search_box["y"] + search_box["height"], (first_icon, search_box)
    desktop = page.locator('.dicon[data-open="terminal"]')
    desktop.press("Enter")
    terminal = page.locator('.win[aria-label="Terminal"]')
    command = terminal.locator("input")
    command.press_sequentially("67")
    command.press("Enter")
    expect(page.locator(".search-wink")).to_be_empty()
    command.fill("pwd")
    command.press("Enter")
    expect(terminal.locator(".term-entries pre").last).to_have_text("~/")
    command.fill("unfinished command")

    trigger = page.locator("[data-msearch]" if phone else "#startb")
    (trigger.tap if phone else trigger.click)()
    field = page.locator("#hq" if phone else "#smq")
    results = page.locator("#hres" if phone else "#smres")
    expect(field).to_be_focused()
    if phone:
        expect(terminal).to_be_hidden()
    scene = page.locator(".desktop-scene")
    wink = page.locator(".search-wink")
    scene.evaluate("""el => {
        const animate = el.animate.bind(el);
        window.searchMotionCalls = [];
        el.animate = (frames, options) => {
            window.searchMotionCalls.push([frames.map(frame => frame.transform), options]);
            return animate(frames, options);
        };
    }""")
    window_state = terminal.evaluate("e => [e.classList.contains('min'),e.style.cssText]")
    initial_url = page.url

    counter = results.locator("[data-visitor-counter]")
    for other in ("barrel", "barrelroll ", "Barrelroll", "067", "67x"):
        field.fill(other)
        field.press("Enter")
        expect(counter).to_have_count(0)
        expect(wink).to_be_empty()
        assert page.evaluate("window.searchMotionCalls.length") == 0

    for i, query in enumerate(("barrelroll", "67"), 1):
        field.fill(query)
        expect(results).to_be_visible()
        expect(wink).to_be_empty()
        assert page.evaluate("window.searchMotionCalls.length") == (0 if reduced else i - 1)
        search_results = results.inner_text()
        native_submit = phone and query == "67"
        if query == "67":
            expect(counter).to_be_visible()
            expect(results.locator(".none")).to_have_count(0)
            expect(counter).to_contain_text("000067")
            field.evaluate("""e => {
                e.dispatchEvent(new CompositionEvent('compositionstart'));
                e.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',isComposing:true}));
                e.dispatchEvent(new Event('search'));
                e.dispatchEvent(new CompositionEvent('compositionend'));
            }""")
            expect(wink).to_be_empty()
        if native_submit:
            field.tap()
        # Desktop Search inherits the Start menu's opening transform.
        field.evaluate("""e => Promise.allSettled(e.closest('#startm, .hsearch')
            .getAnimations({subtree: true}).map(animation => animation.finished))""")
        position = field.bounding_box()
        if native_submit:
            field.evaluate("""e => {
                e.form.requestSubmit();
                e.dispatchEvent(new Event('search')); // duplicate notification for the same action
            }""")
        else:
            field.press("Enter")
        expect(field).to_be_focused()
        expect(field).to_have_value(query)
        assert results.inner_text() == search_results
        assert page.url == initial_url
        assert terminal.evaluate("e => [e.classList.contains('min'),e.style.cssText]") == window_state
        actual = field.bounding_box()
        assert all(abs(actual[key] - position[key]) < 1 for key in position), (position, actual)
        if query == "67":
            expect(wink).to_be_in_viewport(ratio=1)
            expect(wink).to_contain_text("67")
            expect(wink.locator("svg")).to_have_count(2)
            assert wink.evaluate("e => getComputedStyle(e).pointerEvents") == "none"
            assert wink.evaluate("""e => [...e.querySelectorAll('svg')].every(paw =>
                paw.getBoundingClientRect().width > 36 && paw.getBoundingClientRect().height > 56)""")
            if reduced:
                assert wink.evaluate("e => e.getAnimations({subtree:true}).length === 0")
            else:
                # Sample the actual two poses, including the opposite direction on the right paw.
                pose = wink.evaluate("""e => {
                    const paws = [...e.querySelectorAll('svg')];
                    return [150,450].map(ms => {
                        for (const paw of paws) paw.getAnimations()[0].currentTime = ms;
                        return paws[0].getBoundingClientRect().top - paws[1].getBoundingClientRect().top;
                    });
                }""")
                assert pose[0] < -10 and pose[1] > 10, pose
        if reduced:
            expect(wink).not_to_be_empty()
            assert wink.evaluate("e => getComputedStyle(e).animationName") == "none"
            assert page.evaluate("window.searchMotionCalls.length") == 0
            if i == 1:
                expect(wink).to_be_empty(timeout=4000)
        else:
            calls = page.evaluate("window.searchMotionCalls")
            assert len(calls) == i, calls
            if query == "barrelroll":
                assert calls[-1][0] == ["rotate(0turn)", "rotate(1turn)"]
                assert calls[-1][1]["iterations"] == 1 and calls[-1][1]["duration"] == 700
                expect(wink).to_be_empty()
            else:
                assert calls[-1][1]["iterations"] == 3
            page.wait_for_function("() => !document.querySelector('.desktop-scene').getAnimations().length")
            assert scene.evaluate("e => getComputedStyle(e).transform") == "none"

    expect(wink).to_be_empty(timeout=4000)
    (counter.tap if phone else counter.click)()
    expect(wink).to_be_in_viewport()
    expect(field).to_have_value("67")
    assert page.url == initial_url
    field.press("Escape")
    expect(wink).to_be_empty()
    # Phone: the bar's search button only shows while an app covers the launcher; the app went down for the search,
    # so focus returns to Home and the launcher's own field starts the next search.
    expect(page.locator("[data-home]") if phone else trigger).to_be_focused()
    if phone:
        expect(trigger).to_be_hidden()
        desktop.tap()
    else:
        desktop.press("Enter")
    expect(terminal.locator(".term-entries pre").last).to_have_text("~/")
    expect(command).to_have_value("unfinished command")
    expect(trigger).to_be_visible()   # the Terminal is open again: Quick Launch search is back in the bar
    (trigger.tap if phone else trigger.click)()
    field.fill("Projects" if lang == "en" else "Projekte")
    if phone:
        results.locator("button[data-i]").first.tap()
    else:
        field.press("Enter")
    expect(page.get_by_role("dialog", name="Projects" if lang == "en" else "Projekte", exact=True)).to_be_visible()
    assert page.evaluate("window.searchMotionCalls.length") == (0 if reduced else 3)
    close_static_context(ctx)
    print(f"PASS {ENGINE} Search eggs at {width}px {lang}, reduced motion={reduced}: exact submit, work, focus and normal results")


def compact_desktop(browser, lang):
    ctx, page = new_page(browser, 375, 812, touch=True)
    ctx.add_init_script('localStorage.setItem("nwebos.wallpaper", "studio")')
    page.goto(f"https://{HOST}/{lang}")
    scene = page.locator('.desktop-scene[data-paper="studio"]')
    pet = scene.locator("[data-hill-cat]")
    expect(pet).to_be_visible()
    for width, height in ((320, 454), (375, 495), (390, 320), (465, 310), (480, 360), (568, 320), (724, 354)):
        page.set_viewport_size(dict(width=width, height=height))
        page.wait_for_function("""() => {
            const bar = document.querySelector(".task").getBoundingClientRect();
            const top = document.querySelector(".hsearch").getBoundingClientRect().bottom;
            return [...document.querySelectorAll(".dicon,[data-hill-cat]")].every(el => {
                const b = el.getBoundingClientRect();
                return b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth &&
                    b.top >= top && b.bottom <= bar.top + 1 &&
                    el.contains(document.elementFromPoint(b.x + b.width/2, b.y + b.height/2));
            });
        }""")
        split = scene.locator(".dicon > span:last-child").evaluate_all("""labels => labels.filter(el =>
            !/[ -]/.test(el.textContent.trim()) && el.offsetHeight > 1.8 * parseFloat(getComputedStyle(el).fontSize)
        ).map(el => el.textContent)""")
        assert not split, (lang, width, height, split)
    pet.tap()
    expect(scene.locator("[data-cat-talk]")).not_to_have_text("")
    close_static_context(ctx)
    print(f"PASS {ENGINE} {lang}: short desktop labels, tap targets and the cat on the fence")


def crowded_taskbar(browser):
    # Landscape uses the real taskbar. Force more windows than it can fit.
    ctx, page = new_page(browser, 740, 360, touch=True)
    page.goto(f"https://{HOST}/en")
    buttons = page.locator("#tbtns [role=tab]")
    for app in ("about", "terminal", "music", "five", "mines", "trash", "portfolio", "blog", "writing"):
        page.locator("#startb").tap()
        link = page.locator(f'#startm .progs [data-open="{app}"]')
        name = link.locator("span").last.inner_text()
        link.tap()
        expect(page.locator(".win.focus .wt .tt")).to_have_text(name)
    expect(buttons).to_have_count(9)
    assert page.locator("#tbtns").evaluate("bar => bar.scrollWidth > bar.clientWidth")

    def fully_visible(button):
        expect(button).to_be_in_viewport(ratio=0.99)
        assert button.evaluate("""button => {
            const box = button.getBoundingClientRect(), bar = button.parentElement.getBoundingClientRect();
            const icon = button.querySelector('img,svg').getBoundingClientRect();
            return box.left >= bar.left - 1 && box.right <= bar.right + 1 && box.width >= 44 &&
                Math.abs(icon.left + icon.right - box.left - box.right) <= 2;
        }"""), "the whole icon button should be within the taskbar"

    fully_visible(buttons.last)
    expect(buttons.last).to_have_accessible_name("Writing")
    expect(buttons.last).to_have_attribute("title", "Writing")
    buttons.last.focus()
    for key, index in [("Home", 0), ("ArrowLeft", -1), ("ArrowRight", 0), ("End", -1), ("ArrowLeft", -2)]:
        page.keyboard.press(key)
        expect(buttons.nth(index)).to_be_focused()
        fully_visible(buttons.nth(index))
        expect(buttons.last).to_have_attribute("aria-selected", "true")
    page.keyboard.press("Enter")
    expect(page.locator(".win.focus .wt .tt")).to_have_text("Blog")
    for index in (-1, 0):
        page.keyboard.press("Alt+w")
        expect(buttons.nth(index)).to_have_attribute("aria-selected", "true")
        fully_visible(buttons.nth(index))
    # Minimizing the first app reveals the last one. Keyboard focus must
    # not stay on an offscreen button when the strip follows the new app.
    buttons.first.press("Enter")
    expect(buttons.last).to_be_focused()
    fully_visible(buttons.last)
    page.keyboard.press("Home")
    page.keyboard.press("Enter")
    expect(buttons.first).to_have_attribute("aria-selected", "true")
    page.locator(".win.focus .wb.mn").press("Enter")
    expect(buttons.last).to_be_focused()
    fully_visible(buttons.last)
    page.set_viewport_size(WIDE)
    expect(buttons.first.locator("span")).to_have_text("About me")
    assert buttons.first.locator("span").evaluate("s => s.offsetWidth >= s.scrollWidth")
    buttons.first.tap()
    expect(buttons.first).to_have_attribute("aria-selected", "true")
    buttons.last.tap()
    expect(buttons.last).to_have_attribute("aria-selected", "true")
    page.set_viewport_size({"width": 390, "height": 844})
    expect(buttons.last).to_be_hidden()
    page.set_viewport_size({"width": 740, "height": 360})
    fully_visible(buttons.last)
    close_static_context(ctx)
    print(f"PASS {ENGINE}: crowded taskbar icon labels, keyboard navigation, activation and phone rotation")



def fitted_windows(browser):
    """A window fitted to its content shows all of it, also while the opening animation scales it."""
    shrunk = 0
    for motion in ("no-preference", "reduce"):
        for app in ("trash", "writing", "blog", "about"):
            for direct in (True, False):
                ctx, pg = new_page(browser, 1280, 800, motion=motion)
                pg.goto(f"https://{HOST}/{app if direct else ''}", wait_until="load")
                if not direct:
                    pg.locator(f'.dicon[data-open="{app}"]').dblclick()
                win = pg.locator(".win.focus")
                expect(win).to_be_visible()
                expect(win).not_to_have_class(re.compile(r"\bopening\b"))
                size = win.evaluate("""w => {
                    const c = w.querySelector('.wc');
                    return { height: w.offsetHeight, hidden: c.scrollHeight - c.clientHeight };
                }""")
                default = pg.evaluate("k => +document.getElementById('app-' + k).dataset.h", app)
                if size["height"] < default:
                    shrunk += 1
                    assert size["hidden"] <= 0, (motion, app, direct, size)
                close_static_context(ctx)
    assert shrunk, "at least one short window shrinks"
    print(f"PASS {ENGINE}: {shrunk} fitted windows show all their content, with and without the opening animation")


with sync_playwright() as pw:
    browser = getattr(pw, ENGINE).launch(executable_path=os.environ.get("WEBKIT_EXECUTABLE_PATH") if ENGINE == "webkit" else None)
    crowded_taskbar(browser)
    fitted_windows(browser)
    for language in ("de", "en"):
        compact_desktop(browser, language)
    for stored in (None, SAVED_NARROW, [{**SAVED_NARROW[0], "w": 408}]):
        ctx, pg = new_page(browser, 375, 812, stored=stored)
        pg.goto(f"https://{HOST}/en/portfolio")
        projects(pg, 375, False)
        pg.set_viewport_size(WIDE)
        width = stored[0]["w"] if stored else 640
        win = projects(pg, width, not stored)
        pg.reload()
        win = projects(pg, width, not stored)
        if stored:
            # A user can still resize a restored window and recover the wider layout.
            grip = win.locator(".wr").bounding_box()
            x, y = grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2
            pg.mouse.move(x, y)
            pg.mouse.down()
            pg.mouse.move(x + 640 - width, y, steps=6)
            pg.mouse.up()
            projects(pg, 640, True)
            pg.reload()
            projects(pg, 640, True)
        close_static_context(ctx)
    ctx, pg = new_page(browser, 1370, 800)
    pg.goto(f"https://{HOST}/en")
    pg.locator('.dicon[data-open="portfolio"]').press("Enter")
    win = projects(pg, 640, True)
    win.locator(".wt .tt").dblclick()
    assert win.evaluate("el => el.classList.contains('max')"), "mouse double-click still maximises"
    win.locator(".wb.mx").click()
    projects(pg, 640, True)
    pg.locator("#startb").press("Space")
    expect(pg.locator("#startm")).to_be_visible()
    assert pg.locator("#startm .smmid a").first.bounding_box()["height"] >= 44
    pg.keyboard.press("Escape")
    expect(pg.locator("#startm")).to_be_hidden()
    close_static_context(ctx)
    print(f"PASS {ENGINE}: fresh Projects, restored width on resize/reload, mouse drag/maximise, keyboard open")

    # Also exercise a short usable viewport with the screen cutout and
    # gesture area excluded (812 - 2 × 44, 375 - 21). No physical device here.
    for width, height in ((375, 812), (390, 844), (812, 375), (844, 390), (724, 354)):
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
        if portrait:
            assert pg.locator(".dicons .dicon").evaluate_all("""icons => icons.every(el => {
                const tile = el.parentElement.getBoundingClientRect();
                const icon = el.querySelector(':scope > :is(svg,img,.dsc):not([hidden])').getBoundingClientRect();
                return Math.abs(icon.left + icon.width / 2 - tile.left - tile.width / 2) <= 1;
            })"""), "phone launcher icons stay centered in their tiles"
        shortcut = pg.locator('.dicon[data-open="portfolio"]')
        tap_once(pg, shortcut)
        win = projects(pg, width, not portrait)  # a phone on its side fills the workspace
        assert win.locator(".wt").evaluate("el => getComputedStyle(el).touchAction") == "auto"
        assert win.locator(".wt").evaluate("""bar =>
            bar.querySelector(".tt").getBoundingClientRect().left -
            bar.firstElementChild.getBoundingClientRect().right >= 5
        """), "window title must clear its icon in both orientations"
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
        assert field.evaluate("e => getComputedStyle(e).fontSize") == "16px", "Touch Search must avoid iOS focus zoom in either orientation"
        expect(field).to_be_focused()
        viewport_scale = pg.evaluate("visualViewport.scale")
        for _ in range(2):
            field.tap()
        pg.wait_for_timeout(350)
        assert pg.evaluate("visualViewport.scale") == viewport_scale, "rapid taps on Search must preserve zoom"
        expect(field).to_be_visible()
        expect(field).to_be_focused()
        # Search can refresh an already open folder. Force the response to
        # arrive after Close on the wide phone, independent of Worker speed.
        if width == 844:
            pg.evaluate("""() => {
                const fetch = window.fetch;
                window.fetch = async (...args) => {
                    const response = await fetch(...args);
                    if (new URL(response.url).pathname.endsWith('/portfolio')) {
                        const text = response.text.bind(response);
                        response.text = async () => {
                            const value = await text();
                            await new Promise(resolve => { window.releaseProjects = resolve; });
                            return value;
                        };
                        window.fetch = fetch;
                    }
                    return response;
                };
            }""")
        field.fill("Projects")
        tap_once(pg, results.get_by_role("button", name="Projects", exact=False).first)
        win = projects(pg, width, not portrait)  # a phone on its side fills the workspace
        header_close = win.locator(".wb.x")
        if not portrait:
            box = header_close.bounding_box()
            assert min(box["width"], box["height"]) >= 44
        if width == 844:
            pg.wait_for_function("() => typeof window.releaseProjects === 'function'")
        tap_once(pg, header_close)
        expect(win).to_have_count(0)
        if width == 844:
            pg.evaluate("""async () => {
                window.releaseProjects();
                await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
            }""")
            assert pg.locator(".win").count() == 0, "a late Projects response reopened a closed folder"
            assert urlsplit(pg.url).path in ("/en", "/en/"), "closing must keep the desktop address"

        if portrait:
            tap_once(pg, pg.locator("[data-quick]"))
            expect(pg.locator(".qs")).to_be_visible()
        else:
            # Test swiping last. Compositor scrolling can continue after touchEnd, so later
            # Search taps must not share a menu that is still moving or being reset.
            pg.locator("#startb").click()
            expect(menu).to_be_visible()
            lang = pg.locator("#startm .lang [hreflang=en]").evaluate("e => [e.offsetWidth, e.offsetHeight]")
            assert min(lang) >= 44, lang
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
        assert "viewport-fit=cover" not in "".join(meta.split()), "keep the automatic safe area"
        assert pg.evaluate("""() => [...document.querySelectorAll('.task button')]
            .filter(b => b.offsetWidth && !b.closest('#tbtns')).every(b => {
                const r = b.getBoundingClientRect();
                return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
            })"""), "taskbar controls must fit the usable screen"
        close_static_context(ctx)
        print(f"PASS {ENGINE} touch emulation {width}x{height}: launcher, Search, taskbar, one click per tap, window chrome")

    for width, lang in ((375, "de"), (1280, "en")):
        for reduced in (False, True):
            search_eggs(browser, width, reduced, lang)

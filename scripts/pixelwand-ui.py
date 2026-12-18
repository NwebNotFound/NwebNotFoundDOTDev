#!/usr/bin/env python3
"""Pixelwand preview in real NwebOS chrome. Only Playwright installs the fixture routes.

Run with a local Wrangler preview: python scripts/pixelwand-ui.py http://127.0.0.1:8797
Set PIXELWAND_ENGINE=webkit for optional touch coverage and PIXELWAND_SHOTS for screenshots.
"""
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import time
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1]
HOST = "nwebnotfound.dev"
SHOTS = os.environ.get("PIXELWAND_SHOTS")
ENGINE = os.environ.get("PIXELWAND_ENGINE", "chromium")
FIXTURE = "/__pixelwand_fixture__/"
BOOT = """
const style = document.createElement('link');
style.rel = 'stylesheet';
style.href = '/design/nwebos-pixelwand.css';
document.head.append(style);
import('/design/nwebos-pixelwand.js').then(({ mountPixelwand }) => {
    const cleanups = new WeakMap();
    const endpoint = '/__pixelwand_fixture__/board';
    const source = {
        load: signal => fetch(endpoint, { signal }).then(r => {
            if (!r.ok) throw new Error(r.status);
            return r.json();
        }),
        place: (body, signal) => fetch(endpoint, {
            method: 'POST', signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
        }).then(r => {
            if (!r.ok && r.status !== 429) throw new Error(r.status);
            return r.json();
        }),
    };
    NwebOS.register('soon', {
        mount(content, {lang}) {
            const root = document.createElement('div');
            root.className = 'pw';
            content.append(root);
            cleanups.set(content, mountPixelwand(root, {lang, source, preview: true}));
        },
        unmount(content) { cleanups.get(content)?.(); cleanups.delete(content); },
    });
});
"""


class Board:
    """One synthetic writer, explicit transactions and a clock controlled by the test."""
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            CREATE TABLE pixels (x INTEGER, y INTEGER, c INTEGER, PRIMARY KEY (x, y));
            CREATE TABLE cooldown (id INTEGER PRIMARY KEY CHECK(id=1), next_at INTEGER NOT NULL);
            INSERT INTO cooldown VALUES (1, 0);
        """)
        # The approved mockup's sky, grass, sun, clouds and cat use sample pixels.
        art = {(x, y): (11 if y < 28 else 10 if y < 70 else 8 if y < 76 else 9 if y < 100 else 15)
               for y in range(128) for x in range(128)}
        for dy in range(-9, 10):
            for dx in range(-9, 10):
                if dx * dx + dy * dy <= 72:
                    art[104 + dx, 20 + dy] = 5 if dx * dx + dy * dy > 50 else 6
        for x, y, width in ((14, 14, 22), (52, 8, 16), (70, 26, 20)):
            for dx in range(width):
                art[x + dx, y] = art[x + dx, y + 1] = 1
        cat = ("..kkk......kkk..", "..kck......kck..", ".kkkkkkkkkkkkkk.", ".kccccccccccccck",
               ".kcckkccccckkcck", ".kcckkccccckkcck", ".kcppcccccccppck", ".kcccccckkccccck", ".kkkkkkkkkkkkkkk")
        colors = {"k": 0, "c": 7, "p": 14}
        for y, row in enumerate(cat):
            for x, mark in enumerate(row):
                if mark in colors:
                    for dy in (0, 1):
                        for dx in (0, 1):
                            art[12 + 2*x + dx, 46 + 2*y + dy] = colors[mark]
        self.db.executemany("INSERT INTO pixels VALUES (?, ?, ?)", ((x, y, c) for (x, y), c in art.items()))
        self.db.commit()
        self.elapsed = 0
        self.attempts = 0
        self.fail_next = False

    def now(self):
        return time.time_ns() // 1_000_000 + self.elapsed

    def data(self):
        return dict(now=self.now(), next_at=self.db.execute("SELECT next_at FROM cooldown").fetchone()[0])

    def snapshot(self):
        return dict(**self.data(), pixels=[dict(row) for row in self.db.execute("SELECT x,y,c FROM pixels")])

    def place(self, pixel):
        self.attempts += 1
        if self.fail_next:
            self.fail_next = False
            return 500, {}
        if not isinstance(pixel, dict) or set(pixel) != {"x", "y", "c"} or not all(
            type(pixel[k]) is int and 0 <= pixel[k] < limit for k, limit in (("x", 128), ("y", 128), ("c", 16))
        ):
            return 400, {}
        self.db.execute("BEGIN IMMEDIATE")
        with self.db:
            data = self.data()
            if data["now"] < data["next_at"]:
                return 429, dict(**data, placed=False)
            self.db.execute("INSERT OR REPLACE INTO pixels (x,y,c) VALUES (:x,:y,:c)", pixel)
            data["next_at"] = data["now"] + 60000
            self.db.execute("UPDATE cooldown SET next_at=?", (data["next_at"],))
            return 200, dict(**data, placed=True)


def context(browser, width, height, *, board=None, night=False, touch=False, fixture=None):
    ctx = browser.new_context(viewport=dict(width=width, height=height), has_touch=touch,
                              is_mobile=touch, reduced_motion="reduce")
    ctx.add_init_script(f"""
        localStorage.setItem('nwebos.booted', '1');
        localStorage.setItem('summer-theme', 'summer-{"night" if night else "day"}');
    """)

    def route(r):
        url = urlsplit(r.request.url)
        if url.hostname != HOST:
            return r.abort()
        if url.path == "/mc-icon/v2/grass_block":
            return r.fulfill(content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg"/>')
        if fixture and url.path.startswith(FIXTURE):
            return fixture(r, url)
        if board and url.path == FIXTURE + "boot.js":
            return r.fulfill(content_type="application/javascript", body=BOOT)
        if board and url.path == FIXTURE + "board":
            status, data = (200, board.snapshot()) if r.request.method == "GET" else board.place(r.request.post_data_json)
            return r.fulfill(status=status, json=data)
        headers = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        response = r.fetch(url=BASE + url.path + ("?" + url.query if url.query else ""), headers=headers, max_redirects=0)
        if 300 <= response.status < 400:
            # A fulfilled redirect can bypass Playwright's local-only routing.
            return r.abort()
        if (board or fixture) and r.request.is_navigation_request() and url.path.endswith("/pixelwand"):
            html, count = re.subn(r'(id="app-soon"[^>]+?) data-w="460" data-h="250" data-x="460" data-y="200"',
                                  rf'\1 data-module="{FIXTURE}boot.js" data-w="1000" data-h="640" data-x="140" data-y="40"',
                                  response.text())
            assert count == 1, "attach fixture to the existing Pixelwand window"
            return r.fulfill(response=response, body=html)
        r.fulfill(response=response)

    ctx.route("**/*", route)
    return ctx


def close(ctx):
    ctx.unroute_all(behavior="ignoreErrors")
    ctx.close()


def shot(page, name):
    if SHOTS:
        directory = Path(SHOTS)
        directory.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=directory / f"{name}.png", animations="disabled")


def rgba(page, x, y):
    return page.locator(".pw-stage canvas").evaluate(
        "(el, [x, y]) => Array.from(el.getContext('2d').getImageData(x, y, 1, 1).data)", [x, y])


def wait_for_pixel(page, x, y, expected):
    page.wait_for_function(
        """([x,y,value]) => document.querySelector('.pw-stage canvas')?.getContext('2d')
                .getImageData(x,y,1,1).data.join(',') === value.join(',')""",
        arg=[x, y, expected])


def no_overflow(stage):
    assert stage.evaluate("""el => {
        const win = el.closest('.wc');
        return win.scrollWidth <= win.clientWidth + 1 &&
            [...win.querySelectorAll('.pw button')].every(b => b.offsetWidth >= 36 && b.offsetHeight >= 36);
    }"""), "Pixelwand controls must remain reachable without horizontal scrolling"


def contrast(page):
    def luminance(rgb):
        parts = [int(value)/255 for value in re.findall(r"\d+", rgb)[:3]]
        return sum(weight * (value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4)
                   for weight, value in zip((.2126, .7152, .0722), parts))

    pairs = page.locator(".pw").evaluate("""el => {
        const color = x => getComputedStyle(x).color;
        const bg = x => getComputedStyle(x).backgroundColor;
        return ['.pw-tools b', '.pw-preview'].map(selector => [color(el.querySelector(selector)), bg(el)]);
    }""")
    for pair in pairs:
        low, high = sorted(map(luminance, pair))
        assert (high + .05)/(low + .05) >= 4.5, pair


def overlap(page):
    """Visible share of the board per axis, as a fraction of the stage."""
    return page.evaluate("""() => {
        const s = document.querySelector('.pw-stage').getBoundingClientRect();
        const c = document.querySelector('.pw-stage canvas').getBoundingClientRect();
        const w = Math.min(s.right, c.right) - Math.max(s.left, c.left);
        const h = Math.min(s.bottom, c.bottom) - Math.max(s.top, c.top);
        return { w: w / s.width, h: h / s.height, cw: c.width, ch: c.height, sw: s.width, sh: s.height };
    }""")


def navigation(page):
    """Fixes 2 and 4: proportional wheel zoom and a pan that never empties the stage."""
    stage = page.locator(".pw-stage")
    canvas = stage.locator("canvas")
    page.get_by_role("button", name="Fit", exact=True).click()
    bounds = stage.bounding_box()
    x, y = bounds["x"] + bounds["width"]/2, bounds["y"] + bounds["height"]/2
    page.mouse.move(x, y)
    start = canvas.bounding_box()["width"]
    for _ in range(3):
        page.mouse.wheel(0, -100)
        page.wait_for_timeout(30)
    ratio = canvas.bounding_box()["width"] / start
    assert 1.9 < ratio < 2.2, f"three mouse ticks should double the zoom, got {ratio}"
    # Trackpad sized deltas are gentle.
    before = canvas.bounding_box()["width"]
    page.mouse.wheel(0, -4)
    page.wait_for_timeout(30)
    gentle = canvas.bounding_box()["width"] / before
    assert 1 < gentle < 1.05, gentle
    # Drag far off in every direction at two zoom levels: the board never leaves the stage empty.
    for zoom_in in (False, True):
        page.get_by_role("button", name="Fit", exact=True).click()
        if zoom_in:
            page.get_by_role("slider").focus()
            page.keyboard.press("End")
        for dx, dy in ((4000, 0), (-4000, 0), (0, 4000), (0, -4000)):
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + dx, y + dy, steps=3)
            page.mouse.up()
            seen = overlap(page)
            if seen["cw"] <= seen["sw"]:
                assert seen["w"] * seen["sw"] >= seen["cw"] - 1, ("small board stays inside", dx, dy, seen)
            else:
                assert seen["w"] >= .49, ("half the stage stays covered", dx, dy, seen)
            if seen["ch"] <= seen["sh"]:
                assert seen["h"] * seen["sh"] >= seen["ch"] - 1, ("small board stays inside", dx, dy, seen)
            else:
                assert seen["h"] >= .49, ("half the stage stays covered", dx, dy, seen)
    # Keyboard: Shift+arrows pan, 0 fits.
    page.get_by_role("button", name="Fit", exact=True).click()
    page.get_by_role("slider").focus()
    page.keyboard.press("PageUp")
    stage.focus()
    shifted = canvas.bounding_box()["x"]
    stage.press("Shift+ArrowRight")
    assert canvas.bounding_box()["x"] != shifted, "Shift+arrow pans the view"
    stage.press("0")
    assert abs(overlap(page)["cw"] - start) < 1
    page.get_by_role("button", name="Fit", exact=True).click()


def desktop(browser):
    board = Board()
    ctx = context(browser, 1280, 800, board=board)
    page = ctx.new_page()
    page.goto(f"https://{HOST}/en/pixelwand")
    stage = page.locator(".pw-stage")
    expect(stage).to_be_visible()
    no_overflow(stage)
    contrast(page)
    button = page.get_by_role("button", name="Place pixel")
    expect(button).to_have_attribute("aria-disabled", "true")
    stage.focus()
    stage.press("ArrowRight")
    expect(stage.locator(".pw-coords")).to_have_text("x 65 · y 64 · Yellow")
    expect(stage).to_be_focused()
    assert stage.evaluate("el => getComputedStyle(el).outlineWidth") == "3px"

    # Pan with a real mouse and keep the zoom under the mouse pointer.
    scale = page.get_by_role("slider")
    before = float(scale.input_value())
    bounds = stage.bounding_box()
    x, y = bounds["x"] + bounds["width"]/2, bounds["y"] + bounds["height"]/2
    canvas = stage.locator("canvas")
    old = canvas.bounding_box()
    page.mouse.move(x, y)
    page.mouse.wheel(0, -180)
    page.wait_for_function("(old) => +document.querySelector('.pw input').value > old", arg=before)
    new = canvas.bounding_box()
    assert abs((x - old["x"]) / old["width"] - (x - new["x"]) / new["width"]) < .01
    page.mouse.down()
    page.mouse.move(x+50, y+20, steps=4)
    page.mouse.up()
    assert abs(canvas.bounding_box()["x"] - new["x"] - 50) < 1
    expect(stage.locator(".pw-coords")).to_contain_text("x 65 · y 64")
    page.get_by_role("button", name="Fit", exact=True).click()
    expect(scale).to_have_value(str(int(before)))
    navigation(page)
    page.get_by_role("button", name="Grid", exact=True).click()
    expect(stage.locator(".pw-grid")).not_to_be_visible()
    scale.focus()
    scale.press("End")
    expect(scale).to_have_value("32")
    expect(stage.locator(".pw-grid")).to_be_visible()
    stage.press("ArrowDown")
    expect(stage.locator(".pw-coords")).to_have_text("x 65 · y 65 · Yellow")
    expect(stage.locator(".pw-cursor")).to_be_in_viewport()
    page.get_by_role("button", name="Fit", exact=True).click()
    page.get_by_role("button", name="Red", exact=True).click()
    expect(button).to_have_attribute("aria-disabled", "false")
    shot(page, "pixelwand-1280-day-en-ready")

    # A second tab already has a ready view but shares the same synthetic account.
    stale = ctx.new_page()
    stale.goto(f"https://{HOST}/en/pixelwand")
    stale_stage = stale.locator(".pw-stage")
    stale_stage.press("ArrowLeft")
    expect(stale.get_by_role("button", name="Place pixel")).to_have_attribute("aria-disabled", "false")
    before_attempt = rgba(page, 65, 65)
    board.fail_next = True
    stage.press("Enter")
    expect(page.locator(".pw-feedback")).to_have_text("Could not place the pixel. Try again.")
    assert rgba(page, 65, 65) == before_attempt
    stage.press("Enter")
    wait_for_pixel(page, 65, 65, [226, 72, 61, 255])
    expect(page.locator(".pw-cooldown")).to_be_visible()
    stage.press("Enter")
    assert board.attempts == 2, "blocked locally during cooldown"
    expect(stage).to_be_focused()
    stale_pixel = rgba(stale, 63, 64)
    with stale.expect_response("**/__pixelwand_fixture__/board") as denied:
        stale_stage.press("Enter")
    assert denied.value.status == 429
    expect(stale.locator(".pw-cooldown")).to_be_visible()
    assert rgba(stale, 63, 64) == stale_pixel
    assert board.db.execute("SELECT c FROM pixels WHERE x=65 AND y=65").fetchone()[0] == 4
    stale.close()

    page.reload()
    wait_for_pixel(page, 65, 65, [226, 72, 61, 255])
    expect(page.locator(".pw-cooldown")).to_be_visible()
    stage.press("ArrowRight")
    expect(button).to_have_attribute("aria-disabled", "true")
    board.elapsed = 61000
    page.reload()
    wait_for_pixel(page, 65, 65, [226, 72, 61, 255])
    stage.press("ArrowRight")
    expect(button).to_have_attribute("aria-disabled", "false")
    win = page.locator(".win.focus:has(.pw)")
    win.locator(".wb.x").click()
    expect(win).to_have_count(0)
    page.evaluate("NwebOS.open('/en/pixelwand')")
    wait_for_pixel(page, 65, 65, [226, 72, 61, 255])
    close(ctx)

    ctx = context(browser, 1280, 800, board=board, night=True)
    page = ctx.new_page()
    page.goto(f"https://{HOST}/en/pixelwand")
    wait_for_pixel(page, 65, 65, [226, 72, 61, 255])
    contrast(page)
    shot(page, "pixelwand-1280-night-en")
    close(ctx)
    board.db.close()
    print("PASS Pixelwand desktop: focus/keyboard, cursor-anchored wheel, drag, fit/grid, rejected write and retry, cooldown and pixel survive refresh/reopen")


def touch(browser):
    board = Board()
    ctx = context(browser, 375, 812, board=board, night=True, touch=True)
    page = ctx.new_page()
    page.goto(f"https://{HOST}/de/pixelwand")
    stage = page.locator(".pw-stage")
    expect(stage).to_be_visible()
    no_overflow(stage)
    contrast(page)
    assert page.locator(".pw button").evaluate_all("bs => bs.every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44)")
    rows = page.locator(".pw-palette button").evaluate_all("""buttons => Object.values(buttons.reduce((rows, button) => {
        rows[button.offsetTop] = (rows[button.offsetTop] || 0) + 1;
        return rows;
    }, {}))""")
    # offsetTop is relative to each positioned button's parent, not the swatch inset.
    assert rows == [8, 8], rows
    assert page.locator('meta[name=viewport]').get_attribute("content").find("user-scalable") == -1
    canvas = stage.locator("canvas")
    slider = page.get_by_role("slider")
    wait_for_pixel(page, 0, 0, [61, 139, 240, 255])
    shot(page, "pixelwand-375-night-de-overview")
    if ENGINE == "chromium":
        bounds = canvas.bounding_box()
        x, y = round(bounds["x"] + bounds["width"]/2), round(bounds["y"] + bounds["height"]/2)
        before = float(slider.input_value())
        session = ctx.new_cdp_session(page)
        session.send("Input.dispatchTouchEvent", dict(type="touchStart", touchPoints=[dict(x=x-20,y=y),dict(x=x+20,y=y)]))
        session.send("Input.dispatchTouchEvent", dict(type="touchMove", touchPoints=[dict(x=x-55,y=y),dict(x=x+55,y=y)]))
        session.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
        assert float(slider.input_value()) > before
        expect(stage.locator(".pw-cursor")).not_to_be_visible()
        # Fix 1: lifting one finger of a pinch leaves the other one panning, without a jump.
        grown = canvas.bounding_box()
        x, y = round(grown["x"] + grown["width"]/2), round(grown["y"] + grown["height"]/2)
        y = max(130, min(y, 400))
        send = lambda kind, *points: session.send("Input.dispatchTouchEvent", dict(type=kind, touchPoints=[
            dict(x=px, y=py, id=pid) for pid, px, py in points]))
        send("touchStart", (1, 150, y), (2, 230, y))
        send("touchMove", (1, 110, y), (2, 270, y))
        send("touchEnd", (1, 110, y))
        page.wait_for_timeout(100)
        rest = canvas.bounding_box()
        send("touchMove", (2, 270, y + 40))
        send("touchMove", (2, 250, y + 60))
        page.wait_for_timeout(100)
        moved = canvas.bounding_box()
        send("touchEnd", (2, 250, y + 60))
        assert abs(moved["width"] - rest["width"]) < .5, "one remaining finger pans, it does not zoom"
        assert abs((moved["x"] - rest["x"]) + 20) < 3 and abs((moved["y"] - rest["y"]) - 60) < 3, (rest, moved)
        page.get_by_role("button", name="Ganz").tap()

    bounds = canvas.bounding_box()
    await_pixel = [9, 12]
    fitted = slider.input_value()
    page.touchscreen.tap(bounds["x"] + bounds["width"]/128*9.5, bounds["y"] + bounds["height"]/128*12.5)
    expect(stage.locator(".pw-coords")).to_have_text("x 9 · y 12 · Gelb")
    assert slider.input_value() == fitted, "a single tap selects and never zooms"
    page.get_by_role("button", name="Vergrößern").tap()
    page.get_by_role("button", name="Vergrößern").tap()
    page.get_by_role("button", name="Vergrößern").tap()
    page.get_by_role("button", name="Vergrößern").tap()
    page.get_by_role("button", name="Vergrößern").tap()
    page.get_by_role("button", name="Vergrößern").tap()
    page.get_by_role("button", name="Vergrößern").tap()
    assert float(slider.input_value()) >= 8
    expect(stage.locator(".pw-coords")).to_have_text("x 9 · y 12 · Gelb")
    page.get_by_role("button", name="Türkis", exact=True).tap()
    expect(stage.locator(".pw-coords")).to_contain_text("Türkis")
    expect(page.get_by_role("button", name="Pixel setzen")).to_have_attribute("aria-disabled", "false")
    shot(page, "pixelwand-375-night-de-ready")
    page.get_by_role("button", name="Pixel setzen").tap()
    wait_for_pixel(page, *await_pixel, [127, 224, 211, 255])
    expect(page.locator(".pw-time")).to_contain_text("Nächster Pixel in")
    board.elapsed = 20_000
    page.reload()
    wait_for_pixel(page, *await_pixel, [127, 224, 211, 255])
    expect(page.locator(".pw-time")).to_contain_text("Nächster Pixel in")
    assert page.locator(".pw-track i").evaluate("""el => {
        const track = el.parentElement.getBoundingClientRect();
        const fill = el.getBoundingClientRect();
        const text = el.closest('.pw-cooldown').querySelector('.pw-time').getBoundingClientRect();
        return track.width >= 40 && track.height >= 14 && track.right < text.left &&
            fill.width > track.width * .30 && fill.width < track.width * .45 &&
            getComputedStyle(el).backgroundImage.includes('repeating-linear-gradient') && getComputedStyle(el).transform === 'none' &&
            fill.width > 40;   // T-98: sized by width, never scaleX (scaling squeezed the segments into hairline stripes)
    }"""), "striped fill visibly occupies the elapsed part of its own track beside the countdown"
    shot(page, "pixelwand-375-night-de-cooldown")
    close(ctx)

    ctx = context(browser, 375, 812, board=board, touch=True)
    page = ctx.new_page()
    page.goto(f"https://{HOST}/en/pixelwand")
    wait_for_pixel(page, *await_pixel, [127, 224, 211, 255])
    expect(page.locator(".pw-time")).to_contain_text("Next pixel in")
    shot(page, "pixelwand-375-day-en-cooldown")
    page.set_viewport_size(dict(width=812, height=375))
    no_overflow(page.locator(".pw-stage"))
    expect(page.get_by_role("button", name="Place pixel")).to_be_visible()
    close(ctx)
    board.db.close()
    print(f"PASS Pixelwand {ENGINE} touch: select at 10×, palette and placement, DE/EN cooldown and persisted pixel in a fresh context, landscape")


def placeholder(browser):
    ctx = context(browser, 1280, 800)
    page = ctx.new_page()
    for path in ("/pixelwand", "/en/pixelwand"):
        page.goto(f"https://{HOST}{path}")
        expect(page.locator(".win.focus .soonw")).to_be_visible()
        expect(page.locator(".pw")).to_have_count(0)
    for path in ("/api/pixelwand", "/api/pixelwand/place", FIXTURE + "board"):
        status = page.evaluate("async path => (await fetch(path, {method: path.endsWith('place') ? 'POST' : 'GET'})).status", path)
        assert status == 404, (path, status)
    close(ctx)
    print("PASS disabled Worker mode: DE/EN fallback remains and no Pixelwand API or fixture handler is reachable")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = getattr(pw, ENGINE).launch()
        placeholder(browser)
        desktop(browser)
        touch(browser)
        browser.close()

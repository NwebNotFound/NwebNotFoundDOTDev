#!/usr/bin/env python3
"""Exercise the browser-only Terminal through the real NwebOS shell. Args: BASE."""
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from browser_routes import close_routed_context

HOST = "nwebnotfound.dev"
BASE = sys.argv[1]
SHOTS = os.environ.get("E2E_SCREENS_DIR")


def context(browser, width, height, night, restored=False):
    phone = width <= 700
    ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=phone,
                              is_mobile=phone, reduced_motion="reduce")
    theme = "summer-night" if night else "summer-day"
    ctx.add_init_script(f"""localStorage.setItem('nwebos.booted','1');
        localStorage.setItem('nwebos.user','gast'); localStorage.setItem('summer-theme','{theme}');""")
    if restored:
        ctx.add_init_script("""localStorage.setItem('nwebos.wins', JSON.stringify([
            {k:'terminal',p:'',x:170,y:32,w:408,h:560,z:1}
        ]))""")

    def proxy(route):
        url = urlsplit(route.request.url)
        if url.hostname != HOST:
            return route.abort()
        if url.path == "/mc-icon/v2/grass_block":
            return route.fulfill(content_type="image/svg+xml",
                                 body='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>')
        headers = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        path = url.path + ("?" + url.query if url.query else "")
        route.fulfill(response=route.fetch(url=BASE + path, headers=headers, max_redirects=0))

    ctx.route("**/*", proxy)
    return ctx


def shot(page, name):
    if SHOTS:
        path = Path(SHOTS) / f"terminal-{name}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        page.evaluate("document.fonts.ready")
        page.wait_for_timeout(500)
        page.screenshot(path=path, animations="disabled")


def open_home(page, lang):
    page.goto(f"https://{HOST}/" + ("en" if lang == "en" else ""))
    expect(page.locator("html")).to_have_attribute("lang", lang)


def shell(page):
    win = page.get_by_role("dialog", name="Terminal", exact=True)
    expect(win.locator(".terminal")).to_be_visible()
    return win


def dimensions(page, win):
    for control in win.locator(".terminal :is(button,input):visible").all():
        bounds = control.bounding_box()
        assert bounds["width"] >= 44 and bounds["height"] >= (44 if page.viewport_size["width"] <= 700 else 20), bounds
    output = win.locator(".term-output")
    assert output.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    assert win.locator(".wc").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    bar = page.locator(".task").bounding_box()
    prompt = win.locator(".term-prompt").bounding_box()
    assert prompt["y"] + prompt["height"] <= bar["y"] + 1, (prompt, bar)
    assert output.bounding_box()["height"] >= 32


def exercise(browser, width, height, lang, night, restored=False):
    phone = width == 375
    ctx = context(browser, width, height, night, restored)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    open_home(page, lang)
    desktop = page.locator('.dicon[data-open="terminal"]')
    if not restored:
        expect(page.locator('script[src*="nwebos-terminal.js"]')).to_have_count(0)
        if phone:
            desktop.tap()
        else:
            desktop.press("Enter")
    win = shell(page)
    command = win.locator(".term-prompt input")
    output = win.locator(".term-output")
    replies = win.locator(".term-entries pre")
    assert page.url.endswith("/en" if lang == "en" else "/")
    if restored:
        assert abs(win.bounding_box()["width"] - 408) <= 1
        expect(command).not_to_be_focused()
    elif phone:
        expect(win).to_be_focused()
        expect(command).not_to_be_focused()
    else:
        expect(command).to_be_focused()
    dimensions(page, win)

    def send(raw, reply):
        command.fill(raw)
        command.press("Enter")
        expect(command).to_be_focused()
        expect(replies.last).to_contain_text(reply)

    requests = []
    page.on("request", lambda request: requests.append(request.url))
    expect(win.locator(".term-welcome")).to_be_visible()
    command.fill("help")
    command.press("Enter")
    expect(replies.last).to_contain_text("cd <ordner>" if lang == "de" else "cd <folder>")
    size = "408" if restored else str(width)
    theme = "night" if night else "day"
    shot(page, f"{size}-{height}-{theme}-{lang}-help")

    expect(replies.last).to_contain_text("man nwebos")
    command.fill("man nw")
    command.press("Tab")
    expect(command).to_have_value("man nwebos")
    send("man nwebos", "Alt+W")
    expect(replies.last).to_contain_text("cat ~/notes/error.log")
    send("cat ~/notes/error.log", "04:07")
    expect(replies.last).to_contain_text("rewind")
    dimensions(page, win)
    for args in ["man", "man nwebos extra", "man unknown"]:
        send(args, ("Beispiel: " if lang == "de" else "Use: ") + "man nwebos")

    command.fill("explorer")
    command.press("Enter")
    files = win.locator(".archive-files")
    files.get_by_text("Infinite Folder").click()
    for _ in range(8):
        files.locator("button").click()
    win.locator("[data-up]").click()
    expect(win.locator(".term-archive strong")).to_have_text("Infinite Folder / 8")
    win.locator("[data-leave]").click()
    expect(command).to_be_focused()
    command.fill("explorer")
    command.press("Enter")
    for label in ["Steam", "Half-Life 3", "hopeium.txt"]:
        files.get_by_text(label).click()
    expect(win.locator(".term-archive p")).not_to_be_empty()
    page.keyboard.press("Escape")
    expect(command).to_be_focused()
    send("cat cake.txt", "the cake is a lie.")
    send("systeminfo", "Intel 4004")
    expect(replies.last).to_contain_text("RTX 6090")
    expect(replies.last).to_contain_text("2 TB")
    expect(replies.last).to_contain_text("67 TB")
    if not restored and not night and height >= 800:
        send("ls -a", ".cat")
        send("cat .cat", "boop")
        send("boop", "boop!")
        send("whoami", "guest")
        send("history", "systeminfo")
        send("cat notes/p-vs-np.txt", "P vs")
        assert len(replies.last.inner_text()) > 1000
        assert replies.last.bounding_box()["y"] >= output.bounding_box()["y"]
        send("cat notes/.dial", "104.7")
        send("tune 104.7", "Radio 404")
        send("echo <b>hello</b>", "<b>hello</b>")
        expect(replies.last.locator("b")).to_have_count(0)
        command.fill("cat cak")
        command.press("Tab")
        expect(command).to_have_value("cat cake.txt")
        command.press("Enter")
        expect(replies.last).to_have_text("the cake is a lie.")
    send("sudo rm -rf /", "fuck you too")
    command.fill("nyan")
    command.press("Enter")
    stop = win.locator(".term-show button")
    expect(stop).to_be_visible()
    if phone:
        stop.tap()
    else:
        page.keyboard.press("Escape")
    expect(stop).to_be_hidden()
    expect(command).to_be_focused()
    send("pwd", "~/")
    send("ls", "readme.txt  notes/")
    send("cat readme.txt", "NwebOS")
    send("cd notes", "~/notes/")
    expect(win.locator(".term-path")).to_have_text("~/notes/")
    send("ls", "lighthouse.txt")
    send("cat lighthouse.txt", "Leuchtturm" if lang == "de" else "lighthouse")
    send("cat /etc/passwd", "nicht gefunden" if lang == "de" else "not found")
    send("cd nowhere", "nicht gefunden" if lang == "de" else "not found")
    send("cat", "Beispiel:" if lang == "de" else "Use:")
    send("help extra", "Beispiel: help" if lang == "de" else "Use: help")
    literal = '<img src="/terminal-literal-probe">' + "x" * 100
    send(literal, "Unbekannter Befehl" if lang == "de" else "Unknown command")
    expect(win.locator(".term-echo").last).to_contain_text(literal)
    expect(output.locator("img")).to_have_count(0)
    dimensions(page, win)
    assert output.evaluate("e => e.scrollHeight > e.clientHeight && e.scrollTop > 0")
    shot(page, f"{size}-{height}-{theme}-{lang}-literal")

    command.fill("draft")
    command.press("ArrowUp")
    expect(command).to_have_value(literal)
    command.press("ArrowUp")
    expect(command).to_have_value("help extra")
    command.press("ArrowDown")
    command.press("ArrowDown")
    expect(command).to_have_value("draft")
    command.fill("clear")
    command.press("Enter")
    expect(replies).to_have_count(0)
    expect(win.locator(".term-path")).to_have_text("~/notes/")
    send("cd ..", "~/")
    send("cat notes/lighthouse.txt", "Leuchtturm" if lang == "de" else "lighthouse")
    command.fill("clear")
    command.press("Enter")
    expect(replies).to_have_count(0)
    expect(command).to_be_focused()
    assert not requests, requests

    if not restored:
        if phone:
            page.locator("[data-home]").tap()
            expect(page.locator("[data-home]")).to_be_focused()
            expect(win).to_be_hidden()
            desktop.tap()
        else:
            win.locator(".mn").press("Enter")
            # a minimised window's task button is parked and says so in its name
            tab = page.get_by_role("tab", name="Terminal (minimised)" if lang == "en" else "Terminal (minimiert)", exact=True)
            expect(tab).to_be_focused()
            expect(win).to_be_hidden()
            tab.press("Enter")
        expect(replies).to_have_count(0)
    win.locator(".wb.x").press("Enter")
    expect(win).to_have_count(0)
    if not restored:
        expect(desktop).to_be_focused()
    desktop.press("Enter")
    expect(shell(page).locator(".term-welcome")).to_be_visible()
    expect(command).to_be_focused()
    command.press("ArrowUp")
    expect(command).to_have_value("")
    assert not errors, errors
    close_routed_context(ctx)
    print(f"PASS Terminal {size}x{height} {lang} {theme}: commands, history, focus, wrapping and session isolation")


def launchers(browser):
    for width in (375, 1280):
        phone = width == 375
        ctx = context(browser, width, 812, False)
        page = ctx.new_page()
        open_home(page, "en")
        # Phone: the bare launcher has its own search field (the bar's search button only shows while an app is open);
        # Escape and closing a window opened from the results return focus to the dock's Search button.
        query = page.locator("#hq" if phone else "#smq")
        trigger = query if phone else page.locator("#startb")
        # The phone dock's Search button opens the launcher field, so Escape and closing a window land back on it (T-76)
        back = page.locator("[data-msearch]") if phone else trigger
        results = page.locator("#hres" if phone else "#smres")
        if not phone:
            trigger.click()
            start = page.locator('#startm .progs [data-open="terminal"]')
            expect(start).to_be_visible()
            shot(page, "1280-day-en-start")
            start.press("Enter")
            win = shell(page)
            expect(win.locator("input")).to_be_focused()
            win.locator(".wb.x").press("Enter")
            expect(trigger).to_be_focused()
        (trigger.tap if phone else trigger.click)()
        expect(query).to_be_focused()
        query.fill("no-terminal-app-matches-this")
        expect(results.locator(".none")).to_contain_text("Nothing found")
        query.press("Escape")
        expect(results).to_be_hidden()
        expect(back).to_be_focused()
        (trigger.tap if phone else trigger.click)()
        query.fill("konsole")
        hit = results.get_by_role("button", name="Terminal opens as a window App")
        expect(hit).to_be_visible()
        shot(page, f"{width}-day-en-search")
        hit.tap() if phone else query.press("Enter")
        win = shell(page)
        if phone:
            expect(win.locator("input")).not_to_be_focused()
        else:
            expect(win.locator("input")).to_be_focused()
        win.locator(".wb.x").press("Enter")
        expect(back).to_be_focused()
        close_routed_context(ctx)
    print("PASS Terminal launchers: Desktop, Start, Search alias, no hits and focus return")


with sync_playwright() as playwright:
    browser = getattr(playwright, os.environ.get("TERMINAL_BROWSER", "chromium")).launch()
    for lang in ("de", "en"):
        for night in (False, True):
            for width, height, restored in ((375, 812, False), (1280, 800, False), (820, 800, True)):
                exercise(browser, width, height, lang, night, restored)
    exercise(browser, 375, 410, "de", True)
    exercise(browser, 1280, 400, "en", False)
    launchers(browser)
    browser.close()

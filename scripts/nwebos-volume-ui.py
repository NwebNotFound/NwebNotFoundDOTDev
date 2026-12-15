#!/usr/bin/env python3
"""Exercise the recovered drive through NwebOS. Args: local Wrangler BASE."""
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from browser_routes import close_routed_context, launch_browser

BASE = sys.argv[1]
HOST = "nwebnotfound.dev"
SHOTS = os.environ.get("E2E_SCREENS_DIR")
# The only known password in the public suite belongs to a synthetic file.
FIXTURE = {"file": {"path": "/test.txt", "modified": "2007-10-10 14:02", "kind": "text"},
           "password": "unit-test", "payload": "Test message"}
SEALED = json.loads(subprocess.check_output(["node", "scripts/seal-volume.mjs"],
                                            input=json.dumps(FIXTURE), text=True))


def exercise(browser, width, height, lang):
    phone = width <= 700
    ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=phone,
                              is_mobile=phone, reduced_motion="reduce")
    theme = "summer-night" if lang == "de" else "summer-day"
    ctx.add_init_script(f"""localStorage.setItem('nwebos.booted','1');
      localStorage.setItem('nwebos.user','gast'); localStorage.setItem('summer-theme','{theme}');""")
    loads, errors = [], []

    def proxy(route):
        url = urlsplit(route.request.url)
        if url.hostname != HOST or route.request.method != "GET":
            return route.abort()
        if url.path == "/mc-icon/v2/grass_block":
            return route.fulfill(content_type="image/svg+xml",
                                 body='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>')
        if "volume" in url.path:
            loads.append(url.path)
        headers = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        response = route.fetch(url=BASE + url.path + ("?" + url.query if url.query else ""),
                               headers=headers, max_redirects=0)
        if url.path.endswith("/autumn.json"):
            chapter = response.json()
            chapter["locks"].append(SEALED)
            return route.fulfill(json=chapter)
        return route.fulfill(response=response)

    ctx.route("**/*", proxy)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"https://{HOST}/" + ("en" if lang == "en" else ""))
    terminal = page.locator('.dicon[data-open="terminal"]')
    command = page.locator(".term-prompt input")
    app = page.locator(".volume")
    rows = app.locator(".vol-row")
    search = app.locator(".vol-search")

    def send(line, result=None):
        command.fill(line)
        command.press("Enter")
        if result:
            expect(page.locator(".term-entries pre").last).to_contain_text(result)

    def launch():
        if not command.is_visible():
            terminal.tap() if phone else terminal.press("Enter")
        expect(command).to_be_visible()

    def check(name):
        expect(app).to_be_visible()
        assert app.evaluate("""e => [e,...e.querySelectorAll('.vol-bar,.vol-status,.vol-detail,.vol-main')]
            .every(n => n.scrollWidth <= n.clientWidth + 1)"""), name
        if phone:
            for el in app.locator("button:visible,input:visible,select:visible").all():
                box = el.bounding_box()
                assert min(box["height"], box["width"]) >= 44, (name, box)
        if SHOTS:
            shot = Path(SHOTS) / f"volume-{width}-{lang}-{name}.png"
            shot.parent.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=shot, animations="disabled")

    launch()
    send("ls -la", ".backup/")
    assert not loads
    if phone:
        send("explorer")
        page.locator(".archive-drive").tap()
    else:
        send("cd .backup", "~/.backup/")
        send("ls -la", "Pictures/")
        send("find . -name '*.txt' | grep shop", "/Home/shop.txt")
        send("cat Home/friday.msg", "password required")
        send("open")
    expect(rows.first).to_be_visible()
    check("files")
    rows.filter(has_text="Search").click()
    expect(rows.filter(has_text=".leaflet.bak")).to_have_count(0)
    app.locator(".vol-tools button[aria-pressed]").click()
    expect(rows.filter(has_text=".leaflet.bak")).to_have_count(1)
    app.locator(".vol-tools button").first.click()
    search.fill("estuary.svg")
    rows.first.click()
    expect(app.locator("img")).to_have_js_property("naturalWidth", 1024)
    check("image")
    if phone:
        app.locator(".vol-back").click()
    search.fill("seat-test")
    rows.first.click()
    player = app.locator("audio")
    player.evaluate("e => e.play()")
    expect(player).to_have_js_property("duration", 11)
    check("audio")
    app.locator('[data-view="chat"]').click()
    search.fill("screwdriver")
    expect(rows).to_have_count(1)
    rows.first.click()
    expect(app.locator(".vol-log")).to_contain_text("screwdriver")
    check("chat")
    app.locator(".vol-attachment").click()
    expect(app.locator("img")).to_have_js_property("naturalWidth", 1024)
    app.locator('[data-view="mail"]').click()
    for folder in ("Sent", "Drafts", "Trash", "Inbox"):
        app.locator("select").select_option(folder)
        expect(rows.first).to_be_visible()
    search.fill("new copies")
    rows.first.click()
    expect(app.locator(".vol-head")).to_have_count(2)
    check("mail")
    app.locator(".vol-attachment").click()
    expect(app.locator(".vol-body")).to_contain_text("HAVE YOU SEEN")
    if phone:
        app.locator(".vol-back").click()
    app.locator(".vol-tools button").first.click()
    search.fill("test.txt")
    rows.first.click()
    field = app.locator("input[type=password]")
    field.fill("wrong")
    field.press("Enter")
    expect(app.locator("[role=alert]")).not_to_be_empty()
    check("locked")
    field.fill(FIXTURE["password"])
    field.press("Enter")
    expect(app.locator(".vol-body")).to_have_text(FIXTURE["payload"])
    assert loads.count("/design/volume/autumn.json") == 1
    assert FIXTURE["password"] not in page.evaluate("localStorage.getItem('nwebos.volume.v1')")
    if not phone:
        page.get_by_role("tab", name="Terminal", exact=True).click()
        send("cat test.txt", FIXTURE["payload"])
        send("history", "cat test.txt")
        expect(page.locator(".term-entries")).not_to_contain_text(FIXTURE["password"])
    page.reload()
    launch()
    send("cat ~/.backup/test.txt", FIXTURE["payload"])
    send("open ~/.backup/test.txt")
    expect(app.locator(".vol-body")).to_have_text(FIXTURE["payload"])
    page.once("dialog", lambda d: d.accept())
    app.locator(".vol-status button").click()
    expect(rows.first).to_be_visible()
    assert page.evaluate("localStorage.getItem('nwebos.volume.v1')") is None
    assert page.evaluate("localStorage.getItem('summer-theme')") == theme
    rows.filter(has_text="test.txt").click()
    expect(field).to_be_visible()
    assert not errors, errors
    close_routed_context(ctx)
    print(f"PASS volume {width} {lang}: lazy load, readers, shared unlock, reload and reset")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = launch_browser(pw)
        exercise(browser, 1280, 800, "en")
        exercise(browser, 375, 812, "de")
        browser.close()

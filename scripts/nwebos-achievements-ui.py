#!/usr/bin/env python3
"""NwebOS achievements through the real desktop. Args: BASE SIGNED_SESSION_COOKIE."""
from datetime import datetime, timezone
import os
from pathlib import Path
import sys
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright
from browser_routes import close_routed_context

BASE, COOKIE = sys.argv[1:3]
HOST = "nwebnotfound.dev"
ORIGIN = "https://" + HOST
SHOTS = os.environ.get("E2E_SCREENS_DIR")
errors = []
account_writes = []


def context(browser, width=1280, signed=False, night=False):
    phone = width <= 700
    ctx = browser.new_context(viewport={"width": width, "height": 812}, has_touch=phone, is_mobile=phone,
                              reduced_motion="reduce")
    if signed:
        name, value = COOKIE.split("=", 1)
        ctx.add_cookies([{"name": name, "value": unquote(value), "domain": HOST, "path": "/",
                          "secure": True, "httpOnly": True}])
    theme = "summer-night" if night else "summer-day"
    ctx.add_init_script(f"""localStorage.setItem('nwebos.mute','1');
        localStorage.setItem('summer-theme','{theme}');""")

    def proxy(route):
        url = urlsplit(route.request.url)
        if url.hostname != HOST:
            return route.abort()
        # Signed in, the first desktop check uploads this device's explicit choices once (the theme and mute set above, the
        # language of /en) and device-found badges follow after a debounce (docs/profile-sync.md). Those two routes pass
        # through to the local Worker and are recorded; any other write still fails the run.
        synced = signed and route.request.method == "POST" and url.path in ("/api/profile/prefs", "/api/profile/sync")
        if route.request.method != "GET" and not synced:
            errors.append("Unexpected write: " + url.path)
            return route.abort()
        if synced:
            account_writes.append((url.path, route.request.post_data or ""))
        if url.path == "/mc-icon/v2/grass_block":
            return route.fulfill(content_type="image/svg+xml",
                                 body='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>')
        if url.path == "/design/fuenf-words-en.txt":
            return route.fulfill(content_type="text/plain", body="[solutions]\nCLOUD\n")
        headers = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        # WebKit's intercepted headers may omit httpOnly cookies. The local
        # test proxy has a different origin, so forward the same test jar.
        if signed and not headers.get("cookie"):
            headers["cookie"] = "; ".join(c["name"] + "=" + c["value"] for c in ctx.cookies(route.request.url))
        path = url.path + ("?" + url.query if url.query else "")
        route.fulfill(response=route.fetch(url=BASE + path, headers=headers, max_redirects=0))

    ctx.route("**/*", proxy)
    page = ctx.new_page()
    page.clock.set_fixed_time(datetime(2026, 9, 10, 12, 0, tzinfo=timezone.utc))
    # The fixed clock is the page's "today": mark that Berlin day's word of the day as skipped (Five opens in endless).
    page.add_init_script("localStorage.setItem('nwebos.five.daily', JSON.stringify({date:'2026-09-10',n:0,skip:1}))")
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(15000)
    return page


def shot(page, name):
    if SHOTS:
        path = Path(SHOTS) / ("achievements-" + name + ".png")
        path.parent.mkdir(parents=True, exist_ok=True)
        page.evaluate("document.fonts.ready")
        page.screenshot(path=path, animations="disabled")


def earned(page, key):
    page.wait_for_function("key => !!localStorage.getItem('nwebos.badge.' + key)", arg=key)


def missing(page, key):
    assert page.evaluate("key => !localStorage.getItem('nwebos.badge.' + key)", key), key


def album(page):
    view = page.locator('.win.focus [data-panel="p3-badges"]')
    expect(view).to_be_visible()
    cards = view.locator("[data-badge]")
    assert cards.count() >= 20
    assert view.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    # A Web Lock can resolve and add a badge between separate Playwright calls.
    counts = view.evaluate("""root => {
        const meter = root.querySelector(".p3-album progress");
        return [meter.value, root.querySelectorAll(".p3-bdg:not(.lock)").length,
                meter.max, root.querySelectorAll("[data-badge]").length];
    }""")
    assert counts[0] == counts[1] and counts[2] == counts[3], counts
    return view


def desktop(browser):
    page = context(browser)
    page.goto(ORIGIN + "/en")
    missing(page, "boot")
    page.locator('.dicon[data-open="terminal"]').press("Enter")
    cmd = page.locator(".win.focus .term-prompt input")
    expect(cmd).to_be_focused()
    earned(page, "boot")
    notice = page.locator(".achievement-notice")
    expect(notice).to_contain_text("First Boot")
    assert notice.evaluate("el => getComputedStyle(el).pointerEvents") == "none"
    missing(page, "manager")

    def send(text):
        cmd.fill(text)
        cmd.press("Enter")

    send("help nope")
    send("cat no-cake.txt")
    missing(page, "manual")
    missing(page, "cake")
    send("help")
    earned(page, "manual")
    expect(notice).to_contain_text("Read the Manual")
    expect(cmd).to_be_focused()
    notice.evaluate("el => el.remove()")
    send("help")
    expect(notice).to_have_count(0)
    for command, key in [("cat cake.txt", "cake"), ("cat notes/p-vs-np.txt", "proof"),
                         ("tune 104.7 play", "signal"), ("nyan", "rainbow")]:
        send(command)
        earned(page, key)
    page.keyboard.press("Escape")
    send("explorer")
    files = page.locator(".win.focus .archive-files")
    files.get_by_text("Infinite Folder").click()
    for _ in range(4):
        files.locator("button").press("Enter")
    missing(page, "rabbit")
    files.locator("button").press("Enter")
    earned(page, "rabbit")
    page.keyboard.press("Escape")
    send("explorer")
    for title in ("Steam", "Half-Life 3", "hopeium.txt"):
        files.get_by_text(title).click()
    earned(page, "hope")
    page.keyboard.press("Escape")
    expect(cmd).to_be_focused()

    page.locator('.dicon[data-open="about"]').press("Enter")
    missing(page, "manager")
    page.locator(".win.focus .wb.mx").press("Enter")
    earned(page, "manager")
    page.locator("#startb").click()
    search = page.locator("#smq")
    search.fill("barrelroll ")
    search.press("Enter")
    missing(page, "spin")
    search.fill("barrelroll")
    search.press("Enter")
    earned(page, "spin")
    expect(search).to_be_focused()
    expect(page.locator(".search-wink")).not_to_be_empty()
    search.fill("")
    page.locator("#startm [data-awards]").click()
    view = album(page)
    expect(view.locator(".p3-bdg:not(.lock)")).to_have_count(10)
    expect(view.locator('[data-badge="manual"] b')).to_have_text("Read the Manual")
    expect(view.locator('[data-badge="crate"]')).to_have_class("p3-bdg lock")
    assert urlsplit(page.url).query == "tab=badges"
    page.reload()
    view = album(page)
    expect(notice).to_have_count(0)
    expect(view.locator(".p3-bdg:not(.lock)")).to_have_count(10)
    shot(page, "desktop-en")
    page.locator('.win.focus [data-pane="p3-over"]').click()
    expect(page.locator(".win.focus .p3-out")).to_be_visible()
    assert not urlsplit(page.url).query
    page.locator('.win.focus [data-pane="p3-over"]').press("ArrowRight")
    expect(page.locator('.win.focus [data-pane="p3-badges"]')).to_be_focused()
    expect(album(page)).to_be_visible()
    page.goto(ORIGIN + "/de/profile?tab=badges")
    expect(album(page).locator('[data-badge="manual"] b')).to_have_text("Handbuch gelesen")
    close_routed_context(page.context)
    print("PASS Achievements: real actions, exact triggers, keyboard, one notice, Start, reload and language")


def games(browser):
    page = context(browser)
    page.goto(ORIGIN + "/en/profile?tab=badges")
    earned(page, "boot")
    expect(page.locator(".achievement-notice")).to_have_count(0)
    view = album(page)
    expect(view.locator('[data-badge="wordsmith"]')).to_have_class("p3-bdg lock")
    page.locator('.dicon[data-open="five"]').press("Enter")
    win = page.locator(".win.focus:has(.fvgrid)")
    for i in range(5):
        if i:
            win.locator(".fvnew").click()
        win.focus()
        page.keyboard.type("cloud")
        page.keyboard.press("Enter")
        expect(win.locator(".fvmsg")).to_have_text("Got it!")
        if i == 0:
            earned(page, "wordsmith")
            expect(page.locator(".wordsmith-notice")).to_contain_text("Wordsmith")
            expect(win).to_be_focused()
            page.locator(".wordsmith-notice").evaluate("el => el.remove()")
        if i < 4:
            missing(page, "fuenf5")
            expect(page.locator('#wins [data-badge="fuenf5"] progress')).to_have_attribute("value", str(i + 1))
        expect(page.locator(".wordsmith-notice")).to_have_count(0)
    earned(page, "fuenf5")
    win.locator(".wb.x").press("Enter")
    earned(page, "manager")
    for key in ("wordsmith", "fuenf5", "manager"):
        expect(album(page).locator(f'[data-badge="{key}"]')).to_have_class("p3-bdg")
    page.reload()
    expect(album(page).locator('[data-badge="wordsmith"]')).to_have_class("p3-bdg")
    expect(page.locator(".achievement-notice")).to_have_count(0)
    close_routed_context(page.context)
    print("PASS Achievements: Five streak, first guest win and live profile updates")


def mobile(browser, width):
    page = context(browser, width, night=True)
    page.goto(ORIGIN + "/en")
    page.locator('.dicon[data-open="terminal"]').tap()
    cmd = page.locator(".win.focus .term-prompt input")
    cmd.fill("help")
    cmd.press("Enter")
    # T-76: the notice floats above the phone dock instead of borrowing it, so the dock keeps its shape
    toast = page.locator("body > .achievement-notice")
    expect(toast).to_contain_text("Read the Manual")
    assert page.locator(".mbar .achievement-notice").count() == 0
    box, bar = toast.bounding_box(), page.locator(".task").bounding_box()
    assert box["y"] + box["height"] <= bar["y"] + 1 and box["x"] >= 0 and box["x"] + box["width"] <= width + 1, (box, bar)
    assert toast.locator("span").evaluate("el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1"), "the notice text is not clipped"
    shot(page, "taskbar-" + str(width))
    page.locator("[data-quick]").tap()
    page.locator(".shx [data-awards]").tap()
    view = album(page)
    expect(view.locator('[data-badge="manual"]')).to_have_class("p3-bdg")
    expect(view.locator('[data-badge="signal"]')).not_to_contain_text("104.7")
    shot(page, "mobile-night-" + str(width))
    close_routed_context(page.context)
    print("PASS Achievements: touch access and unobstructed app at", width)


def storage(browser):
    page = context(browser)
    page.context.add_init_script("""localStorage.setItem('nwebos.five.wordsmith', '1');
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
            if (key.startsWith('nwebos.badge.')) throw new DOMException('Full', 'QuotaExceededError');
            original.call(this, key, value);
        };""")
    page.goto(ORIGIN + "/en/profile?tab=badges")
    view = album(page)
    expect(view.locator('[data-badge="wordsmith"] .p3-earned')).to_have_text("✓ Local")
    expect(view.locator('[data-badge="boot"]')).to_have_class("p3-bdg")
    expect(view.locator("[data-badge-note]")).to_contain_text("unavailable")
    page.locator('.dicon[data-open="terminal"]').press("Enter")
    cmd = page.locator(".win.focus .term-prompt input")
    cmd.fill("help")
    cmd.press("Enter")
    expect(page.locator(".achievement-notice")).to_contain_text("Read the Manual")
    page.locator(".achievement-notice").evaluate("el => el.remove()")
    cmd.fill("help")
    cmd.press("Enter")
    expect(page.locator(".achievement-notice")).to_have_count(0)
    missing(page, "manual")
    expect(page.locator('#wins [data-badge="manual"]')).to_have_class("p3-bdg")
    close_routed_context(page.context)
    print("PASS Achievements: legacy Wordsmith and one-time notices even with blocked saves")


def account(browser):
    page = context(browser, signed=True)
    page.goto(ORIGIN + "/en/profile?tab=badges")
    page.wait_for_function("() => !!window.__me?.user")
    view = album(page)
    earned(page, "boot")
    expect(view.locator('[data-badge="boot"]')).to_have_class("p3-bdg")
    assert page.locator(".win.focus .p3-stat").count() == 4
    # The imported Five win in the e2e fixture must remain an account award.
    expect(view.locator('[data-badge="wordsmith"][data-account-date]')).to_have_class("p3-bdg")
    for card in view.locator("[data-account-date]").all():
        missing(page, card.get_attribute("data-badge"))
        expect(card.locator(".p3-earned")).to_contain_text("Account")
    count = view.locator(".p3-bdg:not(.lock)").count()
    expect(page.locator(".win.focus [data-badge-count]")).to_have_text(str(count))
    expect(page.locator(".achievement-notice")).to_have_count(0)
    shot(page, "signed-desktop")
    window = page.locator(".win.focus")
    for width in (360, 260, 820):
        window.evaluate("(el,w) => el.style.width = w + 'px'", width)
        assert window.locator(".wc").evaluate("el => el.scrollWidth <= el.clientWidth + 1"), width
    page.locator('.win.focus [data-pane="p3-over"]').click()
    expect(page.locator(".win.focus .p3-strip .p3-bdg")).to_have_count(min(count, 3))
    # What the sync may write is this device's own: settings, and discoveries found here. Never the awards the server gave.
    assert all("wordsmith" not in body for path, body in account_writes if path.endswith("/sync")), account_writes
    close_routed_context(page.context)
    print("PASS Achievements: signed profile counts, recent badges, no account badges copied to browser storage")


with sync_playwright() as pw:
    chrome = "/usr/bin/google-chrome"
    browser = pw.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else pw.chromium.launch()
    desktop(browser)
    games(browser)
    for width in (320, 390):
        mobile(browser, width)
    storage(browser)
    account(browser)
    assert not errors, errors
    browser.close()

#!/usr/bin/env python3
"""Window commands against local Wrangler/D1. Args: BASE ADMIN_COOKIE VISITOR_COOKIE."""
import os
import re
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE, ADMIN, VISITOR = sys.argv[1:4]
HOST = "nwebnotfound.dev"
SHOTS = os.environ.get("E2E_SCREENS_DIR")
CONTRAST = """e => {
    const rgb = color => color.match(/[\\d.]+/g).map(Number);
    const lum = c => c.slice(0, 3).map(v => {
        v /= 255;
        return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
    }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const fg = lum(rgb(getComputedStyle(e).color));
    let bg;
    for (let p = e; p; p = p.parentElement) {
        const c = rgb(getComputedStyle(p).backgroundColor);
        if (c.length === 3 || c[3] === 1) { bg = lum(c); break; }
    }
    return (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05);
}"""


def new_page(browser, width, *, cookie=None, night=False):
    mobile = width < 700
    ctx = browser.new_context(viewport={"width": width, "height": 812 if mobile else 800},
                              has_touch=mobile, is_mobile=mobile, reduced_motion="reduce")
    ctx.add_init_script(
        "localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','me');"
        + ("localStorage.setItem('summer-theme','summer-night')" if night else
           "localStorage.setItem('summer-theme','summer-day')")
    )

    def proxy(route):
        url = urlsplit(route.request.url)
        if url.hostname != HOST:
            return route.abort()
        if url.path == "/mc-icon/v2/grass_block":
            return route.fulfill(content_type="image/svg+xml",
                                 body='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>')
        headers = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
        # Send the fixture session only to the loopback Worker, which validates it against D1.
        if cookie:
            headers["cookie"] = "; ".join(filter(None, (headers.get("cookie"), cookie)))
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        path = url.path + ("?" + url.query if url.query else "")
        route.fulfill(response=route.fetch(url=BASE + path, headers=headers, max_redirects=0))

    ctx.route("**/*", proxy)
    return ctx, ctx.new_page()


def close(ctx):
    ctx.unroute_all(behavior="ignoreErrors")
    ctx.close()


def go(page, path):
    page.goto("https://" + HOST + path)
    win = page.locator(".win.focus")
    expect(win).to_be_visible()
    return win


def command(win, label):
    return win.locator(".wm").get_by_role("button", name=label, exact=True)


def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, "window-menu-" + name + ".png"))


def layout(button, win, *, touch=False):
    bounds = button.bounding_box()
    frame = win.bounding_box()
    assert bounds["x"] >= frame["x"]
    assert bounds["x"] + bounds["width"] <= frame["x"] + frame["width"]
    assert bounds["y"] + bounds["height"] <= frame["y"] + frame["height"]
    if touch:
        assert bounds["height"] >= 44 and bounds["width"] >= 44, bounds
    assert button.evaluate(CONTRAST) >= 4.5


def desktop(browser, night):
    ctx, page = new_page(browser, 1280, night=night)
    win = go(page, "/en/about")
    expect(win.locator(".wm")).to_have_count(0)
    win.locator(".wb.mx").click()
    expect(win).to_have_class(re.compile(r"\bmax\b"))
    win.locator(".wb.x").click()
    win = go(page, "/en/blog")
    file = command(win, "File")
    expect(win.locator(".wm")).to_have_accessible_name("Window commands")
    layout(file, win)
    file.hover()
    layout(file, win)
    file.click()
    expect(file).to_have_attribute("aria-expanded", "true")
    layout(file, win)
    layout(command(win, "Close"), win)
    shot(page, "1280-" + ("night" if night else "day"))
    page.keyboard.press("ArrowUp")
    expect(command(win, "Close")).to_be_focused()
    assert command(win, "Close").evaluate("e => e.matches(':focus-visible')")
    layout(command(win, "Close"), win)
    page.keyboard.press("Escape")
    expect(file).to_be_focused()
    expect(file).to_have_attribute("aria-expanded", "false")
    expect(win).to_be_visible()

    view = command(win, "View")
    view.focus()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    expect(command(win, "Maximise")).to_be_focused()
    page.keyboard.press("Enter")
    expect(win).to_have_class(re.compile(r"\bmax\b"))
    view.click()
    command(win, "Restore").click()
    expect(win).not_to_have_class(re.compile(r"\bmax\b"))
    # A command chosen with the mouse hands focus back to the window, so the next Enter is not the menu's.
    expect(win).to_be_focused()
    view.click()
    page.keyboard.press("Tab")
    expect(command(win, "Minimise")).to_be_focused()
    page.keyboard.press("Space")
    expect(page.locator(".win.min")).to_have_count(1)
    task = page.get_by_role("tab", name="Blog (minimised)", exact=True)   # a minimised window's task button says so
    expect(task).to_be_focused()
    task.click()
    expect(win).to_be_visible()

    # Moving focus out or clicking elsewhere dismisses without closing the window.
    file.click()
    win.locator(".wb.x").focus()
    expect(file).to_have_attribute("aria-expanded", "false")
    file.click()
    win.locator(".tt").click()
    expect(file).to_have_attribute("aria-expanded", "false")
    file.click()
    command(win, "Close").click()
    expect(page.locator(".win")).to_have_count(0)
    close(ctx)


def phone(browser, width, night):
    ctx, page = new_page(browser, width, night=night)
    win = go(page, "/de/trash")
    expect(win.locator(".wm")).to_have_count(0)
    empty = win.get_by_role("button", name="Papierkorb leeren", exact=True)
    expect(empty).to_have_count(1)
    expect(command(win, "Papierkorb leeren")).to_have_count(0)
    expect(win.get_by_role("button", name="Alle wiederherstellen")).to_have_count(0)
    layout(empty, win, touch=True)
    shot(page, str(width) + "-" + ("night" if night else "day"))
    # Keep the existing confirmation and consume one tap once.
    empty.evaluate("""e => {
        e.dataset.activations = 0;
        e.addEventListener("click", () => { e.dataset.activations++; });
    }""")
    empty.tap()
    confirm = page.get_by_role("dialog", name="Papierkorb leeren?")
    expect(confirm).to_have_count(1)
    expect(empty).to_have_attribute("data-activations", "1")
    expect(win.locator(".trt")).to_be_visible()
    confirm.get_by_role("button", name="Abbrechen").tap()
    expect(confirm).to_have_count(0)
    expect(empty).to_be_focused()
    expect(win.locator(".trt")).to_be_visible()
    empty.tap()
    confirm.get_by_role("button", name="Leeren").tap()
    expect(win.locator(".tempty")).to_be_visible()
    expect(win.locator(".tempty")).to_be_focused()
    expect(empty).to_have_count(0)
    page.locator("[data-home]").tap()
    expect(page.locator(".win.min")).to_have_count(1)
    expect(page.locator("[data-home]")).to_be_focused()
    close(ctx)


def about_projects_edit(browser):
    for width, en in ((1280, True), (375, False)):
        prefix = "/en" if en else ""
        label = "Edit" if en else "Bearbeiten"
        activate = "tap" if width == 375 else "click"
        for app, section, title_de, title_en, content, field in (
            ("about", "home", "Über mich", "About me", ".about", '[name="name"]'),
            ("portfolio", "projects", "Projekte", "Projects", ".explorer", ".admin-h"),
        ):
            title = title_en if en else title_de
            destination = f"{prefix}/admin/{section}"
            for cookie in (None, VISITOR, ADMIN):
                ctx, page = new_page(browser, width, cookie=cookie)
                go(page, f"{prefix}/{app}")
                win = page.get_by_role("dialog", name=title, exact=True)
                expect(win.locator(content)).to_be_visible()
                expect(win.locator(".wb.ed")).to_have_count(0)
                menu = command(win, label)
                source = page.locator(f"#app-{app}")
                if cookie != ADMIN:
                    expect(menu).to_have_count(0)
                    assert source.get_attribute("data-edit") is None
                else:
                    expect(source).to_have_attribute("data-edit", destination)
                    action = command(win, label + "…")
                    if width == 375:
                        layout(menu, win, touch=True)
                        menu.tap()
                        layout(action, win, touch=True)
                    else:
                        menu.press("ArrowDown")
                        expect(action).to_be_focused()
                    expect(action).to_have_count(1)
                    shot(page, f"owner-edit-{app}-{width}")
                    page.keyboard.press("Escape")
                    expect(menu).to_be_focused()
                    expect(menu).to_have_attribute("aria-expanded", "false")
                    getattr(menu, activate)()
                    getattr(action, activate)()
                    expect(page).to_have_url("https://" + HOST + destination)
                    editor = page.locator(".win:has(.admin-main)")
                    expect(editor.locator(field)).to_be_visible()
                    expect(editor).to_be_focused()
                    if width == 1280:
                        source_tab = page.locator("#tbtns").get_by_role("tab", name=title, exact=True)
                        source_tab.click()
                        # Projects refreshes asynchronously before the taskbar selects it.
                        expect(source_tab).to_have_attribute("aria-selected", "true")
                        menu.press("ArrowDown")
                        expect(action).to_be_focused()
                        page.keyboard.press("Enter")
                        expect(page).to_have_url("https://" + HOST + destination)
                        expect(editor.locator(field)).to_be_visible()
                        expect(editor).to_be_focused()
                        expect(editor).to_have_count(1)
                    expect(editor).to_have_class(re.compile(r"\bfocus\b"))
                    getattr(editor.locator(".wb.x"), activate)()
                    expect(editor).to_have_count(0)
                    expect(win).to_be_focused()
                close(ctx)


def guestbook_edit(browser):
    for width, en in ((1280, True), (375, False)):
        prefix = "/en" if en else ""
        label = "Edit" if en else "Bearbeiten"
        title = "Chirp"
        destination = prefix + "/admin/guestbook"
        activate = "tap" if width == 375 else "click"
        for cookie in (None, VISITOR, ADMIN):
            ctx, page = new_page(browser, width, cookie=cookie)
            # Chirp's Guestbook tab: the Edit menu opens guestbook moderation, the other tabs the release notes.
            win = go(page, prefix + "/chirp?tab=guestbook")
            expect(win.locator(".chirp[data-f=guestbook]")).to_be_visible()
            expect(win.locator('.ch-tabs [data-ch-f="guestbook"]')).to_have_attribute("aria-current", "page")
            expect(win.locator('[data-ch-feed="home"] .ch-v').first).to_be_visible()
            expect(win.locator(".wb.ed")).to_have_count(0)
            menu = command(win, label)
            if cookie is None:
                expect(menu).to_have_count(0)
                expect(win.locator('[data-gb-compose] a[href^="/auth/discord/login"]')).to_be_visible()
            elif cookie == VISITOR:
                expect(menu).to_have_count(0)
                expect(win.locator('[data-gb-compose] textarea[name="message"]')).to_be_visible()
                expect(win.locator('[data-gb-compose] button[type="submit"]')).to_be_enabled()
            else:
                expect(page.locator("#app-chirp")).to_have_attribute("data-edit", re.compile(r"/admin/changelog$"))
                action = command(win, label + "…")
                if width == 375:
                    layout(menu, win, touch=True)
                    menu.tap()
                    layout(action, win, touch=True)
                else:
                    menu.press("ArrowDown")
                    expect(action).to_be_focused()
                expect(action).to_have_count(1)
                shot(page, f"guestbook-edit-{width}")
                page.keyboard.press("Escape")
                expect(menu).to_have_attribute("aria-expanded", "false")
                expect(menu).to_be_focused()
                getattr(menu, activate)()
                getattr(action, activate)()
                expect(page).to_have_url("https://" + HOST + destination)
                editor = page.locator(".win.focus:has([data-gf])")
                expect(editor.locator('[data-gf="all"]')).to_be_visible()
                expect(editor).to_be_focused()
                if width == 1280:
                    page.locator("#tbtns").get_by_role("tab", name=title, exact=True).click()
                    menu.press("ArrowDown")
                    page.keyboard.press("Enter")
                    expect(editor).to_be_focused()
                    expect(page.locator(".win:has([data-gf])")).to_have_count(1)
                getattr(editor.locator(".wb.x"), activate)()
                expect(page.get_by_role("dialog", name=title, exact=True)).to_be_focused()
            close(ctx)


def chirp_edit_elsewhere(browser):
    """Only the Guestbook filter edits guestbook moderation; every other filter edits the release notes."""
    ctx, page = new_page(browser, 1280, cookie=ADMIN)
    win = go(page, "/en/chirp?f=games")
    expect(win.locator(".chirp[data-f=games]")).to_be_visible()
    menu = command(win, "Edit")
    menu.press("ArrowDown")
    action = command(win, "Edit…")
    expect(action).to_be_focused()
    page.keyboard.press("Enter")
    expect(page).to_have_url("https://" + HOST + "/en/admin/changelog")
    close(ctx)


def games(browser):
    ctx, page = new_page(browser, 1280)
    page.goto("https://" + HOST + "/en")
    for game in ("five", "mines"):
        page.locator(f'.dicon[data-open="{game}"]').click()
        win = page.locator(".win.focus")
        selector = ".fvgrid" if game == "five" else ".mngrid"
        expect(win.locator(selector)).to_be_visible()
        help_button = command(win, "Help")
        help_button.focus()
        page.keyboard.press("ArrowDown")
        expect(command(win, "How to play")).to_be_focused()
        if game == "five":
            page.keyboard.press("A")
            expect(win.locator(".fr").first).to_have_text("")
        page.keyboard.press("Enter")
        panel = page.locator(".shx")
        expect(panel).to_be_visible()
        expect(panel).to_contain_text("six tries" if game == "five" else "Reveal safe cells")
        page.keyboard.press("Escape")
        expect(help_button).to_be_focused()
        expect(win).to_be_visible()
        if game == "five":
            win.focus()
            page.keyboard.press("A")
            expect(win.locator(".fr").first).to_have_text("A")
        command(win, "File").click()
        command(win, "Close").click()
        expect(page.locator(".win")).to_have_count(0)
    close(ctx)


with sync_playwright() as playwright:
    for engine in os.environ.get("NWEBOS_MENU_ENGINE", "chromium").split(","):
        browser = getattr(playwright, engine).launch()
        for night in (False, True):
            desktop(browser, night)
            for width in (375, 390):
                phone(browser, width, night)
        about_projects_edit(browser)
        guestbook_edit(browser)
        chirp_edit_elsewhere(browser)
        games(browser)
        browser.close()
        print(f"PASS {engine}: Window menus at 1280 with mouse/keyboard and 375/390 with touch, "
              "day/night, owner Edit on About/Projects/Guestbook, Trash and games")

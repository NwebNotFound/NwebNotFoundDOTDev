#!/usr/bin/env python3
"""Read-only mobile Admin UI tests with the synthetic owner on a local Worker."""
import os
from pathlib import Path
import sys
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from browser_routes import close_routed_context

BASE, COOKIE = sys.argv[1:3]
assert urlsplit(BASE).hostname == "127.0.0.1" and urlsplit(BASE).scheme == "http"
HOST = "nwebnotfound.dev"
ORIGIN = "https://" + HOST
PUBLIC = Path(__file__).resolve().parents[1] / "public"


def context(browser, width=393, height=786):
    ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=True, is_mobile=True,
                              color_scheme="dark", reduced_motion="reduce", service_workers="block")
    ctx.set_default_timeout(7000)
    ctx.add_init_script("""
        localStorage.setItem("nwebos.booted", "1");
        localStorage.setItem("nwebos.mute", "1");
        localStorage.setItem("summer-theme", "summer-night");
        window.faults = {};
        window.held = {};
        window.reads = [];
        const normal = window.fetch;
        window.fetch = async (input, options) => {
          const path = new URL(input, location.href).pathname;
          if (!path.startsWith("/api/admin/")) return normal(input, options);
          reads.push(path);
          const fault = faults[path];
          delete faults[path];
          if (fault === "offline") throw new TypeError("Network unavailable");
          if (fault === "invalid") return new Response("{}");
          if (typeof fault === "number") return new Response("{}", {status:fault});
          if (fault === "timeout") return new Promise((resolve, reject) => {
            options.signal.addEventListener("abort", () => reject(new DOMException("Aborted","AbortError")));
          });
          const response = await normal(input, options);
          if (fault === "hold") await new Promise(resolve => {
            held[path] = () => { delete document.documentElement.dataset.adminHeld; resolve(); };
            document.documentElement.dataset.adminHeld = path;
          });
          return response;
        };
    """)

    def serve(route):
        req = route.request
        u = urlsplit(req.url)
        if u.hostname != HOST or req.method != "GET":
            return route.abort()
        if u.path.startswith("/design/"):
            asset = (PUBLIC / u.path.lstrip("/")).resolve()
            if asset.is_relative_to(PUBLIC) and asset.is_file():
                if asset.name == "nwebos.css":
                    # Simulate the cosmetic rule that hides the old .ad root
                    # and leaves only the owner badge and chrome on a phone.
                    css = asset.read_text(encoding="utf-8")
                    return route.fulfill(content_type="text/css", body=css +
                                         '.ad,.ad-main,.ad-nav,div[class^="ad-"]{display:none!important}')
                return route.fulfill(path=asset)
            return route.fulfill(status=404)
        headers = {k: v for k, v in req.all_headers().items() if not k.startswith(":")}
        # Forward the synthetic session only to the loopback Worker.
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST, "cookie": COOKIE})
        route.fulfill(response=route.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""),
                                           headers=headers, max_redirects=0))
    ctx.route("**/*", serve)
    return ctx


def run(browser):
    ctx = context(browser)
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda m: errors.append(m.text[:100]) if "NwebOS module" in m.text else None)
    win = p.locator(".win.focus")
    panel = win.locator(".admin-panel")
    studio = panel.locator('[data-go="studio"].admin-tile')
    retry = panel.locator("[data-retry-admin]")
    overview = "/api/admin/overview"

    def fail(fault, path=overview):
        p.evaluate("([path, fault]) => faults[path] = fault", [path, fault])

    def launch():
        p.locator("[data-quick]").tap()
        p.locator(".shx.qs .adm-q a").tap()
        expect(win.locator(".ad-tag-adm")).to_have_text("OWNER")
        expect(panel).to_be_visible()

    def fits():
        assert panel.evaluate("""e => {
          const r=e.getBoundingClientRect(), main=e.querySelector('.admin-main');
          return r.width > 270 && r.right <= innerWidth && r.height > 200 &&
                 main.clientHeight > 160 && main.scrollWidth <= main.clientWidth + 1;
        }""")

    p.goto(ORIGIN + "/en")
    fail("hold")
    launch()
    expect(p.locator("html")).to_have_attribute("data-admin-held", overview)
    expect(panel.locator("[role=status]")).to_contain_text("Loading recent changes")
    expect(studio).to_be_visible()
    fits()
    studio.focus()
    p.evaluate("held['/api/admin/overview']()")
    expect(panel.locator("[data-admin-recent] [role=status]")).to_have_count(0)
    expect(studio).to_be_focused()
    expect(studio).to_be_in_viewport()
    # Restoring via Home keeps the mounted tools and their focusable content.
    p.locator("[data-home]").tap()
    expect(p.locator(".win.min .admin-panel")).to_have_count(1)
    launch()
    expect(studio).to_be_visible()
    assert p.evaluate("reads.filter(x=>x.endsWith('/overview')).length") == 1
    studio.tap()
    expect(panel.locator('[data-sa="track"]')).to_be_visible()
    fits()
    panel.locator(".admin-back").tap()
    expect(studio).to_be_visible()
    print("PASS Mobile owner overview, delayed counts, cosmetic rules, Home and Studio")

    # A rejected request or malformed response leaves usable shortcuts. A
    # signed-out admin API deliberately uses 404, like an unknown route.
    for failure in ("offline", "invalid", 503, 404):
        win.locator(".wb.x").tap()
        fail(failure)
        launch()
        expect(retry).to_be_visible()
        fits()
        if failure == 404:
            login = panel.locator('a[href^="/auth/discord/login"]')
            expect(login).to_be_visible()
            assert parse_qs(urlsplit(login.get_attribute("href")).query)["next"] == [ORIGIN + "/en/admin"]
            expect(studio).to_have_count(0)
        else:
            expect(studio).to_be_visible()
        retry.tap()
        expect(studio).to_be_visible()
        expect(panel.locator("[role=alert],[role=status]")).to_have_count(0)
    print("PASS Admin retry after rejection, bad response, downtime or lost sign-in")

    # A failing subsection can be reloaded without leaving or reloading the OS.
    fail("offline", "/api/admin/projects")
    panel.locator('[data-go="projects"].admin-tile').tap()
    expect(retry).to_be_visible()
    retry.tap()
    expect(panel.locator(".admin-h h2")).to_have_text("Projects")
    expect(retry).to_have_count(0)
    panel.locator(".admin-back").tap()
    for name, selector in (("home", "[name=name]"), ("guestbook", "[data-gf]"),
                           ("writing", "[data-newseries]"), ("changelog", ".admin-h h2")):
        panel.locator(f'.admin-tile[data-go="{name}"]').tap()
        expect(panel.locator(selector).first).to_be_visible()
        fits()
        panel.locator("[data-back],.admin-back").first.tap()
    # Closing while the overview read is pending must discard the response.
    win.locator(".wb.x").tap()
    fail("hold")
    p.evaluate("delete held['/api/admin/overview']")
    launch()
    expect(p.locator("html")).to_have_attribute("data-admin-held", overview)
    win.locator(".wb.x").tap()
    launch()
    panel.locator('.admin-tile[data-go="guestbook"]').tap()
    expect(panel.locator("[data-gf]").first).to_be_visible()
    p.evaluate("held['/api/admin/overview']()")
    expect(panel.locator("[data-gf]").first).to_be_visible()
    assert p.url.endswith("/en/admin/guestbook")
    # A direct link remounts the module inside the *same* shell element.
    # Responses and event handlers from an earlier view cannot target it.
    fail("hold", "/api/admin/projects")
    p.evaluate("NwebOS.open('/en/admin/projects', {fresh:true})")
    expect(p.locator("html")).to_have_attribute("data-admin-held", "/api/admin/projects")
    p.evaluate("NwebOS.open('/en/admin/guestbook', {fresh:true})")
    expect(panel.locator("[data-gf]").first).to_be_visible()
    p.evaluate("held['/api/admin/projects']()")
    p.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    expect(panel.locator("[data-gf]").first).to_be_visible()
    panel.locator(".admin-back").tap()
    p.evaluate("reads.length = 0")
    panel.locator('.admin-tile[data-go="writing"]').tap()
    expect(panel.locator("[data-newseries]")).to_be_visible()
    assert p.evaluate("reads.filter(x=>x.endsWith('/series')).length") == 1
    print("PASS Admin tools in a narrow window and no stale view after close, reopen or remount")
    assert not errors, errors
    close_routed_context(ctx)

    ctx = context(browser, 320, 568)
    p = ctx.new_page()
    p.clock.install()
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(ORIGIN + "/")
    fail("timeout")
    p.evaluate("NwebOS.open('/admin')")
    panel = p.locator(".win.focus .admin-panel")
    expect(panel).to_be_visible()
    expect(panel.locator('[data-go="studio"].admin-tile')).to_be_visible()
    p.clock.fast_forward(16000)
    retry = panel.locator("[data-retry-admin]")
    expect(retry).to_have_text("Erneut versuchen")
    assert retry.bounding_box()["height"] >= 44
    assert panel.evaluate("e => e.scrollWidth <= e.clientWidth+1")
    retry.tap()
    expect(panel.locator("[role=alert],[role=status]")).to_have_count(0)
    assert not errors, errors
    close_routed_context(ctx)
    print("PASS German 320px Admin, bounded reads and touch-sized recovery")

    # The user can switch apps before a slow module initializes. Its startup
    # must leave the active address and window alone.
    ctx = context(browser)
    p = ctx.new_page()
    p.on("pageerror", lambda e: errors.append(str(e)))
    pending = []
    p.route("**/design/nwebos-admin.js?*", lambda r: pending.append(r))
    p.goto(ORIGIN + "/en")
    with p.expect_request("**/design/nwebos-admin.js?*"):
        p.evaluate("NwebOS.open('/en/admin')")
    p.evaluate("NwebOS.open('/en/about')")
    assert len(pending) == 1
    pending[0].fulfill(path=PUBLIC / "design/nwebos-admin.js")
    expect(p.locator(".win:not(.focus) .admin-tiles")).to_be_visible()
    assert p.url.endswith("/en/about") and not errors, (p.url, errors)
    close_routed_context(ctx)
    print("PASS A delayed Admin module never takes over a later window")


if __name__ == "__main__":
    with sync_playwright() as pw:
        wk = os.environ.get("WEBKIT_EXECUTABLE_PATH")
        browser = pw.webkit.launch(executable_path=wk) if wk else pw.chromium.launch()
        try:
            run(browser)
        finally:
            browser.close()

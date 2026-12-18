#!/usr/bin/env python3
"""Use the real local website and canvas with an isolated fixture Worker."""
import re
import os
from pathlib import Path
import runpy
import sys
from urllib.parse import urlencode, urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright
shared = runpy.run_path(str(Path(__file__).with_name("pixelwand-ui.py")))
FIXTURE, HOST = shared["FIXTURE"], shared["HOST"]
close, context, wait_for_pixel = shared["close"], shared["context"], shared["wait_for_pixel"]

FIXTURE_BASE = sys.argv[2]
BOOT = Path(__file__).with_name("fixtures").joinpath("pixelwand-integration-boot.js").read_text(encoding="utf-8")
ORIGIN = "https://" + HOST
EMPTY = [0, 0, 0, 0]
RED = [226, 72, 61, 255]
placements = []


def fixture(route, url):
    if url.path == FIXTURE + "boot.js":
        return route.fulfill(content_type="application/javascript", body=BOOT)
    if url.path not in {FIXTURE + action for action in ("snapshot", "diff", "attribution", "place", "correct")}:
        return route.abort()
    headers = {
        key: value for key, value in route.request.all_headers().items()
        if key in {"cookie", "content-type", "origin"}
    }
    headers["X-Pixelwand-Fixture-Key"] = os.environ["PIXELWAND_FIXTURE_KEY"]
    response = route.fetch(url=FIXTURE_BASE + url.path + ("?" + url.query if url.query else ""),
                           headers=headers, max_redirects=0, timeout=8000)
    assert response.status < 300 or response.status >= 400, "Fixture must never redirect"
    if url.path.endswith("/place"):
        # The app leaves rejected response bodies unread. Capture the Worker result here.
        placements.append(response.json())
    route.fulfill(status=response.status, body=response.body(), content_type="application/json",
                  headers={"cache-control": "no-store"})


def browser_context(browser, role=None):
    ctx = context(browser, 1280, 800, fixture=fixture)
    if role:
        ctx.add_cookies([dict(name="nnf_session", value=os.environ[f"PIXELWAND_{role}_COOKIE"], url=ORIGIN)])
    return ctx


def request(page, action, body=None):
    return request_path(page, FIXTURE + action, body)


def request_path(page, path, body=None):
    return page.evaluate("""async ([url, body]) => {
        const options = body === null ? {} : {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
        };
        const response = await fetch(url, { ...options, signal: AbortSignal.timeout(10000) });
        return [response.status, await response.json()];
    }""", [path, body])


def open_board(ctx, path="/en/pixelwand"):
    page = ctx.new_page()
    with page.expect_response("**" + FIXTURE + "snapshot") as loaded:
        page.goto(ORIGIN + path)
    assert loaded.value.status == 200
    expect(page.locator(".pw-stage canvas")).to_be_visible()
    return page, loaded.value.json()


def press_place(page, status):
    expect(page.locator('[data-pw="place"]')).to_have_attribute("aria-disabled", "false")
    before = len(placements)
    with page.expect_response("**" + FIXTURE + "place") as result:
        page.locator(".pw-stage").press("Enter")
    assert result.value.status == status
    assert len(placements) == before + 1
    return placements[-1]


def guarded_routes(browser):
    mode = "read-only"
    host = "main"
    posts = []
    root = "/api/pixelwand"

    def proxy(route):
        url = urlsplit(route.request.url)
        if url.path.startswith(FIXTURE):
            return fixture(route, url)
        if url.path == "/mc-icon/v2/grass_block":
            return route.fulfill(content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg"/>')
        headers = {
            key: value for key, value in route.request.all_headers().items()
            if key in {"cookie", "content-type", "origin", "accept-language"}
        }
        headers.update({"X-Pixelwand-Fixture-Key": os.environ["PIXELWAND_FIXTURE_KEY"],
                        "X-Pixelwand-Fixture-Mode": mode, "X-Pixelwand-Fixture-Host": host})
        if route.request.method == "POST" and url.path.startswith(root):
            posts.append(url.path)
        response = route.fetch(url=FIXTURE_BASE + url.path + ("?" + url.query if url.query else ""),
                               headers=headers, max_redirects=0, timeout=8000)
        if 300 <= response.status < 400:
            return route.abort()
        route.fulfill(response=response)

    ctx = context(browser, 1280, 800)
    ctx.route(ORIGIN + "/**", proxy)
    ctx.add_cookies([dict(name="nnf_session", value=os.environ["PIXELWAND_OWNER_COOKIE"], url=ORIGIN)])
    page = ctx.new_page()
    page.goto(ORIGIN + "/en/pixelwand")
    stage = page.locator(".pw-stage")
    expect(page.locator(".pw-feedback")).to_have_text("The pixel wall is read-only.")
    assert stage.is_visible()
    assert stage.evaluate("(stage) => stage.closest('.wc').scrollWidth <= stage.closest('.wc').clientWidth + 1")
    stage.press("ArrowRight")
    stage.press("Enter")
    expect(stage).to_be_focused()
    expect(page.get_by_role("button", name="Place pixel")).to_have_attribute("aria-disabled", "true")
    assert posts == []
    shared["shot"](page, "pixelwand-route-read-only-1280-en")

    code, initial = request_path(page, root)
    assert code == 200 and initial["mode"] == mode and initial["pixels"] == []
    assert set(initial) == {"generation", "cursor", "pixels", "mode"}
    assert request_path(page, root + "/diff?after=-1") == [400, {"status": "invalid"}]
    assert request_path(page, root + "/pixel?x=128&y=0") == [400, {"status": "invalid"}]
    pixel = dict(x=60, y=61, c=4, requestId=str(uuid4()), turnstile="fixture-pass-owner")
    assert request_path(page, root + "/place", pixel) == [403, {"status": "read_only"}]
    assert request_path(page, root + "/admin/correct", {}) == [403, {"status": "read_only"}]
    assert page.evaluate("""async root => (await fetch(root, {method: "PUT"})).status""", root) == 405

    # Only the existing local fixture writer can change this board. The actual website adapter
    # must paint a new diff without replacing the mounted canvas or disturbing selection.
    code, placed = request(page, "place", pixel)
    assert code == 200 and placed["status"] == "placed"
    wait_for_pixel(page, 60, 61, RED)
    expect(stage.locator(".pw-coords")).to_contain_text("x 65 · y 64")
    code, attribution = request_path(page, root + "/pixel?x=60&y=61")
    assert code == 200 and attribution["attribution"] == "anonymous"
    assert set(attribution) == {"x", "y", "c", "placed_at", "attribution"}

    mode = "frozen"
    expect(page.locator(".pw-feedback")).to_have_text("Pixel placement is paused.", timeout=15000)
    assert request_path(page, root + "/place", pixel) == [423, {"status": "frozen"}]
    correction = dict(x=60, y=61, requestId=str(uuid4()), generation=initial["generation"],
                      expectedId=placed["placementId"], through=initial["cursor"])
    assert request_path(page, root + "/admin/correct", correction) == [423, {"status": "frozen"}]
    assert request_path(page, root)[1]["pixels"] == [{"x": 60, "y": 61, "c": 4}]

    with page.expect_response(lambda r: "/api/pixelwand/diff?" in r.url and r.status == 409, timeout=15000):
        assert request(page, "correct", correction)[0] == 200
    wait_for_pixel(page, 60, 61, EMPTY)
    expect(stage.locator(".pw-coords")).to_contain_text("x 65 · y 64")

    # Prove direct mobile navigation has the same guard and carries translated state.
    page.set_viewport_size(dict(width=375, height=812))
    page.goto(ORIGIN + "/de/pixelwand")
    expect(page.locator(".pw-feedback")).to_have_text("Die Pixelwand macht gerade Pause.")
    expect(page.get_by_role("button", name="Pixel setzen")).to_have_attribute("aria-disabled", "true")
    assert page.locator(".pw-stage").evaluate("(stage) => stage.closest('.wc').scrollWidth <= stage.closest('.wc').clientWidth + 1")
    shared["shot"](page, "pixelwand-route-frozen-375-de")

    host = "mc"
    assert page.evaluate("async path => (await fetch(path)).status", root) == 404
    host = "main"
    mode = "write"  # Unknown values must fail closed, including on an already-open canvas.
    expect(page.locator(".pw-feedback")).to_have_text("Die Pixelwand ist nicht verfügbar.", timeout=15000)
    assert page.evaluate("async path => (await fetch(path)).status", root) == 404
    assert page.evaluate("async path => (await fetch(path, {method: 'POST'})).status", root + "/place") == 404
    page.reload()
    expect(page.locator(".win.focus .soonw")).to_be_visible()
    expect(page.locator(".pw")).to_have_count(0)
    close(ctx)
    print("PASS Pixelwand website routes: disabled, read-only and frozen, write denial, live diff, stale resync and localized desktop/phone canvas")


def check_phone_wall(page, width, height, *, fitted=True):
    """Check the visible app, not an element scrolled into view by Playwright."""
    page.set_viewport_size(dict(width=width, height=height))
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    wall = page.locator(".win.focus .pw-app")
    # Fit and selected pixels must be inside the actual clipped drawing surface.
    subject = wall.locator("canvas" if fitted else ".pw-cursor")
    expect(subject).to_be_in_viewport(ratio=0.99)
    problems = wall.evaluate("""root => {
        const pane = root.closest(".wc"), errors = [];
        for (const box of [pane, root, root.querySelector(".pw-dock")]) {
            if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1)
                errors.push("editor overflows " + box.className);
        }
        const bounds = pane.getBoundingClientRect();
        if (root.querySelectorAll(".pw-palette button").length !== 16) errors.push("missing colors");
        const targets = ".pw-tools button,.pw-tools input,.pw-dock button,.pw-dock a,.pw-cooldown,.pw-feedback,.pw-status";
        for (const el of root.querySelectorAll(targets)) {
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            const name = el.getAttribute("aria-label") || el.textContent;
            if (r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1 || r.left < bounds.left - 1 || r.right > bounds.right + 1)
                errors.push("clipped " + name);
            if (!el.matches("button,a,input")) continue;
            if (r.width < 43.9 || r.height < 43.9) errors.push("too small " + name);
            if (!el.contains(document.elementFromPoint(r.left + r.width/2, r.top + r.height/2)))
                errors.push("covered " + name);
        }
        return errors;
    }""")
    assert not problems, (width, height, problems)


def public_routes(browser):
    """Use the production source, account, challenge lifecycle and owner controls against local D1."""
    root = "/api/pixelwand"
    posts, failures = [], []
    failed_reads = [503, 503]
    snapshots = []

    def proxy(route):
        url = urlsplit(route.request.url)
        if url.path == "/mc-icon/v2/grass_block":
            return route.fulfill(content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg"/>')
        if url.path == root:
            snapshots.append(route.request.method)
            if failed_reads:
                return route.fulfill(status=failed_reads.pop(), json={"status": "unavailable"})
        headers = {key: value for key, value in route.request.all_headers().items()
                   if key in {"cookie", "content-type", "origin", "accept-language"}}
        headers.update({"X-Pixelwand-Fixture-Key": os.environ["PIXELWAND_FIXTURE_KEY"], "X-Pixelwand-Fixture-Mode": "public"})
        if route.request.method == "POST":
            posts.append(url.path)
        response = route.fetch(url=FIXTURE_BASE + url.path + ("?" + url.query if url.query else ""),
                               headers=headers, max_redirects=0, timeout=10000)
        if 300 <= response.status < 400:
            return route.abort()
        if response.status >= 500:
            failures.append((url.path, response.status))
        route.fulfill(response=response)

    def visit(role=None, mobile=False):
        ctx = context(browser, 375 if mobile else 1280, 812 if mobile else 800, touch=mobile, night=mobile)
        ctx.route(ORIGIN + "/**", proxy)
        if role:
            ctx.add_cookies([dict(name="nnf_session", value=os.environ[f"PIXELWAND_{role}_COOKIE"], url=ORIGIN)])
        ctx.add_init_script("""window.turnstile = {
          render(host, settings) {
            if (settings.action !== "pixelwand" || !settings.sitekey) throw Error("Bad widget options");
            const b = document.createElement('button'); b.textContent = 'Local challenge';
            b.onclick = () => settings.callback(sessionStorage.getItem('mock-token') || 'fixture-pass-public');
            host.append(b); return "fixture";
          },
          remove() {},
        };""")
        page = ctx.new_page()
        page.on("pageerror", lambda error: failures.append(str(error)))
        page.goto(ORIGIN + ("/de/pixelwand" if mobile else "/en/pixelwand"))
        expect(page.locator(".pw-stage")).to_be_visible()
        return ctx, page

    guest, page = visit(mobile=True)
    expect(page.locator(".pw-hint")).to_have_text("Die Wand ist nicht erreichbar.")
    expect(page.locator(".pw-feedback")).to_have_text("Der Skizzenblock funktioniert offline.")
    assert snapshots == ["GET", "GET"], "retry a dropped first read once, then offer a manual retry"
    expect(page.locator('[data-pw="place"]')).to_be_hidden()
    for width, height in ((320, 454), (480, 360), (568, 320), (375, 812)):
        check_phone_wall(page, width, height)
        expect(page.locator('[data-pw="retry"]')).to_be_in_viewport(ratio=0.99)
    page.locator('[data-pw="retry"]').tap()
    expect(page.locator(".pw-login")).to_be_visible()
    assert snapshots == ["GET"] * 3 and not posts
    failed_reads.append(503)
    page.reload()
    expect(page.locator(".pw-login")).to_be_visible()
    expect(page.locator('[data-pw="retry"]')).to_be_hidden()
    assert snapshots == ["GET"] * 5 and not posts, "recover from a transient failure without a tap"
    expect(page.locator(".pw-login")).to_have_attribute("href", "/auth/discord/login?next=%2Fde%2Fpixelwand")
    expect(page.locator(".pw-hint")).to_contain_text("Noch leer")
    assert page.locator(".pw").evaluate("root => root.closest('.wc').scrollWidth <= root.closest('.wc').clientWidth + 1")
    assert page.locator(".pw-owner").count() == 0
    shared["shot"](page, "pixelwand-public-375-de")
    for width, height in [(320, 454), (375, 526), (480, 360), (500, 312), (568, 320), (568, 466), (740, 360), (932, 430)]:
        check_phone_wall(page, width, height)
    page.locator('[data-pw="panel"]').tap()
    expect(page.locator(".pw-panel")).to_be_visible()
    page.locator('[data-pw="close"]').tap()
    page.set_viewport_size(dict(width=375, height=812))
    page.locator('[data-pw="sketch"]').tap()
    page.get_by_role("button", name="Rot", exact=True).tap()
    stage = page.locator(".pw-stage")
    stage.press("ArrowRight")
    stage.press("Enter")
    wait_for_pixel(page, 65, 64, RED)
    stage.press("c")
    stage.press("Control+z")
    wait_for_pixel(page, 65, 64, RED)
    page.locator('[data-pw="panel"]').tap()
    with page.expect_download() as downloaded:
        page.locator('[data-pw="save"]').tap()
    assert downloaded.value.suggested_filename == "NwebOS-sketch.png"
    assert downloaded.value.path().read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    page.reload()
    page.locator('[data-pw="sketch"]').tap()
    wait_for_pixel(page, 65, 64, RED)
    page.set_viewport_size(dict(width=320, height=660))
    assert page.locator(".pw").evaluate("root => root.closest('.wc').scrollWidth <= root.closest('.wc').clientWidth + 1")
    shared["shot"](page, "pixelwand-sketch-320-de")
    check_phone_wall(page, 320, 454)
    check_phone_wall(page, 480, 360)
    check_phone_wall(page, 320, 568)
    check_phone_wall(page, 812, 375)
    page.locator(".pw-palette button").last.tap()
    expect(page.locator(".pw-palette button").last).to_have_attribute("aria-pressed", "true")
    page.locator('[data-pw="in"]').tap()
    page.locator('[data-pw="fit"]').tap()
    check_phone_wall(page, 568, 320)
    wait_for_pixel(page, 65, 64, RED)
    page.set_viewport_size(dict(width=375, height=812))
    page.locator('[data-pw="public"]').tap()
    wait_for_pixel(page, 65, 64, EMPTY)
    assert posts == [], "a private sketch must never write to the server"
    expect(page.locator(".dicons [data-open=soon]")).to_have_count(1)
    expect(page.locator(".progs [data-open=soon]")).to_have_count(1)
    assert page.evaluate("""() => JSON.parse(document.getElementById('os-l').textContent).idx.some(
      x => x.p?.endsWith('/pixelwand') && x.kw.includes('draw'))""")

    author, writer = visit("PUBLIC")
    stage = writer.locator(".pw-stage")
    stage.press("ArrowRight")
    writer.get_by_role("button", name="Red", exact=True).click()
    expect(writer.locator('[data-pw="place"]')).to_have_attribute("aria-disabled", "false")
    shared["shot"](writer, "pixelwand-public-ready-1280-en")
    writer.evaluate("sessionStorage.setItem('mock-token','fixture-denied')")
    stage.press("Enter")
    with writer.expect_response("**" + root + "/place") as denied:
        writer.get_by_role("button", name="Local challenge").click()
    assert denied.value.status == 403
    expect(writer.locator(".pw-feedback")).to_contain_text("Verification failed")
    writer.evaluate("sessionStorage.removeItem('mock-token')")
    phone_ctx, phone = visit("PUBLIC", mobile=True)
    expect(phone.locator('[data-pw="place"]')).to_be_visible()
    phone.get_by_role("button", name="Rot", exact=True).tap()
    rect = phone.locator(".pw-stage canvas").bounding_box()
    count = len(posts)
    phone.touchscreen.tap(round(rect["x"] + 65.5 * rect["width"] / 128), round(rect["y"] + 64.5 * rect["height"] / 128))
    expect(phone.locator(".pw-coords")).to_contain_text("x 65 · y 64")
    assert float(phone.get_by_role("slider").input_value()) < 8, "a single tap selects and never zooms"
    expect(phone.locator(".pw-hint")).to_contain_text(re.compile("Zoom"))
    phone.get_by_role("slider").fill("10")
    expect(phone.get_by_role("slider")).to_have_value("10")
    check_phone_wall(phone, 812, 375, fitted=False)
    expect(phone.locator(".pw-coords")).to_contain_text("x 65 · y 64")
    expect(phone.get_by_role("slider")).to_have_value("10")
    assert len(posts) == count, "touch selection must never publish"
    phone.locator('[data-pw="place"]').tap()
    with phone.expect_response("**" + root + "/place") as accepted:
        phone.get_by_role("button", name="Local challenge").tap()
    assert accepted.value.status == 200 and accepted.value.json()["status"] == "placed"
    wait_for_pixel(phone, 65, 64, RED)
    expect(phone.locator(".pw-cooldown")).to_be_visible()
    check_phone_wall(phone, 320, 454, fitted=False)
    check_phone_wall(phone, 480, 360, fitted=False)
    check_phone_wall(phone, 568, 320, fitted=False)
    check_phone_wall(phone, 375, 812, fitted=False)
    shared["shot"](phone, "pixelwand-public-placed-375-de")
    print("PASS Pixel Wall: full canvas, all 16 colors and the selected square stay in view when rotating")
    close(phone_ctx)
    wait_for_pixel(writer, 65, 64, RED)
    writer.reload()
    wait_for_pixel(writer, 65, 64, RED)
    expect(writer.locator(".pw-cooldown")).to_be_visible()
    shared["shot"](writer, "pixelwand-public-placed-1280-en")
    # Real launch paths must remount the app with its server-backed cooldown.
    def close_wall():
        writer.locator(".win.focus:has(.pw) .wb.x").click()
        expect(writer.locator(".pw")).to_have_count(0)
    close_wall()
    writer.locator('.dicon[data-open="soon"]').click()
    wait_for_pixel(writer, 65, 64, RED)
    close_wall()
    writer.locator("#startb").click()
    writer.locator('#smq').fill("pixel wall")
    writer.locator("#smres button", has_text="Pixel wall").first.click()
    wait_for_pixel(writer, 65, 64, RED)
    close_wall()
    writer.locator("#startb").click()
    writer.locator('.progs [data-open="soon"]').click()
    wait_for_pixel(writer, 65, 64, RED)
    expect(writer.locator(".pw-cooldown")).to_be_visible()
    wait_for_pixel(page, 65, 64, RED)
    code, board = request_path(page, root)
    assert code == 200 and board["pixels"] == [dict(x=65, y=64, c=4)]
    assert not any(word in str(board) for word in ("discord", "private", "user_id", "session", "requestId", "actor"))
    assert request_path(page, root + "/me") == [200, {"signed": False}]
    assert request_path(writer, root + "/admin/review")[0] == 403

    member, flagger = visit("MEMBER")
    flagger.locator(".pw-stage").press("ArrowRight")
    flagger.get_by_role("button", name="Report pixel").click()
    with flagger.expect_response("**" + root + "/report") as flagged:
        flagger.locator("dialog.pw-dialog").get_by_role("button", name="Report pixel").click()
    assert flagged.value.status == 200
    code, own_export = request_path(writer, "/api/profile/export?discord_id=100000000000000092")
    wall = own_export["pixelwand"]
    assert code == 200 and set(wall) == {"total", "blocked_until", "placements", "reports"}
    assert wall["total"] == 1 and wall["reports"] == []
    assert len(wall["placements"]) == 1 and set(wall["placements"][0]) == {"x", "y", "color", "placed_at"}
    assert wall["placements"][0]["x"] == 65 and wall["placements"][0]["color"] == 4
    code, flag_export = request_path(flagger, "/api/profile/export")
    assert code == 200 and len(flag_export["pixelwand"]["reports"]) == 1
    assert set(flag_export["pixelwand"]["reports"][0]) == {"x", "y", "reported_at", "reviewed"}
    assert request_path(page, "/api/profile/export")[0] == 401
    owner, admin = visit("OWNER")
    admin.goto(ORIGIN + "/en/admin")
    expect(admin.locator(".win.focus .admin-tile")).to_have_count(10)   # incl. Studio and Gallery (owner only)
    admin.locator('.win.focus .admin-tile[data-url="/en/pixelwand"]').click()
    expect(admin.locator(".win.focus .pw-stage")).to_be_visible()
    expect(admin.locator(".pw-owner summary")).to_have_text("Moderation (1)")
    admin.locator(".pw-owner summary").click()
    admin.locator(".pw-owner").get_by_role("button", name="x 65 · y 64 (1)", exact=True).click()
    expect(admin.locator(".pw-owner").get_by_role("button", name="Undo pixel")).to_be_visible()
    shared["shot"](admin, "pixelwand-public-owner-1280-en")

    def decide(label, route="manage"):
        admin.locator(".pw-owner").get_by_role("button", name=label, exact=True).click()
        with admin.expect_response("**" + root + "/admin/" + route) as response:
            admin.locator("dialog.pw-dialog").get_by_role("button", name=label, exact=True).click()
        assert response.value.status == 200, (label, response.value.json())
    decide("Pause wall")
    expect(page.locator(".pw-link")).to_have_text("Pause", timeout=15000)
    decide("Undo pixel", "correct")
    wait_for_pixel(page, 65, 64, EMPTY)
    decide("Resume wall")
    expect(admin.locator(".pw-owner summary")).to_have_text("Moderation (0)")
    assert request_path(writer, "/api/profile/delete", {"confirm": "delete"})[0] == 200
    assert request_path(writer, root + "/me") == [200, {"signed": False}]
    # Restoring a saved mobile workspace behind another app should not fetch
    # either the public canvas or the account until the user opens the wall.
    reads = []
    page.on("request", lambda r: reads.append(urlsplit(r.url).path) if urlsplit(r.url).path.startswith(root) else None)
    page.goto(ORIGIN + "/de")
    expect(page.locator(".win.min .pw-stage")).to_have_count(1)
    assert not reads, reads
    with page.expect_response("**/api/pixelwand/me") as account:
        page.locator(".dicons [data-open=soon]").tap()
    assert account.value.status == 200 and reads[:2] == [root, root + "/me"], reads
    expect(page.locator(".win.focus .pw-login")).to_be_visible()
    assert not failures, failures
    for ctx in (owner, member, author, guest):
        close(ctx)
    print("PASS Pixel Wall public UI: guest and private drawing, PNG, verified placement, reload, report, freeze, correction and deletion")



with sync_playwright() as pw:
    browser = pw.chromium.launch()

    plain = context(browser, 1280, 800)
    public = plain.new_page()
    for path in ("/pixelwand", "/en/pixelwand"):
        public.goto(ORIGIN + path)
        expect(public.locator(".win.focus .soonw")).to_be_visible()
        expect(public.locator(".pw")).to_have_count(0)
    shared["shot"](public, "pixelwand-route-disabled-1280-en")
    public.set_viewport_size(dict(width=375, height=812))
    public.goto(ORIGIN + "/de/pixelwand")
    expect(public.locator(".win.focus .soonw")).to_be_visible()
    shared["shot"](public, "pixelwand-route-disabled-375-de")
    for path in ("/api/pixelwand", "/api/pixelwand/diff", "/api/pixelwand/admin/correct", FIXTURE + "snapshot"):
        assert public.evaluate("async path => (await fetch(path)).status", path) == 404
    close(plain)
    print("Pixelwand fixture: placeholder and dormant routes checked", flush=True)

    guest = browser_context(browser)
    anon, starting = open_board(guest, "/pixelwand")
    assert starting["cursor"] == 0 and starting["pixels"] == []
    anon.locator(".pw-stage").press("ArrowRight")
    assert press_place(anon, 401) == {"status": "unauthorized"}
    expect(anon.locator(".pw-feedback")).to_contain_text("Pixel konnte nicht gesetzt werden")
    print("Pixelwand fixture: guest placement denied", flush=True)

    member = browser_context(browser, "MEMBER")
    page, _ = open_board(member)
    stale, _ = open_board(member)
    stage = page.locator(".pw-stage")
    stage.press("ArrowRight")
    page.get_by_role("button", name="Red", exact=True).click()
    page.evaluate("sessionStorage.setItem('pixelwand-fixture-token', 'fixture-denied')")
    assert press_place(page, 403) == {"status": "challenge"}
    expect(page.locator(".pw-feedback")).to_contain_text("Could not place the pixel")
    wait_for_pixel(page, 65, 64, EMPTY)
    assert request(anon, "snapshot")[1]["pixels"] == []
    page.evaluate("sessionStorage.setItem('pixelwand-fixture-token', 'fixture-pass')")
    placed = press_place(page, 200)
    assert placed["status"] == "placed" and placed["next_at"] > placed["now"]
    wait_for_pixel(page, 65, 64, RED)
    expect(page.locator(".pw-cooldown")).to_be_visible()
    print("Pixelwand fixture: verified placement accepted", flush=True)

    # This tab was loaded before the write, so only the Worker can enforce cooldown.
    stale.locator(".pw-stage").press("ArrowLeft")
    denied = press_place(stale, 429)
    assert denied["status"] == "cooldown" and denied["next_at"] == placed["next_at"]
    wait_for_pixel(stale, 63, 64, EMPTY)
    expect(stale.locator(".pw-cooldown")).to_be_visible()
    page.reload()
    wait_for_pixel(page, 65, 64, RED)
    expect(page.locator(".pw-cooldown")).to_be_visible()

    code, current = request(anon, "snapshot")
    assert code == 200 and set(current) == {"generation", "cursor", "pixels", "now", "next_at"}
    assert current["now"] == current["next_at"] and current["pixels"] == [{"x": 65, "y": 64, "c": 4}]
    assert current["cursor"] == placed["placementId"]
    poll = "diff?" + urlencode(dict(generation=current["generation"], after=0))
    code, delta = request(anon, poll)
    assert code == 200 and set(delta) == {"status", "generation", "cursor", "through", "hasMore", "changes"}
    assert delta["changes"] == current["pixels"]
    code, attribution = request(anon, "attribution?x=65&y=64")
    assert code == 200 and set(attribution) == {"x", "y", "c", "placed_at", "attribution"}
    assert attribution["attribution"] == "anonymous" and attribution["placed_at"] % 60_000 == 0
    print("Pixelwand fixture: cooldown, refresh and anonymous reads verified", flush=True)

    correction = dict(x=65, y=64, requestId=str(uuid4()), generation=current["generation"],
                      expectedId=current["cursor"], through=0)
    assert request(anon, "correct", correction) == [403, {"status": "forbidden"}]
    assert request(page, "correct", correction) == [403, {"status": "forbidden"}]
    owner = browser_context(browser, "OWNER")
    owner_page, _ = open_board(owner)
    page.evaluate("sessionStorage.setItem('pixelwand-fixture-watch', '1')")
    with page.expect_response("**" + FIXTURE + "snapshot") as reloaded, \
            page.expect_response(lambda r: FIXTURE + "diff?" in r.url and r.status == 409):
        code, result = request(owner_page, "correct", correction)
        assert code == 200 and result["status"] == "corrected"
    assert reloaded.value.json()["cursor"] == result["correctionId"]
    wait_for_pixel(page, 65, 64, EMPTY)
    expect(page.locator(".pw-cooldown")).to_be_visible()
    assert request(anon, poll) == [409, {"status": "resync"}]
    assert request(anon, "attribution?x=65&y=64") == [200, None]
    code, restored = request(anon, "snapshot")
    assert code == 200 and restored["generation"] != current["generation"] and restored["pixels"] == []
    assert restored["cursor"] == result["correctionId"]
    for ctx in (owner, member, guest):
        close(ctx)
    guarded_routes(browser)
    public_routes(browser)
    browser.close()
    print("PASS Pixelwand integration: real NwebOS canvas and local Worker/D1, signed fixture sessions, challenge, cooldown, privacy and owner correction resync")

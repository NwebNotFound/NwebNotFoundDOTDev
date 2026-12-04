#!/usr/bin/env python3
"""Use the real local website and canvas with an isolated fixture Worker."""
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
    browser.close()
    print("PASS Pixelwand integration: real NwebOS canvas and local Worker/D1, signed fixture sessions, challenge, cooldown, privacy and owner correction resync")

#!/usr/bin/env python3
"""Use the real local website and canvas with an isolated fixture Worker."""
import os
from pathlib import Path
import runpy
import sys
from urllib.parse import urlencode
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
    return page.evaluate("""async ([url, body]) => {
        const options = body === null ? {} : {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
        };
        const response = await fetch(url, { ...options, signal: AbortSignal.timeout(10000) });
        return [response.status, await response.json()];
    }""", [FIXTURE + action, body])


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


with sync_playwright() as pw:
    browser = pw.chromium.launch()

    plain = context(browser, 1280, 800)
    public = plain.new_page()
    for path in ("/pixelwand", "/en/pixelwand"):
        public.goto(ORIGIN + path)
        expect(public.locator(".win.focus .soonw")).to_be_visible()
        expect(public.locator(".pw")).to_have_count(0)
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
    browser.close()
    print("PASS Pixelwand integration: real NwebOS canvas and local Worker/D1, signed fixture sessions, challenge, cooldown, privacy and owner correction resync")

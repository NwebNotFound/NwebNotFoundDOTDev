#!/usr/bin/env python3
"""Verify the recovery catalog from the public desktop, Search and direct page."""
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1]
HOST = "nwebnotfound.dev"


def proxy(route):
    url = urlsplit(route.request.url)
    if url.hostname != HOST:
        return route.abort()
    headers = {key: value for key, value in route.request.all_headers().items() if not key.startswith(":")}
    headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
    local = BASE + url.path + ("?" + url.query if url.query else "")
    route.fulfill(response=route.fetch(url=local, headers=headers, max_redirects=0))


with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    for width in (375, 1280):
        phone = width == 375
        for lang in ("de", "en"):
            en = lang == "en"
            prefix = "/en" if en else ""
            public = "RolloutVisibleEN" if en else "RolloutSichtbarDE"
            draft = "RolloutDraftEN" if en else "RolloutEntwurfDE"
            context = browser.new_context(viewport={"width": width, "height": 812}, has_touch=phone,
                                          is_mobile=phone, reduced_motion="reduce")
            context.add_init_script("localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','me')")
            context.route("**/*", proxy)
            page = context.new_page()
            catalog = page.locator(".win.focus .files")
            direct = "https://" + HOST + prefix + "/portfolio"
            page.goto(direct)
            expect(catalog.get_by_text(public, exact=True)).to_have_count(1)
            expect(catalog.get_by_text(draft, exact=True)).to_have_count(0)
            page.locator(".win.focus .wb.x").click()
            expect(catalog).to_have_count(0)
            page.goto("https://" + HOST + (prefix or "/"))
            folder = page.locator('.dicon[data-open="portfolio"]')
            with page.expect_response(lambda response: response.url == direct and response.request.resource_type == "fetch"):
                folder.tap() if phone else folder.click()
            expect(catalog.get_by_text(public, exact=True)).to_have_count(1)
            expect(catalog.get_by_text(draft, exact=True)).to_have_count(0)
            page.locator(".win.focus .wb.x").click()
            if not phone:
                page.locator("#startb").click()
            search = page.locator("#hq" if phone else "#smq")
            search.fill(draft)
            results = page.locator("#hres" if phone else "#smres")
            expect(results.locator("li.none")).to_contain_text(draft)
            expect(results.locator("button[data-i]")).to_have_count(0)
            search.fill("Projects" if en else "Projekte")
            with page.expect_response(lambda response: response.url == direct and response.request.resource_type == "fetch"):
                search.press("Enter")
            expect(catalog.get_by_text(public, exact=True)).to_have_count(1)
            expect(catalog.get_by_text(draft, exact=True)).to_have_count(0)
            context.unroute_all(behavior="ignoreErrors")
            context.close()
            print(f"PASS {lang} {width}px direct, desktop folder and Search exclude drafts")
    browser.close()

#!/usr/bin/env python3
"""A published blog post (/blog/<slug>) as an article page for feed readers and reader views, in a real browser:
one article with h1, byline, time, lede and body, no desktop shell, a way into the desktop reader (?view=desktop),
1280 and 390, DE/EN, day and night, with and without JavaScript, keyboard, 44 px targets on touch, no sideways scrolling.
Args: BASE [SHOTS_DIR]. e2e.mjs publishes 'eine-navigation-fuer-zwei-seiten' and 'vip-welten' first."""
import os
import sys
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright
from browser_routes import close_static_context, launch_browser, static_routes

BASE = sys.argv[1]
SHOTS = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
SLUG, TITLE = "eine-navigation-fuer-zwei-seiten", "Eine Navigation für zwei Seiten"


def ctx_for(br, width=1280, height=800, js=True, touch=False, scheme="light"):
    c = br.new_context(viewport={"width": width, "height": height}, java_script_enabled=js, color_scheme=scheme,
                       **({"has_touch": True, "is_mobile": True} if touch else {}))
    c.add_init_script("localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','gast');")
    if scheme == "dark":
        c.add_init_script("localStorage.setItem('summer-theme','summer-night');")

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != H:
            r.abort(); return
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0))

    static_routes(c, route)
    return c


def shot(pg, name):
    if SHOTS:
        pg.wait_for_timeout(300)
        pg.screenshot(path=os.path.join(SHOTS, name))


def article(br):
    floor = "[...document.querySelectorAll('body *')].filter(e => e.offsetParent && e.textContent.trim()).every(e => parseFloat(getComputedStyle(e).fontSize) >= 11)"
    for width, height, touch in ((1280, 800, False), (390, 844, True)):
        for en in (False, True):
            for scheme in ("light", "dark"):
                c = ctx_for(br, width, height, touch=touch, scheme=scheme); pg = c.new_page()
                pg.goto(f"https://{H}{'/en' if en else ''}/blog/{SLUG}", wait_until="load")
                expect(pg.locator("#desk, .win, .task")).to_have_count(0)
                art = pg.locator("article.cp-art")
                expect(art).to_have_count(1)
                expect(art.locator("h1")).to_have_text(TITLE)
                expect(art).to_have_attribute("lang", "de")   # no English text for this post: the text is German in both languages
                expect(art.locator(".cp-meta a[rel=author]")).to_have_text("Nils")
                expect(art.locator(".cp-meta time")).to_have_count(1)
                expect(art.locator(".cp-lede")).to_have_text("Wie Hauptseite und Server-Seite eine Leiste teilen.")
                expect(art.locator(".cp-body h2")).to_have_count(3)
                expect(art.locator(".cp-body li")).to_have_count(2)
                expect(art.locator(".cp-body blockquote")).to_have_count(1)
                expect(art.locator(".cp-tags")).to_have_text("#navigation #css")
                expect(art.locator(".cp-more a")).to_have_text("All posts ›" if en else "Alle Beiträge ›")
                expect(pg.locator(".nd-foot .nd-btn")).to_have_text("Open in the NwebOS desktop" if en else "Im NwebOS-Desktop öffnen")
                expect(pg.locator(".nd-foot .nd-btn")).to_have_attribute("href", f"{'/en' if en else ''}/blog/{SLUG}?view=desktop")
                expect(pg.locator(".nd-nav a").first).to_have_attribute("href", "/en/blog" if en else "/blog")
                expect(pg.locator(".nd-lang a[aria-current]")).to_have_text("EN" if en else "DE")
                assert pg.evaluate("document.documentElement.lang") == "de", "the page language is the language of the text"
                assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), "no sideways scrolling"
                assert pg.evaluate(floor), "11px floor"
                assert art.bounding_box()["width"] <= min(width, 700), art.bounding_box()
                if touch:
                    assert pg.locator(".nd-foot .nd-btn").evaluate("e => e.getBoundingClientRect().height >= 44"), "44px target on touch"
                    assert pg.locator(".cp-more a").evaluate("e => e.getBoundingClientRect().height >= 44"), "44px target on touch"
                night = pg.evaluate("document.documentElement.dataset.theme === 'summer-night'")
                assert night == (scheme == "dark"), "theme follows the system"
                if scheme == "dark":
                    assert pg.locator(".cpost").evaluate("e => getComputedStyle(e).backgroundColor") == "rgb(28, 33, 48)", "night reading well"
                shot(pg, f"blog-article-{width}-{'en' if en else 'de'}-{'night' if scheme == 'dark' else 'day'}.png")
                if width == 1280 and not en and scheme == "light":
                    # keyboard: the skip link first, then the way into the desktop reader
                    pg.keyboard.press("Tab")
                    expect(pg.locator(".skip")).to_be_focused()
                    pg.keyboard.press("Enter")
                    assert pg.url.endswith("#cp-title"), pg.url
                    pg.locator(".nd-foot .nd-btn").click()
                    pg.wait_for_url(f"**/blog/{SLUG}?view=desktop")
                    expect(pg.locator(".win.focus .rd .post h1")).to_have_text(TITLE)
                    expect(pg.locator(".win.focus [data-react]").first).to_be_visible()   # the desktop reader keeps reactions
                    shot(pg, "blog-desktop-reader-1280-de-day.png")
                    pg.reload(); pg.wait_for_load_state("domcontentloaded")
                    expect(pg.locator(".win.focus .rd .post h1")).to_have_text(TITLE)   # a reload keeps the desktop window
                    pg.goto(f"https://{H}/blog", wait_until="load"); pg.locator(f'a[href$="/blog/{SLUG}"]').first.click()
                    pg.wait_for_url(f"**/blog/{SLUG}?view=desktop")   # a post opened inside the desktop: its address reloads into the desktop
                    pg.reload(); pg.wait_for_load_state("domcontentloaded")
                    expect(pg.locator(".win.focus .rd .post h1")).to_have_text(TITLE)
                close_static_context(c)
    # the neighbours are articles too
    c = ctx_for(br, 1280, 800); pg = c.new_page()
    pg.goto(f"https://{H}/blog/{SLUG}", wait_until="load")
    nav = pg.locator(".cp-pn a")
    assert nav.count() >= 1, "older or newer post"
    nav.first.click()
    pg.wait_for_load_state("load")
    expect(pg.locator("article.cp-art h1")).not_to_have_text(TITLE)
    expect(pg.locator("#desk")).to_have_count(0)
    close_static_context(c)
    # without JavaScript: the same article, the only visible section
    for en in (False, True):
        c = ctx_for(br, 390, 844, js=False, touch=True); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if en else ''}/blog/{SLUG}", wait_until="load")
        expect(pg.locator("#apps > section.app:visible")).to_have_count(1)
        expect(pg.locator("#app-blog-post h1")).to_have_text(TITLE)
        expect(pg.locator("#app-blog-post .cp-body h2")).to_have_count(3)
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth")
        shot(pg, f"blog-article-nojs-390-{'en' if en else 'de'}.png")
        close_static_context(c)
    print("PASS Blog article: a reader-friendly document (title, byline, time, lede, body, tags), bar with Blog and DE | EN, way into the desktop reader, neighbours; 1280 and 390, DE/EN, day/night, no JavaScript")


with sync_playwright() as pw:
    browser = launch_browser(pw)
    try:
        article(browser)
    finally:
        browser.close()

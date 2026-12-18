#!/usr/bin/env python3
"""The public profile (/u/<handle>, src/public-profile.js) in a real browser: the "Public" tab of Mein Profil (switch
on, save in place, links), the page in German and English at 1280 and 390 (day and night), the 404 of a private
profile, the page without JavaScript, keyboard (skip link, focus ring) and no sideways scrolling.
The profile starts private with the handle lena-k (scripts/e2e.mjs). Args: BASE COOKIE [SHOTS_DIR]."""
import os
import sys
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright
from browser_routes import launch_browser

BASE, COOKIE = sys.argv[1], sys.argv[2]
SHOTS = (sys.argv[3] if len(sys.argv) > 3 else "") or os.environ.get("PUBLIC_PROFILE_SHOTS", "") or os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
GIF = bytes.fromhex("47494638396101000100800000ffd23f00000021f90401000000002c000000000100010000020144003b")
fails = []


def check(cond, msg):
    if not cond:
        fails.append(msg)
        print("  ✗", msg)
    else:
        print("  ✓", msg)


def ctx_for(br, width, night=False, signed=True, js=True, lang="de"):
    phone = width < 700
    c = br.new_context(viewport={"width": width, "height": 844 if phone else 800}, device_scale_factor=2 if phone else 1, has_touch=phone, is_mobile=phone,
                       java_script_enabled=js, color_scheme="dark" if night else "light")
    if signed:
        n, v = COOKIE.split("=", 1)
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True}])
    if lang:
        c.add_cookies([{"name": "nnf_lang", "value": lang, "domain": H, "path": "/", "secure": True}])
    if js:
        c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','%s');%s}catch(e){}" % (
            "me" if signed else "gast", "localStorage.setItem('summer-theme','summer-night');" if night else "localStorage.setItem('summer-theme','summer-day');"))

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc == "cdn.discordapp.com":
            r.fulfill(content_type="image/gif", body=GIF); return
        if u.netloc != H:
            r.abort(); return
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0))

    c.route("**/*", route)
    return c


def shot(pg, name, full=True):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOTS, name), full_page=full)


def no_overflow(pg, label):
    w = pg.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
    check(w[0] <= w[1] + 1, f"{label}: no sideways scroll {w}")


with sync_playwright() as p:
    br = launch_browser(p, "/usr/bin/google-chrome")
    errs = []

    # 1) 404 while private, the same for an unknown name
    c = ctx_for(br, 1280, signed=False); pg = c.new_page()
    r = pg.goto(f"https://{H}/u/lena-k", wait_until="load")
    check(r.status == 404 and pg.locator("h1").inner_text().startswith("Dieses Profil"), "private profile: 404 page")
    shot(pg, "private-404-de-1280.png", False)
    r2 = pg.goto(f"https://{H}/en/u/nobody-here", wait_until="load")
    check(r2.status == 404 and "There is no profile here" in pg.locator("h1").inner_text(), "unknown profile: the same 404 in English")
    c.close()

    # 2) the settings tab: switch on, save in place, view link
    for width in (1280, 390):
        c = ctx_for(br, width); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(f"https://{H}/profile?tab=public", wait_until="load")
        form = pg.locator(".win.focus [data-p3-pub]"); form.wait_for()
        pg.wait_for_timeout(400)
        check(pg.locator('.win.focus [data-pane="p3-pub"]').get_attribute("aria-selected") == "true", f"{width}: ?tab=public opens the Public tab")
        check(form.locator('[name="handle"]').input_value() == "lena-k", f"{width}: the stored handle")
        if width == 1280:
            shot(pg, "settings-private-de-1280.png", False)
            on = form.locator('[name="public"]')
            check(not on.is_checked(), "starts private")
            on.focus(); pg.keyboard.press("Space")
            check(on.is_checked(), "the switch works with the keyboard")
            form.locator('label:has(input[name="frame"][value="paper"])').click()
            form.locator('label:has(input[name="bg"][value="meadow"])').click()
            check(form.locator('input[name="frame"][value="paper"]').is_checked(), "a frame is picked by clicking its picture")
            form.locator("button[type=submit]").click()
            st = form.locator("[data-p3-pub-status]")
            st.wait_for(state="visible")
            check("öffentlich" in st.inner_text() and "/u/lena-k" in st.inner_text(), "saved in place, the status names the address")
            view = form.locator("[data-p3-pub-view]")
            check(view.is_visible() and view.get_attribute("href") == "/u/lena-k" and view.get_attribute("target") == "_blank", "View public page link appears")
            check(form.locator("[data-p3-pub-prev]").is_hidden(), "the preview link goes away once public")
            # a bad address is refused in place and focus goes back to it
            h = form.locator('[name="handle"]'); h.fill("x")
            form.locator("button[type=submit]").click(); pg.wait_for_timeout(200)
            check("3 bis 24" in st.inner_text() and pg.evaluate("document.activeElement.name") == "handle", "a bad address: message and focus on the field")
            h.fill("lena-k")
            form.locator("button[type=submit]").click(); pg.wait_for_timeout(300)
            check("öffentlich" in st.inner_text(), "saved again with the right address")
            shot(pg, "settings-public-de-1280.png", False)
            form.locator(".p3-pick").first.scroll_into_view_if_needed(); shot(pg, "settings-look-de-1280.png", False)
        else:
            no_overflow(pg, "settings 390")
            shot(pg, "settings-de-390.png", False)
            form.locator(".p3-pick").first.scroll_into_view_if_needed(); pg.wait_for_timeout(150)
            shot(pg, "settings-look-de-390.png", False)
        c.close()

    # 3) the page: DE/EN, 1280/390, day and night
    for lang, width, night in (("de", 1280, False), ("en", 1280, False), ("de", 390, False), ("en", 390, False), ("de", 1280, True), ("en", 390, True)):
        c = ctx_for(br, width, night=night, signed=False); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        path = "/u/lena-k" if lang == "de" else "/en/u/lena-k"
        r = pg.goto(f"https://{H}{path}", wait_until="load"); pg.wait_for_timeout(300)
        label = f"page {lang} {width} {'night' if night else 'day'}"
        check(r.status == 200 and pg.locator("h1#up-name").inner_text() == "Lena K", f"{label}: 200 and the name")
        check(pg.locator(".up-av.up-f-paper").count() == 1 and pg.locator(".up-cover.up-bg-meadow").count() == 1, f"{label}: chosen frame and background")
        check(pg.locator(f'a[href="{"/en" if lang == "en" else ""}/chirp?tab=guestbook"]').count() >= 1, f"{label}: link to the guestbook")
        txt = pg.content()
        check("100000000000000555" not in txt and "cdn.discordapp" not in txt, f"{label}: no Discord ID or CDN address")
        no_overflow(pg, label)
        shot(pg, f"page-{lang}-{width}{'-night' if night else ''}.png")
        if lang == "de" and width == 1280 and not night:
            pg.keyboard.press("Tab")
            check(pg.evaluate("document.activeElement.className") == "skip", "first Tab: the skip link")
            pg.keyboard.press("Enter"); pg.wait_for_timeout(100)
            check(pg.evaluate("document.activeElement.id") == "up-name", "skip link moves focus to the name")
            pg.keyboard.press("Tab")
            ring = pg.evaluate("getComputedStyle(document.activeElement).outlineStyle")
            check(ring != "none", f"focus ring on the next link ({ring})")
        c.close()

    # 4) without JavaScript the page is the same
    c = ctx_for(br, 390, signed=False, js=False); pg = c.new_page()
    r = pg.goto(f"https://{H}/en/u/lena-k", wait_until="load")
    check(r.status == 200 and pg.locator("h1#up-name").is_visible() and pg.locator(".up-badges li").count() >= 1, "no JS: the page and its badges")
    shot(pg, "page-en-390-nojs.png")
    c.close()

    # 5) reduced motion: no tilt on the paper frame
    c = ctx_for(br, 1280, signed=False); pg = c.new_page(); pg.emulate_media(reduced_motion="reduce")
    pg.goto(f"https://{H}/u/lena-k", wait_until="load")
    check(pg.evaluate("getComputedStyle(document.querySelector('.up-av')).transform") in ("none", ""), "reduced motion: frame not tilted")
    c.close()

    # 6) the guestbook names link to the profile, outside the desktop's window routing
    c = ctx_for(br, 1280, signed=False); pg = c.new_page()
    pg.goto(f"https://{H}/chirp?tab=guestbook", wait_until="load"); pg.wait_for_timeout(600)
    link = pg.locator('.win.focus a.ch-uprof[href="/u/lena-k"]').first
    if link.count():
        link.click(); pg.wait_for_url("**/u/lena-k"); check(pg.locator("h1#up-name").inner_text() == "Lena K", "guestbook name opens the profile page")
    else:
        check(False, "guestbook shows the profile link")
    c.close()

    check(not errs, f"no page errors {errs[:3]}")
    br.close()

if fails:
    print(f"{len(fails)} failed"); sys.exit(1)
print("public profile ui ok")

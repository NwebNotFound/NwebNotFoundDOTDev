#!/usr/bin/env python3
"""Switching between the two NwebOS editions at 375/1280 (Block Edition BE-1; the old logo switcher "Wohin?" went with
the old mc nav): on mc.nwebnotfound.dev the "Hauptseite" desktop icon shows the blue switch bar and then loads the main
site; on the main site the Minecraft-Server icon shows the green bar and loads mc. Reduced motion: no delay.
Optional second argument: a folder for screenshots of the switch bar."""
import os
import sys
from mc_fixtures import local_mc_routes
from browser_routes import close_static_context
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
SHOTS = sys.argv[2] if len(sys.argv) > 2 else ""
MC, MAIN = "mc.nwebnotfound.dev", "nwebnotfound.dev"
# (start host, start path, icon, bar colour, bar text, target host)
CASES = [
    (MC, "/markt", ".dicon.home", "rgb(31, 91, 216)", "NwebOS", MAIN),
    (MAIN, "/", '.dicon[data-os-switch="mc"]', "rgb(63, 138, 42)", "Block Edition", MC),
]

with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"  # CI container; elsewhere Playwright's own Chromium
    browser = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
    for width in (375, 1280):
        for host, path, icon, colour, text, target in CASES:
            phone = width < 700
            ctx = browser.new_context(viewport={"width": width, "height": 800}, has_touch=phone, is_mobile=phone)
            # boot and login seen (the shared nnf_os cookie), guest
            ctx.add_init_script("try{for(const s of ['nwebos','nwebos-mc']){localStorage.setItem(s+'.booted','1');localStorage.setItem(s+'.user','gast')}}catch(e){}")
            ctx.add_cookies([{"name": "nnf_os", "value": "1", "domain": h, "path": "/"} for h in (MC, MAIN)])
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))

            local_mc_routes(ctx, BASE, MC, MAIN)
            tag = f"{width}px {host}{path}"
            page.goto(f"https://{host}{path}", wait_until="load")
            page.wait_for_selector("#desk:not([hidden])", timeout=8000)
            if phone and page.locator(".win").count():
                page.locator("[data-home]").click()  # the open window goes down, the home screen shows the icons
                page.wait_for_timeout(400)
            a = page.locator(icon).first
            assert a.count() == 1 and a.is_visible(), f"{tag}: switch icon {icon} visible"
            box = a.bounding_box()
            assert box["width"] >= 44 and box["height"] >= 44, f"{tag}: switch icon is a 44 px tap target ({box})"
            a.click()
            bar = page.locator("#switch")
            bar.wait_for(state="visible", timeout=2000)
            assert bar.evaluate("e => getComputedStyle(e).backgroundColor") == colour, f"{tag}: bar in the target colour"
            assert text in bar.inner_text(), f"{tag}: bar names the target edition"
            if SHOTS:
                os.makedirs(SHOTS, exist_ok=True)
                page.wait_for_timeout(350); page.screenshot(path=os.path.join(SHOTS, f"switch-{'mc' if target == MC else 'main'}-{width}.png"))
            page.wait_for_url(f"https://{target}/", timeout=5000)
            page.wait_for_load_state("load")
            assert page.locator("html.nwebos").count() == 1, f"{tag}: the target edition loaded"
            assert (page.locator("html.edb").count() == 1) == (target == MC), f"{tag}: the right edition"
            assert not errors, f"{tag}: page errors {errors}"
            close_static_context(ctx)
            print(f"PASS {tag}: switch bar ({text}) then {target}")
    # reduced motion: the target loads at once (no 0.7 s bar)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
    ctx.add_init_script("try{localStorage.setItem('nwebos-mc.booted','1');localStorage.setItem('nwebos-mc.user','gast')}catch(e){}")
    ctx.add_cookies([{"name": "nnf_os", "value": "1", "domain": MC, "path": "/"}])
    page = ctx.new_page()
    local_mc_routes(ctx, BASE, MC, MAIN)
    page.goto(f"https://{MC}/wiki", wait_until="load")
    page.wait_for_selector("#desk:not([hidden])", timeout=8000)
    page.locator(".dicon.home").click()
    page.wait_for_url(f"https://{MAIN}/", timeout=600)
    close_static_context(ctx)
    print("PASS reduced motion: switch without delay")
    browser.close()
print("site-switch-ui ok")

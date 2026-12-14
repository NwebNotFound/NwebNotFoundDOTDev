#!/usr/bin/env python3
"""3D player viewer on a seeded profile: renders the mocked skin, pauses off-screen, resumes, max 30 fps.

Runs against the local worker after e2e.mjs has seeded the player "Nils". Only the skin PNG and
external hosts are mocked; the profile page, its APIs and player3d.js are the real local ones.
"""
import os
import sys
from mc_fixtures import local_mc_routes
from browser_routes import close_static_context
from playwright.sync_api import sync_playwright

BASE, HOST, NAME = sys.argv[1], "mc.nwebnotfound.dev", "Nils"


# Counts animation frames with at least one WebGL draw call (the viewer is the only WebGL user here).
COUNT = """
window.__draws=0;let tick=0,last=-1;(function t(){tick++;requestAnimationFrame(t)})();
for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
  if (!C) continue;
  for (const m of ['drawElements','drawArrays']) { const f=C.prototype[m]; C.prototype[m]=function(){if(last!==tick){last=tick;window.__draws++}return f.apply(this,arguments)}; }
}
"""

with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"  # CI container; elsewhere Playwright's own Chromium
    browser = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
    for width in (375, 1280):
        context = browser.new_context(viewport={"width": width, "height": 800})
        context.add_init_script(COUNT)
        page = context.new_page()
        skins = []

        local_mc_routes(context, BASE, HOST, skins=skins)
        page.goto(f"https://{HOST}/spieler/{NAME}", wait_until="domcontentloaded")
        page.locator(".pf-hd .m3d.ready").wait_for(timeout=30000)
        assert skins and skins[0] == f"/mc-skin/{NAME}", skins
        if width == 375:
            # Phone: one static frame as <img>, no live WebGL loop.
            assert page.locator(".pf-hd .m3d img.m3d-still").count() == 1
            assert page.locator(".pf-hd .m3d canvas").count() == 0
            page.evaluate("__draws=0"); page.wait_for_timeout(1000)
            assert page.evaluate("__draws") == 0, "static viewer keeps drawing"
            print(f"PASS {width}px static frame, no draw loop")
        else:
            assert page.locator(".pf-hd .m3d canvas").count() == 1
            page.evaluate("__draws=0"); page.wait_for_timeout(1000)
            on = page.evaluate("__draws")
            assert 5 <= on <= 40, f"visible viewer draws {on}/s, expected live and capped at 30 fps"
            # Off-screen: the viewer stops drawing.
            # the page body scrolls inside its window (Block Edition), not the document
            SC = "(document.querySelector('.pf-hd').closest('.wc') || document.scrollingElement)"
            page.evaluate(f"(() => {{ const sc = {SC}; sc.insertAdjacentHTML('beforeend','<div style=\"height:4000px\"></div>'); sc.scrollTop = sc.scrollHeight; }})()")
            page.wait_for_function("() => document.querySelector('.pf-hd .m3d').getBoundingClientRect().bottom < 0")
            page.wait_for_timeout(300); page.evaluate("__draws=0"); page.wait_for_timeout(1000)
            off = page.evaluate("__draws")
            assert off == 0, f"off-screen viewer still draws {off}/s"
            # Back on screen: it resumes.
            page.evaluate(f"{SC}.scrollTop = 0"); page.wait_for_timeout(300); page.evaluate("__draws=0"); page.wait_for_timeout(1000)
            back = page.evaluate("__draws")
            assert 5 <= back <= 40, f"viewer did not resume ({back}/s)"
            print(f"PASS {width}px live viewer {on}/s, off-screen {off}/s, resumed {back}/s")
        close_static_context(context)
    browser.close()

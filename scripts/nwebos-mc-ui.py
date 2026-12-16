#!/usr/bin/env python3
"""NwebOS Block Edition (mc.nwebnotfound.dev, BE-1) at 375/1280 day+night: each address opens its own app window holding
the old page body (moved, so its scripts still run), no horizontal scroll, the shell parts keep their own look next to
the mc CSS (taskbar, window title), page errors none; without JS the page body is a readable dark page.
Optional second argument: a folder for screenshots."""
import os
import sys
from mc_fixtures import local_mc_routes
from browser_routes import close_static_context
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
SHOTS = sys.argv[2] if len(sys.argv) > 2 else ""
H = "mc.nwebnotfound.dev"
PAGES = [("/", "status"), ("/markt", "markt"), ("/vip", "vip"), ("/wiki", "wiki"), ("/leaderboards", "leaderboards")]
CR = r"""(sel) => { const L = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const a = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); if (c.startsWith('rgb(') || (a[3] || 0) > 0.5) return c; } return 'rgb(255,255,255)'; };
  const e = document.querySelector(sel); if (!e) return 0; const a = L(getComputedStyle(e).color), b = L(bg(e)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }"""


with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"
    br = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
    for width, night in ((1280, False), (375, False), (375, True)):
        phone = width < 700
        ctx = br.new_context(viewport={"width": width, "height": 812 if phone else 800}, has_touch=phone, is_mobile=phone, color_scheme="dark" if night else "light")
        ctx.add_init_script("try{localStorage.setItem('nwebos-mc.booted','1');localStorage.setItem('nwebos-mc.user','gast')}catch(e){}")
        ctx.add_cookies([{"name": "nnf_os", "value": "1", "domain": H, "path": "/"}])
        local_mc_routes(ctx, BASE, H)
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        tag = f"{width}-{'night' if night else 'day'}"
        for path, key in PAGES:
            if key == "leaderboards":
                # Wait for the real seeded Worker result even if the request
                # finishes after the load event, then verify the podium.
                with pg.expect_response(f"https://{H}/api/mc-leaderboards") as response:
                    pg.goto(f"https://{H}{path}", wait_until="load")
                assert response.value.ok, f"{tag}: leaderboard request failed"
                total = response.value.json().get("total") or {}
                rows = total.get("lists", {}).get("money", [])
                if rows:
                    first = pg.locator("#out .pod .p1 a")
                    first.wait_for()
                    assert first.inner_text() == rows[0]["name"], f"{tag}: wrong first place"
                else:
                    pg.locator("#out .dc").wait_for()
            else:
                pg.goto(f"https://{H}{path}", wait_until="load")
            pg.locator(".win.live").wait_for(timeout=10000)
            t = f"{tag} {path}"
            meta = pg.locator('meta[name="viewport"]').get_attribute("content").lower()
            assert "viewport-fit=cover" not in "".join(meta.split()), f"{t}: keep the automatic safe area"
            assert pg.locator(".win").count() == 1, f"{t}: one window"
            assert pg.locator(f'#app-{key}').count() == 1 and pg.locator(".win.live .wc > *").count() > 0, f"{t}: the page body is in the window"
            assert pg.locator("#apps [data-live] > *").count() == 0, f"{t}: moved, not cloned"
            assert pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, f"{t}: no horizontal scroll"
            tt = pg.locator(".win .wt .tt")
            assert tt.evaluate("e => getComputedStyle(e).boxShadow") == "none", f"{t}: window title is the shell's, not an mc tooltip"
            task = pg.locator(".task")
            assert task.evaluate("e => getComputedStyle(e).position") in ("fixed", "absolute") and task.bounding_box()["y"] > 700, f"{t}: taskbar at the bottom"
            frame = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--frame').trim()")
            assert frame == ("#2a4a26" if night else "#3d7a2a"), f"{t}: Block colours (window frame {frame}), not main's blue night"
            if phone:
                hb = pg.locator(".win .wt").bounding_box(); mb = pg.locator(".mbar").bounding_box()
                assert mb["y"] >= hb["y"] + hb["height"], f"{t}: phone bar does not cover the title bar"
            if SHOTS:
                os.makedirs(SHOTS, exist_ok=True)
                pg.screenshot(path=os.path.join(SHOTS, f"mc-{(path.strip('/') or 'home')}-{tag}.png"))
        # a page script still works in its window: the market search filters (markt.js)
        pg.goto(f"https://{H}/markt", wait_until="load"); pg.locator(".win").first.wait_for(timeout=10000)
        assert pg.locator(".win .wc input[type=search], .win .wc input").count() >= 1, f"{tag}: market search field in the window"
        # Design QA #144: 44px tap targets (week/total switch, feedback category labels); at 1280 the window opens right of both icon columns
        if phone:
            pg.goto(f"https://{H}/leaderboards", wait_until="load"); pg.locator(".win .seg button").first.wait_for(timeout=10000)
            hs = pg.locator(".win .seg button").evaluate_all("els => els.map(e => e.getBoundingClientRect().height)")
            assert hs and min(hs) >= 44, f"{tag}: Woche/Gesamt >= 44px {hs}"
            # the form needs a session; the guest page gets the same fieldset markup (mc-feedback.js) to measure the CSS
            pg.goto(f"https://{H}/feedback", wait_until="load"); pg.locator(".win.live").wait_for(timeout=10000)
            pg.evaluate("""() => document.querySelector('.win.live .wc').insertAdjacentHTML('beforeend', '<form id="fbqa"><fieldset class="fbt"><legend>Kategorie</legend><label><input type="radio" name="c"> Bug</label><label><input type="radio" name="c"> Idee</label><label><input type="checkbox"> Anonym</label></fieldset></form>')""")
            hs = pg.locator("#fbqa .fbt label").evaluate_all("els => els.map(e => e.getBoundingClientRect().height)")
            assert hs and min(hs) >= 44, f"{tag}: feedback labels >= 44px {hs}"
        else:
            pg.goto(f"https://{H}/", wait_until="load"); pg.locator(".win.live").wait_for(timeout=10000); pg.wait_for_timeout(400)
            wx = pg.locator(".win.live").bounding_box()["x"]
            icons = pg.locator(".dicons .dicon").evaluate_all("els => Math.max(...els.map(e => e.getBoundingClientRect().right))")
            assert wx >= 200 and icons <= wx, f"{tag}: window at x={wx} leaves the icon columns (right edge {icons}) visible"
        # A stale sync once claimed '2 / 2' alongside an offline public server.
        # Intercept both sources in the browser so this never depends on Minecraft being online.
        status = {"online": False, "checked_at": "2026-12-13T19:12:34Z"}
        worlds = {"servers_fresh": False, "servers": {"lobby": {"online": True, "uptime_seconds": 900}}}
        pg.route("**/api/mc-status", lambda route: route.fulfill(json=status))
        pg.route("**/api/mc-data", lambda route: route.fulfill(json=worlds))
        for state, tray, online, fresh in [
            ("Offline", "offline", False, False),
            ("Status nicht verfügbar", "?", False, False),
            ("Online", "2/6", True, False),
            ("Online", "2/6", True, True),
        ]:
            status.update(online=online, error=tray == "?", players={"online": 2, "max": 6})
            worlds["servers_fresh"] = fresh
            pg.goto(f"https://{H}/", wait_until="domcontentloaded")
            pg.wait_for_selector("html[data-mc-home=ready]")
            assert pg.locator("#state").text_content() == state and pg.locator("[data-srv-n]").text_content() == tray
            assert pg.locator("#checked").text_content().startswith("Zuletzt geprüft")
            assert pg.locator("#join").is_visible() == online and pg.locator("#cp").is_visible() == online
            assert pg.locator("#srv-sec").is_visible() == fresh
            assert pg.locator("#srvn").text_content() == ("1 / 1" if fresh else "–")
        if phone:
            pg.set_viewport_size({"width": 812, "height": 375})
            pg.wait_for_function("""() => {
                const w = document.querySelector(".win.live").getBoundingClientRect();
                return w.left >= 0 && w.right <= innerWidth && w.bottom <= document.querySelector("#wins").getBoundingClientRect().bottom;
            }""")
            pg.set_viewport_size({"width": width, "height": 812})
        pg.unroute("**/api/mc-status")
        pg.unroute("**/api/mc-data")
        # review #144: search hits and quick-sheet rows load their page in this tab (no new tab, no fetched copy window)
        pg.goto(f"https://{H}/vip", wait_until="load"); pg.locator(".win.live").wait_for(timeout=10000)
        if phone:
            pg.locator("[data-msearch]").click(); pg.wait_for_timeout(300)
            q = pg.locator("#hq")
        else:
            pg.locator("#startb").click(); q = pg.locator("#smq"); q.wait_for(timeout=3000)
        q.fill("")
        q.focus(); pg.wait_for_timeout(200)
        sugs = pg.locator("[data-sug]").evaluate_all("els => els.map(e => e.dataset.sug)")
        assert not any(s in ("/blog", "/guestbook", "/music", "/chirp", "/chirp?tab=guestbook") for s in sugs), f"{tag}: no main-site chips on mc {sugs}"
        q.fill("Markt"); pg.wait_for_timeout(300); q.press("Enter")
        pg.wait_for_url(f"https://{H}/markt", timeout=8000); pg.locator(".win.live").wait_for(timeout=10000)
        assert len(ctx.pages) == 1 and pg.locator(".win").count() == 1, f"{tag}: search 'Markt' loads /markt in this tab, one window"
        if phone:
            pg.locator("[data-quick]").click(); pg.locator('.qs a[data-qopen][href$="/changelog"]').click()
            pg.wait_for_url(f"https://{H}/changelog", timeout=8000); pg.locator(".win.live").wait_for(timeout=10000)
            assert len(ctx.pages) == 1 and pg.locator(".win").count() == 1, f"{tag}: quick sheet Neuigkeiten loads /changelog, one window"
        # the page's own address with a query opens its window, no reload loop
        pg.goto(f"https://{H}/parkour?course=test", wait_until="load"); pg.wait_for_timeout(1500)
        assert pg.url.endswith("/parkour?course=test") and pg.locator(".win.live").count() == 1, f"{tag}: /parkour?course=test stays, one window"
        assert not errors, f"{tag}: page errors {errors[:3]}"
        close_static_context(ctx)
        print(f"PASS {tag}: Block Edition windows, shell look kept, no overflow")
    # no JS: the page body is a plain dark page, text readable
    ctx = br.new_context(viewport={"width": 375, "height": 812}, java_script_enabled=False)
    local_mc_routes(ctx, BASE, H)
    pg = ctx.new_page()
    pg.goto(f"https://{H}/vip", wait_until="load")
    assert pg.locator("#apps h1").first.is_visible(), "no-JS: the page body shows"
    c = pg.evaluate(CR, "#apps h1")
    assert c >= 4.5, f"no-JS: heading contrast {c:.2f}"
    assert pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, "no-JS: no horizontal scroll"
    if SHOTS:
        pg.screenshot(path=os.path.join(SHOTS, "mc-vip-nojs-375.png"))
    close_static_context(ctx)
    print(f"PASS no-JS: dark readable page (h1 {c:.1f}:1)")
    br.close()
print("nwebos-mc-ui ok")

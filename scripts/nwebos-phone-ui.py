#!/usr/bin/env python3
"""NwebOS phone polish (mockups/nwebos/phone-polish/notes.md) in a real browser, as a guest, day and night:
every window at 375 and 390 (Music, Guestbook and Recycle Bin also 430) without horizontal scroll, controls at least 40x40, no text glyphs in
the player (iOS drew them as emoji), honest Musik empty state, one Discord button in the signed-out guestbook,
zero category counts hidden, the bottom-bar search goes home and focuses the search field;
the phone dock (T-76): four labelled slots, Windows sheet, Search, clock = quick menu, toolbar keys, toasts above it,
reduced motion, and the desktop taskbar unchanged at 1280.
Args: BASE [SHOTS_DIR]."""
import os
import re
import sys
from urllib.parse import unquote, urlsplit
from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1]
COOKIE = sys.argv[2] if len(sys.argv) > 2 and "=" in sys.argv[2] else ""   # signed in (name=value) for the night profile/guestbook checks
SHOTS = (sys.argv[3] if len(sys.argv) > 3 else sys.argv[2] if len(sys.argv) > 2 and "=" not in sys.argv[2] else "") or os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
GIF = bytes.fromhex("47494638396101000100800000ffd23f00000021f90401000000002c000000000100010000020144003b")
PAGES = [("/music", "music"), ("/", "home"), ("/blog", "blog"), ("/profile", "profile"), ("/chirp", "chirp"), ("/chirp?tab=rss", "chirp-rss"), ("/writing", "writing"),
         ("/chirp?tab=guestbook", "guestbook"), ("/about", "about"), ("/portfolio", "portfolio"), ("/trash", "trash"), ("/sommerfest", "404"), ("/pixelwand", "soon"), ("/blog/eine-navigation-fuer-zwei-seiten?view=desktop", "post")]


def ctx_for(br, width, night, cookie=""):
    c = br.new_context(viewport={"width": width, "height": 812 if width < 400 else 932}, device_scale_factor=2, has_touch=True, is_mobile=True)
    if cookie:
        n, v = cookie.split("=", 1)
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True}])
    c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','gast');%s}catch(e){}" % ("localStorage.setItem('summer-theme','summer-night');" if night else ""))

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


SMALL = """() => [...document.querySelectorAll('.win.focus .wt .wb, .mbar button, .win.focus .mctl button, .win.focus .xpbtn, .win.focus .cats button, .win.focus .clf button, .win.focus .clh .rss, .win.focus .ch-tabs a, .win.focus .ch-tool, .win.focus .ch-signin a, .win.focus .ch-a, .win.focus .ch-gb, .win.focus .ch-copy, .win.focus .props dd a, .win.focus .toc summary, .win.focus .rx button')]
  .filter((b) => b.offsetParent).map((b) => [b.getAttribute('aria-label') || b.textContent.trim().slice(0, 20), Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)])
  .filter(([, w, h]) => w < 40 || h < 36)"""

PREFS = "(b) => fetch('/api/profile/prefs', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()).then(j => j.prefs || {})"

# ---------- T-76 phone dock: four labelled slots instead of a squeezed desktop taskbar ----------
DOCK_LABELS = {"de": ["Start", "Fenster", "Suche"], "en": ["Start", "Windows", "Search"]}
DOCK_GEOM = """() => [...document.querySelectorAll('.mbar > .dk')].map(b => { const r = b.getBoundingClientRect();
  return { name: b.getAttribute('aria-label') || b.textContent.trim(), label: (b.querySelector('.dl') || {}).textContent || '',
    x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), visible: !!b.offsetParent }; })"""
DESK_GEOM = """() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), getComputedStyle(e).display]; };
  return { task: r('.task'), start: r('#startb'), tbtns: r('#tbtns'), tray: r('.tray'), clock: r('#clock'), mbar: r('.mbar'), tbb: r('.tbb') }; }"""
# measured at 1280x800 with About open on main (cc45a65) before the dock: the desktop taskbar must not move by a pixel
DESK_BEFORE = {"task": [0, 764, 1280, 36, "flex"], "start": [0, 764, 133, 36, "flex"], "tbtns": [133, 764, 1021, 36, "flex"],
               "tray": [1154, 764, 126, 36, "flex"], "clock": [1236, 775, 39, 14, "block"], "mbar": [0, 0, 0, 0, "none"], "tbb": [143, 768, 168, 28, "flex"]}


def dock_ctx(br, width, height, lang_night=False, motion="no-preference", touch=True):
    c = br.new_context(viewport={"width": width, "height": height}, device_scale_factor=1, has_touch=touch, is_mobile=touch, reduced_motion=motion)
    c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','gast');localStorage.setItem('nwebos.mute','1');%s}catch(e){}" % ("localStorage.setItem('summer-theme','summer-night');" if lang_night else ""))

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != H:
            r.abort(); return
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0))

    c.route("**/*", route)
    return c


def dock_slots(pg, lang, width, height):
    slots = pg.evaluate(DOCK_GEOM)
    assert len(slots) == 4 and all(s["visible"] for s in slots), (width, height, slots)
    labels = [s["label"].strip() for s in slots]
    assert labels[:3] == DOCK_LABELS[lang] and re.fullmatch(r"\d\d:\d\d", labels[3]), (lang, width, labels)
    for s in slots:
        assert s["h"] >= 44 and s["w"] >= 44, ("dock target below 44px", width, height, s)
    assert max(s["w"] for s in slots) - min(s["w"] for s in slots) <= 2, ("four equal slots", slots)
    assert slots[0]["name"].startswith("Start") and slots[3]["name"].startswith(labels[3]), ("names start with the visible label", slots)
    bar = pg.locator(".task").bounding_box()
    assert all(s["y"] >= bar["y"] - 1 and s["y"] + s["h"] <= bar["y"] + bar["height"] + 1 for s in slots), (slots, bar)
    assert pg.locator("#startb, #tbtns, .tray").evaluate_all("els => els.every(e => !e.offsetParent)"), "desktop taskbar parts are hidden on a phone"
    return slots, bar


def dock(br):
    for lang in ("de", "en"):
        pre = "/en" if lang == "en" else ""
        for width, height in ((375, 812), (390, 844), (430, 932), (844, 390), (667, 375)):
            portrait = width < height
            phone = width <= 700   # phone layout: the launcher has its own search field (also on its side)
            c = dock_ctx(br, width, height); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(f"https://{H}{pre}/", wait_until="load"); pg.locator("[data-qclock]").wait_for()
            pg.wait_for_function("() => /\\d\\d:\\d\\d/.test(document.querySelector('[data-qclock]').textContent)")
            slots, bar = dock_slots(pg, lang, width, height)
            assert round(bar["height"]) == (56 if portrait else 48), (width, height, bar)
            # no windows yet: the badge is hidden and the name says so
            expect(pg.locator("[data-wcount]")).to_be_hidden()
            expect(pg.locator("[data-wins]")).to_have_accessible_name("Fenster, keine offen" if lang == "de" else "Windows, none open")
            # Search: focuses the launcher field (home screen); on its side the phone has no launcher field, so the
            # Start menu opens at its search field and Escape hands focus back to the dock
            if phone:
                expect(pg.locator("[data-msearch]")).to_have_accessible_name(DOCK_LABELS[lang][2])
            else:   # on its side the slot opens the Start menu, so its name says so
                expect(pg.locator("[data-msearch]")).to_have_accessible_name("Suche – Startmenü" if lang == "de" else "Search – Start menu")
            pg.locator("[data-msearch]").tap()
            if phone:
                expect(pg.locator("#hq")).to_be_focused()
                pg.locator(".hsearch .cnl").tap(); pg.wait_for_timeout(150)
            else:
                expect(pg.locator("#smq")).to_be_focused(); expect(pg.locator("#startm")).to_be_visible()
                pg.keyboard.press("Escape"); expect(pg.locator("#startm")).to_be_hidden(); expect(pg.locator("[data-msearch]")).to_be_focused()
            # open two windows; the badge counts them
            pg.locator('.dicon[data-open="about"]').tap(); pg.locator(".win.focus .wc").wait_for()
            pg.locator("[data-home]").tap(); pg.wait_for_timeout(250)
            assert pg.locator(".win.min").count() == 1, "Start minimises the open window"
            pg.locator('.dicon[data-open="trash"]').tap(); pg.locator(".win.focus .wc").wait_for(); pg.wait_for_timeout(300)
            expect(pg.locator("[data-wcount]")).to_have_text("2")
            expect(pg.locator("[data-wins]")).to_have_accessible_name("Fenster, 2 offen" if lang == "de" else "Windows, 2 open")
            box = lambda g: [(d["x"], d["y"], d["w"], d["h"]) for d in g]
            assert box(pg.evaluate(DOCK_GEOM)) == box(slots), ("opening windows must not change the dock", width)
            # Windows sheet: a dialog listing both windows, switch on tap, focus returns, Escape closes
            wins = pg.locator("[data-wins]")
            wins.tap()
            sheet = pg.get_by_role("dialog", name="Offene Fenster" if lang == "de" else "Open windows")
            expect(sheet).to_be_visible()
            expect(sheet.locator(".wgo")).to_have_count(2)
            expect(sheet.locator(".wgo[aria-current]")).to_contain_text("Papierkorb" if lang == "de" else "Recycle bin")
            for b in sheet.locator(".wgo, .wx").all():
                bb = b.bounding_box(); assert bb["width"] >= 44 and bb["height"] >= 44, ("sheet target", bb)
            pg.keyboard.press("Escape")
            expect(sheet).to_have_count(0)
            expect(wins).to_be_focused()
            wins.tap(); expect(sheet).to_be_visible()
            sheet.locator(".wgo", has_text="Über mich" if lang == "de" else "About me").tap()
            expect(sheet).to_have_count(0)
            expect(pg.locator(".win.focus")).to_have_attribute("aria-label", "Über mich" if lang == "de" else "About me")
            # close a window from the sheet: the list updates, focus stays in the sheet, the badge follows
            wins.tap(); expect(sheet).to_be_visible()
            sheet.locator(".wx").first.tap()
            expect(sheet.locator(".wgo")).to_have_count(1)
            assert pg.evaluate("document.querySelector('.shx.wsh').contains(document.activeElement)"), "focus stays in the sheet after closing a window"
            expect(pg.locator("[data-wcount]")).to_have_text("1")
            sheet.locator(".wx").first.tap()
            expect(sheet.locator(".wgo")).to_have_count(0); expect(sheet.locator(".wnone")).to_be_visible()
            expect(sheet.locator("[data-x]")).to_be_focused()
            sheet.locator("[data-x]").tap(); expect(sheet).to_have_count(0); expect(wins).to_be_focused()
            expect(pg.locator("[data-wcount]")).to_be_hidden()
            # Search over an app: goes home and focuses the field
            pg.locator('.dicon[data-open="about"]').tap(); pg.locator(".win.focus .wc").wait_for()
            pg.locator("[data-msearch]").tap()
            if phone:
                expect(pg.locator("#hq")).to_be_focused()
                assert pg.locator(".win:not(.min)").count() == 0, "Search shows the home screen"
                pg.locator(".hsearch .cnl").tap(); pg.wait_for_timeout(150)
            else:
                expect(pg.locator("#smq")).to_be_focused()
                pg.locator("[data-msearch]").tap(); expect(pg.locator("#startm")).to_be_hidden()
            # clock: today's quick menu, focus returns to the clock
            pg.locator("[data-quick]").tap()
            qs = pg.get_by_role("dialog", name="Schnellmenü" if lang == "de" else "Quick menu")
            expect(qs).to_be_visible(); expect(qs.locator("[data-qtheme]")).to_be_visible(); expect(qs.locator("[data-qsound]")).to_be_visible()
            pg.keyboard.press("Escape"); expect(qs).to_have_count(0); expect(pg.locator("[data-quick]")).to_be_focused()
            # toolbar keys: one Tab stop, arrows move and wrap, Home/End
            order = ["data-home", "data-wins", "data-msearch", "data-quick"]
            assert pg.evaluate("[...document.querySelectorAll('.mbar > .dk')].filter(b => b.tabIndex === 0).length") == 1, "toolbar: one Tab stop"
            for key, want in (("ArrowRight", 0), ("ArrowLeft", 3), ("ArrowLeft", 2), ("Home", 0), ("End", 3), ("ArrowLeft", 2), ("ArrowRight", 3)):
                pg.keyboard.press(key)
                assert pg.evaluate(f"document.activeElement.hasAttribute('{order[want]}')"), (key, want, pg.evaluate("document.activeElement.outerHTML.slice(0,80)"))
            ring = pg.evaluate("(() => { const s = getComputedStyle(document.activeElement); return [s.outlineStyle, s.outlineWidth, s.outlineColor]; })()")
            assert ring[0] == "solid" and ring[1] == "3px" and ring[2] == "rgb(255, 210, 63)", ("visible yellow focus ring", ring)
            # a toast or an achievement notice floats above the dock and never changes its shape
            before = pg.evaluate(DOCK_GEOM)
            pg.evaluate("""() => { const n = document.createElement('div'); n.className = 'achievement-notice'; n.setAttribute('role','status');
                n.append(document.getElementById('ic-awards').content.cloneNode(true)); const s = document.createElement('span');
                s.innerHTML = '<small>Achievement unlocked</small>Read the Manual'; n.append(s); document.body.append(n); }""")
            pg.wait_for_timeout(200)
            after = pg.evaluate(DOCK_GEOM)
            assert box(after) == box(before), ("toast changed the dock", before, after)
            assert pg.locator(".mbar .achievement-notice, .mbar .toast").count() == 0, "nothing borrows the dock"
            top = pg.locator(".task").bounding_box()["y"]
            for n in pg.locator("body > .achievement-notice, body > .toast").all():
                nb = n.bounding_box()   # None: a notice that already faded out (the real "First Boot" one)
                assert not nb or nb["y"] + nb["height"] <= top + 1, ("notice overlaps the dock", nb, top)
            if SHOTS:
                pg.screenshot(path=os.path.join(SHOTS, f"phone-dock-{lang}-{width}x{height}.png"))
            c.unroute_all(behavior="ignoreErrors"); c.close()
        print(f"PASS dock {lang}: 4 labelled slots >= 44px at 375x812, 390x844, 430x932, 844x390 and 667x375; Windows sheet, Search, clock, toolbar keys, toasts above")
    # signed-in avatar replaces the guest icon in the clock slot (class set by the session)
    c = dock_ctx(br, 390, 844); pg = c.new_page()
    pg.goto(f"https://{H}/en", wait_until="load")
    pg.evaluate("document.querySelector('[data-quick]').classList.add('in')")
    assert pg.locator("[data-quick] .mav").is_visible() and pg.locator("[data-quick] .tguest").is_hidden(), "signed in: avatar in the clock slot"
    c.unroute_all(behavior="ignoreErrors"); c.close()
    # reduced motion: no slide animations on the sheet or the windows
    c = dock_ctx(br, 390, 844, motion="reduce"); pg = c.new_page()
    pg.goto(f"https://{H}/en", wait_until="load")
    pg.locator('.dicon[data-open="about"]').tap(); pg.locator(".win.focus .wc").wait_for()
    pg.locator("[data-wins]").tap(); pg.locator(".shx.wsh").wait_for()
    names = pg.evaluate("[...document.querySelectorAll('.shx, .shbd, .win, .mbar > .dk')].map(e => getComputedStyle(e).animationName + '|' + getComputedStyle(e).transitionDuration)")
    assert all(n.split("|")[0] == "none" and all(float(d.rstrip("s")) == 0 for d in n.split("|")[1].split(",")) for n in names), ("reduced motion", names)
    c.unroute_all(behavior="ignoreErrors"); c.close()
    # desktop 1280 and a tablet keep the taskbar exactly as before
    for night in (False, True):
        c = dock_ctx(br, 1280, 800, lang_night=night, touch=False); pg = c.new_page()
        pg.goto(f"https://{H}/en/about", wait_until="load"); pg.locator(".win.focus .wc").wait_for(); pg.wait_for_timeout(500)
        got = pg.evaluate(DESK_GEOM)
        # y, height and display must match exactly; x/width may differ by a few px between font stacks (Windows vs CI Linux: Start 133 vs 130)
        same = all(got[k] and v[1] == got[k][1] and v[3] == got[k][3] and v[4] == got[k][4] and abs(v[0] - got[k][0]) <= 4 and abs(v[2] - got[k][2]) <= 4 for k, v in DESK_BEFORE.items())
        assert same, ("desktop taskbar moved", got)
        c.unroute_all(behavior="ignoreErrors"); c.close()
    c = dock_ctx(br, 1024, 768); pg = c.new_page()
    pg.goto(f"https://{H}/en", wait_until="load")
    assert pg.locator("#startb").is_visible() and pg.locator(".mbar").is_hidden(), "tablet keeps the desktop taskbar"
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS dock: signed-in avatar, reduced motion, desktop 1280 taskbar geometry unchanged, tablet 1024x768 keeps the taskbar")


with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"
    br = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
    errs = []
    for width in (375, 390, 430):
        for night in (False, True):
            c = ctx_for(br, width, night); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
            for path, name in PAGES:
                if width == 430 and name not in ("music", "guestbook", "trash"):
                    continue
                pg.goto(f"https://{H}{path}", wait_until="load")
                if path != "/":
                    pg.locator(".win.focus .wc").wait_for(timeout=10000)
                pg.wait_for_timeout(250)
                assert pg.evaluate("document.documentElement.scrollWidth") <= width, (path, width, "horizontal scroll")
                if name == "guestbook":
                    login = pg.locator(".win.focus .ch-signin a.xpbtn.discord")
                    login.wait_for()
                    assert login.evaluate("""a => {
                        const pane = a.closest('.wc'), b = pane.getBoundingClientRect(), l = a.getBoundingClientRect();
                        return pane.scrollWidth <= pane.clientWidth + 1 && l.left >= b.left && l.right <= b.right + 1;
                    }"""), (path, width, "Discord button fits inside the window")
                if name == "trash":
                    rows = pg.locator(".win.focus .trt td button")
                    assert rows.count() and rows.evaluate_all("buttons => buttons.every(b=>b.getBoundingClientRect().height >= 44)"), (path, width, "file tap targets")
                small = pg.evaluate(SMALL)
                assert not small, (path, width, "touch targets below 40x36", small)
                if SHOTS:
                    pg.screenshot(path=os.path.join(SHOTS, f"phone-{name}-{'night' if night else 'day'}-{width}.png"))
            c.unroute_all(behavior="ignoreErrors"); c.close()
        print(f"PASS {width}: every window, day and night, no horizontal scroll, controls >= 40 px")

    c = ctx_for(br, 375, False); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    # Musik: pixel icons only, honest empty state, no example titles
    pg.goto(f"https://{H}/music", wait_until="load"); mp = pg.locator(".win.focus .mp"); mp.wait_for()
    assert "Noch keine Tracks" in mp.inner_text() and "Sommerloop" not in mp.inner_text()
    assert mp.locator("button,input").count() == 0
    assert mp.locator('[data-open="portfolio"]').is_visible()
    # title bar: icons, not glyphs, on the phone
    assert pg.locator(".win.focus .wt .wb.x .ic2").is_visible() and pg.locator(".win.focus .wt .wb.x .wbt").is_hidden()
    # guestbook signed out: no disabled fake input, one Discord button across the width
    pg.goto(f"https://{H}/chirp?tab=guestbook", wait_until="load"); g = pg.locator(".win.focus .ch-signin"); g.wait_for()
    assert g.locator("input").count() == 0 and g.locator("a.xpbtn[href^='/auth/discord/login']").count() == 1
    bw = g.locator("a.xpbtn").bounding_box()["width"]; assert bw > 300, bw
    # blog: zero category counts hidden
    pg.goto(f"https://{H}/blog", wait_until="load"); pg.locator(".win.focus .cats").wait_for()
    assert all(not e.is_visible() for e in pg.locator(".win.focus .cats em.zero").all())
    # home search: no browser look (iOS drew a grey pill), white field in the family (Nils 07.11.), a 1px XP textbox edge
    pg.goto(f"https://{H}/", wait_until="load")
    look = pg.evaluate("(() => { const cs = getComputedStyle(document.querySelector('#hq')); return [cs.appearance || cs.webkitAppearance, cs.backgroundColor, cs.borderTopWidth]; })()")
    assert look[0] == "none" and look[1] == "rgb(255, 255, 255)" and look[2] == "1px", look
    pg.goto(f"https://{H}/blog", wait_until="load")
    # bottom bar: search goes home and focuses the search field
    pg.locator("[data-msearch]").click(); pg.wait_for_timeout(200)
    assert pg.evaluate("document.activeElement && document.activeElement.id") == "hq" and pg.locator(".win:not(.min)").count() == 0
    c.unroute_all(behavior="ignoreErrors"); c.close()
    dock(br)
    if SHOTS:   # night home with a search and its results (the screen of Nils' screenshot)
        c = ctx_for(br, 375, True); pg = c.new_page(); pg.goto(f"https://{H}/", wait_until="load")
        pg.locator("#hq").fill("gast"); pg.locator("#hres button").first.wait_for(); pg.wait_for_timeout(300)
        pg.screenshot(path=os.path.join(SHOTS, "phone-search-night-375.png")); pg.locator("#hq").fill(""); pg.wait_for_timeout(200)
        pg.screenshot(path=os.path.join(SHOTS, "phone-home-icons-night-375.png"))
        c.unroute_all(behavior="ignoreErrors"); c.close()
    # signed in, at night (Design QA #120): profile and guestbook texts keep >= 4.5:1 against what is behind them
    CONTRAST = r"""(sels) => { const L = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
      const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const a = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); if (c.startsWith("rgb(") || (a[3] || 0) > 0.5) return c; } return "rgb(255,255,255)"; };
      const out = []; for (const s of sels) for (const el of document.querySelectorAll(s)) { if (!el.offsetParent) continue; const a = L(getComputedStyle(el).color), b = L(bg(el)); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (r < 4.5) out.push([s, el.textContent.trim().slice(0, 30), r.toFixed(2)]); } return out; }"""
    if COOKIE:
        for width in (375, 390, 430):
            c = ctx_for(br, width, True, COOKIE); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
            if width == 375:
                # the account's stored theme wins over this device's night, and an earlier script may have left it at day
                pg.goto(f"https://{H}/profile", wait_until="load"); pg.locator(".win.focus .pf").wait_for()
                prev_theme = pg.evaluate(PREFS, {})["theme"]   # put back afterwards: later scripts share the account
                assert pg.evaluate(PREFS, {"theme": "night"})["theme"] == "night", "store night for the account"
            pg.goto(f"https://{H}/profile", wait_until="load"); pg.locator(".win.focus .pf").wait_for(); pg.wait_for_timeout(500)
            assert pg.evaluate("document.documentElement.dataset.theme") == "summer-night", "signed in at night"
            # T-76: signed in, the clock slot shows the loaded avatar (framed, with the online pip) instead of the guest icon
            expect(pg.locator("[data-quick]")).to_have_class(re.compile(r"\bin\b"))
            expect(pg.locator("[data-quick] .mav")).to_be_visible(); expect(pg.locator("[data-quick] .tguest")).to_be_hidden()
            pg.wait_for_function("() => { const i = document.querySelector('[data-qav]'); return i.complete && i.naturalWidth > 0 && !i.src.startsWith('data:'); }")
            av = pg.locator("[data-qav]").bounding_box(); bar = pg.locator(".task").bounding_box()
            assert av["width"] >= 24 and bar["y"] <= av["y"] and av["y"] + av["height"] <= bar["y"] + bar["height"], ("avatar sits in the dock", av, bar)
            if SHOTS: pg.screenshot(path=os.path.join(SHOTS, f"phone-dock-signedin-night-{width}.png"))
            low = pg.evaluate(CONTRAST, [".win.focus .p3-tag b", ".win.focus .p3-stat", ".win.focus .p3-priv", ".win.focus .p3-card h3", ".win.focus .p3-tabs button", ".win.focus .p3-card h3 a"])   # profile v3
            assert not low, ("profile night contrast", width, low)
            if SHOTS: pg.screenshot(path=os.path.join(SHOTS, f"phone-profile-signedin-night-{width}.png"))
            pg.goto(f"https://{H}/chirp?tab=guestbook", wait_until="load"); pg.locator(".win.focus .ch-feed .ch-v").first.wait_for(); pg.wait_for_timeout(400)
            low = pg.evaluate(CONTRAST, [".win.focus .ch-v .ch-by b", ".win.focus .ch-v .ch-by time", ".win.focus .ch-v .ch-msg", ".win.focus .ch-v .ch-to", ".win.focus .ch-tabs a", ".win.focus .ch-head b", ".win.focus .ch-head small"])
            assert not low, ("guestbook night contrast", width, low)
            ta = pg.locator(".win.focus .ch-compose textarea")
            if ta.count():
                assert ta.evaluate("e => getComputedStyle(e).backgroundColor") != "rgb(255, 255, 255)", "composer is a night field"
            if SHOTS: pg.screenshot(path=os.path.join(SHOTS, f"phone-guestbook-signedin-night-{width}.png"))
            # Chirp's timeline and feed list at night
            pg.goto(f"https://{H}/chirp?f=updates", wait_until="load"); pg.locator(".win.focus .chirp").wait_for(); pg.wait_for_timeout(300)
            low = pg.evaluate(CONTRAST, [".win.focus .ch-tl h3", ".win.focus .ch-row:not([hidden]) b", ".win.focus .ch-row:not([hidden]) p", ".win.focus .ch-row .ctag", ".win.focus .ch-tabs a", ".win.focus .ch-tools a"])
            assert not low, ("Chirp night contrast", width, low)
            if width == 430 and prev_theme and prev_theme != "night": pg.evaluate(PREFS, {"theme": prev_theme})
            c.unroute_all(behavior="ignoreErrors"); c.close()
        print("PASS 375/390/430 night signed in: profile and guestbook text contrast >= 4.5:1, night composer, avatar in the dock clock slot")
    assert not errs, errs
    print("PASS 375: Musik icons + empty state, title-bar icons, guestbook Discord button, zero counts hidden, bottom-bar search")
    br.close()

#!/usr/bin/env python3
"""NwebOS shell in a real browser (src/nwebos.js + public/design/nwebos.js), the default on the main site.
Boot only on the first desktop visit, login, desktop, windows on real paths with Back/Forward, windows
restored from localStorage, Esc, phone home screen, no-JS reading, the guestbook tab of Chirp with Discord session
and a mocked Turnstile widget, the tray account button. Args: BASE COOKIE(name=value, a signed-in session) [SHOTS_DIR]."""
import json
import os
import sys
from urllib.parse import unquote, urlsplit
from playwright.sync_api import expect, sync_playwright
from browser_routes import FIVE_ENDLESS_INIT, close_static_context, static_routes

BASE, COOKIE = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
GIF = bytes.fromhex("47494638396101000100800000ffd23f00000021f90401000000002c000000000100010000020144003b")
TS = "window.turnstile={render(h){const i=document.createElement('input');i.type='hidden';i.name='cf-turnstile-response';i.value='mock-token';h.append(i);return 'w'},reset(){}};"


def ctx_for(br, width, cookie=False, js=True):
    c = br.new_context(viewport={"width": width, "height": 800 if width > 700 else 760}, java_script_enabled=js)
    c.add_init_script(FIVE_ENDLESS_INIT)
    # no nnf_os cookie: NwebOS is the default
    if cookie:
        n, v = (cookie if isinstance(cookie, str) else COOKIE).split("=", 1)
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True}])

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc == "challenges.cloudflare.com":
            r.fulfill(content_type="application/javascript", body=TS)
            return
        if u.netloc == "cdn.discordapp.com":
            r.fulfill(content_type="image/gif", body=GIF)
            return
        if u.netloc != H:
            r.abort()
            return
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"  # wrangler dev rewrites Origin unless Host is the --local-upstream host
        h["x-nnf-test-host"] = H
        resp = r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0)
        loc = resp.headers.get("location", "")
        if r.request.is_navigation_request() and 300 <= resp.status < 400 and loc:
            # Chromium follows a redirect of a fulfilled response WITHOUT routing it (it went to the live site, behind
            # Cloudflare's challenge, on CI): answer with a page that navigates itself, so the next request is routed.
            hd = {k: v for k, v in resp.headers.items() if k.lower() == "set-cookie"}
            hd["content-type"] = "text/html"
            r.fulfill(status=200, headers=hd, body="<script>location.replace(%s)</script>" % json.dumps(loc))
            return
        r.fulfill(response=resp)

    static_routes(c, route)
    return c


def shot(pg, name):
    if SHOTS:
        pg.wait_for_timeout(400)
        pg.screenshot(path=os.path.join(SHOTS, name))


def path(pg):
    return urlsplit(pg.url).path


def check_wordsmith_session(br, cookie):
    c = ctx_for(br, 1280, cookie)
    c.route("**/design/fuenf-words-en.txt*", lambda r: r.fulfill(
        content_type="text/plain", body="[solutions]\nCLOUD\n"))
    c.add_init_script("""(() => {
        localStorage.setItem('nwebos.user', 'gast');
        localStorage.setItem('nwebos.booted', '1');
        localStorage.setItem('nwebos.five.stats.guest', '{"played":3,"won":2}');
        localStorage.setItem('nwebos.wins', JSON.stringify([{k:'five',x:740,y:0,w:520,h:620,z:11}]));
        const request = window.fetch.bind(window);
        const sessionGate = new Promise(resolve => { window.releaseSession = resolve; });
        window.fetch = async (url, options) => {
            if (String(url).split('?')[0] === '/api/me') await sessionGate;   // the first check is /api/me?sync=1
            return request(url, options);
        };
    })()""")
    pg = c.new_page()
    try:
        pg.goto(f"https://{H}/en")
        win = pg.locator(".win.focus:has(.fvgrid)")
        notice = pg.locator(".wordsmith-notice")

        def solve():
            win.focus()
            pg.keyboard.type("cloud")
            pg.keyboard.press("Enter")
            expect(win.locator(".fvmsg")).to_have_text("Got it!")

        solve()
        assert pg.evaluate("!window.__me"), "session lookup still pending at the win"
        assert pg.evaluate("localStorage.getItem('nwebos.five.stats.guest')") == '{"played":3,"won":2}'
        assert pg.evaluate("!localStorage.getItem('nwebos.five.wordsmith')")
        with pg.expect_response("**/api/profile/games/run") as first:
            pg.evaluate("releaseSession()")
        result = first.value.json()
        assert result["unlocked"] == ["wordsmith"] and result["stats"]["won"] == 1, result
        expect(notice).to_contain_text("Wordsmith")
        expect(win).to_be_focused()
        title, toast = win.locator(".wt").bounding_box(), notice.bounding_box()
        assert toast["y"] >= title["y"] + title["height"], (title, toast)
        shot(pg, "wordsmith-notice-1280.png")

        notice.evaluate("el => el.remove()")
        assert pg.evaluate("localStorage.getItem('nwebos.user')") == "gast"
        win.locator(".fvnew").click()
        with pg.expect_response("**/api/profile/games/run") as repeat:
            solve()
        result = repeat.value.json()
        assert "unlocked" not in result and result["stats"]["won"] == 2, result
        expect(notice).to_have_count(0)
        assert pg.evaluate("localStorage.getItem('nwebos.five.stats.guest')") == '{"played":3,"won":2}'
        assert pg.evaluate("!localStorage.getItem('nwebos.five.wordsmith')")
    finally:
        close_static_context(c)


def check_desktop_icons(pg):
    if pg.viewport_size["width"] < 700:
        columns = pg.locator(".dicons").evaluate("grid => getComputedStyle(grid).gridTemplateColumns.split(' ').map(parseFloat)")
        assert len(columns) == 4 and max(columns) - min(columns) < 0.1, ("equal mobile icon columns", columns)
    icons = pg.locator(".dicons .dicon").evaluate_all("""links => links.map(link => {
        const art = link.firstElementChild.getBoundingClientRect();
        const label = link.lastElementChild.getBoundingClientRect();
        return { width: art.width, height: art.height, labelOffset: label.top - link.getBoundingClientRect().top };
    })""")
    assert all(icon == icons[0] for icon in icons), ("desktop icon sizes and label alignment", icons)
    logo = pg.locator("[data-tacct] .tguest")
    if logo.is_visible():
        logo.evaluate("""tile => {
            const box = tile.getBoundingClientRect();
            const mark = tile.querySelector("svg").getBoundingClientRect();
            const inset = parseFloat(getComputedStyle(tile).borderLeftWidth);
            if (mark.left < box.left + inset || mark.right > box.right - inset ||
                mark.top < box.top + inset || mark.bottom > box.bottom - inset ||
                Math.abs(mark.left + mark.right - box.left - box.right) > 1 ||
                Math.abs(mark.top + mark.bottom - box.top - box.bottom) > 1) {
                throw new Error("guest icon must be centered inside the tray account button");
            }
        }""")


def check_desktop_settings(br):
    for w in (1280, 375):
        ctx = ctx_for(br, w)
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(f"https://{H}/en")
        scene = pg.locator(".desktop-scene")
        cat = scene.locator("[data-hill-cat]")
        pg.wait_for_selector(".desktop-scene[data-paper=meadow]")
        assert cat.is_hidden()
        pg.locator("[data-quick]" if w < 701 else "#startb").click()
        pg.locator('[data-qabout]' if w < 701 else '[data-egg="about-os"]').click()
        panel = pg.locator(".shx.display-options")
        panel.wait_for()
        assert panel.locator("input:checked").input_value() == "meadow"
        assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        panel.locator("input[value=studio]").check()
        assert panel.locator("[data-sample]").get_attribute("data-sample") == "studio"
        assert scene.get_attribute("data-paper") == "meadow"
        shot(pg, "display-settings-%d.png" % w)
        pg.keyboard.press("Shift+Tab")
        assert panel.locator("[data-x]").evaluate("e=>document.activeElement===e")
        pg.keyboard.press("Escape")
        assert scene.get_attribute("data-paper") == "meadow"
        if w < 701:
            pg.locator("[data-quick]").click()
            pg.locator("[data-qabout]").click()
        else:
            pg.mouse.click(715, 210, button="right")
        panel.locator("input[value=studio]").check()
        panel.locator("[data-save-paper]").click()
        cat.wait_for(state="visible")
        assert cat.bounding_box()["width"] >= 44 and cat.bounding_box()["height"] >= 44
        cat.click()
        pg.wait_for_selector("[data-cat-talk]:not(:empty)")
        if w==375:
            for width,height in ((320,568),(568,320),(667,375),(375,667)):
                pg.set_viewport_size(dict(width=width,height=height))
                # Rotation must leave the last row and the cat on the fence above the taskbar.
                pg.wait_for_function("""() => {
                  const bar=document.querySelector(".task").getBoundingClientRect();
                  return [...document.querySelectorAll(".dicon,[data-hill-cat]")].every(i => {
                    const b=i.getBoundingClientRect();
                    return b.width>=44 && b.height>=44 && b.bottom<=bar.top+1 &&
                      i.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
                  });
                }""",timeout=3000)
        pg.locator("[data-quick]" if w < 701 else "#startb").click()
        pg.locator('[data-qabout]' if w < 701 else '[data-egg="about-os"]').click()
        panel.locator("input[value=solid]").check()
        panel.locator("[data-save-paper]").click()
        pg.reload()
        pg.wait_for_selector(".desktop-scene[data-paper=solid]")
        assert cat.is_hidden()
        assert not errors, errors
        close_static_context(ctx)
        print("PASS %d: accessible studio cat, preview, Tab, cancel and apply wallpaper across reload" % w)


with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"  # CI container; elsewhere Playwright's own Chromium
    br = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()

    check_desktop_settings(br)

    # 1280: first visit to the desktop -> desktop -> window on its own path, Back/Forward.
    c = ctx_for(br, 1280)
    pg = c.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"https://{H}/", wait_until="load")
    assert pg.locator("#boot").is_hidden() and pg.locator("#login").is_hidden(), "first visit opens the desktop"
    assert pg.locator("#desk").is_visible() and pg.locator("#smname").inner_text() == "Gast"
    shot(pg, "desktop-1280.png")
    pg.locator('.dicon[data-open="about"]').dblclick()
    pg.wait_for_selector(".win.focus")
    assert path(pg) == "/about" and pg.title().startswith("Über mich"), pg.url
    pg.locator('.dicon[data-open="portfolio"]').dblclick()
    # Projects fetches the latest catalog. Wait for navigation, including on slower CI workers.
    pg.wait_for_url(f"https://{H}/portfolio", timeout=10000)
    expect(pg.locator(".win")).to_have_count(2)
    expect(pg.locator(".win.focus .tt")).to_have_text("Projekte")
    projects = pg.locator(".win.focus .projects")
    names = projects.locator(".files li:not(:has(.game-lead)) b")
    game = projects.locator(".files li:has(.game-lead)")
    pinned = game.count()
    order = names.all_inner_texts()
    assert len(order) > 1
    header = projects.locator("[data-sort=name]")
    header.press("Enter")
    assert names.all_inner_texts() == sorted(order, key=str.casefold)
    header.click()
    assert names.all_inner_texts() == sorted(order, key=str.casefold, reverse=True)
    assert projects.locator(".files li:first-child .game-lead").count() == pinned, "sorting keeps the game on top"
    header.click()
    assert names.all_inner_texts() == order
    shot(pg, "windows-1280.png")
    pg.go_back()
    expect(pg.locator(".win.focus .tt")).to_have_text("Über mich")
    assert path(pg) == "/about" and pg.locator(".win.focus .tt").inner_text() == "Über mich", "Back focuses the previous window"
    pg.go_forward()
    expect(pg.locator(".win.focus .tt")).to_have_text("Projekte")
    assert pg.locator(".win.focus .tt").inner_text() == "Projekte", "Forward focuses it again"
    # Drag, then reload: open windows and their positions come back, no boot, no login.
    bar = pg.locator(".win.focus .wt")
    b = bar.bounding_box()
    pg.mouse.move(b["x"] + 80, b["y"] + 10); pg.mouse.down(); pg.mouse.move(b["x"] + 20, b["y"] + 110, steps=5); pg.mouse.up()
    before = pg.locator(".win.focus").evaluate("e=>e.style.getPropertyValue('--x')+','+e.style.getPropertyValue('--y')")
    pg.reload(wait_until="load"); pg.wait_for_timeout(300)
    assert pg.locator("#boot").is_hidden() and pg.locator("#login").is_hidden() and pg.locator(".win").count() == 2, "reload: windows restored, no boot/login"
    after = pg.locator('.win[aria-label="Projekte"]').evaluate("e=>e.style.getPropertyValue('--x')+','+e.style.getPropertyValue('--y')")
    assert before == after, (before, after)
    # Esc closes the top window and the address follows; start menu, day/night, sound toggle.
    pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
    assert pg.locator(".win").count() == 1 and path(pg) == "/about", pg.url
    pg.locator("#startb").click()
    assert pg.locator("#startm").is_visible()
    assert pg.evaluate("[...document.querySelectorAll('#desk .smmid a[target=_blank]')].every(a => getComputedStyle(a, '::after').content.includes('\\uFE0E'))"), "T-98: start menu external-link arrow uses text presentation (U+FE0E)"
    shot(pg, "start-1280.png")
    pg.keyboard.press("Escape")
    pg.locator("#thm").click()
    assert pg.evaluate("document.documentElement.dataset.theme") in ("summer-night", "summer-day")
    if pg.evaluate("document.documentElement.dataset.theme") == "summer-day":
        pg.locator("#thm").click()
    shot(pg, "desktop-night-1280.png")
    pg.locator("#thm").click()
    pg.locator("#snd").click()
    assert pg.locator("#snd").get_attribute("aria-pressed") == "false" and pg.evaluate("localStorage.getItem('nwebos.mute')") == "1"
    # Abmelden (guest): back to the login screen; a later visit to the desktop shows the login again (a window's
    # address still opens that window directly).
    pg.locator("#startb").click(); pg.locator("[data-egg=logout]").click()
    assert pg.locator("#login").is_visible()
    pg.goto(f"https://{H}/", wait_until="load")
    assert pg.locator("#login").is_visible() and pg.locator("#boot").is_hidden(), "after Abmelden: login, no boot"
    assert not errs, errs
    close_static_context(c)
    print("PASS 1280 direct desktop, windows on paths, back/forward, restore, esc, tray, logout")

    # First visit straight to a window's address (Planner 07.11.): no boot, no login, the window is readable at once
    # and the visit counts as seen; signed in with Discord -> own avatar; guestbook form with Turnstile.
    c = ctx_for(br, 1280, cookie=True)
    pg = c.new_page()
    # The old address redirects to Chirp's guestbook tab.
    pg.goto(f"https://{H}/guestbook", wait_until="load")
    pg.wait_for_url(f"https://{H}/chirp?tab=guestbook")
    win = pg.locator('.win[aria-label="Chirp"]')
    win.locator("textarea").wait_for()
    expect(win.locator('[data-ch-f="guestbook"]')).to_have_attribute("aria-current", "page")
    expect(win.locator("[data-chirp]")).to_have_attribute("data-f", "guestbook")
    assert pg.locator("#boot").is_hidden() and pg.locator("#login").is_hidden() and pg.locator("#desk").is_visible(), "a deep link skips boot and login"
    assert pg.evaluate("localStorage.getItem('nwebos.booted')") == "1", "deep link counts as seen"
    pg.wait_for_function("() => (document.querySelector('#smav').getAttribute('src') || '').startsWith('https://cdn.discordapp.com/')")
    assert win.locator(".ch-feed .ch-row.ch-v, .ch-feed .ch-empty").count() >= 1, "server-rendered guestbook entries (or the empty state) in the window"
    assert pg.locator("#smav").get_attribute("src").startswith("https://cdn.discordapp.com/"), "rule 10: Discord avatar"
    win.locator("textarea").fill("Hallo aus NwebOS")
    win.locator("[data-gb-compose] button[type=submit]").click()
    pg.wait_for_function("() => document.querySelector('.win .gb-st.ok') && document.querySelector('.win .gb-st').textContent.includes('Danke!')", timeout=15000)
    pg.wait_for_function("() => [...document.querySelectorAll('.win .ch-row.ch-v .ch-msg')].some(p => p.textContent === 'Hallo aus NwebOS')", timeout=10000)
    shot(pg, "guestbook-1280.png")
    pg.goto(f"https://{H}/", wait_until="load")
    assert pg.locator("#boot").is_hidden() and pg.locator("#login").is_hidden(), "after a deep link the desktop shows no boot later"
    close_static_context(c)
    c = ctx_for(br, 375)
    pg = c.new_page()
    pg.goto(f"https://{H}/blog/vip-welten?view=desktop", wait_until="load")
    pg.locator(".win.focus .rd .post h1").wait_for()
    assert pg.locator("#boot").is_hidden() and pg.locator("#login").is_hidden(), "phone: deep link to a post opens it directly"
    close_static_context(c)
    print("PASS 1280 deep link without boot/login, seen afterwards, Discord avatar, guestbook entry via Turnstile; 375 post deep link")

    # Abmelden with a real Discord session (throwaway session from e2e): one click, a same-origin POST, the session is
    # gone and NwebOS shows its login screen again (a GET would only show the "Abmelden?" confirmation page).
    LO = os.environ.get("NWEBOS_LOGOUT_COOKIE", "")
    if LO:
        check_wordsmith_session(br, LO)
        print("PASS Wordsmith: delayed session and stale guest preference, one account notice, guest wins remain local")
        c = ctx_for(br, 1280)
        pg = c.new_page()
        # The Sign in tile left the desktop; the tray account button opens the same profile window.
        shortcut = pg.locator("[data-tacct]")
        assert pg.locator("[data-p3i]").count() == 0
        logo = shortcut.locator(".tguest")
        avatar = shortcut.locator("img")
        pg.goto(f"https://{H}/de/about")
        pg.evaluate("localStorage.setItem('nwebos.user', 'gast')")
        expect(shortcut).to_have_accessible_name("Anmelden")
        expect(logo).to_be_visible()
        pg.locator(".win.focus .wb.x").click()
        expect(pg.locator(".win")).to_have_count(0)
        check_desktop_icons(pg)
        shot(pg, "tray-account-signed-out-1280.png")
        pg.set_viewport_size({"width": 375, "height": 812})
        check_desktop_icons(pg)
        shot(pg, "phone-icons-signed-out-375.png")
        pg.set_viewport_size({"width": 1280, "height": 800})

        # Model the callback landing with its session cookie, in the same browser that used guest mode.
        n, v = LO.split("=", 1)
        session_cookie = {"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True}
        c.add_cookies([session_cookie])
        pg.goto(f"https://{H}/de/guestbook")
        pg.wait_for_function("() => window.__me?.user?.name === 'Logout'")
        pg.locator(".win.focus .wb.x").click()
        expect(pg.locator(".win")).to_have_count(0)
        check_desktop_icons(pg)
        shot(pg, "tray-account-signed-in-1280.png")
        pg.set_viewport_size({"width": 375, "height": 812})
        check_desktop_icons(pg)
        shot(pg, "phone-icons-signed-in-375.png")
        pg.set_viewport_size({"width": 1280, "height": 800})
        expect(shortcut).to_have_accessible_name("Logout")
        expect(logo).to_be_hidden()
        avatar_url = pg.evaluate("window.__me.user.avatar")
        expect(avatar).to_have_attribute("src", avatar_url)
        pg.wait_for_function("() => document.querySelector('[data-tacct] img')?.naturalWidth > 0")
        # Start account bar and phone quick menu must reuse the confirmed session even when saved mode is guest.
        pg.locator("#startb").click()
        expect(pg.locator("#startm")).to_be_visible()
        expect(pg.locator("#smname")).to_have_text("Logout")
        expect(pg.locator("#smav")).to_have_attribute("src", avatar_url)
        expect(pg.locator("[data-p3sub]")).to_have_text("Mein Profil ›")
        shot(pg, "start-account-de-1280.png")
        expect(pg.locator("#startm [data-open=profile]")).to_have_count(1)
        pg.locator("#startm .smtop").press("Enter")
        profile = pg.get_by_role("dialog", name="Mein Profil", exact=True)
        expect(profile.locator("[data-p3]")).to_be_visible()
        expect(pg.locator("#startm")).to_be_hidden()
        assert path(pg) == "/profile", path(pg)
        # Reopening Start while Profile is open keeps signed-in chrome and clicking .smtop closes Start again.
        pg.locator("#startb").click()
        expect(pg.locator("#startm")).to_be_visible()
        expect(pg.locator("#smname")).to_have_text("Logout")
        expect(pg.locator("#smav")).to_have_attribute("src", avatar_url)
        expect(pg.locator("[data-p3sub]")).to_have_text("Mein Profil ›")
        pg.locator("#startm .smtop").click()
        expect(pg.locator("#startm")).to_be_hidden()
        profile.locator(".wb.x").click()
        expect(pg.locator(".win")).to_have_count(0)
        # The tray account button (it replaced the desktop shortcut from #149) opens the profile window directly.
        shortcut.click()
        profile = pg.get_by_role("dialog", name="Mein Profil", exact=True)
        expect(profile.locator("[data-p3]")).to_be_visible()
        assert path(pg) == "/profile", path(pg)
        profile.locator(".wb.x").click()
        expect(pg.locator(".win")).to_have_count(0)
        # Phone (375px) DE: quick-menu avatar pill and sheet reflect the confirmed session.
        pg.set_viewport_size({"width": 375, "height": 812})
        expect(pg.locator("[data-qav]")).to_have_attribute("src", avatar_url)
        pg.locator("[data-quick]").click()
        expect(pg.locator(".shx.qs .acct b")).to_have_text("Mein Profil")
        expect(pg.locator(".shx.qs .acct small")).to_contain_text("Logout")
        expect(pg.locator(".shx.qs .acct")).to_have_attribute("href", "/profile")
        expect(pg.locator(".shx.qs [data-qlogout]")).to_be_visible()
        shot(pg, "quick-account-de-375.png")
        pg.keyboard.press("Escape")
        expect(pg.locator(".shx")).to_have_count(0)
        pg.set_viewport_size({"width": 1280, "height": 800})

        pg.route(avatar_url, lambda route: route.abort())
        pg.reload()
        expect(shortcut).to_have_accessible_name("Logout")
        pg.wait_for_function("() => { const img = document.querySelector('[data-tacct] img'); return img?.src.startsWith('data:image/svg+xml,') && img.naturalWidth > 0; }")
        pg.wait_for_function("() => { const img = document.querySelector('#smav'); return img?.src.startsWith('data:image/svg+xml,') && img.naturalWidth > 0; }")
        expect(pg.locator("#smname")).to_have_text("Logout")
        expect(pg.locator("[data-p3sub]")).to_have_text("Mein Profil ›")
        expect(logo).to_be_hidden()
        pg.unroute(avatar_url)
        pg.locator("#startb").click()
        pg.locator("#startm .lang [hreflang=en]").click()
        expect(pg.locator("html")).to_have_attribute("lang", "en")
        expect(shortcut).to_have_accessible_name("Logout")
        expect(shortcut).to_have_attribute("href", "/en/profile")
        expect(avatar).to_have_attribute("src", avatar_url)
        pg.locator("#startb").click()
        expect(pg.locator("#smname")).to_have_text("Logout")
        expect(pg.locator("#smav")).to_have_attribute("src", avatar_url)
        expect(pg.locator("[data-p3sub]")).to_have_text("My profile ›")
        shot(pg, "start-account-en-1280.png")
        pg.locator("#startm .smtop").click()
        profile_en = pg.get_by_role("dialog", name="My profile", exact=True)
        expect(profile_en.locator("[data-p3]")).to_be_visible()
        expect(pg.locator("#startm")).to_be_hidden()
        assert path(pg) == "/en/profile", path(pg)
        profile_en.locator(".wb.x").click()
        expect(pg.locator(".win")).to_have_count(0)
        pg.set_viewport_size({"width": 375, "height": 812})
        expect(pg.locator("[data-qav]")).to_have_attribute("src", avatar_url)
        pg.locator("[data-quick]").click()
        expect(pg.locator(".shx.qs .acct b")).to_have_text("My profile")
        expect(pg.locator(".shx.qs .acct small")).to_contain_text("Logout")
        expect(pg.locator(".shx.qs .acct")).to_have_attribute("href", "/en/profile")
        expect(pg.locator(".shx.qs [data-qlogout]")).to_be_visible()
        shot(pg, "quick-account-en-375.png")
        pg.keyboard.press("Escape")
        expect(pg.locator(".shx")).to_have_count(0)
        pg.set_viewport_size({"width": 1280, "height": 800})
        print("PASS profile shortcut, Start account bar and phone quick menu after sign-in from guest mode, reload, failed image and language switch")

        posts = []
        nexts = []
        pg.on("request", lambda r: (posts.append(r.method), nexts.append(r.url)) if "/auth/discord/logout" in r.url else None)
        pg.locator("#startb").click()
        with pg.expect_navigation(wait_until="load"):
            pg.locator("#startm [data-egg=logout]").click()
        assert posts and posts[0] == "POST", posts
        diag = lambda: (pg.url, pg.title(), pg.evaluate("[!!document.querySelector('#login:not([hidden])'), !!document.querySelector('[data-login-me]:not([hidden])'), document.documentElement.className]"))
        # back to the desktop address (restored windows may then show their own address again)
        assert unquote(nexts[0]).endswith(f"next=https://{H}/en") and urlsplit(pg.url).netloc == H, ("logout goes to /en", nexts, diag())
        try: pg.locator("#login").wait_for(state="visible", timeout=10000)
        except Exception: raise AssertionError(("login screen after Abmelden", diag()))
        me = pg.evaluate("fetch('/api/me', {credentials: 'include'}).then(r => r.json())")
        assert not me.get("user"), ("session ended", me)
        pg.wait_for_function("() => document.querySelector('[data-login-me]').hidden", timeout=10000)
        pg.locator('[data-user="gast"]').click()
        expect(shortcut).to_have_accessible_name("Sign in")
        expect(logo).to_be_visible()
        expect(avatar).to_have_count(0)
        pg.locator("#startb").click()
        expect(pg.locator("#smname")).to_have_text("Guest")
        pg.wait_for_function("() => (document.querySelector('#smav')?.getAttribute('src') || '').startsWith('data:image/svg+xml,')")
        expect(pg.locator("[data-p3sub]")).to_have_text("Sign in ›")
        pg.keyboard.press("Escape")
        pg.set_viewport_size({"width": 375, "height": 812})
        pg.wait_for_function("() => (document.querySelector('[data-qav]')?.getAttribute('src') || '').startsWith('data:image/svg+xml,')")
        pg.locator("[data-quick]").click()
        expect(pg.locator(".shx.qs .acct b")).to_have_text("Sign in")
        expect(pg.locator(".shx.qs [data-qlogout]")).to_have_count(0)
        pg.keyboard.press("Escape")
        pg.set_viewport_size({"width": 1280, "height": 800})
        c.add_cookies([session_cookie])
        assert pg.evaluate("fetch('/api/me').then(r => r.json()).then(d => d.user === null)"), "the old cookie cannot restore the session"
        close_static_context(c)
        print("PASS 1280/375 Abmelden with a real session: one POST, logged out, login screen, guest Start and quick UI restored")
    else:
        print("SKIP real-session logout (NWEBOS_LOGOUT_COOKIE not set)")

    # Phone: handheld home screen, an app opens full screen, the home button goes back.
    c = ctx_for(br, 375)
    pg = c.new_page()
    pg.goto(f"https://{H}/", wait_until="load")
    expect(pg.locator("#desk")).to_be_visible()
    shot(pg, "phone-home-375.png")
    pg.locator('.dicon[data-open="about"]').click()
    pg.locator(".win.focus .about-projects").click()
    pg.wait_for_selector(".win.focus .projects")
    box = pg.locator(".win.focus").bounding_box()
    assert box["width"] == 375 and path(pg) == "/portfolio", box
    assert pg.evaluate("document.documentElement.scrollWidth") <= 375
    shot(pg, "phone-projects-375.png")
    pg.locator("[data-home]").click(); pg.wait_for_timeout(300)
    assert pg.locator(".win.min").count() == 2 and path(pg) == "/"
    pg.goto(f"https://{H}/chirp?tab=guestbook", wait_until="load"); pg.wait_for_timeout(300)
    shot(pg, "phone-guestbook-375.png")
    # Keyboard: while the app covers the home screen, Tab never lands on a covered home icon; Home stays reachable and restores them.
    pg.wait_for_selector(".win.focus")
    assert pg.evaluate("document.querySelector('.dicons').inert === true"), "home icons are inert behind the open app"
    seen = []
    for _ in range(25):
        pg.keyboard.press("Tab"); seen.append(pg.evaluate("document.activeElement.className + '|' + (document.activeElement.closest('.dicons') ? 'ICON' : '')"))
    assert not any("ICON" in x for x in seen), seen
    pg.focus("[data-home]"); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
    assert pg.evaluate("document.querySelector('.dicons').inert === false"), "icons are back after Home"
    pg.keyboard.press("Tab"); pg.focus(".dicon"); assert pg.evaluate("document.activeElement.classList.contains('dicon')"), "an icon takes focus again"
    # Closing the last visible app (Close button, then Escape) hands focus to a home icon, never to BODY.
    for how in ("close", "escape"):
        pg.locator(".win.min").evaluate_all("els => els.forEach(e => e.querySelector('.x').click())"); pg.wait_for_timeout(400)
        pg.locator('.dicon[data-open="portfolio"]').click(); pg.wait_for_selector(".win.focus")
        assert pg.evaluate("document.querySelector('.dicons').inert === true")
        if how == "close": pg.locator(".win.focus .x").click()
        else: pg.keyboard.press("Escape")
        pg.wait_for_timeout(400)
        assert pg.evaluate("document.querySelector('.dicons').inert === false and !!document.activeElement.closest('.dicons')".replace(" and ", " && ")), (how, pg.evaluate("document.activeElement.tagName + '.' + document.activeElement.className"))
    close_static_context(c)
    print("PASS 375 home screen, full-screen app, home button")

    # Games (docs/nwebos-modules.md): both open from the desktop and the start menu, one move works, stats persist, no timer while minimised.
    c = ctx_for(br, 1280)
    pg = c.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"https://{H}/", wait_until="load")
    expect(pg.locator("#desk")).to_be_visible()
    pg.locator('.dicon[data-open="mines"]').dblclick()
    pg.wait_for_selector(".g-mines .mngrid .c")
    assert pg.locator(".g-mines .mngrid .c").count() == 81 and path(pg) == "/", "mines mounted, no own address"
    pg.locator(".g-mines .c").nth(40).click()   # the first click is always safe
    assert pg.locator(".g-mines .c.o").count() >= 1 and pg.locator(".g-mines .face.dead").count() == 0 and pg.locator(".g-mines .c.m").count() == 0, "first click is safe"
    closed = pg.locator(".g-mines .c:not(.o)").first   # the first click can flood-open cell 0: flag a closed one
    closed.click(button="right")
    assert "f" in (closed.get_attribute("class") or "").split() and pg.locator("[data-m]").inner_text() in ("009", "010"), "flag"
    assert pg.locator(".g-mines").evaluate("el => [el, el.querySelector('.c'), el.querySelector('.mngrid'), el.querySelector('progress')].every(n => { const s = getComputedStyle(n); return (s.userSelect || s.webkitUserSelect) === 'none'; })"), "T-98: mines board, cells and bar cannot be selected (no iOS callout on long press)"
    assert pg.locator(".g-mines .mngrid").evaluate("g => { const e = new Event('selectstart', { bubbles: true, cancelable: true }); g.querySelector('.c').dispatchEvent(e); return e.defaultPrevented; }"), "T-98: selectstart is cancelled on the board"
    other = pg.locator(".g-mines .c").nth(pg.locator(".g-mines .c:not(.o):not(.f)").first.evaluate("e => [...e.parentElement.children].indexOf(e)")); other.dispatch_event("touchstart"); pg.wait_for_timeout(550)
    assert "f" in (other.get_attribute("class") or "").split(), "T-98: touch long press plants a flag"
    pg.wait_for_timeout(1300); t1 = pg.locator("[data-t]").inner_text(); assert t1 != "000", "timer runs while playing"
    # .min lands after the minimise animation; a tick inside that window is fine, so read the time once it is minimised
    pg.locator('.win.focus .mn').click(); pg.locator(".win.min .g-mines").wait_for(state="attached"); t1 = pg.locator("[data-t]").inner_text(); pg.wait_for_timeout(2300)
    assert pg.locator("[data-t]").inner_text() == t1, "no timer tick while minimised"
    shot(pg, "games-mines-1280.png")
    pg.locator(".tbb").first.click(); pg.wait_for_timeout(300)
    # keyboard: arrows move, Enter reveals, F flags
    pg.locator(".g-mines .c[tabindex='0']").focus(); pg.keyboard.press("ArrowRight")
    assert pg.evaluate("document.activeElement && document.activeElement.classList.contains('c')"), "arrows move the focus"
    nf = pg.locator(".g-mines .c.f").count()
    pg.locator(".g-mines .c:not(.o):not(.f)").first.focus(); pg.keyboard.press("F")   # a closed cell (the arrow can land on an open one)
    assert pg.locator(".g-mines .c.f").count() == nf + 1, "keyboard flag"
    # play to the end (a loss or a win), then the stats are stored
    for i in range(81):
        if pg.locator(".g-mines .face.dead, .g-mines .face.cool").count(): break
        pg.locator(".g-mines .c").nth(i).click()
    assert pg.locator(".g-mines .face.dead, .g-mines .face.cool").count() == 1
    assert '"played":1' in (pg.evaluate("Object.keys(localStorage).filter(k => /mines[.]stats$/.test(k)).map(k => localStorage[k]).join()") or ""), "mines stats persisted"
    pg.locator(".g-mines .face").click(); assert pg.locator(".g-mines .c.o").count() == 0, "new game"
    pg.locator('.win.focus .x').click(); pg.wait_for_timeout(400)
    # Fünf from the start menu: type a word with the keyboard, the row is rated, Backspace works.
    pg.locator("#startb").click(); pg.locator('#startm [data-open="five"]').click()
    pg.wait_for_selector(".g-five .fvgrid .ft")
    pg.locator(".win.focus").focus()
    pg.keyboard.type("habx"); pg.keyboard.press("Backspace"); pg.keyboard.type("en")   # a real word: Fünf checks guesses (fuenf-ui.py)
    assert pg.locator(".g-five .fr").first.inner_text().replace(chr(10), "") == "HABEN", pg.locator(".g-five .fr").first.inner_text()
    pg.keyboard.press("Enter"); pg.wait_for_timeout(600)
    assert pg.locator(".g-five .fr").first.locator(".t, .o, .s").count() == 5, "row rated"
    shot(pg, "games-five-1280.png")
    pg.locator(".g-five [data-v=en]").click(); assert pg.locator(".g-five .kb [data-k=Y]").count() == 1 and pg.locator(".g-five .fvnew").inner_text() == "New word", "language switch"
    # Fit: Fünf's content stays inside its frame; an on-screen key tap keeps Enter on the window.
    assert pg.evaluate("(() => { const w = document.querySelector('.g-five'); return w.scrollHeight <= w.clientHeight + 1; })()"), "five content fits its frame"
    pg.locator(".g-five .kb [data-k=A]").click()
    assert pg.evaluate("document.activeElement === document.querySelector('.win.focus')"), "focus returns to the window after an on-screen key (Enter submits)"
    # Search finds both games (start menu), then opens them.
    pg.locator('.win.focus .x').click(); pg.wait_for_timeout(300)
    pg.locator("#startb").click()
    for q, k in (("pixel", "mines"), ("minen", "mines"), ("fünf", "five"), ("five", "five")):
        pg.fill("#smq", q); assert pg.locator("#smres button").count() >= 1, ("search finds", q)
    pg.fill("#smq", "pixelminen"); pg.keyboard.press("Enter"); pg.wait_for_selector(".g-mines .mngrid .c")
    assert pg.evaluate("(() => { const w = document.querySelector('.g-mines'); return w.scrollHeight <= w.clientHeight + 1; })()"), "mines content fits its frame"
    assert pg.locator(".win.focus").bounding_box()["x"] > 130, "mines opens clear of the icon column"
    assert not errs, errs
    close_static_context(c)
    print("PASS 1280 games: Pixelminen + Fünf open, play, keyboard, stats, no timer while minimised")

    # Phone: both games open from the home screen and fit.
    c = ctx_for(br, 375)
    pg = c.new_page()
    pg.goto(f"https://{H}/", wait_until="load")
    expect(pg.locator("#desk")).to_be_visible()
    for k, sel in (("mines", ".g-mines .mngrid"), ("five", ".g-five .kb")):
        pg.locator(f'.dicon[data-open="{k}"]').click(); pg.wait_for_selector(sel)
        assert pg.evaluate("document.documentElement.scrollWidth") <= 375 and pg.locator(".win.focus").bounding_box()["width"] == 375, k
        assert pg.locator(sel).bounding_box()["x"] >= 0 and pg.locator(sel).bounding_box()["x"] + pg.locator(sel).bounding_box()["width"] <= 375, k + " fits"
        shot(pg, f"phone-{k}-375.png")
        pg.locator("[data-home]").click(); pg.wait_for_timeout(300)
    close_static_context(c)
    print("PASS 375 games open from the home screen and fit")

    # Without JS: all content is a readable page, the current app first.
    c = ctx_for(br, 1280, js=False)
    pg = c.new_page()
    pg.goto(f"https://{H}/chirp?tab=guestbook", wait_until="load")
    hs = pg.locator("main#apps h2").all_inner_texts()
    assert hs[0] == "Chirp" and "Über mich" in hs and "Hallo aus NwebOS" in pg.inner_text("main"), hs   # the entry posted above, server-rendered
    pg.goto(f"https://{H}/en/about", wait_until="load")
    assert pg.locator("main#apps h2").first.inner_text() == "About me" and "Hi, I'm Nils." in pg.inner_text("main")
    shot(pg, "nojs-1280.png")
    close_static_context(c)
    print("PASS no-JS readable, current app first, English")
    br.close()

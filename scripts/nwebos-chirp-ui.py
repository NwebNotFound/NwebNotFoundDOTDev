#!/usr/bin/env python3
"""Chirp (the What's New + Guestbook app) in a real browser: tabs with arrow keys and the address (?tab=), Back/Forward
and refresh, every old address (/changelog, /guestbook, ?area=, #day) on the right tab, saved windows from before Chirp,
grouped rows that expand in place (also with reduced motion), the guestbook flood message (429, mocked POST), the tray
account button and the start menu at 800x600.
Args: BASE COOKIE(name=value, signed-in session) [SHOTS_DIR]. e2e.mjs seeds three live blog rows on 2026-11-03 first."""
import json
import os
import re
import sys
from urllib.parse import unquote, urlsplit
from playwright.sync_api import expect, sync_playwright
from browser_routes import close_static_context, static_routes

BASE, COOKIE = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
GROUP_DAY = "2026-11-03"
GIF = bytes.fromhex("47494638396101000100800000ffd23f00000021f90401000000002c000000000100010000020144003b")
TS = "window.turnstile={render(h,o){const i=document.createElement('input');i.type='hidden';i.name='cf-turnstile-response';i.value='mock-token';h.append(i);o&&o.callback&&o.callback('mock-token');return 'w'},reset(){},remove(){}};"


def ctx_for(br, width=1280, height=800, signed=False, motion="no-preference", wins=None, gb_post=None):
    c = br.new_context(viewport={"width": width, "height": height}, reduced_motion=motion)
    c.add_init_script("localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','%s');%s" % (
        "me" if signed else "gast", "" if wins is None else "localStorage.setItem('nwebos.wins', %s);" % json.dumps(json.dumps(wins))))
    if signed:
        n, v = COOKIE.split("=", 1)
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True}])

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc == "challenges.cloudflare.com":
            r.fulfill(content_type="application/javascript", body=TS); return
        if u.netloc == "cdn.discordapp.com":
            r.fulfill(content_type="image/gif", body=GIF); return
        if u.netloc != H:
            r.abort(); return
        if gb_post and u.path == "/api/guestbook" and r.request.method == "POST":
            gb_post(r); return
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        resp = r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0)
        loc = resp.headers.get("location", "")
        if r.request.is_navigation_request() and 300 <= resp.status < 400 and loc:
            # Chromium follows a redirect of a fulfilled response without routing it. Navigate from a tiny page
            # instead and keep the fragment, as a browser does across a real redirect.
            r.fulfill(status=200, content_type="text/html", body="<script>location.replace(%s + location.hash)</script>" % json.dumps(loc))
            return
        r.fulfill(response=resp)

    static_routes(c, route)
    return c


def shot(pg, name):
    if SHOTS:
        pg.wait_for_timeout(300)
        pg.screenshot(path=os.path.join(SHOTS, name))


def chirp(pg):
    return pg.locator(".win:has(.chirp)")


def selected(pg, tab):
    win = chirp(pg)
    expect(win.locator(f'[data-ch-tab="{tab}"]')).to_have_attribute("aria-selected", "true")
    expect(win.locator(f'[data-ch-pane="{tab}"]')).to_be_visible()
    expect(win.locator('[data-ch-pane]:visible')).to_have_count(1)


def tabs_and_history(br):
    c = ctx_for(br); pg = c.new_page()
    pg.goto(f"https://{H}/en/chirp", wait_until="load")
    win = chirp(pg)
    expect(win).to_have_attribute("aria-label", "Chirp")
    selected(pg, "home")
    tablist = win.get_by_role("tablist", name="Chirp")
    expect(tablist.get_by_role("tab")).to_have_count(6)
    assert tablist.get_by_role("tab").all_inner_texts() == ["Home", "Changelog", "Guestbook", "RSS", "Search", "Saved"], tablist.get_by_role("tab").all_inner_texts()
    home = win.locator('[data-ch-tab="home"]')
    home.focus()
    pg.keyboard.press("ArrowRight")
    log = win.locator('[data-ch-tab="changelog"]')
    expect(log).to_be_focused()
    selected(pg, "changelog")
    assert log.evaluate("e => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none'"), "visible focus ring on the tab"
    assert pg.url.endswith("/en/chirp?tab=changelog"), pg.url
    # Roving tabindex: only the selected tab is in the Tab order.
    assert win.locator('[data-ch-tab][tabindex="0"]').count() == 1
    pg.keyboard.press("End"); selected(pg, "saved"); expect(win.locator('[data-ch-tab="saved"]')).to_be_focused()
    pg.keyboard.press("ArrowRight"); selected(pg, "home")   # wraps around
    pg.keyboard.press("ArrowLeft"); selected(pg, "saved")
    pg.keyboard.press("Home"); selected(pg, "home")
    assert pg.url.endswith("/en/chirp"), pg.url
    win.locator('[data-ch-tab="guestbook"]').click()
    selected(pg, "guestbook")
    expect(win.locator(".gb-hi")).to_contain_text("Glad you dropped by")
    assert pg.url.endswith("/en/chirp?tab=guestbook")
    # Each tab change is one history entry: Back and Forward walk them, refresh keeps the tab.
    pg.go_back(); selected(pg, "home")
    pg.go_back(); selected(pg, "saved")
    pg.go_forward(); selected(pg, "home")
    pg.go_forward(); selected(pg, "guestbook")
    pg.reload(wait_until="load"); selected(pg, "guestbook")
    # A modifier click on a tab is a normal link (new tab), not an in-place switch.
    assert win.locator('[data-ch-tab="rss"]').get_attribute("href") == "/en/chirp?tab=rss"
    # The View menu lists the tabs too.
    win.locator(".wm").get_by_role("button", name="View", exact=True).click()
    win.locator(".wm-panel").get_by_role("button", name="RSS", exact=True).click()
    selected(pg, "rss")
    shot(pg, "chirp-rss-1280-en.png")
    close_static_context(c)
    print("PASS Chirp tabs: tablist roles, arrow keys/Home/End with wrap, focus ring, roving tabindex, ?tab= in the address, Back/Forward/refresh, View menu")


def old_addresses(br):
    c = ctx_for(br); pg = c.new_page()
    cases = [
        ("/changelog", "/chirp", "home"), ("/de/changelog", "/de/chirp", "home"), ("/en/changelog", "/en/chirp", "home"),
        ("/changelog?area=website", "/chirp?area=website", "changelog"), ("/en/changelog?area=cardbound", "/en/chirp?area=cardbound", "home"),
        ("/guestbook", "/chirp?tab=guestbook", "guestbook"), ("/de/guestbook", "/de/chirp?tab=guestbook", "guestbook"),
        ("/en/guestbook", "/en/chirp?tab=guestbook", "guestbook"),
    ]
    for old, new, tab in cases:
        pg.goto(f"https://{H}{old}")
        if "cardbound" in new:
            # Locally there are no Card Bound posts: the stale source falls back to All and leaves the address.
            pg.wait_for_url(re.compile(re.escape(f"https://{H}/en/chirp") + r"(\?area=cardbound)?$"))
        else:
            pg.wait_for_url(f"https://{H}{new}")
        selected(pg, tab)
    # Feed items link to /changelog#day: the day is on Home (publications) or on Changelog (releases).
    pg.goto(f"https://{H}/changelog#{GROUP_DAY}")
    pg.wait_for_url(f"https://{H}/chirp#{GROUP_DAY}")
    selected(pg, "home")
    expect(chirp(pg).locator(f'[data-ch-pane="home"] h3[id="{GROUP_DAY}"]')).to_be_in_viewport()
    day = chirp(pg).locator('[data-ch-pane="changelog"] .ch-tl h3').last.get_attribute("data-day")
    pg.goto(f"https://{H}/en/changelog#{day}")
    pg.wait_for_url(f"https://{H}/en/chirp#{day}")
    selected(pg, "changelog")
    expect(chirp(pg).locator(".ch-tl h3:target")).to_be_in_viewport()
    close_static_context(c)
    print("PASS Chirp old addresses: /changelog, /guestbook, language prefixes, ?area= and #day land on the right tab")


def saved_windows(br):
    old = lambda k, z, p: dict(k=k, p=p, x=200, y=40, w=600, h=520, z=z, min=False)
    c = ctx_for(br, wins=[old("about", 1, "/about"), old("changelog", 2, "/changelog"), old("guestbook", 3, "/guestbook")])
    pg = c.new_page()
    pg.goto(f"https://{H}/about", wait_until="load")
    expect(chirp(pg)).to_have_count(1)
    expect(chirp(pg).locator('[data-ch-tab="guestbook"]')).to_have_attribute("aria-selected", "true")
    pg.locator("#tbtns [role=tab]", has_text="Chirp").click()
    expect(chirp(pg)).to_have_class(re.compile(r"\bfocus\b"))
    pg.wait_for_function("""() => { const w = JSON.parse(localStorage.getItem('nwebos.wins') || '[]');
        return w.some(x => x.k === 'chirp' && x.q === '?tab=guestbook') && !w.some(x => x.k === 'changelog' || x.k === 'guestbook'); }""")
    close_static_context(c)
    c = ctx_for(br, wins=[old("changelog", 4, "/changelog")])
    pg = c.new_page()
    pg.goto(f"https://{H}/about", wait_until="load")
    expect(chirp(pg)).to_have_count(1)
    expect(chirp(pg).locator('[data-ch-tab="home"]')).to_have_attribute("aria-selected", "true")
    close_static_context(c)
    print("PASS Chirp restores windows saved as What's New (Home) or Guestbook (guestbook tab), once, and saves them as Chirp")


def grouped_rows(br):
    for motion in ("no-preference", "reduce"):
        c = ctx_for(br, motion=motion); pg = c.new_page()
        pg.goto(f"https://{H}/chirp", wait_until="load")
        group = chirp(pg).locator(f'.ch-grp[data-g="{GROUP_DAY}/blog"]')
        toggle = group.locator(".ch-gb")
        expect(toggle).to_have_attribute("aria-expanded", "false")
        expect(toggle).to_contain_text("Blog · 3 neue Beiträge")
        sub = pg.locator("#" + toggle.get_attribute("aria-controls"))
        expect(sub).to_be_hidden()
        toggle.focus(); pg.keyboard.press("Enter")
        expect(toggle).to_have_attribute("aria-expanded", "true")
        expect(sub.locator(".ch-row")).to_have_count(3)
        expect(sub.locator(".ch-row").first).to_be_visible()
        assert toggle.evaluate("e => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none'"), "focus ring on the group toggle"
        duration = toggle.locator(".ch-chev").evaluate("e => getComputedStyle(e).transitionDuration")
        assert (duration in ("0s", "0.001s", "1e-05s")) == (motion == "reduce"), (motion, duration)
        if motion == "no-preference":
            shot(pg, "chirp-group-open-1280-de.png")
        pg.keyboard.press("Space")
        expect(toggle).to_have_attribute("aria-expanded", "false")
        expect(sub).to_be_hidden()
        # A source chip keeps the group (chips exist only when Home has more than one source).
        chip = chirp(pg).locator('[data-ch-feed="home"] [data-chf="blog"]')
        if chip.count():
            chip.click()
            expect(group).to_be_visible()
            assert pg.url.endswith("/chirp?area=blog"), pg.url
        close_static_context(c)
    print("PASS Chirp grouped rows: one row per source and day, expands in place with aria-expanded (keyboard), reduced motion without transition")


def links_saved_search(br):
    for width, height in ((1280, 800), (390, 844)):
        c = ctx_for(br, width, height, motion="reduce"); pg = c.new_page()
        c.grant_permissions(["clipboard-read", "clipboard-write"], origin=f"https://{H}")
        pg.goto(f"https://{H}/en/chirp", wait_until="load")
        win = chirp(pg)
        group = win.locator(f'.ch-grp[data-g="{GROUP_DAY}/blog"]')
        group.locator(".ch-gb").click()
        row = group.locator(".ch-row").first
        post = row.get_attribute("data-entry")
        row.hover()
        link = row.locator("[data-ch-link]")
        assert link.get_attribute("href").startswith("/en/chirp?post="), link.get_attribute("href")
        link.click()
        expect(link).to_have_text("Copied")
        copied = pg.evaluate("navigator.clipboard.readText()")
        assert copied == f"https://{H}{link.get_attribute('href')}", copied
        save = row.locator("[data-ch-save]")
        save.click()
        expect(save).to_have_attribute("aria-pressed", "true")
        expect(save).to_have_text("Saved")
        win.locator('[data-ch-tab="saved"]').click(); selected(pg, "saved")
        saved = win.locator("[data-ch-saved] .ch-row")
        expect(saved).to_have_count(1)
        expect(saved.locator(".ch-day")).to_have_text("3 Nov 2026")
        expect(win.locator("[data-ch-saved-empty]")).to_be_hidden()
        shot(pg, f"chirp-saved-{width}-en.png")
        pg.reload(wait_until="load"); selected(pg, "saved"); expect(saved).to_have_count(1)
        # Removing the last one leaves the keyboard on the tab, not nowhere.
        saved.hover(); saved.locator("[data-ch-save]").click()
        expect(saved).to_have_count(0); expect(win.locator("[data-ch-saved-empty]")).to_be_visible()
        expect(win.locator('[data-ch-tab="saved"]')).to_be_focused()
        # The copied address opens the group and marks the entry.
        pg.goto(copied, wait_until="load"); selected(pg, "home")
        mark = win.locator(".ch-row.is-post")
        expect(mark).to_have_count(1); expect(mark).to_have_attribute("data-entry", post); expect(mark).to_be_in_viewport()
        shot(pg, f"chirp-permalink-{width}-en.png")
        pg.goto(f"https://{H}/en/chirp?post=release-999999", wait_until="load")
        expect(win.locator(".ch-gone")).to_be_visible()
        win.locator('[data-ch-tab="search"]').click(); selected(pg, "search")
        expect(win.locator(".ch-gone")).to_have_count(0)
        field = win.get_by_role("searchbox")
        field.fill("chirp-gruppe 2")
        hits = win.locator("[data-ch-results] .ch-row")
        expect(hits).to_have_count(1); expect(win.locator("[data-ch-hits]")).to_have_text("1 result")
        pg.wait_for_url(re.compile(r"tab=search&q=chirp-gruppe\+2$"))
        expect(field).to_be_focused()
        shot(pg, f"chirp-search-{width}-en.png")
        pg.reload(wait_until="load"); selected(pg, "search"); expect(hits).to_have_count(1); expect(field).to_have_value("chirp-gruppe 2")
        field.fill("zzzz"); expect(win.locator("[data-ch-hits]")).to_contain_text("Nothing found")
        assert win.locator(".chirp").evaluate("e => e.scrollWidth <= e.clientWidth"), "no sideways scrolling"
        close_static_context(c)
    print("PASS Chirp permalinks (copy, open, marked, missing), Saved (this browser, reload, remove) and Search (typing, address, reload) at 1280 and 390")


def profiles(br):
    for width, en in ((1280, False), (390, True)):
        c = ctx_for(br, width, 800, motion="reduce"); pg = c.new_page()
        url = f"https://{H}{'/en' if en else ''}/chirp"
        pg.goto(url + "?tab=changelog", wait_until="load")
        feed = chirp(pg).locator('[data-ch-feed="changelog"]'); head = feed.locator('[data-ch-prof="website"]'); chip = feed.locator('[data-chf="website"]')
        expect(head).to_be_hidden()
        chip.click(); expect(head).to_be_visible(); expect(head).to_contain_text("NwebOS")
        follow = head.locator("[data-ch-follow]")
        expect(follow).to_have_text("Follow" if en else "Folgen")
        follow.click(); expect(follow).to_have_attribute("aria-pressed", "true"); expect(follow).to_have_text("Following" if en else "Gefolgt")
        shot(pg, f"chirp-profile-{width}-{'en' if en else 'de'}.png")
        assert head.evaluate("e => e.scrollWidth <= e.clientWidth"), "the profile fits"
        # Something newer than the last visit: a dot (and words for screen readers) until the source is opened.
        # Leave the source first: a live refresh while it is open marks its newest entry as seen.
        feed.locator('[data-chf=""]').click()
        pg.evaluate("localStorage.setItem('nwebos.chirp.follow', JSON.stringify({ website: 'release-old' }))")
        pg.goto(url + "?tab=changelog", wait_until="load")
        expect(chip).to_have_class(re.compile("fresh")); expect(chip).to_have_attribute("aria-label", re.compile("something new" if en else "etwas Neues"))
        chip.click(); expect(chip).not_to_have_class(re.compile("fresh"))
        pg.reload(wait_until="load"); expect(head).to_be_visible(); expect(follow).to_have_attribute("aria-pressed", "true")
        follow.click(); expect(follow).to_have_attribute("aria-pressed", "false")
        assert pg.evaluate("localStorage.getItem('nwebos.chirp.follow')") == "{}"
        close_static_context(c)
    print("PASS Chirp profiles: shown with their source, follow and unfollow in this browser, a dot for news until opened (1280 DE, 390 EN)")


def guestbook_limit(br):
    for en in (False, True):
        hits = []

        def busy(r):
            hits.append(r.request.post_data_json)
            r.fulfill(status=429, headers={"retry-after": "240"}, json={"error": "Zu viele Einträge, bitte kurz warten", "retry_after": 240})

        c = ctx_for(br, signed=True, gb_post=busy); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if en else ''}/chirp?tab=guestbook", wait_until="load")
        win = chirp(pg)
        ta = win.locator('[data-gb-compose] textarea[name="message"]')
        ta.fill("Hallo vom Test" if not en else "Hello from the test")
        win.locator('[data-gb-compose] button[type="submit"]').click()
        st = win.locator(".gb-st")
        expect(st).to_have_text(re.compile(r"Easy there, little sparrow.*try again in 4 minutes\." if en else r"Langsam, kleiner Spatz.*probier’s in 4 Minuten nochmal\."))
        expect(st).to_have_class(re.compile(r"\berr\b"))
        expect(ta).to_have_value("Hello from the test" if en else "Hallo vom Test")
        expect(ta).to_be_editable()
        assert len(hits) == 1
        assert st.evaluate("e => e.scrollWidth <= e.clientWidth + 1"), "the long message wraps inside the composer"
        if not en:
            shot(pg, "chirp-guestbook-429-1280-de.png")
        close_static_context(c)
    print("PASS Chirp guestbook: a 429 keeps the draft and says when to try again, in German and English")


def guestbook_replies(br):
    """e2e.mjs seeds 'chirp-thread' with the reply 'chirp-antwort' and one heart. The reply itself is mocked, hearts are real."""
    for width, en in ((1280, False), (390, True)):
        sent = []

        def post(r):
            sent.append(r.request.post_data_json); r.fulfill(status=201, json={"ok": True, "id": rid})

        path = f"https://{H}{'/en' if en else ''}/chirp?tab=guestbook"
        c = ctx_for(br, width, 800, motion="reduce"); pg = c.new_page(); pg.goto(path, wait_until="load")
        thread = chirp(pg).locator(".msg", has_text="chirp-thread"); answer = chirp(pg).locator(".msg.re", has_text="chirp-antwort")
        expect(answer).to_be_visible(); expect(thread.locator(".gb-heart")).to_contain_text("1")
        expect(chirp(pg).locator("button.gb-act")).to_have_count(0)
        rid = int(answer.get_attribute("data-gb-id"))
        close_static_context(c)

        c = ctx_for(br, width, 800, signed=True, motion="reduce", gb_post=post); pg = c.new_page(); pg.goto(path, wait_until="load")
        win = chirp(pg); thread = win.locator(".msg", has_text="chirp-thread"); answer = win.locator(".msg.re", has_text="chirp-antwort")
        heart = thread.locator("button.gb-heart")
        expect(heart).to_have_attribute("aria-pressed", "false")
        with pg.expect_response("**/api/guestbook/heart"): heart.click()
        expect(heart).to_have_attribute("aria-pressed", "true"); expect(heart).to_contain_text("2")
        pg.reload(wait_until="load"); expect(heart).to_have_attribute("aria-pressed", "true"); expect(heart).to_contain_text("2")
        with pg.expect_response("**/api/guestbook/heart"): heart.click()
        expect(heart).to_contain_text("1")
        # A new window shows the count after the click, not the one from the page load.
        with pg.expect_response("**/api/guestbook/heart"): heart.click()
        expect(heart).to_contain_text("2")
        win.locator('[data-ch-tab="guestbook"]').focus(); pg.keyboard.press("Escape"); expect(win).to_have_count(0)
        pg.evaluate("u => NwebOS.open(u)", urlsplit(path).path + "?tab=guestbook"); selected(pg, "guestbook")
        expect(heart).to_have_attribute("aria-pressed", "true"); expect(heart).to_contain_text("2")
        with pg.expect_response("**/api/guestbook/heart"): heart.click()
        expect(heart).to_contain_text("1")
        expect(answer.locator("button.gb-act")).to_have_count(2)   # heart and report: one level of replies
        ta = win.locator("[data-gb-compose] textarea"); bar = win.locator(".gb-to"); go = win.locator("[data-gb-compose] [type=submit]")
        reply = thread.locator("button.gb-act", has_text="Reply" if en else "Antworten")
        reply.click(); expect(bar).to_be_visible(); expect(ta).to_be_focused(); expect(go).to_have_text("Reply" if en else "Antworten")
        pg.keyboard.press("Escape"); expect(bar).to_be_hidden(); expect(reply).to_be_focused(); expect(win).to_be_visible()
        reply.click(); bar.locator("button").focus(); pg.keyboard.press("Escape"); expect(bar).to_be_hidden(); expect(win).to_be_visible()
        reply.click(); ta.fill("Hallo zurück")
        # The mocked Turnstile has no height. Give it one: it belongs between the text and the buttons.
        win.locator(".gb-form .cf-turnstile").evaluate("e => { e.style.height = '65px'; }")
        y = win.locator(".gb-form").evaluate("f => ['textarea', '.cf-turnstile', '[type=submit]'].map(s => f.querySelector(s).getBoundingClientRect().top)")
        assert y[0] < y[1] and y[1] <= y[2], y
        win.locator(".gb-form .cf-turnstile").evaluate("e => { e.style.height = ''; }")
        shot(pg, f"chirp-reply-{width}-{'en' if en else 'de'}.png")
        assert win.locator(".chat").evaluate("e => e.scrollWidth <= e.clientWidth"), "no sideways scrolling"
        go.click(); expect(win.locator(".gb-st")).to_contain_text("Your reply is in" if en else "Deine Antwort ist drin")
        assert sent[0]["reply_to"] == int(thread.get_attribute("data-gb-id")) and sent[0]["message"] == "Hallo zurück", sent
        expect(bar).to_be_hidden(); expect(answer).to_have_class(re.compile(r"\bnew\b")); expect(answer).to_be_in_viewport()
        close_static_context(c)
    print("PASS Chirp guestbook: replies under their entry, reply and cancel from the keyboard, hearts (1280 DE, 390 EN)")


def tray_account(br):
    for signed in (False, True):
        for en in (False, True):
            c = ctx_for(br, signed=signed); pg = c.new_page()
            pg.goto(f"https://{H}{'/en' if en else '/'}", wait_until="load")
            pg.evaluate("NwebOS.session()")
            expect(pg.locator("[data-p3i]")).to_have_count(0)
            tray = pg.locator(".tray [data-tacct]")
            name = pg.evaluate("__me.user && __me.user.name") if signed else ("Sign in" if en else "Anmelden")
            expect(tray).to_have_attribute("aria-label", name)
            expect(tray.locator("img")).to_have_count(1 if signed else 0)
            expect(tray.locator(".tguest")).to_be_visible() if not signed else expect(tray.locator(".tguest")).to_be_hidden()
            box = tray.bounding_box(); clock = pg.locator("#clock").bounding_box()
            assert box["x"] + box["width"] <= clock["x"] + 1 and box["height"] >= 24, (box, clock)
            tray.focus(); pg.keyboard.press("Enter")
            expect(pg.locator(".win.focus .pf, .win.focus [data-p3]").first).to_be_visible()
            assert urlsplit(pg.url).path == ("/en/profile" if en else "/profile"), pg.url
            close_static_context(c)
    # The start menu keeps its account entry.
    c = ctx_for(br); pg = c.new_page(); pg.goto(f"https://{H}/", wait_until="load")
    pg.locator("#startb").click()
    expect(pg.locator("[data-p3sub]")).to_contain_text("Anmelden")
    close_static_context(c)
    print("PASS tray account button: guest icon and Anmelden/Sign in signed out, avatar and name signed in, opens Mein Profil; no desktop tile")


def start_menu_short(br):
    for en in (False, True):
        for height in (600, 560):
            c = ctx_for(br, 800, height); pg = c.new_page()
            pg.goto(f"https://{H}{'/en' if en else '/'}", wait_until="load")
            pg.locator("#startb").click()
            menu = pg.locator("#startm")
            expect(menu).to_be_visible()
            bar = pg.locator("footer.task").bounding_box()
            for b in pg.locator("#startm .smbot button, #startm .smbot a").all():
                if not b.is_visible():
                    continue
                r = b.bounding_box()
                assert r["y"] >= 0 and r["y"] + r["height"] <= min(height, bar["y"]) + 1, (en, height, b.inner_text(), r)
            labels = pg.locator("#startm .smbot button").all_inner_texts()
            assert labels == (["Sign out", "Shut down"] if en else ["Abmelden", "Herunterfahren"]), labels
            progs = pg.locator("#startm .progs")
            assert progs.evaluate("e => getComputedStyle(e).overflowY") in ("auto", "scroll")
            last = progs.locator("li").last
            last.scroll_into_view_if_needed()
            expect(last).to_be_in_viewport()
            expect(pg.locator('#startm .side [data-open="chirp"]')).to_be_visible()
            if height == 600:
                shot(pg, f"chirp-startmenu-800x600-{'en' if en else 'de'}.png")
            close_static_context(c)
    print("PASS start menu at 800x600 and 800x560 (DE/EN): bottom buttons visible, program list scrolls, Chirp in the side column")


if __name__ == "__main__":
    with sync_playwright() as p:
        chrome = "/usr/bin/google-chrome"
        br = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
        try:
            tabs_and_history(br)
            old_addresses(br)
            saved_windows(br)
            grouped_rows(br)
            links_saved_search(br)
            profiles(br)
            guestbook_limit(br)
            guestbook_replies(br)
            tray_account(br)
            start_menu_short(br)
        finally:
            br.close()

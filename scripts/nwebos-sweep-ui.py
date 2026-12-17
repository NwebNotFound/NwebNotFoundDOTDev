#!/usr/bin/env python3
"""NwebOS phone sweep (mockups/nwebos/phone-audit/notes.md) in a real browser at 375 (and 1280 for the card):
A1 home search states, A2 quick sheet, A3 confirms as sheets (trash, profile delete; cancel only), A4 ?login=failed
toast, A7 guestbook counter, A14 Abonnieren (links, sheet, copy, changelog feed, autodiscovery), Changelog filters.
Args: BASE [COOKIE] [SHOTS_DIR]."""
import os
import sys
from urllib.parse import unquote, urlsplit
from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1]
COOKIE = sys.argv[2] if len(sys.argv) > 2 and "=" in sys.argv[2] else ""
SHOTS = (sys.argv[3] if len(sys.argv) > 3 else "") or os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
GIF = bytes.fromhex("47494638396101000100800000ffd23f00000021f90401000000002c000000000100010000020144003b")


def ctx_for(br, width, night=False, cookie="", javascript=True):
    phone = width < 700
    c = br.new_context(viewport={"width": width, "height": 812 if phone else 800}, device_scale_factor=2 if phone else 1, has_touch=phone, is_mobile=phone, java_script_enabled=javascript)
    c.grant_permissions(["clipboard-read", "clipboard-write"], origin=f"https://{H}")
    if cookie:
        n, v = cookie.split("=", 1)
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True}])
    c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','%s');%s}catch(e){}" % ("me" if cookie else "gast", "localStorage.setItem('summer-theme','summer-night');" if night else ""))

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


def shot(pg, name):
    if SHOTS:
        pg.screenshot(path=os.path.join(SHOTS, name))


def open_win(pg, path):
    pg.goto(f"https://{H}{path}", wait_until="load")
    if path.split("?")[0] not in ("/", "/en"):
        pg.locator(".win.focus .wc").first.wait_for(timeout=10000)
    pg.wait_for_timeout(300)


def changelog_filters(win, *, en=False, touch=False):
    """Chirp's filter links: a filter shows its rows in place, hides empty days and keeps the URL in sync."""
    feed = win.locator('[data-ch-feed="home"]')
    nav = win.get_by_role("navigation", name="Chirp")
    expect(nav).to_be_visible()
    rows = feed.locator(".ch-tl > li > ul > li")
    visible = feed.locator(".ch-tl > li:not([hidden]) > ul > li:not([hidden])")
    headings = feed.locator(".ch-tl > li:not([hidden]) > h3")
    status = feed.locator(".ch-none")
    current = nav.locator('[data-ch-f][aria-current="page"]')
    start = current.get_attribute("data-ch-f")

    def select(name):
        link = nav.locator(f'[data-ch-f="{name}"]')
        if touch:
            link.tap()
        elif name == "updates":
            link.focus()
            link.press("Enter")
            expect(link).to_be_focused()
            assert link.evaluate("e => e.matches(':focus-visible')")
        else:
            link.click()
        expect(current).to_have_attribute("data-ch-f", name)
        expect(win.locator(".chirp")).to_have_attribute("data-f", name)
        assert link.evaluate("e => location.search") == ("?f=" + name if name != "all" else ""), name

    select("all")
    all_rows = rows.all_text_contents()
    all_headings = headings.all_text_contents()
    expect(visible).to_have_count(len(all_rows))
    for name in ("updates", "games"):
        select(name)
        matching = feed.locator(f'.ch-tl > li > ul > li[data-f="{name}"]').all_text_contents()
        assert visible.all_text_contents() == matching, name
        expect(feed.locator(".ch-tl > li:not([hidden]):not(:has(> ul > li:not([hidden])))")).to_have_count(0)
    select("all")
    assert visible.all_text_contents() == all_rows
    assert headings.all_text_contents() == all_headings

    # Model a timeline with no Card Bound entries, regardless of which local seed is in use.
    feed.locator('.ch-tl > li > ul > li[data-f="games"]').evaluate_all("rows => rows.forEach(row => row.remove())")
    select("games")
    expect(visible).to_have_count(0)
    expect(status).to_have_text("Nothing here right now." if en else "Hier ist gerade nichts.")
    select("all")
    expect(status).to_be_empty()
    select(start if start != "all" else "updates")


with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"
    br = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
    errs = []

    c = ctx_for(br, 375); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    # A1 home search: quick chips on focus, results with a count, an empty state, clear and cancel
    open_win(pg, "/")
    q = pg.locator("#hq")
    assert q.evaluate("e => getComputedStyle(e).appearance") == "none", "A1: no iOS search pill"
    q.focus(); pg.wait_for_timeout(150)
    assert pg.locator("#hres:not([hidden]) [data-sug]").count() >= 1, "A1: 'Schnell öffnen' chips on an empty focused search"
    q.fill("blog")
    pg.wait_for_function("() => /Treffer/.test((document.querySelector('#hres li.rh') || {}).textContent || '')", timeout=5000)   # A1: result header with a count
    q.fill("zzqxzz"); pg.wait_for_timeout(200)
    assert pg.locator("#hres li.none").is_visible(), "A1: empty state"
    shot(pg, "sweep-search-empty-375.png")
    pg.locator(".hsearch .clr").click(); assert q.input_value() == "", "A1: clear empties the field"
    pg.locator(".hsearch .cnl").click(); pg.wait_for_timeout(150)
    assert not pg.evaluate("document.activeElement && document.activeElement.id === 'hq'"), "A1: cancel leaves the search"
    print("PASS 375 A1 search: chips, count, empty state, clear, cancel")

    # A2 quick sheet: theme toggles in place, Esc closes, focus goes back to the pill
    qb = pg.locator("[data-quick]"); qb.click()
    qs = pg.locator(".shx.qs"); qs.wait_for()
    rows = qs.locator("ul.rows > li > a, ul.rows > li > button")
    expect(rows).to_have_count(4)
    for selector in ('a[href="/chirp"]','a[data-awards][href="/profile?tab=badges"]','button[data-qabout]','a[href="https://github.com/NwebNotFound"]'):
        action = qs.locator("ul.rows > li > " + selector)
        expect(action).to_be_visible()
        assert action.bounding_box()["height"] >= 48, f"quick-sheet action {selector} must be at least 48px high"
    t0 = pg.evaluate("document.documentElement.dataset.theme || ''")
    qs.locator("[data-qtheme]").click(); pg.wait_for_timeout(150)
    assert pg.evaluate("document.documentElement.dataset.theme || ''") != t0, "A2: Tag/Nacht switches the theme"
    qs.locator("[data-qtheme]").click(); pg.wait_for_timeout(100)
    shot(pg, "sweep-quick-375.png")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    assert pg.locator(".shx").count() == 0 and pg.locator(".shbd").count() == 0, "A2: Esc closes the sheet"
    assert pg.evaluate("document.activeElement && document.activeElement.hasAttribute('data-quick')"), "A2: focus returns to the opener"
    # row 56: the account card is the link; signed out it is "Anmelden" (Discord login back to the profile)
    qb.click(); qs.wait_for()
    card = qs.locator("a.acct")
    assert card.inner_text().startswith("Anmelden") and card.get_attribute("href").startswith("/auth/discord/login?next=") and "profile" in card.get_attribute("href"), card.get_attribute("href")
    pg.keyboard.press("Escape")
    print("PASS 375 A2 quick sheet: theme toggle, Esc, focus return, account card = Anmelden link")

    # A3 trash: a danger sheet, cancel keeps the items
    open_win(pg, "/trash")
    n0 = pg.locator(".win.focus .trt tbody tr").count()
    pg.locator(".win.focus [data-trash-empty]").click()
    ask = pg.locator(".shx.ask"); ask.wait_for()
    assert ask.locator("[data-yes]").evaluate("e => e.classList.contains('danger')"), "A3: the confirm button is red"
    shot(pg, "sweep-trash-ask-375.png")
    ask.locator("[data-x]").click(); pg.wait_for_timeout(150)
    assert pg.locator(".shx").count() == 0 and pg.locator(".win.focus .trt tbody tr").count() == n0, "A3: cancel keeps the recycle bin"
    print("PASS 375 A3 trash sheet: danger button, cancel keeps the items")

    # A4 ?login=failed: an error toast with "Nochmal", the parameter goes
    open_win(pg, "/chirp?tab=guestbook&login=failed")
    t = pg.locator(".toast.err"); t.wait_for()
    retry = t.locator("a").get_attribute("href")
    assert "Anmeldung" in t.inner_text() and retry.startswith("/auth/discord/login?next="), "A4: toast with retry"
    assert unquote(retry).endswith("/chirp?tab=guestbook"), ("A4: retry comes back to the guestbook tab", retry)
    assert "login=" not in pg.url, "A4: the parameter is removed"
    shot(pg, "sweep-login-failed-375.png")
    print("PASS 375 A4 login failed toast")

    # A14 Abonnieren: one Blog File command -> sheet with the URL, feed apps, and copy confirmation.
    open_win(pg, "/blog")
    blog = pg.locator(".win.focus")
    file_menu = blog.locator(".wm").get_by_role("button", name="Datei", exact=True)
    expect(blog.locator("a[data-sub]")).to_have_count(0)
    expect(blog.locator(".wm-rss")).to_have_count(1)
    file_menu.tap()
    blog_feed = blog.get_by_role("button", name="Abonnieren", exact=True)
    assert min(file_menu.bounding_box()["height"], blog_feed.bounding_box()["height"]) >= 44, "A14: File and Subscribe touch targets"
    blog_feed.tap()
    s = pg.locator(".shx.sub")
    expect(s).to_have_count(1)
    url = s.locator(".feedu input").input_value()
    assert url == f"https://{H}/blog/feed.xml", url
    hrefs = s.locator(".rows2 a").evaluate_all("l => l.map(a => a.getAttribute('href'))")
    assert hrefs[0] == "feed:" + url and hrefs[1].startswith("https://feedly.com/i/subscription/feed/https%3A%2F%2F") and hrefs[2].startswith("https://www.inoreader.com/?add_feed="), hrefs
    assert s.locator(".ios").is_visible(), "A14: iPhone hint on touch"
    shot(pg, "sweep-sub-blog-sheet-375.png")
    s.locator("[data-copyfeed]").click()
    pg.locator(".toast.ok").wait_for()
    assert "Kopiert" in s.locator("[data-copyfeed]").inner_text(), "A14: the copy button says so"
    assert pg.evaluate("navigator.clipboard.readText()") == url, "A14: the URL is on the clipboard"
    shot(pg, "sweep-sub-blog-copied-375.png")
    s.get_by_role("button", name="Schließen", exact=True).tap()
    expect(s).to_have_count(0)
    expect(file_menu).to_be_focused()

    view = blog.locator(".wm").get_by_role("button", name="Ansicht", exact=True)
    selected_category = blog.locator('.cats [aria-pressed="true"]')
    expect(selected_category).to_have_count(1)
    expect(selected_category).to_have_attribute("data-cat", "")
    server_tab = blog.locator('.cats [data-cat="server"]')
    server_tab.tap()
    assert "topic=server" in pg.url
    pg.go_back()
    expect(selected_category).to_have_attribute("data-cat", "")
    pg.go_forward()
    expect(selected_category).to_have_count(1)
    expect(selected_category).to_have_attribute("data-cat", "server")
    view.tap()
    expect(blog.locator(".wm").get_by_role("button", name="Server", exact=True)).to_have_attribute("aria-pressed", "true")
    building = blog.locator(".wm").get_by_role("button", name="Devlogs", exact=True)
    building.tap()
    expect(selected_category).to_have_count(1)
    expect(selected_category).to_have_attribute("data-cat", "bauen")
    expect(server_tab).to_have_attribute("aria-pressed", "false")
    building_posts = blog.locator('.bl-main [data-cat="bauen"]')
    other_posts = blog.locator('.bl-main [data-cat]:not([data-cat="bauen"])')
    expect(building_posts.first).to_be_visible()
    expect(other_posts.first).to_be_hidden()
    view.tap()
    expect(building).to_have_attribute("aria-pressed", "true")
    blog.locator(".wm").get_by_role("button", name="Alle", exact=True).tap()
    expect(selected_category).to_have_count(1)
    expect(selected_category).to_have_attribute("data-cat", "")
    expect(other_posts.first).to_be_visible()
    help_menu = blog.locator(".wm").get_by_role("button", name="Hilfe", exact=True)
    help_menu.tap()
    blog.get_by_role("button", name="Blog verwenden", exact=True).tap()
    help_sheet = pg.locator(".shx.dlg")
    expect(help_sheet).to_contain_text("Datei → Abonnieren")
    help_sheet.get_by_role("button", name="OK", exact=True).tap()
    expect(help_menu).to_be_focused()

    file_menu.tap()
    blog_feed.tap()
    expect(s).to_have_count(1)
    assert pg.evaluate("NwebOS.open('/blog?menu-refresh=1')") == "blog"
    expect(blog.locator("a[data-sub]")).to_have_count(0)
    expect(blog.locator(".wm-rss")).to_have_count(1)
    pg.keyboard.press("Escape")
    expect(file_menu).to_be_focused()
    view.tap()
    building.tap()
    expect(other_posts.first).to_be_hidden()

    open_win(pg, "/chirp?tab=changelog")
    cl = pg.locator(".win.focus")
    expect(cl.locator('.ch-tabs [data-ch-f="updates"]')).to_have_attribute("aria-current", "page")
    # File still owns the combined feed; the RSS tab lists every feed with a copy button.
    expect(cl.locator(".wm-rss")).to_have_count(1)
    header = cl.locator(".ch-head").bounding_box()
    tabs = cl.locator(".ch-tabs").bounding_box()
    assert tabs["y"] >= header["y"] + header["height"] - 1, "A14: Chirp tabs have their own row"
    changelog_filters(cl, touch=True)
    cl.locator(".wm").get_by_role("button", name="Datei", exact=True).tap()
    cl.get_by_role("button", name="Abonnieren", exact=True).tap()
    expect(s.locator(".feedu input")).to_have_value(f"https://{H}/changelog/feed.xml")
    pg.keyboard.press("Escape")
    expect(cl.locator('.ch-tabs [data-ch-f="updates"]')).to_have_attribute("aria-current", "page")
    cl.locator('.ch-tools [data-ch-view="rss"]').tap()
    assert pg.url.endswith("/chirp?tab=rss"), pg.url
    feeds = cl.locator("[data-copy-feed]").evaluate_all("b => b.map(x => x.dataset.copyFeed)")
    assert feeds[:5] == [f"https://{H}/changelog/feed.xml", f"https://{H}/en/changelog/feed.xml", f"https://{H}/blog/feed.xml",
                         f"https://{H}/en/blog/feed.xml", f"https://{H}/writing/feed.xml"], feeds
    assert feeds[5:8] == [f"https://{H}/changelog/{t}/feed.xml" for t in ("music", "pixelwall", "nwebos")], feeds
    assert feeds[8:] == [f"https://cardbound.{H}/feed.xml"] + [f"https://cardbound.{H}/feeds/{t}.xml" for t in ("news", "patch-notes", "cards", "expansions", "lore", "stories")], feeds
    copy = cl.locator("[data-copy-feed]").first
    copy.tap()
    expect(copy).to_have_text("Kopiert ✓")
    assert pg.evaluate("navigator.clipboard.readText()") == feeds[0], "A14: the Chirp copy button puts the URL on the clipboard"
    shot(pg, "sweep-chirp-rss-375.png")
    open_win(pg, "/writing")
    assert pg.locator('.win.focus .lib a[data-sub="writing"]').get_attribute("href") == "/writing/feed.xml", "A14 row 53: Writing link"
    alts = pg.evaluate("[...document.querySelectorAll('link[rel=alternate][type=\"application/rss+xml\"]')].map(l => l.getAttribute('href'))")
    assert alts == ["/blog/feed.xml", "/changelog/feed.xml", "/writing/feed.xml"], ("A14 autodiscovery", alts)
    feed = pg.evaluate("fetch('/en/changelog/feed.xml').then(async r => [r.status, r.headers.get('content-type'), await r.text()])")   # through the route, not pg.request
    assert feed[0] == 200 and feed[1].startswith("application/rss+xml") and "<item>" in feed[2] and "<language>en</language>" in feed[2], ("A14: /en/changelog/feed.xml", feed[:2])
    print("PASS 375 A14: Blog and Chirp RSS commands, Chirp feed list with copy, focus return, Blog View and Help, feeds and autodiscovery")
    c.unroute_all(behavior="ignoreErrors"); c.close()

    # desktop: the subscribe sheet is a centred card
    c = ctx_for(br, 1280); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    open_win(pg, "/en")
    pg.locator("#startb").click()
    pg.locator('#startm [data-open="chirp"]').click()
    cl = pg.locator(".win.focus:has(.chirp)")
    # Filters are ordinary links in tab order (no roving tabindex): Tab walks All, Following, Games ...
    cl.locator('.ch-tabs [data-ch-f="all"]').focus()
    for name in ("following", "games", "music", "reading", "updates"):
        pg.keyboard.press("Tab")
        expect(cl.locator(f'.ch-tabs [data-ch-f="{name}"]')).to_be_focused()
    pg.keyboard.press("Enter")
    expect(cl.locator('.ch-tabs [data-ch-f="updates"]')).to_have_attribute("aria-current", "page")
    changelog_filters(cl, en=True)
    file_menu = cl.locator(".wm").get_by_role("button", name="File", exact=True)
    expect(file_menu).to_be_visible()
    file_menu.press("ArrowDown")
    action = cl.get_by_role("button", name="Subscribe", exact=True)
    expect(action).to_be_focused()
    pg.keyboard.press("Enter")
    s = pg.locator(".shx.sub"); s.wait_for(); pg.wait_for_timeout(300)
    expect(s.locator(".feedu input")).to_have_value(f"https://{H}/en/changelog/feed.xml")
    r = s.bounding_box()
    assert abs(r["x"] + r["width"] / 2 - 640) < 4 and r["width"] == 440 and r["y"] > 20, ("A14 desktop card", r)
    assert not s.locator(".ios").is_visible(), "no iPhone hint with a mouse"
    shot(pg, "sweep-sub-chirp-1280.png")
    pg.keyboard.press("Escape")
    assert file_menu.evaluate("e => e === document.activeElement && e.matches(':focus-visible')"), "A14: keyboard focus returns to File"
    file_menu.click()
    action.click()
    expect(s).to_have_count(1)
    s.get_by_role("button", name="Close", exact=True).click()
    expect(s).to_have_count(0)
    expect(file_menu).to_be_focused()
    chips = cl.locator('[data-ch-feed="home"]')
    tabs = cl.locator(".ch-tabs")
    expect(tabs.locator('[data-ch-f="updates"]')).to_have_attribute("aria-current", "page")
    pg.reload(wait_until="load")
    expect(tabs.locator('[data-ch-f="updates"]')).to_have_attribute("aria-current", "page")
    tabs.locator('[data-ch-f="games"]').click()
    expect(tabs.locator('[data-ch-f="games"]')).to_have_attribute("aria-current", "page")
    pg.go_back()
    expect(tabs.locator('[data-ch-f="updates"]')).to_have_attribute("aria-current", "page")
    day = chips.locator(".ch-tl > li:not([hidden]) h3").last.get_attribute("data-day")
    # Old feed links (/en/changelog#day) now land on /en/chirp#day, on the tab that has that day.
    pg.goto(f"https://{H}/en/chirp#{day}")
    expect(cl.locator(f'.ch-tl h3[data-day="{day}"]')).to_have_attribute("id", day)   # the day anchor sits in the visible timeline
    expect(cl.locator(f'.ch-tl h3[data-day="{day}"]')).to_be_in_viewport()
    pg.set_viewport_size({"width": 812, "height": 375})
    pg.wait_for_function("""() => {
        const w = document.querySelector(".win.focus").getBoundingClientRect();
        return w.left >= 0 && w.right <= innerWidth && w.bottom <= document.querySelector("#wins").getBoundingClientRect().bottom;
    }""")
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS Chirp filters: links in tab order, current filter, exact filtered entries, hidden empty dates, localized empty message, All reset, day links and RSS")

    c = ctx_for(br, 375, javascript=False)
    pg = c.new_page()
    for path, app, feed_path in (("/blog", "blog", "/blog/feed.xml"), ("/en/blog", "blog", "/en/blog/feed.xml"), ("/en/chirp?tab=rss", "chirp", "/en/changelog/feed.xml")):
        pg.goto(f"https://{H}{path}")
        if app == "chirp":
            # Without JavaScript the tabs are plain links to the server-rendered tab, the chips are hidden and the
            # feed addresses are links (they open in a new tab, so load the address the link names).
            expect(pg.locator('#app-chirp [data-ch-pane="rss"]')).to_be_visible()
            expect(pg.locator('#app-chirp [data-ch-pane="home"]')).to_be_hidden()
            expect(pg.locator('#app-chirp [data-ch-f="guestbook"]')).to_have_attribute("href", "/en/chirp?f=guestbook")
            link = pg.locator(f'#app-chirp a.ch-url[href="https://{H}{feed_path}"]')
            expect(link).to_be_visible()
            response = pg.goto(link.get_attribute("href"))
            assert response.ok and response.headers["content-type"].startswith("application/rss+xml")
            pg.goto(f"https://{H}/en/chirp?tab=guestbook")
            expect(pg.locator("#app-chirp .ch-feed .ch-v").first).to_be_visible()
            expect(pg.locator('#app-chirp [data-ch-f="guestbook"]')).to_have_attribute("aria-current", "page")
            continue
        link = pg.locator(f'#app-{app} a[data-sub="{app}"]')
        expect(link).to_have_attribute("href", feed_path)
        expect(link).to_be_visible()
        with pg.expect_navigation() as request:
            link.click()
        assert request.value.ok and request.value.headers["content-type"].startswith("application/rss+xml")
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS A14: direct Blog and Chirp RSS links work without JavaScript")

    if COOKIE:
        c = ctx_for(br, 375, cookie=COOKIE); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        # A7 guestbook counter
        open_win(pg, "/chirp?tab=guestbook")
        ta = pg.locator(".win.focus .ch-compose textarea"); ta.fill("Hallo")
        assert pg.locator(".win.focus .ch-compose .cnt").inner_text() == "5 / 500", "A7: counter"
        # A3 profile delete: a stacked danger sheet; "Behalten" keeps everything (nothing is deleted here)
        open_win(pg, "/profile")
        tabs = pg.locator(".win.focus .p3-tabs button")
        for i in range(tabs.count()):
            if tabs.nth(i).inner_text().strip() == "Einstellungen":
                tabs.nth(i).click(); break
        d = pg.locator(".win.focus [data-pf-delete]"); d.wait_for()
        d.click()
        ask = pg.locator(".shx.ask"); ask.wait_for()
        assert "Alle deine Daten" in ask.inner_text() and ask.locator(".acts:not(.two)").count() == 1, "A3: stacked delete sheet"
        shot(pg, "sweep-profile-delete-375.png")
        ask.locator("[data-x]").click(); pg.wait_for_timeout(200)
        assert pg.locator(".shx").count() == 0 and urlsplit(pg.url).path == "/profile", "A3: Behalten keeps the profile"
        me = pg.evaluate("fetch('/api/me').then(r => r.json())")
        assert me.get("user"), "still signed in after Behalten"
        # row 56 signed in: a tap on the account card opens the profile window
        open_win(pg, "/")
        pg.locator("[data-quick]").click(); card = pg.locator(".shx.qs a.acct"); card.wait_for()
        assert card.inner_text().startswith("Mein Profil"), card.inner_text()
        card.click(); pg.locator(".win.focus .pf").first.wait_for(timeout=10000)
        assert urlsplit(pg.url).path == "/profile" and pg.locator(".shx").count() == 0, pg.url
        # A2 signed in: the quick sheet shows the account and Abmelden opens the logout sheet (cancel)
        pg.locator("[data-quick]").click(); pg.locator(".shx.qs [data-qlogout]").click()
        lo = pg.locator(".shx.ask"); lo.wait_for()
        assert "Abmelden?" in lo.inner_text(), "logout asks first"
        lo.locator("[data-x]").click(); pg.wait_for_timeout(200)
        # A8: the logout address (GET) is the desktop with the logout sheet; Abbrechen keeps the session
        # (the GET answers 302 → /?logout=1, checked in e2e.mjs; a routed 302 is not followed by Chromium, so open the target)
        pg.goto(f"https://{H}/?logout=1", wait_until="load"); lo = pg.locator(".shx.ask"); lo.wait_for(timeout=10000)
        assert "Abmelden?" in lo.inner_text() and "logout=" not in pg.url, pg.url
        lo.locator("[data-x]").click(); pg.wait_for_timeout(200)
        assert pg.evaluate("fetch('/api/me').then(r => r.json()).then(j => !!j.user)"), "still signed in after Abbrechen"
        c.unroute_all(behavior="ignoreErrors"); c.close()
        print("PASS 375 signed in: guestbook counter, profile delete sheet (kept), logout sheet (cancelled), GET logout = NwebOS sheet")

    # #123 review round 1
    # (2) short laptop screen: the bigger Fünf window fits above the taskbar, its keyboard reachable by scrolling
    c = ctx_for(br, 1280); pg = c.new_page(); pg.set_viewport_size({"width": 1280, "height": 720}); pg.on("pageerror", lambda e: errs.append(str(e)))
    open_win(pg, "/")
    pg.locator("#startb").click(); pg.locator('#startm [data-open="five"]').click(); pg.wait_for_selector(".g-five .kb button")
    wb = pg.locator(".win.focus").bounding_box()
    assert wb["y"] + wb["height"] <= 720 - 36 + 1, ("Fünf window under the taskbar at 1280x720", wb)
    pg.locator('.g-five .kb [data-k="↵"]').scroll_into_view_if_needed(); kb = pg.locator('.g-five .kb [data-k="↵"]').bounding_box()
    assert kb["y"] + kb["height"] <= 720 - 36 + 1, ("Enter key reachable", kb)
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS 1280x720: Fünf fits above the taskbar, its keyboard is reachable")
    if COOKIE:
        # (1) a click on the sheet's text, then Esc: only the sheet closes, the window behind stays; Tab stays inside
        c = ctx_for(br, 1280, cookie=COOKIE); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        open_win(pg, "/profile")
        for i in range(pg.locator(".win.focus .p3-tabs button").count()):
            if pg.locator(".win.focus .p3-tabs button").nth(i).inner_text().strip() == "Einstellungen":
                pg.locator(".win.focus .p3-tabs button").nth(i).click(); break
        pg.locator(".win.focus [data-pf-delete]").click(); ask = pg.locator(".shx.ask"); ask.wait_for()
        ask.locator("h2").click(); pg.keyboard.press("Tab")
        assert pg.evaluate("document.querySelector('.shx').contains(document.activeElement)"), "Tab after a click on the text stays in the sheet"
        ask.locator("p").first.click(); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        assert pg.locator(".shx").count() == 0 and pg.locator('.win:not(.min)[aria-label="Mein Profil"], .win:not(.min) .pf').count() >= 1, "Esc closes the sheet only, the Profil window stays"
        c.unroute_all(behavior="ignoreErrors"); c.close()
        # (3) phone: Back with the sheet open closes the sheet
        c = ctx_for(br, 375, cookie=COOKIE); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        open_win(pg, "/chirp?tab=guestbook"); open_win(pg, "/profile")
        for i in range(pg.locator(".win.focus .p3-tabs button").count()):
            if pg.locator(".win.focus .p3-tabs button").nth(i).inner_text().strip() == "Einstellungen":
                pg.locator(".win.focus .p3-tabs button").nth(i).click(); break
        pg.locator(".win.focus [data-pf-delete]").click(); pg.locator(".shx.ask").wait_for()
        pg.go_back(); pg.wait_for_timeout(400)
        assert pg.locator(".shx").count() == 0 and pg.locator(".shbd").count() == 0, "Back closes the sheet"
        c.unroute_all(behavior="ignoreErrors"); c.close()
        print("PASS sheet: click on text + Esc closes only the sheet, Tab stays inside, Back closes it on the phone")
    assert not errs, errs
    br.close()

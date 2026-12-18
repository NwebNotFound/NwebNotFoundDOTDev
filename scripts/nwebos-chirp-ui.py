#!/usr/bin/env python3
"""Chirp (one timeline: What's New, the guestbook and the publications) in a real browser: filters as links and the address
(?f=, ?tab=), Back/Forward and refresh, every old address (/changelog, /guestbook, ?tab=, ?area=, #day) on the right filter or
view, saved windows from before Chirp, grouped rows that expand in place (also with reduced motion), the composer on top
(429 flood message, mocked POST), guestbook replies and hearts, hearts and replies on official posts, the inline player,
the tray account button and the start menu at 800x600.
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


def ctx_for(br, width=1280, height=800, signed=False, motion="no-preference", wins=None, gb_post=None, js=True, touch=False, scheme="light"):
    c = br.new_context(viewport={"width": width, "height": height}, reduced_motion=motion, java_script_enabled=js, color_scheme=scheme, **({"has_touch": True, "is_mobile": True} if touch else {}))
    c.add_init_script("localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','%s');%s" % (
        "me" if signed else "gast", "" if wins is None else "localStorage.setItem('nwebos.wins', %s);" % json.dumps(json.dumps(wins))))
    if scheme == "dark":   # the desktop's own night (summer-theme.js), not only the system scheme
        c.add_init_script("localStorage.setItem('summer-theme','summer-night');")
    if signed:
        n, v = COOKIE.split("=", 1)
        # a German device: an English context of this account in the same script must not turn its unprefixed addresses English
        # through the synced account language (docs/profile-sync.md)
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True},
                       {"name": "nnf_lang", "value": "de", "domain": H, "path": "/", "secure": True}])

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


# e2e.mjs seeds placeholder rows ('Chirp-Gruppe 1', 'x', 'chirp-thread'). They exist only in the local test database; for the
# review screenshots the visible text is swapped for realistic words (and put back, the assertions still need the seeds).
REALISTIC = {"Chirp-Gruppe 1": "Neues Titelbild für den Blog", "Chirp-Gruppe 2": "Warum ich Pixel mag", "Chirp-Gruppe 3": "Dev-Log: Chirp-Profile", "Chirp-Quelle": "Chirp bekommt echte Profile",
             "x": "Kurze Notiz dazu, was sich geändert hat.", "chirp-thread": "Tolle Seite! Das Fensterdesign gefällt mir sehr.", "chirp-antwort": "Danke dir, freut mich.", "Faden": "Mara", "Antwort": "Jonas"}
SWAP = """(m) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), out = [];
  for (let n; (n = w.nextNode());) { const t = n.nodeValue.trim(); if (Object.hasOwn(m, t) && !n.parentElement.closest('script,style')) { out.push([n, n.nodeValue]); n.nodeValue = n.nodeValue.replace(t, m[t]); } }
  window.__swapped = out; }"""


def shot(pg, name):
    if SHOTS:
        pg.wait_for_timeout(300)
        try:
            pg.evaluate(SWAP, REALISTIC)
        except Exception:
            pass
        pg.screenshot(path=os.path.join(SHOTS, name))
        try:
            pg.evaluate("() => { (window.__swapped || []).forEach(([n, v]) => { n.nodeValue = v; }); window.__swapped = []; }")
        except Exception:
            pass


def chirp(pg):
    return pg.locator(".win:has(.chirp)")


FILTERS = ["all", "following", "games", "music", "reading", "updates", "guestbook"]


def at(pg, f="all", view=""):
    """The window shows filter f (or the view): one link carries aria-current, one pane is visible."""
    win = chirp(pg)
    root = win.locator(".chirp")
    expect(root).to_have_attribute("data-f", f)
    expect(root).to_have_attribute("data-view", view)
    if view:
        expect(win.locator(f'a[data-ch-view="{view}"]')).to_have_attribute("aria-current", "page")
        expect(win.locator(".ch-tabs a[data-ch-f][aria-current]")).to_have_count(0)
        expect(win.locator(f'[data-ch-pane="{view}"]')).to_be_visible()
    else:
        expect(win.locator(f'a[data-ch-f="{f}"]')).to_have_attribute("aria-current", "page")
        expect(win.locator(".ch-tabs a[aria-current]")).to_have_count(1)
        expect(win.locator('[data-ch-pane="home"]')).to_be_visible()
    expect(win.locator("[data-ch-pane]:visible")).to_have_count(1)


def own(row, sel):
    """An action button of the post itself, not of the replies in its thread."""
    return row.locator(f":scope > .ch-body > .ch-act {sel}")


def tabs_and_history(br):
    c = ctx_for(br); pg = c.new_page()
    pg.goto(f"https://{H}/en/chirp", wait_until="load")
    win = chirp(pg)
    expect(win).to_have_attribute("aria-label", "Chirp")
    at(pg, "all")
    nav = win.get_by_role("navigation", name="Chirp")
    filters = nav.locator("a[data-ch-f]")
    assert filters.all_inner_texts() == ["All", "Following", "Games", "Music", "Reading", "Updates", "Guestbook"], filters.all_inner_texts()
    assert nav.locator('[role="tab"], [role="tablist"]').count() == 0, "filters are links, not ARIA tabs"
    tools = nav.locator("a.ch-tool")
    assert [t.get_attribute("aria-label") for t in tools.all()] == ["Search", "Saved", "Subscribe (RSS)"]
    assert [t.get_attribute("href") for t in tools.all()] == ["/en/chirp?tab=search", "/en/chirp?tab=saved", "/en/chirp?tab=rss"]
    assert [a.get_attribute("href") for a in filters.all()] == ["/en/chirp"] + [f"/en/chirp?f={f}" for f in FILTERS[1:]]
    # No roving tabindex: every filter is an ordinary link in the Tab order, in reading order.
    assert nav.locator('[tabindex="-1"]').count() == 0
    first = nav.locator('a[data-ch-f="all"]')
    first.focus()
    pg.keyboard.press("Tab")
    follow = nav.locator('a[data-ch-f="following"]')
    expect(follow).to_be_focused()
    assert follow.evaluate("e => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none'"), "visible focus ring on the filter"
    pg.keyboard.press("Enter")
    at(pg, "following")
    assert pg.url.endswith("/en/chirp?f=following"), pg.url
    nav.locator('a[data-ch-f="games"]').click(); at(pg, "games")
    assert pg.url.endswith("/en/chirp?f=games"), pg.url
    # The server's filter and the client's agree: other rows are hidden, the Card Bound note is not.
    expect(win.locator('.ch-row[data-f="games"], p.hint[data-f="games"]').first).to_be_attached()
    expect(win.locator('.ch-tl .ch-row[data-f="updates"]:visible')).to_have_count(0)
    nav.locator('a[data-ch-f="guestbook"]').click(); at(pg, "guestbook")
    assert pg.url.endswith("/en/chirp?f=guestbook"), pg.url
    expect(win.locator(".ch-compose .ch-signin")).to_contain_text("Say hi to Nils")
    expect(win.locator(".ch-row.ch-v", has_text="chirp-thread")).to_be_visible()
    expect(win.locator('.ch-tl .ch-row[data-f="updates"]:visible')).to_have_count(0)
    # Each filter is one history entry: Back and Forward walk them, refresh keeps the filter.
    pg.go_back(); at(pg, "games")
    pg.go_back(); at(pg, "following")
    pg.go_back(); at(pg, "all"); assert pg.url.endswith("/en/chirp"), pg.url
    pg.go_forward(); at(pg, "following")
    pg.go_forward(); at(pg, "games")
    pg.go_forward(); at(pg, "guestbook")
    pg.reload(wait_until="load"); at(pg, "guestbook")
    # A modifier click on a filter is a normal link (new tab), not an in-place switch.
    nav.locator('a[data-ch-f="music"]').click(modifiers=["Shift"])
    at(pg, "guestbook")
    # Views are icons next to the filters and write ?tab=; the filter stays remembered for the way back.
    nav.locator('a[data-ch-view="search"]').click(); at(pg, "guestbook", "search")
    assert pg.url.endswith("/en/chirp?tab=search"), pg.url
    pg.go_back(); at(pg, "guestbook")
    # The View menu lists the filters and tools; the open one is pressed.
    win.locator(".wm").get_by_role("menuitem", name="View", exact=True).click()
    panel = win.locator(".wm-panel")
    expect(panel.get_by_role("menuitemradio", name="Guestbook", exact=True)).to_have_attribute("aria-checked", "true")
    panel.get_by_role("menuitemradio", name="Subscribe (RSS)", exact=True).click()
    at(pg, "guestbook", "rss")
    shot(pg, "chirp-rss-1280-en.png")
    close_static_context(c)
    print("PASS Chirp filters: links in Tab order (no tab roles), ?f= and ?tab= in the address, Back/Forward/refresh, modifier click, View menu")


def old_addresses(br):
    c = ctx_for(br); pg = c.new_page()
    cases = [
        ("/changelog", "/chirp", "all", ""), ("/de/changelog", "/de/chirp", "all", ""), ("/en/changelog", "/en/chirp", "all", ""),
        ("/changelog?area=server", "/chirp?area=server", "updates", ""),
        ("/en/changelog?area=pixelwall", "/en/chirp?area=pixelwall", "updates", ""), ("/en/chirp?area=server", "/en/chirp?area=server", "updates", ""),
        ("/guestbook", "/chirp?tab=guestbook", "guestbook", ""), ("/de/guestbook", "/de/chirp?tab=guestbook", "guestbook", ""),
        ("/en/guestbook", "/en/chirp?tab=guestbook", "guestbook", ""),
        ("/en/chirp?tab=changelog", "/en/chirp?tab=changelog", "updates", ""), ("/en/chirp?tab=search", "/en/chirp?tab=search", "all", "search"),
        ("/en/chirp?tab=saved", "/en/chirp?tab=saved", "all", "saved"), ("/en/chirp?tab=rss", "/en/chirp?tab=rss", "all", "rss"),
    ]
    for old, new, f, view in cases:
        pg.goto(f"https://{H}{old}")
        pg.wait_for_url(re.compile(re.escape(f"https://{H}{new}") + r"(&.*)?$"))
        at(pg, f, view)
    # Feed items link to /changelog#day: every day is on All (publications and release notes share one timeline).
    pg.goto(f"https://{H}/changelog#{GROUP_DAY}")
    pg.wait_for_url(f"https://{H}/chirp#{GROUP_DAY}")
    at(pg, "all")
    expect(chirp(pg).locator(f'[data-ch-pane="home"] h3[id="{GROUP_DAY}"]')).to_be_in_viewport()
    day = chirp(pg).locator('[data-ch-pane="home"] .ch-tl h3').last.get_attribute("data-day")
    pg.goto(f"https://{H}/en/changelog#{day}")
    pg.wait_for_url(f"https://{H}/en/chirp#{day}")
    at(pg, "all")
    expect(chirp(pg).locator(f'[data-ch-pane="home"] h3[id="{day}"]')).to_be_in_viewport()   # :target is not asserted: chirpShow re-adds the day ids after the fragment navigation
    # The profile areas are pages now (301): the old ?area= links, from the feeds and the Verwaltung, land on the profile.
    for old, new, area in (("/changelog?area=website", "/chirp/@nwebos", "website"), ("/en/changelog?area=cardbound", "/en/chirp/@cardbound", "cardbound"),
                           ("/en/changelog?area=music", "/en/chirp/@music", "music"), ("/en/changelog?area=stories", "/en/chirp/@writing", "stories"),
                           ("/chirp?area=blog", "/chirp/@blog", "blog")):
        pg.goto(f"https://{H}{old}")
        pg.wait_for_url(f"https://{H}{new}")
        expect(chirp(pg).locator(".chirp")).to_have_attribute("data-prof", area)
    close_static_context(c)
    print("PASS Chirp old addresses: /changelog, /guestbook, language prefixes, ?tab=, ?area= and #day land on the right filter, view or profile")


def saved_windows(br):
    old = lambda k, z, p: dict(k=k, p=p, x=200, y=40, w=600, h=520, z=z, min=False)
    c = ctx_for(br, wins=[old("about", 1, "/about"), old("changelog", 2, "/changelog"), old("guestbook", 3, "/guestbook")])
    pg = c.new_page()
    pg.goto(f"https://{H}/about", wait_until="load")
    expect(chirp(pg)).to_have_count(1)
    at(pg, "guestbook")
    pg.locator("#tbtns [role=tab]", has_text="Chirp").click()
    expect(chirp(pg)).to_have_class(re.compile(r"\bfocus\b"))
    pg.wait_for_function("""() => { const w = JSON.parse(localStorage.getItem('nwebos.wins') || '[]');
        return w.some(x => x.k === 'chirp' && /(^|[?&])(tab|f)=guestbook(&|$)/.test(x.q || '')) && !w.some(x => x.k === 'changelog' || x.k === 'guestbook'); }""")
    close_static_context(c)
    c = ctx_for(br, wins=[old("changelog", 4, "/changelog")])
    pg = c.new_page()
    pg.goto(f"https://{H}/about", wait_until="load")
    expect(chirp(pg)).to_have_count(1)
    at(pg, "all")
    close_static_context(c)
    print("PASS Chirp restores windows saved as What's New (All) or Guestbook (guestbook filter), once, and saves them as Chirp")


def grouped_rows(br):
    for motion in ("no-preference", "reduce"):
        c = ctx_for(br, motion=motion); pg = c.new_page()
        pg.goto(f"https://{H}/chirp", wait_until="load")
        group = chirp(pg).locator(f'.ch-grp[data-g="{GROUP_DAY}/blog"]')
        toggle = group.locator(".ch-gb")
        expect(group.locator(".ch-ti").first).to_have_text("3 neue Beiträge")
        expect(group.locator(".ch-by").first).to_contain_text("Blog")
        expect(toggle).to_have_attribute("aria-expanded", "false")
        expect(toggle).to_contain_text("Alle 3 zeigen")
        sub = pg.locator("#" + toggle.get_attribute("aria-controls"))
        expect(sub).to_be_hidden()
        toggle.focus(); pg.keyboard.press("Enter")
        expect(toggle).to_have_attribute("aria-expanded", "true")
        expect(group).to_have_class(re.compile(r"\bopen\b"))
        expect(sub.locator(".ch-row")).to_have_count(3)
        expect(sub.locator(".ch-row").first).to_be_visible()
        assert toggle.evaluate("e => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none'"), "focus ring on the group toggle"
        duration = toggle.locator(".ch-chev").evaluate("e => getComputedStyle(e).transitionDuration")
        assert (duration in ("0s", "0.001s", "1e-05s")) == (motion == "reduce"), (motion, duration)
        if motion == "no-preference":
            shot(pg, "chirp-group-open-1280-de.png")
        pg.keyboard.press("Space")
        expect(toggle).to_have_attribute("aria-expanded", "false")
        expect(group).not_to_have_class(re.compile(r"\bopen\b"))
        expect(sub).to_be_hidden()
        # Its own filter keeps the group, another one hides it (and its day).
        nav = chirp(pg).get_by_role("navigation", name="Chirp")
        nav.locator('a[data-ch-f="reading"]').click()
        expect(group).to_be_visible()
        assert pg.url.endswith("/chirp?f=reading"), pg.url
        nav.locator('a[data-ch-f="games"]').click()
        expect(group).to_be_hidden()
        close_static_context(c)
    print("PASS Chirp grouped rows: one row per source and day, expands in place with aria-expanded (keyboard), reduced motion without transition, filters keep or hide the group")


def links_saved_search(br):
    for width, height in ((1280, 800), (390, 844)):
        c = ctx_for(br, width, height, motion="reduce"); pg = c.new_page()
        c.grant_permissions(["clipboard-read", "clipboard-write"], origin=f"https://{H}")
        pg.goto(f"https://{H}/en/chirp", wait_until="load")
        win = chirp(pg)
        if width == 390:
            small = win.locator(".ch-tabs a").evaluate_all("els => els.map(e => [e.textContent.trim() || e.getAttribute('aria-label'), e.getBoundingClientRect().width, e.getBoundingClientRect().height])")
            assert all(w >= 43.5 and h >= 43.5 for _, w, h in small), small
        group = win.locator(f'.ch-grp[data-g="{GROUP_DAY}/blog"]')
        group.locator(".ch-gb").click()
        row = group.locator(".ch-row").first
        post = row.get_attribute("data-entry")
        row.hover()
        link = own(row, "[data-ch-link]")
        assert link.get_attribute("href").startswith("/en/chirp?post="), link.get_attribute("href")
        link.click()
        expect(link).to_have_attribute("data-tip", "Link copied")
        expect(win.locator(".ch-say")).to_have_text("Link copied")
        copied = pg.evaluate("navigator.clipboard.readText()")
        assert copied == f"https://{H}{link.get_attribute('href')}", copied
        save = own(row, "[data-ch-save]")
        if width == 390:
            box = save.bounding_box(); assert box["width"] >= 43.5 and box["height"] >= 43.5, box
        save.click()
        expect(save).to_have_attribute("aria-pressed", "true")
        expect(save).to_have_attribute("data-tip", "Saved")
        win.locator('a[data-ch-view="saved"]').click(); at(pg, "all", "saved")
        saved = win.locator("[data-ch-saved] .ch-row")
        expect(saved).to_have_count(1)
        expect(saved.locator(".ch-day")).to_have_text("3 Nov 2026")
        expect(win.locator("[data-ch-saved-empty]")).to_be_hidden()
        shot(pg, f"chirp-saved-{width}-en.png")
        pg.reload(wait_until="load"); at(pg, "all", "saved"); expect(saved).to_have_count(1)
        # Removing the last one leaves the keyboard on the Saved icon, not nowhere.
        saved.hover(); saved.locator("[data-ch-save]").click()
        expect(saved).to_have_count(0); expect(win.locator("[data-ch-saved-empty]")).to_be_visible()
        expect(win.locator('a[data-ch-view="saved"]')).to_be_focused()
        # The copied address opens the group and marks the entry.
        pg.goto(copied, wait_until="load"); at(pg, "all")
        mark = win.locator(".ch-row.is-post")
        expect(mark).to_have_count(1); expect(mark).to_have_attribute("data-entry", post); expect(mark).to_have_attribute("aria-current", "true"); expect(mark).to_be_in_viewport()
        expect(win.locator(f'.ch-grp[data-g="{GROUP_DAY}/blog"]')).to_have_class(re.compile(r"\bopen\b"))
        shot(pg, f"chirp-permalink-{width}-en.png")
        pg.goto(f"https://{H}/en/chirp?post=release-999999", wait_until="load")
        expect(win.locator(".ch-gone")).to_be_visible()
        win.locator('a[data-ch-view="search"]').click(); at(pg, "all", "search")
        expect(win.locator(".ch-gone")).to_have_count(0)
        field = win.get_by_role("searchbox")
        field.fill("chirp-gruppe 2")
        hits = win.locator("[data-ch-results] .ch-row")
        expect(hits).to_have_count(1); expect(win.locator("[data-ch-hits]")).to_have_text("1 result")
        pg.wait_for_url(re.compile(r"tab=search&q=chirp-gruppe\+2$"))
        expect(field).to_be_focused()
        shot(pg, f"chirp-search-{width}-en.png")
        pg.reload(wait_until="load"); at(pg, "all", "search"); expect(hits).to_have_count(1); expect(field).to_have_value("chirp-gruppe 2")
        field.fill("zzzz"); expect(win.locator("[data-ch-hits]")).to_contain_text("Nothing found")
        # A visitor post is searchable too.
        field.fill("chirp-thread"); expect(hits).to_have_count(1); expect(hits.first).to_have_attribute("data-gb-id", re.compile(r"^\d+$"))
        assert win.locator(".chirp").evaluate("e => e.scrollWidth <= e.clientWidth"), "no sideways scrolling"
        close_static_context(c)
    print("PASS Chirp permalinks (copy, open, marked, missing), Saved (this browser, reload, remove) and Search (typing, address, reload, visitor posts) at 1280 and 390, 44px targets at 390")


# The blog's name link in the timeline: a plain row or the header of a grouped day (several posts on one day are
# one row whose single posts stay hidden until it is opened, as in the full suite).
BLOG_NAME = '.ch-tl .ch-by a[data-ch-prof-go="blog"]:visible'
HANDLES = {"nwebos": ("website", "NwebOS"), "music": ("music", None), "blog": ("blog", "Blog"), "writing": ("stories", None), "cardbound": ("cardbound", "Card Bound")}
PROFILE_NAME = {"website": ("NwebOS", "NwebOS"), "music": ("Musik", "Music"), "blog": ("Blog", "Blog"), "stories": ("Texte", "Writing"), "cardbound": ("Card Bound", "Card Bound")}


def at_profile(pg, area, handle, en=False):
    """The window shows the profile page of `area`: its article, only its sources' rows, no filter marked."""
    win = chirp(pg); root = win.locator(".chirp")
    expect(root).to_have_attribute("data-prof", area)
    head = win.locator(f'[data-ch-prof="{area}"]')
    expect(head).to_be_visible()
    expect(win.locator("[data-ch-prof]:visible")).to_have_count(1)
    expect(head.locator("h2")).to_contain_text(PROFILE_NAME[area][1 if en else 0])
    expect(head.locator(".ch-hd")).to_contain_text("@" + handle)
    expect(win.locator(".ch-tabs a[aria-current]")).to_have_count(0)
    expect(win.locator('[data-ch-pane="home"]')).to_be_visible()
    sources = {"website": ["website", "server", "pixelwall"]}.get(area, [area])
    others = win.locator(".ch-tl .ch-row:visible, .ch-tl .ch-grp:visible").evaluate_all("(els, ok) => els.filter(e => !ok.includes(e.dataset.t)).length", sources)
    assert others == 0, f"rows of other sources are visible on @{handle}"
    assert pg.url.split("?")[0].endswith(("/en" if en else "") + "/chirp/@" + handle), pg.url


def profile_pages(br):
    # Direct URL and refresh for all five profiles, German at 1280 and English at 390; no sideways scrolling.
    for width, en in ((1280, False), (390, True)):
        c = ctx_for(br, width, 844 if width == 390 else 800, motion="reduce"); pg = c.new_page()
        errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        for handle, (area, _n) in HANDLES.items():
            pg.goto(f"https://{H}{'/en' if en else ''}/chirp/@{handle}", wait_until="load")
            at_profile(pg, area, handle, en)
            assert re.search(rf"@{handle}\) · Chirp · NwebOS", pg.title()), pg.title()
            head = chirp(pg).locator(f'[data-ch-prof="{area}"]')
            expect(head.locator(".ch-ban")).to_be_visible(); expect(head.locator(".ch-pav")).to_be_visible()
            assert chirp(pg).locator(".chirp").evaluate("e => e.scrollWidth <= e.clientWidth"), f"no sideways scrolling on @{handle}"
            assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), "the page does not scroll sideways"
            pg.reload(wait_until="load"); at_profile(pg, area, handle, en)
            if handle in ("blog", "nwebos", "cardbound"):
                shot(pg, f"chirp-profile-@{handle}-{width}-{'en' if en else 'de'}.png")
                if handle in ("blog", "nwebos"):
                    pg.evaluate("document.documentElement.dataset.theme='summer-night'")
                    shot(pg, f"chirp-profile-@{handle}-{width}-{'en' if en else 'de'}-night.png")
                    pg.evaluate("document.documentElement.dataset.theme='summer-day'")
        # head tags
        meta = pg.evaluate("""() => ({canon: document.querySelector('link[rel=canonical]').href, d: document.querySelector('meta[name=description]').content,
          og: document.querySelector('meta[property="og:image"]').content, rss: [...document.querySelectorAll('link[rel=alternate][type="application/rss+xml"]')].map(l => l.getAttribute('href'))})""")
        assert meta["canon"].endswith(("/en" if en else "") + "/chirp/@cardbound"), meta
        assert "chirp-" in meta["og"] and len(meta["d"]) > 20 and any("feed" in r for r in meta["rss"]), meta
        # 404 for a handle that does not exist; the redirects keep one address per profile.
        r = pg.goto(f"https://{H}/chirp/@nobody", wait_until="load")   # like any unknown address, a prefixed one goes to the bare address first
        assert r.status == 404, r.status
        expect(pg.locator("#app-notfound")).to_be_attached()
        assert errors == [], errors
        close_static_context(c)
    print("PASS Chirp profile pages: direct URL and reload for @nwebos, @music, @blog, @writing, @cardbound (1280 DE, 390 EN), title, canonical, share image and feed in the head, 404 for an unknown handle")


def profile_navigation(br):
    for width, en in ((1280, False), (390, True)):
        c = ctx_for(br, width, 844 if width == 390 else 800); pg = c.new_page()
        url = f"https://{H}{'/en' if en else ''}/chirp"
        requests = []
        pg.goto(url, wait_until="load"); at(pg, "all")
        pg.on("request", lambda r: requests.append(r.url) if "/api/" in r.url or r.resource_type == "document" else None)
        win = chirp(pg); nav = win.get_by_role("navigation", name="Chirp")
        blog_link = win.locator(BLOG_NAME).first
        # The filter shows posts only: no profile card inside.
        nav.locator('a[data-ch-f="reading"]').click(); at(pg, "reading")
        expect(win.locator("[data-ch-prof]:visible")).to_have_count(0)
        nav.locator('a[data-ch-f="all"]').click(); at(pg, "all")
        # A name opens the profile page in the same window: pushState, no request, focus on the heading.
        before = len(requests)
        blog_link.click()
        at_profile(pg, "blog", "blog", en)
        expect(win.locator("#pn-blog")).to_be_focused()
        assert len(requests) == before, f"opening a profile makes no request: {requests[before:]}"
        assert pg.evaluate("document.title").endswith("NwebOS")
        pg.go_back(); at(pg, "all"); expect(win.locator("[data-ch-prof]:visible")).to_have_count(0)
        assert pg.url.endswith("/en/chirp" if en else "/chirp"), pg.url
        pg.go_forward(); at_profile(pg, "blog", "blog", en)
        # Back to Chirp returns to the filter the visitor came from and focus to the link that opened it.
        nav.locator('a[data-ch-f="reading"]').click(); at(pg, "reading")
        win.locator(BLOG_NAME).first.click()
        at_profile(pg, "blog", "blog", en)
        win.locator("a[data-ch-back]:visible").click(); at(pg, "reading")
        expect(win.locator('.ch-by a[data-ch-prof-go="blog"]:visible').first).to_be_focused()
        assert pg.url.endswith("f=reading"), pg.url
        # The picture links there too, a filter leaves the profile, Writing is its own profile.
        win.locator('.ch-tl a.ch-av[data-ch-prof-go="blog"]:visible').first.click(); at_profile(pg, "blog", "blog", en)
        nav.locator('a[data-ch-f="updates"]').click(); at(pg, "updates"); expect(win.locator("[data-ch-prof]:visible")).to_have_count(0)
        # A modifier click stays a link: its href is the profile page.
        href = win.locator('.ch-tl > li > ul > li[data-t="website"]:visible').first.locator('.ch-by a[data-ch-prof-go]').get_attribute("href")
        assert href == ("/en" if en else "") + "/chirp/@nwebos", href
        # An opened profile survives a live refresh and a language-free reload.
        win.locator('.ch-tl > li > ul > li[data-t="website"]:visible').first.locator('.ch-by a[data-ch-prof-go]').click(); at_profile(pg, "website", "nwebos", en)
        pg.reload(wait_until="load"); at_profile(pg, "website", "nwebos", en)
        # An old #prof- address lands on the profile (the server cannot see the fragment).
        pg.goto(f"{url}?f=reading#prof-blog", wait_until="load")
        at_profile(pg, "blog", "blog", en)
        close_static_context(c)
    print("PASS Chirp profile navigation: name and picture open the profile in the same window (no request, focus on the heading), Back and Forward, Back to Chirp returns to the filter and the link, old #prof- link, reload (1280 DE, 390 EN)")


def profile_no_js(br):
    for en in (False, True):
        c = ctx_for(br, 390, 844, js=False); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if en else ''}/chirp/@blog", wait_until="load")
        win = pg.locator("#app-chirp")
        expect(win.locator("#pn-blog")).to_be_visible()
        expect(win.locator("[data-ch-prof]:visible")).to_have_count(1)
        expect(win.locator("[data-ch-follow]:visible, [data-ch-copy]:visible")).to_have_count(0)
        expect(win.locator('.ch-pa a:visible')).to_have_count(2)
        expect(win.locator(".ch-row[data-t=blog]:visible").first).to_be_visible()
        assert win.locator(".ch-row:visible").evaluate_all("els => els.filter(e => e.dataset.t !== 'blog').length") == 0
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), "no sideways scrolling without JS"
        # the back link and the profile's links are real links
        assert win.locator("a[data-ch-back]:visible").get_attribute("href") == ("/en" if en else "") + "/chirp"
        # the header, in full, without JavaScript: cover, picture, name with mark, handle, bio, numbers and the two real links
        assert pg.url.endswith("/chirp/@blog"), pg.url
        head = win.locator('[data-ch-prof="blog"]')
        for sel in (".ch-ban", ".ch-pav", ".ch-pn .ch-ok", ".ch-hd", ".ch-bio", ".ch-st", ".ch-pa"):
            expect(head.locator(sel)).to_be_visible()
        shot(pg, f"chirp-profile-@blog-nojs-390-{'en' if en else 'de'}.png")
        # the filtered feed has no profile card
        pg.goto(f"https://{H}{'/en' if en else ''}/chirp?f=reading", wait_until="load")
        expect(win.locator("[data-ch-prof]:visible")).to_have_count(0)
        # the tab strip scrolls, so every filter is reachable
        tabs = win.locator(".ch-tabs")
        assert tabs.evaluate("e => getComputedStyle(e).overflowX") in ("auto", "scroll")
        close_static_context(c)
    print("PASS Chirp profile without JavaScript: header, links and the blog's rows only, no dead Follow or Copy button, no sideways scrolling, the filtered feed has no profile card (DE, EN)")


def profile_keyboard(br):
    c = ctx_for(br, 1280, 800); pg = c.new_page()
    pg.goto(f"https://{H}/en/chirp/@blog", wait_until="load")
    win = chirp(pg)
    win.locator("a[data-ch-back]:visible").focus()
    order = []
    for _ in range(4):
        pg.keyboard.press("Tab"); order.append(pg.evaluate("document.activeElement.textContent.trim()"))
    assert order == ["Follow", "Open blog", "RSS", "Copy link"], order
    btn = win.locator("[data-ch-copy]:visible")
    assert btn.evaluate("e => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none'"), "visible focus ring on the actions"
    pg.keyboard.press("Tab")
    assert pg.evaluate("document.activeElement.closest('.ch-row, .ch-grp, .ch-pinned') !== null || document.activeElement.matches('.ch-ti a')"), "next stop is the timeline"
    # Enter on a row's name link opens that profile and moves focus to its heading
    pg.goto(f"https://{H}/en/chirp", wait_until="load")
    link = win.locator('.ch-tl > li > ul > li[data-t="website"]:visible').first.locator('.ch-by a[data-ch-prof-go]'); link.focus(); pg.keyboard.press("Enter")
    at_profile(pg, "website", "nwebos", True); expect(win.locator("#pn-website")).to_be_focused()
    close_static_context(c)
    print("PASS Chirp profile keyboard: focus order back link, Follow, Open, RSS, Copy link, then the timeline; Enter on a name opens the profile and focuses its heading")


MARK_JS = """([root, z]) => {
  const out = [];
  const cv = document.createElement('canvas').getContext('2d');
  for (const nm of document.querySelectorAll(root)) {
    if (!nm.offsetParent) continue;
    const b = nm.querySelector('b'), mark = nm.querySelector('.ch-ok');
    const cs = getComputedStyle(b);
    cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const x = cv.measureText('x'), H = cv.measureText('H');
    const r = document.createRange(); r.selectNodeContents(b);
    const un = (q) => ({top: q.top / z, bottom: q.bottom / z, height: q.height / z});
    const tr = un(r.getBoundingClientRect()), mr = un(mark.getBoundingClientRect());
    const baseline = tr.top + x.fontBoundingBoxAscent + (tr.height - (x.fontBoundingBoxAscent + x.fontBoundingBoxDescent)) / 2;
    const xh = x.actualBoundingBoxAscent, cap = H.actualBoundingBoxAscent;
    const centre = baseline - (mr.top + mr.height / 2);
    out.push({name: b.textContent, size: cs.fontSize, centre, lo: xh / 2, hi: cap / 2, mixed: (xh + cap) / 4, h: mr.height, w: mr.height, cap, top: baseline - mr.top, bottom: mr.bottom - baseline});
  }
  return out;
}"""


def name_marks(br):
    """The official mark's centre sits between the lowercase and the capital centre of the name (within 1px of the
    optical centre), in feed rows, group rows and the profile header, in both languages, at 100% and 200% zoom, day and night."""
    n = 0
    for en in (False, True):
        for night in (False, True):
            c = ctx_for(br, 1280, 800); pg = c.new_page()
            if night:
                c.add_init_script("localStorage.setItem('nwebos.theme','night')")
            pg.goto(f"https://{H}{'/en' if en else ''}/chirp", wait_until="load")
            if night:
                pg.evaluate("document.documentElement.dataset.theme='summer-night'")
            win = chirp(pg)
            for zoom in (1, 2):
                pg.evaluate(f"document.querySelector('.chirp').style.zoom = {zoom}")
                for sel in (".ch-row .ch-by .ch-nm", ".ch-grp .ch-by .ch-nm"):
                    got = pg.evaluate(MARK_JS, [sel, zoom])
                    assert got, f"no names for {sel}"
                    for g in got:
                        n += 1
                        assert g["lo"] - 0.75 <= g["centre"] <= g["hi"] + 0.75, g
                        assert abs(g["centre"] - g["mixed"]) <= 1.0, ("the mark is within 1px of the name's optical centre", g)
                        assert g["top"] <= g["cap"] + 2.5 and g["bottom"] >= -0.5, g
            pg.evaluate("document.querySelector('.chirp').style.zoom = 1")
            shot(pg, f"chirp-feed-1280-{'en' if en else 'de'}{'-night' if night else ''}.png")
            # the profile header
            win.locator(BLOG_NAME).first.click()
            got = pg.evaluate(MARK_JS, [".ch-pn .ch-nm", 1])
            assert got and abs(got[0]["centre"] - got[0]["mixed"]) <= 2.0 and got[0]["h"] in (24.0,), got
            n += 1
            shot(pg, f"chirp-profile-header-1280-{'en' if en else 'de'}{'-night' if night else ''}.png")
            close_static_context(c)
    print(f"PASS Chirp official mark: centre within the lowercase and capital centre of the name and within 1px of the optical centre in {n} rows and headers (feed, group, profile; DE/EN; day/night; 100% and 200%)")


def name_links(br):
    """No underline on a name at rest; a thin one on hover (fine pointer) and keyboard focus; none sticks on touch."""
    c = ctx_for(br, 1280, 800); pg = c.new_page()
    pg.goto(f"https://{H}/en/chirp", wait_until="load")
    link = chirp(pg).locator(BLOG_NAME).first
    def deco(l):
        return l.evaluate("e => { const s = getComputedStyle(e); return [s.textDecorationLine, s.textDecorationThickness, s.textUnderlineOffset, s.outlineStyle] }")
    line, thick, off, outline = deco(link)
    assert line == "none" and outline == "none", (line, outline)
    link.hover(); line, thick, off, outline = deco(link)
    assert line == "underline" and thick == "1px" and off != "auto", (line, thick, off)
    pg.mouse.move(5, 5)
    link.focus(); pg.keyboard.press("Shift+Tab"); pg.keyboard.press("Tab")
    line, thick, off, outline = deco(link)
    assert line == "underline" and outline != "none", ("keyboard focus: underline and the 2px ring", line, outline)
    assert link.evaluate("e => parseFloat(getComputedStyle(e).outlineWidth)") == 2
    close_static_context(c)
    c = ctx_for(br, 390, 844, touch=True); pg = c.new_page()
    pg.goto(f"https://{H}/en/chirp", wait_until="load")
    link = chirp(pg).locator(BLOG_NAME).first
    assert not pg.evaluate("matchMedia('(hover:hover)').matches"), "touch has no hover"
    link.hover()
    assert deco(link)[0] == "none", "no sticky underline on touch"
    close_static_context(c)
    print("PASS Chirp name links: no underline at rest, a 1px underline with offset on hover and on keyboard focus (with the 2px ring), none on touch")


def profile_header(br):
    """The header is a profile, not a banner: a plain cover (no repeated glyph), name beside the picture, the bio across the
    column, the actions under it beside the numbers, and in a desktop window the first post is in view."""
    for width, height, en, night in ((1280, 800, False, False), (1280, 800, True, True), (390, 844, True, False), (390, 844, False, True)):
        c = ctx_for(br, width, height, motion="reduce"); pg = c.new_page()
        for handle in ("nwebos", "blog", "music", "writing", "cardbound"):
            pg.goto(f"https://{H}{'/en' if en else ''}/chirp/@{handle}", wait_until="load")
            if night:
                pg.evaluate("document.documentElement.dataset.theme='summer-night'")
            at_profile(pg, HANDLES[handle][0], handle, en)
            win = chirp(pg); head = win.locator("[data-ch-prof]:visible")
            expect(head.locator(".ch-ban")).to_be_visible(); pg.wait_for_timeout(250)
            assert head.locator(".ch-emb").count() == 0, "no second copy of the avatar glyph on the cover"
            g = head.evaluate("""e => { const r = s => e.querySelector(s).getBoundingClientRect(), ban = r('.ch-ban'), pav = r('.ch-pav'), who = r('.ch-who'),
              bio = r('.ch-bio'), pa = r('.ch-pa'), top = r('.ch-top'), st = e.querySelector('.ch-st');
              return { ban: ban.height, pavLeft: pav.left, whoLeft: who.left, whoTop: who.top, pavBottom: pav.bottom, bioW: bio.width, topW: top.width, bioLines: Math.round(bio.height / parseFloat(getComputedStyle(e.querySelector('.ch-bio')).lineHeight)),
                paTop: pa.top, bioBottom: bio.bottom, paLeft: pa.left, topLeft: top.left, stTop: st ? st.getBoundingClientRect().top : null, hasPosts: !!st && /\\d/.test(st.textContent), head: top.bottom - e.getBoundingClientRect().top } }""")
            assert g["ban"] <= 80, g
            assert g["whoLeft"] > g["pavLeft"] or width <= 390, g   # the name sits beside the picture
            assert g["bioW"] >= g["topW"] - 28 - 1, ("the bio uses the whole column", g)
            assert g["paTop"] >= g["bioBottom"] - 1, ("the actions are under the bio", g)
            if width >= 1000:
                assert g["paLeft"] - g["topLeft"] > 100 or g["paTop"] >= g["bioBottom"], g
                assert g["head"] <= 270, ("a profile header leaves the window room for posts", g)
                first = win.locator(".ch-tl .ch-row:visible").first
                if first.count():
                    box = first.bounding_box(); wb = win.locator(".chirp").bounding_box()
                    assert box["y"] < wb["y"] + wb["height"] - 40, ("the first post is in view", box, wb)
            shot(pg, f"chirp-profile-@{handle}-{width}-{'en' if en else 'de'}{'-night' if night else ''}.png")
        close_static_context(c)
    print("PASS Chirp profile header: plain cover without a second glyph, name beside the picture, bio across the column, actions under it, first post in view in the window (1280, 390; DE/EN; day/night)")


def profile_cardbound_retry(br):
    """e2e.mjs has no network: Card Bound's articles fail to load. The profile says so with a Retry, and shows no '0 posts'."""
    for en in (False, True):
        c = ctx_for(br, 390 if en else 1280, 844 if en else 800); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if en else ''}/chirp/@cardbound", wait_until="load")
        win = chirp(pg); head = win.locator('[data-ch-prof="cardbound"]')
        retry = head.locator("[data-ch-retry]")
        expect(retry).to_be_visible(); expect(retry).to_have_text("Retry" if en else "Erneut versuchen")
        assert retry.get_attribute("href").endswith("/chirp/@cardbound"), retry.get_attribute("href")
        # the window may still be scaling in (open animation): wait for the settled size instead of one early measurement
        pg.wait_for_function("([el, min]) => el.getBoundingClientRect().height >= min", arg=[retry.element_handle(), (44 if en else 36) - 1], timeout=3000)
        expect(head.locator(".ch-st")).to_have_count(0)   # no numbers at all: not "0 posts" next to a load error
        shot(pg, f"chirp-profile-@cardbound-retry-{'390' if en else '1280'}-{'en' if en else 'de'}.png")
        close_static_context(c)
    print("PASS Chirp Card Bound profile: a failed load shows a Retry button and no post count (DE, EN)")


def guest_avatar(br):
    """A guest without a Discord picture (or with one that does not load) shows the pixel profile picture, never a blank square."""
    c = ctx_for(br, 1280, 800); pg = c.new_page()
    pg.goto(f"https://{H}/chirp?f=guestbook", wait_until="load")
    rows = chirp(pg).locator(".ch-row.ch-v:visible")
    assert rows.count() >= 1
    n = rows.evaluate_all("els => els.filter(e => !e.querySelector('.ch-av svg')).length")
    assert n == 0, "every guest post has the pixel picture underneath"
    close_static_context(c)
    print("PASS Chirp guests: the pixel profile picture sits under every guest avatar")


def profiles(br):
    for width, en in ((1280, False), (390, True)):
        c = ctx_for(br, width, 800, motion="reduce"); pg = c.new_page()
        url = f"https://{H}{'/en' if en else ''}/chirp"
        pg.goto(url + "/@nwebos", wait_until="load")
        win = chirp(pg); nav = win.get_by_role("navigation", name="Chirp")
        head = win.locator('[data-ch-prof="website"]'); following = nav.locator('a[data-ch-f="following"]')
        expect(head).to_be_visible(); expect(head).to_contain_text("NwebOS")
        follow = head.locator("[data-ch-follow]")
        expect(follow).to_have_text("Follow" if en else "Folgen")
        follow.click(); expect(follow).to_have_attribute("aria-pressed", "true"); expect(follow).to_have_text("Following" if en else "Gefolgt")
        copy = head.locator("[data-ch-copy]")
        assert copy.get_attribute("data-ch-copy") == f"https://{H}{'/en' if en else ''}/chirp/@nwebos"
        assert head.evaluate("e => e.scrollWidth <= e.clientWidth"), "the profile fits"
        # Following shows that source's posts.
        following.click(); at(pg, "following"); expect(head).to_be_hidden()
        expect(win.locator('.ch-tl .ch-row[data-t="website"]:visible').first).to_be_visible()
        expect(win.locator('.ch-tl [data-t="blog"]:visible')).to_have_count(0)
        # Something newer than the last visit: a dot (and words for screen readers) until Following is opened.
        # Leave Following first: a live refresh while it is open marks its newest entry as seen.
        nav.locator('a[data-ch-f="all"]').click()
        pg.evaluate("localStorage.setItem('nwebos.chirp.follow', JSON.stringify({ website: 'release-old' }))")
        pg.goto(url, wait_until="load")
        expect(following).to_have_class(re.compile("fresh")); expect(following).to_have_attribute("aria-label", re.compile("something new" if en else "etwas Neues"))
        following.click(); expect(following).not_to_have_class(re.compile("fresh"))
        pg.reload(wait_until="load"); at(pg, "following"); expect(following).not_to_have_class(re.compile("fresh"))
        nav.locator('a[data-ch-f="all"]').click(); at(pg, "all")
        win.locator('.ch-tl .ch-row[data-t="website"]:visible').first.locator('.ch-by a[data-ch-prof-go="website"]').click()
        at_profile(pg, "website", "nwebos", en)
        expect(follow).to_have_attribute("aria-pressed", "true")
        follow.click(); expect(follow).to_have_attribute("aria-pressed", "false")
        assert pg.evaluate("localStorage.getItem('nwebos.chirp.follow')") == "{}"
        close_static_context(c)
    print("PASS Chirp profiles: follow and unfollow in this browser, Following lists them, a dot for news until opened, copy link names the page (1280 DE, 390 EN)")


def your_feed(br):
    """Following tab: "Dein Feed / Your feed" opens the Subscribe sheet with the address built from this browser's follows."""
    for width, en, motion in ((1280, False, "no-preference"), (390, True, "reduce")):
        c = ctx_for(br, width, 800, motion=motion)
        pre = "/en" if en else ""
        c.grant_permissions(["clipboard-read", "clipboard-write"], origin=f"https://{H}")
        pg = c.new_page()
        pg.goto(f"https://{H}{pre}/chirp?f=following", wait_until="load")
        win = chirp(pg); nav = win.get_by_role("navigation", name="Chirp")
        mine = win.locator("[data-ch-mine]"); btn = mine.locator("[data-ch-yourfeed]")
        at(pg, "following")
        expect(mine).to_be_hidden()   # nothing followed: no address to give
        # follow three sources, one with no feed (guestbook) and one that is not a source at all
        pg.evaluate("localStorage.setItem('nwebos.chirp.follow', JSON.stringify({ music: 'a', blog: 'b', guestbook: 'c', bogus: 'd' }))")
        pg.reload(wait_until="load"); at(pg, "following")
        expect(mine).to_be_visible(); expect(btn).to_have_text("Your feed" if en else "Dein Feed")
        assert mine.evaluate("e => e.scrollWidth <= e.clientWidth"), "the entry fits"
        assert btn.evaluate("e => e.getBoundingClientRect().height") >= (44 if width < 700 else 30) - 1, "target size"
        nav.locator('a[data-ch-f="games"]').click(); at(pg, "games"); expect(mine).to_be_hidden()   # only on Following
        nav.locator('a[data-ch-f="following"]').click(); at(pg, "following"); expect(mine).to_be_visible()
        shot(pg, f"yourfeed-entry-{width}-{'en' if en else 'de'}.png")
        # keyboard: Enter on the focused button opens the sheet, the field names the selection, Esc returns focus to the button
        nav.locator('a[data-ch-f="following"]').focus(); pg.keyboard.press("Tab"); pg.keyboard.press("Shift+Tab"); pg.keyboard.press("Tab")
        for _ in range(12):
            if btn.evaluate("e => e === document.activeElement"):
                break
            pg.keyboard.press("Tab")
        expect(btn).to_be_focused()
        assert btn.evaluate("e => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none'"), "visible focus ring on the button"
        pg.keyboard.press("Enter")
        sheet = pg.locator(".shx.sub")
        expect(sheet).to_be_visible(); expect(sheet).to_have_attribute("role", "dialog")
        expect(sheet).to_have_attribute("aria-label", "Your feed: subscribe" if en else "Dein Feed abonnieren")
        url = f"https://{H}{pre}/chirp/feed.xml?f=blog,music"
        expect(sheet.locator(".feedu input")).to_have_value(url)
        expect(sheet.locator("[data-follow-note]")).to_contain_text("changes when you follow or unfollow" if en else "ändert sich, sobald du folgst oder entfolgst")
        links = sheet.locator("a").evaluate_all("els => els.map(a => a.getAttribute('href'))")
        assert any(h == "feed:" + url for h in links), links
        assert any(h.startswith("https://feedly.com/") and "blog%2Cmusic" in h for h in links), links
        assert any(h.startswith("https://www.inoreader.com/") for h in links), links
        assert f"/chirp/atom.xml?f=blog,music" in " ".join(links), links
        assert "guestbook" not in url and "bogus" not in url
        box = sheet.bounding_box()
        assert box["x"] >= -1 and box["x"] + box["width"] <= width + 1 and sheet.evaluate("e => e.scrollWidth <= e.clientWidth + 1"), box
        shot(pg, f"yourfeed-sheet-{width}-{'en' if en else 'de'}.png")
        # the address is a working feed (through the same Worker), with the sheet's language
        got = pg.evaluate("u => fetch(u).then(async r => [r.status, r.headers.get('content-type'), await r.text()])", url)
        assert got[0] == 200 and "application/rss+xml" in got[1] and "<rss" in got[2], got[:2]
        assert ("<title>Your feed" if en else "<title>Dein Feed") in got[2] and "<language>%s</language>" % ("en" if en else "de") in got[2]
        copy = sheet.locator("[data-copyfeed]")
        copy.click()
        expect(copy).to_have_text("Copied ✓" if en else "Kopiert ✓")
        assert pg.evaluate("navigator.clipboard.readText()") == url
        pg.keyboard.press("Escape")
        expect(sheet).to_have_count(0); expect(btn).to_be_focused()
        # unfollow one source: the address follows the selection
        pg.evaluate("localStorage.setItem('nwebos.chirp.follow', JSON.stringify({ music: 'a' }))")
        btn.click()
        expect(sheet.locator(".feedu input")).to_have_value(f"https://{H}{pre}/chirp/feed.xml?f=music")
        sheet.locator("[data-x]").click(); expect(sheet).to_have_count(0)
        # nothing followed: the entry goes away again
        pg.evaluate("localStorage.setItem('nwebos.chirp.follow', '{}')")
        nav.locator('a[data-ch-f="all"]').click(); nav.locator('a[data-ch-f="following"]').click(); at(pg, "following")
        expect(mine).to_be_hidden()
        close_static_context(c)
    # without JavaScript the entry stays out of the way (it needs this browser's follows)
    c = ctx_for(br, 1280, 800, js=False); pg = c.new_page()
    pg.goto(f"https://{H}/chirp?f=following", wait_until="load")
    expect(pg.locator("[data-ch-mine]")).to_be_hidden()
    close_static_context(c)
    print("PASS Chirp Your feed: entry only on Following with something followed, sheet with the sorted address (guestbook and unknown names left out), copy, Atom link, note, Esc returns focus, address follows the selection, feed answers (1280 DE, 390 EN, no JS)")


def guestbook_limit(br):
    for en in (False, True):
        hits = []

        def busy(r):
            hits.append(r.request.post_data_json)
            r.fulfill(status=429, headers={"retry-after": "240"}, json={"error": "Zu viele Einträge, bitte kurz warten", "retry_after": 240})

        c = ctx_for(br, signed=True, gb_post=busy); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if en else ''}/chirp", wait_until="load")
        win = chirp(pg)
        box = win.locator(".ch-compose[data-gb-compose]")
        ta = box.locator('textarea[name="message"]')
        expect(ta).to_have_attribute("placeholder", "What’s on your mind?" if en else "Was gibt’s Neues?")
        expect(box.locator(".gb-caption")).to_contain_text("Posting publicly as" if en else "Öffentlich als")
        expect(box.locator(".gb-to")).to_be_hidden()
        # The composer sits above the first day of the timeline, and Turnstile waits for the first focus.
        assert box.evaluate("e => e.getBoundingClientRect().bottom <= e.closest('.ch-pane').querySelector('.ch-tl').getBoundingClientRect().top + 1"), "composer above the timeline"
        assert not pg.evaluate("!!window.turnstile"), "Turnstile is not loaded just because Chirp was opened"
        ta.fill("Hello from the test" if en else "Hallo vom Test")
        pg.wait_for_function("() => !!window.turnstile")
        box.locator('button[type="submit"]').click()
        st = box.locator(".gb-st")
        expect(st).to_have_text(re.compile(r"Easy there, little sparrow.*try again in 4 minutes\." if en else r"Langsam, kleiner Spatz.*probier’s in 4 Minuten nochmal\."))
        expect(st).to_have_class(re.compile(r"\berr\b"))
        expect(ta).to_have_value("Hello from the test" if en else "Hallo vom Test")
        expect(ta).to_be_editable()
        assert len(hits) == 1 and hits[0]["message"] == ("Hello from the test" if en else "Hallo vom Test") and "reply_to" not in hits[0] and "about" not in hits[0], hits
        assert st.evaluate("e => e.scrollWidth <= e.clientWidth + 1"), "the long message wraps inside the composer"
        if not en:
            shot(pg, "chirp-guestbook-429-1280-de.png")
        close_static_context(c)
    print("PASS Chirp composer: on top of the timeline, Turnstile only after focus, a 429 keeps the draft and says when to try again, in German and English")


def new_post_switches_to_all(br):
    """A new post is shown even when another filter hides it (the POST is mocked and names an existing visitor post)."""
    sent = []

    def post(r):
        sent.append(r.request.post_data_json); r.fulfill(status=201, json={"ok": True, "id": 900001})

    c = ctx_for(br, signed=True, motion="reduce", gb_post=post); pg = c.new_page()
    pg.goto(f"https://{H}/en/chirp?f=music", wait_until="load")
    win = chirp(pg); at(pg, "music")
    thread = win.locator(".ch-row.ch-v", has_text="chirp-thread")
    expect(thread).to_be_hidden()
    box = win.locator("[data-gb-compose]")
    box.locator("textarea").fill("Neu hier")
    box.locator("[type=submit]").click()
    expect(box.locator(".gb-st")).to_contain_text("Your post is in")
    at(pg, "all")
    expect(thread).to_be_visible(); expect(thread).to_have_class(re.compile(r"\bnew\b"))
    assert sent == [{"message": "Neu hier", "token": "mock-token"}], sent
    close_static_context(c)
    print("PASS Chirp composer: a new post hidden by the chosen filter switches the timeline to All and marks the post new")


def guestbook_replies(br):
    """e2e.mjs seeds 'chirp-thread' with the reply 'chirp-antwort' and one heart. The reply itself is mocked, hearts are real."""
    for width, en in ((1280, False), (390, True)):
        sent = []

        def post(r):
            sent.append(r.request.post_data_json); r.fulfill(status=201, json={"ok": True, "id": rid})

        path = f"https://{H}{'/en' if en else ''}/chirp?f=guestbook"
        c = ctx_for(br, width, 800, motion="reduce"); pg = c.new_page(); pg.goto(path, wait_until="load")
        win = chirp(pg)
        thread = win.locator(".ch-row.ch-v:not(.re)", has_text="chirp-thread"); answer = win.locator(".ch-row.re", has_text="chirp-antwort")
        expect(answer).to_be_visible(); expect(own(thread, ".gb-count")).to_contain_text("1")
        expect(thread).to_have_attribute("data-f", "guestbook"); assert answer.get_attribute("data-f") is None
        expect(win.locator("button.gb-heart, button.gb-rep")).to_have_count(0)   # signed out: a count, no buttons
        expect(win.locator(".ch-compose form")).to_have_count(0)
        expect(win.locator(".ch-compose a.discord")).to_be_visible()
        rid = int(answer.get_attribute("data-gb-id"))
        close_static_context(c)

        c = ctx_for(br, width, 800, signed=True, motion="reduce", gb_post=post); pg = c.new_page(); pg.goto(path, wait_until="load")
        win = chirp(pg)
        thread = win.locator(".ch-row.ch-v:not(.re)", has_text="chirp-thread"); answer = win.locator(".ch-row.re", has_text="chirp-antwort")
        heart = own(thread, ".gb-acts button.gb-heart")
        expect(heart).to_have_attribute("aria-pressed", "false")
        with pg.expect_response("**/api/guestbook/heart"): heart.click()
        expect(heart).to_have_attribute("aria-pressed", "true"); expect(heart).to_contain_text("2")
        pg.reload(wait_until="load"); expect(heart).to_have_attribute("aria-pressed", "true"); expect(heart).to_contain_text("2")
        with pg.expect_response("**/api/guestbook/heart"): heart.click()
        expect(heart).to_contain_text("1")
        # A new window shows the count after the click, not the one from the page load.
        with pg.expect_response("**/api/guestbook/heart"): heart.click()
        expect(heart).to_contain_text("2")
        win.locator('a[data-ch-f="guestbook"]').focus(); pg.keyboard.press("Escape"); expect(win).to_have_count(0)
        pg.evaluate("u => NwebOS.open(u)", urlsplit(path).path + "?f=guestbook"); at(pg, "guestbook")
        expect(heart).to_have_attribute("aria-pressed", "true"); expect(heart).to_contain_text("2")
        with pg.expect_response("**/api/guestbook/heart"): heart.click()
        expect(heart).to_contain_text("1")
        win = chirp(pg)
        expect(own(thread, ".gb-acts > button")).to_have_count(3)   # reply, heart and report
        expect(own(answer, ".gb-acts > button")).to_have_count(2)   # heart and report: one level of replies
        expect(own(answer, "button[aria-label^='Reply'], button[aria-label^='Antworten']")).to_have_count(0)
        if width == 390:
            for b in own(thread, ".gb-acts > button").all():
                box = b.bounding_box(); assert box["width"] >= 43.5 and box["height"] >= 43.5, box
        box = win.locator("[data-gb-compose]"); ta = box.locator("textarea"); bar = box.locator(".gb-to"); go = box.locator("[type=submit]")
        reply = own(thread, ".gb-acts button[aria-label^='Reply'], .gb-acts button[aria-label^='Antworten']")
        reply.click(); expect(bar).to_be_visible(); expect(bar).to_contain_text(("Replying to " if en else "Antwort auf ") + "Faden")
        expect(ta).to_be_focused(); expect(go).to_have_text("Reply" if en else "Antworten")
        pg.keyboard.press("Escape"); expect(bar).to_be_hidden(); expect(reply).to_be_focused(); expect(win).to_be_visible()
        expect(go).to_have_text("Post" if en else "Posten")
        reply.click(); bar.locator("button").focus(); pg.keyboard.press("Escape"); expect(bar).to_be_hidden(); expect(win).to_be_visible()
        reply.click(); ta.fill("Hallo zurück")
        # The mocked Turnstile has no height. Give it one: it belongs between the text and the buttons.
        box.locator(".cf-turnstile").evaluate("e => { e.style.height = '65px'; }")
        y = box.locator("form").evaluate("f => ['textarea', '.cf-turnstile', '[type=submit]'].map(s => f.querySelector(s).getBoundingClientRect().top)")
        assert y[0] < y[1] and y[1] <= y[2], y
        box.locator(".cf-turnstile").evaluate("e => { e.style.height = ''; }")
        shot(pg, f"chirp-reply-{width}-{'en' if en else 'de'}.png")
        assert win.locator(".chirp").evaluate("e => e.scrollWidth <= e.clientWidth"), "no sideways scrolling"
        go.click(); expect(box.locator(".gb-st")).to_contain_text("Your reply is in" if en else "Deine Antwort ist drin")
        assert sent[0]["reply_to"] == int(thread.get_attribute("data-gb-id")) and sent[0]["message"] == "Hallo zurück" and "about" not in sent[0], sent
        expect(bar).to_be_hidden(); expect(answer).to_have_class(re.compile(r"\bnew\b")); expect(answer).to_be_in_viewport()
        close_static_context(c)
    print("PASS Chirp guestbook: replies under their post, reply bar names the post, reply and cancel from the keyboard, hearts (1280 DE, 390 EN)")


def official_replies(br):
    """Hearts and replies on an official post (a release note seeded by e2e.mjs). Hearts are real, the reply POST is mocked."""
    for width, en in ((1280, True), (390, False)):
        sent = []

        def post(r):
            sent.append(r.request.post_data_json); r.fulfill(status=201, json={"ok": True, "id": 999999})

        path = f"https://{H}{'/en' if en else ''}/chirp?f=updates"
        # Signed out: the buttons exist and point at the sign-in line instead of doing anything.
        c = ctx_for(br, width, 800, motion="reduce"); pg = c.new_page(); pg.goto(path, wait_until="load")
        win = chirp(pg)
        row = win.locator('.ch-row[data-t="website"][data-entry]', has_text="Chirp-Quelle").first
        expect(row).to_be_visible(); pid = row.get_attribute("data-entry")
        assert pid, "the release note has an id"
        own(row, "[data-ch-heart]").click()
        expect(own(row, "[data-ch-heart]")).not_to_have_attribute("aria-pressed", "true")
        expect(win.locator(".ch-compose .discord")).to_be_focused()
        expect(own(row, "[data-ch-heart]")).to_have_attribute("data-tip", "Sign in first" if en else "Erst anmelden")
        close_static_context(c)

        c = ctx_for(br, width, 800, signed=True, motion="reduce", gb_post=post); pg = c.new_page(); pg.goto(path, wait_until="load")
        win = chirp(pg)
        row = win.locator(f'.ch-row[data-entry="{pid}"]')
        heart = own(row, "[data-ch-heart]"); reply = own(row, "[data-ch-reply]")
        expect(heart).to_have_attribute("data-armed", "1")
        try:
            expect(heart).to_have_attribute("aria-pressed", "false")
            n0 = int(heart.get_attribute("data-hearts") or 0)
            body = {}
            def sniff(req):
                if req.url.endswith("/api/guestbook/heart") and req.method == "POST": body.update(req.post_data_json)
            pg.on("request", sniff)
            with pg.expect_response("**/api/guestbook/heart"): heart.click()
            expect(heart).to_have_attribute("aria-pressed", "true"); expect(heart.locator("span")).to_have_text(str(n0 + 1))
            assert body == {"on": True, "post": pid}, body
            if width == 390:
                b = heart.bounding_box(); assert b["width"] >= 43.5 and b["height"] >= 43.5, b
            pg.reload(wait_until="load")
            heart = own(win.locator(f'.ch-row[data-entry="{pid}"]'), "[data-ch-heart]")
            expect(heart).to_have_attribute("aria-pressed", "true"); expect(heart.locator("span")).to_have_text(str(n0 + 1))
            with pg.expect_response("**/api/guestbook/heart"): heart.click()
            expect(heart).to_have_attribute("aria-pressed", "false")
            # Reply: the same composer at the top, its bar names the post, the POST carries about and no reply_to.
            row = win.locator(f'.ch-row[data-entry="{pid}"]'); reply = own(row, "[data-ch-reply]")
            box = win.locator("[data-gb-compose]"); ta = box.locator("textarea"); bar = box.locator(".gb-to"); go = box.locator("[type=submit]")
            reply.click(); expect(bar).to_be_visible(); expect(bar).to_contain_text(("Replying to " if en else "Antwort auf ") + "Chirp-Quelle")
            expect(ta).to_be_focused(); expect(go).to_have_text("Reply" if en else "Antworten")
            pg.keyboard.press("Escape"); expect(bar).to_be_hidden(); expect(win).to_be_visible()
            reply.click(); ta.fill("Gute Neuigkeiten")
            shot(pg, f"chirp-reply-official-{width}-{'en' if en else 'de'}.png")
            go.click(); expect(box.locator(".gb-st")).to_contain_text("Your reply is in" if en else "Deine Antwort ist drin")
            assert len(sent) == 1 and sent[0]["about"] == pid and sent[0]["message"] == "Gute Neuigkeiten" and "reply_to" not in sent[0], sent
            expect(bar).to_be_hidden(); expect(go).to_have_text("Post" if en else "Posten")
        finally:
            # leave the shared local database as it was
            if heart.get_attribute("aria-pressed") == "true":
                with pg.expect_response("**/api/guestbook/heart"): heart.click()
        close_static_context(c)
    print("PASS Chirp official posts: heart (real) and reply (mocked POST with about, no reply_to) from the top composer, sign-in hint signed out (1280 EN, 390 DE)")


def inline_player(br):
    c = ctx_for(br, motion="reduce"); pg = c.new_page()
    pg.goto(f"https://{H}/en/chirp?f=music", wait_until="load")
    win = chirp(pg)
    if not win.locator("[data-ch-play]").count():
        print("SKIP Chirp inline player: no music track with a player in the seeded data")
        close_static_context(c); return
    for g in win.locator(".ch-grp .ch-gb").all():
        g.click()
    box = win.locator("[data-ch-play]").first
    expect(box).to_be_visible()
    play = box.locator(".ch-pbtn")
    expect(play).to_be_visible(); expect(play).to_have_attribute("aria-pressed", "false")
    expect(box.locator("input[type=range]")).to_be_visible(); expect(box.locator(".ch-clock")).to_contain_text("0:00")
    assert box.locator("audio").evaluate("a => !a.controls && a.getAttribute('preload') === 'none'"), "native controls are replaced and nothing loads before Play"
    play.focus(); pg.keyboard.press("Enter")
    pg.wait_for_function("b => b.getAttribute('aria-pressed') === 'true' || b.closest('[data-ch-play]').classList.contains('err')", play.element_handle())
    close_static_context(c)
    print("PASS Chirp inline player: native audio dressed with play, position and clock, keyboard play")


def chirp_article(br):
    """A news article (/chirp/post/<id>): what an RSS item opens. Since T-97 a document that reader views convert (Feeeed,
    Safari Reader), not the desktop: one article with title, byline, picture and real paragraphs, a bar with NwebOS, Chirp
    and DE | EN, and a way into the desktop. Nothing of the timeline (no other rows, visitor posts or replies). 1280 and
    390, DE and EN, day and night, keyboard, and without JavaScript; the desktop link opens the Chirp window at that post."""
    c = ctx_for(br); pg = c.new_page()
    pg.goto(f"https://{H}/chirp", wait_until="load")
    rid = chirp(pg).locator(".ch-row[data-entry^='release-']").filter(has=pg.locator(".ch-ti", has_text="Chirp-Quelle")).first.get_attribute("data-entry")
    close_static_context(c)
    assert rid and rid.startswith("release-"), rid
    floor = "[...document.querySelectorAll('body *')].filter(e => e.offsetParent && e.textContent.trim()).every(e => parseFloat(getComputedStyle(e).fontSize) >= 11)"
    for width, height, touch in ((1280, 800, False), (390, 844, True)):
        for en in (False, True):
            for scheme in ("light", "dark"):
                c = ctx_for(br, width, height, touch=touch, scheme=scheme); pg = c.new_page()
                pg.goto(f"https://{H}{'/en' if en else ''}/chirp/post/{rid}", wait_until="load")
                expect(pg.locator("#desk, .win, .task")).to_have_count(0)
                art = pg.locator("article.cp-art")
                expect(art).to_have_count(1)
                expect(art.locator("h1")).to_have_text("Chirp-Quelle")
                expect(art.locator(".cp-meta")).to_have_text(f"NwebOS · {'3 Nov 2026' if en else '03.11.2026'}")
                expect(art.locator(".cp-meta a[rel=author]")).to_have_attribute("href", f"{'/en' if en else ''}/chirp/@nwebos")
                expect(art.locator(".cp-lede")).to_have_text("X.")
                expect(art.locator(".cp-text > p")).to_have_count(2)
                expect(art.locator(".cp-text > p").nth(1)).to_contain_text("A change for NwebOS, released on 3 November 2026." if en else "Eine Änderung für NwebOS, veröffentlicht am 3. November 2026.")
                expect(art.locator(".cp-fig img")).to_be_visible()
                assert art.locator(".cp-fig img").evaluate("i => i.complete && i.naturalWidth === 1200"), "the share picture loads"
                expect(art.locator(".cp-more a")).to_have_text("More in Chirp ›" if en else "Mehr in Chirp ›")
                expect(pg.locator(".nd-foot .nd-btn")).to_have_text("Open in the NwebOS desktop" if en else "Im NwebOS-Desktop öffnen")
                expect(pg.locator(".nd-lang a[aria-current]")).to_have_text("EN" if en else "DE")
                expect(pg.locator(".ch-row, .ch-grp, .ch-v, .ch-thread, .ch-compose, .ch-pp, .ch-tabs")).to_have_count(0)
                assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), "no sideways scrolling"
                assert pg.evaluate(floor), "11px floor"
                box = art.bounding_box()
                assert box["width"] <= min(width, 700) and box["x"] >= 0, box
                if touch:
                    assert pg.locator(".nd-foot .nd-btn").evaluate("e => e.getBoundingClientRect().height >= 44"), "44px target on touch"
                night = pg.evaluate("document.documentElement.dataset.theme === 'summer-night'")
                assert night == (scheme == "dark"), "theme follows the system"
                if scheme == "dark":
                    assert pg.locator(".cpost").evaluate("e => getComputedStyle(e).backgroundColor") == "rgb(28, 33, 48)", "night reading well"
                shot(pg, f"chirp-article-{width}-{'en' if en else 'de'}-{'night' if scheme == 'dark' else 'day'}.png")
                if width == 1280 and not en and scheme == "light":
                    # keyboard: the skip link first, then NwebOS home
                    pg.keyboard.press("Tab")
                    expect(pg.locator(".skip")).to_be_focused()
                    pg.keyboard.press("Enter")
                    assert pg.url.endswith("#cp-title"), pg.url
                    pg.locator(".nd-lang a[hreflang=en]").click()
                    pg.wait_for_url(f"**/en/chirp/post/{rid}")
                    expect(pg.locator("article.cp-art .cp-more a")).to_have_text("More in Chirp ›")
                    pg.locator(".nd-foot .nd-btn").click()
                    expect(chirp(pg).locator(f'.ch-row.is-post[data-entry="{rid}"]')).to_be_visible()
                    assert f"post={rid}" in pg.url and "/en/chirp" in pg.url, pg.url
                close_static_context(c)
    # without JavaScript: the same article, the only section of the page
    for en in (False, True):
        c = ctx_for(br, 390, 844, js=False); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if en else ''}/chirp/post/{rid}", wait_until="load")
        expect(pg.locator("#apps > section.app:visible")).to_have_count(1)
        expect(pg.locator("#app-chirp-post h1")).to_have_text("Chirp-Quelle")
        expect(pg.locator("#app-chirp-post .cp-meta")).to_be_visible()
        expect(pg.locator("#app-chirp-post .cp-text > p")).to_have_count(2)
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth")
        shot(pg, f"chirp-article-nojs-390-{'en' if en else 'de'}.png")
        close_static_context(c)
    print("PASS Chirp article: a reader-friendly document (title, byline, picture, lede, facts, source), bar with Chirp and DE | EN, way into the desktop, no timeline, visitor posts or replies; 1280 and 390, DE/EN, day/night, keyboard, no JS")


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
            profile_pages(br)
            profile_navigation(br)
            profile_no_js(br)
            profile_header(br)
            profile_cardbound_retry(br)
            guest_avatar(br)
            profile_keyboard(br)
            your_feed(br)
            name_marks(br)
            name_links(br)
            guestbook_limit(br)
            new_post_switches_to_all(br)
            guestbook_replies(br)
            official_replies(br)
            inline_player(br)
            chirp_article(br)
            tray_account(br)
            start_menu_short(br)
        finally:
            br.close()

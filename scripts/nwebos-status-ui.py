#!/usr/bin/env python3
"""The XP taskbar in a real browser: Nils' tray status (balloon on hover, keyboard focus and click; Escape, an outside
click and Start close it; first sight once per status; the phone quick sheet row), parked task buttons for minimised
windows, the clock's date tooltip and the language links' sizes on fine and coarse pointers.
The status is written to the LOCAL D1 through the admin block write (which also clears the 60 s site cache) and made
to expire again at the end, so the suites after this one see no status.
Args: BASE COOKIE(name=value, an admin session) [SHOTS_DIR]."""
import json
import os
import re
import sys
from urllib.parse import unquote, urlsplit
from playwright.sync_api import expect, sync_playwright
from browser_routes import close_static_context, launch_browser, static_routes

BASE, COOKIE = sys.argv[1], sys.argv[2]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
GIF = bytes.fromhex("47494638396101000100800000ffd23f00000021f90401000000002c000000000100010000020144003b")
STATUS = {
    "de": {"text": "hört gerade Project_261", "icon": "music", "href": "/music", "link": "Musik öffnen ›", "since": "2026-12-16T12:40:00Z"},
    "en": {"text": "listening to Project_261", "icon": "music", "href": "/music", "link": "Open Music ›", "since": "2026-12-16T12:40:00Z"},
}


def ctx_for(br, width=1280, height=800, signed=False, touch=False, seen=None):
    c = br.new_context(viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch, reduced_motion="reduce")
    c.add_init_script("if (!sessionStorage.seeded) { sessionStorage.seeded = '1'; localStorage.setItem('nwebos.booted','1');"
                      "localStorage.setItem('nwebos.user','%s'); localStorage.setItem('nwebos.mute','1'); %s }" % (
                          "me" if signed else "gast", "" if seen is None else "localStorage.setItem('nwebos.status-seen', %s);" % json.dumps(seen)))
    if signed:
        n, v = COOKIE.split("=", 1)
        # a German device: an English context of this account in the same script must not turn its unprefixed addresses English
        # through the synced account language (docs/profile-sync.md)
        c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True},
                       {"name": "nnf_lang", "value": "de", "domain": H, "path": "/", "secure": True}])

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc == "cdn.discordapp.com":
            r.fulfill(content_type="image/gif", body=GIF); return
        if u.netloc != H:
            r.abort(); return
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0))

    static_routes(c, route)
    return c


def shot(pg, name):
    if SHOTS:
        pg.wait_for_timeout(200)
        pg.screenshot(path=os.path.join(SHOTS, name))


def write_status(br, data_for):
    """Admin block write for both languages (local D1); returns nothing, raises on a refused write."""
    c = ctx_for(br, signed=True); pg = c.new_page()
    pg.goto(f"https://{H}/about", wait_until="load")
    for lang in ("de", "en"):
        res = pg.evaluate("""async ([lang, data]) => {
            const cur = await (await fetch('/api/admin/home', { credentials: 'include' })).json();
            const b = cur.blocks['home.status'][lang];
            const r = await fetch('/api/admin/home/home.status', { method: 'PATCH', credentials: 'include',
                headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang, version: b ? b.version : 0, data }) });
            return [r.status, await r.text()];
        }""", [lang, data_for(lang)])
        assert res[0] == 200, ("admin status write", lang, res)
    close_static_context(c)


def admin_form(br):
    """The Home editor's form: refuse an empty status and a bad link, show one for an hour, turn it off again."""
    for width, en in ((1280, False), (390, True)):
        c = ctx_for(br, width, 800 if width > 700 else 844, signed=True, touch=width < 700); pg = c.new_page()
        home = f"https://{H}{'/en' if en else '/'}"
        pg.goto(f"https://{H}{'/en' if en else ''}/admin/home", wait_until="load")
        box = pg.locator("[data-status]"); now = box.locator("[data-status-now]"); msg = box.locator("[data-status-msg]")
        expect(now).to_have_text("· off" if en else "· aus")
        box.locator("summary").click()
        off = box.locator("[data-status-off]"); show = box.locator("button[type=submit]")
        expect(off).to_be_disabled()
        for n in ("de", "en"):
            box.locator(f"[name=st-{n}]").fill("")
        show.click(); expect(msg).to_contain_text("first" if en else "zuerst")
        lang = "en" if en else "de"
        box.locator(f"[name=st-{lang}]").fill("Form <b>test</b>")
        box.locator("[name=st-href]").fill("javascript:alert(1)")
        show.click(); expect(msg).to_contain_text("/music")
        box.locator("[name=st-href]").fill("/music")
        box.locator(f"[name=st-link-{lang}]").fill("Music")
        box.locator("[name=st-for]").select_option("1")
        shot(pg, f"status-form-{width}-{lang}.png")
        assert box.evaluate("e => e.scrollWidth <= e.clientWidth"), "the form fits"
        show.click(); expect(now).to_contain_text(f"({lang.upper()})"); expect(now).to_contain_text("until" if en else "bis")
        g = ctx_for(br, seen="x"); visitor = g.new_page(); visitor.goto(home, wait_until="load")
        expect(visitor.locator("#tst")).to_have_accessible_name("Nils: Form <b>test</b>")
        visitor.goto(f"https://{H}{'/de' if en else '/en'}", wait_until="load")
        expect(visitor.locator("#tst")).to_have_count(0)   # only in the language it was written in
        off.click(); expect(now).to_have_text("· off" if en else "· aus")
        visitor.goto(home, wait_until="load"); expect(visitor.locator("#tst")).to_have_count(0)
        close_static_context(g); close_static_context(c)
    print("PASS status form in the Home editor: empty and bad link refused, shown for an hour in one language, turned off (1280 DE, 390 EN)")


def no_status(br):
    for lang in ("de", "en"):
        c = ctx_for(br); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if lang == 'en' else '/'}", wait_until="load")
        expect(pg.locator("#tst")).to_have_count(0)
        expect(pg.locator("#tstb, .balloon, .mme .mst")).to_have_count(0)
        close_static_context(c)


def desktop(br):
    for lang in ("de", "en"):
        en = lang == "en"
        st = STATUS[lang]
        c = ctx_for(br); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if en else '/'}", wait_until="load")
        tst, tstb = pg.locator("#tst"), pg.locator("#tstb")
        expect(tst).to_have_accessible_name("Nils: " + st["text"])
        # first sight: the balloon opens once by itself, with the since time and the link in the page language
        expect(tstb).to_be_visible(timeout=4000)
        expect(tst).to_have_attribute("aria-expanded", "true")
        expect(tstb.locator(".bt")).to_have_text(st["text"])
        expect(tstb.locator("[data-since]")).to_contain_text("since " if en else "seit ")
        expect(tstb.locator("a")).to_have_attribute("href", "/en/music" if en else "/music")
        # the balloon sits above the bar, inside the viewport, and its tail points at the tray icon
        geo = pg.evaluate("""() => {
            const b = document.querySelector('#tstb').getBoundingClientRect(), t = document.querySelector('#tst').getBoundingClientRect(),
                  bar = document.querySelector('.task').getBoundingClientRect(), cs = getComputedStyle(document.querySelector('#tstb'));
            const tail = parseFloat(cs.getPropertyValue('--tail'));
            return { left: b.left, right: b.right, bottom: b.bottom, barTop: bar.top, tip: b.right - tail, icon: t.left + t.width / 2 };
        }""")
        assert geo["left"] >= 0 and geo["right"] <= 1280 and geo["bottom"] < geo["barTop"], geo
        assert abs(geo["tip"] - geo["icon"]) <= 14, ("tail near the tray icon", geo)
        shot(pg, f"status-first-sight-{lang}-1280.png")
        # its close box closes it and returns focus to the tray icon
        tstb.locator(".bx").click()
        expect(tstb).to_be_hidden(); expect(tst).to_be_focused()
        expect(tst).to_have_attribute("aria-expanded", "false")
        # hover opens it, leaving closes it
        tst.hover(); expect(tstb).to_be_visible()
        pg.mouse.move(400, 300); expect(tstb).to_be_hidden(timeout=2000)
        # click opens; an outside click closes
        tst.click(); expect(tstb).to_be_visible()
        pg.mouse.click(640, 300); expect(tstb).to_be_hidden()
        # opening Start closes it
        tst.click(); expect(tstb).to_be_visible()
        pg.locator("#startb").click(); expect(pg.locator("#startm")).to_be_visible(); expect(tstb).to_be_hidden()
        pg.keyboard.press("Escape"); expect(pg.locator("#startm")).to_be_hidden()
        # keyboard: Tab from Start (no windows open) reaches the status icon and opens it; Tab enters the balloon; Escape closes it and returns focus
        pg.locator("#startb").focus()
        pg.keyboard.press("Tab"); expect(tst).to_be_focused(); expect(tstb).to_be_visible()
        pg.keyboard.press("Tab"); expect(tstb.locator("a")).to_be_focused(); expect(tstb).to_be_visible()
        pg.keyboard.press("Escape"); expect(tstb).to_be_hidden(); expect(tst).to_be_focused()
        pg.keyboard.press("Tab"); expect(pg.locator("#thm")).to_be_focused(); expect(tstb).to_be_hidden()
        # clock: the date as tooltip in the page language
        title = pg.locator("#clock").get_attribute("title") or ""
        assert re.search(r"\d{4}", title) and re.search(r"(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)" if en else r"(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag)", title), title
        # state titles on day/night and sound
        expect(pg.locator("#thm")).to_have_attribute("title", re.compile("click for night|click for day" if en else "klicken für Nacht|klicken für Tag"))
        expect(pg.locator("#snd")).to_have_attribute("title", "Sound off" if en else "Ton aus")
        expect(pg.locator("[data-tacct]")).to_have_attribute("title", "Sign in with Discord" if en else "Anmelden mit Discord")
        # fine pointer: XP-compact bar, 24px tray targets; the language links sit in the Start menu footer (30x26)
        bar = pg.locator(".task").bounding_box()
        assert round(bar["height"]) == 36, bar
        expect(pg.locator(".tray .lang")).to_have_count(0)
        pg.locator("#startb").click()
        for a in pg.locator("#startm .smbot .lang a").all():
            box = a.bounding_box(); assert round(box["width"]) == 30 and round(box["height"]) == 26, box
        expect(pg.locator("#startm .smbot .lang a[aria-current]")).to_have_text("EN" if en else "DE")
        pg.keyboard.press("Escape"); expect(pg.locator("#startm")).to_be_hidden()
        for sel in ("#tst", "#thm", "#snd", "[data-tacct]"):
            box = pg.locator(sel).bounding_box(); assert box["width"] >= 24 and box["height"] >= 24, (sel, box)
        close_static_context(c)
        # first sight happens once per status: a reload does not reopen it, a different (newer) status does
        c = ctx_for(br, seen="older-status"); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if en else '/'}", wait_until="load")
        expect(pg.locator("#tstb")).to_be_visible(timeout=4000)
        pg.reload(wait_until="load"); pg.wait_for_timeout(2500)
        expect(pg.locator("#tstb")).to_be_hidden()
        close_static_context(c)
    print("PASS status balloon: first sight once, hover, click, keyboard, Escape, outside click, Start; clock and tray titles (DE/EN)")


def task_buttons(br):
    for lang in ("de", "en"):
        en = lang == "en"
        c = ctx_for(br, seen="x"); pg = c.new_page()
        pg.goto(f"https://{H}{'/en' if en else ''}/about", wait_until="load")
        pg.locator(".win.focus").wait_for()
        pg.locator('.dicon[data-open="trash"]').click()
        expect(pg.locator(".tbb")).to_have_count(2)
        about = pg.locator(".tbb").first
        expect(about).not_to_have_class(re.compile(r"\bmin\b"))
        about.click()   # focus About
        expect(about).to_have_class(re.compile(r"\bon\b"))
        about.click()   # a focused window's task button minimises it
        expect(about).to_have_class(re.compile(r"\bmin\b"))
        expect(about).to_have_accessible_name(re.compile(r"\(minimised\)$" if en else r"\(minimiert\)$"))
        expect(pg.locator(".tbb.on")).to_have_count(1)
        shot(pg, f"taskbar-parked-{lang}-1280.png")
        about.click()   # restore
        expect(about).not_to_have_class(re.compile(r"\bmin\b"))
        expect(about).to_have_class(re.compile(r"\bon\b"))
        assert "minimi" not in (about.text_content() or ""), about.text_content()
        close_static_context(c)
    print("PASS task buttons: a minimised window's button is parked and says so (DE/EN); restoring clears it")


def coarse(br):
    # T-76: a phone on its side (844x390) now gets the dock; the coarse desktop taskbar is checked on a touch tablet
    c = ctx_for(br, 844, 390, touch=True, seen="x"); pg = c.new_page()
    pg.goto(f"https://{H}/en", wait_until="load")
    expect(pg.locator(".mme .mst")).to_be_visible(); expect(pg.locator("#tst")).to_be_hidden()
    pg.locator("[data-quick]").tap(); expect(pg.locator(".qs .qst")).to_be_visible()
    close_static_context(c)
    c = ctx_for(br, 1024, 600, touch=True, seen="x"); pg = c.new_page()
    pg.goto(f"https://{H}/en", wait_until="load")
    assert round(pg.locator(".task").bounding_box()["height"]) == 48
    for sel in ("#tst", "#thm", "#snd", "[data-tacct]"):
        box = pg.locator(sel).bounding_box(); assert box["width"] >= 44 and box["height"] >= 44, (sel, box)
    pg.locator("#startb").tap(); expect(pg.locator("#startm")).to_be_visible()
    for sel in ("#startm .lang a[hreflang=de]", "#startm .lang a[hreflang=en]"):
        pg.locator(sel).scroll_into_view_if_needed()
        box = pg.locator(sel).bounding_box(); assert box["width"] >= 44 and box["height"] >= 44, (sel, box)
    pg.keyboard.press("Escape"); expect(pg.locator("#startm")).to_be_hidden()
    pg.locator("#tst").tap(); expect(pg.locator("#tstb")).to_be_visible()
    pg.locator("#tstb .bx").tap(); expect(pg.locator("#tstb")).to_be_hidden()
    close_static_context(c)
    print("PASS 844x390 dock shows the status in the clock slot; coarse pointer 1024x600: 48px bar, 44px language links and tray targets, tap opens and closes the balloon")


def phone(br):
    for signed in (False, True):
        c = ctx_for(br, 390, 844, signed=signed, touch=True, seen="x"); pg = c.new_page()
        pg.goto(f"https://{H}/", wait_until="load")
        if signed:
            pg.evaluate("NwebOS.session && NwebOS.session()")
            expect(pg.locator("[data-quick]")).to_have_class(re.compile(r"\bin\b"))
        expect(pg.locator(".mme .mst")).to_be_visible()
        expect(pg.locator("[data-msearch]")).to_be_visible()   # T-76: the dock's Search slot is always there
        pg.locator("[data-quick]").tap()
        row = pg.locator(".qs .qst")
        expect(row).to_be_visible()
        expect(row).to_contain_text("Nils"); expect(row).to_contain_text(STATUS["de"]["text"]); expect(row).to_contain_text("seit ")
        expect(row.locator("a")).to_have_attribute("href", "/music")
        shot(pg, f"status-quick-sheet-{'in' if signed else 'out'}-390.png")
        row.locator("a").tap()
        expect(pg.locator(".qs")).to_have_count(0)
        expect(pg.locator(".win.focus[data-app=music], .win.focus #app-music, .win.focus").first).to_be_visible()
        expect(pg.locator("[data-msearch]")).to_be_visible()
        close_static_context(c)
    print("PASS phone 390x844: status in the mini tray and the quick sheet, its link opens the app, dock Search always there")


with sync_playwright() as p:
    br = launch_browser(p)
    try:
        no_status(br)
        admin_form(br)
        write_status(br, lambda lang: STATUS[lang])
        desktop(br)
        task_buttons(br)
        coarse(br)
        phone(br)
    finally:
        # expire the status again (the row stays, ownerStatus ignores it); suites after this one see no status
        write_status(br, lambda lang: {**STATUS[lang], "until": "2000-01-01T00:00:00Z"})
    no_status(br)
    br.close()
    print("PASS no status after it expired: no tray icon, no balloon")

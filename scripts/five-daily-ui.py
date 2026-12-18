#!/usr/bin/env python3
"""Fünf word of the day in a real browser (T-101, src/five-daily.js): Five opens with "Wort des Tages #N"; the page
and the browser storage never hold the answer before the round ends; the server grades each guess; solving shows the
result panel with the day streak, its definition, the countdown and Share (an emoji grid without letters); reopening
goes straight to endless with a way back; a guest's signed streak joins the account after sign-in; no reminder prompt in
the game (Nils, Q-52), the switch lives in the profile settings. Desktop 1280 and phone 390, German and English.
Args: BASE COOKIE. Env: FIVE_DAILY_ANSWERS="de:XXXXX,en:YYYYY" and FIVE_DAILY_STK="<2-day> <1-day>" (signed guest
streaks ending yesterday; the e2e harness computes both), FIVE_SHOTS (folder)."""
import os
import sys
from urllib.parse import urlsplit
from browser_routes import close_routed_context, launch_browser
from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1]
COOKIE = sys.argv[2] if len(sys.argv) > 2 else ""
assert urlsplit(BASE).hostname == "127.0.0.1"
ANS = dict(x.split(":") for x in os.environ["FIVE_DAILY_ANSWERS"].split(","))
STK2, STK1 = os.environ["FIVE_DAILY_STK"].split(" ")
SHOTS = os.environ.get("FIVE_SHOTS") or os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
DAY_JS = "new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())"
NUM_JS = f"Math.round((Date.parse({DAY_JS}+'T00:00:00Z')-Date.UTC(2026,11,18))/864e5)+1"
WRONG = {"de": ["SONNE", "BLATT", "HONIG"], "en": ["CLOUD", "LIGHT", "NIGHT"]}


def wrong(lang, i=0):
    return [w for w in WRONG[lang] if w != ANS[lang]][i]


def ctx_for(br, width, signed=False, extra=""):
    phone = width < 700
    c = br.new_context(viewport={"width": width, "height": 812 if phone else 800}, device_scale_factor=2 if phone else 1,
                       has_touch=phone, is_mobile=phone, reduced_motion="reduce")
    c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','gast');localStorage.setItem('nwebos.mute','1')}catch(e){}" + extra)
    if not phone:
        c.grant_permissions(["clipboard-read", "clipboard-write"], origin="https://" + H)

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != H:
            r.abort(); return
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        if signed:
            h["cookie"] = COOKIE
        r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0))

    c.route("**/*", route)
    return c


def shot(pg, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOTS, name))


def typ(pg, w):
    pg.locator(".win.focus").focus()
    pg.keyboard.type(w.lower())
    pg.keyboard.press("Enter")


def no_answer(pg, lang):
    html = pg.content()
    store = pg.evaluate("JSON.stringify(Object.assign({}, localStorage))")
    assert ANS[lang] not in html.replace(" ", ""), "answer in the DOM before the end"
    assert ANS[lang] not in store, "answer in localStorage before the end"


def open_five(pg, lang):
    pg.goto(f"https://{H}{'/en' if lang == 'en' else ''}/five")
    expect(pg.locator(".win.focus .g-five .fv-daily")).to_be_visible()


def check(errs):
    with sync_playwright() as p:
        br = launch_browser(p)
        n = None
        # ---- guest, desktop, German: daily first, server grading, solve, share, reopen = endless ----
        c = ctx_for(br, 1280)
        pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(f"https://{H}/five")
        win = pg.locator(".win.focus")
        expect(win.locator(".g-five .fvdt")).to_contain_text("Wort des Tages #")
        n = pg.evaluate(NUM_JS)
        expect(win.locator(".fvdt")).to_have_text(f"Wort des Tages #{n}")
        expect(win.locator(".fvnew")).to_have_text("Endlos")
        expect(win.locator(".mnstat")).to_have_text("Tage-Serie 0 · Beste 0")
        no_answer(pg, "de")
        shot(pg, "daily-start-1280-de.png")
        typ(pg, wrong("de"))
        expect(win.locator(".fr").nth(0).locator(".t, .o, .s")).to_have_count(5)
        no_answer(pg, "de")
        typ(pg, "QQQQQ")
        expect(win.locator(".fvmsg")).to_have_text("Kein gültiges Wort")
        for _ in range(5):
            pg.keyboard.press("Backspace")
        typ(pg, ANS["de"])
        end = win.locator(".fvend")
        expect(end).to_be_visible()
        expect(win.locator(".kb")).to_be_hidden()
        expect(win.locator(".fvres")).to_have_text("Gelöst mit 2 von 6 Versuchen")
        expect(win.locator(".fvser")).to_have_text("Tage-Serie 1 · Beste 1")
        expect(win.locator(".fvdef")).to_contain_text("Nur spielen reicht nicht")
        expect(win.locator(".fvnext")).to_contain_text("Nächstes Wort des Tages in")
        expect(win.locator(".fvask")).to_have_count(0)   # no reminder prompt in the game (Nils, Q-52)
        expect(win.locator(".fvcount")).to_have_text("Gelöst")   # not "Versuch 2 / 6" once it is over
        expect(win.locator(".mnstat")).to_have_text("")   # the streak shows once, in the end panel
        win.locator(".fvshare").click()
        expect(win.locator(".fvmsg")).to_contain_text("Ergebnis kopiert")
        clip = pg.evaluate("navigator.clipboard.readText()").replace("\r\n", "\n")   # the Windows clipboard stores CRLF
        assert clip.startswith(f"Fünf · Wort des Tages #{n} (DE) 2/6\n") and "🟩🟩🟩🟩🟩" in clip and ANS["de"] not in clip and wrong("de") not in clip, clip
        assert clip.rstrip().endswith("nwebnotfound.dev/five"), clip
        shot(pg, "daily-solved-1280-de.png")
        assert pg.evaluate("JSON.parse(localStorage.getItem('nwebos.five.daily.streak')).cur") == 1
        assert "." in pg.evaluate("JSON.parse(localStorage.getItem('nwebos.five.daily.streak')).stk"), "guest streak is a signed token"
        pg.reload()
        expect(win.locator(".fvback")).to_have_text(f"‹ Wort des Tages #{n} ✓")
        expect(win.locator(".fvnew")).to_have_text("Neues Wort")
        win.locator(".fvback").click()
        expect(win.locator(".fvend")).to_be_visible()
        win.locator(".fvplay").click()
        expect(win.locator(".fvnew")).to_have_text("Neues Wort")
        expect(win.locator(".kb")).to_be_visible()
        assert pg.evaluate("JSON.parse(localStorage.getItem('nwebos.five.daily')).skip") == 1
        close_routed_context(c)

        # ---- guest, desktop, English: the daily start ----
        c = ctx_for(br, 1280)
        pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        open_five(pg, "en")
        win = pg.locator(".win.focus")
        expect(win.locator(".fvdt")).to_have_text(f"Word of the day #{n}")
        expect(win.locator(".fvcount")).to_have_text("Guess 1 / 6")
        shot(pg, "daily-start-1280-en.png")
        close_routed_context(c)

        # ---- guest, phone, English: daily start, a signed streak from yesterday becomes 3 ----
        c = ctx_for(br, 390, extra=f"localStorage.setItem('nwebos.five.daily.streak', JSON.stringify({{cur:2,best:2,last:{NUM_JS}-1,stk:'{STK2}'}}));")
        pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        open_five(pg, "en")
        win = pg.locator(".win.focus")
        expect(win.locator(".fvdt")).to_have_text(f"Word of the day #{n}")
        expect(win.locator(".mnstat")).to_have_text("Day streak 2 · best 2")
        fits = pg.evaluate("(() => { const w = document.querySelector('.win.focus .g-five'); return w.scrollHeight <= w.clientHeight + 1; })()")
        assert fits, "daily board fits the phone window"
        shot(pg, "daily-start-390-en.png")
        win.locator('.seg2 [data-v="de"]').click()
        expect(win.locator(".fvdt")).to_have_text(f"Wort des Tages #{n}")   # the game speaks its word list's language (as before)
        shot(pg, "daily-start-390-de-keys.png")
        win.locator('.seg2 [data-v="en"]').click()
        for k in wrong("en"):
            win.locator(f'.kb [data-k="{k}"]').click()
        win.locator('.kb [data-k="↵"]').click()
        expect(win.locator(".fr").nth(0).locator(".t, .o, .s")).to_have_count(5)
        for k in ANS["en"]:   # the solving guess on the on-screen keys, which hide when the round ends
            win.locator(f'.kb [data-k="{k}"]').click()
        win.locator('.kb [data-k="↵"]').click()
        expect(win.locator(".fvser")).to_have_text("Day streak 3 · best 3")
        expect(win).to_be_focused()   # the keys hand focus back to the window: nothing is lost when they hide
        expect(win.locator(".fvcount")).to_have_text("Solved")
        fits = pg.evaluate("(() => { const w = document.querySelector('.win.focus .g-five'); return w.scrollHeight <= w.clientHeight + 1; })()")
        assert fits, "result panel fits the phone window"
        shot(pg, "daily-solved-390-en-guest.png")
        close_routed_context(c)

        # ---- signed in, phone, English: the account's streak, the guest's signed streak merged once, no prompt ----
        if COOKIE:
            # The harness gave this account a 2-day streak (best 4) ending yesterday. A smaller signed guest streak in this
            # browser is sent to the account once and then removed; it cannot lower the account's numbers.
            c = ctx_for(br, 390, signed=True, extra=f"if(!sessionStorage.getItem('t101')){{sessionStorage.setItem('t101','1');localStorage.setItem('nwebos.five.daily.streak', JSON.stringify({{cur:1,best:1,last:{NUM_JS}-1,stk:'{STK1}'}}))}}")
            pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
            open_five(pg, "en")
            win = pg.locator(".win.focus")
            expect(win.locator(".mnstat")).to_have_text("Day streak 2 · best 4")
            for _ in range(50):   # the guest streak goes to the account once, then leaves this browser (no wait_for_function: CSP has no unsafe-eval)
                if pg.evaluate("() => localStorage.getItem('nwebos.five.daily.streak')") is None:
                    break
                pg.wait_for_timeout(100)
            assert pg.evaluate("() => localStorage.getItem('nwebos.five.daily.streak')") is None, "guest streak merged and removed"
            typ(pg, wrong("en", 1))
            expect(win.locator(".fr").nth(0).locator(".t, .o, .s")).to_have_count(5)
            no_answer(pg, "en")
            typ(pg, ANS["en"])
            expect(win.locator(".fvser")).to_have_text("Day streak 3 · best 4")
            expect(win.locator(".fvask")).to_have_count(0)   # signed in with a 3-day streak: still no prompt in the game
            shot(pg, "solved-streak-390-en-signed.png")
            # the switch in the profile settings (phone)
            pg.goto(f"https://{H}/en/profile?tab=settings")
            sw = pg.locator(".win.focus [data-five-remind]")
            expect(sw).to_have_attribute("aria-checked", "false")
            sw.scroll_into_view_if_needed()
            shot(pg, "profile-reminder-390-en.png")
            close_routed_context(c)

            # desktop, German, same account: solving DE the same day keeps 3; the switch turns the reminder on and off
            c = ctx_for(br, 1280, signed=True)
            pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
            open_five(pg, "de")
            win = pg.locator(".win.focus")
            expect(win.locator(".mnstat")).to_have_text("Tage-Serie 3 · Beste 4")
            typ(pg, ANS["de"])
            expect(win.locator(".fvres")).to_have_text("Gelöst mit 1 von 6 Versuchen")
            expect(win.locator(".fvask")).to_have_count(0)
            shot(pg, "solved-streak-1280-de-signed.png")
            r = pg.evaluate("fetch('/api/five/daily').then(r => r.json())")
            assert r["signed"] and r["streak"]["current"] == 3 and r["streak"]["remind"] == 0 and r["state"]["de"]["solved"], r
            # the profile shows the day streak and the switch
            pg.goto(f"https://{H}/profile?tab=settings")
            sw = pg.locator(".win.focus [data-five-remind]")
            expect(sw).to_have_attribute("aria-checked", "false")
            sw.click()
            expect(sw).to_have_attribute("aria-checked", "true")
            sw.scroll_into_view_if_needed()
            shot(pg, "profile-reminder-1280-de.png")
            r = pg.evaluate("fetch('/api/five/daily').then(r => r.json())")
            assert r["streak"]["remind"] == 1, r
            sw.click()
            expect(sw).to_have_attribute("aria-checked", "false")
            r = pg.evaluate("fetch('/api/five/daily').then(r => r.json())")
            assert r["streak"]["remind"] == 0, r
            pg.goto(f"https://{H}/profile?tab=games")
            expect(pg.locator('.win.focus [data-five-daily="current"]')).to_have_text(["3", "3", "3"])   # header, overview, Games tab
            expect(pg.locator(".win.focus .p3-facts")).to_contain_text("Tage-Serie")
            expect(pg.locator(".win.focus .p3-facts")).not_to_contain_text("Fünf-Serie")
            close_routed_context(c)
        br.close()


errs = []
check(errs)
assert not errs, errs
print("five-daily-ui ok")

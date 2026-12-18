#!/usr/bin/env python3
"""Fünf word check in a real browser (Planner: fix/fuenf-word-check, lists from #121): the word list of a language loads
only when Fünf needs it; only listed words count; a word that is not in the list uses no row, shakes it and says
"Kein gültiges Wort" / "Not in word list"; Ä Ö Ü keys in German (screen and keyboard); DE/EN switch starts a new word.
Also verify guest and account scores. 1280 and 375. Args: BASE [COOKIE] [SHOTS_DIR]."""
import os
import re
import sys
from urllib.parse import urlsplit
from browser_routes import FIVE_ENDLESS_INIT, launch_browser
from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1]
COOKIE = sys.argv[2] if len(sys.argv) > 2 and "=" in sys.argv[2] else ""
if COOKIE:
    assert urlsplit(BASE).hostname == "127.0.0.1"
SHOTS = next((arg for arg in sys.argv[2:] if "=" not in arg), "") or os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"


def ctx_for(br, width, seen, signed=False):
    phone = width < 700
    c = br.new_context(viewport={"width": width, "height": 812 if phone else 800}, device_scale_factor=2 if phone else 1, has_touch=phone, is_mobile=phone)
    c.add_init_script(FIVE_ENDLESS_INIT)
    c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','gast')}catch(e){}")

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != H:
            r.abort(); return
        if u.path.startswith("/design/fuenf-words-"):
            seen.append(u.path)
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        if signed and r.request.method == "GET":
            h["cookie"] = COOKIE
        r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0))

    c.route("**/*", route)
    return c


def shot(pg, name):
    if SHOTS:
        pg.screenshot(path=os.path.join(SHOTS, name))


def row(pg, i):
    return pg.locator(".g-five .fr").nth(i)


def enter_word(pg, w):
    pg.locator(".win.focus").focus()
    for ch in w:
        pg.keyboard.press("Backspace") if ch == "<" else pg.keyboard.type(ch)
    pg.keyboard.press("Enter"); pg.wait_for_timeout(150)


def rated(pg, i):
    return row(pg, i).locator(".t, .o, .s").count()


def check_scores(br, errs):
    # A one-word fixture makes both solves and misses deterministic. No games
    # are posted to the Worker's signed-in test player, even on assertion errors.
    lookup = "**/design/fuenf-words-en.txt*"

    def words(route):
        route.fulfill(content_type="text/plain", body="[solutions]\nCLOUD\n[allowed]\nTRAIN\n")

    c = ctx_for(br, 375, [])
    page = c.new_page()
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.route(lookup, words)
    calls = []

    def unexpected(route):
        calls.append(route.request.url)
        route.abort()

    page.route("**/api/profile/games/**", unexpected)
    try:
        page.goto(f"https://{H}/en")
        page.locator('.dicon[data-open="five"]').press("Enter")
        score = page.locator(".win.focus .g-five .mnstat")
        expect(score).to_contain_text("Played 0")
        enter_word(page, "cloud")
        expect(score).to_have_text("Played 1 · Won 1 · Streak 1 (best 1)")
        page.reload()
        expect(score).to_have_text("Played 1 · Won 1 · Streak 1 (best 1)")
        page.evaluate("""() => {
            const normal = Storage.prototype.setItem;
            Storage.prototype.setItem = function(key, value) {
              if (key === "nwebos.five.stats.guest") throw new DOMException("Full", "QuotaExceededError");
              return normal.call(this, key, value);
            };
        }""")
        for played in [2, 3]:
            page.locator(".win.focus .fvnew").click()
            enter_word(page, "cloud")
            expect(score).to_contain_text(f"Played {played}")
            expect(score).to_contain_text("This tab only")
        assert not calls, calls
    finally:
        c.unroute_all(behavior="ignoreErrors"); c.close()

    c = ctx_for(br, 1280, [], signed=bool(COOKIE))
    c.add_init_script("""localStorage.setItem("nwebos.five.stats.guest", '{"played":8,"won":1}');""")
    page = c.new_page()
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.route(lookup, words)
    if not COOKIE:
        page.route(re.compile(r"/api/me(\?|$)"), lambda r: r.fulfill(json={"available": True, "user": {"id": "test", "name": "Player"}}))
    # No account data may be read from, or written to, the guest bucket.
    games = {
        "five:en": dict(played=1, won=1, streak=1, best_streak=1, dist=[1, 0, 0, 0, 0, 0]),
        "five:de": dict(played=2, won=1, streak=0, best_streak=1, dist=[0, 0, 0, 0, 1, 0]),
    }
    writes = []
    fault = False

    def scores(route):
        if route.request.method == "GET":
            if fault == "read":
                route.fulfill(status=503, json={"error": "temporarily unavailable"}); return
            route.fulfill(json={"user": {"id": who}, "games": games})
            return
        writes.append(route.request.post_data_json)
        if fault:
            route.abort(); return
        row = games["five:en"]
        row.update(played=2, won=2, streak=2, best_streak=2, dist=[1, 1, 0, 0, 0, 0])
        route.fulfill(json={"ok": True, "stats": row, "badges": []})

    page.route("**/api/profile/games/**", scores)
    try:
        page.goto(f"https://{H}/en" + ("/profile" if COOKIE else ""))
        who = page.evaluate("async () => String((await NwebOS.session()).id)")
        if COOKIE:
            page.locator('#wins [data-pane="p3-games"]').click()
            page.locator('#wins [data-p3] [data-open="five"]').click()
        else:
            page.locator('.dicon[data-open="five"]').press("Enter")
        score = page.locator(".win.focus .g-five .mnstat")
        expect(score).to_have_text("Played 3 · Won 2 · Streak 1 (best 1)")
        enter_word(page, "train")
        assert not writes
        # The read started on reopen may finish after the score is saved.
        page.evaluate("""() => {
            const normal = window.fetch;
            window.fetch = async (url, options) => {
              const response = await normal(url, options);
              if (url === "/api/profile/games/five") {
                window.fetch = normal;
                await new Promise(resolve => {
                  window.releaseScore = resolve;
                  document.documentElement.dataset.scoreHeld = "yes";
                });
              }
              return response;
            };
        }""")
        page.locator(".win.focus .wb.x").click()
        page.locator('.dicon[data-open="five"]').press("Enter")
        expect(page.locator(".win.closing .g-five")).to_have_count(0)
        expect(page.locator("html")).to_have_attribute("data-score-held", "yes")
        assert rated(page, 0) == 5
        enter_word(page, "cloud")
        expect(score).to_have_text("Played 4 · Won 3 · Streak 2 (best 2)")
        page.evaluate("releaseScore()")
        assert writes == [dict(game="five", variant="en", won=True, guesses=2, player=who)]
        if COOKIE:
            card = page.locator("#wins [data-p3]")
            expect(card.locator('[data-five-stat="streak"]')).to_have_text(["2"])   # the endless streak: Games tab only
            expect(card.locator('[data-five-daily="current"]')).to_have_count(3)   # header + overview + Games tab show the day streak
            expect(card.locator('[data-five-stat="rate"]')).to_have_text(["75 %", "75 %"])
            expect(card.locator("[data-five-distribution] i")).to_have_text(["1", "1", "0", "0", "1", "0"])
        page.locator(".win.focus .wb.x").click()
        page.locator('.dicon[data-open="five"]').press("Enter")
        expect(page.locator(".win.closing .g-five")).to_have_count(0)
        expect(score).to_have_text("Played 4 · Won 3 · Streak 2 (best 2)")
        expect(page.locator(".win.focus .fvmsg")).to_have_text("Got it!")
        assert rated(page, 1) == 5
        page.locator(".win.focus").press("Enter")
        assert len(writes) == 1
        fault = "write"
        page.locator(".win.focus .fvnew").click()
        enter_word(page, "cloud")
        expect(score).to_contain_text("Save not confirmed")
        fault = "read"
        score.locator("button").click()
        expect(score).to_contain_text("Scores unavailable")
        fault = False
        score.locator("button").click()
        expect(score).to_have_text("Played 4 · Won 3 · Streak 2 (best 2)")
        assert len(writes) == 2, "refresh must read, never repeat a write"
        assert page.evaluate("localStorage.getItem('nwebos.five.stats.guest')") == '{"played":8,"won":1}'
    finally:
        c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS Five: guest reload, separate account totals across languages, profile updates and safe refresh")


def check_window_controls(br, errs):
    """Nils, 17 Dec: maximise, type a word, Enter un-maximised the window instead of submitting, and a text caret
    sat on tiles. A clicked title-bar or menu control hands focus back to the game; Enter on a focused title-bar
    button submits a word in progress; no caret or I-beam on the board. Day and night, DE and EN."""
    def word(route):
        route.fulfill(content_type="text/plain", body="[solutions]\nCLOUD\n[allowed]\nTRAIN\nABOUT\nHABEN\nWOLKE\n")

    for night, lang, guess in [(False, "", "haben"), (True, "en", "about")]:
        c = ctx_for(br, 1280, [])
        c.add_init_script("localStorage.setItem('summer-theme','%s')" % ("summer-night" if night else "summer-day"))
        pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.route("**/design/fuenf-words-*.txt*", word)
        pg.goto(f"https://{H}/{lang}", wait_until="load")
        pg.locator("#startb").click(); pg.locator('#startm [data-open="five"]').click()
        win = pg.locator(".win.focus:has(.g-five)")
        expect(win.locator(".fvgrid .ft")).to_have_count(30)
        pg.wait_for_function("() => performance.getEntriesByType('resource').some(e => e.name.includes('/design/fuenf-words-'))", timeout=10000)
        mx = win.locator(".wb.mx")
        mx.click()
        expect(win).to_have_class(re.compile(r"\bmax\b"))
        assert pg.evaluate("document.activeElement === document.querySelector('.win.focus')"), "a clicked maximise button gives focus back to the window"
        for ch in guess:
            pg.keyboard.type(ch)
        pg.keyboard.press("Enter")
        expect(row(pg, 0).locator(".t, .o, .s")).to_have_count(5)
        expect(win).to_have_class(re.compile(r"\bmax\b"))
        assert not mx.evaluate("e => e.matches(':focus-visible')"), "no focus ring left on the maximise button"
        board = pg.evaluate("""() => { const t = document.querySelector('.win.focus .g-five .ft'), w = document.querySelector('.win.focus');
            return [getComputedStyle(t).caretColor, getComputedStyle(t).cursor, getComputedStyle(w.querySelector('.fvcount')).caretColor,
                    getComputedStyle(w.querySelector('.fvgrid')).userSelect]; }""")
        assert board == ["rgba(0, 0, 0, 0)", "default", "rgba(0, 0, 0, 0)", "none"], ("no caret or I-beam on the board", board)
        shot(pg, f"fuenf-max-enter-{lang or 'de'}-{'night' if night else 'day'}-1280.png")
        # View → Restore by mouse: typing goes to the game, not the menu trigger
        view = win.locator(".wm-trigger").nth(1)
        view.click(); win.locator(".wm-size").click()
        expect(win).not_to_have_class(re.compile(r"\bmax\b"))
        assert not view.evaluate("e => e === document.activeElement"), "a clicked menu command leaves the menu bar"
        pg.keyboard.type("w")
        expect(row(pg, 1)).to_have_text("W")
        # Keyboard on a title-bar button: with letters in the row Enter is the word's; with an empty row it
        # presses the button again (keyboard users can still maximise or close); Space always presses it.
        mx.focus()
        for ch in "olke":
            pg.keyboard.type(ch)
        pg.keyboard.press("Enter")
        expect(row(pg, 1).locator(".t, .o, .s")).to_have_count(5)
        expect(win).not_to_have_class(re.compile(r"\bmax\b"))
        expect(mx).to_be_focused()
        pg.keyboard.press("Enter")
        expect(win).to_have_class(re.compile(r"\bmax\b"))
        pg.keyboard.press("Space")
        expect(win).not_to_have_class(re.compile(r"\bmax\b"))
        # Minimise from the title bar, restore from the taskbar: typing still reaches the game
        win.locator(".wb.mn").click()
        expect(pg.locator(".win.min:has(.g-five)")).to_have_count(1)
        pg.locator("#tbtns .tbb").filter(has_text="Five" if lang else "Fünf").click()
        expect(pg.locator(".win.focus:has(.g-five)")).to_have_count(1)
        pg.keyboard.type("t")
        expect(row(pg, 2)).to_have_text("T")
        c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS Five window controls: maximise + Enter submits and stays maximised, menu and taskbar return focus, Enter on a title-bar button submits a typed word, no caret on the board (DE day, EN night)")


with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"
    br = launch_browser(p, chrome)
    errs = []

    seen = []
    c = ctx_for(br, 1280, seen); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"https://{H}/", wait_until="load"); pg.wait_for_timeout(300)
    assert not seen, ("no word list before Fünf is opened", seen)
    pg.locator("#startb").click(); pg.locator('#startm [data-open="five"]').click()
    pg.wait_for_selector(".g-five .fvgrid .ft")
    pg.wait_for_function("() => performance.getEntriesByType('resource').some(e => e.name.includes('/design/fuenf-words-de.txt'))", timeout=10000)
    assert all("-de.txt" in x for x in seen), ("only the German list", seen)
    # not a word: no row used, the row shakes, the message says so; the letters stay to fix
    enter_word(pg, "qqqqq")
    msg = pg.locator(".g-five .fvmsg")
    assert msg.inner_text() == "Kein gültiges Wort" and "err" in msg.get_attribute("class"), msg.inner_text()
    assert rated(pg, 0) == 0 and row(pg, 0).inner_text().replace("\n", "") == "QQQQQ", "the row is not used up"
    assert "shake" in row(pg, 0).get_attribute("class"), "the row shakes"
    shot(pg, "fuenf-invalid-de-1280.png")
    # fix it into a real word: rated, the message goes, the next row is active
    enter_word(pg, "<<<<<haben")
    assert rated(pg, 0) == 5 and msg.inner_text() in ("", "Geschafft!"), (rated(pg, 0), msg.inner_text())
    # Ä Ö Ü: on the screen keyboard and from the physical keyboard
    for k in "ÄÖÜ":
        assert pg.locator(f'.g-five .kb [data-k="{k}"]').count() == 1, k
    pg.locator('.g-five .kb [data-k="Ä"]').click(); pg.evaluate("k => document.querySelector('.win.focus').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))", "ö")   # a German keyboard's ö key (Playwright would insert text, no keydown)
    assert row(pg, 1).inner_text().replace("\n", "") == "ÄÖ", row(pg, 1).inner_text()
    print("PASS 1280 DE: list loads with Fünf only, invalid word keeps the row + shakes + 'Kein gültiges Wort', valid word rated, Ä/Ö/Ü keys")
    # English: a new word, its own list, no umlauts
    pg.locator(".g-five [data-v=en]").click(); pg.wait_for_timeout(100)
    assert rated(pg, 0) == 0 and row(pg, 0).inner_text().strip() == "", "switching the language starts a new word"
    assert pg.locator('.g-five .kb [data-k="Ä"]').count() == 0 and pg.locator(".g-five .kb [data-k=Y]").count() == 1
    pg.wait_for_function("() => performance.getEntriesByType('resource').some(e => e.name.includes('/design/fuenf-words-en.txt'))", timeout=10000)
    pg.evaluate("k => document.querySelector('.win.focus').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))", "ä"); assert row(pg, 0).inner_text().strip() == "", "no umlauts in English"
    enter_word(pg, "zzzzz")
    assert msg.inner_text() == "Not in word list" and rated(pg, 0) == 0
    shot(pg, "fuenf-invalid-en-1280.png")
    enter_word(pg, "<<<<<about")
    assert rated(pg, 0) == 5, "valid English word rated"
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS 1280 EN: new word on switch, English list, 'Not in word list', valid word rated")

    # phone: from the home screen; the German keyboard (11 keys a row) fits, the error shows
    seen = []
    c = ctx_for(br, 375, seen); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"https://{H}/", wait_until="load"); pg.wait_for_timeout(300)
    pg.locator('.dicon[data-open="five"]').click(); pg.wait_for_selector(".g-five .fvgrid .ft")
    pg.wait_for_function("() => performance.getEntriesByType('resource').some(e => e.name.includes('/design/fuenf-words-de.txt'))", timeout=10000)
    for ch in "QQQQQ":
        pg.locator(f'.g-five .kb [data-k="{ch}"]').click()
    pg.locator('.g-five .kb [data-k="↵"]').click(); pg.wait_for_timeout(150)
    assert pg.locator(".g-five .fvmsg").inner_text() == "Kein gültiges Wort" and rated(pg, 0) == 0
    w = pg.evaluate("(() => { const k = document.querySelector('.g-five .kb'); const rows = [...k.children].map(d => d.scrollWidth); return [Math.max(...rows), k.clientWidth, document.documentElement.scrollWidth]; })()")
    assert w[0] <= w[1] + 1 and w[2] <= 375, ("keyboard fits (1px sub-pixel rounding)", w)
    small = pg.evaluate("[...document.querySelectorAll('.g-five .kb button')].filter(b => b.getBoundingClientRect().width < 30 || b.getBoundingClientRect().height < 48).length")
    assert small == 0, ("keys stay tappable (>= 30x48, rows of 10 at most)", small)
    assert pg.evaluate("Math.max(...[...document.querySelectorAll('.g-five .kb div')].map(d => d.children.length))") <= 10, "phone: at most 10 keys a row (Ä Ö Ü in their own row)"
    # no dead zone: the point between two neighbouring keys hits one of them
    gapHit = pg.evaluate("(() => { const a = document.querySelector('.g-five .kb [data-k=Q]').getBoundingClientRect(), b = document.querySelector('.g-five .kb [data-k=W]').getBoundingClientRect(); const t = document.elementFromPoint((a.right + b.left) / 2, (a.top + a.bottom) / 2); return !!t && !!t.closest('.kb button'); })()")
    assert gapHit, "the gap between two keys still hits a key"
    err = pg.evaluate("(() => { const m = document.querySelector('.g-five .fvmsg'); const cs = getComputedStyle(m); return [cs.color, cs.backgroundColor]; })()")
    assert err == ["rgb(255, 255, 255)", "rgb(179, 38, 30)"], ("error chip white on dark red", err)
    shot(pg, "fuenf-invalid-de-375.png")
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS 375 DE: invalid word from the screen keyboard, 11-key rows fit, keys tappable")
    check_scores(br, errs)
    check_window_controls(br, errs)
    assert not errs, errs
    br.close()

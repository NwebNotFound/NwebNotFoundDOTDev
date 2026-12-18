#!/usr/bin/env python3
"""Resume an unfinished round (feat/game-resume, docs/profile-sync.md "games"): Five keeps its submitted guesses and
Pixel Mines its board after the window closes or the page reloads, with the note "Weiter, wo du aufgehört hast." /
"Picking up where you left off."; a finished round or New game clears it; the secret word and the mines are never
shown or stored in plain text. Signed in, a second browser (a second device) gets the round, and a round finished
there is cleared on the first. 1280 and 390, German and English, reduced motion.
Args: BASE [COOKIE] [SHOTS_DIR]. Score writes are answered by a fake, so no run reaches the test account's stats."""
import json
import os
import sys
from urllib.parse import urlsplit
from browser_routes import FIVE_ENDLESS_INIT, launch_browser
from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1]
COOKIE = sys.argv[2] if len(sys.argv) > 2 and "=" in sys.argv[2] else ""
if COOKIE:
    assert urlsplit(BASE).hostname == "127.0.0.1"
SHOTS = next((arg for arg in sys.argv[2:] if "=" not in arg), "") or os.environ.get("RESUME_SHOTS", "") or os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
KEY = "nwebos.games.resume"
WORDS = {"de": "[solutions]\nSONNE\n[allowed]\nBLATT\nHONIG\n", "en": "[solutions]\nCLOUD\n[allowed]\nTRAIN\nPIANO\n"}
NOTE = {"de": "Weiter, wo du aufgehört hast.", "en": "Picking up where you left off."}


def ctx_for(br, width, signed=False, reduced=False):
    phone = width < 700
    c = br.new_context(viewport={"width": width, "height": 812 if phone else 800}, device_scale_factor=2 if phone else 1, has_touch=phone, is_mobile=phone,
                       reduced_motion="reduce" if reduced else "no-preference")
    c.add_init_script(FIVE_ENDLESS_INIT)
    c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','gast')}catch(e){}")
    posts = []

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != H:
            r.abort(); return
        if u.path.startswith("/design/fuenf-words-"):
            r.fulfill(content_type="text/plain", body=WORDS["en" if "-en" in u.path else "de"]); return
        if u.path.startswith("/api/profile/games/") and r.request.method != "GET":
            # finished rounds are answered here: nothing is added to the shared test account
            r.fulfill(json={"ok": True, "stats": {"played": 1, "won": 1, "streak": 1, "best_streak": 1, "dist": [0, 0, 1, 0, 0, 0]}, "badges": [], "user": {"id": "x"}, "games": {}}); return
        if u.path == "/api/profile/sync":
            posts.append(r.request.post_data_json)
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
        h["host"] = "mc.nwebnotfound.dev"; h["x-nnf-test-host"] = H
        if signed:
            h["cookie"] = COOKIE
        r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), method=r.request.method, headers=h, post_data=r.request.post_data_buffer, max_redirects=0))

    c.route("**/*", route)
    return c, posts


def shot(pg, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOTS, name))


def open_app(pg, app):
    pg.wait_for_timeout(200)
    icon = pg.locator(f'.dicon[data-open="{app}"]')
    if pg.locator(f".win:not(.closing):not(.min) .g-{app}").count():
        pass                                  # the shell reopened the window with the page (phone layout restore)
    elif icon.count():
        icon.first.click()
    else:
        pg.locator("#startb").click(); pg.locator(f'#startm [data-open="{app}"]').first.click()
    pg.wait_for_selector(f".win.focus .g-{app}")
    pg.wait_for_timeout(150)


def close_app(pg, app):
    pg.locator(".win.focus .wb.x").click()
    expect(pg.locator(f".win:not(.closing) .g-{app}")).to_have_count(0)


def stored(pg):
    return pg.evaluate(f"localStorage.getItem('{KEY}')") or ""


def rated(pg, i):
    return pg.locator(".g-five .fr").nth(i).locator(".t, .o, .s").count()


def guess(pg, w):
    pg.locator(".win.focus").focus()
    pg.keyboard.type(w)
    pg.keyboard.press("Enter")
    pg.wait_for_timeout(200)


def five_round(pg, lang, words):
    open_app(pg, "five")
    pg.wait_for_function(f"() => performance.getEntriesByType('resource').some(e => e.name.includes('/design/fuenf-words-{lang}.txt'))", timeout=10000)
    for w in words:
        guess(pg, w)
    assert rated(pg, len(words) - 1) == 5, "the guesses are rated"


def check_five_resumed(pg, lang, n):
    expect(pg.locator(".win.focus .fvmsg")).to_have_text(NOTE[lang])
    for i in range(n):
        assert rated(pg, i) == 5, ("guess %d rated again" % i)
    assert rated(pg, n) == 0 and pg.locator(".g-five .fr").nth(n).inner_text().strip() == "", "the next row is empty"
    assert pg.locator(".g-five .fr .flip").count() == 0, "restored rows do not animate"
    assert pg.locator(".g-five .fr").nth(n).get_attribute("aria-current") == "step"
    expect(pg.locator(".win.focus .fvcount")).to_contain_text(f"{n + 1} / 6")


def board(pg):
    return pg.evaluate("[...document.querySelectorAll('.win.focus .g-mines .mngrid .c')].map(b => b.className + ':' + b.textContent)")


def mines_round(pg):
    open_app(pg, "mines")
    pg.locator(".win.focus .g-mines .mngrid .c").nth(40).click()
    assert pg.locator(".win.focus .g-mines .c.o").count() >= 9, "the first square opens an area"
    pg.locator(".win.focus .g-mines .flagm").click()
    pg.locator(".win.focus .g-mines .c:not(.o)").first.click()
    pg.locator(".win.focus .g-mines .flagm").click()
    pg.wait_for_timeout(600)                 # the save is debounced (400 ms)
    snap = board(pg)
    assert sum(1 for s in snap if " f" in s) == 1
    return snap


def check_mines_resumed(pg, snap, lang):
    expect(pg.locator(".win.focus .g-mines .mnst")).to_have_text(NOTE[lang])
    assert board(pg) == snap, "the same board"
    assert pg.locator(".win.focus .g-mines .c.m, .win.focus .g-mines .c.boom").count() == 0, "no mine is shown"
    assert pg.locator(".win.focus .g-mines .face").get_attribute("class") == "face"


def no_plain_secrets(pg, word):
    raw = stored(pg)
    assert raw and word not in raw and word.lower() not in raw, ("the word is not stored readable", raw[:200])
    for st in [c[0] for c in json.loads(raw).values() if c and c[0]]:
        assert "mine" not in json.dumps(st), st


with sync_playwright() as p:
    br = launch_browser(p, "/usr/bin/google-chrome")
    errs = []

    # 1280, German, guest
    c, _ = ctx_for(br, 1280); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"https://{H}/de", wait_until="load"); pg.wait_for_timeout(300)
    five_round(pg, "de", ["BLATT", "HONIG"])
    no_plain_secrets(pg, "SONNE")
    close_app(pg, "five"); open_app(pg, "five")
    check_five_resumed(pg, "de", 2)
    pg.reload(wait_until="load"); pg.wait_for_timeout(300); open_app(pg, "five")
    check_five_resumed(pg, "de", 2)
    shot(pg, "five-resume-de-1280.png")
    assert pg.locator(".win.focus .fvnew").is_visible(), "New word stays available"
    guess(pg, "SONNE")
    expect(pg.locator(".win.focus .fvmsg")).to_have_text("Geschafft!")
    assert json.loads(stored(pg))["five"][0] is None, "a finished round is cleared"
    pg.reload(wait_until="load"); pg.wait_for_timeout(300); open_app(pg, "five")
    assert rated(pg, 0) == 0 and pg.locator(".win.focus .fvmsg").inner_text() != NOTE["de"], "a finished round never comes back"
    close_app(pg, "five")
    snap = mines_round(pg)
    close_app(pg, "mines"); open_app(pg, "mines")
    check_mines_resumed(pg, snap, "de")
    pg.reload(wait_until="load"); pg.wait_for_timeout(300); open_app(pg, "mines")
    check_mines_resumed(pg, snap, "de")
    shot(pg, "mines-resume-de-1280.png")
    pg.locator(".win.focus .g-mines .face").click()
    assert json.loads(stored(pg))["mines"][0] is None and pg.locator(".win.focus .g-mines .c.o").count() == 0, "New game clears the saved board"
    pg.reload(wait_until="load"); pg.wait_for_timeout(300); open_app(pg, "mines")
    assert pg.locator(".win.focus .g-mines .c.o").count() == 0 and pg.locator(".win.focus .g-mines .mnst").inner_text() != NOTE["de"]
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS 1280 DE guest: Five and Pixel Mines resume after closing and reloading; finished / New game clears; no plain secrets")

    # 390, English, guest, reduced motion
    c, _ = ctx_for(br, 390, reduced=True); pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(f"https://{H}/en", wait_until="load"); pg.wait_for_timeout(300)
    five_round(pg, "en", ["TRAIN"])
    pg.reload(wait_until="load"); pg.wait_for_timeout(300); open_app(pg, "five")
    check_five_resumed(pg, "en", 1)
    assert pg.evaluate("document.documentElement.scrollWidth") <= 390
    shot(pg, "five-resume-en-390.png")
    pg.locator(".win.focus .seg2 [data-v=de]").click()
    assert json.loads(stored(pg))["five"][0] is None, "the other language starts a new word and drops the saved one"
    close_app(pg, "five")
    snap = mines_round(pg)
    pg.reload(wait_until="load"); pg.wait_for_timeout(300); open_app(pg, "mines")
    check_mines_resumed(pg, snap, "en")
    assert pg.evaluate("document.documentElement.scrollWidth") <= 390
    shot(pg, "mines-resume-en-390.png")
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS 390 EN guest (reduced motion): resumed without animation, language switch drops the round")

    if COOKIE:
        # two devices, one account: A plays, B (a phone) continues, B finishes Five, A no longer offers it
        a, a_posts = ctx_for(br, 1280, signed=True); pa = a.new_page(); pa.on("pageerror", lambda e: errs.append(str(e)))
        pa.goto(f"https://{H}/en", wait_until="load"); pa.wait_for_timeout(300)
        pa.evaluate("async () => { await NwebOS.session(); }")
        five_round(pa, "en", ["TRAIN", "PIANO"])
        close_app(pa, "five")
        snap = mines_round(pa)
        with pa.expect_request(lambda r: r.url.endswith("/api/profile/sync") and r.method == "POST", timeout=12000):
            pass
        pa.wait_for_timeout(500)
        games = [x for x in a_posts if x and x.get("ns") == "games"]
        assert games and set(games[-1]["json"]["c"]) == {"five", "mines"}, a_posts
        b, b_posts = ctx_for(br, 390, signed=True); pb = b.new_page(); pb.on("pageerror", lambda e: errs.append(str(e)))
        pb.goto(f"https://{H}/de", wait_until="load")
        pb.wait_for_function(f"() => !!localStorage.getItem('{KEY}')", timeout=10000)
        open_app(pb, "five")
        check_five_resumed(pb, "en", 2)
        shot(pb, "five-resume-second-device-390.png")
        close_app(pb, "five"); open_app(pb, "mines")
        check_mines_resumed(pb, snap, "de")
        shot(pb, "mines-resume-de-390.png")
        close_app(pb, "mines"); open_app(pb, "five")
        guess(pb, "CLOUD")
        expect(pb.locator(".win.focus .fvmsg")).to_have_text("Got it!")
        with pb.expect_request(lambda r: r.url.endswith("/api/profile/sync") and r.method == "POST", timeout=12000):
            pass
        pb.wait_for_timeout(500)
        pa.reload(wait_until="load")
        pa.wait_for_function(f"() => {{ try {{ return JSON.parse(localStorage.getItem('{KEY}')).five[0] === null; }} catch (e) {{ return false; }} }}", timeout=10000)
        open_app(pa, "five")
        assert rated(pa, 0) == 0 and pa.locator(".win.focus .fvmsg").inner_text() != NOTE["en"], "finished on B: cleared on A"
        shot(pa, "five-cleared-after-other-device-en-1280.png")
        close_app(pa, "five"); open_app(pa, "mines")
        check_mines_resumed(pa, snap, "en")
        shot(pa, "mines-resume-en-1280.png")
        pa.locator(".win.focus .g-mines .face").click()       # leave the account clean
        pa.wait_for_timeout(5600)
        for x in (a, b):
            x.unroute_all(behavior="ignoreErrors"); x.close()
        print("PASS signed in: a second device gets the round, a round finished there is cleared on the first")
    assert not errs, errs
    br.close()

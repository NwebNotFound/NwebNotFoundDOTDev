#!/usr/bin/env python3
"""Check the About contact page and recover from blocked, broken and missing app scripts."""
import os
import re
from pathlib import Path
import sys
from urllib.parse import urlsplit, unquote

from playwright.sync_api import sync_playwright, expect
from browser_routes import FIVE_ENDLESS_INIT, close_routed_context, launch_browser

# The first session check of a page asks /api/me?sync=1 (docs/profile-sync.md): fixtures answer both addresses.
API_ME = re.compile(r"/api/me(\?|$)")

BASE, OWNER = sys.argv[1:3]
assert urlsplit(BASE).hostname == "127.0.0.1"
HOST = "nwebnotfound.dev"
ORIGIN = "https://" + HOST
SHOTS = os.environ.get("E2E_SCREENS_DIR")
PUBLIC = Path(__file__).resolve().parents[1] / "public"


def window(browser, width, height, night, signed=False):
    ctx = browser.new_context(viewport={"width":width,"height":height}, has_touch=width<700,
                              is_mobile=width<700, reduced_motion="reduce", service_workers="block")
    ctx.add_init_script(FIVE_ENDLESS_INIT)
    theme = "summer-night" if night else "summer-day"
    ctx.add_init_script("localStorage.setItem('summer-theme', '"+theme+"');localStorage.setItem('nwebos.mute','1')")
    if signed:
        name, value = OWNER.split("=", 1)
        ctx.add_cookies([dict(name=name, value=unquote(value), domain=HOST, path="/", secure=True, httpOnly=True)])
    fails = {}

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != HOST or r.request.method != "GET":
            return r.abort()
        if u.path.startswith("/design/"):
            if u.path in fails:
                issue = fails.pop(u.path)
                if issue == "offline":
                    return r.abort()
                return r.fulfill(content_type="text/javascript", body=issue)
            path = (PUBLIC / u.path.lstrip("/")).resolve()
            if path.is_relative_to(PUBLIC) and path.is_file():
                return r.fulfill(path=path)
            return r.fulfill(status=404)
        h = {"host":"mc.nwebnotfound.dev","x-nnf-test-host":HOST}
        if signed:
            h["cookie"] = OWNER
        response = r.fetch(url=BASE+u.path+("?"+u.query if u.query else ""),headers=h,max_redirects=0)
        return r.fulfill(response=response)

    ctx.route("**/*",route)
    p = ctx.new_page()
    p.set_default_timeout(7000)
    return ctx, p, fails


def about(browser):
    for w,h,lang in [(393,786,"en"),(320,648,"de"),(430,880,"de"),(1280,800,"en")]:
        ctx,p,_ = window(browser,w,h,w in (393,320),signed=w==393)
        try:
            p.goto(ORIGIN+"/"+lang+"/about")
            body = p.locator(".win.focus .bio")
            expect(body.locator("h1")).to_be_visible()
            if w==393:
                expect(p.locator(".win.focus .wt .wb.more")).to_be_visible()   # phones: the menu is the ⋯ sheet
            expect(body.locator(".about-links a")).to_have_count(2)
            expect(body.locator(".about-links svg")).to_have_count(2)
            expect(body.locator(".about-picture")).to_have_attribute("data-studio-cat","")
            assert "↗" not in body.inner_text()
            p.evaluate("document.fonts.ready")
            if SHOTS:
                target = p if w<700 else p.locator(".win.focus")
                target.screenshot(path=str(Path(SHOTS)/("contact-"+browser.browser_type.name+"-"+str(w)+".png")))
            assert body.evaluate("e=> e.scrollWidth <= e.clientWidth+1")
            if w < 700:
                assert body.locator(".about-links a, .about-open a").evaluate_all(
                    "a=>a.every(b=>b.getBoundingClientRect().height>=44)")
                assert body.evaluate("""e=> e.querySelector('.about-open').getBoundingClientRect().top
                    - e.querySelector('.props').getBoundingClientRect().bottom < 30""")
            body.locator(".about-projects").click()
            expect(p.locator(".win.focus .project-catalog")).to_be_visible()
        finally:
            close_routed_context(ctx)
    print("PASS About, two languages, phone and desktop, social icons and Projects", flush=True)


def project_links(browser):
    for w,h,lang in [(1280,800,"en"),(320,587,"de")]:
        phone = w < 700
        ctx,p,_ = window(browser,w,h,phone)
        errors=[]
        p.on("pageerror",lambda e: errors.append(str(e)))
        try:
            path = ORIGIN + ("/en" if lang == "en" else "") + "/portfolio"
            p.goto(path)
            win = p.locator(".win.focus")
            menu = win.locator(".wt .wb.more") if phone else win.locator(".wm-trigger").first
            rows = win.locator(".files [data-project-id]:not(:has(.game-lead))")  # the game stays on top
            expect(rows.nth(1)).to_be_attached()
            first = rows.first.get_attribute("data-project-id")
            last = rows.last.get_attribute("data-project-id")
            expect(win.locator("[aria-current=true]")).to_have_count(0)
            p.evaluate("""() => Object.defineProperty(navigator, "clipboard", {value: {writeText: async url => {
                if (!window.acceptCopy) throw Error("Manual copy");
                window.copied = url;
            }}})""")

            def share():
                if phone:
                    menu.tap()
                    p.locator(".shx.wms .wms-row").first.tap()
                else:
                    menu.press("ArrowDown")
                    win.locator(".wm-panel:visible button").first.press("Enter")
                expect(p.locator(".project-share select")).to_be_focused()

            share()
            box = p.locator(".project-share")
            picker = box.locator("select")
            picker.select_option(value=last)
            link = ORIGIN + "/" + lang + "/portfolio?project=" + last
            expect(box.locator("textarea")).to_have_value(link)
            assert box.locator("textarea").evaluate("i=>i.scrollHeight <= i.clientHeight+1 && i.scrollWidth <= i.clientWidth+1")
            if phone: assert picker.evaluate("s=>getComputedStyle(s).colorScheme") == "dark"
            assert box.evaluate("e => e.scrollWidth <= e.clientWidth+1")
            if SHOTS:
                p.screenshot(path=str(Path(SHOTS)/("share-"+browser.browser_type.name+"-"+str(w)+".png")))
            if phone: box.locator("[data-share]").tap()
            else: box.locator("[data-share]").press("Enter")
            expect(box.locator("textarea")).to_be_focused()
            assert box.locator("textarea").evaluate("i=>i.selectionStart===0 && i.selectionEnd===i.value.length")
            p.keyboard.press("Escape")
            expect(menu).to_be_focused()
            expect(p).to_have_url(path+"?project="+last)
            expect(rows.last).to_have_attribute("aria-current","true")
            expect(p.locator('.lang a[hreflang=en]').first).to_have_attribute("href","/en/portfolio?project="+last)
            expect(p.locator('.lang a[hreflang=de]').first).to_have_attribute("href","/de/portfolio?project="+last)

            share()
            expect(picker).to_have_value(last)
            picker.select_option(value=first)
            p.evaluate("window.acceptCopy=true")
            box.locator("[data-share]").click()
            expect(box).to_have_count(0)
            expect(menu).to_be_focused()
            assert p.evaluate("window.copied") == ORIGIN + "/" + lang + "/portfolio?project=" + first
            expect(rows.first).to_have_attribute("aria-current","true")
            p.go_back()
            expect(rows.last).to_have_attribute("aria-current","true")
            p.reload()
            expect(rows.last).to_have_attribute("aria-current","true")
            expect(rows.last).to_be_in_viewport()
            marked = win.locator('.files li[aria-current=true]')
            if phone:
                p.set_viewport_size({"width": 812, "height": 375})
                expect(marked).to_be_in_viewport(ratio=0.98)
                p.reload()
                expect(marked).to_be_in_viewport(ratio=0.98)
            for expected in [rows.last, rows.first, rows.last]:
                win.locator('[data-sort=name]').click()
                expect(expected).to_have_attribute("data-project-id", last)
                expect(marked).to_have_attribute("data-project-id", last)
                expect(marked).to_be_in_viewport(ratio=0.98)
            if phone:
                for width, height in [(320, 284), (844, 390), (w, h)]:
                    p.set_viewport_size({"width": width, "height": height})
                    expect(marked).to_be_in_viewport(ratio=0.98)
                    assert marked.evaluate("""row => {
                        const r = row.getBoundingClientRect();
                        return row.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
                    }"""), "the selected row should not be hidden behind the header"
            # A closed folder can still be in the browser's history. Back
            # must refresh it, even if the hidden source still has old rows.
            win.locator('.tasks [data-open="chirp"][href$="tab=guestbook"]').click()
            expect(p.locator(".win.focus .chirp[data-f=guestbook]")).to_be_visible()
            expect(p.locator('.win.focus .ch-tabs [data-ch-f="guestbook"]')).to_have_attribute("aria-current", "page")
            p.locator(".win:has(.projects) .wb.x").evaluate("b=>b.click()")
            expect(p.locator(".win .projects")).to_have_count(0)
            p.evaluate("""() => {
                document.querySelector('#app-portfolio .files b').textContent = 'Stale project';
                document.dispatchEvent(new Event('nwebos:projects-changed'));
                const get = window.fetch;
                window.folderReads = 0;
                window.fetch = async (...args) => {
                    const reply = await get(...args);
                    if (!String(args[0]).split('?')[0].endsWith('/portfolio')) return reply;
                    window.folderReads++;
                    if (window.folderReads === 1) {
                        await new Promise(resolve => {
                            window.releaseFolder = resolve;
                            document.documentElement.dataset.held = "true";
                        });
                    }
                    return reply;
                };
            }""")
            p.go_back()
            expect(p.locator("html")).to_have_attribute("data-held", "true")
            assert p.evaluate("window.folderReads > 0"), "Back reopened stale Projects"
            p.evaluate("""() => {
                document.dispatchEvent(new Event('nwebos:projects-changed'));
                releaseFolder();
            }""")
            expect(rows.last).to_have_attribute("aria-current","true")
            expect(win.locator(".files b").first).not_to_have_text("Stale project")
            assert p.evaluate("window.folderReads >= 2"), "A change during the first response was missed"
            p.goto(path+"?project=999999999")
            expect(p).to_have_url(path)
            expect(win.locator("[aria-current=true]")).to_have_count(0)
            assert not errors, errors
        finally:
            close_routed_context(ctx)
    print("PASS project links, blocked clipboard, touch, focus, history, reload, sort and withdrawn links", flush=True)


def first_session_failure(browser):
    ctx,p,_ = window(browser,375,780,True)
    users = [None]
    def me(r):
        if not users[0]: return r.fulfill(status=503,json={"error":"offline"})
        r.fulfill(json={"available":True,"user":{"id":"guest-test","name":users[0]}})
    p.route(API_ME,me)
    p.route("**/api/profile/games/five",lambda r:r.fulfill(json={
        "user":{"id":"guest-test"},"games":{"five:en":dict(played=3,won=1,streak=0,best_streak=1)}
    }))
    try:
        # Keep the original desktop mounted and intercept any verification
        # widget in the local fixture. No message is sent.
        p.goto(ORIGIN+"/en/chirp?tab=guestbook")
        p.evaluate("async () => { await NwebOS.session(); window.originalDesktop = true; }")
        composer = p.locator(".win [data-gb-compose]")
        expect(composer.locator("form")).to_have_count(0)
        users[0] = "Example"
        p.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(p.locator("#smname")).to_have_text("Example")
        expect(composer.locator(".gb-caption b")).to_have_text("Example")
        composer.locator("textarea").evaluate("t=>t.value='Do not clear this'")
        users[0] = "Updated name"
        p.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(composer.locator(".gb-caption b")).to_have_text("Updated name")
        expect(composer.locator("textarea")).to_have_value("Do not clear this")
        assert p.evaluate("originalDesktop")
        p.locator(".win.focus .wb.x").click()
        users[0] = None
        p.route("**/design/fuenf-words-en.txt*", lambda r:r.fulfill(
            content_type="text/plain", body="[solutions]\nCLOUD\n[allowed]\nTRAIN\n"))
        writes = []
        p.on("request", lambda r: writes.append(r.url) if r.url.endswith("/games/run") else None)
        p.goto(ORIGIN+"/en")
        p.locator('.dicon[data-open="five"]').tap()
        score = p.locator(".win.focus .g-five .mnstat")
        expect(score).to_contain_text("Scores unavailable")
        p.locator(".win.focus").focus()
        p.keyboard.type("cloud")
        p.keyboard.press("Enter")
        expect(score).to_contain_text("Saved on this device")
        assert p.evaluate("JSON.parse(localStorage.getItem('nwebos.five.stats.guest')).won") == 1
        users[0] = "Recovered"
        p.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(score).to_contain_text("Played 3 · Won 1")
        expect(p.locator(".win.focus .fvmsg")).to_have_text("Got it!")
        assert p.evaluate("JSON.parse(localStorage.getItem('nwebos.five.stats.guest')).won") == 1
        assert not writes, writes
    finally:
        close_routed_context(ctx)
    print("PASS first session failure, Guestbook recovery, preserved message and Five account totals", flush=True)


def recovery(browser):
    for app,script,ready in [("admin","admin",".admin-tile"),("music","studio",".beatmaker")]:
        ctx,p,fails = window(browser,393,786,True,app=="admin")
        errors=[]
        p.on("pageerror",lambda e: errors.append(str(e)))
        try:
            fails["/design/nwebos-"+script+".js"]="offline"
            p.goto(ORIGIN+"/en/"+app)
            retry = p.locator(".win.focus .module-error button")
            expect(retry).to_be_visible()
            retry.tap()
            expect(p.locator(".win.focus "+ready).first).to_be_visible()
            expect(retry).to_have_count(0)
            assert not fails
            assert not errors, errors
        finally:
            close_routed_context(ctx)
    ctx,p,fails = window(browser,375,780,False,True)
    try:
        # A registered app can also fail while mounting. Its second attempt must
        # get a fresh copy of the server markup in the same window.
        fails["/design/nwebos-admin.js"] = """let first=true;
            NwebOS.register('admin',{async mount(node){
                if(first){first=false;throw new Error('test failure')}
                node.innerHTML='<p id="recovered">OK</p>'
            }})"""
        p.goto(ORIGIN+"/de/admin")
        btn=p.locator(".win.focus .module-error button")
        expect(btn).to_have_text("Erneut versuchen")
        btn.tap()
        expect(p.locator(".win.focus #recovered")).to_have_text("OK")
        expect(p.locator(".win.focus")).to_have_count(1)
    finally:
        close_routed_context(ctx)
    print("PASS failed script and rejected mount, in-window recovery without a reload", flush=True)


def session_changes(browser):
    # No real sign-in. A second tab can log in, sign out, or temporarily
    # fail to reach the session store while this desktop stays open.
    for phone in (False, True):
        ctx,p,_ = window(browser,393 if phone else 1280,790,phone)
        responses = []
        current = [{"name": "Sample account", "id": "10001", "avatar": "https://cdn.discordapp.com/avatars/10001/x.png"}]
        def session(route):
            responses.append(route.request.url)
            if current[0] == "offline":
                return route.fulfill(status=503, json={"error":"offline"})
            # like the Worker: the first check (?sync=1) carries the cross-device rows, a plain check does not
            return route.fulfill(json={"available":True, "user":current[0], **({"sync":{}} if "sync=1" in route.request.url else {})})
        p.route(API_ME, session)
        p.route("https://cdn.discordapp.com/**", lambda r: r.fulfill(
            content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"></svg>'))
        def wake():
            with p.expect_response(lambda r:r.url.endswith("/api/me")):
                p.evaluate("""() => {
                    window.dispatchEvent(new Event('focus'));
                    document.dispatchEvent(new Event('visibilitychange'));
                    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))
                }""")
        try:
            p.goto(ORIGIN+("/de" if phone else "/en"))
            expect(p.locator("#smname")).to_have_text("Sample account")
            p.evaluate("window.originalDesktop = true")
            if phone:
                p.locator("[data-quick]").tap()
                expect(p.locator(".qs .acct")).to_contain_text("Sample account")
            else:
                p.locator("#startb").click()
            current[0] = "offline"
            wake()
            assert p.evaluate("async () => (await NwebOS.session()).name") == "Sample account"
            current[0] = None
            wake()
            expect(p.locator("#smname")).to_have_text("Gast" if phone else "Guest")
            expect(p.locator("[data-tacct] img")).to_have_count(0)
            expect(p.locator("[data-tacct]")).to_have_attribute("aria-label", "Anmelden" if phone else "Sign in")
            assert p.evaluate("async () => (await NwebOS.session()) === null && __me.user === null")
            if phone:
                expect(p.locator(".qs .acct b")).to_have_text("Anmelden")
            current[0] = {"name":"New account","id":"10002","avatar":"https://cdn.discordapp.com/avatars/10002/local.png"}
            wake()
            expect(p.locator("#smname")).to_have_text("New account")
            expect(p.locator("[data-tacct]")).to_have_attribute("aria-label", "New account")
            for img in ("#smav","[data-me-av]","[data-qav]","[data-tacct] img"):
                expect(p.locator(img)).to_have_attribute("src",current[0]["avatar"])
            if phone:
                expect(p.locator(".qs .acct")).to_contain_text("New account")
                expect(p.locator(".qs [data-qlogout]")).to_be_visible()
            assert p.evaluate("originalDesktop && __me.user.id === '10002'")
            # load, three foreground checks, and the new account asks once more for its sync rows (docs/profile-sync.md)
            assert [u.split("/api/me")[1] for u in responses] == ["?sync=1", "", "", "", "?sync=1"], responses
        finally:
            close_routed_context(ctx)
    print("PASS account change, foreground checks, offline, Start and phone quick menu", flush=True)


with sync_playwright() as pw:
    browser = launch_browser(pw)
    try:
        about(browser)
        project_links(browser)
        first_session_failure(browser)
        recovery(browser)
        session_changes(browser)
    finally:
        browser.close()

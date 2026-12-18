#!/usr/bin/env python3
"""Exercise the actual NwebOS renderers + shell with isolated, changing public data.

No external requests, admin session or database writes. Accepts the usual
BASE and cookie arguments for the e2e runner but deliberately uses neither.
"""
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from browser_routes import close_routed_context

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
ORIGIN = "https://blog-refresh.test"
# Generate full pages once. A 404 uses the real notfound app. The withdrawn
# URL also models an admin session, which can get a private 200 instead.
RENDER = """
import {nwebosPage} from "./src/nwebos.js";
import {blogList, blogPost, notfound, writing} from "./src/nwebos-apps.js";
import {chirp, chirpNews, chirpFragment} from "./src/chirp.js";
const pages = {};
for (const lang of ["en", "de"]) {
  const post = (slug, title, category = "musik") => ({
    lang, slug, title, category, status: "published", tags: ["studio"], published_at: 1701000000000,
    summary: "Notes on " + title, html: "<p>Body of " + title + "</p>", toc: [], body_len: 100
  });
  const a = post("keys","Keys"), b = post("build","Workshop","bauen");
  b.tags = ["code"]; b.published_at = 1690000000000;
  const song = (slug, n) => post(slug, (lang === "en" ? "Harmonica " : "Harmonika ") + n);
  const variants = {
    start:[a,b], added:[song("one",1),a,b], edited:[song("one",2),a,b], moved:[song("two",3),a,b],
    withdrawn:[a,b], single:[a], empty:[]
  };
  const page = (app,path,html,title) => nwebosPage({lang,app,path,title,content:{[app]: html}});
  const read = (p,preview) => page("blog-post", "/blog/"+p.slug, blogPost(lang,p,{}, {preview}),p.title);
  pages[lang] = {home:nwebosPage({lang}), draft:read(post("one","Secret sketch"), true),
                 private:read(post("two","Private notes"), true),
                 missing:page("notfound","/blog/one",notfound(lang,"/blog/one"))};
  const releases = Array.from({length: 22}, (_,i) => ({
    day:"2027-01-"+String(i+1).padStart(2,"0"), area:"website", title_de:"Build "+(i+1), text_de:"Release notes"
  }));
  pages[lang].news = {};
  for (let n=1; n<=5; n++) {
    const rows = [{day:"2027-02-0"+n, area:"website", title_de:"Update "+n, text_de:"Details",
                   pr_url:"https://github.com/NwebNotFound/NwebNotFoundDOTDev/pull/"+(300+n)}, ...releases];
    const music = {day:"2027-02-02", area:"music", title:"Fence Cat", text:"New track", id:"music:abc",
                   published_at:1801569600000, href:"/en/music?track=abc"};
    const blog = {day:"2027-02-02", area:"blog", title:"Harmonica 1", text:"New post", id:"blog:one",
                  published_at:1801569600000, href:"/en/blog/one"};
    const story = {day:"2027-02-02", area:"stories", title:"The new chapter", text:"Night Train",
                   id:"stories:train", published_at:1801569600000, href:"/en/writing/train/4"};
    const extra = n === 2 ? [music, blog, story] : [];
    pages[lang].news[n] = chirpFragment(lang, new Date("2027-02-03"), rows, extra);
    if (n === 1) pages[lang].startPage = page("chirp", "/chirp", chirp(lang, {news: chirpNews(lang, new Date("2027-02-03"), rows, extra)}));
  }
  pages[lang].writing = page("writing", "/writing", writing(lang));
  for (const [name, posts] of Object.entries(variants)) {
    const data = {posts, blog:page("blog","/blog",blogList(lang,posts))};
    for (const p of posts) if (p.slug === "one" || p.slug === "two") data[p.slug] = read(p,false);
    pages[lang][name] = data;
  }
}
process.stdout.write(JSON.stringify(pages));
"""
PAGES = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", RENDER], cwd=ROOT))

# Hold *completed* reads at the browser fetch boundary. The newer publication
# can reach the UI first, without timing assumptions or sleeping in route handlers.
INIT = """
window.hold = []; window.held = []; window.newsResponses = [];
const realFetch = window.fetch;
window.fetch = async (...args) => {
  const path = new URL(args[0], location.href).pathname;
  const i = hold.indexOf(path);
  if (i !== -1) hold.splice(i, 1);
  const response = await realFetch(...args);
  if (String(args[0]).startsWith("/api/changelog")) newsResponses.push([args[1].credentials, response.status]);
  if (i !== -1) await new Promise(resolve => held.push({path, resolve}));
  return response;
};
window.releaseHeld = path => {
  held.splice(0).forEach(r => !path || r.path === path ? r.resolve() : held.push(r));
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
};
window.publish = () => document.dispatchEvent(new Event('nwebos:blog-changed'));
try { localStorage.removeItem("nwebos.wins"); localStorage.setItem("nwebos.mute", "1"); } catch {}
"""


class Blog:
    def __init__(self, browser, mode, saved=None, hold=(), touch=False):
        self.state = "start"
        self.requests = []
        self.version = 1
        self.conditional = 0
        self.errors = []
        self.ctx = browser.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce",
                                       service_workers="block", has_touch=touch, is_mobile=touch)
        self.ctx.route("**/*", self.route)
        self.ctx.add_init_script(INIT + {
            "channel": 'Object.defineProperty(window,"localStorage",{get(){throw new DOMException("Denied")}});',
            "storage": 'window.BroadcastChannel = undefined;',
        }[mode] + (f"""
          localStorage.setItem("nwebos.wins",JSON.stringify({json.dumps(saved)}));
          window.hold = {json.dumps(hold)};
        """ if saved else ""))

    def page(self, path, phone=False, clock=False):
        page = self.ctx.new_page()
        if clock:
            page.clock.install()
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        if phone:
            page.set_viewport_size({"width": 375, "height": 812})
        page.goto(ORIGIN + path)
        return page

    def route(self, route):
        req = route.request
        u = urlsplit(req.url)
        if u.hostname != "blog-refresh.test" or req.method != "GET":
            return route.abort()
        if u.path.startswith("/design/"):
            asset = (PUBLIC / u.path.lstrip("/")).resolve()
            if asset.is_relative_to(PUBLIC) and asset.is_file():
                return route.fulfill(path=asset)
            return route.fulfill(status=404)
        if u.path.startswith("/api/") and u.path not in ("/api/blog", "/api/changelog"):
            return route.fulfill(json={})
        self.requests.append(u.path + "?" + u.query)
        if self.state == "failed":
            return route.fulfill(status=503, body="offline")
        lang = "en" if u.path.startswith("/en/") or "lang=en" in u.query else "de"
        pages = PAGES[lang]
        data = pages[self.state]
        if u.path == "/api/blog":
            return route.fulfill(json={"posts": data["posts"]})
        if u.path == "/api/changelog":
            tag = f'"v{self.version}"'
            if req.headers.get("if-none-match") == tag:
                self.conditional += 1
                # Playwright's WebKit route handler rejects all 3xx statuses.
                # Exercise the unchanged-200 path there and actual 304 in Chromium.
                if self.ctx.browser.browser_type.name != "webkit":
                    return route.fulfill(status=304)
            return route.fulfill(content_type="text/html; charset=utf-8", headers={"etag": tag},
                                 body=pages["news"][str(self.version)])
        if u.path.endswith("/chirp"):
            return route.fulfill(content_type="text/html; charset=utf-8", body=pages["startPage"])
        if u.path.endswith("/writing"):
            return route.fulfill(content_type="text/html; charset=utf-8", body=pages["writing"])
        key = u.path.rsplit("/", 1)[-1]
        html = pages["home"] if not key else data.get(key)
        if "preview=" in u.query:
            html = pages["draft"]
        elif key == "two" and self.state == "withdrawn":
            html = pages["private"]
        route.fulfill(content_type="text/html; charset=utf-8", body=html or pages["missing"],
                      status=200 if html else 404)

    def publish(self, page, state):
        self.state = state
        page.evaluate("publish()")

    def close(self):
        close_routed_context(self.ctx)
        assert not self.errors, self.errors


def cross_tab(browser):
    blog = Blog(browser, "channel")
    listing = blog.page("/en/blog?topic=musik&tag=studio&month=2023-11&q=har")
    phone = blog.page("/", phone=True)
    phone.locator("#hq").fill("harmon")
    field = listing.locator(".win [data-bq]")
    listing.evaluate("hold = ['/en/blog']")
    blog.publish(listing, "added")
    listing.wait_for_function("held.length === 1")
    field.fill("HaRmon")
    field.evaluate("e => e.setSelectionRange(1,3)")
    url = listing.url
    listing.evaluate("releaseHeld()")
    rows = listing.locator(".win .bl-main [data-q]:not([hidden])")
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text("Harmonica 1")
    expect(field).to_be_focused()
    expect(field).to_have_value("HaRmon")
    assert field.evaluate("e => [e.selectionStart,e.selectionEnd]") == [1, 3]
    assert listing.url == url and "topic=musik" in url
    expect(listing.locator(".win [data-filter-tag]")).to_have_value("studio")
    expect(listing.locator(".win [data-month]")).to_have_value("2023-11")
    expect(listing.locator('.win .cats [data-cat="musik"]')).to_have_attribute("aria-pressed", "true")
    phone.locator("#hres button", has_text="Harmonika 1").click()
    expect(phone.locator(".win.focus .rd .post h1")).to_have_text("Harmonika 1")
    listing.evaluate("NwebOS.open('/en/blog/one')")
    listing.locator(".win.focus .mn").click()
    listing.evaluate("NwebOS.open('/en/about')")
    listing.locator('.dicon[data-open="mines"]').click()
    expect(listing.locator(".win.focus .wm-trigger").first).to_be_visible()
    listing.locator("#startb").click()
    listing.locator("#smq").fill("harmon")
    results = listing.locator("#smres button[data-i]")
    expect(results).to_contain_text("Harmonica 1")
    snapshot = "() => [location.href, history.length, document.activeElement.id, document.title]"
    before = listing.evaluate(snapshot)
    # A slow, older refresh must not overwrite the next edit, reopen the reader,
    # steal Start menu focus or add a history entry.
    listing.evaluate("hold = ['/en/blog','/en/blog/one','/api/blog']")
    blog.publish(listing, "added")
    listing.wait_for_function("held.length === 3")
    blog.publish(phone, "edited")
    expect(results).to_contain_text("Harmonica 2")
    expect(listing.locator(".win.min .rd .post h1")).to_have_text("Harmonica 2")
    expect(rows).to_contain_text("Harmonica 2")
    expect(phone.locator(".win.focus .rd .post h1")).to_have_text("Harmonika 2")
    listing.evaluate("releaseHeld()")
    expect(results).to_have_count(1)
    expect(results).to_contain_text("Harmonica 2")
    expect(listing.locator(".win.min .tt")).to_have_text("Harmonica 2")
    assert listing.evaluate(snapshot) == before
    # Each refreshed menu must control only its own window, even while
    # several readers and About are mounted.
    assert listing.locator(".win .wm-trigger").evaluate_all("""buttons => buttons.length > 3 && buttons.every(b => {
      const elements = document.querySelectorAll('#' + b.getAttribute('aria-controls'));
      return elements.length === 1 && elements[0].closest('.win') === b.closest('.win');
    })""")
    assert phone.title().startswith("Harmonika 2")
    blog.publish(phone, "moved")
    expect(listing.locator(".win.min .wc")).to_contain_text("no longer public")
    expect(phone.locator(".win.focus .wc")).to_contain_text("nicht mehr öffentlich")
    expect(results).to_contain_text("Harmonica 3")
    listing.keyboard.press("Enter")
    expect(listing.locator(".win.focus .rd .post h1")).to_have_text("Harmonica 3")
    assert listing.url.endswith("/en/blog/two?view=desktop")
    blog.publish(listing, "withdrawn")
    expect(listing.locator(".win.focus .wc")).to_contain_text("no longer public")
    expect(listing.locator(".win .rd, #app-blog-post .rd")).to_have_count(0)
    expect(rows).to_have_count(0)
    expect(results).to_have_count(0)
    assert "Private notes" not in listing.content()
    # An explicit fresh read of a withdrawn URL must still reject an admin-only draft.
    listing.evaluate("NwebOS.open('/en/blog/two', {fresh:true})")
    expect(listing.locator(".win.focus .wc")).to_contain_text("no longer public")
    assert "Private notes" not in listing.content()
    blog.close()
    print("PASS Blog live publishing, localized Search, filters, late reads, moved URLs and withdrawal")



def preview_and_recovery(browser):
    blog = Blog(browser, "storage")
    preview = blog.page("/en/blog/one?preview=fixture")
    listing = blog.page("/en/blog")
    expect(preview.locator(".win .draftpill")).to_be_visible()
    listing.locator(".win.focus .x").click()
    blog.requests.clear()
    blog.publish(preview, "added")
    # localStorage fallback works with BroadcastChannel disabled. The cache
    # updates but no window opens, and no refresh replays a preview.
    expect(listing.locator('#app-blog [href="/en/blog/one"]').first).to_have_count(1)
    expect(listing.locator(".win")).to_have_count(0)
    assert not any("/blog/one" in x or "fixture" in x for x in blog.requests), blog.requests
    assert "fixture" not in preview.evaluate("JSON.stringify(localStorage)")
    preview.evaluate("NwebOS.open('/en/blog/one')")
    expect(preview.locator(".win.focus .rd .post h1")).to_have_text("Harmonica 1")
    assert "preview" not in preview.url
    preview.go_back()
    expect(preview.locator(".win.focus .draftpill")).to_be_visible()
    preview.go_forward()
    expect(preview.locator(".win.focus .rd .post h1")).to_have_text("Harmonica 1")
    listing.evaluate("NwebOS.open('/en/blog')")
    listing.locator("#startb").click()
    listing.locator("#smq").fill("harmon")
    expect(listing.locator("#smres button[data-i]")).to_contain_text("Harmonica 1")
    blog.publish(preview, "failed")
    expect(listing.locator(".win [data-blog-retry]")).to_have_count(1)
    expect(preview.locator(".win [data-blog-retry]")).to_have_count(1)
    expect(listing.locator("#smres button[data-i]")).to_have_count(0)
    expect(preview.locator(".rd")).to_have_count(0)
    blog.state = "edited"
    preview.locator(".win [data-blog-retry]").click()
    expect(preview.locator(".win.focus .rd .post h1")).to_have_text("Harmonica 2")
    listing.locator("#smq").fill("harmoni")
    expect(listing.locator("#smres button[data-i]")).to_contain_text("Harmonica 2")
    listing.locator("#startb").click()
    listing.locator(".win [data-blog-retry]").click()
    expect(listing.locator(".win .bl-main")).to_contain_text("Harmonica 2")
    blog.publish(listing, "empty")
    expect(listing.locator(".win .bl-empty")).to_be_visible()
    blog.publish(listing, "single")
    expect(listing.locator(".win .bl-main [data-q]")).to_have_count(1)
    expect(listing.locator(".win .wm .wm-rss")).to_have_count(1)
    expect(listing.locator(".win .wm .wm-panel button", has_text="Music")).to_have_count(0)
    blog.close()
    print("PASS Blog cached windows, storage fallback, private preview history and recovery after 503")


def pending_navigation(browser):
    blog = Blog(browser, "channel")
    page = blog.page("/")
    page.evaluate("hold = ['/blog']")
    page.evaluate("() => { window.blogNavigation = NwebOS.open('/blog'); }")
    page.wait_for_function("held.length === 1")
    blog.publish(page, "added")
    page.evaluate("releaseHeld()")
    page.evaluate("blogNavigation")
    expect(page.locator(".win .bl-main")).to_contain_text("Harmonika 1")
    page.locator(".win [data-month]").focus()
    blog.publish(page, "edited")
    expect(page.locator(".win .bl-main")).to_contain_text("Harmonika 2")
    expect(page.locator(".win [data-month]")).to_be_focused()
    page.evaluate("NwebOS.open('/blog/one')")
    page.evaluate("hold = ['/blog','/blog/one']")
    blog.publish(page, "added")
    page.wait_for_function("held.length === 2")
    page.locator(".win.focus .x").click()
    page.evaluate("releaseHeld()")
    expect(page.locator(".win .rd")).to_have_count(0)
    expect(page.locator(".win.focus .bl-main")).to_contain_text("Harmonika 1")
    blog.close()
    print("PASS Blog navigation already in flight and reader closed during refresh")


def changelog(browser):
    live = Blog(browser, "channel")
    p = live.page("/en/chirp?f=updates", clock=True)
    view = p.locator(".win.focus .chirp")
    # One timeline: ?f=updates is on the Updates filter; music and blog rows are in the same feed, hidden by it.
    feed = view.locator('[data-ch-feed="home"]')
    website = view.locator('.ch-tabs [data-ch-f="updates"]')
    updates = feed.locator(".ch-tl")
    p.wait_for_function("document.querySelector('#app-chirp').dataset.etag")
    assert "/api/changelog?lang=en&view=chirp" in live.requests
    expect(view).to_have_attribute("data-f", "updates")
    expect(website).to_have_attribute("aria-current", "page")
    website.focus()
    p.clock.fast_forward(180001)
    p.wait_for_function("newsResponses.length >= 2")
    assert live.conditional > 0
    expect(website).to_be_focused()
    assert p.evaluate("newsResponses.every(r => r[0] === 'omit')")
    live.version = 2
    p.clock.fast_forward(180001)
    expect(updates).to_contain_text("Update 2")
    expect(website).to_be_focused()
    # Publications of the same day sit in the same timeline, but the Updates filter hides them; release notes keep their PR link.
    expect(feed.locator('a[href="/en/music?track=abc"]')).to_have_count(1)
    expect(feed.locator('.ch-row[data-t="music"]')).to_be_hidden()
    expect(updates.locator('.ch-row[data-t="website"] a.release-link').first).to_be_visible()
    # Let the shell process the click, then intercept it at window level. No outbound tab.
    external = updates.locator('a[href$="/pull/302"]')
    expect(external).to_have_attribute("target", "_blank")
    assert external.evaluate("""a => {
      let handled;
      window.addEventListener("click", e => { handled = e.defaultPrevented; e.preventDefault(); }, { once:true });
      a.click();
      return handled === false;
    }""")
    # While the user is reading, a new release must not move the anchor row,
    # take the menu away, reset the filter or alter the navigation stack.
    p.locator(".win .wm-trigger").first.click()
    marker = updates.locator(".ch-row", has_text="Build 12")
    marker.evaluate("e => e.scrollIntoView({block:'center'})")
    y = marker.bounding_box()["y"]
    history = p.evaluate("[location.href, history.length]")
    live.version = 3
    p.clock.fast_forward(180001)
    expect(updates).to_contain_text("Update 3")
    expect(feed.locator('a[href="/en/music?track=abc"]')).to_have_count(0)
    expect(p.locator(".win .wm-panel:not([hidden])")).to_be_visible()
    expect(website).to_have_attribute("aria-current", "page")
    expect(view).to_have_attribute("data-f", "updates")
    assert abs(marker.bounding_box()["y"] - y) < 2
    assert p.evaluate("[location.href, history.length]") == history
    p.keyboard.press("Escape")
    marker.evaluate("e => getSelection().selectAllChildren(e)")
    live.version = 4
    n = p.evaluate("newsResponses.length")
    p.clock.fast_forward(180001)
    p.wait_for_function("n => newsResponses.length > n", arg=n)
    assert "Build 12" in p.evaluate("getSelection().toString()")
    p.evaluate("getSelection().removeAllRanges()")
    expect(updates).to_contain_text("Update 4")
    live.state = "failed"
    p.clock.fast_forward(180001)
    p.wait_for_function("newsResponses.some(r => r[1] === 503)")
    expect(updates).to_contain_text("Update 4")
    live.state = "start"

    def idle():
        count = len(live.requests)
        p.clock.fast_forward(250000)
        assert len(live.requests) == count, live.requests

    p.evaluate("Object.defineProperty(document,'hidden',{value:true,configurable:true}); document.dispatchEvent(new Event('visibilitychange'))")
    idle()
    live.version = 5
    p.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))")
    expect(updates).to_contain_text("Update 5")
    p.evaluate("NwebOS.open('/en/about')")
    idle()
    live.version = 1
    p.locator(".win.focus .x").click()
    expect(updates).to_contain_text("Update 1")
    p.locator(".win.focus .mn").click()
    idle()
    live.version = 3
    p.evaluate("NwebOS.open('/en/chirp')")
    expect(updates).to_contain_text("Update 3")
    p.locator(".win.focus .x").click()
    idle()
    live.version = 4
    p.evaluate("NwebOS.open('/en/chirp')")
    expect(updates).to_contain_text("Update 4")
    # A publish ping also wakes the active feed. Following a new internal
    # link still opens the reader in this desktop without a navigation.
    live.version = 2
    live.publish(p, "added")
    expect(updates).to_contain_text("Update 2")
    view.locator('.ch-tabs [data-ch-f="reading"]').click()
    expect(view).to_have_attribute("data-f", "reading")
    expect(feed.locator('.ch-row[data-t="blog"]')).to_be_visible()
    assert p.url.endswith("/en/chirp?f=reading"), p.url
    feed.locator('a[href="/en/blog/one"]').click()
    expect(p.locator(".win.focus .rd .post h1")).to_have_text("Harmonica 1")
    expect(p.locator(".win .chirp")).to_have_count(1)
    live.close()
    print("PASS Chirp conditional requests, active-only refresh, reading position, filters, menus and selection")


def changing_areas(browser):
    # A source's filter always exists. ?area=stories opens Reading; with nothing to read it says so, a new chapter
    # appears in place without touching the address or the history, and a later refresh that removes it says so again.
    for phone in (False, True):
        live = Blog(browser, "channel", touch=phone)
        p = live.page("/en/chirp?area=stories", phone=phone, clock=True)
        view = p.locator(".win.focus .chirp")
        home = view.locator('[data-ch-feed="home"]')
        none = home.locator(".ch-none")
        p.wait_for_function("document.querySelector('#app-chirp').dataset.etag")
        expect(view).to_have_attribute("data-f", "reading")
        before = p.evaluate("history.length")
        expect(home.locator(".ch-row:visible")).to_have_count(0)
        expect(none).to_have_text("Nothing here right now.")
        live.version = 2
        live.publish(p, "added")
        expect(home.locator(".ch-row:visible")).to_have_count(2)
        expect(home.locator(".ch-row:visible")).to_contain_text(["Harmonica 1", "The new chapter"])
        expect(none).to_have_text("")
        assert p.url.endswith("?area=stories") and p.evaluate("history.length") == before
        # Another filter and back, by tap or keyboard: the address follows the filter.
        links = view.locator(".ch-tabs")
        updates = links.locator('[data-ch-f="updates"]')
        if phone:
            updates.tap()
        else:
            updates.focus()
            p.keyboard.press("Enter")
        expect(view).to_have_attribute("data-f", "updates")
        expect(home.locator('.ch-row[data-t="stories"]')).to_be_hidden()
        assert p.url.endswith("/en/chirp?f=updates"), p.url
        reading = links.locator('[data-ch-f="reading"]')
        reading.tap() if phone else reading.click()
        expect(home.locator('.ch-row[data-t="stories"]')).to_be_visible()
        assert view.evaluate("e => e.scrollWidth <= e.clientWidth+1")
        live.version = 3
        live.publish(p, "edited")
        expect(view).to_have_attribute("data-f", "reading")
        expect(home.locator(".ch-row:visible")).to_have_count(0)
        expect(none).to_have_text("Nothing here right now.")
        assert p.url.endswith("/en/chirp?f=reading"), p.url
        live.close()
    print("PASS Chirp filters keep their place through a refresh, say so when empty and write ?f= into the address")


def session_restore(browser):
    def saved(k, z, path=None, minimized=False):
        return dict(k=k, p=path or "/" + k, x=140, y=55, w=700, h=500, z=z, min=minimized)

    # Deliver the highest saved layer first. A different deep link must remain
    # in front at every step, even when that app had previously been minimized.
    fixture = Blog(browser, "storage", [
        # "changelog" is a window saved before Chirp: it restores as Chirp.
        saved("writing", 9), saved("blog", 3), saved("changelog", 2, minimized=True),
        saved("blog-post", 8, "/blog/one", True), saved("about", 1)
    ], ["/en/writing", "/en/blog", "/en/blog/one"])
    fixture.state = "added"
    p = fixture.page("/en/chirp?f=updates#2027-01-05")
    p.wait_for_function("held.length === 3", timeout=5000)
    assert p.evaluate("JSON.parse(localStorage.getItem('nwebos.wins')).length") == 5
    menu = p.locator('.win.focus .ch-tabs [data-ch-f="updates"]')
    menu.focus()
    snapshot = "() => [location.href, history.length, document.title, document.querySelector('#mtitle').textContent]"
    before = p.evaluate(snapshot)
    p.evaluate("releaseHeld('/en/writing')")
    expect(menu).to_be_focused()
    expect(p.locator(".win .lib")).to_have_count(1)
    assert p.evaluate(snapshot) == before
    p.locator("#startb").click()
    p.locator("#smq").fill("harmon")
    p.evaluate("releaseHeld('/en/blog')")
    expect(p.locator("#smq")).to_be_focused()
    expect(p.locator("#startm")).to_be_visible()
    assert p.evaluate(snapshot) == before
    assert p.evaluate("""() => {
      const z = s => +document.querySelector('#wins '+s).closest('.win').style.zIndex;
      return z('.bl') < z('.lib') && z('.lib') < z('.chirp');
    }""")
    p.locator("#startb").click()
    p.locator("#tbtns button", has_text="Writing").click()
    p.locator(".win.focus .mn").focus()
    before = p.evaluate(snapshot)
    p.evaluate("releaseHeld('/en/blog/one')")
    expect(p.locator(".win.focus .lib")).to_be_visible()
    expect(p.locator(".win.focus .mn")).to_be_focused()
    expect(p.locator(".win.min .rd")).to_have_count(1)
    assert p.evaluate(snapshot) == before and p.url.endswith("/en/writing")
    fixture.close()

    # An explicit launch of a still-loading app supersedes quiet restoration.
    # An old saved document cannot replace a newer document in the same reader.
    fixture = Blog(browser, "storage", [saved("writing", 8, minimized=True), saved("blog-post", 9, "/blog/one")],
                   ["/en/writing", "/en/blog/one"])
    fixture.state = "added"
    p = fixture.page("/en/chirp")
    p.wait_for_function("held.length === 2", timeout=5000)
    p.locator('.dicon[data-open="writing"]').click()
    expect(p.locator(".win.focus .lib")).to_be_visible()
    p.locator(".win.focus .mn").click()
    fixture.state = "moved"
    p.evaluate("NwebOS.open('/en/blog/two')")
    before = p.evaluate(snapshot)
    p.evaluate("releaseHeld()")
    expect(p.locator(".win.focus .rd .post h1")).to_have_text("Harmonica 3")
    expect(p.locator(".win.min .lib")).to_have_count(1)
    assert p.evaluate(snapshot) == before and p.url.endswith("/en/blog/two?view=desktop")
    fixture.close()

    # Home must stay usable while a delayed app and a removed article arrive.
    fixture = Blog(browser, "storage", [saved("writing", 3), saved("blog-post", 4, "/blog/gone")],
                   ["/en/writing", "/en/blog/gone"])
    p = fixture.page("/en/chirp", phone=True)
    p.wait_for_function("held.length === 2", timeout=5000)
    p.locator("[data-home]").click()
    before = p.evaluate(snapshot)
    p.evaluate("releaseHeld()")
    expect(p.locator(".win.focus, .win .nf")).to_have_count(0)
    expect(p.locator(".win.min .lib")).to_have_count(1)
    expect(p.locator(".dicons")).not_to_have_attribute("inert", "")
    assert p.evaluate(snapshot) == before and p.url.endswith("/en")
    fixture.close()
    # A direct Home visit stays on the desktop. F5 there restores a saved
    # workspace in its previous stacking order, regardless of response order.
    fixture = Blog(browser, "storage", [saved("writing", 9), saved("blog", 3)], ["/writing", "/blog"])
    p = fixture.page("/")
    p.wait_for_function("held.length === 2", timeout=5000)
    p.evaluate("releaseHeld()")
    expect(p.locator(".win.min")).to_have_count(2)
    assert p.url == ORIGIN + "/"
    p.reload()
    p.wait_for_function("held.length === 2", timeout=5000)
    p.evaluate("releaseHeld('/writing')")
    expect(p.locator(".win.focus .lib")).to_be_visible()
    p.evaluate("releaseHeld('/blog')")
    expect(p.locator(".win.focus .lib")).to_be_visible()
    assert p.url.endswith("/writing")
    fixture.close()
    print("PASS Delayed workspace restoration, saved order, deep links, user activation, reader races and Home")


if __name__ == "__main__":
    with sync_playwright() as pw:
        wk = os.environ.get("WEBKIT_EXECUTABLE_PATH")
        browser = pw.webkit.launch(executable_path=wk) if wk else pw.chromium.launch()
        try:
            cross_tab(browser)
            preview_and_recovery(browser)
            pending_navigation(browser)
            changelog(browser)
            changing_areas(browser)
            session_restore(browser)
        finally:
            browser.close()

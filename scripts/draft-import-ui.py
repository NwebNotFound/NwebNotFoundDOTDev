#!/usr/bin/env python3
"""Markdown imports in a disposable local Worker. Args: BASE ADMIN_COOKIE USER_COOKIE [run_id]."""
import json
import os
import re
import sys
import uuid
from contextlib import contextmanager
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright
from browser_routes import close_routed_context, launch_browser


BASE, ADMIN, USER = sys.argv[1:4]
assert re.fullmatch(r"http://127\.0\.0\.1:\d+", BASE), "Use a disposable local Worker"
RUN = sys.argv[4] if len(sys.argv) > 4 else uuid.uuid4().hex[:8]
assert re.fullmatch(r"[a-f0-9]{8}", RUN)
HOST = "nwebnotfound.dev"
ORIGIN = "https://" + HOST
HEADERS = {"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST}
POSTS, TEXTS, SERIES = "/api/blog/admin/posts", "/api/admin/writing", "/api/admin/series"
PREFIX = "import-" + RUN + "-"
SERIES_TITLE = "Nachtzug " + RUN
SHOTS = os.environ.get("E2E_SCREENS_DIR")


def shot(page, name):
    if SHOTS:
        page.screenshot(path=os.path.join(SHOTS, f"draft-import-{name}.png"))


def get(api, path):
    response = api.get(path, headers={"cookie": ADMIN})
    assert response.status == 200, (path, response.status)
    return response.json()


def private(api, paths, feed, index):
    """Drafts must be absent for anonymous readers and ordinary signed-in accounts."""
    for path in paths:
        for cookie in ("", USER):
            r = api.get(path, headers={"cookie": cookie})
            assert r.status == 404, (path, r.status)
    for path in (feed, index):
        response = api.get(path)
        assert response.status == 200 and RUN not in response.text(), (path, response.status)


@contextmanager
def editor(browser, kind, width):
    mobile = width < 700
    ctx = browser.new_context(viewport={"width": width, "height": 640 if width == 320 else 812},
                              has_touch=mobile, is_mobile=mobile, service_workers="block")
    name, value = ADMIN.split("=", 1)
    ctx.add_cookies([dict(name=name, value=unquote(value), domain=HOST, path="/", secure=True, httpOnly=True)])
    ctx.add_init_script("""
        localStorage.setItem('nwebos.booted', '1');
        localStorage.setItem('nwebos.user', 'me');
        localStorage.setItem('nwebos.mute', '1');
        window.published = 0;
        document.addEventListener('nwebos:blog-changed', () => window.published++);
    """)
    if width == 320:
        ctx.add_init_script("localStorage.setItem('summer-theme', 'summer-night')")

    def proxy(route):
        u = urlsplit(route.request.url)
        if u.netloc != HOST:
            return route.abort()
        h = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
        h.update(HEADERS)
        # WebKit drops secure cookies on the intercepted HTTPS → local HTTP hop.
        # Only the owner UI goes through this proxy. Guest/member checks below
        # use independent API requests and must never carry this synthetic ID.
        if browser.browser_type.name == "webkit":
            h["cookie"] = ADMIN
        target = BASE + u.path + ("?" + u.query if u.query else "")
        route.fulfill(response=route.fetch(url=target, headers=h, max_redirects=0))

    errors, writes = [], []

    def watch(request):
        path = urlsplit(request.url).path
        if request.method != "GET" and path.startswith((POSTS, TEXTS, SERIES)):
            writes.append((request.method, path))

    ctx.route("**/*", proxy)
    page = ctx.new_page()
    page.set_default_timeout(10000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", watch)
    try:
        page.goto(ORIGIN + ("/en/blog/admin" if kind == "blog" else "/de/admin/writing"))
        opener = page.locator(f".win.focus [data-import-{kind}]")
        expect(opener).to_be_visible()
        yield page, opener, writes
        assert page.evaluate("window.published") == 0
        assert not errors, errors
    finally:
        close_routed_context(ctx)


def field(dialog, key):
    return dialog.locator(f"[data-import-{key}]")


def fits(dialog):
    assert dialog.evaluate("""d => {
        const r = d.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1 &&
            d.scrollWidth <= d.clientWidth + 1 &&
            [...d.querySelectorAll('input,textarea,select,button')].filter(e => e.offsetWidth).every(e => {
                const b = e.getBoundingClientRect(); return b.left >= r.left - 1 && b.right <= r.right + 1;
            });
    }"""), "file, metadata and draft controls must fit the dialog"


def open_import(page, opener):
    (opener.tap if page.viewport_size["width"] < 700 else opener.click)()
    box = page.locator("dialog[data-import]")
    expect(box).to_be_visible()
    fits(box)
    return box


def upload(box, content, name="draft.md"):
    field(box, "file").set_input_files(dict(name=name, mimeType="text/markdown", buffer=content))


def drop_chapter(page, opener, content):
    # Drop on the real Writing list before the importer is open.
    accepted = opener.evaluate("""(button, bytes) => {
        const list = button.closest('.admin-scroll'), dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([new Uint8Array(bytes)], '08.markdown', {type:'text/markdown'}));
        return ['dragover','drop'].every(type => !list.dispatchEvent(new DragEvent(type, {
            bubbles:true, cancelable:true, dataTransfer
        })));
    }""", list(content))
    assert accepted, "a Markdown drop must not navigate away"
    box = page.locator("dialog[data-import]")
    expect(box).to_be_visible()
    return box


def error(box):
    expect(box).to_be_visible()
    expect(field(box, "error")).to_be_visible()
    expect(field(box, "error")).to_have_text(re.compile(r"\S"))


def fail_once(page, box, endpoint):
    # An upload that did not reach D1 must be retryable without selecting the file again.
    page.route(ORIGIN + endpoint, lambda route: route.abort(), times=1)
    body = field(box, "body").input_value()
    field(box, "save").click()
    error(box)
    expect(field(box, "body")).to_have_value(body)
    expect(field(box, "save")).to_be_enabled()


def save(page, box, endpoint, double=False):
    button = field(box, "save")
    expect(button).to_be_enabled()
    button.scroll_into_view_if_needed()
    expect(button).to_be_in_viewport(ratio=0.95)
    with page.expect_response(lambda r: r.request.method == "POST" and urlsplit(r.url).path == endpoint) as sent:
        if double:
            button.evaluate("b => { b.click(); b.click(); }")
        else:
            button.click()
    result = sent.value
    assert result.status == 201, (endpoint, result.status)
    expect(box).to_be_hidden()
    data = result.json()
    return data if endpoint == POSTS else data["item"]


def markdown(lang, title, slug, body, extra=""):
    # Include a BOM, Windows line endings and publication directives that must be ignored.
    source = (f"---\ntitle: {title}\nlang: {lang}\nslug: {slug}\ntags: [studio, night]\n"
              f"{extra}status: published\npublished: true\n---\n\n{body}\n")
    return source.replace("\n", "\r\n").encode("utf-8-sig")


def controls(box, lang, title, slug, body):
    expect(field(box, "title")).to_have_value(title)
    expect(field(box, "language")).to_have_value(lang)
    expect(field(box, "slug")).to_have_value(slug)
    assert field(box, "body").input_value().strip("\n") == body
    assert field(box, "tags").input_value().replace(" ", "") == "studio,night"
    expect(field(box, "ignored")).to_contain_text("status")
    if lang == "en":
        expect(field(box, "fallback")).to_be_visible()
    else:
        expect(field(box, "fallback")).to_be_hidden()
    fits(box)


def check_cancel(page, opener, writes):
    opener.press("Enter")
    box = page.locator("dialog[data-import]")
    expect(box).to_be_visible()
    page.keyboard.press("Tab")
    assert box.evaluate("d => d.contains(document.activeElement)")
    page.keyboard.press("Escape")
    expect(box).to_be_hidden()
    expect(opener).to_be_focused()
    for data, name in [(b"\x00\xff", "broken.md"), (b"# Not Markdown", "fake.exe"),
                       (b"---\nlang: de\nlanguage: en\n---\nText", "duplicate.md")]:
        box = open_import(page, opener)
        upload(box, data, name)
        error(box)
        expect(field(box, "save")).to_be_disabled()
        field(box, "cancel").click()
        expect(box).to_be_hidden()
    box = open_import(page, opener)
    upload(box, b"# Not saved\n\nStill local.")
    expect(field(box, "title")).to_have_value("Not saved")
    field(box, "cancel").click()
    expect(box).to_be_hidden()
    assert not writes, "choosing a file, rejecting it and cancelling must not write"


def download_copy(page, kind, lang, title, slug, body):
    win = page.locator(".win.focus")
    if page.viewport_size["width"] < 700:
        win.locator("[data-edv=meta]").click()
    copy = win.locator("[data-copy-md]")
    expect(copy).to_be_enabled()
    with page.expect_download() as started:
        copy.click()
    file = started.value
    assert file.suggested_filename == f"{kind}-{slug}.{lang}.md"
    header, text = file.path().read_text(encoding="utf-8").split("\n---\n", 1)
    assert 'title: "' + title + '"' in header and f'language: "{lang}"' in header
    assert text.strip("\n") == body
    assert not re.search(r"preview|status:|published:|token|^(?:author_)?id:", header, re.M | re.I)
    return header


def language_links(page, path):
    # Inspect the anchors themselves. A regular click recalculates the URL,
    # which can mask stale addresses for Copy Link and Open in New Tab.
    for lang in ("de", "en"):
        link = page.locator(f'.lang a[hreflang="{lang}"]')
        expect(link).to_have_attribute("href", "/" + lang + path)
    if page.viewport_size["width"] < 700:
        page.locator("[data-quick]").tap()
        menu = page.locator(".shx.qs")
        expect(menu).to_be_visible()
        for lang in ("de", "en"):
            expect(menu.locator(f'a[hreflang="{lang}"]')).to_have_attribute("href", "/" + lang + path)
        page.keyboard.press("Escape")
        expect(menu).to_have_count(0)


def blog(browser, api):
    original = None
    for lang, width in [("de", 1280), ("en", 390)]:
        title = ("Über dem Fluss " if lang == "de" else "Above the river ") + RUN
        summary = "Frühe Skizzen" if lang == "de" else "Early sketches"
        body = "## Morgen\n\n**Leise**  \nÜber Köln." if lang == "de" else "## Dawn\n\n**Quiet**  \nAbove Cologne."
        slug = PREFIX + lang
        with editor(browser, "blog", width) as (page, opener, writes):
            if lang == "de":
                check_cancel(page, opener, writes)
            box = open_import(page, opener)
            upload(box, markdown(lang, title, slug, body, f"summary: {summary}\n"))
            controls(box, lang, title, slug, body)
            expect(field(box, "summary")).to_have_value(summary)
            expect(field(box, "save")).to_be_enabled()
            shot(page, f"blog-{width}")
            assert not writes
            if lang == "de":
                fail_once(page, box, POSTS)
            else:
                # The duplicate address must cause a real conflict instead of updating the other draft.
                field(box, "slug").fill(PREFIX + "de")
                with page.expect_response(lambda r: r.request.method == "POST" and urlsplit(r.url).path == POSTS) as conflict:
                    field(box, "save").click()
                assert conflict.value.status == 409
                error(box)
                assert get(api, POSTS + "/" + original["id"]) == original
                field(box, "slug").fill(slug)
            created = save(page, box, POSTS, double=lang == "de")
            expect(page).to_have_url(ORIGIN + "/en/blog/admin/" + created["id"])
            language_links(page, "/blog/admin/" + created["id"])
            win = page.locator(".win.focus .ed")
            expect(win.locator("[data-form]")).to_have_attribute("data-view", "pv")
            expect(win.locator("[name=body]")).to_have_value(re.compile(re.escape(body)))
            expect(win.locator(f"[data-lang={lang}]")).to_have_attribute("aria-pressed", "true")
            header = download_copy(page, "blog", lang, title, slug, body)
            assert 'summary: "' + summary + '"' in header
            assert writes == [("POST", POSTS), ("POST", POSTS)], "one failed request and one successful save"
            row = get(api, POSTS + "/" + created["id"])
            assert row["status"] == "draft" and row["published_at"] is None
            assert row["title_" + lang] == title and row["summary_" + lang] == summary
            assert row["body_" + lang].replace("\r\n", "\n").strip("\n") == body
            assert row["slug"] == slug and row["tags"] == ["studio", "night"]
            if lang == "de":
                original = row
            else:
                # The existing publication flow requires a nonempty default-language draft.
                assert row["title_de"] == title and row["body_de"] == row["body_en"]
            private(api, ["/blog/" + slug, "/api/blog/post/" + slug], "/blog/feed.xml", "/api/blog")
            assert api.get(POSTS + "/" + row["id"], headers={"cookie": USER}).status == 403
    assert len([p for p in get(api, POSTS)["posts"] if p["slug"].startswith(PREFIX)]) == 2
    print("PASS Markdown blog drafts: keyboard, invalid files, cancel, DE/EN, BOM, duplicate slug, retry, privacy")


def writing(browser, api):
    series = None
    for chapter, width in [(None, 390), (7, 320), (8, 1280)]:
        kind = "story" if chapter else "short"
        lang = "de" if chapter else "en"
        title = {None: "The sleeping city ", 7: "Späte Abfahrt ", 8: "Im Abteil "}[chapter] + RUN
        slug = PREFIX + (f"chapter-{chapter}" if chapter else "short")
        body = {None: "The last tram left **early**.", 7: "Der Zug fährt **los**.", 8: "Das Abteil ist **leer**."}[chapter]
        with editor(browser, "writing", width) as (page, opener, writes):
            if chapter == 8:
                # The series already has chapter seven. A dropped note naming
                # that series should suggest eight without a chapter field.
                extra = f"series: {series['slug']}\n"
                box = drop_chapter(page, opener, markdown(lang, title, slug, body, extra))
            else:
                box = open_import(page, opener)
                extra = f"kind: story\nchapter: {chapter}\n" if chapter else "kind: short\n"
                upload(box, markdown(lang, title, slug, body, extra))
            controls(box, lang, title, slug, body)
            expect(field(box, "kind")).to_have_value(kind)
            if chapter:
                expect(field(box, "chapter")).to_have_value(str(chapter))
                if series:
                    expect(field(box, "series")).to_have_value(str(series["id"]))
                else:
                    field(box, "series").select_option("new")
                    field(box, "series-title").fill(SERIES_TITLE)
            else:
                expect(field(box, "series")).to_be_hidden()
                expect(field(box, "chapter")).to_be_hidden()
            fits(box)
            shot(page, f"writing-{width}")
            assert not writes
            if chapter == 7:
                # The smallest phone needs a scroll to reach the body. Neither the
                # file picker nor the fixed action buttons may cover the text.
                text = field(box, "body")
                text.scroll_into_view_if_needed()
                expect(text).to_be_in_viewport(ratio=0.95)
                text.tap()
                expect(text).to_be_focused()
                shot(page, "writing-body-320")
                # A series has already been saved when the chapter request fails.
                fail_once(page, box, TEXTS)
                saved = [s for s in get(api, SERIES)["items"] if s["title_de"] == SERIES_TITLE]
                assert len(saved) == 1 and saved[0]["status"] == "draft"
                series = saved[0]
            elif chapter == 8:
                field(box, "chapter").fill("7")
                field(box, "save").click()
                error(box)
                assert not writes, "an occupied chapter number must be corrected before saving"
                field(box, "chapter").fill("8")
            item = save(page, box, TEXTS, double=not chapter)
            # A saved text opens in the one Editor window, in the reading preview, in the file's language.
            expect(page).to_have_url(re.compile(r"/blog/admin/writing/" + str(item["id"]) + "$"))
            language_links(page, "/blog/admin/writing/" + str(item["id"]))
            win = page.locator(".win.focus")
            expect(win.locator("[name=title]")).to_have_value(title)
            expect(win.locator("[data-form]")).to_have_attribute("data-view", "pv")
            expect(win.locator("[name=body]")).to_have_value(re.compile(re.escape(body)))
            expect(win.locator(f"[data-lang={lang}]")).to_have_attribute("aria-pressed", "true")
            expect(win.locator(f"[data-kind] [data-k={kind}]")).to_have_attribute("aria-pressed", "true")
            header = download_copy(page, "chapter" if chapter else "short", lang, title, slug, body)
            if chapter:
                assert f'chapter: {chapter}' in header and f'series: "{series["slug"]}"' in header
            else:
                assert "series:" not in header and "chapter:" not in header
            path = TEXTS + "/" + str(item["id"])
            row = get(api, path)["item"]
            assert row["status"] == "draft" and row["published_at"] is None
            assert row["slug"] == slug and row["kind"] == kind and json.loads(row["tags"]) == ["studio", "night"]
            assert row["title_" + lang] == title and row["body_" + lang].strip() == body
            assert api.get(path, headers={"cookie": USER}).status == 404
            paths = ["/writing/" + slug]
            assert writes == ([("POST", SERIES), ("POST", TEXTS)] if chapter == 7 else []) + [("POST", TEXTS)]
            if chapter:
                assert row["series_id"] == series["id"] and row["chapter"] == chapter
                expect(win.locator("[name=chapter]")).to_have_value(str(chapter))
                expect(win.locator("select[name=series] option:checked")).to_contain_text(SERIES_TITLE)
                paths += ["/writing/series/" + series["slug"], f"/writing/{series['slug']}/{chapter}"]
            else:
                assert row["series_id"] is None and row["chapter"] is None
                assert row["title_de"] == title and row["body_de"] == row["body_en"]
            private(api, paths, "/writing/feed.xml", "/writing")
            expect(win.locator("[data-view-writing]")).to_be_hidden()
            if chapter:
                phone = win.locator('[data-edv="meta"]').is_visible()
                (win.locator('[data-edv="meta"]') if phone else win.locator('[data-wide]')).click()
                expect(win.locator("[data-enable-series]")).to_be_visible()
                (win.locator('[data-edv="pv"]') if phone else win.locator('[data-wide]')).click()
            if chapter == 7:
                # The same phone toolbar as a post: Text / Vorschau / Details, Format, find and the shortcuts.
                expect(win.locator("[data-rendered] strong")).to_have_text("los")
                win.locator('[data-edv="md"]').tap()
                expect(win.locator("[data-wc]")).to_contain_text("4 ")
                text = win.locator("[name=body]")
                original = text.input_value()
                expect(win.locator('[data-md-ins="0"]')).to_be_hidden()
                win.locator("[data-format]").tap()
                assert win.locator(".tool").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
                text.evaluate("el=>{el.focus(); const p=el.value.indexOf('Der'); el.setSelectionRange(p,p+3)}")
                win.locator('[data-md-ins="0"]').tap()
                expect(text).to_have_value(original.replace("Der", "**Der**"))
                win.locator('[data-edv="pv"]').tap()
                expect(win.locator("[data-rendered] strong").first).to_have_text("Der")
                win.locator('[data-edv="md"]').tap()
                text.fill(original)
                text.evaluate("el=>{const p=el.value.indexOf('Zug'); el.setSelectionRange(p,p+3)}")
                text.press("Control+i")
                expect(text).to_have_value(original.replace("Zug", "*Zug*"))
                text.fill(original)
            if chapter == 8:
                publishing(api, page, series, row)
    print("PASS Markdown writing drafts: short, retry in one private series, next chapter via drop, 320px and 390px")


def publishing(api, page, series, row):
    """The new series is private. A chapter cannot claim to be live inside it."""
    path = TEXTS + "/" + str(row["id"])
    parent = SERIES + "/" + str(series["id"])
    address = f"/writing/{series['slug']}/{row['chapter']}"
    title = row["title_de"]
    win = page.locator(".win.focus")
    button = win.locator(".edtop [data-publish]")
    enable = win.locator("[data-enable-series]")
    expect(win.locator("[data-view-writing]")).to_be_hidden()
    expect(button).to_be_disabled()
    headers = {"origin": ORIGIN, "cookie": ADMIN}
    denied = api.patch(path, data={"status":"live", "version":row["version"]}, headers=headers)
    assert denied.status == 409 and denied.json()["error"] == "private_series"
    phone = win.locator('[data-edv="meta"]').is_visible()
    (win.locator('[data-edv="meta"]') if phone else win.locator('[data-wide]')).click()
    enable.click()
    page.locator(".ask .acts [data-x]").click()
    expect(enable).to_be_visible()
    assert get(api, parent)["item"]["status"] == "draft"
    enable.click()
    page.locator(".ask [data-yes]").click()
    (win.locator('[data-edv="pv"]') if phone else win.locator('[data-wide]')).click()
    expect(button).to_be_enabled()
    assert api.get(address).status == 404 and get(api, path)["item"]["status"] == "draft"

    library, news = page.context.new_page(), page.context.new_page()
    library.goto(ORIGIN + "/de/writing")
    news.goto(ORIGIN + "/en/chirp")
    listings = library.locator(".win.focus .lib")
    entries = news.locator('.win.focus [data-ch-feed="home"]')
    expect(listings).not_to_contain_text(SERIES_TITLE)  # the shelf lists the series, its tile appears with the first live chapter
    expect(entries).not_to_contain_text(title)
    button.click()
    expect(win.locator("[data-pill]").first).to_have_text("Veröffentlicht")
    expect(win.locator("[data-view-writing]")).to_have_attribute("href", address)
    expect(listings).to_contain_text(SERIES_TITLE)
    expect(entries).to_contain_text(title)
    assert title in api.get("/writing/feed.xml").text()
    assert api.get(address).status == 200 and api.get(address[:-1] + "7").status == 404
    reader = page.context.new_page()
    reader.goto(ORIGIN + "/de" + address)
    expect(reader.locator(".win.focus .rbook h1")).to_have_text(title)
    expect(reader.locator(".win.focus .rtitle")).not_to_contain_text("8 von 1")
    expect(reader.locator(".win.focus [data-copy]")).to_have_attribute("data-copy", ORIGIN + "/de" + address)
    expect(reader.locator('meta[property="og:title"]')).to_have_attribute("content", re.compile(re.escape(title)))
    expect(reader.locator('meta[property="og:image"]')).to_have_count(0)
    reader.set_viewport_size({"width":320,"height":620})
    toolbar = reader.locator(".win.focus .rbar")
    expect(toolbar.locator("[data-copy]")).to_be_visible()
    assert toolbar.evaluate("n=>n.scrollWidth<=n.clientWidth+1")
    assert reader.locator(".win.focus .rtitle").is_visible()
    assert not reader.locator(".win.focus .rbar").evaluate("n=>n.getBoundingClientRect().right>innerWidth+1")
    # Hide the entire series. Restoring it from its own editor must warn
    # about the chapter submitted above, even if saved with the keyboard.
    editor = page.context.new_page()
    editor.goto(ORIGIN + "/en/admin/series/" + str(series["id"]))
    form = editor.locator(".win.focus")
    form.locator('[data-seg="status"] [data-v="draft"]').click()
    form.locator("[data-primary]").click()
    expect(form.locator("[data-pill]")).to_have_text("Draft")
    expect(listings).not_to_contain_text(SERIES_TITLE)
    expect(reader.locator(".win.focus .wc")).to_contain_text("nicht mehr öffentlich")
    form.locator('[data-seg="status"] [data-v="live"]').click()
    editor.keyboard.press("Control+s")
    expect(editor.locator(".ask")).to_contain_text("Restore published chapters?")
    editor.locator(".ask .acts [data-x]").click()
    assert api.get(address).status == 404 and title not in api.get("/writing/feed.xml").text()
    form.locator("[data-primary]").click()
    editor.locator(".ask [data-yes]").click()
    expect(form.locator("[data-pill]")).to_have_text("Live")
    expect(listings).to_contain_text(SERIES_TITLE)
    expect(reader.locator(".win.focus .rbook h1")).to_have_text(title)
    assert api.get(address[:-1] + "7").status == 404
    editor.close()
    win.locator("[data-status=draft]").click()
    expect(win.locator("[data-view-writing]")).to_be_hidden()
    expect(reader.locator(".win.focus .wc")).to_contain_text("nicht mehr öffentlich")
    expect(listings).not_to_contain_text(SERIES_TITLE)
    expect(entries).not_to_contain_text(title)
    assert api.get(address).status == 404 and title not in api.get("/writing/feed.xml").text()
    for tab in (reader, library, news):
        tab.close()
    current = get(api, parent)["item"]
    assert api.patch(parent, data={"status":"draft","version":current["version"]}, headers=headers).status == 200
    print("PASS private series, separate publication, share URL, withdrawal in open reader, library and news")


def hold_blog_read(page, path):
    """Hold only the named, real editor response until the test releases it."""
    page.evaluate("""path => {
        const read = window.fetch;
        delete document.documentElement.dataset.postsHeld;
        window.fetch = async (...args) => {
            const r = await read(...args);
            if (args[0] === path && args[1]?.method === 'GET') {
                await new Promise(resolve => {
                    window.releasePosts = resolve;
                    document.documentElement.dataset.postsHeld = "true";
                });
                window.fetch = read;
            }
            return r;
        };
    }""", path)


def blog_revision(browser, api):
    """Same slug can go to comparison. Never replace a draft by filename."""
    slug = PREFIX + "en"
    item = next(p for p in get(api, POSTS)["posts"] if p["slug"] == slug)
    path = POSTS + "/" + item["id"]
    saved = get(api, path)
    marker = "private-" + RUN
    original = "I saw [[Vault/" + marker + "|the river]].\n\n%%" + marker + "%%\n![[" + marker + ".png]]\n\nDone."
    note = markdown("en", "Night ferry " + RUN, slug, original, "summary: Proposed summary\n")
    with editor(browser, "blog", 390) as (page, opener, writes):
        leaks = []
        page.on("request", lambda r: leaks.append(r.url) if marker in (r.post_data or "") or marker in r.url else None)
        box = open_import(page, opener)
        upload(box, note)
        expect(field(box, "clean")).to_contain_text("Comments removed · 1")
        expect(field(box, "body")).not_to_have_value(re.compile(marker))
        field(box, "compare").tap()
        expect(field(box, "review")).to_be_visible()
        expect(box.locator(".rev-plus").first).to_contain_text("the river")
        expect(box.locator(".rev-minus").first).to_contain_text("Dawn")
        expect(box.locator('[data-rev="mirror"]')).not_to_be_checked()
        box.locator('[data-view="before"]').tap()
        expect(box.locator(".rev-page")).to_contain_text("Quiet")
        box.locator('[data-view="after"]').tap()
        expect(box.locator(".rev-page")).not_to_contain_text(marker)
        box.locator('[data-view="diff"]').tap()
        fits(box)
        shot(page, "post-revision")
        assert not writes and not leaks
        # A concurrent edit must not be overwritten. Retrying requires a fresh comparison.
        assert api.put(path, data={"base": saved["updated_at"], "summary_en": "Concurrent edit"},
                       headers={"cookie": ADMIN, "origin": ORIGIN}).status == 200
        field(box, "save").tap()
        error(box)
        expect(field(box, "save")).to_have_text("Compare again")
        assert get(api, path)["body_en"] == saved["body_en"]
        field(box, "save").tap()
        expect(field(box, "save")).to_have_text("Save changes")
        field(box, "save").tap()
        expect(box).to_be_hidden()
        expect(page.locator(".win.focus [data-form]")).to_have_attribute("data-view", "pv")
        result = get(api, path)
        assert not leaks and marker not in str(result)
        assert writes == [("PUT", path)] * 2
        assert result["summary_en"] == "Concurrent edit" and "I saw the river." in result["body_en"]
        assert result["title_en"] == "Night ferry " + RUN
        for key in ("slug", "title_de", "body_de", "summary_de", "tags", "preview_token", "cover", "status", "published_at"):
            assert result.get(key) == saved.get(key), key
        private(api, ["/en/blog/" + slug], "/en/blog/feed.xml", "/en/blog")
        # A repeated upload with the same body must not trigger a write.
        # Hold the Posts revalidation until *after* dismissing the review.
        # Replacing rows must keep focus on the same post's action.
        hold_blog_read(page, POSTS)
        page.locator(".win.focus [data-ep=l]").tap()
        button = page.locator(f'[data-replace-post="{item["id"]}"]')
        box = open_import(page, button)
        upload(box, note)
        expect(box.locator('[data-rev="notice"]')).to_have_text("No changes.")
        expect(field(box, "save")).to_be_disabled()
        # A picker can return keyboard focus to the document while a file
        # is being read. Escape belongs to the modal even in this state.
        field(box, "cancel").focus()
        field(box, "cancel").blur()
        assert page.evaluate("document.activeElement === document.body")
        page.keyboard.press("Escape")
        expect(box).to_have_count(0)
        expect(opener).to_be_visible()
        expect(button).to_be_focused()
        expect(page.locator("html")).to_have_attribute("data-posts-held", "true")
        # Observe replacement of the actual button. The site's CSP prohibits
        # evaluating string predicates in the page while the fetch is held.
        button.evaluate("""b => {
            b.setAttribute('data-before-refresh', '');
            releasePosts();
        }""")
        expect(page.locator("[data-before-refresh]")).to_have_count(0)
        expect(button).to_be_focused()
        assert len(writes) == 2

        # The owner can open the Quick menu while the saved post loads.
        # The topmost dialog owns Tab and Escape, then returns to the menu.
        hold_blog_read(page, path)
        button.tap()
        expect(page.locator("html")).to_have_attribute("data-posts-held", "true")
        page.locator("[data-quick]").tap()
        menu = page.locator(".shx.qs")
        expect(menu).to_be_visible()
        page.evaluate("releasePosts()")
        expect(field(box, "pick")).to_be_focused()
        page.keyboard.press("Tab")
        expect(field(box, "cancel")).to_be_focused()
        page.keyboard.press("Escape")
        expect(box).to_have_count(0)
        expect(menu).to_be_visible()
        expect(menu.locator(":focus")).to_have_count(1)
        page.keyboard.press("Escape")
        expect(menu).to_have_count(0)
        expect(opener).to_be_visible()
        assert len(writes) == 2
    print("PASS Blog file update: local cleanup, conflict, compare again, private version, same link, no double write")


def writing_revision(browser, api):
    rows = get(api, TEXTS)["items"]
    chapter, story = [next(x for x in rows if x["slug"] == PREFIX + suffix) for suffix in ("chapter-7", "short")]
    headers = {"cookie": ADMIN, "origin": ORIGIN}
    path = TEXTS + "/" + str(chapter["id"])
    with editor(browser, "writing", 320) as (page, opener, writes):
        button = page.locator(f'[data-replace-writing="{chapter["id"]}"]')
        box = open_import(page, button)
        upload(box, markdown("de", "Ankunft", "changed-address", "Der Zug fährt **weiter**.", "series: Wrong\nchapter: 99\n"))
        expect(field(box, "review")).to_be_visible()
        expect(box.locator('[data-rev="keep"]')).to_contain_text("Kapitel 7")
        fits(box)
        shot(page, "chapter-revision")
        assert not writes
        page.route(ORIGIN + path, lambda route: route.abort(), times=1)
        field(box, "save").tap()
        error(box)
        expect(field(box, "save")).to_be_enabled()
        field(box, "save").tap()
        expect(box).to_be_hidden()
        expect(page.locator(".win.focus [data-rendered] strong")).to_have_text("weiter")
        current = get(api, path)["item"]
        assert current["title_de"] == "Ankunft" and "weiter" in current["body_de"]
        for key in ("slug", "series_id", "chapter", "status", "tags", "published_at", "body_en", "title_en"):
            assert current[key] == chapter[key], key
    path = TEXTS + "/" + str(story["id"])
    assert api.post(path + "/publish", data={"version":story["version"]}, headers=headers).status == 200
    try:
        live = get(api, path)["item"]
        with editor(browser, "writing", 1280) as (page, opener, writes):
            box = open_import(page, page.locator(f'[data-replace-writing="{story["id"]}"]'))
            upload(box, b"Streetlights went out.\n", "bright-sky.en.md")
            expect(box.locator('[data-rev="rename"]')).not_to_be_checked()
            box.locator('[data-rev="mirror"]').check()
            field(box, "save").evaluate("b => { b.click(); b.click(); }")
            expect(field(box, "confirm")).to_be_visible()
            fits(box)
            page.keyboard.press("Escape")
            expect(field(box, "confirm")).to_be_hidden()
            expect(field(box, "save")).to_be_focused()
            assert not writes and get(api, path)["item"] == live
            field(box, "save").click()
            field(box, "apply").click()
            expect(box).to_be_hidden()
            updated = get(api, path)["item"]
            assert writes == [("PATCH", path)]
            assert updated["body_de"] == updated["body_en"] == "Streetlights went out.\n"
            assert updated["title_en"] == live["title_en"] and updated["published_at"] == live["published_at"]
            assert "Streetlights went out." in api.get("/en/writing/" + live["slug"]).text()
    finally:
        version = get(api, path)["item"]["version"]
        assert api.post(path + "/withdraw", data={"version":version}, headers=headers).status == 200
    print("PASS Writing file update: retry, same private chapter, confirm public replacement, same date, withdraw")


def batch_files(browser, api):
    # The browser only reads a selected note when it is its turn. Each save
    # requires its own action. A failed parse must not keep an old Save alive.
    label = SERIES_TITLE + " II"
    def chapter(i, num=""):
        return dict(name=f"0{i}.md", mimeType="text/markdown", buffer=markdown(
            "de", f"Reise {i}", PREFIX+"part-"+str(i), f"Zeile {i}.", f"series: {label}\n"+num))
    with editor(browser, "writing", 320) as (page, opener, writes):
        box = open_import(page, opener)
        assert field(box, "file").evaluate("e => e.multiple")
        field(box, "file").set_input_files([
            chapter(1,"chapter: 1\n"), dict(name="bad.md", mimeType="text/markdown", buffer=b"# Broken\n%%private"),
            chapter(2), chapter(3,"chapter: 1\n"), chapter(4)
        ])
        expect(field(box, "title")).to_have_value("Reise 1")
        expect(field(box, "series-title")).to_have_value(label)
        expect(field(box, "progress")).to_contain_text("1 von 5")
        fits(box)
        assert not writes
        with page.expect_response(lambda r:r.request.method=="POST" and urlsplit(r.url).path==TEXTS) as first:
            field(box, "save").evaluate("b => { b.click(); b.click(); }")
        row1 = first.value.json()["item"]
        error(box)
        expect(field(box, "name")).to_have_text("bad.md")
        expect(field(box, "save")).to_be_disabled()
        expect(field(box, "body")).to_have_value("")
        assert writes == [("POST", SERIES), ("POST", TEXTS)]
        field(box, "skip").tap()
        expect(field(box, "progress")).to_contain_text("3 von 5")
        expect(field(box, "title")).to_have_value("Reise 2")
        expect(field(box, "series")).to_have_value(str(row1["series_id"]))
        expect(field(box, "chapter")).to_have_value("2")
        fits(box)
        shot(page, "batch-320")
        with page.expect_response(lambda r:r.request.method=="POST" and urlsplit(r.url).path==TEXTS) as second:
            field(box, "save").tap()
        row2 = second.value.json()["item"]
        expect(field(box, "exists")).to_contain_text("Reise 1")
        expect(field(box, "progress")).to_contain_text("2 gespeichert")
        field(box, "compare").tap()
        expect(field(box, "review")).to_be_visible()
        field(box, "skip").tap()
        expect(field(box, "title")).to_have_value("Reise 4")
        expect(field(box, "review")).to_be_hidden()
        expect(field(box, "match")).to_be_hidden()
        expect(field(box, "chapter")).to_have_value("3")
        field(box, "cancel").tap()
        expect(box).to_have_count(0)
        page.wait_for_url("**/blog/admin/writing/" + str(row2["id"]))
        assert writes == [("POST", SERIES), ("POST", TEXTS), ("POST", TEXTS)]
        assert row1["series_id"] == row2["series_id"]
        assert row1["status"] == row2["status"] == "draft"
        assert row1["chapter"] == 1 and row2["chapter"] == 2
        parent = get(api,SERIES+"/"+str(row1["series_id"]))["item"]
        assert parent["status"] == "draft"
        private(api, ["/writing/"+parent["slug"]+"/1","/writing/"+parent["slug"]+"/2"], "/writing/feed.xml","/writing")
    with editor(browser, "blog", 1280) as (page, opener, writes):
        # A run dropped on Posts can contain existing addresses. Skipping
        # them never updates an existing item or creates a second copy.
        notes = [markdown("en", "Letter " + str(i), PREFIX+"letter-"+str(i), "Text " + str(i))
                 for i in (1,1,2)]
        opener.evaluate("""(button, notes) => {
            const list=button.closest('.edl'), transfer=new DataTransfer();
            notes.forEach((v,i)=>transfer.items.add(new File([new Uint8Array(v)], 'letter'+i+'.md', {type:'text/markdown'})));
            list.dispatchEvent(new DragEvent('drop',{bubbles:true, cancelable:true, dataTransfer:transfer}));
        }""", [list(n) for n in notes])
        box=page.locator("dialog[data-import]")
        expect(field(box,"title")).to_have_value("Letter 1")
        fits(box)
        with page.expect_response(lambda r:r.request.method=="POST" and urlsplit(r.url).path==POSTS) as initial:
            field(box,"save").click()
        expect(field(box,"exists")).to_contain_text("Letter 1")
        field(box,"skip").click()
        expect(field(box,"title")).to_have_value("Letter 2")
        shot(page,"batch-desk")
        final = save(page,box,POSTS)
        assert writes == [("POST", POSTS), ("POST", POSTS)]
        for i,row in enumerate((initial.value.json(),final),1):
            saved = get(api,POSTS+"/"+row["id"])
            assert saved["status"] == "draft" and saved["slug"] == PREFIX+"letter-"+str(i)
    print("PASS multiple selected files: independent private saves, skip invalid notes, duplicate detection, same series and early finish")


def cleanup(api, baseline):
    # Delete only this run's private imports. Chapters precede their series.
    for row in get(api, POSTS)["posts"]:
        if row["slug"] in {PREFIX + suffix for suffix in ("de", "en", "letter-1", "letter-2")} and row["status"] == "draft":
            r = api.delete(POSTS + "/" + row["id"], headers={"origin": ORIGIN, "cookie": ADMIN},
                           data={"confirm": row["id"], "base": row["updated_at"]})
            assert r.status == 200 and r.json()["deleted"] == row["id"]
    for path in (TEXTS, SERIES):
        for row in get(api, path)["items"]:
            ours = row["title_de"] in (SERIES_TITLE, SERIES_TITLE + " II") if path == SERIES else row["slug"] in (
                PREFIX + "short", PREFIX + "chapter-7", PREFIX + "chapter-8", PREFIX + "part-1", PREFIX + "part-2")
            if ours and row["id"] not in baseline[path] and row["status"] == "draft":
                r = api.delete(path + "/" + str(row["id"]), headers={"origin": ORIGIN, "cookie": ADMIN},
                               data={"version": row["version"]})
                assert r.status == 200 and r.json()["deleted"] == 1, (path, r.status)


with sync_playwright() as pw:
    chrome = "/usr/bin/google-chrome"
    browser = launch_browser(pw, chrome)
    api = pw.request.new_context(base_url=BASE, extra_http_headers=HEADERS, max_redirects=0)
    try:
        baseline = {path: {r["id"] for r in get(api, path)["items"]} for path in (TEXTS, SERIES)}
        blog(browser, api)
        blog_revision(browser, api)
        try:
            writing(browser, api)
            writing_revision(browser, api)
            batch_files(browser, api)
        finally:
            cleanup(api, baseline)
    finally:
        api.dispose()
        browser.close()

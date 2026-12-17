#!/usr/bin/env python3
"""Exercise the cover editor and post deletion in the local Worker.
Usage: python scripts/blog-cover-ui.py BASE ADMIN_COOKIE
"""
import base64
import os
import sys
import uuid
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright


BASE, ADMIN = sys.argv[1:3]
assert urlsplit(BASE).hostname == "127.0.0.1" and urlsplit(BASE).scheme == "http"
HOST = "nwebnotfound.dev"
ORIGIN = "https://" + HOST
HEADERS = {"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST}
POSTS = "/api/blog/admin/posts"
SHOTS = os.environ.get("E2E_SCREENS_DIR")


def editor(browser, mobile, post_id, errors):
    ctx = browser.new_context(
        viewport={"width": 375 if mobile else 1280, "height": 812},
        color_scheme="dark" if mobile else "light", is_mobile=mobile, has_touch=mobile,
        service_workers="block",
    )
    name, value = ADMIN.split("=", 1)
    # nnf_lang: the phone run is a German device. The desktop run at /en uploads English to the same account, which a device
    # without a language of its own would adopt (docs/profile-sync.md); its unprefixed reload must stay German.
    ctx.add_cookies([dict(name=name, value=unquote(value), domain=HOST, path="/", secure=True, httpOnly=True),
                     dict(name="nnf_lang", value="de", domain=HOST, path="/", secure=True)])
    ctx.add_init_script("""
        localStorage.setItem("nwebos.booted", "1");
        localStorage.setItem("nwebos.user", "me");
        window.publicChanges = 0;
        document.addEventListener("nwebos:blog-changed", () => publicChanges++);
    """)

    if mobile:
        ctx.add_init_script('localStorage.setItem("summer-theme", "summer-night")')

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != HOST:
            return r.abort()
        h = {k: v for k, v in r.request.all_headers().items()
             if not k.startswith(":") and k not in ("if-none-match", "if-modified-since")}
        h.update(HEADERS)
        response = r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0)
        if 300 <= response.status < 400:
            return r.fulfill(status=401)
        r.fulfill(response=response)

    ctx.route("**/*", route)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(10000)
    page.goto(ORIGIN + ("" if mobile else "/en") + "/blog/admin/" + post_id)
    win = page.locator(".win.focus .ed")
    expect(win.locator("[name=body]")).to_be_visible()
    if mobile:
        win.locator("[data-edv=meta]").click()
    expect(win.locator("[data-cover-open]")).to_be_visible()
    return page, win


def picture(page, mime, width, height):
    """Use real browser encoders. No downloads or image libraries are needed."""
    data = page.evaluate("""([type, w, h]) => {
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const g = c.getContext("2d");
        g.fillStyle = h > w ? "#19415d" : "#596eb7";
        g.fillRect(0, 0, w, h);
        g.fillStyle = "#ffda79";
        g.beginPath(); g.arc(w * .65, h * .53, Math.min(w,h) * .28, 0, 2 * Math.PI); g.fill();
        g.fillStyle = "#253853"; g.fillRect(0, h * .64, w, h);
        return c.toDataURL(type);
    }""", [mime, width, height])
    fmt, encoded = data.split(",", 1)
    assert fmt == f"data:{mime};base64"
    return dict(name="sky." + mime.split("/")[-1], mimeType=mime, buffer=base64.b64decode(encoded))


def shot(page, name):
    if SHOTS:
        page.screenshot(path=os.path.join(SHOTS, f"blog-cover-{name}.png"))


def open_dialog(win):
    win.locator("[data-cover-open]").click()
    dialog = win.locator("dialog[data-cover-dialog]")
    expect(dialog).to_be_visible()
    assert dialog.evaluate("""d => {
        const r = d.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth + 1 && d.scrollWidth <= d.clientWidth + 1;
    }"""), "cover controls must fit the viewport"
    return dialog


def select_picture(dialog, file, alt):
    dialog.locator("[data-cover-file]").set_input_files(file)
    expect(dialog.locator("img[data-cover-preview]")).to_be_visible()
    expect(dialog.locator("[data-cover-apply]")).to_be_enabled()
    dialog.locator("[data-cover-alt]").fill(alt)


def write(page, button, method, path):
    with page.expect_response(lambda r: r.request.method == method and urlsplit(r.url).path == path) as change:
        button.click()
    response = change.value
    assert response.status == 200, (method, response.status, response.text()[:150])
    return response.json()


def check_image(img, metadata):
    expect(img).to_be_visible()
    dims = img.evaluate("async i => { await i.decode(); return [i.naturalWidth, i.naturalHeight]; }")
    assert dims == [metadata["width"], metadata["height"]], dims


def test(browser, api):
    errors = []
    slug = "cover-test-" + uuid.uuid4().hex[:12]
    draft = dict(slug=slug, title_de="Am Fenster", title_en="From the window",
                 body_de="Der Blick am Morgen.", body_en="The view at dawn.")
    created = api.post(POSTS, data=draft, headers={"origin": ORIGIN, "cookie": ADMIN})
    assert created.status == 201, created.status
    post = created.json()
    assert post["status"] == "draft"
    path = POSTS + "/" + post["id"]
    endpoint = path + "/cover"

    def read():
        result = api.get(path, headers={"cookie": ADMIN})
        assert result.status == 200, result.status
        saved = result.json()
        assert saved["status"] == "draft"
        return saved

    def apply(page, win, dialog, alt):
        result = write(page, dialog.locator("[data-cover-apply]"), "PUT", endpoint)
        expect(dialog).to_be_hidden()
        info = result["cover"]
        assert info["alt"] == alt
        assert 0 < info["width"] <= 1440 and 0 < info["height"] <= 960
        image = "/api/blog/cover/" + slug + "?v=" + info["key"]
        assert api.get(image).status == 404, "a draft cover key alone must not grant access"
        owner = api.get(image, headers={"cookie": ADMIN})
        assert owner.status == 200 and owner.headers.get("content-type") == "image/jpeg"
        blob = owner.body()
        assert blob.startswith(b"\xff\xd8") and blob.endswith(b"\xff\xd9") and len(blob) <= 384 * 1024
        check_image(win.locator("img[data-cover-thumb]"), info)
        return info, image

    page, win = editor(browser, False, post["id"], errors)
    dialog = open_dialog(win)
    dialog.locator("[data-cover-file]").set_input_files(
        dict(name="broken.png", mimeType="image/png", buffer=b"not a PNG"))
    expect(dialog.locator("[data-cover-msg]")).to_have_text("Choose a JPEG, PNG or WebP picture.")
    expect(dialog.locator("[data-cover-apply]")).to_be_disabled()
    select_picture(dialog, picture(page, "image/webp", 600, 400), "Discard this selection")
    dialog.locator("[data-cover-cancel]").click()
    expect(dialog).to_be_hidden()
    unchanged = read()
    assert unchanged["cover"] is None and unchanged["updated_at"] == post["updated_at"]

    dialog = open_dialog(win)
    alt = "Sunrise over Köln · blue & gold"
    select_picture(dialog, picture(page, "image/png", 1800, 1200), alt)
    shot(page, "select")
    # Only the first upload is interrupted. Retrying must use the same picture and alt text.
    page.route(ORIGIN + endpoint, lambda r: r.fulfill(status=503, json={}), times=1)
    dialog.locator("[data-cover-apply]").click()
    expect(dialog.locator("[data-cover-msg]")).to_contain_text("try again")
    expect(dialog.locator("[data-cover-alt]")).to_have_value(alt)
    assert read()["cover"] is None
    first, first_url = apply(page, win, dialog, alt)
    win.locator("[data-wide]").click()
    wide = win.locator("img[data-reading-cover]")
    check_image(wide, first)
    expect(wide).to_have_attribute("alt", alt)
    shot(page, "preview")
    assert page.evaluate("publicChanges") == 0
    page.reload()
    check_image(win.locator("img[data-cover-thumb]"), first)
    assert read()["cover"] == first

    # Editing only the description must preserve the already compressed JPEG.
    original = api.get(first_url, headers={"cookie": ADMIN}).body()
    dialog = open_dialog(win)
    expect(dialog.locator("[data-cover-alt]")).to_have_value(alt)
    expect(dialog.locator("[data-cover-apply]")).to_be_disabled()
    alt = "Sunrise over Köln · yellow sun above the water"
    dialog.locator("[data-cover-alt]").fill(alt)
    first, first_url = apply(page, win, dialog, alt)
    assert api.get(first_url, headers={"cookie": ADMIN}).body() == original
    assert page.evaluate("publicChanges") == 0
    page.context.unroute_all(behavior="ignoreErrors")
    page.context.close()
    print("PASS cover: corrupt image, WebP cancel, retry, private JPEG, preview, reload, alt-only edit", flush=True)

    page, win = editor(browser, True, post["id"], errors)
    check_image(win.locator("img[data-cover-thumb]"), first)
    dialog = open_dialog(win)
    expect(dialog.locator("[data-cover-alt]")).to_have_value(alt)
    alt = "Gelber Mond über dem Wasser"
    select_picture(dialog, picture(page, "image/jpeg", 900, 1800), alt)
    shot(page, "replace-phone")
    second, second_url = apply(page, win, dialog, alt)
    assert first["key"] != second["key"] and api.get(first_url, headers={"cookie": ADMIN}).status == 404
    win.locator("[data-edv=pv]").click()
    wide = win.locator("img[data-reading-cover]")
    check_image(wide, second)
    expect(wide).to_have_attribute("alt", alt)

    win.locator("[data-edv=md]").click()
    text = "## Abendlicht\n\nDer Mond steht über dem Wasser."
    win.locator("[name=body]").fill(text)
    write(page, win.locator("[data-savenow]"), "PUT", path)
    saved = read()
    assert saved["body_de"] == text and saved["cover"] == second
    expect(win.locator("[data-conflict]")).to_be_hidden()
    win.locator("[data-edv=meta]").click()
    dialog = open_dialog(win)
    dialog.locator("[data-cover-remove]").click()
    confirm = dialog.locator("[data-cover-confirm]")
    expect(confirm).to_be_visible()
    assert read()["cover"] == second, "opening confirmation must not delete the cover"
    removed = write(page, confirm, "DELETE", endpoint)
    assert removed["cover"] is None
    expect(dialog).to_be_hidden()
    expect(win.locator("img[data-cover-thumb]")).to_be_hidden()
    assert api.get(second_url, headers={"cookie": ADMIN}).status == 404
    assert read()["cover"] is None and page.evaluate("publicChanges") == 0
    page.reload()
    expect(win.locator("[name=body]")).to_have_value(text)
    win.locator("[data-edv=pv]").click()
    expect(win.locator("img[data-reading-cover]")).to_be_hidden()
    win.locator("[data-edv=meta]").click()
    remove = win.locator("[data-form] [data-delete-post]")
    remove.tap()
    sheet = page.locator(".shx.ask")
    expect(sheet).to_contain_text("Am Fenster")
    expect(sheet.locator("[data-x]")).to_be_focused()
    page.keyboard.press("Escape")
    expect(sheet).to_have_count(0)
    assert read()["body_de"] == text
    with page.expect_response(lambda r: r.request.method == "GET" and urlsplit(r.url).path == POSTS) as refresh:
        win.locator("[data-ep=l]").tap()
    assert refresh.value.ok
    row_delete = win.locator(f'[data-delete-post="{post["id"]}"]')
    expect(row_delete).to_be_visible()
    expect(row_delete).to_have_css("min-height", "44px")
    row_delete.tap()
    expect(sheet).to_contain_text("Entwurf löschen?")
    sheet.evaluate("s => Promise.all(s.getAnimations().map(a => a.finished))")
    shot(page, "delete-draft")
    result = write(page, sheet.locator("[data-yes]"), "DELETE", path)
    assert result["deleted"] == post["id"]
    expect(row_delete).to_have_count(0)
    expect(win.locator("[data-ep=w]")).to_be_hidden()
    expect(page).to_have_url(ORIGIN + "/blog/admin")
    assert api.get(path, headers={"cookie": ADMIN}).status == 404
    page.context.unroute_all(behavior="ignoreErrors")
    page.context.close()
    assert not errors, errors
    print("PASS phone: save and reload cover edits, cancel deletion, delete draft from list")


def published_deletion(browser, api):
    errors = []
    auth = {"origin": ORIGIN, "cookie": ADMIN}
    slug = "remove-test-" + uuid.uuid4().hex[:12]
    post = api.post(POSTS, data=dict(slug=slug, title_de="Am See", title_en="At the lake",
                                    body_de="Sommer.", body_en="Summer."), headers=auth).json()
    path = POSTS + "/" + post["id"]
    public = "/api/blog/post/" + slug
    published = api.post(path + "/status", headers=auth, data=dict(status="published", base=post["updated_at"]))
    assert published.status == 200 and api.get(public).status == 200
    page, win = editor(browser, False, post["id"], errors)
    remove = win.locator("[data-form] [data-delete-post]")
    sheet = page.locator(".shx.ask")
    remove.click()
    expect(sheet).to_contain_text("At the lake")
    expect(sheet).to_contain_text("Withdraw")
    fresh = api.put(path, data=dict(base=published.json()["updated_at"], title_en="New version"), headers=auth)
    assert fresh.status == 200
    with page.expect_response(lambda r: r.request.method == "DELETE") as stale:
        sheet.locator("[data-yes]").click()
    assert stale.value.status == 409 and api.get(public).status == 200
    win.locator("[data-reload]").click()
    expect(win.locator("[name=title]")).to_have_value("New version")
    remove.click()
    expect(sheet).to_contain_text("New version")
    write(page, sheet.locator("[data-yes]"), "DELETE", path)
    expect(page).to_have_url(ORIGIN + "/en/blog/admin")
    expect(win.locator(f'[data-edit="{post["id"]}"]')).to_have_count(0)
    assert api.get(public).status == 404
    assert api.get(public + "?preview=" + post["preview_token"]).status == 404
    assert page.evaluate("publicChanges") == 1
    page.context.unroute_all(behavior="ignoreErrors")
    page.context.close()
    assert not errors, errors
    print("PASS desktop: stale delete conflicts, review and delete the newer post, public and preview URLs close")


with sync_playwright() as pw:
    chrome = "/usr/bin/google-chrome"
    browser = pw.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else pw.chromium.launch()
    api = pw.request.new_context(base_url=BASE, extra_http_headers=HEADERS, max_redirects=0)
    try:
        test(browser, api)
        published_deletion(browser, api)
    finally:
        api.dispose()
        browser.close()

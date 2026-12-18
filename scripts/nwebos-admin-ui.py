#!/usr/bin/env python3
"""NwebOS Verwaltung (mockups/nwebos/apps/admin) in a real browser, as the admin and as a non-admin:
overview tiles, projects (draft, publish, edit, withdraw, delete), news (draft autosave, publish, withdraw, 409 banner, delete),
Startseite form, guestbook moderation, the entry points (Edit menu, desktop icon, start menu, quick sheet) and
that none of them exist for anyone else. Everything it creates is deleted again. Args: BASE ADMIN_COOKIE OTHER_COOKIE [SHOTS_DIR]."""
import os
import sys
from urllib.parse import unquote, urlsplit
from playwright.sync_api import expect, sync_playwright

BASE, ADMIN, OTHER = sys.argv[1], sys.argv[2], sys.argv[3]
SHOTS = (sys.argv[4] if len(sys.argv) > 4 else "") or os.environ.get("E2E_SCREENS_DIR", "")
H = "nwebnotfound.dev"
GIF = bytes.fromhex("47494638396101000100800000ffd23f00000021f90401000000002c000000000100010000020144003b")


def ctx_for(br, width, cookie, night=False):
    phone = width < 700
    c = br.new_context(viewport={"width": width, "height": 812 if phone else 800}, device_scale_factor=2 if phone else 1, has_touch=phone, is_mobile=phone)
    n, v = cookie.split("=", 1)
    # nnf_lang: a German device. A visit in English from another context of the same account would otherwise turn its
    # unprefixed addresses English through the synced account language (docs/profile-sync.md).
    c.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True},
                   {"name": "nnf_lang", "value": "de", "domain": H, "path": "/", "secure": True}])
    c.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','me');%s}catch(e){}" % ("localStorage.setItem('summer-theme','summer-night');" if night else ""))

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


def save_text(pg):
    return pg.locator(".win.focus [data-save]").inner_text()


with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"
    br = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
    errs = []
    on_err = lambda e: errs.append(str(e))

    # ---- desktop, admin ----
    c = ctx_for(br, 1280, ADMIN); pg = c.new_page(); pg.on("pageerror", on_err)
    ov = []; pg.on("request", lambda q: ov.append(q.url) if "/api/admin/overview" in q.url else None)
    pg.goto(f"https://{H}/admin", wait_until="load"); pg.locator(".win.focus .admin-tiles").wait_for(timeout=10000); pg.wait_for_timeout(600)
    assert len(ov) == 1, ("overview fetched once on mount", len(ov))
    pg.locator('.win.focus .admin-tile[data-go="guestbook"]').click(); pg.locator(".win.focus [data-gf]").first.wait_for(); pg.locator('.win.focus .admin-back').click(); pg.locator(".win.focus .admin-tiles").wait_for(); pg.wait_for_timeout(300)
    assert len(ov) == 1, ("Übersicht again reuses the counts", len(ov))
    # The main E2E preview pins Pixel Wall off. The signed Pixel Wall suite checks the ninth tile and launches it.
    assert pg.locator(".win.focus .admin-tile").count() == 9 and pg.locator(".win.focus .admin-tile[data-go=\"gallery\"]").count() == 1 and pg.locator(".win.focus .wt .ad-tag-adm").count() == 1, "disabled wall: nine tiles (the owner also has Gallery) and ADMIN tag"
    assert pg.locator('.win.focus .admin-tile[href$="/pixelwand"], .win.focus .admin-tile.soon').count() == 0
    assert pg.locator('.win.focus .admin-tile[data-go="studio"]').is_visible(), "Owner can manage Studio"
    shot(pg, "admin-1280-overview.png")

    # Keep a visitor's desktop loaded throughout the lifecycle to exercise fresh folder openings.
    viewer_ctx = ctx_for(br, 1280, OTHER)
    viewer = viewer_ctx.new_page()
    viewer.goto(f"https://{H}/", wait_until="load")

    def folder_projects():
        viewer.locator('.dicon[data-open="portfolio"]').click()
        window = viewer.locator(".win.focus:has(.files)")
        expect(window).to_be_visible()
        return window

    def close_folder(window):
        window.locator(".wb.x").click()
        expect(viewer.locator(".win:has(.files)")).to_have_count(0)

    pg.locator('.win.focus .admin-tile[data-go="projects"]').click(); pg.locator(".win.focus .admin-h").wait_for(); pg.wait_for_timeout(600)
    assert pg.url.endswith("/admin/projects")
    API = lambda m, path, body=None: pg.evaluate("([m, p, b]) => fetch(p, { method: m, credentials: 'include', headers: b ? { 'content-type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined }).then(r => r.json())", [m, path, body])
    seeded = []
    def remove(path):
        version = API("GET", path)["item"]["version"]
        return API("DELETE", path, {"version": version})
    # Planner 08.11.: while the table is empty (site shows the code texts), the editor refuses new rows
    if pg.locator(".win.focus .admin-row").count() == 0:
        assert pg.locator(".win.focus [data-seed-missing]").is_visible() and pg.locator(".win.focus [data-new]").count() == 0, "empty projects table: 'Startdaten fehlen', no + Neu"
        shot(pg, "admin-1280-seed-missing.png")
        pg.goto(f"https://{H}/admin/projects/new", wait_until="load"); pg.locator(".win.focus [data-seed-missing]").wait_for(timeout=10000)
        assert pg.locator('.win.focus [name="title"]').count() == 0, "no form for a new row either"
        seeded.append(("projects", API("POST", "/api/admin/projects", {"title_de": "Seed-Projekt", "status": "live", "progress": 10, "href": "/about", "icon": "about", "published": 1})["item"]["id"]))
        pg.goto(f"https://{H}/admin/projects", wait_until="load"); pg.locator(".win.focus [data-new]").wait_for(timeout=10000)
        print("PASS empty table: 'Startdaten fehlen', no + Neu, no new form")
    if API("GET", "/api/admin/changelog")["items"] == []:
        seeded.append(("changelog", API("POST", "/api/admin/changelog", {"day": "2026-11-01", "area": "website", "title_de": "Seed-Neuigkeit", "status": "live"})["item"]["id"]))
    n0 = pg.locator(".win.focus .admin-row").count()
    pg.locator(".win.focus [data-new]").click(); pg.locator('.win.focus [name="title"]').wait_for()
    pg.locator('.win.focus [name="title"]').fill("UI-Projekt"); pg.locator('.win.focus [data-seg="status"] [data-v="neu"]').click()
    pg.locator('.win.focus [name="href"]').fill("/blog"); pg.locator('.win.focus [name="text"]').fill("aus dem Browser-Test")
    assert "Nicht gespeichert" in save_text(pg), "typing keeps unsaved changes local"
    shot(pg, "admin-1280-edit-project.png")
    posts = []; pg.on("request", lambda q: posts.append(q.url) if q.method == "POST" and q.url.endswith("/api/admin/projects") else None)
    with pg.expect_response(lambda r: "/api/admin/projects" in r.url and r.request.method == "POST") as rp:
        pg.locator(".win.focus [data-primary]").dblclick()
    assert rp.value.status == 201, ("create", rp.value.status, rp.value.text())
    pg.wait_for_timeout(400)
    assert "/admin/projects/" in pg.url and "Gespeichert" in save_text(pg), ("created", pg.url, save_text(pg))
    pid = pg.url.rsplit("/", 1)[1]
    pg.wait_for_timeout(500)
    assert len(posts) == 1 and len([x for x in API("GET", "/api/admin/projects")["items"] if x["title_de"] == "UI-Projekt"]) == 1, ("double-click Anlegen: one row", len(posts))
    editor = pg.locator(".win.focus")
    expect(editor.locator('[data-seg="published"] [data-v="0"]')).to_have_attribute("aria-pressed", "true")
    expect(editor.locator("[data-pv]")).to_be_hidden()
    window = folder_projects()
    expect(window.locator(".files").get_by_text("UI-Projekt", exact=True)).to_have_count(0)
    close_folder(window)

    def save_project():
        with pg.expect_response(lambda r: r.url.endswith(f"/api/admin/projects/{pid}") and r.request.method == "PATCH") as response:
            editor.locator("[data-primary]").click()
        assert response.value.ok
        expect(editor.locator("[data-save]")).to_contain_text("Gespeichert")

    editor.locator('[data-seg="published"] [data-v="1"]').click()
    save_project()
    expect(editor.locator("[data-pv]")).to_be_visible()
    window = folder_projects()
    expect(window.locator(".files").get_by_text("UI-Projekt", exact=True)).to_have_count(1)
    # An existing visitor window should update on focus and retain both its
    # explicit sort and the keyboard's place on the updated project.
    order = window.locator('[data-sort="name"]')
    order.click()
    order.click()
    item = window.locator(f'[data-project-id="{pid}"] a').first
    item.focus()
    editor.locator('[name="title"]').fill("UI-Projekt bearbeitet")
    save_project()
    viewer.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(window.locator(".files").get_by_text("UI-Projekt bearbeitet", exact=True)).to_have_count(1)
    expect(window.locator(".files").get_by_text("UI-Projekt", exact=True)).to_have_count(0)
    expect(order).to_have_attribute("data-direction", "desc")
    expect(item).to_be_focused()
    close_folder(window)
    window = folder_projects()
    expect(window.locator(".files").get_by_text("UI-Projekt bearbeitet", exact=True)).to_have_count(1)
    viewer.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>window.copied=url}})")
    window.locator(".wm-trigger").first.click()
    window.locator(".wm-panel:visible button").first.click()
    viewer.locator(".project-share select").select_option(value=str(pid))
    viewer.locator(".project-share [data-share]").click()
    expect(viewer).to_have_url(f"https://{H}/portfolio?project={pid}")
    expect(window.locator(".files [aria-current=true]")).to_have_attribute("data-project-id", str(pid))
    assert viewer.evaluate("window.copied") == f"https://{H}/de/portfolio?project={pid}"
    # A slow response must not put a newer status back to the one we sent.
    pg.evaluate("""() => {
        const normal = window.fetch;
        window.fetch = async (...args) => {
            const response = await normal(...args);
            if (args[1]?.method === 'PATCH' && String(args[0]).startsWith('/api/admin/projects/')) {
                window.fetch = normal;
                await new Promise(resolve => { window.releaseProject = resolve; });
            }
            return response;
        };
    }""")
    editor.locator('[name="href"]').fill("")
    editor.locator('[name="title"]').fill("CardBound")
    editor.locator("[data-primary]").click()
    pg.wait_for_function("() => !!window.releaseProject")
    editor.locator('[data-seg="status"] [data-v="bald"]').click()
    pg.evaluate("releaseProject()")
    expect(editor.locator("[data-primary]")).to_be_enabled()
    expect(editor.locator('[data-seg="status"] [data-v="bald"]')).to_have_attribute("aria-pressed", "true")
    expect(editor.locator("[data-save]")).to_have_attribute("data-state", "dirty")
    save_project()
    viewer.evaluate("window.dispatchEvent(new Event('focus'))")
    note = window.locator(f'[data-project-id="{pid}"]')
    expect(note.locator('.project-note b')).to_have_text("CardBound")
    expect(note.locator("a")).to_have_count(0)
    expect(note.locator(".st")).to_have_text("Geplant")
    expect(note.get_by_role("progressbar")).to_have_count(0)
    # The View action opens this specific public row, even on a small phone.
    phone_ctx = ctx_for(br, 320, ADMIN)
    phone = phone_ctx.new_page()
    phone.goto(f"https://{H}/en/admin/projects/{pid}", wait_until="load")
    phone_editor = phone.locator(".win.focus .admin-panel")
    expect(phone_editor.locator('[name="title"]')).to_have_value("CardBound")
    assert phone_editor.locator('[data-seg="icon"] button').evaluate_all(
        "buttons => buttons.every(b => b.scrollWidth <= b.clientWidth + 1)")
    phone_editor.locator("[data-pv]").tap()
    expect(phone).to_have_url(f"https://{H}/en/portfolio?project={pid}")
    selected = phone.locator('.win.focus .files [aria-current=true]')
    expect(selected).to_have_attribute("data-project-id", pid)
    expect(selected).to_be_in_viewport()
    expect(selected.locator(".st")).to_have_text("Planned")
    expect(selected.get_by_role("progressbar")).to_have_count(0)
    phone_ctx.unroute_all(behavior="ignoreErrors"); phone_ctx.close()
    editor.locator('[data-seg="published"] [data-v="0"]').click()
    save_project()
    expect(editor.locator("[data-pv]")).to_be_hidden()
    viewer.evaluate("document.dispatchEvent(new Event('nwebos:projects-changed'))")
    expect(note).to_have_count(0)
    expect(viewer).to_have_url(f"https://{H}/portfolio")
    expect(window.locator(".files [aria-current=true]")).to_have_count(0)
    close_folder(window)
    window = folder_projects()
    expect(window.locator(f'[data-project-id="{pid}"]')).to_have_count(0)
    close_folder(window)
    viewer_ctx.unroute_all(behavior="ignoreErrors"); viewer_ctx.close()

    pg.goto(f"https://{H}/admin/projects/{pid}", wait_until="load")
    expect(editor.locator('[name="title"]')).to_have_value("CardBound")
    pg.locator(".win.focus [data-del]").click(); sh = pg.locator(".shx.ask"); sh.wait_for()
    assert "CardBound" in sh.inner_text(); shot(pg, "admin-1280-delete-sheet.png")
    sh.locator("[data-yes]").click(); pg.wait_for_timeout(600)
    assert pg.url.endswith("/admin/projects") and pg.locator(".win.focus .admin-row").count() == n0
    print("PASS 1280 admin: overview fetched once, double-click creates one draft, publish/edit/withdraw update the already loaded visitor desktop folder, delete sheet")

    # news: draft autosaves after 1.5 s, publish -> window, a stale tab gets the banner, withdraw, delete
    pg.goto(f"https://{H}/admin/changelog/new", wait_until="load"); pg.locator('.win.focus [name="title"]').wait_for(timeout=10000)
    pg.locator('.win.focus select[name="area"]').select_option("pixelwall")
    pg.locator('.win.focus select[name="change_type"]').select_option("fixed")
    pg.locator('.win.focus [name="title"]').fill("UI-Neuigkeit"); pg.locator('.win.focus [name="text"]').fill("Ein Satz aus dem Test.")
    pg.wait_for_timeout(2600)
    assert "Automatisch gespeichert" in save_text(pg) and "/admin/changelog/" in pg.url and not pg.url.endswith("/new"), ("draft autosave", save_text(pg), pg.url)
    nid = pg.url.rsplit("/", 1)[1]
    pg.locator(".win.focus [data-primary]").click(); pg.wait_for_timeout(700)
    assert pg.locator(".win.focus [data-pill]").inner_text().strip() == "Live" and "Veröffentlicht" in pg.locator(".toast").inner_text()
    shot(pg, "admin-1280-news-published.png")
    # A pixel wall note is a publication: Chirp shows it on Home, with its change type but never a PR number.
    pg.goto(f"https://{H}/chirp", wait_until="load"); pg.wait_for_timeout(300)
    assert "UI-Neuigkeit" in pg.locator('.win.focus [data-ch-pane="home"]').inner_text()
    expect(pg.locator('.win.focus [data-ch-pane="home"] [data-t="pixelwall"]', has_text="UI-Neuigkeit").locator('.cl-type')).to_have_text("Behoben")
    pg.goto(f"https://{H}/admin/changelog/{nid}", wait_until="load"); pg.locator('.win.focus [name="title"]').wait_for(timeout=10000); pg.wait_for_timeout(300)
    expect(pg.locator('.win.focus select[name="area"]')).to_have_value("pixelwall")
    expect(pg.locator('.win.focus select[name="change_type"]')).to_have_value("fixed")
    ver = pg.evaluate(f"fetch('/api/admin/changelog/{nid}').then(r => r.json()).then(j => j.item.version)")
    pg.evaluate(f"fetch('/api/admin/changelog/{nid}', {{ method: 'PATCH', credentials: 'include', headers: {{ 'content-type': 'application/json' }}, body: JSON.stringify({{ text_de: 'aus einem anderen Tab', version: {ver} }}) }})")
    pg.locator('.win.focus [name="text"]').fill("Mein Text"); pg.keyboard.press("Control+s"); pg.wait_for_timeout(700)
    assert pg.locator(".win.focus .admin-banner").is_visible(), "409: changed in another tab"
    shot(pg, "admin-1280-news-conflict.png")
    pg.locator(".win.focus .admin-banner button").click(); pg.locator('.win.focus [name="title"]').wait_for(); pg.wait_for_timeout(500)
    assert pg.locator('.win.focus [name="text"]').input_value() == "aus einem anderen Tab"
    pg.locator(".win.focus [data-withdraw]").click(); pg.wait_for_timeout(700)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
    assert pg.url.endswith("/admin/changelog") and pg.locator(".win.focus .admin-list").count() == 1, ("Esc with focus on a button: back to the list, window open", pg.url)
    pg.goto(f"https://{H}/admin/changelog/{nid}", wait_until="load"); pg.locator('.win.focus [name="title"]').wait_for(timeout=10000); pg.wait_for_timeout(300)
    assert pg.locator(".win.focus [data-pill]").inner_text().strip() == "Entwurf"
    pg.locator(".win.focus [data-del]").click(); pg.locator(".shx.ask [data-yes]").click(); pg.wait_for_timeout(600)
    assert pg.url.endswith("/admin/changelog")
    pg.goto(f"https://{H}/admin/changelog/new", wait_until="load"); pg.locator('.win.focus [name="title"]').wait_for(timeout=10000)
    pg.locator('.win.focus [name="title"]').fill("UI-Esc-Entwurf"); pg.keyboard.press("Escape"); pg.wait_for_timeout(2500)
    assert pg.url.endswith("/admin/changelog") and pg.locator('.win.focus [name="title"]').count() == 0, ("left the editor; address stays on the list", pg.url)
    esc_rows = [x for x in API("GET", "/api/admin/changelog")["items"] if x["title_de"] == "UI-Esc-Entwurf"]
    assert len(esc_rows) == 1 and esc_rows[0]["status"] == "draft", "the draft typed before Esc was saved once (flush), not lost"
    news_row = pg.locator(f'[data-remove-item="changelog/{esc_rows[0]["id"]}"]')
    news_row.click()
    expect(pg.locator(".ask [data-x]")).to_be_focused()
    pg.keyboard.press("Escape")
    expect(news_row).to_be_visible()
    news_row.click()
    pg.locator(".ask [data-yes]").click()
    expect(news_row).to_have_count(0)
    print("PASS 1280 news: draft autosave, publish (window), 409 banner + reload, withdraw, delete; Esc within 1.5 s keeps the draft, no stray address/DOM")
    # One pinned entry per Chirp profile: pin, replace, take down; a deleted entry leaves nothing behind.
    pinned_rows = [API("POST", "/api/admin/changelog", {"day": "2026-11-03", "area": area, "title_de": title, "status": "live"})["item"]["id"] for area, title in (("website", "UI-Pin-A"), ("website", "UI-Pin-B"), ("server", "UI-Pin-Server"))]
    pin_a, pin_b = (pg.locator(f'.win.focus [data-pin-id="release-{i}"]') for i in pinned_rows[:2])
    viewer_ctx = ctx_for(br, 1280, OTHER); viewer = viewer_ctx.new_page(); viewer.on("pageerror", on_err)
    def profile_pin():
        viewer.goto(f"https://{H}/chirp/@nwebos", wait_until="load")
        expect(viewer.locator('.win.focus [data-ch-prof="website"]')).to_be_visible()
        return viewer.locator('.win.focus [data-ch-prof="website"] .ch-pinned')
    pg.goto(f"https://{H}/admin/changelog", wait_until="load"); expect(pin_a).to_have_text("Anheften")
    assert pg.locator(f'.win.focus [data-pin-id="release-{pinned_rows[2]}"]').count() == 0, "only website entries have a profile to pin to"
    pin_a.click(); expect(pin_a).to_have_attribute("aria-pressed", "true"); expect(pin_a).to_be_focused()
    assert pg.url.endswith("/admin/changelog"), "pinning does not open the editor"
    expect(profile_pin()).to_contain_text("UI-Pin-A")
    shot(viewer, "chirp-1280-pinned.png"); shot(pg, "admin-1280-news-pinned.png")
    pin_b.click(); expect(pin_b).to_have_attribute("aria-pressed", "true"); expect(pin_a).to_have_attribute("aria-pressed", "false")
    expect(profile_pin()).to_contain_text("UI-Pin-B")
    viewer.locator('.win.focus .ch-pinned a.ch-ref').click(); viewer.wait_for_load_state("load")
    expect(viewer.locator(f'.win.focus [data-entry="release-{pinned_rows[1]}"]').first).to_be_visible()
    pin_b.click(); expect(pin_b).to_have_attribute("aria-pressed", "false"); expect(profile_pin()).to_have_count(0)
    # The local server has no game feed, so one Card Bound post is put into the answer the list reads.
    pg.route("**/api/changelog?view=chirp*", lambda r: r.fulfill(content_type="text/html", body='<ol class="ch-tl"><li><h3><time>1.11.2026</time></h3><ul><li class="ch-row" data-t="cardbound" data-entry="cardbound:updates:ui-pin"><b><a href="#">UI Pin Post</a></b></li></ul></li></ol>'))
    pg.locator('.win.focus [data-f="cardbound"]').click()
    pin_c = pg.locator('.win.focus [data-pin-id="cardbound:updates:ui-pin"]'); pin_c.click(); expect(pin_c).to_have_attribute("aria-pressed", "true")
    assert API("GET", "/api/admin/home")["blocks"]["chirp.pins"]["*"]["data"] == {"website": "", "cardbound": "cardbound:updates:ui-pin", "blog": "", "music": "", "stories": ""}
    pin_c.click(); expect(pin_c).to_have_attribute("aria-pressed", "false")
    pg.locator('.win.focus [data-f=""]').click(); pin_a.click(); expect(pin_a).to_have_attribute("aria-pressed", "true")
    for i in pinned_rows:
        assert remove(f"/api/admin/changelog/{i}")["deleted"] == 1
    viewer.goto(f"https://{H}/chirp", wait_until="load"); expect(viewer.locator(".ch-row.is-pinned")).to_have_count(0)
    version = API("GET", "/api/admin/home")["blocks"]["chirp.pins"]["*"]["version"]
    API("PATCH", "/api/admin/home/chirp.pins", {"lang": "*", "version": version, "data": {"website": "", "cardbound": ""}})
    viewer_ctx.unroute_all(behavior="ignoreErrors"); viewer_ctx.close()
    print("PASS 1280 news: pin, replace and take down one entry per Chirp profile; a deleted entry shows no pin")
    for sec, sid in seeded:
        assert remove(f"/api/admin/{sec}/{sid}")["deleted"] == 1

    # Startseite & Über mich: today's texts as the starting point; guestbook moderation hide/unhide
    pg.goto(f"https://{H}/admin/home", wait_until="load"); pg.locator('.win.focus [name="name"]').wait_for(timeout=10000); pg.wait_for_timeout(800)
    assert pg.locator('.win.focus [name="name"]').input_value() == "Nils" and pg.locator(".win.focus [data-fi]").count() == 4
    pg.locator('.win.focus [data-lt="en"]').click(); pg.wait_for_timeout(200)
    assert "Builds" == pg.locator(".win.focus [data-fk]").first.input_value(), "EN tab shows the EN facts"
    shot(pg, "admin-1280-edit-home.png")
    pg.goto(f"https://{H}/admin/guestbook", wait_until="load"); pg.locator('.win.focus [data-gf="all"]').wait_for(timeout=10000)
    pg.locator('.win.focus [data-gf="all"]').click(); pg.wait_for_timeout(500)
    n = pg.locator(".win.focus .admin-msg").count()
    if n:
        pg.locator('.win.focus .admin-msg [data-gh="hide"]').first.click(); pg.wait_for_timeout(600)
        assert pg.locator(".win.focus .admin-msg.hid").count() == 1, "hidden entry is dimmed"
        shot(pg, "admin-1280-guestbook.png")
        pg.locator('.win.focus .admin-msg [data-gh="unhide"]').first.click(); pg.wait_for_timeout(600)
        assert pg.locator(".win.focus .admin-msg.hid").count() == 0
    # Texte & Kapitel (PR C): a series, a chapter written as a draft (autosave), published -> the public chapter window,
    # withdrawn -> gone, then both deleted again
    pg.goto(f"https://{H}/admin/writing", wait_until="load"); pg.locator(".win.focus [data-newseries]").wait_for(timeout=10000)
    shot(pg, "admin-1280-writing-empty.png")
    pg.locator(".win.focus [data-newseries]").click(); pg.locator('.win.focus [name="title"]').wait_for(timeout=10000)
    pg.locator('.win.focus [name="title"]').fill("UI Sommerfunken")
    assert pg.locator('.win.focus [name="slug"]').input_value() == "ui-sommerfunken", "address follows the title while new"
    pg.locator(".win.focus [data-primary]").click(); pg.wait_for_timeout(700)
    assert "/admin/series/" in pg.url, ("series created", pg.url)
    ser_id = pg.url.rsplit("/", 1)[1]
    # Texts are written in the one Editor window (blog posts, short texts and chapters share it). The address
    # /admin/writing/new hands over to it; a chapter is a private draft at once and autosaves.
    pg.goto(f"https://{H}/admin/writing/new", wait_until="load")
    ed = pg.locator('.win[aria-label="Editor"]'); ed.locator("[data-new-kind=story]").wait_for(timeout=10000)
    ed.locator("[data-new-kind=story]").click(); ed.locator('[name="title"]').wait_for(state="visible", timeout=10000); pg.wait_for_timeout(300)
    assert "/blog/admin/writing/" in pg.url and not pg.url.endswith("/new"), ("chapter draft created at once", pg.url)
    wid = pg.url.rsplit("/", 1)[1]
    assert ed.locator("[data-only=writing][data-kind]").is_visible() or ed.locator('[data-edv="meta"]').is_visible(), "kind lives in the details"
    ed.locator("select[name=series]").select_option(value=ser_id)
    expect(ed.locator('select[name=series] option:checked')).to_contain_text("UI Sommerfunken")
    ed.locator('[name="chapter"]').fill("1"); ed.locator('[name="title"]').fill("Der erste Tag")
    assert ed.locator('[name="slug"]').input_value() == "der-erste-tag", "address follows the title of a new draft"
    ed.locator('[name="body"]').fill("Es war **heiß**. Ein Test-Kapitel.")
    pg.wait_for_function("() => /Automatisch gespeichert/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=10000)
    pg.goto(f"https://{H}/writing/ui-sommerfunken/1", wait_until="load"); pg.wait_for_timeout(300)
    assert "Es war" not in pg.locator(".win.focus").inner_text(), "a draft is not public"
    pg.goto(f"https://{H}/blog/admin/writing/{wid}", wait_until="load"); ed = pg.locator('.win[aria-label="Editor"]'); ed.locator('[name="title"]').wait_for(state="visible", timeout=10000); pg.wait_for_timeout(500)
    shot(pg, "admin-1280-edit-chapter.png")
    ed.locator(".edtop [data-publish]").click(); pg.wait_for_timeout(800)
    assert ed.locator("[data-pill]").first.inner_text().strip() == "Veröffentlicht" and "Veröffentlicht" in pg.locator(".toast").inner_text()
    # a live text is public on save: typing stays local until Speichern / Strg+S, then it is stored
    ed.locator('[name="body"]').fill("Es war **heiß**. Ein überarbeitetes Test-Kapitel.")
    pg.wait_for_function("() => /Strg\\+S/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=5000)
    pg.wait_for_timeout(2200)
    assert API("GET", f"/api/admin/writing/{wid}")["item"]["body_de"] == "Es war **heiß**. Ein Test-Kapitel.", "a live text is not autosaved"
    ed.locator('[name="body"]').press("Control+s")
    pg.wait_for_function("() => /Gespeichert/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=10000)
    assert "überarbeitetes" in API("GET", f"/api/admin/writing/{wid}")["item"]["body_de"]
    pg.goto(f"https://{H}/writing/ui-sommerfunken/1", wait_until="load"); pg.wait_for_timeout(300)
    txt = pg.locator(".win.focus").inner_text()
    assert "Der erste Tag" in txt and "heiß" in txt, "published chapter in its window"
    pg.goto(f"https://{H}/admin/writing", wait_until="load"); pg.locator(".win.focus .admin-row").first.wait_for(timeout=10000); pg.wait_for_timeout(300)
    shot(pg, "admin-1280-writing-list.png")
    # Design QA #141 (day, desktop): "DE"/"EN" markers and the ADMIN title-bar tag >= 4.5:1
    CR = r"""(sel) => { const L = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
      const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const a = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); if (c.startsWith('rgb(') || (a[3] || 0) > 0.5) return c; } return 'rgb(255,255,255)'; };
      return [...document.querySelectorAll(sel)].filter((p) => p.offsetParent).map((p) => { const a = L(getComputedStyle(p).color), b = L(bg(p)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }); }"""
    crs = pg.evaluate(CR, ".win.focus .admin-lang i.ok") + pg.evaluate(CR, ".win.focus .ad-tag-adm")
    assert crs and min(crs) >= 4.5, ("DE marker / ADMIN tag contrast", crs)
    # a taken chapter number reads as German, with the number
    pg.goto(f"https://{H}/blog/admin", wait_until="load"); ed = pg.locator('.win[aria-label="Editor"]'); ed.locator("[data-new-kind=story]").wait_for(timeout=10000)
    ed.locator("[data-new-kind=story]").click(); ed.locator('[name="title"]').wait_for(state="visible", timeout=10000); pg.wait_for_timeout(300)
    wid2 = pg.url.rsplit("/", 1)[1]
    ed.locator("select[name=series]").select_option(value=ser_id)
    ed.locator('[name="chapter"]').fill("1"); ed.locator('[name="title"]').fill("Noch ein erster Tag")
    pg.wait_for_function("() => /gibt es in dieser Serie schon/.test(document.querySelector('.win.focus [data-as]').textContent)", timeout=8000)
    err = ed.locator("[data-as]").inner_text()
    assert err == "Kapitel 1 gibt es in dieser Serie schon.", ("taken chapter message", err)
    assert remove(f"/api/admin/writing/{wid2}")["deleted"] == 1
    # a series with chapters: the delete sheet says so and its confirm button is off
    pg.goto(f"https://{H}/admin/series/{ser_id}", wait_until="load"); pg.locator(".win.focus [data-del]").wait_for(timeout=10000); pg.wait_for_timeout(300)
    pg.locator(".win.focus [data-del]").click(); pg.locator(".ask [data-yes]").wait_for(timeout=4000)
    assert "Die Serie hat noch 1 Kapitel – erst die Kapitel löschen." in pg.locator(".ask").inner_text() and pg.locator(".ask [data-yes]").is_disabled(), "series delete sheet: chapter count, confirm off"
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.goto(f"https://{H}/blog/admin/writing/{wid}", wait_until="load"); ed = pg.locator('.win[aria-label="Editor"]'); ed.locator('[data-status=draft]').wait_for(state="visible", timeout=10000); pg.wait_for_timeout(300)
    assert ed.locator("[data-status=withdrawn]").is_hidden() and ed.locator("[data-plink]").first.is_hidden(), "a text has no post-only actions"
    ed.locator('[data-status=draft]').click(); pg.wait_for_timeout(900)
    pg.goto(f"https://{H}/writing/ui-sommerfunken/1", wait_until="load"); pg.wait_for_timeout(300)
    assert "Es war" not in pg.locator(".win.focus").inner_text(), "withdrawn: offline again"
    sdel = remove(f"/api/admin/series/{ser_id}")
    assert sdel.get("error") == "not_empty", "a series with chapters stays"
    pg.goto(f"https://{H}/admin/writing", wait_until="load")
    for key in (f"writing/{wid}", f"series/{ser_id}"):
        remove_button = pg.locator(f'[data-remove-item="{key}"]')
        remove_button.click()
        pg.locator(".ask [data-yes]").click()
        expect(remove_button).to_have_count(0)
        assert API("GET", "/api/admin/" + key)["error"] == "not_found"
    print("PASS 1280 Texte: series (address from title), chapter draft autosave (not public), publish -> chapter window, withdraw, delete")
    # Edit on About opens the Verwaltung at the texts; desktop icon and Start are separate entry points.
    pg.goto(f"https://{H}/about", wait_until="load")
    pg.locator(".win.focus .wm").get_by_role("menuitem", name="Bearbeiten", exact=True).click()
    assert pg.locator(".dicon.adm").count() == 1 and pg.locator("#startm .adm-sm").count() == 1
    shot(pg, "admin-1280-edit-menu.png")
    pg.locator(".win.focus .wm").get_by_role("menuitem", name="Seite bearbeiten …", exact=True).click()
    pg.locator('.win.focus [name="name"]').wait_for(timeout=10000)
    assert "/admin/home" in pg.url
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print(f"PASS 1280 Startseite form (DE/EN), guestbook hide/unhide ({n} entries), About Edit menu, icon + start menu")

    # ---- phones, admin: no horizontal scroll, quick sheet row, the main views ----
    WIDE = """() => { const W = innerWidth, out = []; for (const e of document.querySelectorAll('.win.focus .admin-main *')) { const r = e.getBoundingClientRect(); if (!r.width || r.right <= W + 0.5) continue;
      let sc = false; for (let a = e.parentElement; a && !a.classList.contains('admin-main'); a = a.parentElement) { const ox = getComputedStyle(a).overflowX; if ((ox === 'auto' || ox === 'scroll') && !a.classList.contains('admin-scroll')) { sc = true; break; } }
      if (!sc) out.push((e.className || e.tagName) + ' ' + Math.round(r.right)); } return out.slice(0, 5); }"""
    PILLS = r"""() => { const L = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
      const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const a = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); if (c.startsWith('rgb(') || (a[3] || 0) > 0.5) return c; } return 'rgb(255,255,255)'; };
      return [...document.querySelectorAll('.win.focus .admin-pill')].filter((p) => p.offsetParent).map((p) => { const a = L(getComputedStyle(p).color), b = L(bg(p)); return [p.textContent, ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2)]; }).filter((x) => +x[1] < 4.5); }"""
    c = ctx_for(br, 1280, ADMIN); pg = c.new_page()
    pg.goto(f"https://{H}/admin", wait_until="load"); pg.locator(".win.focus .admin-tiles").wait_for(timeout=10000)
    seedP = API("POST", "/api/admin/projects", {"title_de": "Phone-Projekt", "status": "live", "progress": 7, "href": "/about", "icon": "portfolio"})["item"]["id"]
    seedN = API("POST", "/api/admin/changelog", {"day": "2026-11-02", "area": "blog", "title_de": "Phone-Neuigkeit", "status": "live"})["item"]["id"]
    c.unroute_all(behavior="ignoreErrors"); c.close()
    for width, night in ((375, False), (375, True), (390, False), (430, False)):
        c = ctx_for(br, width, ADMIN, night); pg = c.new_page(); pg.on("pageerror", on_err)
        tag = f"{width}-{'night' if night else 'day'}"
        for path, sel, name in (("/admin", ".admin-tiles", "overview"), ("/admin/home", '[name="name"]', "edit-home"), ("/admin/projects", ".admin-h", "projects"), (f"/admin/projects/{seedP}", '[name="title"]', "edit-project"), ("/admin/changelog", ".admin-h", "news"), (f"/admin/changelog/{seedN}", '[name="title"]', "edit-news"), ("/admin/guestbook", "[data-gf]", "guestbook"), ("/admin/writing", "[data-newseries]", "writing"), ("/blog/admin", "[data-new-kind]", "editor-list")):
            pg.goto(f"https://{H}{path}", wait_until="load"); pg.locator(f".win.focus {sel}").first.wait_for(timeout=10000); pg.wait_for_timeout(500)
            assert pg.evaluate("document.documentElement.scrollWidth") <= width, (tag, path, "horizontal scroll")
            wide = pg.evaluate(WIDE); assert not wide, (tag, path, "wider than the window", wide)
            if not night:
                low = pg.evaluate(PILLS); assert not low, (tag, path, "pill contrast", low)
            shot(pg, f"admin-{tag}-{name}.png")
        if not night:
            pg.goto(f"https://{H}/about", wait_until="load"); pg.wait_for_timeout(500)
            pg.locator(".win.focus .wt .wb.more").click(); pg.locator(".shx.wms").wait_for()   # phones: the ⋯ sheet holds Edit
            assert pg.locator(".shx.wms").get_by_role("button", name="Seite bearbeiten …", exact=True).is_visible()
            pg.keyboard.press("Escape"); pg.locator(".shx.wms").wait_for(state="detached")
            pg.locator("[data-quick]").click(); pg.locator(".shx.qs").wait_for(); pg.wait_for_timeout(300)
            assert pg.locator(".shx.qs .rows li").first.get_attribute("class") == "adm-q", "quick sheet: Verwaltung first"
            shot(pg, f"admin-{tag}-quick-sheet.png")
        c.unroute_all(behavior="ignoreErrors"); c.close()
    c = ctx_for(br, 1280, ADMIN); pg = c.new_page()
    pg.goto(f"https://{H}/admin", wait_until="load"); pg.locator(".win.focus .admin-tiles").wait_for(timeout=10000)
    assert remove(f"/api/admin/projects/{seedP}")["deleted"] == 1
    assert remove(f"/api/admin/changelog/{seedN}")["deleted"] == 1
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS 375/390/430 admin: every view incl. project + news edit inside the window (no element wider), day pills >= 4.5:1; Edit menu and quick-sheet row")

    # ---- anyone else: no window, no entry points, no admin CSS ----
    c = ctx_for(br, 1280, OTHER); pg = c.new_page(); pg.on("pageerror", on_err)
    pg.goto(f"https://{H}/admin", wait_until="load"); pg.locator(".win.focus .nf").wait_for(timeout=10000)
    pg.goto(f"https://{H}/about", wait_until="load"); pg.wait_for_timeout(500)
    assert pg.locator(".wb.ed, .dicon.adm, #startm .adm-sm, #adm-q, link[href*='nwebos-admin.css']").count() == 0, "no admin markup for a non-admin"
    c.unroute_all(behavior="ignoreErrors"); c.close()
    print("PASS non-admin: /admin is the 404 window; no ✎, icon, start-menu entry, quick-sheet row or admin CSS")
    assert not errs, errs
    br.close()

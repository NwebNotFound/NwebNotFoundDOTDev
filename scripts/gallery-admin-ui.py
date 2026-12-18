#!/usr/bin/env python3
"""Gallery administration (T-99 part 2) in a browser against local Wrangler/D1 (scripts/e2e.mjs, owner cookie).
Args: BASE OWNER_COOKIE. Screenshots go to GALLERY_SHOTS or E2E_SCREENS_DIR when set.
Covers: the Verwaltung section, picking files (pixel PNG, photo JPEG with EXIF GPS, animated GIF), the in-browser
shrink with before/after sizes, upload as drafts (no GPS stored), editing DE/EN, publishing with a Chirp note, the
public page, keyboard ordering (Alt+arrow) and the arrow buttons, Esc back, a new folder, trash, restore, delete for
good, and a 390 px phone in English at night without sideways scrolling. Every row it makes is deleted at the end."""
import os
import struct
import sys
import tempfile
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

BASE, COOKIE = sys.argv[1], sys.argv[2]
HOST = "nwebnotfound.dev"
SITE = f"https://{HOST}"
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SHOTS = os.environ.get("GALLERY_SHOTS") or os.environ.get("E2E_SCREENS_DIR")
failures = []


def check(cond, msg):
    print(("  ✓ " if cond else "  ✗ ") + msg)
    if not cond:
        failures.append(msg)


def files():
    """A pixel PNG, a JPEG with an EXIF GPS block and a two-frame GIF, in a temp folder."""
    d = tempfile.mkdtemp(prefix="gallery-admin-")
    with open(os.path.join(ROOT, "public/design/desktop/day.png"), "rb") as f:
        open(os.path.join(d, "e2e_pixel-haus.png"), "wb").write(f.read())
    with open(os.path.join(ROOT, "public/design/share/home-de.jpg"), "rb") as f:
        jpg = f.read()
    exif = b"Exif\0\0" + b"GPSLatitude 52.52 GPSLongitude 13.40 SecretCamera"
    app1 = b"\xff\xe1" + struct.pack(">H", len(exif) + 2) + exif
    open(os.path.join(d, "e2e-foto mit gps.jpg"), "wb").write(jpg[:2] + app1 + jpg[2:])
    frame = b"\x21\xf9\x04\x00\x0a\x00\x00\x00" + b"\x2c\x00\x00\x00\x00\x01\x00\x01\x00\x00" + b"\x02\x02\x44\x01\x00"
    gif = (b"GIF89a\x01\x00\x01\x00\x80\x00\x00" + b"\xff\x00\x00\x00\x00\xff"
           + b"\x21\xff\x0bNETSCAPE2.0\x03\x01\x00\x00\x00" + frame + frame + b"\x3b")
    open(os.path.join(d, "e2e-blink.gif"), "wb").write(gif)
    return [os.path.join(d, n) for n in ("e2e_pixel-haus.png", "e2e-foto mit gps.jpg", "e2e-blink.gif")]


def context(browser, width, lang="de", night=False, dpr=None):
    phone = width < 700
    extra = {"device_scale_factor": dpr} if dpr else {}
    ctx = browser.new_context(viewport={"width": width, "height": 844 if phone else 820}, has_touch=phone, is_mobile=phone, **extra,
                              reduced_motion="reduce", locale="en-GB" if lang == "en" else "de-DE")
    n, v = COOKIE.split("=", 1)
    ctx.add_cookies([{"name": n, "value": unquote(v), "domain": HOST, "path": "/", "secure": True, "httpOnly": True},
                     {"name": "nnf_lang", "value": lang, "domain": HOST, "path": "/", "secure": True}])
    ctx.add_init_script("try{localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','me');localStorage.setItem('summer-theme','%s')}catch(e){}"
                        % ("summer-night" if night else "summer-day"))

    def proxy(route):
        url = urlsplit(route.request.url)
        if url.hostname == "cdn.discordapp.com":
            return route.fulfill(status=204)
        if url.hostname != HOST:
            return route.abort()
        headers = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":")}
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        path = url.path + ("?" + url.query if url.query else "")
        route.fulfill(response=route.fetch(url=BASE + path, headers=headers, max_redirects=0))

    ctx.route("**/*", proxy)
    return ctx, ctx.new_page()


def shot(pg, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOTS, f"gallery-admin-{name}.png"))


def api(pg, method="GET", path="", body=None):
    return pg.evaluate("""async ([m, p, b]) => { const r = await fetch('/api/admin/gallery' + p, { method: m, headers: b ? { 'content-type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined });
        return { s: r.status, j: await r.json().catch(() => null) }; }""", [method, path, body])


def ready(pg):
    pg.wait_for_selector("[data-gallery-admin] .ga-store", timeout=20000)


def no_sideways(pg):
    return pg.evaluate("() => { const s = document.querySelector('.gallery-admin'); return !!s && s.scrollWidth <= s.clientWidth + 1; }")


def run(p):
    browser = p.chromium.launch()
    made = []
    try:
        ctx, pg = context(browser, 1280)
        pg.goto(f"{SITE}/admin/gallery")
        ready(pg)
        check(pg.locator(".admin-nav a[aria-current] >> text=Galerie").count() == 1, "Verwaltung: Galerie section is in the nav and current")
        check("von 200 MB belegt" in pg.inner_text(".ga-store"), "storage use and budget shown in German")
        pg.click('[data-ga-folder="personal"]')
        # What the previous pipeline made of the photo (canvas WebP q0.82 at <= 1600 px + a 400 px WebP thumbnail), to compare.
        old = pg.evaluate("""async () => { const b = await (await fetch('/design/share/home-de.jpg')).blob(), bmp = await createImageBitmap(b);
            const enc = async (w, h, q) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h);
              return (await new Promise((ok) => c.toBlob(ok, 'image/webp', q))).size; };
            const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), t = 400 / Math.max(bmp.width, bmp.height);
            return { display: await enc(Math.round(bmp.width * s), Math.round(bmp.height * s), 0.82), thumb: await enc(Math.round(bmp.width * t), Math.round(bmp.height * t), 0.8) }; }""")
        pg.set_input_files("[data-ga-pick]", files())
        pg.wait_for_function("() => document.querySelectorAll('.ga-q.ready, .ga-q.error').length === 3", timeout=240000)
        q = pg.inner_text("[data-ga-queue]")
        check(pg.locator(".ga-q.ready").count() == 3, "three files shrunk in the browser: " + q.replace("\n", " | ")[:400])
        check("Pixel-Art" in q and "Animation" in q and "Bild" in q, "kinds detected: pixel art, picture, animation")
        check("→" in q and "512 × 288" in q, "before → after sizes and the native pixel size")
        how = pg.inner_text('.ga-q[data-q="1"] [data-q-how]') if pg.locator('.ga-q[data-q="1"] [data-q-how]').count() else ""
        check(("AVIF q" in how or "WebP q" in how) and "SSIM" in how, "photo: the WebAssembly encoder chose a format and quality by SSIM: " + how)
        check("verlustfrei" in pg.inner_text('.ga-q[data-q="0"]') or "oxipng" in pg.inner_text('.ga-q[data-q="0"]'), "pixel art: lossless, smallest of PNG/WebP")
        check("Handy 960 × 504" in pg.inner_text('.ga-q[data-q="1"]'), "photo: a 960 px phone copy")
        check(pg.input_value('.ga-q[data-q="1"] [data-q-title]') == "E2e foto mit gps", "title suggested from the file name")
        shot(pg, "1280-de-queue")
        if SHOTS:
            pg.locator("[data-ga-queue]").screenshot(path=os.path.join(SHOTS, "gallery-admin-1280-de-queue-sizes.png"))
        pg.fill('.ga-q[data-q="0"] [data-q-title]', "E2E Pixelhaus")
        pg.click('[data-ga="upload"]')
        pg.wait_for_selector(".ga-row", timeout=30000)
        pg.wait_for_function("() => document.querySelectorAll('.ga-row').length >= 3")
        data = api(pg)["j"]
        mine = [i for i in data["items"] if i["collection"] == "personal" and i["slug"].startswith("e2e")]
        made = [i["id"] for i in mine]
        by = {i["slug"]: i for i in mine}
        check(len(mine) == 3 and all(i["status"] == "draft" for i in mine), "uploads are drafts: " + ", ".join(by))
        photo = by.get("e2e-foto-mit-gps", {})
        check(photo.get("kind") == "illustration" and photo.get("width", 0) <= 1600 and photo.get("source_bytes", 0) > photo.get("display_bytes", 0) > 0, "photo became a web copy (smaller than the file)")
        check(by.get("e2e-pixelhaus", {}).get("kind") == "pixel" and by["e2e-pixelhaus"]["width"] == 512, "pixel art kept at native size")
        px = by.get("e2e-pixelhaus", {})
        px_total = sum(px.get(k) or 0 for k in ("display_bytes", "thumb_bytes", "medium_bytes", "fallback_bytes"))
        check(0 < px.get("display_bytes", 0) < 13751 and px_total <= 13751 and px.get("thumb_bytes") == 0,
              f"pixel art: smaller than the 13,751-byte file and its own thumbnail (stored {px_total} bytes, was 13,751 → 26 KB)")
        enc = __import__("json").loads(photo.get("encoding") or "{}")
        d = enc.get("d", {})
        check(d.get("f") in ("avif", "webp") and (d.get("ssim") or 0) >= 0.985, f"photo: display copy {d} reaches SSIM >= 0.985")
        check(0 < photo.get("display_bytes", 0) < old["display"], f"photo: display copy smaller than before ({photo.get('display_bytes')} < {old['display']} bytes, canvas WebP q0.82)")
        check(photo.get("medium_key") and photo.get("medium_bytes", 0) > 0, "photo: medium copy stored")
        check(d.get("f") != "avif" or (photo.get("fallback_key") and enc.get("f", {}).get("f") == "webp"), "photo: an AVIF copy comes with a WebP copy for older browsers")
        check(enc.get("t", {}).get("f") == "webp" and 0 < photo.get("thumb_bytes", 0) <= old["thumb"], f"photo: the thumbnail is WebP (every browser, no 960 px fallback in the grid), {photo.get('thumb_bytes')} <= {old['thumb']} bytes")
        ctype = pg.evaluate("async (k) => (await fetch('/api/admin/gallery/img/' + k)).headers.get('content-type')", photo.get("display_key", "0" * 64))
        check(ctype == "image/" + d.get("f", "?"), "the stored display copy is served as " + str(ctype))
        # the photo in public: AVIF in a <picture>, WebP for older browsers and link previews, 960 px on a phone
        r = api(pg, "PATCH", f"/artworks/{photo['id']}", {"updated_at": photo["updated_at"], "status": "published"})
        check(r["s"] == 200, "photo published for the public check")
        page = pg.request.get(f"{BASE}/gallery/personal/e2e-foto-mit-gps", headers={"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST}).text()
        if d.get("f") == "avif":
            check('<source type="image/avif" srcset="/api/gallery/img/' + photo["medium_key"] + ' 960w' in page, "public page: AVIF source with the phone copy")
            check(f'og:image" content="https://nwebnotfound.dev/api/gallery/img/{photo["fallback_key"]}"' in page, "og:image is the WebP copy (link previews cannot read AVIF)")
        pg.goto(f"{SITE}/gallery/personal/e2e-foto-mit-gps")
        pg.wait_for_function("() => { const i = document.querySelector('.gv-img'); return i && i.complete && i.naturalWidth > 0; }", timeout=15000)
        cur = pg.evaluate("() => document.querySelector('.gv-img').currentSrc")
        check(cur.endswith(photo["medium_key"]) or cur.endswith(photo["display_key"]), "desktop 1280: a copy is loaded")
        # The stage of a 1280 px window is under 960 px wide: a 1× screen needs only the 960 px copy, a 2× one the display copy.
        ctx_h, ph = context(browser, 1280, dpr=2)
        ph.goto(f"{SITE}/gallery/personal/e2e-foto-mit-gps")
        ph.wait_for_function("() => { const i = document.querySelector('.gv-img'); return i && i.complete && i.naturalWidth > 0 && document.querySelector('.gv-stage.gv-js'); }", timeout=15000)
        ph.wait_for_timeout(300)
        cur2 = ph.evaluate("() => document.querySelector('.gv-img').currentSrc")
        check(cur2.endswith(photo["display_key"]), "desktop 1280 on a 2× screen: the 1200 px display copy is loaded")
        ctx_h.close()
        ctx_p, pp = context(browser, 390, dpr=3)
        pp.goto(f"{SITE}/gallery/personal/e2e-foto-mit-gps")
        pp.wait_for_function("() => { const i = document.querySelector('.gv-img'); return i && i.complete && i.naturalWidth > 0; }", timeout=15000)
        cur = pp.evaluate("() => [document.querySelector('.gv-img').currentSrc, document.querySelector('.gv-img').naturalWidth]")
        check(cur[0].endswith(photo["medium_key"]), f"phone 390 (3× screen): the 960 px copy is loaded {cur[0][-12:]} (medium {photo['medium_key'][-12:]}, display {photo['display_key'][-12:]})")
        if SHOTS:
            pp.screenshot(path=os.path.join(SHOTS, "gallery-390-de-photo-medium.png"))
        ctx_p.close()
        r = api(pg, "PATCH", f"/artworks/{photo['id']}", {"updated_at": r["j"]["item"]["updated_at"], "status": "draft"})
        check(r["s"] == 200, "photo back to draft")
        pg.goto(f"{SITE}/admin/gallery")
        ready(pg)
        pg.click('[data-ga-folder="personal"]')
        print(f"  sizes: pixel {13751} -> {px_total} B ({px.get('encoding')}); photo {photo.get('source_bytes')} -> display {photo.get('display_bytes')} + medium {photo.get('medium_bytes')} + thumb {photo.get('thumb_bytes')} + fallback {photo.get('fallback_bytes')} B ({photo.get('encoding')}); before: display {old['display']} + thumb {old['thumb']} B")
        check(by.get("e2e-blink", {}).get("kind") == "animated", "animated GIF kept animated")
        clean = pg.evaluate("""async (k) => { const b = new Uint8Array(await (await fetch('/api/admin/gallery/img/' + k)).arrayBuffer()); const t = new TextDecoder('latin1').decode(b); return !/GPS|SecretCamera|Exif/.test(t) && b.length > 0; }""", photo.get("display_key", "0" * 64))
        check(clean, "no EXIF/GPS in the stored picture")
        shot(pg, "1280-de-list")
        # keyboard order: Alt+ArrowDown on the first row
        first = pg.locator(".ga-row").first.get_attribute("data-id")
        pg.locator(".ga-row [data-ga-edit]").first.focus()
        pg.keyboard.press("Alt+ArrowDown")
        pg.wait_for_function("() => /Reihenfolge gespeichert/.test(document.querySelector('.ga-note')?.textContent || '')", timeout=10000)
        order = [i["id"] for i in sorted([i for i in api(pg)["j"]["items"] if i["collection"] == "personal" and i["deleted_at"] is None], key=lambda i: i["sort"])]
        check(order[1] == int(first), "Alt+ArrowDown moved the row and saved the order")
        check(pg.evaluate("() => document.activeElement?.closest('.ga-row')?.dataset.id") == first, "focus stays on the moved row")
        pg.locator(f'.ga-row[data-id="{first}"] [data-mv="-1"]').click()
        pg.wait_for_function(f"() => document.querySelector('.ga-row').dataset.id === '{first}'")
        # edit + publish with a Chirp note
        pg.click(f'[data-ga-edit="{by["e2e-pixelhaus"]["id"]}"]')
        pg.wait_for_selector("[data-ga-form]")
        pg.fill('[name="title_en"]', "E2E pixel house")
        pg.fill('[name="desc_de"]', "Ein Haus am See, als Test.")
        pg.check('input[name="status"][value="published"]', force=True)
        pg.check('[name="wallpaper_ok"]')
        pg.check('[name="announce"]')
        shot(pg, "1280-de-edit")
        pg.keyboard.press("Control+s")
        pg.wait_for_selector(".ga-path .admin-pill.live", timeout=10000)
        check(pg.locator('a[data-ga-open][href="/gallery/personal/e2e-pixelhaus"]').count() == 1, "published: link to the public page")
        pub = pg.request.get(f"{BASE}/gallery/personal/e2e-pixelhaus", headers={"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        check(pub.status == 200 and "E2E Pixelhaus" in pub.text(), "the public page shows it")
        chirp = pg.request.get(f"{BASE}/chirp", headers={"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        check("Neu in der Galerie: E2E Pixelhaus" in chirp.text(), "announced in Chirp")
        draft = pg.request.get(f"{BASE}/gallery/personal/e2e-blink", headers={"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        check(draft.status == 404, "the other uploads stay private")
        # a public picture cannot go to the trash; scheduled shows a time field
        check(pg.locator('[data-ga="trash"]').is_disabled(), "trash is off while the picture is public")
        pg.check('input[name="status"][value="scheduled"]', force=True)
        check(pg.locator("[data-ga-when]").is_visible() and pg.input_value('[name="publish_at"]') != "", "scheduled: a date and time field, prefilled")
        pg.check('input[name="status"][value="withdrawn"]', force=True)
        pg.click("[data-ga-save]")
        pg.wait_for_selector(".ga-path .admin-pill.off", timeout=10000)
        chirp = pg.request.get(f"{BASE}/chirp", headers={"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        check("E2E Pixelhaus" not in chirp.text(), "withdrawn: the note left Chirp")
        pg.click('[data-ga="trash"]')
        pg.wait_for_selector('[data-ga-folder="trash"][aria-pressed="true"]', timeout=10000)
        check(pg.locator(".ga-row").count() == 1, "the picture is in the trash")
        pg.click(".ga-row [data-ga-edit]")
        pg.wait_for_selector('[data-ga="restore"]')
        check(pg.locator('[data-ga-form] [name="title_de"]').is_disabled(), "a trashed picture cannot be edited")
        pg.click('[data-ga="restore"]')
        pg.wait_for_selector('[data-ga-folder="personal"][aria-pressed="true"]', timeout=10000)
        # Esc from the editor goes back to the list
        pg.click(f'[data-ga-edit="{by["e2e-blink"]["id"]}"]')
        pg.wait_for_selector("[data-ga-form]")
        pg.keyboard.press("Escape")
        pg.wait_for_selector(".ga-list", timeout=5000)
        check(pg.locator("#wins .win#w-admin, #wins .win").count() >= 1 and pg.locator("[data-ga-form]").count() == 0, "Esc goes back to the list, the window stays")
        # new folder
        pg.click('[data-ga="new-folder"]')
        pg.fill('[name="title_de"]', "E2E Skizzen")
        pg.fill('[name="title_en"]', "E2E sketches")
        check(pg.input_value('[name="slug"]') == "e2e-skizzen", "the folder address follows the name")
        pg.click('[data-ga-folder-form] button[type="submit"]')
        pg.wait_for_selector('[data-ga-folder="e2e-skizzen"][aria-pressed="true"]', timeout=10000)
        check(pg.locator('[data-ga="rename-folder"]').count() == 1, "a new folder can be renamed")
        # delete for good (after the trash), with the confirmation sheet
        tid = by["e2e-blink"]["id"]
        it = api(pg, "GET", f"/artworks/{tid}")["j"]["item"]
        pg.click('[data-ga-folder="personal"]')
        pg.click(f'[data-ga-edit="{tid}"]')
        pg.click('[data-ga="trash"]')
        pg.wait_for_selector('[data-ga-folder="trash"][aria-pressed="true"]', timeout=10000)
        pg.click(f'[data-ga-edit="{tid}"]')
        pg.click('[data-ga="destroy"]')
        pg.wait_for_selector(".shx.ask [data-yes]", timeout=5000)
        shot(pg, "1280-de-confirm")
        pg.click(".shx.ask [data-yes]")
        pg.wait_for_function(f"() => !document.querySelector('[data-ga-edit=\"{tid}\"]') && !!document.querySelector('.ga-list, .admin-empty')", timeout=10000)
        check(api(pg, "GET", f"/artworks/{tid}")["s"] == 404, "deleted for good: " + it["slug"])
        ctx.close()

        # phone, English, night
        ctx, pg = context(browser, 390, "en", night=True)
        pg.goto(f"{SITE}/en/admin/gallery")
        ready(pg)
        pg.click('[data-ga-folder="personal"]')
        check("of 200 MB used" in pg.inner_text(".ga-store") and pg.locator(".ga-row").count() >= 1, "phone: English storage line and the list")
        check(no_sideways(pg), "phone: no sideways scrolling in the list")
        small = pg.evaluate("() => [...document.querySelectorAll('.gallery-admin button, .gallery-admin .xpbtn')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 40).map(b => b.textContent.trim() || b.getAttribute('aria-label')).slice(0, 5)")
        check(not small, "phone: buttons are big enough to tap " + str(small))
        shot(pg, "390-en-night-list")
        pg.locator(".ga-row [data-ga-edit]").first.click()
        pg.wait_for_selector("[data-ga-form]")
        check(no_sideways(pg), "phone: no sideways scrolling in the editor")
        check("Allow as desktop wallpaper" in pg.inner_text("[data-ga-form]"), "phone: English editor")
        shot(pg, "390-en-night-edit")
        ctx.close()
    finally:
        # remove everything this script made (local D1 only)
        try:
            ctx, pg = context(browser, 1280)
            pg.goto(f"{SITE}/admin/gallery")
            ready(pg)
            for i in api(pg)["j"]["items"]:
                if i["slug"].startswith("e2e-") and i["collection"] in ("personal", "e2e-skizzen") and i["id"] in made:
                    if i["deleted_at"] is None:
                        api(pg, "PATCH", f"/artworks/{i['id']}", {"updated_at": i["updated_at"], "status": "draft"})
                        api(pg, "POST", f"/artworks/{i['id']}/trash", {})
                    api(pg, "DELETE", f"/artworks/{i['id']}", {"confirm": i["slug"]})
            api(pg, "PATCH", "/collections/e2e-skizzen", {"hidden": True})
            ctx.close()
        except Exception as e:  # cleanup must not hide the real result
            print("  (cleanup: %s)" % e)
        browser.close()


with sync_playwright() as p:
    run(p)
if failures:
    print(f"{len(failures)} gallery admin check(s) failed")
    sys.exit(1)
print("gallery admin ui ok")

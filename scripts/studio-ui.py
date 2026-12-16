#!/usr/bin/env python3
"""Exercise real local Studio uploads, owner-only project storage and public downloads."""
from contextlib import nullcontext
import io
import re
import os
import math
import struct
import sys
from tempfile import TemporaryDirectory
import uuid
import wave
import zipfile
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright, expect
from browser_routes import launch_browser
from studio_loopback import media_origin

BASE, OWNER, OTHER = sys.argv[1:4]
assert urlsplit(BASE).hostname == "127.0.0.1" and urlsplit(BASE).scheme == "http"
HOST = "nwebnotfound.dev"
ORIGIN = "https://" + HOST
SHOTS = os.environ.get("E2E_SCREENS_DIR")
KEY = uuid.uuid4().hex[:8]


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(Path(SHOTS) / (name + ".png")))


def context(browser, cookie="", width=1280):
    ctx = browser.new_context(viewport={"width": width, "height": 812}, has_touch=width < 700, is_mobile=width < 700)
    if browser.browser_type.name == "webkit":
        if cookie:
            name, value = cookie.split("=", 1)
            ctx.add_cookies([dict(name=name, value=unquote(value), url=ORIGIN + "/", httpOnly=True)])
        ctx.route(re.compile("^https?://(?!" + re.escape(urlsplit(ORIGIN).netloc) + "/)"), lambda r: r.abort())
        return ctx
    if cookie:
        name, value = cookie.split("=", 1)
        ctx.add_cookies([dict(name=name, value=unquote(value), domain=HOST, path="/", secure=True, httpOnly=True)])

    def route(r):
        u = urlsplit(r.request.url)
        if u.netloc != HOST:
            return r.abort()
        h = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":") and k not in ("if-none-match", "if-modified-since")}
        h["host"] = "mc.nwebnotfound.dev"
        h["x-nnf-test-host"] = HOST
        response = r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=h, max_redirects=0)
        if 300 <= response.status < 400:
            return r.fulfill(status=401)
        r.fulfill(response=response)
    ctx.route("**/*", route)
    return ctx


def audio(name, freq=440, duration=4):
    f = io.BytesIO()
    with wave.open(f, "wb") as w:
        w.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        w.writeframes(b"".join(struct.pack("<h", int(4000 * math.sin(i*freq*math.pi/8000))) for i in range(duration*16000)))
    return dict(name=name+".wav", mimeType="audio/wav", buffer=f.getvalue())


def status(page, path, method="GET"):
    return page.evaluate("async ([p,m])=>(await fetch(p,{method:m})).status", [path, method])


def download(page, url):
    with page.expect_response(lambda r: r.url.endswith(url) and r.status == 200) as response:
        size = page.evaluate("async p=>(await (await fetch(p)).arrayBuffer()).byteLength", url)
    data = response.value.body()
    assert len(data) == size
    return data


def close(ctx):
    ctx.unroute_all(behavior="ignoreErrors")
    ctx.close()


def run(browser):
    admin = context(browser, OWNER)
    guest = context(browser)
    member = context(browser, OTHER, 375)
    a, g, m = [c.new_page() for c in (admin, guest, member)]
    errors = []
    for page in [a, g, m]:
        page.set_default_timeout(10000)
        page.on("pageerror", lambda e: errors.append(str(e)))
    a.goto(ORIGIN + "/en/music")
    expect(a.locator(".win.focus .beatmaker [data-beat=play]")).to_be_visible()
    expect(a.locator(".win.focus [data-editgo]")).to_have_count(0)
    a.locator('.win.focus a[href="/en/admin/studio"]').click()
    g.goto(ORIGIN + "/en/music")
    assert m.goto(ORIGIN + "/en/admin/studio").status == 404
    assert status(m, "/api/admin/studio") == status(g, "/api/admin/studio") == 404
    assert status(g, "/api/studio", "POST") == 404
    tools = a.locator(".win.focus [data-studio-admin]")

    def hit(action):
        tools.locator('[data-sa="' + action + '"]').click()

    def main(file):
        tools.locator('input[name=main]').set_input_files(file)

    def upload():
        hit("upload")
        expect(tools.locator('[data-result]')).to_have_text("Saved privately.")

    def delete():
        hit("delete")
        hit("confirm")
        expect(tools.locator('[data-sa="track"]')).to_be_visible()

    expect(tools.locator('[data-sa="track"]')).to_be_visible()
    shot(a, "studio-admin")
    a.locator(".win.focus .admin-back").click()
    expect(a.locator(".win.focus .admin-tiles")).to_be_visible()
    for lang in ("de", "en"):
        expect(a.locator(f'.lang a[hreflang="{lang}"]')).to_have_attribute("href", "/" + lang + "/admin")
    a.locator('.win.focus [data-go="studio"]').click()
    expect(tools.locator('[data-sa="track"]')).to_be_visible()
    for lang in ("de", "en"):
        expect(a.locator(f'.lang a[hreflang="{lang}"]')).to_have_attribute("href", "/" + lang + "/admin/studio")
    hit("project")
    # A browser-created File from a buffer masks WebKit's disk-backed
    # slice offset bug. Use a real path and make the second chunk distinct.
    project = b"FLhd" + bytes(6 * 1024 * 1024 - 4) + b"last pattern" * 73
    with TemporaryDirectory() as temp:
        path = Path(temp, KEY + "-private.flp")
        path.write_bytes(project)
        main(str(path.resolve()))
        upload()
    assert tools.locator("[data-sa=publish]").count() == 0
    private = "/api/admin/studio/" + KEY + "-private/0"
    assert download(a, private + "?download") == project
    assert status(g, private) == status(g, private.replace("/admin", "")) == 404
    title = tools.locator("[name=title]")
    title.fill("Unsaved track notes")
    hit("delete")
    expect(tools.locator("[data-sa=cancel]")).to_be_focused()
    hit("cancel")
    expect(title).to_have_value("Unsaved track notes")
    expect(tools.locator("[data-sa=delete]")).to_be_focused()
    delete()
    assert status(a, private) == 404
    print("PASS Studio: multi-part project from disk, owner-only files and removal", flush=True)

    # A private stream can be timed without local blob playback. Use
    # MPEG-1 frames at 128 kb/s with silent granules, never a public file.
    hit("track")
    silent = (bytes([255,251,144,0]) + bytes(413)) * 64
    main(dict(name=KEY+"-stream.mp3", mimeType="audio/mpeg", buffer=silent))
    a.evaluate("""() => {
        window.oldObjectURL = URL.createObjectURL;
        URL.createObjectURL = () => { throw new Error("No local media preview"); };
    }""")
    try:
        upload()
    finally:
        a.evaluate("() => { URL.createObjectURL = window.oldObjectURL; delete window.oldObjectURL; }")
    expect(tools.locator("[name=download]")).to_be_hidden()
    assert download(a, "/api/admin/studio/"+KEY+"-stream/0?download") == silent
    assert status(g, "/api/studio/"+KEY+"-stream/0") == 404
    duration = a.evaluate("""async id => {
        const {items} = await (await fetch("/api/admin/studio")).json();
        return items.find(i => i.id === id).files[0].duration;
    }""", KEY+"-stream")
    assert abs(duration - 64*1152/44100) < 1/44100
    delete()
    print("PASS Studio: original private MP3 and duration without local preview", flush=True)

    hit("track")
    mix = audio(KEY+"-track")
    main(mix)
    drums, bass = audio("Drums", 110), audio("Bass", 220)
    stems = tools.locator("input[name=stems]")
    stems.set_input_files([drums, audio("Bad", 90, 2)])
    hit("upload")
    expect(tools.locator("[data-result]")).to_contain_text("sample counts")
    stems.set_input_files([drums, bass])
    expect(tools.locator("[data-result]")).to_be_empty()
    # Switching mixes should keep labels the owner already typed.
    tools.locator("[name=stem0]").fill("Drum kit")
    # Comparing a stream with a WAV must neither attach hidden files nor
    # discard the original stem names or grant a mix download by accident.
    tools.locator("[name=download]").check()
    tools.locator("[name=terms]").fill("Test terms")
    main(dict(name="compare.mp3", mimeType="audio/mpeg", buffer=b"ID3"+bytes(60)))
    expect(tools.locator("[data-mix-mode]")).to_contain_text("MP3 · Streaming only")
    for name in ("stems", "stem0", "download", "terms"):
        field = tools.locator("[name="+name+"]")
        expect(field).to_be_hidden()
        expect(field).to_be_disabled()
    assert tools.locator("form").evaluate("""f => {
        const data = new FormData(f);
        return ["stems","stem0","terms","download"].every(k => !data.has(k));
    }""")
    main(mix)
    expect(tools.locator("[name=download]")).to_be_checked()
    expect(tools.locator("[name=terms]")).to_have_value("Test terms")
    tools.locator("[name=download]").uncheck()
    tools.locator("[name=terms]").fill("")
    expect(tools.locator("[name=stem0]")).to_have_value("Drum kit")
    tools.locator("[name=stem0]").fill("Drums")
    expect(tools.locator(".sa-estimate")).to_contain_text("Free after upload")
    expect(tools.locator("[name=stem1]")).to_have_value("Bass")
    tools.locator("input[name=bpm]").fill("120")
    tools.locator("input[name=key]").fill("Am")
    tools.locator("input[name=tags]").fill("disco, bright")
    shot(a, "studio-track-upload")
    upload()
    t = "/api/studio/" + KEY + "-track"
    private_audio = tools.locator(".sa-preview audio")
    if a.evaluate("!!(window.AudioContext || window.webkitAudioContext)") or private_audio.count():
        expect(private_audio).to_have_count(3)
        assert private_audio.first.evaluate("""async el=>{
          await el.play();
          const played = !el.paused && el.readyState>=2 && el.duration===4;
          el.pause();
          return played;
        }""")
    else:
        expect(tools.locator(".sa-preview")).to_contain_text("Download the private file")
    assert download(a, "/api/admin/studio/"+KEY+"-track/0?download") == mix["buffer"]
    expect(tools.locator(".sa-archive")).to_have_count(0)
    assert status(g, t+"/0") == 404
    assert KEY not in g.evaluate("async()=>await (await fetch('/api/studio')).text()")
    hit("publish")
    expect(tools.locator("[data-result]")).to_contain_text("cleared")
    tools.locator("input[name=cleared]").check()
    hit("publish")
    expect(tools.locator("[data-result]")).to_contain_text("terms")
    terms = "Automated local test only. No redistribution."
    tools.locator("textarea[name=terms]").fill(terms)
    second = admin.new_page()
    second.on("pageerror", lambda e: errors.append(str(e)))
    second.goto(ORIGIN + "/en/music")
    library = second.locator(".win.focus .ml")
    expect(library.locator(".beatmaker")).to_be_visible()
    hit("publish")
    expect(tools.locator("[data-result]")).to_have_text("Published.")
    expect(library.locator('[data-row="'+KEY+'-track"]')).to_be_visible()
    assert status(g, t+"/0?download") == 404
    assert status(g, t+"/0", "HEAD") == 200
    assert g.evaluate("""async p=>{
      const r=await fetch(p,{headers:{Range:'bytes=44-83'}});
      return [r.status,r.headers.get('Content-Range'),(await r.arrayBuffer()).byteLength];
    }""", t+"/0") == [206, "bytes 44-83/"+str(len(mix["buffer"])), 40]
    assert download(g, t+"/1?download") == drums["buffer"]
    tools.locator(".sa-archive summary").click()
    expect(tools.locator(".sa-archive input[name=tag]")).to_have_value(KEY+"-track-v1")
    expect(tools.locator("[data-sa=archive]")).to_have_count(0)
    expect(tools.locator("[data-sa=check_archive]")).to_be_visible()
    pack = download(g, t+"/stems.zip")
    with zipfile.ZipFile(io.BytesIO(pack)) as z:
        assert not z.testzip() and len(z.namelist()) == 3
        assert terms in z.read("README.txt").decode() and "120 BPM" in z.read("README.txt").decode()
        for filename, stem in zip(z.namelist()[1:], [drums, bass]):
            assert z.read(filename) == stem["buffer"]
            with wave.open(io.BytesIO(z.read(filename))) as w:
                assert (w.getframerate(), w.getnframes()) == (16000, 64000)
    print("PASS Studio: alignment, private draft, release consent, ranges, byte-for-byte WAV and exact ZIP content", flush=True)
    hit("back")
    hit("loop")
    main(audio(KEY+"-loop", 330))
    tools.locator("input[name=bpm]").fill("120")
    tools.locator("input[name=key]").fill("Am")
    tools.locator("input[name=instrument]").fill("Keys")
    tools.locator("input[name=tags]").fill("disco, bright")
    tools.locator("select[name=parent]").select_option(KEY+"-track")
    tools.locator("textarea[name=terms]").fill(terms)
    upload()
    tools.locator("input[name=cleared]").check()
    hit("publish")
    expect(tools.locator("[data-result]")).to_have_text("Published.")
    assert status(g, "/api/studio/"+KEY+"-loop/0?download") == 200
    check_player(browser, a, g)
    check_dock(browser)
    check_native(browser)
    if browser.browser_type.name == "chromium":
        check_mobile_audio(browser)
    tools.locator('a[href*="?loop="]').click()
    expect(a.locator(".win.focus .ml-detail h2")).to_have_text(KEY+"-loop")
    owner_play = a.locator(".win.focus .ml-detail [data-listen]")
    owner_play.click()
    expect(owner_play).to_have_class(re.compile("running"))
    a.locator(".win.focus .x").click()
    expect(tools.locator('[data-sa="withdraw"]')).to_be_visible()
    hit("withdraw")
    expect(tools.locator("[data-sa=publish]")).to_be_visible()
    delete()
    tools.locator('[data-item="'+KEY+'-track"]').click()
    hit("withdraw")
    expect(tools.locator("[data-sa=publish]")).to_be_visible()
    assert status(g, t+"/0") == status(g,t+"/stems.zip") == 404
    expect(library.locator(".beatmaker")).to_be_visible()
    expect(library).not_to_contain_text(KEY)
    expect(library.locator("[data-row],[data-release],[data-listen]")).to_have_count(0)
    second.close()
    print("PASS Studio: the library in another tab followed release and withdrawal", flush=True)
    delete()
    assert not errors, errors
    for ctx in (admin, member, guest):
        close(ctx)
    print("PASS Studio: loop link, withdrawal and deletion", flush=True)


def check_player(browser, a, g):
    g.goto(ORIGIN+"/en/music")
    root = g.locator(".win.focus .ml")
    expect(root.locator('[data-row="'+KEY+'-track"]')).to_be_visible()
    root.locator('[data-tab="loop"]').click()
    root.locator('[name=instrument]').select_option("Keys")
    root.locator('[name=min]').fill("130")
    expect(root.locator("[data-result-count]")).to_contain_text("No matches")
    root.locator('[name=min]').fill("90")
    root.locator('[name=max]').fill("130")
    root.locator('[name=key]').select_option("Am")
    root.locator('[name=q]').fill(KEY)
    expect(root.locator("[data-row]:visible")).to_have_count(1)
    g.reload()
    expect(root.locator("[name=q]")).to_have_value(KEY)
    play = root.locator("[data-row]:visible [data-listen]")
    play.click()
    expect(play).to_have_class(re.compile("running"))
    expect(root.locator(".ml-dock time")).to_contain_text("0:01")
    toggle = root.locator("[data-ml=toggle]")
    root.locator("[name=q]").fill("no-such-loop-"+KEY)
    expect(root.locator("[data-row]:visible")).to_have_count(0)
    expect(toggle).to_have_attribute("aria-label", re.compile("^Pause"))
    root.locator("[name=q]").fill(KEY)
    expect(play).to_have_attribute("aria-label", re.compile("^Pause"))
    toggle.click()
    expect(play).to_have_attribute("aria-label", re.compile("^Play"))
    play.click()
    expect(play).to_have_class(re.compile("running"))
    shot(g,"studio-loops")
    root.locator("[data-row]:visible [data-show]").first.click()
    assert "loop="+KEY+"-loop" in g.url
    root.locator(".ml-related").click()
    assert "track="+KEY+"-track" in g.url
    expect(toggle).to_have_attribute("aria-label", "Pause · "+KEY+"-loop")
    toggle.click()
    expect(root.locator(".ml-terms")).to_contain_text("Automated local test only")
    terms = root.locator(".ml-terms summary")
    terms.press("Space")
    expect(root.locator(".ml-terms p")).to_be_hidden()
    expect(root.locator(".running")).to_have_count(0)
    terms.press("Space")
    expect(root.locator(".ml-terms p")).to_be_visible()
    main = root.locator("[data-listen]:not([data-mix])")
    mix = root.locator("[data-listen][data-mix]")
    assert not root.locator(".running").count()
    main.click()
    expect(main).to_have_class(re.compile("running"))
    seek = root.locator(".ml-dock [data-wave]:not([data-mix]) input")
    seek.evaluate("e=>{e.value=2;e.dispatchEvent(new Event('input',{bubbles:true}))}")
    expect(root.locator(".ml-dock time")).to_contain_text("0:02")
    mix.click()
    expect(mix).to_have_class(re.compile("running"))
    expect(root.locator(".running")).to_have_count(1)
    vol = root.locator("[data-stem] input").first
    vol.press("ArrowLeft")
    assert float(vol.input_value()) < 1
    root.locator('[data-ml=solo]').first.click()
    expect(root.locator(".ml-lane.quiet")).to_have_count(1)
    root.locator('[data-ml=mute]').first.click()
    expect(root.locator(".ml-lane.quiet")).to_have_count(2)
    shot(g, "studio-track")
    root.locator('[data-file="stems.zip"]').click()
    expect(root.locator("dialog")).to_contain_text("No redistribution")
    expect(root.locator("dialog a")).to_have_attribute("download",KEY+"-track-Stems.zip")
    root.locator('[data-ml=dismiss]').click()
    g.go_back()
    expect(root.locator(".ml-related")).to_be_visible()
    g.go_back()
    expect(root.locator("[name=q]")).to_have_value(KEY)
    phone = context(browser, width=375)
    pg=phone.new_page()
    pg.goto(ORIGIN+"/de/music?track="+KEY+"-track")
    expect(pg.locator(".ml-mixer")).to_be_visible()
    pg.locator(".ml-mixer [data-listen]").tap()
    expect(pg.locator(".ml-mixer .running")).to_be_visible()
    assert pg.locator(".win.focus .ml").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    pg.locator('[data-stem="0"] [data-ml=mute]').tap()
    expect(pg.locator('[data-stem="0"] [data-ml=mute]')).to_have_attribute("aria-pressed","true")
    shot(pg,"studio-track-mobile")
    pg.locator('[data-stem="1"] [data-ml=download]').tap()
    expect(pg.locator("dialog")).to_contain_text("Bass.wav")
    pg.locator("[data-ml=dismiss]").tap()
    pg.locator('[data-tab=beat]').tap()
    beat(pg)
    check_unsupported(pg)
    close(phone)
    print("PASS Studio: filter links, single playback, seek, stem mixer, keyboard, touch and usage dialog",flush=True)


def check_dock(browser):
    """One player under the list: it keeps going while you browse. Read-only catalog, nothing is uploaded."""
    tone = audio("tone", duration=8)["buffer"]
    item = lambda n, kind, title, seconds, **more: dict(kind=kind, id=f"dock-{n}", title=title, released=1765700000000+n*86400000, tags=[],
        terms="", files=[dict(ext="wav", name=title, duration=seconds, peaks=[20, 80, 40, 60], rate=16000, channels=1, frame=2, offset=44, bytes=len(tone))], **more)
    catalog = [item(1, "track", "Alpha", 8), item(2, "track", "Gamma", 6), item(3, "track", "Beta", 7), item(4, "loop", "Delta", 5, bpm=90, key="Am")]
    for width in (1280, 390):
        ctx = context(browser, width=width)
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.route("**/api/studio", lambda r: r.fulfill(json={"items": catalog}))

        def serve(r):
            a, z = re.match(r"bytes=(\d+)-(\d*)", r.request.headers.get("range", "bytes=0-")).groups()
            a, z = int(a), int(z or len(tone)-1)
            r.fulfill(status=206, body=tone[a:z+1], headers={"content-type": "audio/wav", "accept-ranges": "bytes", "content-range": f"bytes {a}-{z}/{len(tone)}"})
        pg.route(re.compile("/api/studio/dock-"), serve)
        pg.goto(ORIGIN+"/en/music")
        expect(pg.locator(".win.focus .ml-top, .win.focus .beatmaker").first).to_be_visible()
        pg.evaluate("document.dispatchEvent(new Event('nwebos:catalog'))")
        root = pg.locator(".win.focus .ml")
        titles, now, toggle = root.locator(".ml-row b"), root.locator(".ml-now"), root.locator("[data-ml=toggle]")
        expect(titles).to_have_text(["Beta", "Gamma", "Alpha"])
        if width > 700:
            root.locator("[data-sort=name]").focus()
            pg.keyboard.press("Enter")
        else:
            root.locator("[data-order]").select_option("name")
        expect(titles).to_have_text(["Alpha", "Beta", "Gamma"])
        root.locator("[data-row=dock-1] [data-listen]").click()
        expect(now).to_have_text("Alpha")
        expect(root.locator("[data-row=dock-1]")).to_have_attribute("aria-current", "true")
        root.locator("[data-ml=next]").click()
        expect(now).to_have_text("Beta")
        expect(toggle).to_have_attribute("aria-label", "Pause · Beta")
        root.locator("[data-ml=prev]").click()
        expect(now).to_have_text("Alpha")
        root.locator("[data-ml=prev]").click()
        expect(now).to_have_text("Gamma")
        # A short network fault leaves the list and the playing track alone.
        pg.route("**/api/studio", lambda r: r.fulfill(status=503), times=1)
        with pg.expect_response(lambda r: r.url.endswith("/api/studio")):
            pg.evaluate("document.dispatchEvent(new Event('nwebos:catalog'))")
        expect(titles).to_have_count(3)
        expect(toggle).to_have_attribute("aria-label", "Pause · Gamma")
        for tab in ("loop", "beat", "track"):
            root.locator(f"[data-tab={tab}]").click()
            expect(toggle).to_have_attribute("aria-label", "Pause · Gamma")
            expect(now).to_be_visible()
        root.locator("[data-row=dock-1] [data-show]").click()
        expect(root.locator("h2")).to_have_text("Alpha")
        expect(root.locator("h2")).to_be_focused()
        expect(toggle).to_have_attribute("aria-label", "Pause · Gamma")
        root.locator("[data-ml=back]").click()
        expect(root.locator("[data-row=dock-1] [data-show]")).to_be_focused()
        assert root.evaluate("e=>[e,...e.querySelectorAll('.ml-content,.ml-dock')].every(x=>x.scrollWidth<=x.clientWidth+1)")
        # The beat maker and the player never sound at the same time.
        root.locator("[data-tab=beat]").click()
        root.locator("[data-beat=play]").click()
        expect(root.locator(".beat-lcd.playing")).to_be_visible()
        expect(toggle).to_have_attribute("aria-label", re.compile("^Play"))
        root.locator("[data-ml=toggle]").click()
        expect(root.locator(".beat-lcd.playing")).to_have_count(0)
        root.locator("[data-tab=loop]").click()
        root.locator("[name=max]").fill("80")
        expect(root.locator("[data-result-count]")).to_have_text("No matches")
        toggle.click()
        assert not errors, errors
        close(ctx)
    print("PASS Studio: sorting, one docked player, previous and next, playback while browsing, focus return", flush=True)


def check_unsupported(page):
    # Simulate the missing format with an isolated, read-only catalog.
    page.goto(ORIGIN+"/en/music")
    root = page.locator(".win.focus .ml")
    expect(root.locator("[data-row]").first).to_be_visible()
    page.evaluate("""() => {
        const canPlay = HTMLMediaElement.prototype.canPlayType, request = window.fetch;
        HTMLMediaElement.prototype.canPlayType = function(mime) {
            return mime.startsWith("audio/ogg") ? "" : canPlay.call(this,mime);
        };
        Object.defineProperty(navigator,"clipboard",{value:{writeText:s=>window.linkCopied=s}});
        window.fetch = (url,options) => url !== "/api/studio" ? request(url,options) :
            Promise.resolve(Response.json({items:[{
                kind:"track",id:"sound-check",title:"Sound check",released:"2026-01-01",
                tags:[],files:[{ext:"ogg",name:"Mix",duration:5,peaks:[]}]
            }]}));
        document.dispatchEvent(new Event("nwebos:catalog"));
    }""")
    row = root.locator("[data-row=sound-check]")
    expect(row).to_contain_text("This browser can’t play OGG")
    expect(row.locator("[data-listen],[data-wave]")).to_have_count(0)
    row.locator("a[data-show]").last.tap()
    expect(root.locator(".ml-note")).to_contain_text("Copy the link")
    expect(root.locator("[data-listen],[data-wave],[data-ml=repeat],[data-master]")).to_have_count(0)
    page.keyboard.press("Space")
    root.locator("[data-ml=copy]").tap()
    assert page.evaluate("window.linkCopied") == ORIGIN+"/en/music?track=sound-check"
    root.locator("[data-ml=back]").tap()
    expect(row).to_be_visible()
    print("PASS Studio: stream-only fields, no misleading player for an unavailable codec, direct link", flush=True)


def check_native(browser):
    # Some engines can play native HTTP media without AudioContext or blob: playback.
    ctx = context(browser, width=375)
    ctx.add_init_script("""(() => {
        for (const key of ["AudioContext","webkitAudioContext"]) Object.defineProperty(window,key,{value:undefined});
        window.heard = new Set();
        window.waitForAudio = predicate => new Promise((resolve, reject) => {
            const start = performance.now();
            function poll() {
                if (predicate([...heard])) return resolve(true);
                if (performance.now() - start > 8000) return reject(new Error("Native playback timed out"));
                requestAnimationFrame(poll);
            }
            poll();
        });
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function() {
            this.addEventListener("playing", () => heard.add(this), {once:true});
            return play.call(this);
        };
    })()""")
    page = ctx.new_page()
    page.goto(ORIGIN+"/en/music?loop="+KEY+"-loop")
    page.locator(".win.focus [data-listen]").first.click()
    expect(page.locator(".ml-player time").first).to_contain_text("0:01")
    page.locator(".ml-related").click()
    page.locator(".ml-mixer [data-listen]").click()
    expect(page.locator(".ml-mixer .running")).to_be_visible()
    page.evaluate("() => waitForAudio(list => list.filter(a=>!a.paused && a.src.endsWith('?preview') && a.currentTime>0).length===2)")
    page.locator('[data-stem="0"] [data-ml=solo]').click()
    assert page.evaluate("[...heard].filter(a=>!a.paused && a.muted).length") == 1
    page.locator('[data-mix] input').evaluate("e=>{e.value=2;e.dispatchEvent(new Event('input',{bubbles:true}))}")
    page.evaluate("() => waitForAudio(list => list.filter(a=>!a.paused && a.currentTime>=1.9).length===2)")
    page.locator("[data-tab=beat]").click()
    page.locator("[data-beat=play]").click()
    page.evaluate("() => waitForAudio(list => list.some(a=>(a.src.startsWith('blob:') || a.src.includes('/design/kit/')) && !a.paused && a.currentTime>0))")
    page.locator("[data-beat=play]").click()
    assert page.evaluate("[...heard].every(a=>a.paused)")
    close(ctx)
    print("PASS Studio: native loop, two audible previews, solo, seek, Beat Maker and transport cleanup", flush=True)


def check_mobile_audio(browser):
    """Mobile restrictions that do not exist on an unrestricted desktop."""
    ctx = context(browser, width=390)
    ctx.add_init_script("""
    (() => {
        const play = HTMLMediaElement.prototype.play;
        let gesture = false;
        window.players = new Set();
        for (const event of ["pointerup","touchend","click"]) document.addEventListener(event, e=>{
            if (e.isTrusted) {gesture=true; setTimeout(()=>gesture=false,0)}
        },true);
        HTMLMediaElement.prototype.play = function() {
            if (!players.has(this) && !gesture) return Promise.reject(new DOMException("gesture","NotAllowedError"));
            players.add(this);
            return play.call(this);
        };
        Object.defineProperty(HTMLMediaElement.prototype,"volume",{
            get(){return 1}, set(){throw new Error("device volume only")}
        });
        window.contexts=[];
        const AC=window.AudioContext;
        window.AudioContext=class extends AC { constructor(...args){super(...args);contexts.push(this)} };
    })()""")
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(7000)
    try:
        p.goto(ORIGIN+"/en/music?tab=beat")
        beat_btn = p.locator(".win.focus [data-beat=play]")
        beat_btn.tap()
        p.wait_for_function("() => [...players].some(a=>a.loop && !a.paused && a.currentTime>.38)")
        p.locator(".win.focus .beatmaker input").fill("120")
        p.locator(".win.focus .beatmaker input").press("Tab")
        p.wait_for_function("() => [...players].some(a=>a.duration===2 && !a.paused && a.currentTime>.12)")
        assert p.evaluate("players.size===1")
        p.evaluate("[...players][0].pause()")
        expect(beat_btn).to_have_text("Play")
        beat_btn.tap()
        p.wait_for_function("() => [...players].some(a=>!a.paused && a.currentTime>.3)")
        p.locator(".win.focus .x").tap()
        assert p.evaluate("[...players].every(a=>a.paused)")

        p.goto(ORIGIN+"/en/music?track="+KEY+"-track")
        play = p.locator(".win.focus [data-listen]:not([data-mix])").first
        play.tap()
        p.wait_for_function("() => [...players].some(a=>!a.paused && a.currentTime>.12)")
        mute = p.locator("[data-ml=device-mute]")
        mute.tap()
        assert p.evaluate("[...players].some(a=>!a.paused && a.muted)")
        mute.tap()
        assert p.evaluate("[...players].every(a=>!a.muted)")
        play.tap()
        stems = p.locator(".ml-mixer [data-listen]")
        stems.tap()
        expect(stems).to_have_class(re.compile("running"))
        p.evaluate("() => contexts.find(c=>c.state==='running' && c!==contexts[0])?.suspend() || contexts.at(-1).suspend()")
        expect(stems).not_to_have_class(re.compile("running"))
        expect(p.locator("[data-play-status][data-mix]")).to_contain_text("Paused")
        stems.tap()
        expect(stems).to_have_class(re.compile("running"))
        p.wait_for_function("() => +document.querySelector('.ml-dock [data-mix] input').value>.18")

        # Interrupt decode deliberately and resolve it only after the app has timed out.
        p.goto(ORIGIN+"/en/music?loop="+KEY+"-loop")
        p.evaluate("""() => {
            const native = window.setTimeout, decode = AudioContext.prototype.decodeAudioData;
            window.setTimeout=(fn,ms,...a)=>{
                if (ms===20000) window.expirePreview=fn;
                return native(fn,ms,...a);
            };
            AudioContext.prototype.decodeAudioData=async function(data) {
                const b=await decode.call(this,data);
                await new Promise(resolve=>window.releaseDecode=resolve);
                return b;
            };
            window.starts=0;
            const start=AudioBufferSourceNode.prototype.start;
            AudioBufferSourceNode.prototype.start=function(...args){starts++;return start.apply(this,args)};
        }""")
        play.tap()
        p.wait_for_function("() => !!window.releaseDecode && !!window.expirePreview")
        p.evaluate("expirePreview()")
        expect(p.locator(".ml-player [data-play-status]").first).to_contain_text("failed")
        p.evaluate("() => { releaseDecode(); return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))) }")
        assert p.evaluate("starts===0")
        expect(play).not_to_have_class(re.compile("running"))
        assert not errors, errors
    finally:
        close(ctx)
    print("PASS Studio: mobile gesture, tempo change, device mute, interruption, resume and delayed decode",flush=True)


def beat(page):
    seq = page.locator(".win.focus .beatmaker")
    pad = seq.locator("[data-lane='0'][data-step='0']")
    expect(pad).to_be_visible()
    program = seq.locator("select[data-beat=preset]")
    expect(program).to_have_value("0")
    program.select_option("1")
    expect(seq.locator("input")).to_have_value("86")
    seq.locator("[data-beat=clear]").click()
    expect(seq.locator("[data-beat=wav]")).to_be_disabled()
    seq.locator("[data-beat=undo]").click()
    expect(program).to_have_value("1")
    pad.press("Control+z")
    expect(program).to_have_value("0")
    pad.press("ArrowLeft")
    last = seq.locator("[data-lane='0'][data-step='15']")
    expect(last).to_be_focused()
    last.press("ArrowRight")
    expect(pad).to_be_focused()
    pad.click()
    expect(pad).to_have_attribute("aria-pressed", "false")
    seq.locator("[data-beat=play]").click()
    expect(seq.locator(".beat-lcd.playing")).to_be_visible()
    page.wait_for_function("() => parseFloat(document.querySelector('.win.focus .beat-lcd i').style.left)>5")
    seq.locator("input").fill("120")
    seq.locator("input").press("Tab")
    expect(seq.locator("[data-beat=wav]")).to_be_enabled()
    with page.expect_download() as save:
        seq.locator("[data-beat=wav]").click()
    with wave.open(str(save.value.path())) as w:
        assert w.getframerate() == 44100 and w.getnframes() == 88200
    assert seq.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    shot(page,"studio-beat-"+str(page.viewport_size["width"]))
    page.reload()
    expect(page.locator(".win.focus .beatmaker input")).to_have_value("120")
    expect(page.locator(".win.focus .beat-lcd.playing")).to_have_count(0)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = launch_browser(pw)
        try:
            connection = media_origin(BASE, HOST) if browser.browser_type.name == "webkit" else nullcontext(ORIGIN)
            with connection as ORIGIN:
                run(browser)
        finally:
            browser.close()

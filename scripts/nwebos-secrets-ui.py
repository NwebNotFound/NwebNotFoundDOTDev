#!/usr/bin/env python3
"""Studio B's local-only puzzle and synth through the real desktop. Args: BASE [cookie]."""
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from browser_routes import close_routed_context

HOST = "nwebnotfound.dev"
BASE = sys.argv[1]
OUT = os.environ.get("E2E_SCREENS_DIR")


def context(browser, w, h, en, touch, mute):
    ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch,
                              is_mobile=touch, reduced_motion="reduce" if touch else "no-preference")
    theme = "summer-day" if en else "summer-night"
    ctx.add_init_script(f"""
      localStorage.setItem("nwebos.booted","1");
      localStorage.setItem("summer-theme","{theme}");
      localStorage.setItem("nwebos.mute", "{1 if mute else 0}");
      window.startedVoices = 0;
      if (window.OscillatorNode) {{
        const orig = OscillatorNode.prototype.start;
        OscillatorNode.prototype.start = function(...args) {{
          window.startedVoices++;
          return orig.apply(this, args);
        }};
      }}
    """)

    def proxy(route):
        req = route.request
        u = urlsplit(req.url)
        if u.hostname != HOST or req.method != "GET":
            return route.abort()
        headers = {k: v for k, v in req.all_headers().items() if not k.startswith(":")}
        headers.update({"host": "mc.nwebnotfound.dev", "x-nnf-test-host": HOST})
        path = u.path + ("?" + u.query if u.query else "")
        route.fulfill(response=route.fetch(url=BASE + path, headers=headers, max_redirects=0))

    ctx.route("**/*", proxy)
    return ctx


def run(browser, w, h, en, touch, mute):
    ctx = context(browser, w, h, en, touch, mute)
    p = ctx.new_page()
    errors = []
    requests = []
    p.set_default_timeout(5500)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(f"https://{HOST}/" + ("en" if en else ""))
    p.evaluate("window.NwebOS.session()")
    dialog = p.locator("dialog.studio-b")

    def hit(b):
        b.tap() if touch else b.click()

    def control(action):
        return dialog.locator(f'[data-b="{action}"]')

    def check(label):
        expect(dialog).to_be_visible()
        assert dialog.locator(".b-page").evaluate("e => e.scrollWidth <= e.clientWidth+1"), label
        if touch:
            bad = dialog.locator("button:visible").evaluate_all("""nodes=>nodes.filter(node=>{
                const box=node.getBoundingClientRect();return box.width<43.99||box.height<43.99;
            }).map(el=>[el.outerHTML.slice(0,65),el.offsetWidth,el.offsetHeight])""")
            assert not bad, (label, bad)
        if OUT:
            target = Path(OUT) / f"studio-b-{w}-{label}.png"
            target.parent.mkdir(parents=True, exist_ok=True)
            dialog.screenshot(path=target, animations="disabled")

    hit(p.locator('.dicon[data-open="terminal"]'))
    prompt = p.locator(".win.focus .term-prompt input")
    expect(prompt).to_be_visible()
    p.on("request", lambda r: requests.append(r.url))

    def command(cmd):
        prompt.fill(cmd)
        prompt.press("Enter")

    command("boop")
    opener = p.locator(".term-entries .b-load").last
    expect(opener).to_be_visible()
    hit(opener)
    expect(dialog.locator("[data-b-count]")).to_contain_text("1/3")
    check("demo")
    hit(control("radio"))
    check("tuner")
    slider = dialog.locator("input[type=range]")
    if touch:
        for i in range(4):
            if control("capture").is_visible():
                break
            hit(control("scan"))
    else:
        slider.press("End")
        for _ in range(33):
            slider.press("ArrowLeft")
    expect(slider).to_have_value("1047")
    hit(control("capture"))
    expect(dialog.locator("[data-b-count]")).to_contain_text("2/3")
    p.keyboard.press("Escape")
    expect(dialog).to_have_count(0)
    expect(prompt).to_be_focused()
    command("defrag")
    check("cover")
    for strip in dialog.locator("[data-b-strip]").all():
        for _ in range(3):
            if strip.evaluate('el => el.classList.contains("b-fixed")'):
                break
            hit(strip)
    expect(dialog.locator(".b-fixed")).to_have_count(5)
    expect(dialog.locator(".b-hint")).to_contain_text("04-07.wav")
    check("aligned")
    hit(control("back"))
    expect(dialog.locator("[data-b-count]")).to_contain_text("3/3")
    p.evaluate("""() => {
        window.claims = 0;
        document.addEventListener("nwebos:audio", e => {
            if(e.detail === document.querySelector("dialog.studio-b")) window.claims++;
        });
    }""")
    before = p.evaluate("window.startedVoices")
    hit(control("play"))
    expect(dialog.locator(".b-meter .b-lit")).to_have_count(1)
    if mute:
        expect(dialog.locator(".b-sound")).to_contain_text("Sound off" if en else "Ton aus")
        assert p.evaluate("window.startedVoices") == before and not p.evaluate("window.claims")
    elif p.evaluate("!!window.AudioContext"):
        p.wait_for_function("before => window.startedVoices > before", arg=before)
        assert p.evaluate("window.claims") == 1
    hit(control("record"))
    for n in [0, 2, 3, 2, 0]:
        if touch:
            hit(dialog.locator(f'[data-b-key="{n}"]'))
        else:
            p.keyboard.press("asdfgh"[n])
    expect(dialog.locator(".b-hint")).to_contain_text("05:31")
    expect(dialog.locator(".b-meter .b-note").first).to_be_visible()
    hit(control("record"))
    check("sunrise")
    hit(control("clear"))
    expect(dialog.locator(".b-meter .b-note")).to_have_count(0)
    p.evaluate("document.dispatchEvent(new CustomEvent('nwebos:audio', { detail: document.body }))")
    expect(control("play")).to_have_attribute("aria-pressed", "false")
    hit(control("close"))
    expect(prompt).to_be_focused()
    command("explorer")
    hit(p.locator('.archive-files [data-name="TUESDAY.EXE"]'))
    expect(dialog.locator("[data-b-count]")).to_contain_text("3/3")
    p.keyboard.press("Escape")
    expect(p.locator('.archive-files [data-name="TUESDAY.EXE"]')).to_be_focused()
    p.keyboard.press("Escape")
    expect(prompt).to_be_focused()
    assert not requests, requests
    hit(p.locator(".win.focus .wb.x"))
    expect(prompt).to_have_count(0)
    p.reload()
    hit(p.locator('.dicon[data-open="terminal"]'))
    command("rewind")
    expect(dialog.locator("[data-b-count]")).to_contain_text("3/3")
    expect(dialog.locator("#studio-b-title")).to_contain_text("05:31")
    expect(control("play")).to_have_attribute("aria-pressed", "false")
    p.keyboard.press("Escape")
    assert not errors, errors
    close_routed_context(ctx)
    print(f"PASS Studio B {w}: tune, repair, keyboard, touch, local audio, focus, no command requests")


def cross_app(browser):
    ctx = context(browser, 375, 812, True, True, True)
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(f"https://{HOST}/en/trash")
    p.get_by_role("button", name="loop-final-final-2.flp").tap()
    p.locator(".win.focus .b-recover").tap()
    p.locator('dialog.studio-b [data-b-strip="0"]').wait_for()
    p.keyboard.press("Escape")
    expect(p.locator(".win.focus .b-recover")).to_be_focused()
    p.goto(f"https://{HOST}/en/about")
    p.locator(".win.focus [data-studio-cat]").tap()
    expect(p.locator("dialog.studio-b [data-b-count]")).to_contain_text("1/3")
    p.reload()
    p.locator(".win.focus [data-studio-cat]").tap()
    expect(p.locator('dialog.studio-b [data-b="play"]')).to_have_attribute("aria-pressed", "false")
    p.keyboard.press("Escape")
    expect(p.locator(".win.focus [data-studio-cat]")).to_be_focused()
    assert not errors, errors
    close_routed_context(ctx)
    print("PASS Studio B: Recycle Bin and About launchers, quiet reload")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        run(browser, 1280, 800, True, False, False)
        run(browser, 375, 812, False, True, True)
        cross_app(browser)
        browser.close()

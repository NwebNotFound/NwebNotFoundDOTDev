"""Main-site UX regressions for the 5 Planner fixes. Args: BASE ADMIN_COOKIE [SHOTS] [before|after]."""
import json
import os
import sys
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright

BASE, COOKIE = sys.argv[1:3]
SHOTS = sys.argv[3] if len(sys.argv) > 3 else os.environ.get("E2E_SCREENS_DIR", "")
STAGE = sys.argv[4] if len(sys.argv) > 4 else "after"
H = "nwebnotfound.dev"
results = []


def check(value, label, detail=None):
    results.append({"pass": bool(value), "label": label, "detail": detail})
    print(("PASS " if value else "FAIL ") + label + ("" if value or detail is None else f" :: {detail}"), flush=True)


def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, STAGE + "-" + name + ".png"))


CONTRAST = """els => {
 const rgb = s => (s.match(/[\\d.]+/g) || []).map(Number);
 const lum = c => {
  const v = c.slice(0, 3).map(x => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; });
  return v[0] * .2126 + v[1] * .7152 + v[2] * .0722;
 };
 const bg = e => {
  for (; e; e = e.parentElement) {
   const c = rgb(getComputedStyle(e).backgroundColor);
   if (c.length === 3 || (c.length === 4 && c[3] === 1)) return c;
  }
  return [255, 255, 255];
 };
 return els.filter(e => e.getBoundingClientRect().width > 0).map(e => {
  const s = getComputedStyle(e), fg = rgb(s.color), b = bg(e), a = lum(fg), l = lum(b);
  return { text: e.textContent.trim().slice(0, 40), fg: s.color, bg: b, ratio: (Math.max(a, l) + .05) / (Math.min(a, l) + .05) };
 });
}"""


with sync_playwright() as p:
    chrome = "/usr/bin/google-chrome"
    browser = p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else p.chromium.launch()
    for width in (375, 1280):
        for night in (False, True):
            tag = f"{width}-{'night' if night else 'day'}"
            context = browser.new_context(
                viewport={"width": width, "height": 812 if width == 375 else 800},
                locale="en-US",
                has_touch=width == 375,
            )
            n, v = COOKIE.split("=", 1)
            context.add_cookies([{"name": n, "value": unquote(v), "domain": H, "path": "/", "secure": True, "httpOnly": True}])
            context.add_init_script(
                "localStorage.setItem('nwebos.booted','1');localStorage.setItem('nwebos.user','me');localStorage.setItem('summer-theme',%s)"
                % json.dumps("summer-night" if night else "summer-day")
            )

            def route(r):
                u = urlsplit(r.request.url)
                if u.hostname != H:
                    r.abort()
                    return
                headers = {k: v for k, v in r.request.all_headers().items() if not k.startswith(":")}
                headers["host"] = "mc.nwebnotfound.dev"
                headers["x-nnf-test-host"] = H
                r.fulfill(response=r.fetch(url=BASE + u.path + ("?" + u.query if u.query else ""), headers=headers, max_redirects=0))

            context.route("**/*", route)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))

            def go(path):
                page.goto("https://" + H + path, wait_until="load")
                page.locator(".win.focus").wait_for()

            def switch(code):
                if width == 375:
                    page.locator("[data-quick]").click()
                    link = page.locator(f".qs [hreflang={code}]")
                else:
                    link = page.locator(f".lang [hreflang={code}]")
                link.click()
                page.wait_for_load_state("load")

            # 1) DE/EN language switch (desktop + mobile): stays in current app, preserves window state + subpath
            go("/en/about")
            page.evaluate("NwebOS.open('/en/music')")
            page.locator(".win.focus .mp").wait_for()
            if width == 1280:
                de_href = page.locator(".lang [hreflang=de]").get_attribute("href") or ""
                en_href = page.locator(".lang [hreflang=en]").get_attribute("href") or ""
                check(de_href.endswith("/de/music") and en_href.endswith("/en/music"), tag + " tray follows current app", {"de": de_href, "en": en_href})
                page.locator(".win.focus .mx").click()
            before = page.evaluate("JSON.parse(localStorage.getItem('nwebos.wins') || '[]')")
            switch("de")
            check(
                page.locator("html").get_attribute("lang") == "de"
                and "/music" in urlsplit(page.url).path
                and page.locator(".win.focus .mp").count() == 1,
                tag + " EN to DE changes language and keeps music",
                {"lang": page.locator("html").get_attribute("lang"), "url": page.url},
            )
            after = page.evaluate("JSON.parse(localStorage.getItem('nwebos.wins') || '[]')")
            geometry = (
                (lambda rows: sorted((x["k"], x["min"], x["max"]) for x in rows))
                if width == 375
                else (lambda rows: sorted((x["k"], x["x"], x["y"], x["min"], x["max"]) for x in rows))
            )
            check(geometry(before) == geometry(after), tag + " language preserves window state", {"before": before, "after": after})
            switch("en")
            check(
                page.locator("html").get_attribute("lang") == "en" and page.locator(".win.focus .mp").count() == 1,
                tag + " DE to EN keeps music",
                {"lang": page.locator("html").get_attribute("lang"), "url": page.url},
            )

            # Nested subpath + query + hash preservation
            go("/en/writing?tag=test#top")
            source = urlsplit(page.url)
            switch("de")
            target = urlsplit(page.url)
            check(
                target.path.replace("/de/", "/") == source.path.replace("/en/", "/")
                and target.query == source.query
                and target.fragment == source.fragment
                and page.locator("html").get_attribute("lang") == "de",
                tag + " language keeps subpath query and hash",
                {"source": page.url, "target": target.geturl(), "lang": page.locator("html").get_attribute("lang")},
            )

            # 3, 4, 5, 6) Text selection, empty music player, edit pencil in About/Blog, Projects Writing row contrast (DE/EN, Day/Night)
            for language in ("de", "en"):
                for app in ("music", "about", "blog", "portfolio"):
                    go(f"/{language}/{app}")
                    name = f"{tag}-{language}-{app}"
                    shot(page, name)
                    check(page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name + " fits viewport")
                    if app == "blog" and width == 1280:
                        sb_links = page.locator(".win.focus .bl-side .tp a").evaluate_all(CONTRAST)
                        check(bool(sb_links) and all(x["ratio"] >= 4.5 for x in sb_links), name + " Blog sidebar link contrast", sb_links)
                    if app == "portfolio":
                        pt_links = page.locator(".win.focus .tasks .tp a").evaluate_all(CONTRAST)
                        check(bool(pt_links) and all(x["ratio"] >= 4.5 for x in pt_links), name + " Projects link panel contrast", pt_links)
                        stages = page.locator(".win.focus .files .st").evaluate_all(CONTRAST)
                        check(bool(stages) and all(x["ratio"] >= 4.5 for x in stages), name + " Projects status contrast", stages)
                        row = page.locator(".win.focus .files a[href$='/writing']")
                        check(row.count() == 1, name + " Writing row exists")
                        if row.count():
                            for state in ("normal", "hover", "focus", "selected"):
                                row.evaluate("e => { e.classList.remove('sel'); e.removeAttribute('aria-current'); e.blur(); }")
                                page.mouse.move(0, 0)
                                if state == "hover":
                                    row.hover()
                                elif state == "focus":
                                    page.keyboard.press("Tab")
                                    row.focus()
                                elif state == "selected":
                                    row.evaluate("e => { e.classList.add('sel'); e.setAttribute('aria-current', 'true'); }")
                                data = row.locator("b, small, .st").evaluate_all(CONTRAST)
                                check(
                                    bool(data) and all(x["ratio"] >= 4.5 for x in data),
                                    name + " Writing row contrast " + state,
                                    data,
                                )
                                if state in ("normal", "hover"):
                                    shot(page, name + "-writing-" + state)
                            row.evaluate("e => { e.classList.remove('sel'); e.removeAttribute('aria-current'); e.blur(); }")
                    if app == "music":
                        play = page.locator(".win.focus [data-play]")
                        play_style = play.evaluate("e => { const s = getComputedStyle(e); return { disabled: e.disabled, aria: e.getAttribute('aria-disabled'), cursor: s.cursor, opacity: parseFloat(s.opacity), bg: s.backgroundColor }; }")
                        check(
                            play_style["disabled"] and play_style["aria"] == "true" and play_style["cursor"] == "default" and play_style["opacity"] < 0.8,
                            name + " empty play is visibly disabled",
                            play_style,
                        )
                        vol = page.locator(".win.focus .mvol input")
                        check(not vol.is_disabled(), name + " empty volume remains usable")
                        if width == 1280:
                            vol.evaluate("e => { e.value = '4'; e.dispatchEvent(new Event('input', { bubbles: true })); }")
                            check(vol.input_value() == "4", name + " volume slider changes value")
                        visible_spans = page.locator(".win.focus .msc span").evaluate_all("els => els.filter(e => getComputedStyle(e).display !== 'none' && e.getAttribute('aria-hidden') !== 'true').length")
                        total_spans = page.locator(".win.focus .msc span").count()
                        check(visible_spans == 1 and total_spans == 1, name + " empty ticker not duplicated", {"visible": visible_spans, "total": total_spans})
                        empty_style = page.locator(".win.focus .mp > .empty").evaluate("e => { const s = getComputedStyle(e); return { borderTopStyle: s.borderTopStyle, bg: s.backgroundColor }; }")
                        check(empty_style["borderTopStyle"] == "none" and empty_style["bg"] in ("rgba(0, 0, 0, 0)", "transparent"), name + " empty status is plain text", empty_style)
                    if app == "blog":
                        pencil = page.locator(".win.focus .wb.ed")
                        check(pencil.count() == 1, name + " admin pencil exists")
                        if pencil.count():
                            geom = pencil.evaluate("""e => {
                                const bar = e.closest('.wt').getBoundingClientRect();
                                const b = e.getBoundingClientRect();
                                const wm = e.closest('.win').querySelector('.wm');
                                const wmr = wm ? wm.getBoundingClientRect() : null;
                                const kids = [...e.children].filter(c => getComputedStyle(c).display !== 'none').map(c => {
                                    const r = c.getBoundingClientRect();
                                    return { tag: c.tagName, top: r.top, bottom: r.bottom, barTop: bar.top, barBottom: bar.bottom, bTop: b.top, bBottom: b.bottom };
                                });
                                return { barTop: bar.top, barBottom: bar.bottom, bTop: b.top, bBottom: b.bottom, wmTop: wmr && wmr.height > 0 ? wmr.top : null, kids };
                            }""")
                            fits = (
                                geom["bTop"] >= geom["barTop"] - 0.5
                                and geom["bBottom"] <= geom["barBottom"] + 0.5
                                and (geom["wmTop"] is None or geom["bBottom"] <= geom["wmTop"] + 0.5)
                                and all(k["top"] >= geom["barTop"] - 0.5 and k["bottom"] <= geom["barBottom"] + 0.5 for k in geom["kids"])
                            )
                            check(fits, name + " pencil flush in titlebar and clear of menu bar", geom)
                    if app == "about":
                        text = page.locator(".win.focus .about p").first
                        text.evaluate("e => { const r = document.createRange(); r.selectNodeContents(e); getSelection().removeAllRanges(); getSelection().addRange(r); }")
                        sel_info = text.evaluate("e => ({ userSelect: getComputedStyle(e).userSelect, bodySelect: getComputedStyle(document.body).userSelect, selected: getSelection().toString().length })")
                        check(sel_info["userSelect"] != "none" and sel_info["bodySelect"] != "none" and sel_info["selected"] > 0, name + " content text selectable", sel_info)

            # 2) Desktop icons: single click / touch opens without lasting selection; Enter + visible focus preserved
            page.evaluate("localStorage.removeItem('nwebos.wins')")
            page.goto("https://" + H + "/de", wait_until="load")
            icon = page.locator(".dicon[data-open=music]")
            if width == 375:
                icon.tap()
            else:
                icon.click()
            page.wait_for_timeout(200)
            check(page.locator(".win.focus .mp").count() == 1 and page.locator(".dicon.sel").count() == 0, tag + " single click or touch opens without lasting selection")
            if width == 1280:
                if page.locator(".win.focus .x").count():
                    page.locator(".win.focus .x").click()
                    page.wait_for_timeout(250)
                page.keyboard.press("Tab")
                icon.focus()
                check(icon.evaluate("e => e.matches(':focus-visible') && getComputedStyle(e).borderTopColor !== 'rgba(0, 0, 0, 0)'"), tag + " icon keyboard focus visible")
                icon.press("Enter")
                page.wait_for_timeout(200)
                check(page.locator(".win.focus .mp").count() == 1 and page.locator(".dicon.sel").count() == 0, tag + " Enter opens without lasting selection")
                page.locator("#startb").click()
                links = page.locator("#startm .progs a, #startm .side a")
                for state in ("normal", "hover", "focus"):
                    link = links.first
                    if state == "hover":
                        link.hover()
                    elif state == "focus":
                        page.mouse.move(0, 0)
                        page.keyboard.press("Tab")
                        link.focus()
                    data = links.evaluate_all(CONTRAST)
                    check(bool(data) and all(x["ratio"] >= 4.5 for x in data), tag + " start menu link contrast " + state, data)
                shot(page, tag + "-startm")
            check(not errors, tag + " no page errors", errors)
            context.unroute_all(behavior="ignoreErrors")
            context.close()
    browser.close()

if SHOTS:
    with open(os.path.join(SHOTS, STAGE + "-results.json"), "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)
failed = sum(not r["pass"] for r in results)
print(f"UX: {len(results)-failed} passed, {failed} failed ({STAGE})")
sys.exit(1 if failed and STAGE != "before" else 0)

#!/usr/bin/env python3
"""Exercise the blog as it grows, with the production shell and synthetic posts."""
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from browser_routes import close_routed_context

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
ORIGIN = "https://journal.test"
FIXTURE = """
import {nwebosPage} from "./src/nwebos.js";
import {blogList,blogPost} from "./src/nwebos-apps.js";
const pages = {};
for (const lang of ["en","de"]) {
  const page = (app,path,html) => nwebosPage({lang,app,path,content:{[app]: html}});
  const a = {lang,slug:"night",title:"A long night in the studio",category:"notizen",tags:["dev"],
    summary:"A quiet desk.",published_at:Date.UTC(2026,11,12),html:"<p>Text.</p>",body_len:3500,toc:[],status:"published"};
  const b = {...a,slug:"mix",title:"Inside the mix",tags:["music","guitar"],published_at:Date.UTC(2026,9,15),
             cover:{key:"fixture",alt:"Hill",width:800,height:450}};
  const c = {...a,slug:"console",title:"A very long heading ".repeat(6),tags:["dev","audio"],published_at:Date.UTC(2026,9,13)};
  const list = rows => page("blog","/blog",blogList(lang,rows));
  pages[lang]={single:list([a]),index:list([a,b,c]),mix:page("blog-post","/blog/mix",blogPost(lang,b))};
}
process.stdout.write(JSON.stringify(pages));
"""
PAGES = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", FIXTURE], cwd=ROOT))


def check(browser, lang, width):
    ctx = browser.new_context(viewport={"width":width, "height":720}, has_touch=width<600,
                              reduced_motion="reduce", service_workers="block")
    prefix = "/en" if lang == "en" else ""
    mode = "single"
    errors = []

    def route(r):
        u = urlsplit(r.request.url)
        if u.hostname != "journal.test" or r.request.method != "GET":
            return r.abort()
        if u.path.startswith("/design/"):
            f = (PUBLIC / u.path.lstrip("/")).resolve()
            if f.is_relative_to(PUBLIC) and f.is_file():
                return r.fulfill(path=f)
        if u.path == "/api/blog/cover/mix" and u.query == "v=fixture":
            return r.fulfill(path=PUBLIC/"design"/"desktop"/"meadow.webp")
        if u.path.startswith("/api/"):
            return r.fulfill(json={})
        if u.path in (prefix+"/blog", prefix+"/blog/mix"):
            return r.fulfill(content_type="text/html; charset=utf-8",
                             body=PAGES[lang]["mix" if u.path.endswith("/mix") else mode])
        return r.fulfill(status=404)

    ctx.route("**/*",route)
    p = ctx.new_page()
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(5000)
    q = lambda: parse_qs(urlsplit(p.url).query)
    listing = p.locator(".win.focus .journal")
    entries = listing.locator(".journal-entry:visible")
    url = ORIGIN+prefix+"/blog"
    try:
        p.goto(url)
        expect(entries).to_have_count(1)
        expect(listing.locator(".bl-side")).to_be_hidden()
        expect(listing.locator("img, .cover, .rxc")).to_have_count(0)
        expect(listing.locator(".journal-foot strong")).to_be_visible()
        p.goto(url+"?month=2026-12")
        expect(listing.locator("[data-blog-heading]")).to_contain_text("2026")
        listing.locator("[data-clear]").click()
        assert q() == {}
        mode = "index"
        p.goto(url)
        expect(entries).to_have_count(3)
        months = listing.locator("[data-month]")
        months.select_option("2026-10")
        expect(entries).to_have_count(2)
        assert q() == {"month":["2026-10"]}
        listing.locator("[data-filter-tag]").select_option("guitar")
        expect(entries).to_have_count(1)
        expect(entries).to_contain_text("Inside the mix")
        assert q() == {"month":["2026-10"],"tag":["guitar"]}
        expect(entries.locator("img")).to_have_attribute("alt","")
        entries.locator("a").click()
        reader = p.locator(".win.focus .rd")
        expect(reader.locator(".post .post-photo")).to_have_attribute("alt","Hill")
        expect(reader.locator("h1")).to_have_text("Inside the mix")
        reader.locator("[data-blog-back]").click()
        expect(entries).to_have_count(1)
        assert q() == {"month":["2026-10"],"tag":["guitar"]}
        listing.locator("[data-bq]").fill("not in these titles")
        expect(listing.locator(".nohit")).to_be_visible()
        listing.locator("[data-clear]").click()
        expect(entries).to_have_count(3)
        assert q() == {}
        listing.locator('[data-cat="#dev"]').first.click()
        expect(entries).to_have_count(2)
        assert q() == {"topic":["#dev"]}
        p.reload()
        expect(entries).to_have_count(2)
        expect(listing.locator('.cats [data-cat="#dev"]')).to_have_attribute("aria-pressed","true")
        assert listing.evaluate("v=>v.scrollWidth <= v.clientWidth+1")
        assert not errors, errors
    finally:
        close_routed_context(ctx)


if __name__ == "__main__":
    with sync_playwright() as pw:
        wk = os.environ.get("WEBKIT_EXECUTABLE_PATH")
        browser = pw.webkit.launch(executable_path=wk) if wk else pw.chromium.launch()
        try:
            for lang,width in (("en",1280),("de",320)):
                check(browser,lang,width)
                print("PASS journal",lang,width,"no placeholder, optional cover, exact filters and return")
        finally:
            browser.close()

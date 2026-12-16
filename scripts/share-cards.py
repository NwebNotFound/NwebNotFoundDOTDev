#!/usr/bin/env python3
"""Draw the pictures Discord and others show for a link to NwebOS.

Uses the real wallpaper and icons. Needs Tahoma (Windows), like the desktop itself. Run it after changing one of them or the texts in src/share.js:
    python scripts/share-cards.py            writes public/design/share/<app>-<de|en>.jpg (1200 x 630)
"""
import json
import re
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public/design/share"
CARDS = json.loads(subprocess.run(["node", "--input-type=module", "-e", "import { SHARE } from './src/share.js'; console.log(JSON.stringify(SHARE))"],
                                  cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True).stdout)
SPRITE = (ROOT / "public/design/nwebos-icons.svg").read_text("utf-8")
DESK = ["portfolio", "music", "blog", "chirp", "writing", "mines"]


def icon(key, size):
    body = re.search(rf'<symbol id="i-{key}" viewBox="([^"]+)"[^>]*>(.*?)</symbol>', SPRITE, re.S)
    return f'<svg width="{size}" height="{size}" viewBox="{body[1]}" shape-rendering="crispEdges">{body[2]}</svg>'


def page(card, lang):
    c = card[lang]
    others = "".join(f"<i>{icon(k, 64)}</i>" for k in DESK if k != card["icon"])
    return f"""<!doctype html><html lang="{lang}"><meta charset="utf-8"><base href="{(ROOT / 'public').as_uri()}/"><style>
*{{box-sizing:border-box;margin:0}}
body{{width:1200px;height:630px;overflow:hidden;position:relative;font-family:Tahoma,Verdana,sans-serif;color:#16213d;background:url(design/desktop/meadow.webp) 40% 72%/cover}}
.icons{{position:absolute;left:42px;top:40px;height:500px;display:grid;align-content:space-between}} .icons i{{display:block;filter:drop-shadow(0 2px 2px #0005)}} .icons svg{{display:block}}
.win{{position:absolute;left:164px;top:62px;width:972px;height:440px;padding:0 6px 6px;border-radius:14px 14px 0 0;background:#2058c8;box-shadow:0 18px 40px #04143c80;display:grid;grid-template-rows:60px 1fr}}
.bar{{display:flex;align-items:center;gap:14px;padding:0 8px 0 12px;margin:0 -6px;border-radius:14px 14px 0 0;background:linear-gradient(#3f86ee,#225fd3 18%,#1c53c2 78%,#15409c);color:#fff;font:700 28px Tahoma,sans-serif;text-shadow:1px 2px 1px #0a245e}}
.bar span{{flex:1}} .bar b{{width:42px;height:42px;border:2px solid #fff;border-radius:7px;display:grid;place-items:center;background:linear-gradient(#5c97f2,#2a63cf)}} .bar b:last-child{{background:linear-gradient(#f0805c,#cf3a16)}}
.bar svg{{display:block}}
.pane{{background:#fff;display:grid;grid-template-columns:300px 1fr;align-items:center}}
.pic{{height:100%;display:grid;place-items:center;background:#ece9d8;border-right:2px solid #cfcab4}}
.text{{padding:0 44px}} h1{{font:700 {c.get('size', 88)}px/1.12 Tahoma,sans-serif;color:#1d4fb8;letter-spacing:-.02em;text-wrap:balance}} p{{font-size:36px;line-height:1.32;margin-top:20px;text-wrap:balance}}
.task{{position:absolute;inset:auto 0 0;height:72px;background:linear-gradient(#3f86ee,#245edb 14%,#245edb 82%,#1b469f);display:flex;align-items:center}}
.start{{height:72px;display:flex;align-items:center;gap:14px;padding:0 44px 0 24px;border-radius:0 22px 22px 0;background:linear-gradient(#5fb554,#3a9130 20%,#2f7f27 80%,#24651d);color:#fff;font:italic 700 36px Tahoma,sans-serif;text-shadow:2px 2px 2px #143c10}}
.addr{{margin-left:auto;padding-right:32px;color:#fff;font-size:30px}}
</style><div class="icons">{others}</div>
<div class="win"><div class="bar">{icon(card['icon'], 32)}<span>{c['window']}</span><b><svg width="20" height="20" viewBox="0 0 10 10"><path fill="#fff" d="M1 7h6v2H1z"/></svg></b><b><svg width="20" height="20" viewBox="0 0 10 10"><path fill="#fff" d="M0 0h10v10H0zM1 3h8v6H1z" fill-rule="evenodd"/></svg></b><b><svg width="20" height="20" viewBox="0 0 10 10"><path stroke="#fff" stroke-width="2" d="M1 1l8 8M9 1L1 9"/></svg></b></div>
<div class="pane"><div class="pic">{icon(card['icon'], 208)}</div><div class="text"><h1>{c['head']}</h1><p>{c['line']}</p></div></div></div>
<div class="task"><div class="start">{icon('cat', 48)}NwebOS</div><div class="addr">nwebnotfound.dev</div></div></html>"""


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        view = browser.new_page(viewport={"width": 1200, "height": 630})
        draft = ROOT / "public/design/share/.draft.html"
        for key, card in CARDS.items():
            for lang in ("de", "en"):
                draft.write_text(page(card, lang), "utf-8")
                view.goto(draft.as_uri())
                view.evaluate("document.fonts.ready")
                over = view.evaluate("[...document.querySelectorAll('.text')].some(e=>e.scrollWidth>e.clientWidth||e.offsetHeight>360)")
                assert not over, (key, lang, "text does not fit")
                view.screenshot(path=str(OUT / f"{key}-{lang}.jpg"), type="jpeg", quality=88)
        draft.unlink()
        browser.close()

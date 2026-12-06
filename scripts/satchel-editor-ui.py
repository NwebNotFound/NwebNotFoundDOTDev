"""Browser regression and review captures for the loopback Satchel editor."""
from pathlib import Path
import os
import re
import sys
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


def layout(page, width):
    assert page.evaluate("document.documentElement.scrollWidth") == width
    assert page.evaluate("Array.from(document.images).every(image => image.complete && image.naturalWidth)")
    expect(page.get_by_role("heading", name="Beutel-Editor")).to_be_visible()


def capture(page, name):
    if output := os.environ.get("SATCHEL_SCREENS_DIR"):
        path = Path(output)
        path.mkdir(parents=True, exist_ok=True)
        page.evaluate("document.fonts.ready")
        page.screenshot(path=path / (name + ".png"), full_page=True)


def exercise(browser, base, width):
    context = browser.new_context(viewport={"width": width, "height": 850}, has_touch=width == 375)
    context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    response = page.goto(base, wait_until="networkidle")
    assert response.status == 200
    assert context.request.post(base).status == 404
    assert context.request.get(base + "/api/mc-gacha/admin").status == 404
    layout(page, width)

    page.get_by_role("button", name="Preis bearbeiten", exact=True).click()
    capture(page, f"satchel-overview-{width}")
    page.get_by_label("Preis pro Zug (CP)").fill("450")
    page.get_by_label("Rabatt 10er-Zug (%)").fill("12,5")
    page.locator(".price").get_by_role("button", name="Übernehmen").click()
    expect(page.locator(".satchel-name")).to_contain_text("3.937,5 CP")
    expect(page.get_by_text("Reset montags um 18:00 · Europe/Berlin")).to_be_visible()

    page.get_by_role("button", name="Quoten pro Stufe bearbeiten").click()
    page.get_by_text("C (%)", exact=True).locator("input").fill("34,9999")
    page.locator(".split").get_by_role("button", name="Übernehmen").click()
    expect(page.get_by_role("alert")).to_contain_text("genau 100 %")
    expect(page.get_by_role("button", name="Entwurf speichern")).to_be_disabled()
    page.get_by_role("button", name="Quoten pro Stufe bearbeiten").click()
    page.get_by_text("C (%)", exact=True).locator("input").fill("35")
    page.locator(".split").get_by_role("button", name="Übernehmen").click()

    page.get_by_role("button", name="Im Pool ansehen").first.click()
    expect(page.locator("#row-miner-helmet input[type=checkbox]")).to_be_focused()
    if width == 375:
        page.locator(".picker > summary").tap()
    page.get_by_label("Items und Gruppen suchen").fill("eichenstamm")
    page.get_by_role("button", name="Eichenstamm hinzufügen", exact=True).click()
    page.get_by_role("button", name="Holz hinzufügen (6 Items)").click()
    expect(page.get_by_role("button", name="Holz hinzufügen (0 Items)")).to_be_disabled()
    expect(page.locator("#row-oak_log")).to_have_count(1)
    expect(page.locator("#row-spruce_log")).to_contain_text("Gruppe Holz")
    expect(page.locator("#row-spruce_log select")).to_have_value("C")

    oak = page.locator("#row-oak_log")
    oak.get_by_label("Gewicht").fill("3")
    oak.get_by_label("Menge").fill("4")
    oak.get_by_role("button", name="Eichenstamm übernehmen").click()
    expect(oak.get_by_label("Gewicht")).to_have_value("3")
    expect(oak).to_contain_text("16 WP")
    page.get_by_role("checkbox", name="Fichtenstamm auswählen").check()
    page.get_by_role("checkbox", name="Birkenstamm auswählen").check()
    expect(page.locator(".bulk")).to_contain_text("2 ausgewählt")
    page.locator(".bulk").get_by_label("Menge").fill("6")
    page.locator(".bulk").get_by_role("button", name="Übernehmen").click()
    expect(page.locator("#row-spruce_log").get_by_label("Menge")).to_have_value("6")
    page.get_by_label("Items und Gruppen suchen").fill("holz")
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_load_state("networkidle")
    layout(page, width)
    capture(page, f"satchel-pool-{width}")

    page.get_by_role("button", name="Vorschau & Test").click()
    page.get_by_label("Simulierte Züge").select_option("100")
    page.get_by_role("button", name="Simulieren").click()
    expect(page.locator(".test-report")).to_contain_text("Median")
    counts = page.locator(".test-report .odds-grid strong").all_text_contents()
    assert sum(map(int, counts)) == 100
    expect(page.locator(".probabilities")).to_contain_text("Eichenstamm")

    page.get_by_role("button", name="Entwurf speichern").click()
    expect(page.get_by_role("status")).to_have_text("Entwurf lokal gespeichert.")
    page.reload(wait_until="networkidle")
    expect(page.locator(".satchel-name")).to_contain_text("450 CP")
    page.get_by_role("button", name="Verlauf").click()
    expect(page.locator(".tile ol")).to_contain_text("Miner’s Delight gespeichert")
    page.get_by_role("button", name="Übersicht", exact=True).click()
    page.get_by_role("button", name="Grunddaten bearbeiten").click()
    page.get_by_role("textbox", name="Name", exact=True).fill('<img src=x onerror="alert(1)">')
    page.locator(".basics").get_by_role("button", name="Übernehmen").click()
    expect(page.locator(".satchel-name h2")).to_contain_text('<img src=x onerror="alert(1)">')
    expect(page.locator('img[src="x"]')).to_have_count(0)
    page.get_by_role("button", name="Verwerfen").click()
    expect(page.locator(".satchel-name h2")).to_contain_text("Miner’s Delight")
    expect(page.get_by_role("button", name=re.compile("veröffentlichen", re.I))).to_have_count(0)
    assert not errors, errors
    context.close()
    print(f"Satchel editor browser flow passed at {width}px", flush=True)


base_url = sys.argv[1]
assert urlparse(base_url).hostname == "127.0.0.1"
with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    for viewport in (1280, 375):
        exercise(browser, base_url, viewport)
    browser.close()

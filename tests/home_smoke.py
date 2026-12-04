"""Desktop/mobile homepage regression against a running Bun server."""
import argparse
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--base", default="http://127.0.0.1:3000")
parser.add_argument("--screenshots", type=Path)
opts = parser.parse_args()
args = ["--no-zygote", "--ignore-gpu-blocklist", "--in-process-gpu", "--use-gl=angle",
        "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("NEON_TEST_CHROMIUM"), args=args)
    for name, width, height in [("Desktop", 1440, 900), ("Mobil", 390, 844)]:
        page = browser.new_page(viewport={"width": width, "height": height})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script("localStorage.setItem('ns-graphics-v6',JSON.stringify({backend:'webgl2',showFPS:false}))")
        page.goto(opts.base)
        landing = page.locator(".landing")
        expect(landing.get_by_role("heading", level=1)).to_contain_text("die Arena")
        expect(page.locator("#modeSelect")).to_have_count(0)
        expect(page.locator("#onlineMount")).to_have_count(0)
        expect(page.locator(".mapcard")).to_have_count(0)
        assert page.locator(".landing-scene img").evaluate("img => img.complete && img.naturalWidth === 1550")
        assert page.locator("#overlay").evaluate("el => el.scrollWidth <= el.clientWidth")
        if opts.screenshots:
            opts.screenshots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(opts.screenshots / f"Neon-Strike-Startseite-{name}.png"))
        landing.get_by_role("button", name="Solo spielen").click()
        expect(page.get_by_role("button", name="Match starten")).to_be_visible()
        expect(page.locator("#modeSelect option")).to_have_count(6)
        page.locator("[data-home=home]").first.click()
        landing.get_by_role("button", name="Multiplayer").click()
        expect(page.locator("#onlineMount")).to_be_visible()
        page.locator("[data-home=home]").first.click()
        landing.get_by_role("button", name="21 Karten").click()
        expect(page.locator(".mapcard")).to_have_count(21)
        page.locator("[data-home=home]").first.click()
        landing.get_by_role("button", name="15 Waffen").click()
        expect(page.locator(".armoryGrid article")).to_have_count(15)
        page.locator("[data-home=controls]").click()
        expect(page.get_by_role("heading", name="Tastatur")).to_be_visible()
        page.locator(".keyGrid button").first.click()
        page.keyboard.press("U")
        expect(page.locator(".keyGrid button").first).to_have_text("U")
        page.get_by_role("button", name="Standard wiederherstellen").click()
        expect(page.locator(".keyGrid button").first).to_have_text("W")
        page.locator("[data-home=home]").first.click()
        landing.get_by_role("button", name="100 Battle Royale").click()
        expect(page.locator("#modeSelect")).to_have_value("royale")
        assert not errors, errors
        print(f"{name}: Startseite, Artwork, Links, Tastatur und Battle-Royale-Einstieg geprüft")
        page.close()
    browser.close()

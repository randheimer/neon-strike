"""Browser QA for the revised cards, local image assets and arena selection."""
import argparse
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("--base",default="http://127.0.0.1:3000")
parser.add_argument("--screenshots",type=Path)
opts=parser.parse_args()
args=["--no-zygote","--ignore-gpu-blocklist","--in-process-gpu","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get("NEON_TEST_CHROMIUM"),args=args)
    for name,w,h in [("Desktop",1440,900),("Mobil",390,844)]:
        page=browser.new_page(viewport={"width":w,"height":h})
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.add_init_script("localStorage.setItem('ns-graphics-v6',JSON.stringify({backend:'webgl2',showFPS:false}))")
        page.goto(opts.base)
        page.locator("[data-home=maps]").first.click()
        expect(page.get_by_role("heading",name="Kartenbibliothek")).to_be_visible()
        expect(page.locator("[data-map]")).to_have_count(21)
        page.locator('[data-map="18"]').click()
        expect(page.locator(".map-inspection h2")).to_have_text("Docklands")
        expect(page.locator(".map-inspection img")).to_have_attribute("src","/assets/maps/docklands.jpg")
        page.wait_for_function("document.querySelector('.map-inspection img')?.naturalWidth === 1550")
        assert page.locator("#overlay").evaluate("el=>el.scrollWidth<=el.clientWidth")
        page.locator("#overlay").evaluate("el=>el.scrollTop=0")
        if opts.screenshots:
            opts.screenshots.mkdir(parents=True,exist_ok=True)
            page.screenshot(path=str(opts.screenshots/f"Neon-Strike-Kartenbibliothek-{name}.png"))
        page.locator('[data-map="19"]').click()
        expect(page.locator(".map-inspection h2")).to_have_text("Crossroads")
        page.get_by_role("button",name="Zur Match-Auswahl").click()
        expect(page.locator(".featureBottom h2")).to_have_text("Crossroads")
        expect(page.get_by_role("button",name="Match starten")).to_be_visible()
        page.locator("[data-home=maps]").first.click()
        page.locator("[data-filter=br]").click()
        expect(page.locator("[data-map]")).to_have_count(1)
        page.locator('[data-map="20"]').click()
        expect(page.locator(".map-inspection h2")).to_have_text("Frontier Island")
        page.get_by_role("button",name="Zur Match-Auswahl").click()
        expect(page.locator("#modeSelect")).to_have_value("royale")
        assert not errors,errors
        print(f"{name}: 21 Karten, 3 neue Ansichten, Filter und Übergabe an Spielmenü bestätigt")
        page.close()
    browser.close()


"""Browser checks for the online name gate and lobby on desktop and mobile."""
import argparse
import os

from playwright.sync_api import expect, sync_playwright
from browser_smoke import browser_settings


def open_online(page, url):
    browser_settings(page, "webgl2")
    page.goto(url, wait_until="domcontentloaded")
    page.locator("[data-home='online']").first.click()
    expect(page.locator("[data-net-screen='network']")).to_be_visible()


def check_gate(page, display_name):
    gate = page.locator("[data-net-connect]")
    expect(gate).to_be_visible()
    expect(page.locator("[data-net-page], [data-net-create], [data-net-join], [data-net-rooms]")).to_have_count(0)
    name = gate.get_by_role("textbox", name="Spielername")
    if display_name:
        expect(name).to_have_value(display_name)
    else:
        expect(name).to_have_value("")
    return name


def join_hub(page, name):
    check_gate(page, "").fill(name)
    page.locator("[data-net-connect-submit]").click()
    expect(page.locator("[data-net-screen='rooms']")).to_be_visible()
    expect(page.locator("[data-net-rooms]")).to_be_visible()
    expect(page.locator("[data-net-join]")).to_be_visible()


def check_lobbies(browser, url):
    desktop = browser.new_context(viewport={"width": 960, "height": 700})
    mobile = browser.new_context(viewport={"width": 390, "height": 780}, is_mobile=True, has_touch=True, device_scale_factor=1)
    host, guest = desktop.new_page(), mobile.new_page()
    errors = []
    for page in [host, guest]:
        page.on("pageerror", lambda error: errors.append(str(error)))
        open_online(page, url)
    name = check_gate(host, "")
    name.fill("  ")
    host.locator("[data-net-connect-submit]").click()
    expect(host.locator("[data-net-error]")).to_contain_text("2 bis 24")
    expect(host.locator("[data-net-screen='rooms']")).to_have_count(0)
    name.fill("Lobby Host")
    name.press("Enter")
    expect(host.locator("[data-net-screen='rooms']")).to_be_visible()
    expect(host.locator("[data-net-status]")).to_contain_text("Lobby Host")
    join_hub(guest, "Lobby Gast")
    bad = guest.locator("[data-net-join]")
    bad.get_by_label("Lobby-Code").fill("ZZZZZZZZZZ")
    bad.get_by_role("button", name="Beitreten").click()
    expect(guest.locator("[data-net-error]")).to_contain_text("Lobby nicht gefunden")
    expect(guest.locator("[data-net-screen='rooms']")).to_be_visible()
    expect(guest.locator("[data-net-lobby]")).to_have_count(0)

    def create(name, private):
        host.locator("[data-net-open-create]").click()
        form = host.locator("[data-net-create]")
        form.get_by_label("Lobbyname").fill(name)
        if private:
            form.get_by_role("checkbox").check()
        form.locator("[data-net-create-submit]").click()
        expect(host.locator("[data-net-lobby]")).to_contain_text(name)
        return host.locator("[data-net-room-code-text]").inner_text()

    def leave():
        for page in [guest, host]:
            page.locator("[data-net-act='leave']").click()
            expect(page.locator("[data-net-screen='rooms']")).to_be_visible()

    create("Test Public", False)
    guest.locator("[data-net-act='refresh']").click()
    public_card = guest.locator("[data-net-rooms] li").filter(has_text="Test Public")
    expect(public_card).to_contain_text("/")
    public_card.get_by_role("button", name="Beitreten").click()
    expect(guest.locator("[data-net-lobby]")).to_contain_text("Test Public")
    expect(host.locator("[data-net-lobby]")).to_contain_text("Lobby Gast")
    expect(guest.locator("[data-map-picker='host'], [data-net-act='start']")).to_have_count(0)
    expect(host.locator("[data-map-picker='host'], [data-net-act='start']")).to_have_count(2)
    assert guest.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Mobile lobby overflows viewport"
    leave()

    code = create("Test Private", True)
    guest.locator("[data-net-act='refresh']").click()
    expect(guest.locator("[data-net-rooms]")).to_contain_text("keine öffentliche")
    bad.get_by_label("Lobby-Code").fill(code.lower())
    bad.get_by_role("button", name="Beitreten").click()
    expect(guest.locator("[data-net-lobby]")).to_contain_text("Test Private")
    guest.reload(wait_until="domcontentloaded")
    guest.locator("[data-home='online']").first.click()
    check_gate(guest, "Lobby Gast").press("Enter")
    expect(guest.locator("[data-net-lobby]")).to_contain_text("Test Private")
    leave()
    assert not errors, errors
    desktop.close()
    mobile.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://127.0.0.1:3000")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.environ.get("NEON_TEST_CHROMIUM"),
            args=["--no-zygote", "--ignore-gpu-blocklist", "--in-process-gpu", "--use-gl=angle",
                  "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        check_lobbies(browser, args.base)
        browser.close()
    print("Lobby PASS: name gate, mobile, public join, code join, host controls and reconnect")


if __name__ == "__main__":
    main()

r"""Browser fixtures. Optional dependency: pip install playwright; playwright install chromium.

Run after 'bun run dev': python tests/browser_smoke.py --base http://127.0.0.1:3000
Test original only: python tests/browser_smoke.py --original backup/neon-strike-arena-10.8\(1\).html
"""
import argparse
import re
import os
import pathlib
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def browser_settings(page, backend):
    page.add_init_script(
        f"localStorage.setItem('ns-graphics-v6',JSON.stringify({{backend:{backend!r},fps:60,scale:0.65,shadows:false}}));"
    )


def capture(page, output, name):
    if output:
        page.screenshot(path=str(output / (name + ".png")))


def nav_home(page):
    nav = page.locator("[data-home='home']").first
    if nav.is_visible():
        nav.click()


def offline(browser, url, backend, output, allow_fallback=False):
    context = browser.new_context(viewport={"width": 1280, "height": 800})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    browser_settings(page, backend)
    page.goto(url, wait_until="domcontentloaded")
    expect(page.locator("#menu").get_by_role("heading", level=1)).to_contain_text(re.compile(r"STRIKE|Rein in"), timeout=20000)
    game_canvas = page.locator("#world")
    expect(game_canvas).to_be_visible()
    play_tab = page.locator("[data-home='play']").first
    if not page.locator(".rendererTag").first.is_visible() and play_tab.is_visible():
        play_tab.click()
    renderer = page.locator(".rendererTag").first.inner_text(timeout=12000)
    nav_home(page)
    print(f"Renderer requested={backend}, actual={renderer}")
    if backend != "auto" and not allow_fallback:
        assert backend.lower().replace(" ", "") in renderer.lower().replace(" ", ""), renderer
    if allow_fallback:
        assert renderer.lower().replace(" ", "") in {backend.lower(), "webgl2", "software"}, renderer
    capture(page, output, f"{backend}-home")

    page.locator("[data-home='maps']").first.click()
    expect(page.locator("[data-map]")).to_have_count(21)
    expect(page.get_by_text("Foundry", exact=True)).to_be_visible()
    page.locator("[data-filter='br']").click()
    expect(page.locator("[data-map]")).to_have_count(1)
    expect(page.get_by_text("Frontier Island", exact=True)).to_be_visible()
    capture(page, output, f"{backend}-maps")

    nav_home(page)
    # The original combined play and home; migrated builds may put play on its own tab.
    play = page.locator("[data-home='play']").first
    if play.is_visible():
        play.click()
    expect(page.locator("#modeSelect option")).to_have_count(6)
    page.locator("#modeSelect").select_option("survival")
    page.locator("[data-act='start']").first.click()
    expect(page.locator("#hud")).to_be_visible(timeout=12000)
    expect(page.locator("#hp")).to_contain_text("100")
    expect(page.locator("#ammo")).to_be_visible()
    capture(page, output, f"{backend}-arena")
    page.keyboard.press("Tab")
    expect(page.locator("#wheel")).to_be_visible()
    expect(page.locator("[data-wheel-cat]")).to_have_count(7)
    page.locator("[data-wheel-cat='6']").first.click(force=True)
    expect(page.locator("[data-wheel-weapon]")).to_have_count(6)
    expect(page.locator("[data-wheel-weapon='15']")).to_be_visible()
    page.keyboard.press("Escape")
    page.locator("[data-wheel-cat='3']").first.click(force=True)
    expect(page.locator("[data-wheel-weapon]")).to_have_count(3)
    expect(page.locator("[data-wheel-weapon='7']")).to_be_visible()
    capture(page, output, f"{backend}-weapon-wheel")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")  # go back a category, then close
    page.keyboard.press("Escape")  # pause gameplay
    expect(page.locator("#overlay")).to_be_visible(timeout=8000)
    page.locator("[data-act='menu']").first.click()
    play = page.locator("[data-home='play']").first
    if play.is_visible() and not page.locator("[data-quick='royale']").is_visible():
        play.click()
    page.locator("[data-quick='royale']").click()
    expect(page.locator("#botSelect")).to_be_disabled()
    expect(page.locator("#botSelect")).to_contain_text("100")
    page.locator("[data-act='start']").first.click()
    expect(page.locator("#brHUD")).to_be_visible()
    expect(page.locator("#wave")).to_contain_text("100")
    page.keyboard.press("m")
    expect(page.locator("#bigMap")).to_be_visible()
    page.keyboard.press("m")
    page.keyboard.press("Space")
    expect(page.locator("#brHUD")).to_contain_text("FALL", ignore_case=True, timeout=8000)
    capture(page, output, f"{backend}-royale")
    assert not errors, errors
    context.close()
    print("Offline PASS: start; 21 Karten; 6 Modi; Waffenrad; Battle Royale, Karte und Absprung")


def connect(page, url, name):
    browser_settings(page, "auto")
    page.goto(url, wait_until="domcontentloaded")
    page.locator("[data-home='online']").first.click(timeout=20000)
    form = page.locator("[data-net-connect]")
    expect(form).to_be_visible()
    expect(page.locator("[data-net-rooms],[data-net-join],[data-net-create],[data-net-page='stats']")).to_have_count(0)
    expect(form.locator("input[name='address']")).to_have_count(0)
    expect(form.locator("input[name='password']")).not_to_be_visible()
    form.locator("input[name='name']").fill(name)
    server = urlsplit(url)
    endpoint = f"{'wss' if server.scheme == 'https' else 'ws'}://{server.netloc}/ws"
    with page.expect_websocket(predicate=lambda socket: socket.url == endpoint):
        form.locator("button[type='submit'],input[type='submit'],button:not([type])").last.click()
    expect(page.locator("[data-net-status]")).to_contain_text(name)
    page.reload(wait_until="domcontentloaded")
    page.locator("[data-home='online']").first.click(timeout=20000)
    expect(form.locator("input[name='name']")).to_have_value(name)
    expect(page.locator("[data-net-rooms],[data-net-join],[data-net-create]")).to_have_count(0)
    with page.expect_websocket(predicate=lambda socket: socket.url == endpoint):
        form.locator("button[type='submit'],input[type='submit'],button:not([type])").last.click()
    expect(page.locator("[data-net-status]")).to_contain_text(name)
    expect(page.locator("[data-net-rooms]")).to_be_visible()
    expect(page.locator("[data-net-join]")).to_be_visible()


def online(browser, url, output):
    context_a = browser.new_context(viewport={"width": 1100, "height": 720})
    context_b = browser.new_context(viewport={"width": 1100, "height": 720})
    a, b = context_a.new_page(), context_b.new_page()
    errors = []
    sent_by_page = {a: [], b: []}
    received_by_page = {a: [], b: []}
    def watch(page, socket):
        print("Browser opened", socket.url)
        socket.on("framesent", lambda payload: sent_by_page[page].append(payload))
        socket.on("framereceived", lambda payload: received_by_page[page].append(payload))
    for page in [a, b]:
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("websocket", lambda socket, page=page: watch(page, socket))
    connect(a, url, "Test Alpha")
    b.add_init_script("""(() => {
      const send = WebSocket.prototype.send;
      const test = window.neonMotionTest = { delay: 0, firstForwardQueued: 0, firstForwardSent: 0 };
      WebSocket.prototype.send = function(data) {
        if (!test.delay || !(data instanceof ArrayBuffer || ArrayBuffer.isView(data))) return send.call(this, data);
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (bytes.length !== 22 || bytes[0] !== 0x11) return send.call(this, data);
        const forward = !!(bytes[6] & 1);
        if (forward && !test.firstForwardQueued) test.firstForwardQueued = performance.now();
        setTimeout(() => {
          if (this.readyState !== WebSocket.OPEN) return;
          if (forward && !test.firstForwardSent) test.firstForwardSent = performance.now();
          send.call(this, data);
        }, test.delay);
      };
    })()""")
    connect(b, url + ("&" if "?" in url else "?") + "motion-debug=1", "Test Bravo")
    a.locator("[data-net-open-create]").click()
    create_form = a.locator("[data-net-create]")
    expect(create_form).to_be_visible()
    picker = create_form.locator("[data-map-picker='create']")
    create_form.locator("select[name='mode']").select_option("royale")
    expect(picker.locator("summary")).to_contain_text("Frontier Island")
    picker.locator("summary").click()
    expect(picker.locator("[data-lobby-map]")).to_have_count(1)
    create_form.locator("select[name='mode']").select_option("timed")
    picker.locator("summary").click()
    expect(picker.locator("[data-lobby-map]")).to_have_count(20)
    expect(picker.locator(".ns-map-option img").first).to_be_visible()
    expect(picker.locator(".ns-map-option svg").first).to_be_visible()
    capture(a, output, "online-map-picker")
    picker.locator("[data-lobby-map]").filter(has_text="Crossroads").click()
    expect(picker.locator("summary")).to_contain_text("Crossroads")
    create_form.get_by_role("button", name="Lobby erstellen").click()
    lobby = a.locator("[data-net-lobby]")
    expect(lobby).to_contain_text("Test Alpha", timeout=12000)
    host_picker = lobby.locator("[data-map-picker='host']")
    expect(host_picker.locator("summary")).to_contain_text("Crossroads")
    host_picker.locator("summary").click()
    host_picker.locator("[data-lobby-map]").filter(has_text="Sector 09").first.click()
    expect(host_picker.locator("summary")).to_contain_text("Sector 09")
    b.locator("[data-net-act='refresh']").click()
    b.locator("[data-net-rooms] [data-room-code]").first.click(timeout=12000)
    expect(lobby).to_contain_text("Test Bravo")
    lobby_chat = a.locator("[data-net-chat-form]")
    lobby_chat.locator("input").fill("Nachricht von Alpha")
    lobby_chat.get_by_role("button", name="Senden").click()
    expect(b.locator("[data-net-chat]")).to_contain_text("Nachricht von Alpha")
    capture(a, output, "online-lobby")
    a.locator("[data-net-act='ready']").click()
    b.locator("[data-net-act='ready']").click()
    expect(lobby.get_by_text("Bereit", exact=True)).to_have_count(2)
    a.locator("[data-net-act='start']").click(timeout=15000)
    for page in [a, b]:
        expect(page.locator("[data-net-act='enter']")).to_be_visible(timeout=20000)
    for page in [a, b]:
        page.bring_to_front()
        page.locator("[data-net-act='enter']").first.click(timeout=15000)
        expect(page.locator("#onlineInfo")).to_be_visible(timeout=12000)
        expect(page.locator("#hud")).to_be_visible()
    b.bring_to_front()
    if output and b.evaluate("document.pointerLockElement?.id === 'world'"):
        # Look slightly toward the arena floor before taking its illustrative frame.
        b.evaluate("document.dispatchEvent(new MouseEvent('mousemove', {movementY: 135, movementX: 0}))")
    capture(b, output, "online-match")
    b.keyboard.down("w")
    sample = b.evaluate("""() => new Promise(resolve => {
      const hp = document.getElementById('hp');
      const ammo = document.getElementById('ammo');
      const observed = new MutationObserver(list => mutations += list.length);
      let mutations = 0, last = 0, gaps = [], start = performance.now();
      observed.observe(hp, {childList:true});
      observed.observe(ammo, {childList:true});
      function frame(now) {
        if (last) gaps.push(now - last);
        last = now;
        if (performance.now() - start < 1000) requestAnimationFrame(frame);
        else {
          observed.disconnect();
          gaps.sort((a,b) => a-b);
          resolve({frames:gaps.length, p95ms:gaps[Math.floor(gaps.length * .95)], hudMutations:mutations});
        }
      }
      requestAnimationFrame(frame);
    })""")
    b.keyboard.up("w")
    print(f"Online frame sample: {sample}")
    assert sample["hudMutations"] < 6, "Unchanged HP/ammo queued redundant UI updates"
    assert any(isinstance(frame, bytes) and len(frame) == 22 and frame[0] == 0x11 and frame[6] & 1
               for frame in sent_by_page[b]), "No Forward input frame sent by Chromium"
    assert all(any(isinstance(frame, bytes) and frame[0] == 0x12 for frame in received_by_page[page])
               for page in [a, b]), "No binary snapshot received by Chromium"
    b.wait_for_function("""() => {
      const d = JSON.parse(document.querySelector('#onlineInfo').dataset.motion || '{}');
      return d.active && d.phase === 'ground' && window.neonMotionTest;
    }""")
    b.wait_for_timeout(350)
    b.evaluate("""() => {
      const test = window.neonMotionTest;
      test.before = JSON.parse(document.querySelector('#onlineInfo').dataset.motion);
      test.delay = 650;
    }""")
    b.keyboard.down("w")
    b.wait_for_function("""() => {
      const test = window.neonMotionTest;
      const m = JSON.parse(document.querySelector('#onlineInfo').dataset.motion);
      if (!test.firstForwardSent && Math.hypot(m.x-test.before.x,m.z-test.before.z) > .075) {
        test.firstLocalMove = performance.now();
        return true;
      }
      return false;
    }""", timeout=2500)
    b.keyboard.up("w")
    b.wait_for_function("() => window.neonMotionTest.firstForwardSent > 0", timeout=2500)
    timings = b.evaluate("""() => {
      const t = window.neonMotionTest;
      return {localBeforeWireMs: Math.round(t.firstForwardSent - t.firstLocalMove), queuedToWireMs: Math.round(t.firstForwardSent - t.firstForwardQueued)};
    }""")
    assert timings["localBeforeWireMs"] > 0, timings
    print(f"Online movement under artificial delay: {timings}")
    b.keyboard.press("o")
    expect(b.locator("#onlineScore")).to_contain_text("Test Alpha", timeout=12000)
    assert not errors, errors
    context_a.close()
    context_b.close()
    print("Online PASS: zwei Chromium-Kontexte, Lobby, Chat, Join, Ready, Start, Bewegungsframes und Scoreboard")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://127.0.0.1:3000")
    parser.add_argument("--original", type=pathlib.Path)
    parser.add_argument("--backend", choices=["auto", "webgpu", "webgl2", "software"], default="auto")
    parser.add_argument("--online", action="store_true")
    parser.add_argument("--allow-fallback", action="store_true", help="Renderer-Fallback akzeptieren, z. B. ohne WebGPU-Unterstützung")
    parser.add_argument("--screenshots", type=pathlib.Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    url = args.original.resolve().as_uri() if args.original else args.base
    settings = ["--no-zygote", "--ignore-gpu-blocklist", "--in-process-gpu", "--use-gl=angle",
                "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    if args.backend == "webgpu":
        settings.extend(["--enable-unsafe-webgpu", "--use-webgpu-adapter=swiftshader"])
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("NEON_TEST_CHROMIUM"),
            args=settings,
        )
        offline(browser, url, args.backend, args.screenshots, args.allow_fallback)
        if args.online and not args.original:
            online(browser, url, args.screenshots)
        browser.close()


if __name__ == "__main__":
    main()

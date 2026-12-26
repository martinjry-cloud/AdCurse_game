"""ID mobile and invitation smoke tests. Uses temporary data, no public server."""
import os
import re
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def exercise(browser, url, env, width):
    code = subprocess.check_output(
        ["node", "admin.js", "--id", "invite"], cwd=ROOT, env=env, text=True
    ).split()[1]
    page = browser.new_page(viewport={"width": width, "height": 760}, has_touch=True)
    errors, requests = [], []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda req: requests.append((req.url, req.post_data or "")))
    page.set_default_timeout(6000)

    def tap(name):
        page.locator(f'[data-a="{name}"]').first.tap()

    def check():
        text = page.locator("body").inner_text().replace("한국판", "")
        assert not re.search(r"[가-힣]|undefined|NaN|\$\{", text), text
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not errors, errors

    page.goto(url)
    page.locator("a.market").click()
    expect(page.locator("html")).to_have_attribute("lang", "id-ID")
    page.locator("#code").fill(code)
    page.locator("#entry button").tap()
    expect(page.locator(".cards")).to_be_visible()
    check()
    tap("join:0")
    expect(page.locator(".hit")).to_be_visible()
    expect(page.locator("[data-a=portrait]")).to_have_count(0)
    tap("edit")
    page.locator("dialog select").first.select_option("1")
    expect(page.locator("#preview")).to_contain_text("#SinyalNgebut")
    memo = "catatan-pribadi-1987"
    page.locator('dialog input[type=text]').first.fill(memo)
    tap("save")
    expect(page.locator(".play .topic")).to_have_attribute("data-topic", "1")
    tap("place:0")
    tap("strike")
    expect(page.locator("#counter")).to_have_text("1 ketukan")
    tap("settings")
    page.locator("#theme").select_option("light")
    page.locator("#tz").select_option("WIT")
    expect(page.locator("#resetTime")).to_contain_text("02.00 WIT")
    check()
    tap("close")
    tap("items")
    tap("rental")
    page.locator('[data-tier="2"]').tap()
    page.locator('[data-borrow="violet"]').tap()
    expect(page.locator("body")).to_have_class(re.compile(r"rental-violet"))
    page.keyboard.press("Escape")
    tap("items")
    tap("audio")
    page.locator("[data-audio=decline]").tap()
    expect(page.locator("dialog")).not_to_be_visible()
    expect(page.locator('[data-a="place:0"]')).to_be_disabled()
    tap("items")
    tap("audio")
    page.locator("[data-audio=accept]").tap()
    expect(page.locator("[data-audio=cancel]")).to_be_visible()
    page.locator(".hit").evaluate("hit => hit.click()")
    expect(page.locator("dialog")).not_to_be_visible(timeout=8000)
    expect(page.locator('[data-a="place:0"]')).to_be_enabled()
    expect(page.locator("#counter")).to_have_text("1 ketukan")
    check()
    tap("board")
    page.locator("#message").select_option(index=1)
    tap("post")
    expect(page.locator("article")).to_be_visible()
    check()
    tap("rank")
    page.locator("#publish").check()
    page.locator("#region").select_option("2")
    tap("region")
    expect(page.locator("dialog .rank")).to_contain_text("Bandung")
    check()
    tap("close")
    tap("results")
    expect(page.locator("main")).to_contain_text("00.00 WIB")
    check()
    tap("home")
    tap("join:1")
    tap("copy")
    expect(page.locator(".play .topic")).to_have_attribute("data-topic", "1")
    assert memo not in page.locator("body").inner_text()
    for _ in range(70):  # A deep iron nail can take up to 64 pulls.
        if page.locator(".hit").get_attribute("data-a") != "strike":
            break
        page.locator(".hit").evaluate("hit=>hit.click()")
        page.wait_for_timeout(130)
    expect(page.locator("#counter")).to_have_text("Pulih!")
    check()
    page.reload()
    expect(page.locator("body")).to_have_class(re.compile(r"rental-violet"))
    expect(page.locator("body")).to_have_class(re.compile(r"theme-light"))
    tap("settings")
    tap("eraseAsk")
    tap("erase")
    expect(page.locator("#entry")).to_be_visible()
    check()
    assert not page.evaluate("Object.keys(localStorage).some(x=>x.startsWith('note-'))")
    assert all(u.startswith(url + "/") and memo not in body for u, body in requests)
    assert all(u != url + "/api" for u, body in requests if code in body)
    page.close()
    print("PASS ID invitation, profile, tags, rentals, audio, restoration, erase", width)


def main():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        env = dict(os.environ, TRIAL_REWARDS="1", ID_TEST_AUDIO="1", ENABLE_ID="1",
                   DB=str(Path(tmp) / "game.sqlite"), BACKUP_DIR="", PORT=str(port),
                   SECURE_COOKIE="0", HOST="127.0.0.1")
        server = subprocess.Popen(["node", "server.js"], cwd=ROOT, env=env)
        try:
            for _ in range(60):
                try:
                    with urlopen(url + "/healthz", timeout=1) as response:
                        if response.read() == b"ok":
                            break
                except OSError:
                    time.sleep(.05)
            else:
                raise RuntimeError("Local test server failed")
            browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
            for width in (320, 390, 1180):
                exercise(browser, url, env, width)
            browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)


if __name__ == "__main__":
    main()

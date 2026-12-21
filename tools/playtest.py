"""Optional local smoke test. Requires Python Playwright and Chromium."""
import os
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def play(browser, url, env, mobile):
    code = subprocess.check_output(
        ["node", "admin.js", "invite"], cwd=ROOT, env=env, text=True
    ).split()[1]
    page = browser.new_page(
        viewport={"width": 390 if mobile else 1240, "height": 844},
        has_touch=mobile,
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(4000)
    page.goto(url)
    page.locator("#code").fill(code)
    page.locator("#entry button").click()

    def press(name):
        button = page.locator(f'[data-a="{name}"]').first
        button.tap() if mobile else button.click()

    if not mobile:
        press("join:1")
        expect(page.locator(".hit")).to_contain_text("저주인형으로 이동")
    press("join:0")
    expect(page.locator(".hit")).to_contain_text("일반 못 놓기")
    press("place:0")
    # Delay acknowledgement so a user can leave during the first batch.
    page.evaluate("""() => {
      const original = window.fetch;
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (JSON.parse(args[1].body).op === "hit") {
          window.fetch = original;
          document.body.dataset.holding = 'yes';
          await new Promise(resolve => window.releaseHit = resolve);
        }
        return response;
      };
    }""")
    press("strike")
    expect(page.locator("body")).to_have_attribute("data-holding", "yes")
    page.evaluate("""() => {
      document.querySelector('.hit').click();
      document.querySelector('.play [data-a="home"]').click();
      window.releaseHit();
    }""")
    expect(page.locator(".cards")).to_be_visible(timeout=3000)
    press("join:0")
    expect(page.locator("#counter")).to_have_text("2 회")
    press("edit")
    page.locator("dialog input").first.fill("local-test-note")
    press("save")
    expect(page.locator(".note")).to_have_text("local-test-note")
    press("settings")
    page.locator('dialog input[type="range"]').press("ArrowLeft")
    press("close")
    press("home")
    press("join:1")
    press("copy")
    expect(page.locator('.hit[data-a="strike"]')).to_be_visible()
    expect(page.locator("main")).not_to_contain_text("local-test-note")
    for _ in range(8):
        if page.locator("#counter").inner_text() == "정화 완료":
            break
        page.evaluate("""() => {
          for(let i=0; i<10; i++) document.querySelector('.hit').click();
        }""")
        page.wait_for_timeout(1050)
    expect(page.locator("#counter")).to_have_text("정화 완료")
    press("home")
    press("join:0")
    expect(page.locator("#counter")).to_have_text("2 회")
    expect(page.locator(".note")).to_have_text("local-test-note")
    assert not errors, errors
    page.close()
    print("PASS", "touch" if mobile else "desktop")


def main():
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as pw:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        env = dict(os.environ, DB=str(Path(directory) / "test.sqlite"),
                   PORT=str(port), HOST="127.0.0.1", SECURE_COOKIE="0", BACKUP_DIR="")
        server = subprocess.Popen(["node", "server.js"], cwd=ROOT, env=env)
        try:
            for _ in range(60):
                if server.poll() is not None:
                    raise RuntimeError("server failed")
                try:
                    with urlopen(url + "/healthz", timeout=1) as response:
                        if response.read() == b"ok":
                            break
                except OSError:
                    time.sleep(.05)
            else:
                raise RuntimeError("server timeout")
            browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
            for mobile in (False, True):
                play(browser, url, env, mobile)
            browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)


if __name__ == "__main__":
    main()

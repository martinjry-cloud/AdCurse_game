"""Optional local portrait regression test. Uses Chromium, Playwright and no real photos."""
import base64
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PHOTO = ".hit .portrait image.portrait-photo"
SAMPLE = "private-portrait-fixture.png"


@contextmanager
def game(solo):
    with tempfile.TemporaryDirectory() as directory:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        env = dict(os.environ, HOME=directory, XDG_DATA_HOME=directory, LOCALAPPDATA=directory,
                   DB=str(Path(directory) / "test.sqlite"), BACKUP_DIR="", HOST="127.0.0.1",
                   PORT=str(port), SECURE_COOKIE="0")
        command = ["node", "local.js", "--no-browser"] if solo else ["node", "server.js"]
        server = subprocess.Popen(command, env=env, cwd=ROOT, stdout=subprocess.PIPE)
        try:
            url = f"http://127.0.0.1:{port}"
            if solo:
                url = server.stdout.readline().decode().split()[-1]
                assert url.startswith("http://127.0.0.1:")
            for _ in range(60):
                try:
                    with urlopen(url + "/healthz", timeout=1) as response:
                        if response.read() == b"ok":
                            break
                except OSError:
                    time.sleep(.05)
            else:
                raise RuntimeError("game did not start")
            yield url, env
        finally:
            server.terminate()
            server.wait(timeout=5)


def play(browser, url, env, solo, mobile):
    errors = []

    def audit(route):
        request = route.request
        if request.url.startswith(url + "/"):
            path = request.url[len(url):]
            if request.method == "GET" and (
                path == "/" or (
                    len(path) < 100 and SAMPLE not in path
                    and path.split("?")[0].endswith((".webp", ".js", ".css", ".mp3"))
                )
            ):
                return route.continue_()
            if path == "/api" and request.method == "POST":
                raw = request.post_data_buffer or b""
                fields = {"op", "id", "w", "account", "code", "side", "doll", "index",
                          "count", "times", "mission", "waiting"}
                if (len(raw) < 1024 and SAMPLE.encode() not in raw
                        and request.headers.get("content-type") == "application/json"
                        and set(json.loads(raw)) <= fields):
                    return route.continue_()
        # Don't log request bodies, invitation codes or image contents.
        errors.append("unexpected request")
        route.abort()

    def open_page():
        page = browser.new_page(viewport={"width": 390 if mobile else 1240, "height": 844},
                                has_touch=mobile, service_workers="block")
        page.set_default_timeout(5000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/*", audit)
        page.goto(url)
        if not solo:
            code = subprocess.check_output(["node", "admin.js", "invite"], env=env,
                                           cwd=ROOT, text=True).split()[1]
            page.locator("#code").fill(code)
            page.locator("#entry button").click()
        expect(page.locator(".cards")).to_be_visible()
        return page

    page = open_page()

    def press(name, target=page):
        button = target.locator(f'[data-a="{name}"]').first
        button.tap() if mobile else button.click()

    def storage():
        return page.evaluate("""async () => ({
          local: {...localStorage}, session: {...sessionStorage},
          db: await indexedDB.databases(), caches: await caches.keys()
        })""")

    # A flat illustration with asymmetric features. No photo files or camera access.
    png = page.evaluate("""() => {
      const c = document.createElement("canvas"), g = c.getContext("2d");
      c.width = 520; c.height = 380;
      g.fillStyle = "#ae4b29"; g.fillRect(0,0,520,380);
      g.fillStyle = "#ffe3b6"; g.fillRect(140,45,240,290);
      g.fillStyle = "#252432"; g.fillRect(190,145,38,12); g.fillRect(288,137,24,24);
      g.beginPath(); g.arc(260,205,56,0,Math.PI); g.fill();
      return c.toDataURL("image/png");
    }""")
    fixture = {"name": SAMPLE, "mimeType": "image/png", "buffer": base64.b64decode(png.split(",")[1])}
    consent = page.locator("#portrait-consent")
    picker = page.locator("#portrait-file")
    apply = page.locator("#portrait-apply")
    portrait = page.locator(PHOTO)

    def select():
        press("portrait")
        expect(consent).not_to_be_checked()
        expect(picker).to_be_disabled()
        expect(apply).to_be_disabled()
        consent.check()
        expect(picker).to_be_enabled()
        picker.set_input_files(fixture)
        expect(apply).to_be_enabled()
        assert page.locator("dialog").evaluate("d => d.scrollWidth <= d.clientWidth + 1")

    def activate():
        select()
        apply.tap() if mobile else apply.click()
        expect(portrait).to_be_visible()
        result = portrait.get_attribute("href")
        assert result.startswith(("data:image/jpeg;base64,", "data:image/png;base64,"))
        assert result != png and png not in page.content()
        expect(page.locator(".portrait-editor")).to_have_count(0)
        return result

    def cleared():
        expect(page.locator(".portrait-photo")).to_have_count(0)
        assert not page.evaluate("() => [...document.querySelectorAll('input[type=file]')].some(i=>i.files.length)")

    press("join:0")
    press("place:0")
    before = storage()
    select()
    preview = page.locator("dialog .portrait-photo")
    original = preview.get_attribute("href")
    page.locator("#portrait-zoom").press("ArrowRight")
    zoomed = preview.get_attribute("href")
    assert zoomed != original
    page.locator(".portrait-preview").press("ArrowRight")
    assert preview.get_attribute("href") != zoomed
    page.locator("#portrait-reset").click()
    assert preview.get_attribute("href") == original
    consent.uncheck()
    expect(apply).to_be_disabled()
    expect(picker).to_be_disabled()
    cleared()
    consent.check()
    picker.set_input_files({**fixture, "buffer": b"<svg></svg>"})
    expect(page.locator("#portrait-error")).not_to_be_empty()
    expect(apply).to_be_disabled()
    cleared()
    picker.set_input_files(fixture)
    expect(apply).to_be_enabled()
    page.keyboard.press("Escape")
    expect(page.locator("dialog")).not_to_be_visible()
    cleared()
    data = activate()
    assert storage() == before
    expect(page.locator(".hit .copy p")).to_contain_text("이번 차례 0회")
    press("portrait-next")
    expect(consent).not_to_be_checked()
    expect(picker).to_be_disabled()
    cleared()
    assert data not in page.content()
    press("close")
    data = activate()
    # Even a stalled acknowledgement must never block the player's withdrawal
    # or revive a revoked photo once the response finally arrives.
    page.evaluate("""() => {
        const original = window.fetch;
        window.fetch = async (...args) => {
            const response = await original(...args);
            if (args[1]?.body && JSON.parse(args[1].body).op === "hit") {
                window.fetch = original;
                document.body.dataset.holding = "yes";
                await new Promise(resolve => window.releaseHit = resolve);
            }
            return response;
        };
    }""")
    press("strike")
    expect(page.locator("body")).to_have_attribute("data-holding", "yes")
    press("portrait-remove")
    cleared()
    assert data not in page.content()
    page.evaluate("window.releaseHit()")
    expect(page.locator(".hit .wear")).to_be_visible()
    cleared()
    assert storage() == before
    data = activate()
    press("strike")
    expect(page.locator(".play .panel")).to_contain_text("타격 2회")
    assert portrait.get_attribute("href") == data
    expect(page.locator(".hit .copy p")).to_contain_text("이번 차례 1회")
    expect(page.locator(".play [data-a=edit]")).to_have_count(0)
    press("draw")
    expect(page.locator('.play [data-a="select:1"].active')).to_be_visible()
    expect(portrait).to_have_count(0)
    press("select:0")
    expect(portrait).to_be_visible()
    assert storage() == before
    if solo:
        press("home")
        press("join:1")
        press("copy")
        expect(page.locator('.hit[data-a="strike"]')).to_be_visible()
        expect(portrait).to_be_visible()
        press("settings")
        page.locator('dialog [data-a="portrait-remove"]').click()
        cleared()
        assert data not in page.content()
        if page.locator("dialog").is_visible():
            press("close")
        press("home")
        press("join:0")
        data = activate()
    else:
        other = open_page()
        press("join:1", other)
        press("copy", other)
        expect(other.locator('.hit[data-a="strike"]')).to_be_visible()
        expect(other.locator(".portrait-photo")).to_have_count(0)
        assert data not in other.content()
        other.close()
    page.reload()
    press("join:0")
    expect(page.locator("#counter")).to_have_text("2 회")
    cleared()
    assert data not in page.content() and storage() == before
    assert not errors, errors
    page.close()
    print("PASS portraits", "solo" if solo else "invite", "touch" if mobile else "desktop")


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        for solo in (True, False):
            for mobile in (False, True):
                with game(solo) as (url, env):
                    play(browser, url, env, solo, mobile)
        browser.close()


if __name__ == "__main__":
    main()

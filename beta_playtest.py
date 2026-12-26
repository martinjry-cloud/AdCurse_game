"""Optional Chromium smoke check. Only test data, temporary ports and loopback."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import shutil
import subprocess

from playwright.sync_api import expect, sync_playwright


def check(browser, url, code):
    device = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    device.set_default_timeout(8000)
    page = device.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append(r.status) if r.status >= 400 else None)

    def tap(name):
        page.locator(f'[data-a="{name}"]').first.tap()

    page.goto(url)
    page.locator("#code").fill(code)
    page.locator(".entry button").tap()
    page.locator('a[href="/quiz/"]').tap()
    tap("start")
    for _ in range(5):
        tap("yes")
        tap("next")
    tap("offer")
    tap("accept")
    tap("bonus")
    expect(page.locator("[data-a=yes]")).to_be_visible()
    page.locator('a[href="/"]').first.tap()
    page.locator('a[href="/id"]').tap()
    tap("items")
    tap("audio")
    page.locator("[data-audio=accept]").tap()
    expect(page.locator("progress")).to_be_visible()
    expect(page.locator("dialog[open]")).to_have_count(0, timeout=8500)
    tap("items")
    expect(page.locator("[data-a=audio]")).to_be_disabled()
    tap("close")
    page.locator('a[href="/"]').first.tap()
    page.locator('a[href="/kr"]').tap()
    expect(page.locator("[data-a=items]").first).to_be_visible()
    page.locator('a[href="/"]').first.tap()
    page.locator('form[action="/logout"] button').tap()
    expect(page.locator("#code")).to_be_visible()
    assert not errors, errors
    device.close()


if __name__ == "__main__":
    # Keep the ephemeral code in a local pipe, never in a URL or command line.
    js = """
      import {demo} from "./demo.js";
      const app=await demo({invite:true,dir:process.argv[1],ports:[0,0,0,0],quiet:true});
      console.log(JSON.stringify({url:app.home,code:app.beta.issue().code}));
      process.stdin.resume();
      process.stdin.once("end",()=>app.stop());
    """
    with TemporaryDirectory() as data, sync_playwright() as pw:
        server = subprocess.Popen(
            ["node", "--input-type=module", "-e", js, data],
            cwd=Path(__file__).resolve().parent,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
        )
        try:
            config = json.loads(server.stdout.readline())
            browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
            check(browser, **config)
            browser.close()
        finally:
            server.stdin.close()
            server.wait(timeout=10)
        assert server.returncode == 0
        print("PASS · invitation, quiz, two signed rewards, market selection and logout")

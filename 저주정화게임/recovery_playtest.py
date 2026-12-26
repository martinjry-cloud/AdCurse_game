"""Optional browser checks for interrupted taps. Only ephemeral local saves."""
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


def play(browser, url, indonesia):
    context = browser.new_context(viewport={"width": 360, "height": 760}, has_touch=True)
    errors = []
    context.set_default_timeout(6000)
    context.on("page", lambda tab: tab.on("pageerror", lambda error: errors.append(str(error))))
    page = context.new_page()
    endpoint = url + ("/id" if indonesia else "")
    page.goto(endpoint)

    def act(name, tab=page):
        tab.locator('[data-a="' + name + '"]').first.tap()

    def total(n):
        expect(page.locator("#counter")).to_have_text(str(n) + (" ketukan" if indonesia else " 회"))

    act("join:0")
    act("place:0")
    # A request lost before receipt, followed by a response lost after commit.
    for index in range(2):
        page.evaluate("""commit=>{
          const send = window.fetch;
          window.fetch=async (...args)=>{
            if (JSON.parse(args[1]?.body || '{}').op!=='hit')return send(...args);
            if(commit)await send(...args);
            document.body.dataset.lost='yes';
            return new Promise(()=>{});
          }
        }""", index)
        act("strike")
        expect(page.locator('body')).to_have_attribute('data-lost','yes')
        # Another strike queues behind the submitted batch.
        act("strike")
        total(2 + index * 2)
        page.reload()
        act("join:0")
        total(2 + index * 2)
        assert not page.evaluate("Object.keys(sessionStorage).some(k=>k.startsWith('inyeon-pending-'))")
    act("home")
    act("join:1")
    act("copy")
    expect(page.locator('.hit[data-a="strike"]')).to_be_visible()
    # An offline pull should also resume in its original anonymous copy.
    page.evaluate("""()=>{
      const send=window.fetch;
      window.fetch=(...args)=>JSON.parse(args[1]?.body||'{}').op==='pull' ? new Promise(()=>{}) : send(...args);
    }""")
    act("strike")
    expect(page.locator("#counter")).to_contain_text("1 / ")
    page.reload()
    act("join:1")
    expect(page.locator("#counter")).to_contain_text("1 / ")
    # A second tab may finish this copy before the first tab sends its next tap.
    other = context.new_page()
    other.goto(endpoint)
    act("join:1", other)
    expect(other.locator('.hit[data-a="strike"]')).to_be_visible()
    for _ in range(9):
        if not other.locator('.hit[data-a="strike"]').count():
            break
        other.evaluate("""()=>{for(let n=0;n<10;n++) document.querySelector('.hit').click()}""")
        other.wait_for_timeout(1050)
    expect(other.locator('.hit[data-a="copy"]')).to_be_visible()
    act("strike")
    expect(page.locator('.hit[data-a="copy"]')).to_be_visible()
    # A damaged note and blocked storage must not prevent either side from playing.
    page.evaluate("""async url=> {
      const state=await (await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({op:'state'})})).json();
      localStorage.setItem('volume','invalid');
      localStorage.setItem('note-'+state.local+'-'+state.dolls[0].id,'{');
    }""", "/api/id" if indonesia else "/api")
    page.reload()
    act("join:0")
    total(4)
    act("edit")
    expect(page.locator('dialog input').first).to_have_value("")
    act("close")
    page.add_init_script("""()=>{
      for (const key of ['localStorage','sessionStorage']) {
        Object.defineProperty(window,key,{get(){throw new DOMException('blocked','SecurityError')}});
      }
    }""")
    page.reload()
    act("sound")
    act("join:0")
    total(4)
    act("strike")
    act("home")
    act("join:0")
    total(5)
    assert not errors, errors
    context.close()
    print("PASS", "ID" if indonesia else "KR", "reload, duplicate, stale copy, blocked storage")


def main():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        env = {**os.environ, "ADCURSE_DEMO_DIR": tmp, "PORT": str(port), "ADS_URL": ""}
        server = subprocess.Popen(["node", "local.js", "--no-browser"],
                                  cwd=Path(__file__).resolve().parent, env=env)
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError("server startup failed")
                try:
                    with urlopen(url + "/healthz", timeout=1) as r:
                        if r.read() == b"ok":
                            break
                except OSError:
                    time.sleep(.05)
            else:
                raise RuntimeError("server startup timed out")
            browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
            for indonesia in (False, True):
                play(browser, url, indonesia)
            browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)


if __name__ == "__main__":
    main()

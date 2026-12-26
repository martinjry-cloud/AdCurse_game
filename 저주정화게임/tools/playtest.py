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


def check_contacts(page):
    # Exercise both materials and both hammer orientations without changing a save
    # or relying on the material randomly awarded to the test player.
    contacts = page.evaluate("""async () => {
      const {strike} = await import('/feedback.js');
      const {contactMs} = await import('/sound.js');
      const {landscape, doll} = await import('/art.js');
      const card = document.querySelector('.play .card');
      const results = [];
      for (const [m, material] of ['straw', 'wood', 'metal'].entries()) {
        const d = {m, n: Array.from({length: 5}, () => ({t: 0, h: 5}))};
        for (let index = 0; index < d.n.length; index++) {
          card.innerHTML = landscape(false) + '<button class="hit">' +
            doll(d, false, 'play', .02) + '</button><div class="effects"></div>';
          const hit = card.querySelector('.hit');
          strike(hit, index, d, 0, false, .1, true);
          const tool = card.querySelector('.tool');
          const swing = tool.getAnimations()[0];
          swing.pause();
          swing.currentTime = contactMs;
          const tip = new DOMPoint(0, 0).matrixTransform(tool.querySelector('svg').getScreenCTM());
          const head = card.querySelector('[data-head="' + index + '"]');
          const nail = new DOMPoint(0, -5).matrixTransform(head.getScreenCTM());
          const kick = card.querySelector('.figure').getAnimations().find(a => a.id === 'kick');
          const chip = card.querySelector('.chip.' + material);
          results.push({
            m, index, error: Math.hypot(tip.x - nail.x, tip.y - nail.y),
            synced: [kick, chip.getAnimations()[0]].every(a => a.effect.getTiming().delay === contactMs)
          });
          swing.play();
        }
      }
      return results;
    }""")
    for hit in contacts:
        assert hit["error"] < 1 and hit["synced"], hit
    expect(page.locator(".chip, .tool, .impact, .glint")).to_have_count(0)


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
    page.add_init_script("""(() => {
        window.plays = [];
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function(...args) {
            if(this.loop) window.plays.push({offset:args[1],duration:this.buffer.duration});
            return start.apply(this,args);
        }
    })()""")
    page.goto(url)
    page.locator("#code").fill(code)
    page.locator("#entry button").click()

    def press(name):
        button = page.locator(f'[data-a="{name}"]').first
        button.tap() if mobile else button.click()

    expect(page.locator("#news")).to_contain_text("오늘의 소속")
    if not mobile:
        expect(page.locator(".cards .cool .cta")).to_have_text("정화 대기")
        second_code = subprocess.check_output(
            ["node", "admin.js", "invite"], cwd=ROOT, env=env, text=True
        ).split()[1]
        waiting = browser.new_page()
        waiting.goto(url)
        waiting.locator("#code").fill(second_code)
        waiting.locator("#entry button").click()
        expect(waiting.locator(".cards .cool .cta")).to_have_text("정화 대기")
        press("join:1")
        expect(page.locator(".hit")).to_contain_text("저주인형으로 이동")
    press("join:0")
    expect(page.locator(".hit")).to_contain_text("일반 못 놓기")
    press("place:0")
    head = page.locator(".hit [data-head]").first
    initial_depth = head.get_attribute("transform")
    # Delay acknowledgement so a user can leave during the first batch.
    page.evaluate("""() => {
      const original = window.fetch;
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (args[1]?.body && JSON.parse(args[1].body).op === "hit") {
          window.fetch = original;
          document.body.dataset.holding = 'yes';
          await new Promise(resolve => window.releaseHit = resolve);
        }
        return response;
      };
    }""")
    press("strike")
    expect(page.locator("body")).to_have_attribute("data-holding", "yes")
    assert head.get_attribute("transform") != initial_depth
    expect(page.locator("#counter")).to_have_text("1 회")
    expect(page.locator(".hit .copy p")).to_have_text("인형의 첫 반응까지 9회")
    page.evaluate("""() => {
      document.querySelector('.hit').click();
      document.querySelector('.play [data-a="home"]').click();
      window.releaseHit();
    }""")
    expect(page.locator(".cards")).to_be_visible(timeout=3000)
    press("join:0")
    expect(page.locator("#counter")).to_have_text("2 회")
    expect(page.locator(".hit .wear")).to_have_count(1)
    if not mobile:
        expect(waiting.locator(".cards .cool .cta")).to_have_text("정화 시작")
        waiting.locator('[data-a="join:1"]').click()
        expect(waiting.locator('.hit[data-a="copy"]')).to_be_visible()
        waiting.locator('.hit[data-a="copy"]').click()
        expect(waiting.locator(".hit .wear")).to_have_count(1)
        waiting.locator('.hit[data-a="strike"]').click()
        waiting.locator('.play [data-a="home"]').click()
        expect(waiting.locator(".cards .cool .cta")).to_have_text("정화 이어하기")
        waiting.close()
    press("edit")
    page.locator("dialog input").first.fill("local-test-note")
    press("save")
    expect(page.locator(".note")).to_have_text("local-test-note")
    press("settings")
    levels = page.locator(".levels input")
    expect(levels).to_have_count(2)
    levels.first.press("ArrowLeft")
    expect(levels.last).to_have_value("0.25")
    levels.last.press("ArrowLeft")
    expect(levels.first).to_have_value("0.3")
    expect(levels.last).to_have_value("0.2")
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
    expect(page.locator(".hit .purified")).to_be_visible()
    expect(page.locator(".hit [data-head]")).to_have_count(0)
    expect(page.locator(".hit .wear")).to_have_count(0)
    press("home")
    press("join:0")
    expect(page.locator("#counter")).to_have_text("2 회")
    expect(page.locator(".note")).to_have_text("local-test-note")
    expect(page.locator(".lane")).to_be_visible()
    def expect_playback(previous):
        for _ in range(50):
            if page.evaluate("window.plays.length") > previous:
                return
            page.wait_for_timeout(100)
        raise AssertionError("background audio did not start")

    expect_playback(0)
    playback = page.evaluate("window.plays.at(-1)")
    assert abs(playback["duration"] - 300) < .15
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    press("rank")
    expect(page.locator("dialog")).not_to_contain_text("local-test-note")
    page.locator("#region").select_option("1")
    press("region")
    expect(page.locator(".rank").first).to_contain_text("서울")
    press("filter:region")
    expect(page.locator(".rank").first).to_contain_text("서울")
    page.locator('dialog [data-a="items"]').click()
    press("offer:nail")
    press("skip")
    press("items")
    press("offer:attack")
    plays = page.evaluate("window.plays.length")
    press("startMock")
    expect(page.locator("#rewardTimer")).to_be_visible()
    expect(page.locator("[data-a=redeem]")).to_be_enabled(timeout=6000)
    press("redeem")
    expect_playback(plays)
    elapsed = page.evaluate("(Date.now()/1000 - window.plays.at(-1).offset + 150)%300")
    assert abs(elapsed - 150) < 2
    press("items")
    page.locator('dialog [data-a^="attack:"]:enabled').click()
    expect(page.locator("dialog")).not_to_be_visible()
    press("items")
    expect(page.locator("#war")).to_contain_text("안개")
    press("close")
    # Desktop loses the acknowledgements after a commit. Touch loses
    # the requests before the server receives them. Both must end at 3.
    page.evaluate("""(mobile) => {
      const original = window.fetch;
      window.retries = [];
      window.fetch = async (...args) => {
        const body = args[1]?.body;
        if (body && JSON.parse(body).op === 'hit') {
          window.retries.push(body);
          if (window.retries.length < 3) {
            if (!mobile) await original(...args);
            throw new TypeError('connection lost');
          }
          window.fetch = original;
        }
        return original(...args);
      };
    }""", mobile)
    press("strike")
    expect(page.locator("#grade")).to_contain_text("연결 복구 중")
    press("home")
    expect(page.locator(".cards")).to_be_visible()
    attempts = page.evaluate("window.retries")
    assert len(attempts) == 3 and len(set(attempts)) == 1
    press("join:0")
    expect(page.locator("#counter")).to_have_text("3 회")
    page.emulate_media(reduced_motion="reduce")
    press("sound")
    press("strike")
    expect(page.locator("#counter")).to_have_text("4 회")
    expect(page.locator(".tool, .chip, .impact, .glint")).to_have_count(0)
    press("home")
    press("join:0")
    expect(page.locator("#counter")).to_have_text("4 회")
    # Sample two seconds of gameplay on the current browser. Report cadence
    # without assuming a particular refresh rate or CPU speed in CI.
    page.emulate_media(reduced_motion="no-preference")
    press("sound")
    page.wait_for_timeout(1050)
    initial_nodes = page.locator(".hit").evaluate("hit => hit.childNodes.length")
    sample = page.evaluate("""() => new Promise(resolve => {
      const hit=document.querySelector('.hit');
      const labels=[...hit.querySelectorAll('.stage, .copy, #counter, .cta')];
      const start=performance.now();
      let frames=0, peak=0, count=0;
      const timer = setInterval(() => {
        hit.click();
        if (++count===24) clearInterval(timer);
      }, 85);
      function frame(now) {
        frames++;
        peak=Math.max(peak,document.querySelectorAll('.chip').length);
        if (count<24) return requestAnimationFrame(frame);
        resolve({fps:Math.round((frames-1)*1000/(now-start)),peak,
                 stable:labels.length===4 && labels.every(label=>label.isConnected)});
      }
      requestAnimationFrame(frame);
    })""")
    print("Frame sample", sample)
    assert sample["stable"]
    assert 0 < sample["peak"] <= (26 if mobile else 44)
    expect(page.locator("#counter")).to_have_text("28 회")
    expect(page.locator(".chip, .tool, .impact")).to_have_count(0)
    assert page.locator(".hit").evaluate("hit => hit.childNodes.length") == initial_nodes
    press("home")
    press("join:0")
    expect(page.locator("#counter")).to_have_text("28 회")
    # Both daily nails spent, a new empty doll should point back to a playable one.
    press("slot")
    page.locator('.panel [data-a^="place:"]:enabled').first.click()
    expect(page.locator('.hit [data-head]')).to_have_count(2)
    press("draw")
    expect(page.locator(".hit")).to_contain_text("1번 인형 계속하기")
    page.locator(".hit").click()
    expect(page.locator("#counter")).to_have_text("28 회")
    check_contacts(page)
    assert not errors, errors
    page.close()
    print("PASS", "touch" if mobile else "desktop")


def main():
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as pw:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        env = dict(os.environ, TRIAL_REWARDS="1", DB=str(Path(directory) / "test.sqlite"),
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

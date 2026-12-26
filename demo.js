// All services bind loopback. Only a beta operator can opt in to sharing the player gateway.
import { preserve } from "./saves.js";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { createServer as httpServer } from "node:http";
import { scene } from "./음성광고게임/public/art.js";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const host = "127.0.0.1";
const generate = () => randomBytes(32).toString("hex");
const folder = (beta) =>
  resolve(
    process.env.ADCURSE_DEMO_DIR ||
      join(
        process.platform === "win32"
          ? process.env.LOCALAPPDATA || homedir()
          : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
        beta ? "AdCurseBeta" : "AdCurseDemo",
      ),
  );

async function freePorts(ports) {
  const listeners = [];
  try {
    for (const port of ports) {
      const s = createServer();
      s.listen(port, host);
      await once(s, "listening");
      listeners.push(s);
    }
    return listeners.map((s) => s.address().port);
  } finally {
    await Promise.all(
      listeners.map((s) => new Promise((done) => s.close(done))),
    );
  }
}
function readKeys(dir) {
  const file = join(dir, "publisher-keys.json");
  try {
    writeFileSync(
      file,
      JSON.stringify({ VOICE_AD_KEY: generate(), CURSE_AD_KEY: generate() }),
      { flag: "wx", mode: 0o600 },
    );
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
  }
  const { VOICE_AD_KEY, CURSE_AD_KEY } = JSON.parse(readFileSync(file, "utf8"));
  if (
    ![VOICE_AD_KEY, CURSE_AD_KEY].every((key) => /^[a-f0-9]{64}$/.test(key)) ||
    VOICE_AD_KEY === CURSE_AD_KEY
  )
    throw Error("Check publisher-keys.json");
  return { VOICE_AD_KEY, CURSE_AD_KEY };
}

function launcher({ ads, voice, curse }) {
  const read = (file) => readFileSync(join(import.meta.dirname, file));
  const page = read("start.html")
    .toString()
    .replaceAll("{{ads}}", ads)
    .replaceAll("{{voice}}", voice)
    .replaceAll("{{curse}}", curse);
  const files = new Map([
    ["/", ["text/html; charset=utf-8", page]],
    [
      "/kiko.svg",
      [
        "image/svg+xml",
        scene.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '),
      ],
    ],
    ...["red0.webp", "altar.webp"].map((name) => [
      "/" + name,
      ["image/webp", read("저주정화게임/public/" + name)],
    ]),
  ]);
  return httpServer((req, res) => {
    const item = files.get(req.url);
    if (
      !item ||
      req.method !== "GET" ||
      req.headers.host !== host + ":" + req.socket.localPort
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": item[0],
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'",
    });
    res.end(item[1]);
  });
}
export async function demo({
  invite = false,
  dir = folder(invite),
  ports = invite ? [3250, 3260, 3270, 3240] : [3210, 3220, 3230, 3200],
  quiet = false,
} = {}) {
  dir = resolve(dir);
  const numbers = await freePorts(ports);
  const [ads, voice, curse] = numbers.map((p) => "http://" + host + ":" + p);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  await preserve(dir, invite);
  const keys = readKeys(dir);
  const roles = {
    ADS_ADMIN_KEY: generate(),
    ADS_ADVERTISER_KEY: generate(),
    ADS_FINANCE_KEY: generate(),
  };
  const internal = { voice: generate(), curse: generate() };
  const beta = invite
    ? (await import("./beta.js")).gateway({ dir, voice, curse, keys: internal })
    : null;
  const home = beta?.server || launcher({ ads, voice, curse });
  const children = [];
  let stopped,
    ready = false,
    restart;
  let retries = 0;
  function stop() {
    clearTimeout(restart);
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    if (home.listening) {
      home.close();
      home.closeAllConnections();
    }
    beta?.close();
    return (stopped ??= Promise.all(
      children.map(async (child) => {
        if (child.pid && child.exitCode === null && child.signalCode === null) {
          const wait = once(child, "exit");
          child.kill();
          await wait;
        }
      }),
    ));
  }
  const shutdown = () => void stop();
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  function start(script, env, args = []) {
    const vars = { ...process.env, HOST: host, SECURE_COOKIE: "0" };
    for (const name of [
      ...Object.keys(roles),
      ...Object.keys(keys),
      "VOICE_WEBHOOK",
      "CURSE_WEBHOOK",
      "ADS_URL",
      "PLAYTEST_KEY",
      "VOICE_PUBLIC_HOST",
      "BACKUP_DIR",
    ])
      delete vars[name];
    const child = spawn(
      process.execPath,
      ["--import", "./watch.js", script, ...args],
      {
        cwd: import.meta.dirname,
        env: { ...vars, ...env },
        stdio: ["ignore", quiet ? "ignore" : "inherit", "inherit", "ipc"],
        windowsHide: true,
      },
    );
    children.push(child);
    child.on("error", shutdown);
    child.on("exit", () => {
      if (!stopped) {
        if (ready && script === "독립오디오광고플랫폼/server.js") {
          console.warn(
            "광고 서버 연결이 끊겼습니다. 기본 게임은 계속 이용할 수 있습니다.",
          );
          if (retries++ < 3)
            restart = setTimeout(() => {
              if (!stopped) start(script, env, args);
            }, 1000 * retries);
          return;
        }
        console.error("서버가 종료되어 통합 실행을 중단합니다.", script);
        process.exitCode = 1;
        shutdown();
      }
    });
  }
  try {
    const hook = "/v1/webhooks/ads-rewards";
    start("독립오디오광고플랫폼/server.js", {
      ...keys,
      ...roles,
      ADS_DB: join(dir, "ads.sqlite"),
      PORT: numbers[0],
      VOICE_WEBHOOK: voice + hook,
      CURSE_WEBHOOK: curse + hook,
    });
    start("음성광고게임/server.js", {
      PORT: numbers[1],
      GAME_DB: join(dir, "voice.sqlite"),
      ...(invite ? { PLAYTEST_KEY: internal.voice } : {}),
      ADS_URL: ads,
      VOICE_AD_KEY: keys.VOICE_AD_KEY,
    });
    start(
      invite ? "저주정화게임/server.js" : "저주정화게임/local.js",
      {
        PORT: numbers[2],
        ADCURSE_DEMO_DIR: dir,
        ...(invite
          ? {
              DB: join(dir, "game.sqlite"),
              ENABLE_ID: "1",
              PLAYTEST_KEY: internal.curse,
            }
          : {}),
        ADS_URL: ads,
        CURSE_AD_KEY: keys.CURSE_AD_KEY,
        ID_TEST_AUDIO: "1",
        TRIAL_REWARDS: "1",
      },
      ["--no-browser"],
    );
    await Promise.all(
      [ads, voice, curse].map(async (url) => {
        for (let i = 0; !stopped && i < 80; i++) {
          try {
            const result = await fetch(url + "/healthz", {
              signal: AbortSignal.timeout(700),
              redirect: "error",
            });
            await result.text();
            if (result.ok) return;
          } catch {}
          await sleep(100);
        }
        throw Error("서버 시작 실패 " + url);
      }),
    );
    home.listen(numbers[3] ?? 0, host);
    await once(home, "listening");
    ready = true;
    return {
      home: "http://" + host + ":" + home.address().port,
      ads,
      voice,
      curse,
      dir,
      beta,
      roles,
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
if (import.meta.main) {
  process.umask(0o077);
  try {
    const session = await demo({ invite: process.argv.includes("--beta") });
    const { home, ads, voice, curse, roles, dir } = session;
    if (session.beta) (await import("./beta.js")).operator(session);
    else {
      console.log("\nAdCurse · 로컬 통합 테스트\n");
      console.log("시작 화면      ", home);
      console.log("음성 퀴즈      ", voice);
      console.log("인도네시아판   ", curse + "/id");
      console.log("한국판         ", curse);
      console.log("오디오 광고    ", ads);
      console.log(
        "\n광고 콘솔에 쓸 임시 로그인 키입니다. 다른 사람과 공유하지 마세요.",
      );
      console.log("관리자    ", roles.ADS_ADMIN_KEY);
      console.log("광고주    ", roles.ADS_ADVERTISER_KEY);
      console.log("재무 담당 ", roles.ADS_FINANCE_KEY);
      console.log("\n기록 저장 위치", dir, "\n종료하려면 Ctrl+C를 누르세요.");
    }
    if (process.argv.includes("--open") && process.platform === "win32") {
      const runner = join(
        process.env.SystemRoot || "C:\\Windows",
        "System32",
        "rundll32.exe",
      );
      spawn(runner, ["url.dll,FileProtocolHandler", home], {
        stdio: "ignore",
      }).on("error", () =>
        console.log("브라우저에서 시작 화면을 여세요.", home),
      );
    }
  } catch (err) {
    console.error(
      err.code === "EADDRINUSE"
        ? "이미 사용 중인 포트가 있습니다. 기존 실행 창을 확인하세요."
        : err.message,
    );
    process.exitCode = 1;
  }
}

// Only the operator's console can start this temporary HTTPS route.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";

export function quickAddress(line) {
  const name = line.match(
    /https:\/\/([a-z0-9-]{1,63}\.trycloudflare\.com)(?=[\s/|]|$)/,
  )?.[1];
  if (name && name !== "api.trycloudflare.com") return name;
}

// The public origin gets its own ephemeral listener. Never forward to the
// operator's HTTP browser address, a saved tunnel config, or a user-entered URL.
export async function share(handle, log, onClose, run = spawn, check = fetch) {
  const marker = randomUUID();
  const abort = new AbortController();
  const { signal } = abort;
  let host, child, timeout;
  const origin = createServer((req, res) => {
    if (
      !host ||
      req.headers.host !== host ||
      req.headers["x-forwarded-proto"] !== "https" ||
      (req.method === "POST" && req.headers.origin !== "https://" + host)
    ) {
      res.writeHead(403).end();
      return;
    }
    if (req.url === "/healthz") res.setHeader("X-Inyeon-Check", marker);
    handle(req, res, undefined, true);
  });
  origin.listen(0, "127.0.0.1");
  await once(origin, "listening");
  function close(message) {
    if (signal.aborted) return;
    abort.abort();
    clearTimeout(timeout);
    origin.close();
    origin.closeAllConnections();
    if (child?.pid && child.exitCode === null) child.kill();
    log(
      message ||
        "인터넷 공유를 종료했습니다. 내 PC에서는 계속 플레이할 수 있습니다.",
    );
    onClose();
  }
  async function verify() {
    const url = "https://" + host;
    while (!signal.aborted) {
      try {
        const result = await check(url + "/healthz", {
          signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
          redirect: "error",
        });
        const correct =
          result.ok && result.headers.get("x-inyeon-check") === marker;
        if (correct && (await result.text()) === "ok" && !signal.aborted) {
          clearTimeout(timeout);
          log("지인용 접속 주소  " + url);
          log(
            "주소와 1인당 코드 한 개를 개별로 전하세요. 3을 입력하면 공유가 끝납니다.",
          );
          return;
        }
        await result.body?.cancel();
      } catch {
        // A new hostname may take a few seconds to resolve.
      }
      await pause(1500, undefined, { signal }).catch(() => {});
    }
  }
  const runtime = join(import.meta.dirname, "runtime");
  // Use the verified empty config and strip any inherited tunnel settings.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(SystemRoot|WINDIR|TEMP|TMP|USERPROFILE|LOCALAPPDATA|APPDATA|ProgramData)$/i.test(
        key,
      ),
    ),
  );
  try {
    child = run(
      join(runtime, "cloudflared-windows-amd64.exe"),
      [
        "tunnel",
        "--config",
        join(runtime, "quick.yml"),
        "--no-autoupdate",
        "--url",
        "http://127.0.0.1:" + origin.address().port,
      ],
      { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    const failed = () =>
      close("공유 연결이 끊겼습니다. 인터넷 연결 확인 후 2로 다시 시도하세요.");
    child.once("error", failed);
    child.once("exit", failed);
    for (const input of [child.stdout, child.stderr]) {
      createInterface({ input }).on("line", (line) => {
        if (host || signal.aborted) return;
        host = quickAddress(line);
        if (host) void verify();
      });
    }
    timeout = setTimeout(
      () =>
        close(
          "90초 내에 외부 접속을 확인하지 못해 공유를 중지했습니다. 인터넷·방화벽과 백업 상태를 확인하세요.",
        ),
      90000,
    );
  } catch (error) {
    close("공유를 시작하지 못했습니다.");
    throw error;
  }
  return close;
}

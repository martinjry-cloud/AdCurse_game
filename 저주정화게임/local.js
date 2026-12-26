// Standalone single-player entry point. Never served by the invitation server.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { openDB } from "./access.js";

process.umask(0o077);
process.chdir(import.meta.dirname);
const root =
  process.platform === "win32"
    ? process.env.LOCALAPPDATA || homedir()
    : process.platform === "darwin"
      ? join(homedir(), "Library", "Application Support")
      : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
const demo = process.env.ADCURSE_DEMO_DIR;
const folder = demo || join(root, "InyeonLocal");
mkdirSync(folder, { recursive: true, mode: 0o700 });
process.env.DB = join(folder, "local.sqlite");
process.env.BACKUP_DIR = "";
process.env.ENABLE_ID = "1";
process.env.SECURE_COOKIE = "0";

// Preserve the profile of the previous standalone Windows build.
const db = openDB();
const players = db.prepare("select player from invites limit 2").all();
if (players.length > 1)
  throw Error("여러 사용자가 있는 DB는 로컬 모드에서 열 수 없습니다.");
// Persist this choice separately so an intentional record reset also survives a restart.
db.exec(
  "create table if not exists solo_profile(id integer primary key,player text not null)",
);
db.prepare("insert or ignore into solo_profile values(1,?)").run(
  players[0]?.player ?? "local-player",
);
const { player } = db
  .prepare("select player from solo_profile where id=1")
  .get();
db.close();
const { handleRequest } = await import("./server.js");
const version = "2.5-preview";
const host = "127.0.0.1";
const server = createServer((req, res) => {
  const authority = host + ":" + req.socket.localPort;
  const webhook =
    process.env.ADS_URL &&
    req.url === "/v1/webhooks/ads-rewards" &&
    !req.headers.origin;
  if (
    req.socket.remoteAddress !== host ||
    req.headers.host !== authority ||
    (req.method === "POST" &&
      !webhook &&
      req.headers.origin !== "http://" + authority)
  ) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (req.url === "/healthz") res.setHeader("X-Inyeon-Local", version);
  handleRequest(req, res, player);
});

const openBrowser = !process.argv.includes("--no-browser");
let address;
for (let port = demo ? Number(process.env.PORT || 3230) : 3177; ; port++) {
  address = "http://" + host + ":" + port;
  try {
    server.listen(port, host);
    await once(server, "listening");
    break;
  } catch (e) {
    if (demo || e.code !== "EADDRINUSE") throw e;
    if (openBrowser) {
      const running = await fetch(address + "/healthz", {
        redirect: "error",
        signal: AbortSignal.timeout(700),
      }).catch(() => null);
      if (running?.ok && running.headers.get("X-Inyeon-Local") === version)
        break;
    }
    if (port >= 3186) throw e;
  }
}

console.log("인연록 · 로컬 모드", address);
console.log("기록 저장 위치", process.env.DB);
console.log("게임 중에는 이 창을 열어 두세요. 종료하려면 Ctrl+C를 누르세요.");
if (openBrowser) {
  const [command, ...args] =
    process.platform === "win32"
      ? [
          join(
            process.env.SystemRoot || "C:\\Windows",
            "System32",
            "rundll32.exe",
          ),
          "url.dll,FileProtocolHandler",
          address,
        ]
      : [process.platform === "darwin" ? "open" : "xdg-open", address];
  const hint = () => console.log("브라우저 주소창에서 열어 주세요.", address);
  spawn(command, args, { stdio: "ignore" })
    .on("error", hint)
    .on("exit", (code) => {
      if (code) hint();
    });
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    // Let in-flight requests finish, but don't wait on a browser's idle preconnect.
    setTimeout(() => server.closeAllConnections(), 1500).unref();
  });
}

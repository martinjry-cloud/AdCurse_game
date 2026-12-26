// Operator console for a small invitation-only playtest. No HTTP admin routes.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, renameSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { openDB, issue, invalidate } from "./access.js";
import { snapshot } from "./backup.js";
import { share } from "./tunnel.js";

process.umask(0o077);
process.chdir(import.meta.dirname);
const root =
  process.platform === "win32"
    ? process.env.LOCALAPPDATA
    : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
const folder = join(root, "InyeonServer");
const backups = join(folder, "backups");
mkdirSync(backups, { recursive: true, mode: 0o700 });
process.env.DB = join(folder, "game.sqlite");
process.env.BACKUP_DIR = backups;
process.env.SECURE_COOKIE = "0";
const host = "127.0.0.1";
const port = 3188;
const address = "http://" + host + ":" + port;
let handle;
const server = createServer((req, res) => {
  if (
    !handle ||
    req.headers.host !== host + ":" + port ||
    (req.method === "POST" && req.headers.origin !== address)
  ) {
    res.writeHead(403).end();
    return;
  }
  handle(req, res);
});
server.listen(port, host);
try {
  await once(server, "listening");
} catch (error) {
  if (error.code !== "EADDRINUSE") throw error;
  console.error(
    "3188 포트를 이미 사용 중입니다. 기존 서버 창을 먼저 확인하세요.",
  );
  process.exit(1);
}
const db = openDB();
const first = !db.prepare("select 1 from invites limit 1").get();
const owner = first ? issue(db) : null;
const { handleRequest, enableIndonesia } = await import("./server.js");
let idDB = process.env.ENABLE_ID === "1" ? enableIndonesia() : null;
handle = handleRequest;
const log = console.log;
function show(invite) {
  log("번호 " + invite.number + "  |  초대 코드  " + invite.code);
}
log("\n인연록 2.5 시제품  ·  지인 초대 서버");
log("내 PC 전용 주소  " + address);
log("기록과 백업  " + folder);
if (owner) {
  log(
    "\n첫 실행입니다. 아래 본인용 코드를 따로 보관한 뒤 브라우저에 입력하세요.",
  );
  show(owner);
} else {
  log(
    "기존 코드를 사용하세요. 잃어버렸다면 4로 번호를 확인하고 R 번호로 재발급하세요.",
  );
}
log("\n1  새 초대 코드 1개 발급    4  번호 목록    B  지금 백업");
log("2  인터넷으로 공유          3  공유 중지    0  서버 종료");
log("R 번호  재발급    D 번호  폐기    예시  R 1");
log("인도네시아판은 시작할 때마다 ID 입력 후 /id로 접속합니다.");
log("ID 1 발급  ID 4 목록  ID R 번호 재발급  ID D 번호 폐기");
log("공유 중에는 활성화한 두 판의 입장 화면이 함께 열립니다.");
log(
  "코드는 한 사람에게 하나씩 전달하세요. 재발급·폐기 시 기존 로그인도 해제됩니다.",
);
log("\n현재 내 PC에서만 접속할 수 있습니다. 창을 열어 두세요.");
log(
  "2를 입력하면 임시 Cloudflare 터널을 통해 인터넷에 게임 접속 화면이 공개됩니다.",
);
log(
  "게임 이용에는 초대 코드가 필요합니다. 외부 주소는 공유할 때마다 달라집니다.",
);
log("Cloudflare 이용 조건  https://www.cloudflare.com/website-terms/\n");
if (process.platform === "win32" && !process.argv.includes("--no-browser")) {
  const open = spawn(
    join(process.env.SystemRoot, "System32", "rundll32.exe"),
    ["url.dll,FileProtocolHandler", address],
    { stdio: "ignore" },
  );
  open.on("error", () => log("브라우저에서 내 PC 전용 주소를 여세요."));
}
async function save() {
  try {
    for (const source of [db, idDB].filter(Boolean)) {
      const file = join(backups, randomUUID() + ".sqlite");
      await snapshot(source, file);
      renameSync(
        file,
        join(backups, source === db ? "latest.sqlite" : "latest-id.sqlite"),
      );
    }
    log("최신 백업을 저장했습니다.");
  } catch (error) {
    log("백업 실패. 디스크 공간과 폴더 권한을 확인하세요.", error.code || "");
  }
}
let stopSharing;
let stopping = false;
const input = createInterface({ input: process.stdin, terminal: false });
async function stop() {
  if (stopping) return;
  stopping = true;
  input.close();
  stopSharing?.();
  server.close();
  const timer = setTimeout(() => server.closeAllConnections(), 2000);
  await once(server, "close");
  clearTimeout(timer);
  await save();
  db.close();
  log("서버를 종료했습니다.");
  process.exit(0);
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, stop);
for await (const line of input) {
  const raw = line.trim().toUpperCase();
  const isID = /^ID(?:\s|$)/.test(raw);
  const command = isID ? raw.slice(2).trim() : raw;
  const match = /^([RD])\s+([1-9]\d{0,8})$/.exec(command);
  try {
    if (isID) {
      if (!match && !["", "1", "4"].includes(command)) {
        log("ID 1 발급  ID 4 목록  ID R 번호 재발급  ID D 번호 폐기");
        continue;
      }
      idDB = enableIndonesia();
      log("인도네시아판 · " + address + "/id");
      if (!command) continue;
    }
    const target = isID ? idDB : db;
    if (command === "0") break;
    if (command === "2") {
      if (stopSharing) {
        log(
          "이미 공유 중이거나 연결을 확인하고 있습니다. 3으로 중지할 수 있습니다.",
        );
        continue;
      }
      log("외부 접속을 확인하고 있습니다. 최대 90초 정도 걸립니다.");
      stopSharing = await share(handle, log, () => {
        stopSharing = undefined;
      });
    } else if (command === "3") {
      if (stopSharing) stopSharing();
      else log("내 PC에서만 접속할 수 있습니다.");
    } else if (command === "4") {
      const rows = target
        .prepare(
          "select number, digest is not null as active from invites order by number",
        )
        .all();
      log(
        "초대 번호",
        rows.map((r) => r.number + (r.active ? "" : "(폐기)")).join(", "),
      );
    } else if (command === "1" || match || command === "B") {
      if (command === "1") show(issue(target));
      if (match) {
        const number = Number(match[2]);
        if (match[1] === "R") show(issue(target, number));
        else {
          invalidate(target, number);
          log(number + "번 초대 코드를 폐기했습니다.");
        }
      }
      await save();
    } else {
      log("1 발급  2 공유  3 공유 중지  4 번호 목록  B 백업  0 종료");
    }
  } catch (error) {
    log(error.code || error.message);
  }
}
await stop();

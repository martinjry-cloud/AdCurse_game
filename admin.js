import { openDB, issue, invalidate } from "./access.js";
import { betaReport } from "./beta.js";
import { chart } from "./public/chart.js";
import { snapshot } from "./backup.js";
import { existsSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { KR, ID, idFile, checkMarket } from "./markets.js";
process.umask(0o077);
const args = process.argv.slice(2);
const market = args[0] === "--id" ? ID : KR;
if (market === ID) args.shift();
const [cmd, id] = args;
const file = market === ID ? idFile() : process.env.DB || "game.sqlite";

function inspect(path) {
  if (!path || !existsSync(path))
    throw Error("검사할 DB 파일 경로를 확인하세요");
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    checkMarket(db, market);
    if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
      throw Error("DB 무결성 검사 실패");
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
        .all()
        .map((r) => r.name),
    );
    for (const name of [
      "invites",
      "sessions",
      "players",
      "seasons",
      "dolls",
      "actions",
      "comments",
      "events",
    ]) {
      if (!tables.has(name))
        throw Error("게임 DB에 필수 테이블이 없습니다. " + name);
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

// Only initial invite issuance may create a database before the first server run.
if (cmd !== "invite" && !existsSync(file))
  throw Error("DB 파일 경로를 확인하세요");
const db = ["check", "backup", "preflight"].includes(cmd)
  ? inspect(file)
  : openDB(file, market);
switch (cmd) {
  case "invite": {
    const n = Number(id || 1);
    if (!Number.isInteger(n) || n < 1 || n > 100)
      throw Error("한 번에 1~100개까지 발급할 수 있습니다");
    for (let i = 0; i < n; i++) {
      const invite = issue(db);
      console.log(invite.number, invite.code);
    }
    break;
  }
  case "list":
    console.table(
      db
        .prepare(
          "select number,digest is not null as active,datetime(issued/1000,'unixepoch') as issued_utc from invites",
        )
        .all(),
    );
    break;
  case "revoke":
  case "reissue":
    if (!id) throw Error("초대 번호가 필요합니다");
    if (cmd === "revoke") invalidate(db, id);
    else console.log(id, issue(db, id).code);
    break;
  case "backup":
    if (!id || existsSync(id)) throw Error("새 백업 파일 경로가 필요합니다");
    await snapshot(db, id);
    break;
  case "check":
    console.log("OK");
    break;
  case "preflight": {
    const copy = inspect(id);
    try {
      const sourceFile = statSync(file, { bigint: true });
      const copyFile = statSync(id, { bigint: true });
      if (sourceFile.dev === copyFile.dev && sourceFile.ino === copyFile.ino)
        throw Error("운영 DB와 별도인 백업 파일을 지정하세요");
      if (copy.prepare("SELECT 1 FROM sessions LIMIT 1").get())
        throw Error("백업에 로그인 세션이 남아 있습니다");
      const invitations = (source) =>
        source
          .prepare(
            "SELECT player, digest FROM invites WHERE digest IS NOT NULL ORDER BY player",
          )
          .all();
      const current = invitations(db);
      if (!current.length) throw Error("사용 가능한 초대 코드가 없습니다");
      const saved = invitations(copy);
      if (
        current.length !== saved.length ||
        current.some(
          (row, i) =>
            row.player !== saved[i].player || row.digest !== saved[i].digest,
        )
      )
        throw Error("초대 정보가 일치하지 않습니다. 새 백업을 만드세요");
      console.log(
        "OK · DB 및 백업 무결성, 활성 초대 " +
          current.length +
          "개 일치, 백업 세션 없음",
      );
    } finally {
      copy.close();
    }
    break;
  }
  case "reports":
    console.table(
      db.prepare("select id,side,body from comments where reported=1").all(),
    );
    break;
  case "remove":
  case "restore":
    if (!id) throw Error("게시글 ID가 필요합니다");
    console.log(
      db
        .prepare(
          cmd === "remove"
            ? "delete from comments where reported=1 and id=?"
            : "update comments set reported=0 where reported=1 and id=?",
        )
        .run(id).changes,
    );
    break;
  case "beta": {
    if (
      market !== ID ||
      !db
        .prepare(
          "select 1 from sqlite_schema where type='table' and name='beta_milestones'",
        )
        .get()
    )
      throw Error("인도네시아판을 먼저 실행하고 --id beta를 사용하세요");
    const { totals, retention } = betaReport(
      db,
      chart(Date.now(), market.offset).day,
    );
    console.log("인도네시아판 · 누적 및 오늘의 참여 계정 수 (WIB)");
    console.table(totals);
    console.log("첫 타격·뽑기 기준 재방문 · 해당 날짜가 끝난 계정만 집계");
    console.table(retention);
    break;
  }
  case "status":
    console.table(
      db
        .prepare("select w,red,blue,result is not null as closed from seasons")
        .all(),
    );
    console.table(
      db
        .prepare(
          "select w,kind,status,count(*) as total from events group by w,kind,status",
        )
        .all(),
    );
    break;
  default:
    console.log(
      "node admin.js [--id] invite N | list | revoke N | reissue N | reports | remove ID | restore ID | status | --id beta | backup FILE | check | preflight FILE",
    );
}

import { openDB, issue, invalidate } from "./access.js";
import { snapshot } from "./backup.js";
import { existsSync } from "node:fs";
process.umask(0o077);
const db = openDB();
const [cmd, id] = process.argv.slice(2);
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
    if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
      throw Error("DB 확인 필요");
    console.log("OK");
    break;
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
      "node admin.js invite N | list | revoke N | reissue N | reports | remove ID | restore ID | status | backup FILE | check",
    );
}

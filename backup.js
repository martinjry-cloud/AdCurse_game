import { backup, DatabaseSync } from "node:sqlite";
import {
  mkdirSync,
  existsSync,
  readdirSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

// SQLite online snapshots. No live login sessions are restored from a backup.
export async function snapshot(db, target) {
  if (existsSync(target)) throw Error("이미 있는 백업 파일입니다");
  const temp = target + "." + randomUUID() + ".partial";
  try {
    await backup(db, temp);
    const copy = new DatabaseSync(temp);
    try {
      copy.exec("pragma journal_mode=DELETE; delete from sessions;");
      if (copy.prepare("pragma integrity_check").get().integrity_check !== "ok")
        throw Error("백업 무결성 확인 실패");
    } finally {
      copy.close();
    }
    renameSync(temp, target);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}

export async function daily(db, dir, now = Date.now(), utcHours = 9) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = (stamp) =>
    "daily-" +
    new Date(stamp + utcHours * 3600000).toISOString().slice(0, 10) +
    ".sqlite";
  const target = join(dir, name(now));
  if (!existsSync(target)) await snapshot(db, target);
  for (const file of readdirSync(dir)) {
    if (
      /^daily-\d{4}-\d{2}-\d{2}\.sqlite$/.test(file) &&
      file < name(now - 6 * 86400000)
    )
      unlinkSync(join(dir, file));
  }
}

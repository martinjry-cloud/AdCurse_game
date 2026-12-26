// Run before any service starts writing. Commit only complete generations.
// Restore to a fresh folder so an operator can always go back.
import { backup, DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
  rmSync,
  lstatSync,
  copyFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createReadStream } from "node:fs";

const keyFile = "publisher-keys.json";
const dataFiles = (beta) => [
  "ads.sqlite",
  "voice.sqlite",
  ...(beta
    ? ["access.sqlite", "game.sqlite", "game.sqlite.id.sqlite"]
    : ["local.sqlite", "local.sqlite.id.sqlite"]),
];
async function sha(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
function check(db) {
  if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok")
    throw Error("저장 파일 무결성 확인 실패");
}
export async function preserve(dir, beta) {
  const files = dataFiles(beta);
  if (
    existsSync(join(dir, beta ? "local.sqlite" : "access.sqlite")) ||
    existsSync(join(dir, "manifest.json"))
  )
    throw Error(
      "다른 모드의 데이터나 백업 폴더입니다. 별도의 저장 경로를 지정하세요.",
    );
  if (!files.some((name) => existsSync(join(dir, name)))) return;
  if (!existsSync(join(dir, keyFile)))
    throw Error(
      "기존 DB의 publisher-keys.json 파일이 없습니다. 동일 시점 백업을 확인하세요.",
    );
  // An interrupted very first launch may have only a subset of empty stores.
  const missing = files.filter((name) => !existsSync(join(dir, name)));
  if (missing.length)
    throw Error("저장 파일 누락. 백업을 확인하세요. " + missing.join(", "));
  const backups = join(dir, "backups");
  const name = new Date().toISOString().slice(0, 10);
  const target = join(backups, name);
  if (existsSync(join(target, "manifest.json"))) return;
  mkdirSync(backups, { recursive: true, mode: 0o700 });
  const stage = join(backups, ".save-" + randomUUID());
  mkdirSync(stage, { mode: 0o700 });
  try {
    const hashes = {};
    for (const file of files) {
      const source = new DatabaseSync(join(dir, file), { readOnly: true });
      const dest = join(stage, file);
      try {
        await backup(source, dest);
      } finally {
        source.close();
      }
      const db = new DatabaseSync(dest);
      try {
        db.exec("pragma journal_mode=DELETE");
        if (file === "access.sqlite") db.exec("DELETE FROM sessions");
        check(db);
      } finally {
        db.close();
      }
      hashes[file] = await sha(dest);
    }
    copyFileSync(join(dir, keyFile), join(stage, keyFile));
    hashes[keyFile] = await sha(join(stage, keyFile));
    writeFileSync(
      join(stage, "manifest.json"),
      JSON.stringify({ version: 1, beta, hashes }, null, 2),
      { mode: 0o600 },
    );
    renameSync(stage, target);
  } finally {
    if (existsSync(stage)) rmSync(stage, { recursive: true, force: true });
  }
  // Limit only generations of our own format with the exact expected files.
  const days = readdirSync(backups)
    .filter((day) => /^\d{4}-\d\d-\d\d$/.test(day))
    .sort();
  for (const day of days.slice(0, -7)) {
    const path = join(backups, day);
    if (!lstatSync(path).isDirectory()) continue;
    const owned = [...files, keyFile, "manifest.json"].sort();
    if (readdirSync(path).sort().join("|") !== owned.join("|")) continue;
    try {
      const meta = JSON.parse(
        readFileSync(join(path, "manifest.json"), "utf8"),
      );
      if (meta.version === 1 && meta.beta === beta && meta.hashes?.[keyFile])
        rmSync(path, { recursive: true });
    } catch {
      console.warn("오래된 백업을 확인해 주세요.", day);
    }
  }
}
export async function recover(from, to) {
  if (existsSync(to)) throw Error("이미 있는 폴더에는 복원할 수 없습니다.");
  const meta = JSON.parse(readFileSync(join(from, "manifest.json"), "utf8"));
  if (meta.version !== 1 || typeof meta.beta !== "boolean")
    throw Error("지원하지 않는 백업입니다.");
  const files = [...dataFiles(meta.beta), keyFile];
  for (const file of files) {
    const path = join(from, file);
    if (!lstatSync(path).isFile() || (await sha(path)) !== meta.hashes[file])
      throw Error("백업 확인 실패 " + file);
  }
  mkdirSync(to, { mode: 0o700 });
  try {
    for (const file of files) {
      const path = join(to, file);
      copyFileSync(join(from, file), path);
      if ((await sha(path)) !== meta.hashes[file])
        throw Error("복사 실패 " + file);
    }
  } catch (error) {
    // Never remove a user-selected recovery path, even after a failed copy.
    throw Error("복원이 중단됐습니다. 다른 빈 경로를 선택하세요.", {
      cause: error,
    });
  }
  return meta.beta;
}
if (import.meta.main) {
  process.umask(0o077);
  if (process.argv.length !== 4)
    throw Error("node saves.js <백업 폴더> <새 저장 경로>");
  const beta = await recover(
    resolve(process.argv[2]),
    resolve(process.argv[3]),
  );
  console.log(
    "복원 완료",
    beta ? "초대 서버" : "로컬",
    resolve(process.argv[3]),
  );
}

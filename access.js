import { createHash, randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import { KR, checkMarket } from "./markets.js";
export function openDB(file = process.env.DB || "game.sqlite", market = KR) {
  const db = new DatabaseSync(file);
  try {
    checkMarket(db, market, true);
  } catch (e) {
    db.close();
    throw e;
  }
  db.exec(`PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS invites(
      number INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT UNIQUE NOT NULL,
      digest TEXT UNIQUE, issued INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(
      digest TEXT PRIMARY KEY, player TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS active_sessions ON sessions(player);
  `);
  return db;
}

const hash = (value) => createHash("sha256").update(value).digest("hex");
export const lifetime = 7 * 86400;
export function issue(db, number) {
  const code = randomBytes(16).toString("hex").match(/.{4}/g).join("-");
  const digest = hash(code.replaceAll("-", ""));
  if (number === undefined) {
    const row = db
      .prepare("insert into invites(player,digest,issued) values(?,?,?)")
      .run(randomUUID(), digest, Date.now());
    number = row.lastInsertRowid;
  } else {
    invalidate(db, number, digest);
  }
  return { number, code };
}
export function invalidate(db, number, digest = null) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare(
        "update invites set digest=?,issued=? where number=? returning player",
      )
      .get(digest, Date.now(), number);
    if (!row) throw Error("초대 번호를 확인하세요");
    db.prepare("delete from sessions where player=?").run(row.player);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function login(db, code) {
  if (typeof code !== "string") return;
  const digest = hash(code.toLowerCase().replace(/[-\s]/g, ""));
  const session = randomBytes(32).toString("hex");
  const row = db
    .prepare(
      "insert into sessions select ?,player,? from invites where digest=? returning player",
    )
    .get(hash(session), Date.now() + lifetime * 1000, digest);
  if (row) return { session, player: row.player };
}
export function authenticate(db, session) {
  if (!session) return;
  return db
    .prepare("select player from sessions where digest=? and expires>?")
    .get(hash(session), Date.now())?.player;
}
export function logout(db, session) {
  db.prepare("delete from sessions where digest=?").run(hash(session));
}

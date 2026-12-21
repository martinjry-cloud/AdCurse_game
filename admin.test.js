import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDB, issue, login, invalidate } from "./access.js";
import { game } from "./game.js";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "inyeon-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "game.sqlite");
  const cli = (...args) =>
    spawnSync(process.execPath, ["admin.js", ...args], {
      encoding: "utf8",
      env: { ...process.env, DB: file },
    });
  return { file, cli, copy: join(dir, "copy.sqlite") };
}

test("checks and backups never initialize missing or incomplete databases", (t) => {
  const { file, cli, copy } = fixture(t);
  assert.notEqual(cli("check").status, 0);
  assert.notEqual(cli("backup", copy).status, 0);
  assert.equal(existsSync(file), false);
  assert.equal(existsSync(copy), false);
  const db = openDB(file);
  db.close();
  assert.notEqual(cli("check").status, 0);
});

test("preflight requires a usable snapshot with current invites and no login sessions", (t) => {
  const { file, cli, copy } = fixture(t);
  const db = openDB(file);
  t.after(() => db.close());
  game(db);
  assert.equal(cli("check").status, 0);
  assert.notEqual(cli("preflight", copy).status, 0);
  const first = issue(db);
  assert.notEqual(cli("preflight", file).status, 0);
  login(db, first.code);
  assert.notEqual(cli("preflight", copy).status, 0);
  assert.equal(cli("backup", copy).status, 0);
  const result = cli("preflight", copy);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /OK/);
  assert.ok(!result.stdout.includes(first.code));
  const snapshot = openDB(copy);
  login(snapshot, first.code);
  snapshot.close();
  assert.notEqual(cli("preflight", copy).status, 0);
  const fresh = copy + ".new";
  assert.equal(cli("backup", fresh).status, 0);
  assert.equal(cli("preflight", fresh).status, 0);
  issue(db, first.number);
  assert.notEqual(cli("preflight", fresh).status, 0);
  invalidate(db, first.number);
  assert.notEqual(cli("preflight", fresh).status, 0);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  openDB,
  issue,
  invalidate,
  login,
  authenticate,
  logout,
} from "./access.js";
import { daily } from "./backup.js";
import { game, period } from "./game.js";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("personal access survives a device switch, not revocation", () => {
  const db = openDB(":memory:"),
    invitation = issue(db);
  assert.equal(login(db, "wrong"), undefined);
  const a = login(db, invitation.code),
    b = login(db, invitation.code);
  assert.equal(a.player, b.player);
  assert.notEqual(a.session, b.session);
  logout(db, a.session);
  assert.equal(authenticate(db, a.session), undefined);
  assert.equal(authenticate(db, b.session), a.player);
  invalidate(db, invitation.number);
  assert.equal(authenticate(db, b.session), undefined);
  assert.equal(login(db, invitation.code), undefined);
  assert.equal(login(db, issue(db, invitation.number).code).player, a.player);
  db.close();
});
test("erasure removes sessions, invite, progress and posts", () => {
  const db = openDB(":memory:"),
    act = game(db),
    { code } = issue(db),
    { player, session } = login(db, code);
  const { week: w } = period(Date.now());
  act(player, { op: "join", id: "join-001", side: 0, w });
  act(player, { op: "post", id: "post-001", side: 1, w, body: "응원" });
  act(player, { op: "erase" });
  assert.equal(authenticate(db, session), undefined);
  assert.equal(login(db, code), undefined);
  for (const t of [
    "players",
    "actions",
    "dolls",
    "comments",
    "sessions",
    "invites",
  ])
    assert.equal(db.prepare("select count(*) n from " + t).get().n, 0);
  db.close();
});
test("daily restore preserves progress, expires sessions and rotates seven snapshots", async () => {
  const dir = mkdtempSync(join(tmpdir(), "inyeon-"));
  const db = openDB(":memory:"),
    act = game(db),
    { code } = issue(db),
    { player, session } = login(db, code);
  const { week: w } = period(Date.now());
  const s = act(player, { op: "join", id: "join-001", side: 0, w });
  try {
    for (let i = 0; i < 9; i++) await daily(db, dir, Date.now() + i * 86400000);
    const list = readdirSync(dir);
    assert.equal(list.length, 7);
    const restored = openDB(join(dir, list.sort().at(-1)));
    assert.equal(authenticate(restored, session), undefined);
    assert.deepEqual(
      game(restored)(login(restored, code).player, { op: "state" }).dolls,
      s.dolls,
    );
    restored.close();
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});

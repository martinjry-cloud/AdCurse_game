import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { openDB, issue } from "./access.js";
import { game, period } from "./game.js";

test(
  "standalone profile resumes the old local save and only accepts loopback requests",
  { timeout: 15000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), "inyeon-solo-"));
    const dir =
      process.platform === "darwin"
        ? join(root, "Library", "Application Support", "InyeonLocal")
        : join(root, "InyeonLocal");
    mkdirSync(dir, { recursive: true });
    const db = openDB(join(dir, "local.sqlite"));
    const { number } = issue(db);
    const uid = db
      .prepare("select player from invites where number=?")
      .get(number).player;
    const snapshot = game(db)(uid, {
      op: "join",
      side: 0,
      w: period(Date.now()).week,
      id: randomUUID(),
    });
    db.close();
    let child;
    async function stop() {
      if (child && child.exitCode === null && child.signalCode === null) {
        const stopped = once(child, "exit");
        child.kill();
        await stopped;
      }
    }
    t.after(async () => {
      await stop();
      rmSync(root, { recursive: true, force: true });
    });
    let url;
    async function start() {
      child = spawn(
        process.execPath,
        [join(import.meta.dirname, "local.js"), "--no-browser"],
        {
          cwd: root,
          stdio: ["ignore", "pipe", "inherit"],
          env: {
            ...process.env,
            LOCALAPPDATA: root,
            XDG_DATA_HOME: root,
            HOME: root,
            HOST: "0.0.0.0",
            DB: join(root, "wrong.sqlite"),
          },
        },
      );
      for await (const line of child.stdout.iterator({
        destroyOnReturn: false,
      })) {
        url = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (url) return;
      }
      assert.fail("local server did not start");
    }
    async function post(op, payload = {}, origin = url) {
      const r = await fetch(url + "/api", {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ id: randomUUID(), op, ...payload }),
      });
      if (origin !== url) {
        assert.equal(r.status, 403);
        return;
      }
      assert.equal(r.status, 200);
      return r.json();
    }
    await start();
    await post("state", {}, "https://outside.example");
    const s = await post("state");
    assert.equal(s.solo, true);
    assert.equal(s.local, snapshot.local);
    const args = { doll: s.dolls[0].id, w: s.w, account: s.local, index: 0 };
    await post("place", args);
    await post("hit", { ...args, count: 5 });
    await stop();
    await start();
    assert.equal((await post("state")).dolls[0].n[0].h, 5);
    await post("erase", { account: s.local });
    const fresh = await post("state");
    assert.notEqual(fresh.local, s.local);
    await stop();
    await start();
    assert.equal((await post("state")).local, fresh.local);
  },
);

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { Worker, parentPort, workerData } from "node:worker_threads";
import { openDB } from "./access.js";
import { game, period } from "./game.js";
import { ID } from "./markets.js";
import { rentals } from "./rentals.js";

const now = Date.parse("2026-12-24T06:00:00Z");
const { week: w, end } = period(now, ID);
function fixture(file = ":memory:") {
  const db = openDB(file, ID),
    act = game(db, ID);
  const action = (uid, data) =>
    act(uid, { op: "rental", w, id: randomUUID(), ...data }, now).rentals;
  const tier = (uid, tier) => action(uid, { event: "tier", tier });
  const borrow = (uid, item) => action(uid, { event: "borrow", item });
  const view = (uid, time = now) => act(uid, { op: "state" }, time).rentals;
  return { db, act, action, tier, borrow, view };
}

if (workerData?.compete) {
  const { db, borrow } = fixture(workerData.file);
  parentPort.once("message", () => {
    try {
      borrow(workerData.uid, "violet");
      parentPort.postMessage("borrowed");
    } catch (err) {
      assert.match(err.message, /dipinjam semua/);
      parentPort.postMessage("sold out");
    } finally {
      db.close();
    }
  });
  parentPort.postMessage("ready");
} else {
  test("ID: ten separate SQLite connections race for one TEST effect", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "inyeon-rental-")),
      file = join(dir, "game.sqlite");
    const { db, tier, view } = fixture(file);
    const uids = Array.from({ length: 10 }, (_, i) => "user-" + i);
    for (const uid of uids) tier(uid, 2);
    const workers = uids.map(
      (uid) =>
        new Worker(new URL(import.meta.url), {
          workerData: { compete: true, uid, file },
        }),
    );
    t.after(async () => {
      await Promise.all(workers.map((worker) => worker.terminate()));
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });
    await Promise.all(workers.map((worker) => once(worker, "message")));
    const results = await Promise.all(
      workers.map(async (worker) => {
        const result = once(worker, "message");
        worker.postMessage("borrow");
        return (await result)[0];
      }),
    );
    assert.equal(results.filter((r) => r === "borrowed").length, 1);
    assert.equal(results.filter((r) => r === "sold out").length, 9);
    assert.equal(view("other").items[2].left, 0);
    assert.equal(
      uids.filter((uid) => view(uid).active.includes("violet")).length,
      1,
    );
  });

  test("ID: allowlist, level limits, downgrade, cancellation and free play", (t) => {
    const { db, act, tier, borrow, view } = fixture();
    t.after(() => db.close());
    const free = act("a", { op: "state" }, now);
    assert.equal(free.rentals.tier, 0);
    assert.throws(() => borrow("a", "ember"));
    for (const n of [-1, 4, 1.5, "3"]) assert.throws(() => tier("a", n));
    tier("a", 1);
    assert.throws(() => borrow("a", "violet"));
    assert.throws(() => borrow("a", "made-up"));
    borrow("a", "mint");
    assert.throws(() => borrow("a", "ember"));
    tier("a", 3);
    borrow("a", "violet");
    assert.deepEqual(borrow("a", "ember").active, ["mint", "violet", "ember"]);
    assert.deepEqual(tier("a", 1).active, ["mint"]);
    assert.deepEqual(
      view("b").items.map((i) => i.left),
      [3, 1, 1],
    );
    assert.deepEqual(tier("a", 0).active, []);
    assert.deepEqual(
      view("b").items.map((i) => i.left),
      [3, 2, 1],
    );
    const after = act("a", { op: "state" }, now);
    for (const field of ["free", "bag", "side", "red", "blue"])
      assert.deepEqual(after[field], free[field]);
  });

  test("ID: retry, stale return, erase and atomic rollback preserve stock", (t) => {
    const { db, act, action, tier, borrow, view } = fixture();
    t.after(() => db.close());
    const request = { event: "borrow", item: "violet", id: randomUUID() };
    tier("a", 2);
    tier("b", 2);
    db.exec(
      "CREATE TRIGGER fail_loan BEFORE INSERT ON rental_allocations BEGIN SELECT RAISE(ABORT,'test failure'); END;",
    );
    assert.throws(() => action("a", request), /test failure/);
    assert.equal(view("b").items[2].left, 1);
    db.exec("DROP TRIGGER fail_loan");
    const initial = action("a", request);
    assert.deepEqual(action("a", request), initial);
    assert.throws(() => borrow("a", "violet"));
    assert.throws(() => borrow("b", "violet"));
    const giveBack = {
      event: "return",
      item: "violet",
      target: initial.items[2].rentalId,
      id: randomUUID(),
    };
    assert.throws(() => action("b", giveBack));
    for (let i = 0; i < 2; i++)
      assert.equal(action("a", giveBack).items[2].left, 1);
    assert.deepEqual(action("a", request).active, []);
    borrow("a", "violet");
    assert.throws(() => action("a", { ...giveBack, id: randomUUID() }));
    assert.equal(view("b").items[2].left, 0);
    act("a", { op: "erase" }, now);
    assert.deepEqual(borrow("b", "violet").active, ["violet"]);
    for (const table of ["rental_allocations", "subscription_entitlements"])
      assert.equal(
        db.prepare("SELECT count(*) n FROM " + table + " WHERE owner='a'").get()
          .n,
        0,
      );
  });

  test("ID: early expiry releases the last item before the next sweep", (t) => {
    const { db, tier, borrow, view, act } = fixture();
    t.after(() => db.close());
    for (const uid of ["a", "b"]) tier(uid, 2);
    borrow("a", "violet");
    db.prepare(
      "UPDATE subscription_entitlements SET expires=? WHERE owner='a'",
    ).run(now + 1);
    const next = act(
      "b",
      { op: "rental", id: randomUUID(), w, event: "borrow", item: "violet" },
      now + 1,
    );
    assert.deepEqual(next.rentals.active, ["violet"]);
    assert.deepEqual(view("a", now + 1).active, []);
    assert.equal(view("a", now + 1).tier, 0);
  });

  test("ID: Monday midnight WIB expires TEST plans and loans exactly once", (t) => {
    const { db, act, tier, borrow, view } = fixture();
    t.after(() => db.close());
    assert.equal(end, Date.parse("2026-12-27T17:00:00Z"));
    tier("a", 1);
    borrow("a", "ember");
    assert.deepEqual(view("a", end - 1).active, ["ember"]);
    act(null, null, end);
    act(null, null, end);
    const next = view("a", end);
    assert.equal(next.tier, 0);
    assert.deepEqual(next.active, []);
    assert.equal(
      db
        .prepare(
          "SELECT stock_in_use n FROM rental_inventory WHERE w=? AND item='ember'",
        )
        .get(w).n,
      0,
    );
    assert.equal(
      db.prepare("SELECT status FROM rental_allocations").get().status,
      "EXPIRED",
    );
    act(null, null, end + 7 * 86400000);
    assert.equal(
      db.prepare("SELECT count(*) n FROM rental_allocations").get().n,
      0,
    );
  });

  test("ID: reject wrong market, LIVE mode and stale week", (t) => {
    const { db, action } = fixture(),
      kr = openDB(":memory:");
    t.after(() => {
      db.close();
      kr.close();
    });
    assert.throws(() => rentals(kr));
    const call = { op: "rental", w, id: randomUUID(), event: "tier", tier: 2 };
    assert.throws(() => game(kr)("a", call, now));
    for (const bad of [
      { market: "KR" },
      { country_code: "KR" },
      { mode: "LIVE" },
      { w: w - 1 },
    ])
      assert.throws(() => action("a", { ...call, ...bad }));
  });
}

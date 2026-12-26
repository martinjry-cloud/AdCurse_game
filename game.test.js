import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { game, period, depth, weight } from "./game.js";
import { rules } from "./rules.js";
import { doll, nailLength } from "./public/art.js";
const day = 86400000;
function setup() {
  const run = game();
  let time = Date.parse("2026-12-14T00:00:00+09:00"),
    seq = 0;
  const send = (op, data = {}, user = "a") =>
    run(
      user,
      { op, w: period(time).week, id: "request-" + seq++, ...data },
      time,
    );
  const advance = (ms = 1001) => (time += ms);
  const d = send("join", { side: 0 }).dolls[0];
  const strike = (op = "hit", count = 1) =>
    send(op, { doll: d.id, index: 0, count });
  const reward = (kind, id) => {
    send("begin", { kind, id });
    advance(3000);
    return send("claim", { target: id });
  };
  return { send, advance, d, strike, reward };
}
test("first hit, diminishing depth, material strength and cumulative art", () => {
  const { send, d, advance, strike } = setup();
  send("place", { doll: d.id, index: 0 });
  assert.equal(strike().red, 1);
  const f = (h, m = 0, t = 0) => depth(m, { h, t });
  assert.ok(
    f(1) > 0 &&
      f(1) < 0.1 &&
      f(2) - f(1) < f(1) &&
      f(1, 2) < f(1, 1) &&
      f(1, 1, 1) > f(1, 1),
  );
  for (let i = 0; i < 300; i++) {
    advance();
    strike("hit", 10);
  }
  assert.equal(send("state").red, 3001);
  const art = (h, t = 0) => doll({ m: 0, n: [{ h, t }] }, false, "test", 0.04);
  assert.doesNotMatch(art(999), /#120d18/);
  assert.match(art(1000), /#120d18/);
  assert.match(art(2000), /#211320/);
  assert.match(art(3000), /#181014/);
  assert.match(art(1, 2), /q13 18/);
  assert.equal(
    weight({ m: 0, n: [{ t: 0, h: 12 }] }),
    weight({ m: 0, n: [{ t: 2, h: 12 }] }),
  );
});
test("repeated hits preserve inventory order and stay on the selected doll", () => {
  const { send, d, strike } = setup();
  const second = send("draw").dolls[1];
  send("place", { doll: d.id, index: 0 });
  send("slot");
  const nail = send("state").bag.findIndex((n) => n > 0);
  send("place", { doll: second.id, index: nail });
  const ids = [d.id, second.id];
  for (let count = 1; count <= 3; count++) {
    const { dolls } = strike();
    assert.deepEqual(
      dolls.map((x) => x.id),
      ids,
    );
    assert.deepEqual(
      dolls.map((x) => x.n[0].h),
      [count, 0],
    );
  }
  send("hit", { doll: second.id, index: 0, count: 2 });
  const saved = send("state").dolls;
  assert.deepEqual(
    saved.map((x) => x.id),
    ids,
  );
  assert.deepEqual(
    saved.map((x) => x.n[0].h),
    [3, 2],
  );
});
test("five dolls, five nails and daily grants", () => {
  const { send, advance, d } = setup();
  for (let i = 0; i < 4; i++) send("draw");
  assert.throws(() => send("draw"));
  for (let i = 0; i < 5; i++) {
    send("place", { index: 0, doll: d.id });
    advance(day);
  }
  assert.throws(() => send("place", { index: 0, doll: d.id }));
  assert.equal(send("state").bag[0], 1);
  send("slot");
  assert.throws(() => send("slot"));
});
test("only the owner can match a purification copy to the original doll", () => {
  const { send, d, strike } = setup();
  send("place", { doll: d.id, index: 0 });
  strike();
  const mine = send("copy").copy;
  assert.equal(mine.ownSource, d.id);
  assert.notEqual(mine.id, d.id);
  const other = send("copy", { ownSource: d.id }, "another").copy;
  assert.equal(other.ownSource, undefined);
  assert.ok(!JSON.stringify(other).includes(d.id));
});
test("copy is anonymous, no shared damage or rights", () => {
  const { send, d, strike, reward, advance } = setup();
  reward("expand", "expand-01");
  send("place", { doll: d.id, index: 0 });
  const orig = strike();
  send("join", { side: 1 }, "b");
  const c = send("copy", {}, "b").copy;
  assert.notEqual(c.id, d.id);
  assert.deepEqual(Object.keys(c).sort(), ["id", "m", "n", "tags"]);
  let state;
  do {
    advance();
    state = send("pull", { doll: c.id, index: 0, count: 10 }, "b");
  } while (!state.clean);
  assert.equal(state.blue, c.n[0].total);
  const after = send("state");
  assert.deepEqual(after.dolls, orig.dolls);
  assert.equal(after.cap, orig.cap);
  assert.equal(after.red, 1);
});
test("weekly quota snapshot, idempotent settlement, permanent expansion", () => {
  const { send, advance, reward } = setup();
  reward("expand", "expand-01");
  for (let i = 0; i < 4; i++) {
    const uid = String(i),
      id = send("join", { side: 0 }, uid).dolls[0].id;
    send("place", { index: 0, doll: id }, uid);
    send("hit", { index: 0, doll: id, count: 2 }, uid);
  }
  advance(day * 7);
  const s = send("state");
  assert.equal(s.cap, 6);
  assert.equal(s.dolls.length, 0);
  assert.equal(s.prev.red, 8);
  assert.equal(s.red, 0);
  assert.deepEqual(s.prev, send("state").prev);
  assert.equal(s.prev.result[0].mine.length, 0);
  assert.equal(
    [0, 1, 2, 3].filter(
      (i) => send("state", {}, String(i)).prev.result[0].mine[0].win,
    ).length,
    3,
  );
});
test("both affiliations lock until KST midnight and deletion never refunds", () => {
  const { send, advance } = setup();
  for (const side of [0, 1]) {
    const u = String(side);
    send("join", { side }, u);
    send("join", { side: 1 - side }, u);
    const post = (x) => send("post", { side: x, body: "힘내요" }, u);
    assert.throws(() => post(side));
    const id = post(1 - side).comments[0].id;
    send("delete", { target: id }, u);
    assert.throws(() => post(1 - side));
  }
  advance(day);
  assert.equal(send("state").side, null);
});
test("mock grant requires elapsed time, availability and unique redemption", () => {
  const { send, advance, reward } = setup();
  send("begin", { kind: "ad", id: "cancel-01" });
  assert.throws(() => send("claim", { target: "cancel-01" }));
  send("cancel", { target: "cancel-01" });
  advance(3000);
  assert.throws(() => send("claim", { target: "cancel-01" }));
  assert.equal(reward("ad", "reward-01").bag[0], 2);
  assert.throws(() => send("claim", { target: "reward-01" }));
  rules.mockAds = false;
  try {
    assert.throws(() => send("begin", { kind: "ad" }));
  } finally {
    rules.mockAds = true;
  }
});
test("reject invalid increments and replays", () => {
  const { send, d } = setup();
  send("place", { doll: d.id, index: 0 });
  const hit = (count) =>
    send("hit", { index: 0, doll: d.id, count, id: "same-000" + count });
  for (const count of [-1, 0, 0.5, 21]) assert.throws(() => hit(count));
  hit(12);
  assert.equal(hit(12).red, 12);
  assert.throws(() => hit(9));
});

test("continuing play after KST midnight locks the first active side once", () => {
  const { send, d, strike, advance } = setup();
  send("place", { doll: d.id, index: 0 });
  strike();
  const { copy } = send("copy");
  advance(day);
  assert.equal(send("state").side, null);
  assert.equal(send("pull", { doll: copy.id, index: 0, count: 1 }).side, 1);
  assert.equal(send("join", { side: 0 }).side, 1);
  send("post", { side: 0, body: "오늘도 힘내요" });
  advance(day);
  assert.equal(strike().side, 0);
  assert.equal(send("join", { side: 1 }).side, 0);
  send("post", { side: 1, body: "내일도 힘내요" });
});

test("KST Monday maintenance settles the last hit exactly once before a new login", () => {
  const run = game();
  const midnight = Date.parse("2026-12-28T00:00:00+09:00");
  const w = period(midnight - 1).week;
  assert.equal(period(midnight - 1).end, midnight);
  const send = (op, data = {}) =>
    run("player", { op, w, id: "request-" + op, ...data }, midnight - 1);
  const doll = send("join", { side: 0 }).dolls[0].id;
  send("place", { doll, index: 0 });
  send("hit", { doll, index: 0, count: 2 });
  send("post", { side: 1, body: "한 주 수고했어요" });
  run(null, null, midnight);
  run(null, null, midnight + 1);
  assert.throws(
    () =>
      run(
        "player",
        { op: "hit", id: "laterequest", w, doll, index: 0, count: 1 },
        midnight + 2,
      ),
    /새 시즌/,
  );
  const state = run("player", { op: "state" }, midnight + 3);
  assert.equal(state.w, w + 1);
  assert.equal(state.prev.red, 2);
  assert.equal(state.prev.result[0].mine.length, 1);
  assert.equal(state.red, 0);
  assert.equal(state.dolls.length, 0);
  assert.equal(state.comments.length, 0);
  assert.equal(state.bag[0], 1);
  assert.equal(state.side, null);
});

test("each material previews the same nail movement before and after acknowledgement", () => {
  for (const difficulty of rules.difficulty) {
    for (const t of [0, 1, 2]) {
      const length = (n, pending = 0) =>
        nailLength(n, rules.depthRate / difficulty, rules.power, pending);
      const original = { t, h: 3 };
      assert.ok(length(original, 1) < length(original));
      assert.equal(length(original, 2), length({ t, h: 5 }));
      const copy = { ...original, total: 15, left: 10 };
      assert.ok(length(copy, 1) > length(copy));
      assert.equal(length(copy, 2), length({ ...copy, left: 8 }));
    }
  }
});
test("the last removed nail reveals the purified face, empty and unfinished copies do not", () => {
  const art = (...remaining) =>
    doll(
      { m: 0, n: remaining.map((left) => ({ left, total: 12, h: 3, t: 0 })) },
      true,
      "test",
      0.045,
    );
  assert.doesNotMatch(art(), /purified/);
  assert.doesNotMatch(art(0, 1), /purified/);
  assert.match(art(0, 0), /purified/);
  assert.match(art(0, 0), /q13 18/);
  assert.doesNotMatch(art(0, 0), /data-head/);
});

test("scene assets exist for both sides and every material, with mint purification nails", () => {
  for (const side of [false, true]) {
    const prefix = side ? "blue" : "red";
    for (const m of [0, 1, 2]) {
      const art = doll({ m, n: [{ t: 2, h: 1 }] }, side, "play", 0.045);
      assert.match(art, new RegExp("url\\(#play" + prefix + "-mint\\)"));
      assert.match(art, new RegExp("/" + prefix + m + "\\.webp"));
      const files = Array.from(
        art.matchAll(/href="\/([^"]+\.webp)(?:\?[^"]*)?"/g),
        (x) => x[1],
      );
      assert.deepEqual(files, [
        prefix + m + ".webp",
        "cord-" + prefix + "-left.webp",
        "cord-" + prefix + "-right.webp",
      ]);
      for (const file of [...files, side ? "pond.webp" : "altar.webp"]) {
        const asset = readFileSync(
          new URL("./public/" + file, import.meta.url),
        );
        assert.equal(asset.toString("ascii", 8, 12), "WEBP");
      }
    }
  }
});

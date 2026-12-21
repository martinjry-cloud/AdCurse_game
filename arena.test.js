import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { game, period } from "./game.js";
import { trial } from "./rules.js";
import { chart } from "./public/chart.js";

const start = Date.parse("2026-12-21T03:00:00Z");
function fixture() {
  const db = new DatabaseSync(":memory:"),
    act = game(db);
  let seq = 0;
  const call = (uid, op, data = {}, now = start) =>
    act(uid, { op, w: period(now).week, id: "request-" + ++seq, ...data }, now);
  function player(uid) {
    const d = call(uid, "join", { side: 0 }).dolls[0];
    call(uid, "place", { doll: d.id, index: 0 });
    return (time, mission, extra = {}, delay = 310) =>
      call(
        uid,
        "hit",
        { mission, count: 1, times: [time], doll: d.id, index: 0, ...extra },
        time + delay,
      );
  }
  function attack(kind, side = 1) {
    call("sender", "join", { side });
    db.prepare(
      "update players set data=json_set(data,'$.stock',json('[1,1,1,1]')) where id='sender'",
    ).run();
    return call("sender", "attack", { index: kind }).battles[1 - side].id;
  }
  return { db, act, call, player, attack };
}
test("one broadcast clock across loops, users and midnight", () => {
  const { call } = fixture();
  const b = call("first", "pulse", {}, start + 299999).broadcast;
  const c = call("second", "pulse", {}, start + 300000).broadcast;
  assert.equal(b.position, 299999);
  assert.equal(c.loop, b.loop + 1);
  assert.equal(c.track, b.track);
  assert.equal(c.position, 0);
  const next = chart(c.epoch + 86400000);
  assert.equal(next.loop, 0);
  assert.notEqual(next.track, c.track);
});
test("timing grades, duplicate note, stale and future inputs, weekly and cumulative public records", () => {
  const { player, call, act } = fixture(),
    hit = player("private-key");
  call("private-key", "region", { index: 1 });
  assert.equal(hit(start).judgment.points, 100);
  assert.equal(hit(start + 30).judgment.points, 10);
  assert.equal(hit(start + 1090).judgment.points, 90);
  assert.equal(hit(start + 2000, null, {}, 2001).judgment.points, 10);
  assert.equal(hit(start + 5000, null, {}, -500).judgment.points, 10);
  const list = (span, now) => call("viewer", "state", { span }, now).ranks;
  const ranks = list("week", start + 6000);
  assert(!JSON.stringify(ranks).includes("private-key"));
  const row = ranks.rows[0];
  assert.deepEqual(
    [row.raw, row.points, row.best, row.notes, row.region],
    [5, 220, 2, 2, 1],
  );
  const next = period(start).end;
  act(null, null, next);
  act(null, null, next);
  assert.deepEqual(list("week", next).rows, []);
  assert.deepEqual(list("last", next).rows, [row]);
  assert.deepEqual(list("all", next).rows, [row]);
  assert.equal(list("all", next).history.length, 1);
});
test("solo requires ten valid notes from one enrolled defender and ends exactly once", () => {
  const { call, player, attack } = fixture();
  const a = player("a"),
    b = player("b"),
    m = attack(1);
  assert.throws(() => call("sender", "defend", { target: m }));
  a(start, m);
  for (const uid of ["a", "b"]) call(uid, "defend", { target: m }, start + 500);
  a(start + 1000, "other");
  for (let i = 2; i <= 10; i++)
    for (const hit of [a, b]) hit(start + i * 1000, m);
  const state = a(start + 11000, m, { id: "last-note" });
  assert.equal(state.judgment.grade, "PERFECT");
  const final = a(start + 11000, m, { id: "last-note" }).battles[0];
  assert.equal(final.status, "cleared");
  assert.equal(final.progress, 10);
  b(start + 12000, m);
  assert.equal(call("b", "pulse", {}, start + 13000).battles[0].mine, 9);
});
test("a small group can clear a group attack alone, even if more players join later", () => {
  const { player, attack, call } = fixture();
  const hit = player("ally");
  const m = attack(2);
  const sender = call("sender", "state");
  assert.equal(sender.battles[0].kind, 1);
  assert.deepEqual(sender.stock, [1, 1, 0, 1]);
  for (let i = 0; i < 4; i++) player("late" + i);
  call("ally", "defend", { target: m });
  for (let i = 1; i <= trial.goal; i++) hit(start + i * 1000, m);
  const battle = call("ally", "pulse", {}, start + 11000).battles[0];
  assert.equal(battle.status, "cleared");
  assert.equal(battle.kind, 1);
});
test("group eligibility counts distinct recently active opponents only", () => {
  const { player, attack, call } = fixture();
  call("idle", "join", { side: 0 }, start - trial.duration);
  for (let i = 0; i < 4; i++) player("ally" + i);
  call("other", "join", { side: 1 });
  attack(2);
  assert.equal(call("sender", "state").battles[0].kind, 1);
});
test("five distinct defenders on the same ten beats, never four, mixed beats or duplicate retries", () => {
  const { call, player, attack, db } = fixture();
  const hits = Array.from({ length: 5 }, (_, i) => player("ally" + i));
  const m = attack(2);
  const state = (time) => call("observer", "pulse", {}, time).battles[0];
  hits.forEach((_, i) => call("ally" + i, "defend", { target: m }));
  hits.forEach((hit, i) => hit(start + 1000 * i, m));
  for (const hit of hits.slice(0, 4)) hit(start + 5000, m);
  hits[0](start + 5020, m);
  assert.equal(state(start + 5500).progress, 0);
  for (let n = 6; n < 16; n++) {
    const time = start + n * 1000;
    hits.forEach((hit, i) => hit(time, m, {}, i * 90));
    assert.equal(state(time + 450).progress, n - 5);
  }
  assert.equal(state(start + 16000).status, "cleared");
  assert.equal(db.prepare("select count(*) n from successes").get().n, 10);
  assert.equal(call("ally1", "pulse", {}, start + 16000).sync.n, 5);
});
test("expiry wins the race with the last solo note", () => {
  const { call, attack, player } = fixture();
  const hit = player("defender"),
    m = attack(1);
  call("defender", "defend", { target: m });
  for (let i = 1; i <= 9; i++) hit(start + i * 1000, m);
  hit(start + trial.duration - 1000, m, {}, 1000);
  const final = call("defender", "pulse", {}, start + trial.duration)
    .battles[0];
  assert.equal(final.status, "expired");
  assert.equal(final.progress, 9);
});
test("mock odds freeze, cancel and duplicate delivery are safe, reverse-side dispel works", () => {
  const { call, player, attack, db } = fixture();
  const hit = player("rapid");
  hit(start, null, {
    count: 6,
    times: [0, 50, 100, 150, 200, 250].map((x) => start + x),
  });
  const tool = call("rapid", "offer", { kind: "tool" }, start + 500).offer;
  assert.equal(tool.weights[0], 31);
  call("rapid", "skip", { target: tool.id }, start + 600);
  assert.throws(() =>
    call("rapid", "redeem", { target: tool.id }, start + 5000),
  );
  const m = attack(0, 0);
  call("blue", "join", { side: 1 });
  const target = call("blue", "offer", { kind: "defense" }).offer.id;
  assert.throws(() => call("blue", "redeem", { target }, start + 4000));
  call("blue", "watch", { target }, start + 5000);
  assert.throws(() => call("blue", "redeem", { target }, start + 7999));
  assert.equal(call("blue", "redeem", { target }, start + 8000).stock[3], 1);
  assert.throws(() => call("blue", "redeem", { target }, start + 8100));
  assert.equal(
    call("blue", "dispel", { target: m }, start + 8200).battles[1].status,
    "cleared",
  );
  assert.equal(
    db.prepare("select prize from prizes where id=?").get(target).prize,
    "긴급 해제 부적",
  );
});
test("disabled trial logs unavailability without affecting basic play", () => {
  const { db, player, call } = fixture();
  const original = trial.mocks;
  try {
    trial.mocks = false;
    const hit = player("a");
    assert.equal(call("a", "offer", { kind: "attack" }).offer, undefined);
    assert.equal(
      db.prepare("select status from events").get().status,
      "unavailable",
    );
    assert.equal(hit(start).red, 1);
  } finally {
    trial.mocks = original;
  }
});
test("blue pulls use the shared clock, regional counts respect opt-out and one player has one note", () => {
  const { player, call } = fixture();
  const hit = player("a");
  call("a", "region", { index: 1 });
  hit(start);
  const copy = call("b", "copy", {}, start + 320).copy;
  const response = call(
    "b",
    "pull",
    { doll: copy.id, index: 0, count: 1, times: [start + 40] },
    start + 390,
  );
  assert.equal(response.judgment.points, 100);
  const sync = call("b", "pulse", {}, start + 400).sync;
  assert.deepEqual(
    [sync.n, sync.blue, sync.red, sync.regions[0].n],
    [2, 1, 1, 1],
  );
  const own = call("a", "copy", {}, start + 410).copy;
  assert.equal(
    call(
      "a",
      "pull",
      { doll: own.id, index: 0, count: 1, times: [start + 50] },
      start + 420,
    ).judgment.points,
    10,
  );
  call("a", "region", { index: 0 }, start + 430);
  assert.equal(call("b", "pulse", {}, start + 500).sync.regions.length, 0);
});

test("waiting purifiers see availability only after the first strike, without doll data", () => {
  const { call, player } = fixture();
  const hit = player("origin");
  const check = () => call("viewer", "pulse", { waiting: true }, start + 400);
  assert.equal(check().ready, false);
  hit(start);
  const response = check();
  assert.equal(response.ready, true);
  assert(!("dolls" in response));
  assert(!JSON.stringify(response).includes("origin"));
  assert(!("ready" in call("viewer", "pulse")));
});

test("replaying a committed batch after losing the response never adds hits or rhythm points", () => {
  const { call, player } = fixture();
  const hit = player("a");
  for (const delay of [100, 1600, 9000])
    hit(start, null, { id: "dropped-response" }, delay);
  const state = call("a", "state", { span: "week" }, start + 10000);
  assert.equal(state.red, 1);
  assert.equal(state.dolls[0].n[0].h, 1);
  assert.equal(state.ranks.rows[0].points, 100);
});

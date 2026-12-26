import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { rewardedAds } from "./ads.js";
import { game } from "./game.js";
import { ID } from "./markets.js";

const key = Buffer.alloc(32, 17);
const start = Date.UTC(2026, 11, 25);
function setup(t, enabled = true) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const ads = rewardedAds(db, { enabled, key });
  const p = { day: 50, bag: [1, 0, 0] };
  const uid = "player";
  const view = (time = 0) => ads.view(uid, p, start + time);
  const action = (event, opts = {}, time = 0) => {
    const { id: target, version } = view(time);
    ads.action(
      uid,
      p,
      { op: "audio", event, id: randomUUID(), target, version, ...opts },
      start + time,
    );
    return view(time);
  };
  const step = (seq, opts = {}, time = (seq - 1) * 750) =>
    action(
      seq === 1 ? "START" : seq === 5 ? "COMPLETE" : "PROGRESS",
      {
        seq,
        position_ms: (seq - 1) * 750,
        duration_ms: 3000,
        audio_state: "UNKNOWN",
        occurred_at: new Date(start + time).toISOString(),
        ...opts,
      },
      time,
    );
  return { db, ads, p, uid, action, view, step };
}

test("ID optional audio: no fill, consent, decline, interruptions and expiry never grant", (t) => {
  const off = setup(t, false);
  assert.equal(off.action("OFFER").status, "NO_FILL");
  const { action, step, p, view, db, ads } = setup(t);
  const first = action("OFFER");
  assert.equal(first.status, "OFFERED");
  assert.deepEqual(action("OFFER"), first);
  assert.throws(() => step(1));
  assert.throws(() => action("ACCEPT", { version: "bad" }));
  assert.throws(() => action("ACCEPT", { target: "another session" }));
  assert.equal(action("DECLINE").status, "DECLINED");
  for (const event of ["MUTE", "PAUSE", "ERROR", "CANCEL"]) {
    action("OFFER");
    action("ACCEPT");
    step(1);
    assert.equal(action(event).status, "CANCELLED");
    assert.throws(() => step(2));
  }
  action("OFFER");
  assert.throws(() => action("ACCEPT", { target: view().id }, 120000));
  assert.equal(view(120000).status, "AVAILABLE");
  ads.maintain(start + 120000);
  assert.equal(
    db.prepare("select count(*) n from test_audio_sessions").get().n,
    0,
  );
  assert.equal(p.bag[0], 1);
});

test("ID TEST playback checks progress, server clock, sequence and daily cap", (t) => {
  const { action, step, p, view, db, ads, uid } = setup(t);
  action("OFFER");
  assert.equal(action("ACCEPT").status, "RESERVED");
  assert.throws(() => step(5));
  const id = randomUUID();
  step(1, { id });
  step(1, { id });
  assert.throws(() => step(1, { id, position_ms: 1 }));
  assert.throws(() => step(2, { id }));
  assert.throws(() => step(2, { audio_state: "MUTED" }));
  assert.throws(() => step(2, {}, 10));
  step(2);
  step(3);
  step(4);
  assert.throws(() => step(5, {}, 2950));
  assert.throws(() => step(5, { duration_ms: 700 }));
  assert.throws(() => step(5, { reward: { amount: 99 } }));
  assert.deepEqual(p.bag, [1, 0, 0]);
  assert.equal(step(5).status, "REWARDED");
  step(5);
  assert.equal(action("OFFER").status, "REWARDED");
  assert.deepEqual(p.bag, [2, 0, 0]);
  assert.equal(
    rewardedAds(db, { enabled: true }).view(uid, p, start + 3500).status,
    "REWARDED",
  );
  p.day++;
  assert.equal(view().status, "AVAILABLE");
  ads.erase(uid);
  for (const table of ["publisher_reward_inbox", "test_audio_sessions"])
    assert.equal(db.prepare("select count(*) n from " + table).get().n, 0);
});

test("v1 mock reward webhook: signature, timestamp, placement, mode, duplicate and changed payload", (t) => {
  const { action, step, db, ads, p, uid } = setup(t);
  action("OFFER");
  action("ACCEPT");
  for (let i = 1; i <= 5; i++) step(i);
  const row = db.prepare("select * from publisher_reward_inbox").get();
  const { event_id } = row;
  const timestamp = start + 3000;
  function sign(changes = {}) {
    const body = JSON.stringify({
      event_id,
      event_type: "ad.reward.verified",
      ad_session_id: row.ad_session_id,
      offer_external_id: row.offer_ref,
      placement_id: "curse_nail_reward_id",
      mode: "TEST",
      reward: { type: "BONUS_NAIL", amount: 1 },
      verification_status: "VERIFIED",
      issued_at: new Date(timestamp).toISOString(),
      ...changes,
    });
    const digest = createHash("sha256").update(body).digest("hex");
    const signature = createHmac("sha256", key)
      .update([timestamp, event_id, digest].join("."))
      .digest("hex");
    return { timestamp, event_id, body, signature };
  }
  const receive = (message, now = timestamp) =>
    ads.receive(uid, p, message, now);
  receive(sign());
  assert.throws(() => receive(sign(), timestamp + 31000));
  assert.throws(() => receive(sign({ mode: "LIVE" })));
  assert.throws(() => ads.receive("else", p, sign(), timestamp));
  assert.equal(p.bag[0], 2);
  // Simulate first delivery with a VERIFIED session and an empty inbox.
  db.exec("delete from publisher_reward_inbox");
  p.bag[0] = 1;
  assert.throws(() => receive({ ...sign(), signature: "0".repeat(64) }));
  for (const changes of [
    { mode: "LIVE" },
    { placement_id: "wrong" },
    { ad_session_id: "wrong" },
    { reward: { type: "BONUS_NAIL", amount: 10 } },
    { verification_status: "DECLINED" },
  ])
    assert.throws(() => receive(sign(changes)));
  assert.equal(p.bag[0], 1);
  receive(sign());
  receive(sign());
  assert.equal(p.bag[0], 2);
});

test("ID game: a failed save rolls back the inbox and completion together", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const act = game(db, ID);
  const state = () => act("guest", { op: "state" }, start);
  const { w, audio } = state();
  if (audio.status === "NO_FILL") {
    assert.equal(
      act("guest", { op: "audio", event: "OFFER", id: randomUUID(), w }, start)
        .audio.status,
      "NO_FILL",
    );
    return;
  }
  const send = (event, data = {}, time = 0) =>
    act(
      "guest",
      { op: "audio", w, event, id: randomUUID(), ...data },
      start + time,
    );
  const { id: target, version } = send("OFFER").audio;
  send("ACCEPT", { target, version });
  const packet = (seq) => ({
    id: randomUUID(),
    seq,
    target,
    position_ms: (seq - 1) * 750,
    duration_ms: 3000,
    audio_state: "UNKNOWN",
    occurred_at: new Date(start + (seq - 1) * 750).toISOString(),
  });
  send("START", packet(1));
  for (let i = 2; i <= 4; i++) send("PROGRESS", packet(i), (i - 1) * 750);
  const complete = packet(5);
  db.exec(
    "CREATE TRIGGER broken_save BEFORE INSERT ON players BEGIN SELECT RAISE(ABORT,'failed save'); END",
  );
  assert.throws(() => send("COMPLETE", complete, 3000), /failed save/);
  db.exec("DROP TRIGGER broken_save");
  assert.equal(
    db.prepare("select count(*) n from publisher_reward_inbox").get().n,
    0,
  );
  assert.equal(state().bag[0], 1);
  assert.equal(send("COMPLETE", complete, 3000).bag[0], 2);
  assert.equal(send("COMPLETE", complete, 3200).bag[0], 2);
});

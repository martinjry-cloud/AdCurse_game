import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { publisher } from "./publisher.js";

const key = randomUUID();
const env = { ADS_URL: "http://127.0.0.1:1", VOICE_AD_KEY: key };
test("Optional integration refuses invalid endpoints and fails closed when offline", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const create = (env) =>
    publisher(db, { app: "voice-id", env, grant: assert.fail });
  for (const ADS_URL of [
    "http://192.0.2.20",
    "https://test.invalid/x",
    "https://user@example.org",
    "file:///test",
  ])
    assert.throws(() => create({ ...env, ADS_URL }));
  assert.throws(() => create({ ...env, VOICE_AD_KEY: "" }));
  for (const config of [{}, env]) {
    const ads = create(config);
    const offer = { id: randomUUID(), event: "OFFER" };
    assert.equal((await ads.action("p", "r", offer)).status, "NO_FILL");
    for (const fields of [
      { mode: "LIVE" },
      { reward: { type: "BONUS_NAIL", amount: 50 } },
      { placement_id: "another" },
    ]) {
      await assert.rejects(ads.action("p", "r", { ...offer, ...fields }));
    }
  }
});
test("Only a signed, matching, pending reward can change a player's inventory, exactly once", async (t) => {
  const db = new DatabaseSync(":memory:");
  const event = {
    event_id: randomUUID(),
    event_type: "ad.reward.verified",
    ad_session_id: randomUUID(),
    offer_external_id: randomUUID(),
    placement_id: "voice_postgame_reward_id",
    mode: "TEST",
    reward: { type: "BONUS_ROUND", amount: 1 },
    verification_status: "VERIFIED",
    issued_at: new Date().toISOString(),
  };
  let fail = true;
  db.exec("create table wallet(owner text, rounds integer)");
  const adapter = publisher(db, {
    app: "voice-id",
    env,
    grant(uid, s) {
      assert.equal(s.roundId, "abc");
      db.prepare("insert into wallet values(?,1)").run(uid);
      if (fail) throw Error("interrupted database transaction");
    },
  });
  const server = createServer(adapter.route);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    db.close();
  });
  async function deliver(changes = {}, time = Date.now(), secret = key) {
    const body = JSON.stringify({ ...event, ...changes });
    const hash = createHash("sha256").update(body).digest("hex");
    const id = changes.event_id || event.event_id;
    const sig = createHmac("sha256", secret)
      .update([time, id, hash].join("."))
      .digest("hex");
    const result = await fetch(
      "http://127.0.0.1:" + server.address().port + "/v1/webhooks/ads-rewards",
      {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-ad-event-id": id,
          "x-ad-timestamp": String(time),
          "x-ad-signature": sig,
        },
      },
    );
    return result.status;
  }
  db.prepare(
    "insert into ad_links(uid,roundId,external,id,status) values('user','abc',?,?,'PLAYING')",
  ).run(event.offer_external_id, event.ad_session_id);
  assert.equal(await deliver(), 403);
  db.exec("update ad_links set status='PENDING'");
  assert.equal(await deliver(), 403);
  assert.equal(db.prepare("select count(*) n from ad_receipts").get().n, 0);
  fail = false;
  assert.equal(await deliver({}, Date.now(), "bad-key"), 403);
  assert.equal(await deliver({}, Date.now() - 31000), 403);
  for (const modified of [
    { reward: { type: "BONUS_ROUND", amount: 2 } },
    { mode: "LIVE" },
    { offer_external_id: randomUUID() },
    { placement_id: "curse_nail_reward_id" },
    { verification_status: "REJECTED" },
  ])
    assert.equal(await deliver(modified), 403);
  assert.equal(db.prepare("select count(*) n from wallet").get().n, 0);
  assert.deepEqual(
    await Promise.all([deliver(), deliver(), deliver()]),
    [204, 204, 204],
  );
  assert.equal(await deliver({ event_id: randomUUID() }), 403);
  assert.equal(await deliver({ unexpected: true }), 403);
  assert.equal(adapter.view("user", "abc").status, "REWARDED");
  assert.equal(
    db.prepare("select sum(rounds) n from wallet where owner='user'").get().n,
    1,
  );
  adapter.erase("user");
  assert.equal(await deliver(), 410);
  assert.equal(await deliver({}, Date.now(), "wrong-key"), 403);
  assert.equal(await deliver({ ad_session_id: randomUUID() }), 403);
  assert.equal(db.prepare("select count(*) n from ad_receipts").get().n, 0);
  assert.equal(adapter.view("user", "abc").status, "AVAILABLE");
});

test("An expired offer can recover from a lost completion response, without trusting a GET for reward", async (t) => {
  const db = new DatabaseSync(":memory:");
  const id = randomUUID(),
    ref = randomUUID();
  let state = "VERIFIED";
  const upstream = createServer((req, res) => {
    assert.equal(req.headers.authorization, "Bearer " + key);
    assert.equal(req.url, "/v1/ad-sessions/" + id);
    res.end(
      JSON.stringify({
        mode: "TEST",
        billable: false,
        placement_id: "voice_postgame_reward_id",
        offer_version: "reward_round_v1",
        offer_external_id: ref,
        session_id: id,
        reward: { type: "BONUS_ROUND", amount: 1 },
        expires_at: new Date(0).toISOString(),
        duration_ms: 3000,
        state,
      }),
    );
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  t.after(() => {
    upstream.close();
    db.close();
  });
  const ads = publisher(db, {
    app: "voice-id",
    grant: assert.fail,
    env: { ...env, ADS_URL: "http://127.0.0.1:" + upstream.address().port },
  });
  db.prepare(
    "insert into ad_links(uid,roundId,external,id,status,expires) values('user','abc',?,?,'PENDING',0)",
  ).run(ref, id);
  const status = () =>
    ads.action("user", "abc", { event: "STATUS", id: randomUUID() });
  assert.equal((await status()).status, "PENDING");
  state = "EXPIRED";
  assert.equal((await status()).status, "CANCELLED");
  const task = ads.action("user", "abc", { event: "OFFER", id: randomUUID() });
  ads.erase("user");
  await assert.rejects(task);
  assert.equal(ads.view("user", "abc").status, "AVAILABLE");
});

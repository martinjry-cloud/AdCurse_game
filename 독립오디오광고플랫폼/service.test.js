import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID, createHash, createHmac } from "node:crypto";
import { once } from "node:events";
import { makeServer } from "./server.js";
import { openAds, pcm, placements } from "./service.js";

const voice = "voice-id",
  curse = "curse-id";
const keys = { [voice]: "a".repeat(36), [curse]: "b".repeat(36) };
const admin = "admin",
  finance = "finance",
  advertiser = "advertiser";
const sessions = "/v1/ad-sessions",
  campaigns = "/v1/admin/campaigns",
  overview = "/v1/admin/overview",
  supply = "/v1/admin/supply";
function input(app, change = {}) {
  return {
    publisher_id: app,
    app_id: app,
    placement_id: placements[app].placement,
    scope_subject: "anonymous",
    offer_external_id: randomUUID(),
    game_session_external_id: randomUUID(),
    country_code: "ID",
    locale: "id-ID",
    device_context: "SCREEN_ON",
    mode: "TEST",
    offer_version: placements[app].version,
    max_duration_ms: 15000,
    ...change,
  };
}
const err = (status) => (e) => e.status === status;
function fixture(t, config = {}) {
  let time = Date.parse("2026-01-12T16:00:00Z");
  const now = () => time,
    stamp = () => new Date(time).toISOString();
  const ads = openAds({ keys, now, ...config });
  t.after(() => ads.db.close());
  const step = (ms) => {
    time += ms;
  };
  const get = (role, path = overview) => ads.request(role, "GET", path);
  const post = (role, path, b = {}, id = randomUUID()) => ads.request(role, "POST", path, b, id);
  const offer = (app = voice, change = {}) => post(app, sessions, input(app, change));
  const action = (s, path, b, id) =>
    post(
      s.reward.type === "BONUS_NAIL" ? curse : voice,
      sessions + "/" + s.session_id + "/" + path,
      b,
      id,
    );
  const accept = (s, changes = {}) =>
    action(s, "accept", {
      offer_version: s.offer_version,
      decision: "ACCEPTED",
      consent_method: "SCREEN",
      client_occurred_at: stamp(),
      ...changes,
    });
  const media = (r) =>
    ads.media(
      r.session_id,
      new URL(r.creative.media_url, "http://localhost").searchParams.get("sig"),
    );
  const event = (r, seq, changes = {}) => ({
    events: [
      {
        event_id: randomUUID(),
        seq,
        type: seq === 1 ? "START" : seq === 5 ? "COMPLETE" : "PROGRESS",
        position_ms: Math.round(((seq - 1) * r.duration_ms) / 4),
        duration_ms: r.duration_ms,
        audio_state: "UNKNOWN",
        occurred_at: stamp(),
        ...changes,
      },
    ],
  });
  function play(r) {
    assert.equal(r.state, "RESERVED");
    assert.ok(media(r).byteLength > 44);
    for (let seq = 1; seq <= 5; seq++) {
      if (seq > 1) step(Math.ceil(r.duration_ms / 4));
      const receipt = event(r, seq);
      const result = action(r, "events", receipt);
      assert.equal(result.state, seq === 5 ? "VERIFIED" : "PLAYING");
      assert.deepEqual(action(r, "events", receipt), result);
      if (seq === 5) return result;
    }
  }
  const create = (role = advertiser, body = {}) =>
    post(role, campaigns, {
      advertiser: "Other",
      title: "Uji",
      script: "Main lagi",
      rights: true,
      target: "both",
      starts_at: stamp(),
      ends_at: new Date(now() + 86400000 * 3).toISOString(),
      source: "DIRECT_TEST",
      cpm_idr: "20000",
      budget_idr: "1000",
      daily_idr: "200",
      ...body,
    }).id;
  const transition = (id, status, role = admin) =>
    post(role, campaigns + "/" + id + "/transition", { status });
  const fund = (id, role = finance) =>
    post(role, campaigns + "/" + id + "/funding", { reference: "simulated receipt" });
  return {
    ...ads,
    rawMedia: ads.media,
    step,
    now,
    offer,
    action,
    accept,
    get,
    post,
    media,
    event,
    play,
    create,
    transition,
    fund,
  };
}

test("two scoped placements, opt-in before audio, idempotent completion and HMAC outbox retry", async (t) => {
  const f = fixture(t);
  for (const app of [voice, curse]) {
    const body = input(app),
      key = randomUUID();
    const s = f.post(app, sessions, body, key);
    assert.equal(s.state, "OFFERED");
    assert.equal(s.creative, undefined);
    assert.deepEqual(f.post(app, sessions, body, key), s);
    assert.deepEqual(f.post(app, sessions, body), s);
    assert.throws(() => f.post(app, sessions, input(app), key), err(409));
    assert.throws(() => f.post(app, sessions, { ...body, scope_subject: "other" }), err(409));
    assert.throws(
      () => f.get(app === voice ? curse : voice, sessions + "/" + s.session_id),
      err(404),
    );
    const r = f.accept(s, { consent_method: app === voice ? "VOICE" : "SCREEN" });
    assert.equal(r.duration_ms, 3000);
    assert.equal(r.source_type, "HOUSE");
    assert.equal(r.billable, false);
    assert.throws(() => f.rawMedia(s.session_id, "invalid"), err(403));
    assert.throws(() => f.action(r, "events", f.event(r, 1)), err(409));
    const result = f.play(r);
    assert.throws(() => f.media(r), err(403));
    assert.equal(result.webhook_status, "PENDING");
    const attempts = [];
    const send = async (url, { headers, body }) => {
      assert.equal(url, "mock:" + app);
      const parsed = JSON.parse(body),
        id = parsed.event_id,
        stamp = headers["x-ad-timestamp"];
      assert.equal(parsed.event_type, "ad.reward.verified");
      assert.equal(parsed.offer_external_id, s.offer_external_id);
      assert.equal(id, result.reward_event_id);
      assert.equal(headers["x-ad-event-id"], id);
      assert.deepEqual(parsed.reward, {
        type: app === curse ? "BONUS_NAIL" : "BONUS_ROUND",
        amount: 1,
      });
      assert.equal(parsed.ad_session_id, s.session_id);
      const digest = createHash("sha256").update(body).digest("hex");
      const sig = createHmac("sha256", keys[app])
        .update([stamp, id, digest].join("."))
        .digest("hex");
      assert.equal(headers["x-ad-signature"], sig);
      attempts.push(body);
      return { ok: attempts.length > 1 };
    };
    const flush = () => f.flush({ [app]: "mock:" + app }, send);
    await Promise.all([flush(), flush()]);
    await flush();
    assert.equal(attempts.length, 1);
    f.step(1000);
    await flush();
    await flush();
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0], attempts[1]);
    assert.equal(f.get(app, sessions + "/" + s.session_id).webhook_status, "DELIVERED");
    const report = f.get(app, "/v1/publishers/" + app + "/reports").rows;
    assert.equal(report.length, 1);
    assert.equal(report[0].verified, 1);
    assert.equal(report[0].app, app);
    assert.ok(!("subject" in report[0]));
  }
  assert.deepEqual(
    f.get(admin).ledger.map((l) => l.kind),
    ["ZERO_CHARGE", "RESERVE", "ZERO_CHARGE", "RESERVE"],
  );
  assert.equal(f.get(admin).totals.find((r) => r.kind === "ZERO_CHARGE").amount, "0");
});

test("publisher and console isolation, rejection of LIVE and unapproved placement/context", (t) => {
  const f = fixture(t);
  for (const change of [
    { mode: "LIVE" },
    { country_code: "KR" },
    { placement_id: "curse_tool_reward_id" },
    { app_id: curse },
    { publisher_id: curse },
    { reward: { amount: 20 } },
    { offer_version: "unreviewed" },
    { device_context: "LOCKED" },
  ]) {
    assert.throws(() => f.offer(voice, change), err(403));
  }
  assert.throws(() => f.get(voice), err(403));
  assert.throws(() => f.post(admin, sessions, input(voice)), err(403));
  assert.throws(() => f.post(voice, sessions, input(voice), ""), err(400));
  assert.equal(f.offer(voice, { max_duration_ms: 2900 }).state, "NO_FILL");
  const s = f.offer(curse);
  assert.throws(() => f.accept(s, { consent_method: "VOICE" }), err(400));
  assert.throws(() => f.accept(s, { decision: "DECLINED" }), err(400));
  assert.equal(f.action(s, "decline").state, "DECLINED");
  assert.throws(() => f.accept(s), err(409));
  assert.equal(f.get(admin).ledger.length, 0);
});

test("fast forward, stale sequence, duplicate events, interruptions, timeout, emergency stop", (t) => {
  const f = fixture(t);
  const r = f.accept(f.offer());
  f.media(r);
  const start = f.event(r, 1);
  f.action(r, "events", start);
  assert.throws(() => f.action(r, "events", f.event(r, 3)), err(409));
  assert.throws(() => f.action(r, "events", f.event(r, 2)), err(409));
  assert.throws(() => f.action(r, "events", f.event(r, 1)), err(409));
  assert.throws(
    () => f.action(r, "events", f.event(r, 2, { event_id: start.events[0].event_id })),
    err(409),
  );
  f.step(750);
  assert.throws(() => f.action(r, "events", f.event(r, 2, { type: "COMPLETE" })), err(400));
  assert.equal(f.action(r, "events", f.event(r, 2, { audio_state: "MUTED" })).state, "CANCELLED");
  const waiting = f.accept(f.offer());
  f.step(120001);
  assert.throws(() => f.media(waiting), err(403));
  assert.equal(f.get(voice, sessions + "/" + waiting.session_id).state, "EXPIRED");
  const active = f.accept(f.offer());
  assert.equal(f.accept(f.offer()).state, "NO_FILL");
  f.post(admin, supply, { enabled: false });
  assert.throws(() => f.media(active), err(403));
  assert.equal(f.offer().state, "NO_FILL");
  assert.equal(f.get(admin).ledger.filter((r) => r.kind === "RELEASE").length, 3);
  assert.equal(f.get(admin).delivery.total, 0);
  f.post(admin, supply, { enabled: true });
  assert.equal(f.offer().state, "OFFERED");
});

test("per-user and global limits use the reservation day in Jakarta", (t) => {
  const f = fixture(t, { dailyLimit: 2, subjectLimit: 1 });
  f.play(f.accept(f.offer()));
  assert.equal(f.offer().state, "NO_FILL");
  f.play(f.accept(f.offer(curse)));
  assert.equal(f.offer(voice, { scope_subject: "another" }).state, "NO_FILL");
  f.step(3600000);
  assert.equal(f.offer().state, "OFFERED");
  assert.equal(f.get(admin).day, "2026-01-13");
});

test("Studio visibility, immutable campaign, funding, reserve and append-only correction", (t) => {
  const f = fixture(t);
  const id = f.create();
  const other = f.create(admin, { source: "HOUSE" });
  const data = f.get(advertiser);
  assert.deepEqual(
    data.campaigns.map((c) => c.id),
    [id],
  );
  assert.ok(!data.ledger);
  assert.throws(() => f.preview(advertiser, other), err(404));
  assert.throws(() => f.transition(other, "IN_REVIEW", advertiser), err(404));
  assert.throws(() => f.post(advertiser, supply, { enabled: false }), err(403));
  assert.throws(() => f.transition(id, "ACTIVE"), err(409));
  assert.throws(() => f.fund(id), err(409));
  f.transition(id, "IN_REVIEW", advertiser);
  assert.throws(() => f.transition(id, "APPROVED", advertiser), err(403));
  f.transition(id, "APPROVED");
  assert.throws(() => f.transition(id, "ACTIVE"), err(409));
  assert.throws(() => f.fund(id, admin), err(403));
  f.fund(id);
  assert.throws(() => f.fund(id), err(409));
  f.transition(id, "ACTIVE");
  f.transition("house", "PAUSED");
  const before = f.offer();
  f.transition(id, "PAUSED");
  assert.equal(f.accept(before).state, "NO_FILL");
  f.transition(id, "ACTIVE");
  const r = f.accept(f.offer());
  assert.equal(r.source_type, "DIRECT_TEST");
  assert.equal(r.billable, false);
  f.play(r);
  const entry = f.get(finance).ledger[0];
  assert.equal(entry.amount, "20000000");
  assert.equal(entry.kind, "CHARGE");
  const reverse = (role) => f.post(role, "/v1/admin/reversal", { entry: entry.id, reason: "test" });
  assert.throws(() => reverse(admin), err(403));
  reverse(finance);
  assert.throws(() => reverse(finance), err(409));
  const report = f.get(finance);
  assert.equal(report.ledger[0].original, entry.id);
  assert.equal(report.ledger[0].amount, entry.amount);
  assert.equal(report.totals.find((r) => r.kind === "CHARGE").amount, entry.amount);
  assert.equal(report.totals.find((r) => r.kind === "REVERSAL").amount, entry.amount);
  assert.throws(() => f.db.exec("DELETE FROM ledger"), /APPEND_ONLY/);
  assert.throws(() => f.db.exec("UPDATE campaigns SET unit=0"), /IMMUTABLE_CREATIVE/);
});

test("100 offers contend for 10 daily slots, release works and total cannot be exceeded", (t) => {
  const f = fixture(t);
  const id = f.create(advertiser, { budget_idr: "220" });
  f.transition("house", "PAUSED");
  f.transition(id, "IN_REVIEW");
  f.transition(id, "APPROVED");
  f.fund(id);
  f.transition(id, "ACTIVE");
  const waiting = Array.from({ length: 100 }, () =>
    f.offer(voice, { scope_subject: randomUUID() }),
  );
  assert.ok(waiting.every((r) => r.state === "OFFERED"));
  const accepted = waiting.map((s) => f.accept(s));
  assert.equal(accepted.filter((r) => r.state === "RESERVED").length, 10);
  const usage = () => f.get(advertiser).campaigns[0];
  assert.equal(usage().reserved, usage().daily);
  const r = accepted.shift();
  f.action(r, "cancel");
  assert.equal(f.action(f.accept(f.offer()), "cancel").state, "CANCELLED");
  for (const active of accepted.slice(0, 9)) f.play(active);
  f.play(f.accept(f.offer()));
  assert.equal(f.offer().state, "NO_FILL");
  f.step(3600000);
  f.play(f.accept(f.offer()));
  assert.equal(f.offer().state, "NO_FILL");
  const c = usage();
  assert.equal(c.spent, c.funded);
  assert.equal(c.reserved, "0");
  assert.equal(c.finished, 11);
  assert.equal(c.today, "20000000");
});

test("invalid WAV, missing rights, invalid budget and non-integral monetary inputs", (t) => {
  const f = fixture(t);
  const wav = readFileSync(new URL("./house.wav", import.meta.url));
  assert.equal(pcm(wav).duration, 3000);
  f.create(admin, { wav: wav.toString("base64") });
  assert.throws(() => f.create(admin, { wav: "YmFk" }), err(422));
  for (const data of [
    { rights: false },
    { daily_idr: "100000" },
    { budget_idr: "1.99" },
    { cpm_idr: 12 },
    { cpm_idr: "-1" },
    { source: "LIVE" },
  ]) {
    assert.throws(() => f.create(admin, data), err(400));
  }
  wav.writeUInt16LE(2, 22);
  assert.throws(() => pcm(wav), err(422));
});

test("HTTP bearer auth, size checks, idempotency and signed media", async (t) => {
  const env = {
    VOICE_AD_KEY: keys[voice],
    CURSE_AD_KEY: keys[curse],
    ADS_ADMIN_KEY: "c".repeat(40),
    ADS_DB: ":memory:",
  };
  assert.throws(() => makeServer({ ...env, CURSE_AD_KEY: env.VOICE_AD_KEY }), /separate keys/);
  assert.throws(() => makeServer({ ...env, VOICE_WEBHOOK: "https://example.org/" }), /127.0.0.1/);
  const app = makeServer(env).listen(0, "127.0.0.1");
  t.after(() => app.close());
  await once(app, "listening");
  const api = (path, opts) => fetch("http://127.0.0.1:" + app.address().port + path, opts);
  assert.equal((await api("/healthz")).status, 200);
  assert.equal((await api(overview)).status, 401);
  assert.equal(
    (await api(overview, { headers: { origin: "https://foreign.invalid" } })).status,
    403,
  );
  const post = (path, body, key) =>
    api(path, {
      method: "POST",
      headers: {
        authorization: "Bearer " + keys[voice],
        "content-type": "application/json",
        ...(key ? { "idempotency-key": key } : {}),
      },
      body: JSON.stringify(body),
    });
  assert.equal((await post(sessions, input(voice))).status, 400);
  assert.equal((await post(sessions, { bad: ".".repeat(17000) }, "huge")).status, 413);
  const body = input(voice);
  const req = () => post(sessions, body, "first").then((r) => r.json());
  const s = await req();
  assert.deepEqual(await req(), s);
  assert.equal((await post(sessions, input(voice), "first")).status, 409);
  const r = await post(
    sessions + "/" + s.session_id + "/accept",
    {
      decision: "ACCEPTED",
      offer_version: s.offer_version,
      consent_method: "SCREEN",
      client_occurred_at: new Date().toISOString(),
    },
    "ok",
  ).then((r) => r.json());
  const audio = await api(r.creative.media_url);
  assert.equal(audio.headers.get("content-type"), "audio/wav");
  assert.equal((await audio.arrayBuffer()).byteLength, 132344);
  assert.equal((await api(r.creative.media_url + "x")).status, 403);
});

test("HTTP burst of 100 simultaneous accept requests cannot spend more than 10 slots", async (t) => {
  const env = {
    VOICE_AD_KEY: keys[voice],
    ADS_ADMIN_KEY: "c".repeat(40),
    ADS_FINANCE_KEY: "d".repeat(40),
    ADS_DB: ":memory:",
  };
  const app = makeServer(env).listen(0, "127.0.0.1");
  t.after(() => app.close());
  await once(app, "listening");
  const api = async (path, key = keys[voice], body) => {
    const headers = { authorization: "Bearer " + key };
    const options = { headers };
    if (body) {
      headers["content-type"] = "application/json";
      headers["idempotency-key"] = randomUUID();
      options.method = "POST";
      options.body = JSON.stringify(body);
    }
    const response = await fetch("http://127.0.0.1:" + app.address().port + path, options);
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    return result;
  };
  const operator = env.ADS_ADMIN_KEY;
  const { id } = await api(campaigns, operator, {
    advertiser: "Testing",
    title: "Test",
    script: "Main lagi",
    rights: true,
    target: voice,
    source: "DIRECT_TEST",
    starts_at: new Date().toISOString(),
    ends_at: new Date(Date.now() + 3600000).toISOString(),
    cpm_idr: "20000",
    budget_idr: "200",
    daily_idr: "200",
  });
  const path = campaigns + "/" + id;
  const transition = (status) => api(path + "/transition", operator, { status });
  await api(campaigns + "/house/transition", operator, { status: "PAUSED" });
  await transition("IN_REVIEW");
  await transition("APPROVED");
  await api(path + "/funding", env.ADS_FINANCE_KEY, { reference: "test" });
  await transition("ACTIVE");
  const waiting = await Promise.all(
    Array.from({ length: 100 }, () =>
      api(sessions, keys[voice], input(voice, { scope_subject: randomUUID() })),
    ),
  );
  assert.equal(waiting.filter((s) => s.state === "OFFERED").length, 100);
  const accepted = await Promise.all(
    waiting.map((s) =>
      api(sessions + "/" + s.session_id + "/accept", keys[voice], {
        decision: "ACCEPTED",
        offer_version: s.offer_version,
        consent_method: "SCREEN",
        client_occurred_at: new Date().toISOString(),
      }),
    ),
  );
  assert.equal(accepted.filter((s) => s.state === "RESERVED").length, 10);
  assert.equal(accepted.filter((s) => s.state === "NO_FILL").length, 90);
  const report = await api(overview, operator);
  const usage = report.campaigns.find((c) => c.id === id);
  assert.equal(usage.reserved, "200000000");
  assert.equal(usage.spent, "0");
  assert.equal(usage.reserved, usage.funded);
  assert.equal(report.totals.find((r) => r.kind === "RESERVE").amount, usage.reserved);
});

test("expiration across midnight releases the original reservation day exactly once", async (t) => {
  const f = fixture(t);
  f.step(3599000);
  const r = f.accept(f.offer());
  f.step(121000);
  await f.flush({});
  await f.flush({});
  const data = f.get(admin);
  assert.equal(data.day, "2026-01-13");
  assert.equal(f.get(voice, sessions + "/" + r.session_id).state, "EXPIRED");
  assert.deepEqual(
    data.totals.map((r) => [r.day, r.kind, r.entries]),
    [
      ["2026-01-12", "RELEASE", 1],
      ["2026-01-12", "RESERVE", 1],
    ],
  );
});

import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

// Only the ID sandbox uses this placement. The client never selects the
// provider, country, mode, placement, amount or recipient of a callback.
const placement = "curse_nail_reward_id";
const version = "nail_test_v1";
const duration = 3000;
const reward = { type: "BONUS_NAIL", amount: 1 };
const active = ["OFFERED", "RESERVED", "PLAYING"];
const hash = (body) => createHash("sha256").update(body).digest("hex");
const mac = (key, text) => createHmac("sha256", key).update(text).digest("hex");
const valid = (v) => {
  if (!v) throw Error("Sesi audio tidak valid. Coba lagi.");
};

// In-process simulation of v1. No network, billable impressions, or claim
// about a human listening. The creative is a locally synthesized sound effect.
class MockRewardedAds {
  constructor(key) {
    this.key = key;
  }

  offer(request, now) {
    valid(
      request.mode === "TEST" &&
        request.country_code === "ID" &&
        request.placement_id === placement &&
        request.max_duration_ms >= duration,
    );
    return {
      id: randomUUID(),
      offer: request.offer_external_id,
      status: "OFFERED",
      version: request.offer_version,
      duration_ms: duration,
      expires: now + 120000,
      events: [],
    };
  }

  accept(session, data, now) {
    valid(session.status === "OFFERED" && data.version === version);
    session.consent = {
      offer_version: version,
      consent_method: "SCREEN",
      accepted: now,
    };
    session.status = "RESERVED";
  }

  event(session, data, now) {
    const {
      event: type,
      id: event_id,
      seq,
      position_ms,
      duration_ms,
      audio_state,
      occurred_at,
    } = data;
    const events = session.events;
    const entry = {
      event_id,
      seq,
      type,
      position_ms,
      duration_ms,
      audio_state,
      occurred_at,
    };
    valid(Number.isInteger(seq) && seq >= 1 && seq <= 5);
    if (seq <= events.length) {
      valid(JSON.stringify(events[seq - 1].entry) === JSON.stringify(entry));
      return;
    }
    valid(
      seq === events.length + 1 &&
        session.status === (seq === 1 ? "RESERVED" : "PLAYING") &&
        type === (seq === 1 ? "START" : seq === 5 ? "COMPLETE" : "PROGRESS") &&
        duration_ms === duration &&
        position_ms === ((seq - 1) * duration) / 4 &&
        audio_state === "UNKNOWN" &&
        Number.isFinite(Date.parse(occurred_at)) &&
        typeof event_id === "string" &&
        !events.some((x) => x.entry.event_id === event_id),
    );
    // Use server time, with a small jitter margin on individual packets.
    // A single completion claim or a fast replay is insufficient.
    const elapsed = now - (events[0]?.received ?? now);
    valid(elapsed >= position_ms - 220 && elapsed < position_ms + 8000);
    if (seq === 5) valid(now - session.consent.accepted >= duration);
    events.push({ entry, received: now });
    session.status = seq === 5 ? "VERIFIED" : "PLAYING";
  }

  webhook(session, now) {
    valid(session.status === "VERIFIED");
    const event_id = randomUUID();
    const body = JSON.stringify({
      event_id,
      event_type: "ad.reward.verified",
      ad_session_id: session.id,
      offer_external_id: session.offer,
      placement_id: placement,
      mode: "TEST",
      reward,
      verification_status: "VERIFIED",
      issued_at: new Date(now).toISOString(),
    });
    return {
      timestamp: now,
      event_id,
      body,
      signature: mac(this.key, [now, event_id, hash(body)].join(".")),
    };
  }
}

// Called in the same SQLite transaction as the player's inventory write.
// A mock callback is private to the game server, never an /api action.
export function rewardedAds(
  db,
  {
    enabled = process.env.ID_TEST_AUDIO !== "0" &&
      process.env.TRIAL_REWARDS !== "0",
    key = randomBytes(32),
  } = {},
) {
  const provider = new MockRewardedAds(key);
  db.exec(`
    CREATE TABLE IF NOT EXISTS test_audio_sessions(
      owner TEXT PRIMARY KEY, day INTEGER, expires INTEGER, data TEXT
    );
    CREATE TABLE IF NOT EXISTS publisher_reward_inbox(
      event_id TEXT PRIMARY KEY, ad_session_id TEXT UNIQUE, offer_ref TEXT UNIQUE,
      body_hash TEXT, owner TEXT, day INTEGER, received INTEGER, UNIQUE(owner,day)
    );
  `);
  const run = (q, ...args) => db.prepare(q).run(...args);
  const one = (q, ...args) => db.prepare(q).get(...args);
  const read = (uid, p, now) =>
    JSON.parse(
      one(
        "select data from test_audio_sessions where owner=? and day=? and expires>?",
        uid,
        p.day,
        now,
      )?.data ?? "null",
    );
  const rewarded = (uid, p) =>
    one(
      "select 1 from publisher_reward_inbox where owner=? and day=?",
      uid,
      p.day,
    );

  function receive(uid, p, { timestamp, event_id, body, signature }, now) {
    const digest = hash(body);
    const expected = mac(key, [timestamp, event_id, digest].join("."));
    valid(
      Number.isSafeInteger(timestamp) &&
        Math.abs(now - timestamp) <= 30000 &&
        /^[0-9a-f]{64}$/.test(signature) &&
        timingSafeEqual(Buffer.from(expected), Buffer.from(signature)),
    );
    const old = one(
      "select owner,body_hash from publisher_reward_inbox where event_id=?",
      event_id,
    );
    if (old) {
      valid(old.owner === uid && old.body_hash === digest);
      return;
    }
    const e = JSON.parse(body);
    const session = read(uid, p, now);
    valid(
      enabled &&
        session?.status === "VERIFIED" &&
        e.event_id === event_id &&
        e.event_type === "ad.reward.verified" &&
        e.ad_session_id === session.id &&
        e.offer_external_id === session.offer &&
        e.placement_id === placement &&
        e.mode === "TEST" &&
        e.verification_status === "VERIFIED" &&
        e.reward?.type === reward.type &&
        e.reward.amount === reward.amount &&
        Math.abs(Date.parse(e.issued_at) - now) <= 30000,
    );
    run(
      "insert into publisher_reward_inbox values(?,?,?,?,?,?,?)",
      event_id,
      session.id,
      session.offer,
      digest,
      uid,
      p.day,
      now,
    );
    p.bag[0] += reward.amount;
  }

  function action(uid, p, b, now) {
    valid(
      (b.mode === undefined || b.mode === "TEST") &&
        (b.country_code === undefined || b.country_code === "ID") &&
        (b.placement_id === undefined || b.placement_id === placement) &&
        b.reward === undefined,
    );
    if (!enabled || rewarded(uid, p)) return;
    let session = read(uid, p, now);
    if (b.event === "OFFER") {
      if (active.includes(session?.status)) return;
      session = provider.offer(
        {
          publisher_id: "inyeon-test",
          app_id: "boneka-apes",
          placement_id: placement,
          scope_subject: mac(key, uid),
          offer_external_id: randomUUID(),
          game_session_external_id: randomUUID(),
          country_code: "ID",
          locale: "id-ID",
          device_context: "SCREEN_ON",
          mode: "TEST",
          offer_version: version,
          max_duration_ms: duration,
        },
        now,
      );
    } else {
      valid(
        session && session.id === b.target && active.includes(session.status),
      );
      if (b.event === "ACCEPT") provider.accept(session, b, now);
      else if (b.event === "DECLINE") {
        valid(session.status === "OFFERED");
        session.status = "DECLINED";
      } else if (["PAUSE", "MUTE", "CANCEL", "ERROR"].includes(b.event)) {
        // No resume after an interruption. A new opt-in is required.
        session.status = "CANCELLED";
        session.reason = b.event;
      } else provider.event(session, b, now);
    }
    run(
      "insert or replace into test_audio_sessions values(?,?,?,?)",
      uid,
      p.day,
      session.expires,
      JSON.stringify(session),
    );
    if (session.status === "VERIFIED")
      receive(uid, p, provider.webhook(session, now), now);
  }
  function view(uid, p, now) {
    if (!enabled) return { status: "NO_FILL" };
    if (rewarded(uid, p)) return { status: "REWARDED" };
    const session = read(uid, p, now);
    if (!session) return { status: "AVAILABLE" };
    const { id, status, duration_ms, version, expires } = session;
    return { id, status, duration_ms, version, expires };
  }
  return {
    action,
    // A second tab may continue playing. Cancel the optional trial instead
    // of rejecting a strike or accepting concurrent playback as a reward.
    interrupt(uid, p, now) {
      const session = read(uid, p, now);
      if (["RESERVED", "PLAYING"].includes(session?.status))
        action(uid, p, { event: "CANCEL", target: session.id }, now);
    },
    view,
    receive,
    erase(uid) {
      run("delete from publisher_reward_inbox where owner=?", uid);
      run("delete from test_audio_sessions where owner=?", uid);
    },
    maintain(now) {
      run("delete from test_audio_sessions where expires<=?", now);
      run(
        "delete from publisher_reward_inbox where received<?",
        now - 7 * 86400000,
      );
    },
  };
}

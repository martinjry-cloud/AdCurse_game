// Server-side adapter shared by the games. Its inbox lives in the SAME
// database and transaction as the inventory it updates. No browser keys.
import {
  createHmac,
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

const apps = {
  "voice-id": {
    placement: "voice_postgame_reward_id",
    reward: "BONUS_ROUND",
    version: "reward_round_v1",
    key: "VOICE_AD_KEY",
  },
  "curse-id": {
    placement: "curse_nail_reward_id",
    reward: "BONUS_NAIL",
    version: "nail_test_v1",
    key: "CURSE_AD_KEY",
  },
};
const digest = (data) => createHash("sha256").update(data).digest("hex");
const active = ["OFFERED", "RESERVED", "PLAYING"];
const valid = (ok) => {
  if (!ok)
    throw Object.assign(Error("Sesi audio tidak valid."), { status: 400 });
};
const token = (s) => typeof s === "string" && /^[\w-]{8,80}$/.test(s);
async function read(stream, limit) {
  const parts = [];
  for await (const chunk of stream) {
    limit -= chunk.length;
    valid(limit >= 0);
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}
export function publisher(db, { app, grant, env = process.env }) {
  valid(Object.hasOwn(apps, app));
  const { placement, reward, version, key: name } = apps[app];
  const key = env[name];
  const base = env.ADS_URL ? new URL(env.ADS_URL) : null;
  if (
    base &&
    (!/^[!-~]{32,256}$/.test(key || "") ||
      base.href !== base.origin + "/" ||
      (base.protocol !== "https:" &&
        !(base.protocol === "http:" && base.hostname === "127.0.0.1")))
  ) {
    throw Error("Check ADS_URL and " + name);
  }
  const mac = (data) => createHmac("sha256", key).update(data).digest("hex");
  db.exec(`
  CREATE TABLE IF NOT EXISTS ad_links(
   uid TEXT,roundId TEXT,external TEXT NOT NULL UNIQUE,id TEXT UNIQUE,
   status TEXT NOT NULL,expires INTEGER,duration_ms INTEGER,media TEXT,cap TEXT UNIQUE,
   PRIMARY KEY(uid,roundId));
  CREATE TABLE IF NOT EXISTS ad_removed(
   fingerprint TEXT PRIMARY KEY, removed INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS ad_receipts(
   event TEXT PRIMARY KEY,session TEXT UNIQUE,uid TEXT,roundId TEXT,body_hash TEXT,
   received INTEGER, UNIQUE(uid,roundId));
 `);
  const one = (q, ...p) => db.prepare(q).get(...p);
  const run = (q, ...p) => db.prepare(q).run(...p);
  const find = (uid, round) =>
    one("SELECT * FROM ad_links WHERE uid=? AND roundId=?", uid, round);
  function view(uid, round) {
    const row = find(uid, round);
    if (!base) return { status: "NO_FILL" };
    if (!row || (active.includes(row.status) && row.expires <= Date.now()))
      return { status: "AVAILABLE" };
    const { id, status, duration_ms, expires } = row;
    if (status === "REQUESTING") return { status: "AVAILABLE" };
    const reply = { id, status, duration_ms, expires, version };
    if (status === "RESERVED") reply.media_url = "/v1/audio-media/" + row.cap;
    return reply;
  }
  async function post(path, data, id) {
    const body = JSON.stringify(data);
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(new URL("/v1/ad-sessions" + path, base), {
          method: "POST",
          headers: {
            authorization: "Bearer " + key,
            "Content-Type": "application/json",
            "Idempotency-Key": id,
          },
          body,
          redirect: "error",
          signal: AbortSignal.timeout(path ? 2000 : 900),
        });
        if (!res.ok) {
          await res.body?.cancel();
          if (res.status < 500) valid(false);
          throw Error();
        }
        return JSON.parse((await read(res.body, 16384)).toString());
      } catch (err) {
        if (err.status || attempt) throw err;
      }
    }
  }
  function validate(r, external) {
    valid(
      r.mode === "TEST" &&
        r.billable === false &&
        r.placement_id === placement &&
        r.offer_version === version &&
        r.offer_external_id === external &&
        r.reward?.type === reward &&
        r.reward.amount === 1 &&
        token(r.session_id) &&
        Number.isFinite(Date.parse(r.expires_at)) &&
        (r.state === "NO_FILL" ||
          (Number.isInteger(r.duration_ms) &&
            r.duration_ms >= 1000 &&
            r.duration_ms <= 15000)),
    );
  }
  async function offer(uid, round, id) {
    const external = randomUUID();
    // A deletion or interruption while the network is slow must win over a stale response.
    run(
      "INSERT OR REPLACE INTO ad_links(uid,roundId,external,status,expires) VALUES(?,?,?,'REQUESTING',?)",
      uid,
      round,
      external,
      Date.now() + 10000,
    );
    try {
      const r = await post(
        "",
        {
          publisher_id: app,
          app_id: app,
          placement_id: placement,
          scope_subject: mac("user." + uid),
          offer_external_id: external,
          game_session_external_id: mac(JSON.stringify([uid, round])),
          country_code: "ID",
          locale: "id-ID",
          device_context: "SCREEN_ON",
          mode: "TEST",
          offer_version: version,
          max_duration_ms: 15000,
        },
        id,
      );
      validate(r, external);
      valid(["OFFERED", "NO_FILL"].includes(r.state));
      run(
        "UPDATE ad_links SET id=?,status=?,duration_ms=?,expires=? WHERE external=? AND status='REQUESTING'",
        r.session_id,
        r.state,
        r.duration_ms,
        Date.parse(r.expires_at),
        external,
      );
    } catch {
      run(
        "UPDATE ad_links SET status='NO_FILL' WHERE external=? AND status='REQUESTING'",
        external,
      );
    }
    return view(uid, round);
  }
  // If a COMPLETE response was lost, never trust a status query to grant.
  // Only release the round for a new offer after a definite negative result.
  async function reconcile(uid, round) {
    const s = find(uid, round);
    try {
      const result = await fetch(new URL("/v1/ad-sessions/" + s.id, base), {
        headers: { authorization: "Bearer " + key },
        signal: AbortSignal.timeout(1000),
        redirect: "error",
      });
      if (!result.ok) {
        await result.body?.cancel();
        return view(uid, round);
      }
      const reply = JSON.parse((await read(result.body, 16384)).toString());
      validate(reply, s.external);
      if (
        reply.session_id === s.id &&
        ["CANCELLED", "DECLINED", "EXPIRED", "NO_FILL"].includes(reply.state)
      )
        run(
          "UPDATE ad_links SET status='CANCELLED',cap=NULL,media=NULL WHERE external=? AND status='PENDING'",
          s.external,
        );
    } catch {} // Replay is delivered by the durable outbox when service returns.
    return view(uid, round);
  }
  async function perform(uid, round, b) {
    valid(
      token(b.id) &&
        typeof b.event === "string" &&
        b.reward === undefined &&
        (b.mode === undefined || b.mode === "TEST") &&
        (b.placement_id === undefined || b.placement_id === placement) &&
        (b.country_code === undefined || b.country_code === "ID"),
    );
    const current = view(uid, round);
    if (
      current.status === "PENDING" &&
      current.expires <= Date.now() &&
      ["OFFER", "STATUS"].includes(b.event)
    )
      return reconcile(uid, round);
    if (
      !base ||
      b.event === "STATUS" ||
      ["PENDING", "REWARDED"].includes(current.status)
    )
      return current;
    // Namespace caller-provided request IDs to the authenticated player.
    const id = mac(JSON.stringify([uid, round, b.id]));
    if (b.event === "OFFER")
      return active.includes(current.status) ? current : offer(uid, round, id);
    const s = find(uid, round);
    valid(s && active.includes(current.status) && s.id === b.target);
    let path, body;
    if (b.event === "ACCEPT") {
      valid(
        s.status === "OFFERED" &&
          (b.version === version ||
            (app === "voice-id" && b.version === undefined)),
      );
      const method = b.method ?? "SCREEN";
      valid(method === "SCREEN" || (method === "VOICE" && app === "voice-id"));
      path = "accept";
      body = {
        offer_version: version,
        decision: "ACCEPTED",
        consent_method: method,
        client_occurred_at: new Date().toISOString(),
      };
    } else if (
      ["DECLINE", "CANCEL", "PAUSE", "MUTE", "ERROR"].includes(b.event) ||
      b.audio_state === "MUTED"
    ) {
      path = b.event === "DECLINE" ? "decline" : "cancel";
      valid(path !== "decline" || s.status === "OFFERED");
      body = { reason: path === "decline" ? "DECLINE" : "CANCEL" };
    } else {
      const { event: type, seq, position_ms, duration_ms, occurred_at } = b;
      valid(
        ["START", "PROGRESS", "COMPLETE"].includes(type) &&
          Number.isInteger(seq) &&
          seq >= 1 &&
          seq <= 5 &&
          Number.isInteger(position_ms) &&
          position_ms >= 0 &&
          position_ms <= s.duration_ms &&
          duration_ms === s.duration_ms &&
          ["UNKNOWN", "KNOWN_AUDIBLE", undefined].includes(b.audio_state) &&
          typeof occurred_at === "string" &&
          occurred_at.length <= 40 &&
          Number.isFinite(Date.parse(occurred_at)),
      );
      path = "events";
      body = {
        events: [
          {
            event_id: id,
            seq,
            type,
            position_ms,
            duration_ms,
            audio_state: "UNKNOWN",
            occurred_at: new Date(occurred_at).toISOString(),
          },
        ],
        client_version: "demo-1",
      };
      // The callback can arrive before the response to COMPLETE.
      if (type === "COMPLETE") {
        valid(s.status === "PLAYING" && seq === 5);
        run(
          "UPDATE ad_links SET status='PENDING' WHERE external=?",
          s.external,
        );
      }
    }
    const expected =
      b.event === "COMPLETE" && path === "events" ? "PENDING" : s.status;
    try {
      const r = await post("/" + s.id + "/" + path, body, id);
      validate(r, s.external);
      valid(
        r.session_id === s.id &&
          r.duration_ms === s.duration_ms &&
          [
            "RESERVED",
            "PLAYING",
            "VERIFIED",
            "NO_FILL",
            "CANCELLED",
            "DECLINED",
          ].includes(r.state),
      );
      let cap = null,
        media = null;
      if (r.state === "RESERVED") {
        const url = new URL(r.creative.media_url, base);
        valid(
          url.origin === base.origin &&
            url.pathname === "/media/" + s.id &&
            !url.username &&
            !url.password,
        );
        media = url.href;
        cap = randomBytes(32).toString("hex");
      }
      run(
        "UPDATE ad_links SET status=?,expires=?,cap=?,media=? WHERE external=? AND status=?",
        r.state === "VERIFIED" ? "PENDING" : r.state,
        Date.parse(r.expires_at),
        cap,
        media,
        s.external,
        expected,
      );
    } catch (err) {
      // Ambiguous completion may still have a pending outbox delivery.
      if (expected !== "PENDING" || err.status) interrupt(uid, round, expected);
      if (err.status) valid(false);
    }
    return view(uid, round);
  }
  const busy = new Map();
  async function action(uid, round, b) {
    const k = JSON.stringify([uid, round]);
    let queue = busy.get(k);
    if (!queue) {
      queue = { uid, tail: Promise.resolve() };
      busy.set(k, queue);
    }
    const job = queue.tail
      .catch(() => {})
      .then(() => {
        valid(busy.get(k) === queue);
        return perform(uid, round, b);
      });
    queue.tail = job;
    try {
      return await job;
    } finally {
      if (busy.get(k) === queue && queue.tail === job) busy.delete(k);
    }
  }
  function interrupt(uid, round, expected) {
    const s = find(uid, round);
    if (
      !s ||
      !(expected
        ? s.status === expected
        : [...active, "REQUESTING"].includes(s.status))
    )
      return;
    run(
      "UPDATE ad_links SET status='CANCELLED',media=NULL,cap=NULL WHERE external=?",
      s.external,
    );
    if (s.id && base)
      post("/" + s.id + "/cancel", { reason: "CANCEL" }, randomUUID()).catch(
        () => {},
      );
  }
  const fingerprint = (session, external) =>
    digest(JSON.stringify([session, external]));
  function receive(headers, raw) {
    const time = headers["x-ad-timestamp"],
      id = headers["x-ad-event-id"],
      sig = headers["x-ad-signature"];
    const hash = digest(raw);
    valid(
      base &&
        /^\d{13}$/.test(time) &&
        Math.abs(Date.now() - Number(time)) <= 30000 &&
        token(id) &&
        /^[0-9a-f]{64}$/.test(sig) &&
        timingSafeEqual(
          Buffer.from(sig),
          Buffer.from(mac([time, id, hash].join("."))),
        ),
    );
    const e = JSON.parse(raw);
    valid(
      token(e.ad_session_id) &&
        token(e.offer_external_id) &&
        e.event_id === id &&
        e.event_type === "ad.reward.verified" &&
        e.mode === "TEST" &&
        e.verification_status === "VERIFIED" &&
        e.placement_id === placement &&
        e.reward?.type === reward &&
        e.reward.amount === 1 &&
        Number.isFinite(Date.parse(e.issued_at)),
    );
    // Only an authenticated delivery can learn that its recipient was erased.
    if (
      one(
        "SELECT 1 FROM ad_removed WHERE fingerprint=?",
        fingerprint(e.ad_session_id, e.offer_external_id),
      )
    )
      return 410;
    db.exec("BEGIN IMMEDIATE");
    try {
      const old = one("SELECT body_hash FROM ad_receipts WHERE event=?", id);
      if (old) valid(old.body_hash === hash);
      else {
        const row = one(
          "SELECT * FROM ad_links WHERE id=? AND external=? AND status='PENDING'",
          e.ad_session_id,
          e.offer_external_id,
        );
        valid(row);
        run(
          "INSERT INTO ad_receipts VALUES(?,?,?,?,?,?)",
          id,
          row.id,
          row.uid,
          row.roundId,
          hash,
          Date.now(),
        );
        grant(row.uid, row, e, hash);
        run(
          "UPDATE ad_links SET status='REWARDED',media=NULL,cap=NULL WHERE external=?",
          row.external,
        );
      }
      db.exec("COMMIT");
      return 204;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  async function route(req, res) {
    const file = /^\/v1\/audio-media\/([a-f0-9]{64})$/.exec(req.url);
    const hook = req.url === "/v1/webhooks/ads-rewards";
    if (!file && !hook) return false;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    try {
      valid(base);
      if (file) {
        valid(req.method === "GET");
        const row = one(
          "SELECT media FROM ad_links WHERE cap=? AND status='RESERVED' AND expires>?",
          file[1],
          Date.now(),
        );
        valid(row && new URL(row.media).origin === base.origin);
        const r = await fetch(row.media, {
          redirect: "error",
          signal: AbortSignal.timeout(4500),
        });
        valid(r.ok && r.headers.get("content-type") === "audio/wav");
        const bytes = await read(r.body, 1500000);
        res.writeHead(200, {
          "Content-Type": "audio/wav",
          "Content-Length": bytes.length,
        });
        res.end(bytes);
      } else {
        valid(
          req.method === "POST" &&
            req.headers["content-type"] === "application/json",
        );
        res.writeHead(receive(req.headers, await read(req, 8192)));
        res.end();
      }
    } catch {
      res.writeHead(file ? 404 : 403);
      res.end();
    }
    return true;
  }
  function erase(uid) {
    for (const [k, queue] of busy) if (queue.uid === uid) busy.delete(k);
    const now = Date.now();
    run("DELETE FROM ad_removed WHERE removed<?", now - 30 * 86400000);
    for (const row of db
      .prepare(
        "SELECT id,external FROM ad_links WHERE uid=? AND status IN ('PENDING','REWARDED')",
      )
      .all(uid)) {
      run(
        "INSERT OR IGNORE INTO ad_removed VALUES(?,?)",
        fingerprint(row.id, row.external),
        now,
      );
    }
    run("DELETE FROM ad_links WHERE uid=?", uid);
    run("DELETE FROM ad_receipts WHERE uid=?", uid);
  }
  return { action, view, route, erase, interrupt };
}

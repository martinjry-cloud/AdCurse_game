import { readFileSync } from "node:fs";
import { randomUUID, createHash, createHmac, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export const placements = {
  "voice-id": {
    placement: "voice_postgame_reward_id",
    reward: "BONUS_ROUND",
    version: "reward_round_v1",
  },
  "curse-id": { placement: "curse_nail_reward_id", reward: "BONUS_NAIL", version: "nail_test_v1" },
};
const day = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
const iso = (ms) => new Date(ms).toISOString();
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export const mac = (key, s) => createHmac("sha256", key).update(s).digest("hex");
export const same = (a, b) =>
  typeof a === "string" && !!b && timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
export function check(ok, code = "INVALID_REQUEST", status = 400) {
  if (!ok) throw Object.assign(Error(code), { status });
}
const token = (v) => typeof v === "string" && /^[A-Za-z0-9_.:-]{1,160}$/.test(v);
const text = (v, n = 90) =>
  typeof v === "string" && v.trim() && v.length <= n && !/[\x00-\x1f]/.test(v);
const dateTime = (value) =>
  typeof value === "string" &&
  value.length <= 40 &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
  Number.isFinite(Date.parse(value));
const conflict = () => check(false, "STATE_CONFLICT", 409);
const allowed = (ok) => check(ok, "FORBIDDEN", 403);
const integer = (value, upper) => Number.isSafeInteger(value) && value > 0 && value <= upper;
const principal = (role, permitted) => allowed(permitted.includes(role));

// Only small PCM WAV files. Strip all optional chunks, including metadata,
// before storing; a filename, extension or client duration is never trusted.
export function pcm(bytes) {
  const invalid = () => check(false, "INVALID_CREATIVE", 422);
  if (
    bytes.length < 44 ||
    bytes.length > 1_500_000 ||
    bytes.toString("latin1", 0, 4) !== "RIFF" ||
    bytes.readUInt32LE(4) !== bytes.length - 8 ||
    bytes.toString("latin1", 8, 12) !== "WAVE"
  )
    invalid();
  let fmt, data;
  for (let i = 12; i < bytes.length; ) {
    if (i + 8 > bytes.length) invalid();
    const type = bytes.toString("latin1", i, i + 4),
      size = bytes.readUInt32LE(i + 4);
    const end = i + 8 + size;
    if (end + (size % 2) > bytes.length) invalid();
    if (type === "fmt ") {
      if (fmt || size !== 16) invalid();
      fmt = bytes.subarray(i + 8, end);
    }
    if (type === "data") {
      if (data || size % 2) invalid();
      data = bytes.subarray(i + 8, end);
    }
    i = end + (size % 2);
  }
  if (
    !fmt ||
    !data ||
    fmt.readUInt16LE(0) !== 1 ||
    fmt.readUInt16LE(2) !== 1 ||
    fmt.readUInt16LE(12) !== 2 ||
    fmt.readUInt16LE(14) !== 16
  )
    invalid();
  const hz = fmt.readUInt32LE(4),
    duration = Math.round((1000 * data.length) / (hz * 2));
  if (
    ![16000, 22050, 24000, 44100, 48000].includes(hz) ||
    fmt.readUInt32LE(8) !== hz * 2 ||
    duration < 1000 ||
    duration > 15000
  )
    invalid();
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  fmt.copy(header, 20);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  const audio = Buffer.concat([header, data]);
  return { audio, duration, digest: hash(audio) };
}

export function openAds({
  file = ":memory:",
  keys,
  now = Date.now,
  subjectLimit = 5,
  dailyLimit = 1000,
  house,
}) {
  const db = new DatabaseSync(file);
  const one = (q, ...args) => db.prepare(q).get(...args);
  const all = (q, ...args) => db.prepare(q).all(...args);
  const run = (q, ...args) => db.prepare(q).run(...args);
  const stamp = now();
  if (
    one("PRAGMA user_version").user_version > 2 ||
    (one("SELECT 1 FROM sqlite_schema WHERE type='table'") &&
      one(
        "SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name IN ('campaigns','receipts','outbox','sessions','ledger','config')",
      ).n !== 6)
  ) {
    db.close();
    throw Error("ADS_DB must be a new or existing Suara Ads database");
  }
  db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
  db.exec(readFileSync(new URL("./migration.sql", import.meta.url), "utf8"));
  if (!one("SELECT 1 FROM campaigns WHERE id='house'")) {
    const sample = pcm(house || readFileSync(new URL("./house.wav", import.meta.url)));
    run(
      `INSERT OR IGNORE INTO campaigns(id,advertiser,title,script,audio,sha256,duration,target,source,status,starts,ends,unit,budget,daily,created)
   VALUES ('house','Suara','Main lagi, yuk!','Main lagi, yuk! Tebak benar atau salah.',?,?,?,'both','HOUSE','ACTIVE',0,4102444800000,0,0,0,?)`,
      sample.audio,
      sample.digest,
      sample.duration,
      stamp,
    );
  }
  const audit = (role, target, action, detail = "") =>
    run(
      "INSERT INTO audit(stamp,role,target,action,detail) VALUES(?,?,?,?,?)",
      now(),
      role,
      target,
      action,
      detail,
    );
  const ledger = (s, kind, note = "", original = null) =>
    run(
      "INSERT INTO ledger(campaign,session,day,stamp,kind,amount,note,original) VALUES(?,?,?,?,?,?,?,?)",
      s.campaign,
      s.id,
      s.day,
      now(),
      kind,
      s.unit,
      note,
      original,
    );
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function terminate(s, state, reason = state) {
    if (s.state === "PLAYING" || s.state === "RESERVED") ledger(s, "RELEASE", reason);
    run("UPDATE sessions SET state=?,reason=? WHERE id=?", state, reason, s.id);
  }
  function expire() {
    for (const s of all(
      "SELECT * FROM sessions WHERE state IN ('RESERVED','PLAYING','OFFERED') AND expires<=?",
      now(),
    ))
      terminate(s, "EXPIRED");
    run("DELETE FROM receipts WHERE created<?", now() - 86400000);
  }
  const get = (id, app) => {
    const s = one("SELECT * FROM sessions WHERE id=? AND app=?", id, app);
    check(s, "NOT_FOUND", 404);
    return s;
  };
  const sig = (s) => mac(keys[s.app], ["media", s.id, s.expires, s.campaign].join("."));
  function result(s) {
    const reply = {
      session_id: s.id,
      state: s.state,
      mode: "TEST",
      source_type: s.campaign
        ? one("SELECT source FROM campaigns WHERE id=?", s.campaign).source
        : null,
      placement_id: s.placement,
      offer_external_id: s.offer,
      offer_version: s.version,
      reward: { type: s.reward, amount: 1 },
      duration_ms: s.duration,
      expires_at: iso(s.expires),
      billable: false,
    };
    if (s.state === "RESERVED")
      reply.creative = {
        version_id: s.campaign,
        duration_ms: s.duration,
        mime_type: "audio/wav",
        media_url: "/media/" + s.id + "?sig=" + sig(s),
        url_expires_at: reply.expires_at,
      };
    if (s.state === "VERIFIED") {
      const event = one(
        `SELECT o.id,o.delivered,d.status FROM outbox o
        LEFT JOIN delivery_state d ON d.event=o.id WHERE o.session=?`,
        s.id,
      );
      check(event, "TEMPORARY_UNAVAILABLE", 503);
      reply.reward_event_id = event.id;
      reply.verification_status = "VERIFIED";
      reply.webhook_status =
        event.delivered !== null
          ? "DELIVERED"
          : ["HELD", "GONE"].includes(event.status)
            ? event.status
            : "PENDING";
    }
    return reply;
  }
  const usage = (id, d) =>
    one(
      `SELECT
  coalesce(sum(unit),0) AS used,coalesce(sum(unit) FILTER(WHERE day=?),0) AS today,
  coalesce(sum(unit) FILTER(WHERE state='VERIFIED'),0) AS spent,
  count(*) FILTER(WHERE state='VERIFIED') AS finished
  FROM sessions WHERE campaign=? AND state IN ('RESERVED','PLAYING','VERIFIED')`,
      d,
      id,
    );
  // The transaction serializes eligibility and the transition to RESERVED.
  // Active reservations themselves form the total and daily budget counters.
  function eligible(c, app, subject, d) {
    const time = now();
    if (
      !c ||
      c.status !== "ACTIVE" ||
      time < c.starts ||
      time >= c.ends ||
      !one("SELECT enabled FROM config").enabled
    )
      return false;
    if (c.target !== "both" && c.target !== app) return false;
    const caps = one(
      `SELECT count(*) AS total, count(*) FILTER(WHERE app=? AND subject=?) AS per_user FROM sessions
     WHERE day=? AND state IN ('RESERVED','PLAYING','VERIFIED')`,
      app,
      subject,
      d,
    );
    if (caps.total >= dailyLimit || caps.per_user >= subjectLimit) return false;
    const u = usage(c.id, d);
    return u.used + c.unit <= c.funded && u.today + c.unit <= c.daily;
  }
  function offer(app, b, digest) {
    const p = placements[app],
      time = now(),
      d = day(time);
    allowed(
      b.publisher_id === app &&
        b.app_id === app &&
        b.placement_id === p.placement &&
        b.country_code === "ID" &&
        b.locale === "id-ID" &&
        b.mode === "TEST" &&
        b.device_context === "SCREEN_ON" &&
        b.offer_version === p.version &&
        b.reward === undefined,
    );
    check(
      token(b.scope_subject) &&
        token(b.offer_external_id) &&
        token(b.game_session_external_id) &&
        integer(b.max_duration_ms, 15000),
    );
    const old = one("SELECT * FROM sessions WHERE app=? AND offer=?", app, b.offer_external_id);
    if (old) {
      check(old.request_hash === digest, "IDEMPOTENCY_CONFLICT", 409);
      return result(old);
    }
    const subject = hash(app + "." + b.scope_subject);
    const used = one(
      "SELECT count(*) AS n FROM sessions WHERE app=? AND subject=? AND offer_day=? AND state!='NO_FILL'",
      app,
      subject,
      d,
    ).n;
    const rows = all(
      "SELECT id,status,starts,ends,unit,funded,daily,target,duration FROM campaigns WHERE status='ACTIVE' AND duration<=? ORDER BY unit DESC,created DESC",
      b.max_duration_ms,
    );
    const c = used < 30 && rows.find((row) => eligible(row, app, subject, d));
    const id = randomUUID();
    run(
      `INSERT INTO sessions(id,app,offer,subject,request_hash,placement,version,reward,state,created,expires,offer_day,campaign,duration,unit)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      app,
      b.offer_external_id,
      subject,
      digest,
      p.placement,
      p.version,
      p.reward,
      c ? "OFFERED" : "NO_FILL",
      time,
      time + 120000,
      d,
      c?.id ?? null,
      c?.duration ?? null,
      c?.unit ?? null,
    );
    return result(get(id, app));
  }
  function accept(s, b) {
    const time = now(),
      d = day(time);
    check(
      b.decision === "ACCEPTED" &&
        b.offer_version === s.version &&
        ["SCREEN", "VOICE"].includes(b.consent_method) &&
        (s.app === "voice-id" || b.consent_method === "SCREEN") &&
        dateTime(b.client_occurred_at),
    );
    if (s.state !== "OFFERED") conflict();
    run("UPDATE sessions SET accepted=?,consent=? WHERE id=?", time, b.consent_method, s.id);
    const c = one(
      "SELECT id,status,starts,ends,unit,funded,daily,target FROM campaigns WHERE id=?",
      s.campaign,
    );
    if (
      !eligible(c, s.app, s.subject, d) ||
      one(
        "SELECT 1 FROM sessions WHERE app=? AND subject=? AND state IN ('RESERVED','PLAYING')",
        s.app,
        s.subject,
      )
    )
      return terminate(s, "NO_FILL", "UNAVAILABLE");
    run("UPDATE sessions SET state='RESERVED',day=?,expires=? WHERE id=?", d, time + 120000, s.id);
    ledger({ ...s, day: d }, "RESERVE");
  }
  function complete(s, time) {
    run("UPDATE sessions SET state='VERIFIED',completed=? WHERE id=?", time, s.id);
    ledger(s, s.unit ? "CHARGE" : "ZERO_CHARGE", "TEST v1");
    const id = randomUUID();
    const body = JSON.stringify({
      event_id: id,
      event_type: "ad.reward.verified",
      ad_session_id: s.id,
      offer_external_id: s.offer,
      placement_id: s.placement,
      mode: "TEST",
      reward: { type: s.reward, amount: 1 },
      verification_status: "VERIFIED",
      issued_at: iso(time),
    });
    run(
      "INSERT INTO outbox(id,session,app,body,due) VALUES(?,?,?,?,?)",
      id,
      s.id,
      s.app,
      body,
      time,
    );
  }
  function events(s, b) {
    check(Array.isArray(b.events) && b.events.length > 0 && b.events.length <= 10);
    for (const e of b.events) {
      check(e && token(e.event_id) && integer(e.seq, 5));
      const digest = hash(JSON.stringify(e));
      const old = one(
        "SELECT digest,session FROM events WHERE event=? OR (session=? AND seq=?)",
        e.event_id,
        s.id,
        e.seq,
      );
      if (old) {
        check(old.session === s.id && old.digest === digest, "IDEMPOTENCY_CONFLICT", 409);
        continue;
      }
      const time = now(),
        seq = one("SELECT count(*) AS n FROM events WHERE session=?", s.id).n + 1;
      if (s.fetched === null || e.seq !== seq || s.state !== (seq === 1 ? "RESERVED" : "PLAYING"))
        conflict();
      if (["MUTE", "PAUSE", "ERROR", "CANCEL"].includes(e.type) || e.audio_state === "MUTED") {
        terminate(s, "CANCELLED", "INTERRUPTED");
        return;
      }
      check(
        dateTime(e.occurred_at) &&
          ["UNKNOWN", "KNOWN_AUDIBLE"].includes(e.audio_state) &&
          e.duration_ms === s.duration &&
          Number.isInteger(e.position_ms) &&
          Math.abs(e.position_ms - (s.duration * (seq - 1)) / 4) <= 2 &&
          e.type === (seq === 1 ? "START" : seq === 5 ? "COMPLETE" : "PROGRESS"),
      );
      // Playback time is checked against server receipts, never client clock alone.
      if (
        seq > 1 &&
        (time - s.started < e.position_ms - Math.min(300, s.duration * 0.1) ||
          time - s.started > e.position_ms + 10000)
      )
        conflict();
      if (seq === 5 && time - s.accepted < s.duration) conflict();
      run(
        "INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?)",
        s.id,
        seq,
        e.event_id,
        digest,
        e.type,
        e.position_ms,
        e.audio_state,
        Date.parse(e.occurred_at),
        time,
      );
      if (seq === 1) {
        run("UPDATE sessions SET started=?,state='PLAYING' WHERE id=?", time, s.id);
        s.started = time;
        s.state = "PLAYING";
      }
      if (seq === 5) {
        complete(s, time);
        s.state = "VERIFIED";
      }
    }
  }
  function media(id, signature) {
    return transaction(() => {
      const s = one("SELECT * FROM sessions WHERE id=?", id);
      allowed(
        s && keys[s.app] && s.state === "RESERVED" && now() < s.expires && same(signature, sig(s)),
      );
      run("UPDATE sessions SET fetched=? WHERE id=?", now(), id);
      return one("SELECT audio FROM campaigns WHERE id=?", s.campaign).audio;
    });
  }
  const report = (app = null, advertiser = false) =>
    all(
      `SELECT offer_day AS day,app,placement,
   count(*) AS requests,count(*) FILTER(WHERE campaign IS NOT NULL) AS offers,
   count(accepted) AS accepted,count(started) AS started,count(completed) AS verified,
   count(*) FILTER(WHERE state='NO_FILL') AS no_fill,
   count(*) FILTER(WHERE state='DECLINED') AS declined,
   count(*) FILTER(WHERE state='CANCELLED') AS cancelled,
   count(*) FILTER(WHERE state='EXPIRED') AS expired
   FROM sessions WHERE (? IS NULL OR app=?) AND (?=0 OR campaign IN
   (SELECT id FROM campaigns WHERE advertiser='Studio')) GROUP BY offer_day,app,placement ORDER BY day DESC,app LIMIT 120`,
      app,
      app,
      +advertiser,
    );
  // Reconcile each session, including zero-cost trials and releases. Comparing only
  // the totals can miss a missing entry masked by an extra one elsewhere.
  function reconcile() {
    return one(`WITH checks AS (
      SELECT s.state='VERIFIED' AS verified, s.day IS NOT NULL AS reserved,
        s.day IS NOT NULL AND s.state IN ('CANCELLED','EXPIRED') AS released,
        count(l.id) FILTER(WHERE l.kind='RESERVE') AS reserves,
        count(l.id) FILTER(WHERE l.kind='RELEASE') AS releases,
        count(l.id) FILTER(WHERE l.kind IN ('CHARGE','ZERO_CHARGE')) AS charges,
        count(l.id) FILTER(WHERE l.campaign IS NOT s.campaign OR l.day IS NOT s.day
          OR l.amount IS NOT s.unit OR (l.kind='ZERO_CHARGE' AND s.unit<>0)
          OR (l.kind='CHARGE' AND s.unit=0)) AS invalid,
        o.id IS NOT NULL AS issued, o.app IS NOT NULL AND o.app<>s.app AS wrong_app
      FROM sessions s LEFT JOIN outbox o ON o.session=s.id
      LEFT JOIN ledger l ON l.session=s.id AND l.kind IN ('RESERVE','RELEASE','CHARGE','ZERO_CHARGE')
      GROUP BY s.id
    )
    SELECT count(*) FILTER(WHERE verified) AS verified, coalesce(sum(charges),0) AS booked,
      count(*) FILTER(WHERE reserves<>reserved OR releases<>released OR charges<>verified OR invalid>0) AS ledger_mismatches,
      count(*) FILTER(WHERE verified<>issued OR wrong_app) AS event_mismatches FROM checks`);
  }
  function dashboard(role, offset = 0) {
    principal(role, ["admin", "finance", "advertiser"]);
    const d = day(now()),
      privateView = role === "advertiser";
    const campaigns = all(
      `SELECT id,advertiser,title,script,sha256,duration,target,source,status,starts,ends,unit,budget,daily,funded
    FROM campaigns WHERE (?=0 OR advertiser='Studio') ORDER BY created DESC`,
      +privateView,
    );
    for (const c of campaigns) {
      const u = usage(c.id, d);
      const refunds = one(
        "SELECT coalesce(sum(amount),0) AS n FROM ledger WHERE campaign=? AND kind='REVERSAL'",
        c.id,
      ).n;
      Object.assign(c, {
        reserved: String(u.used - u.spent),
        spent: String(u.spent),
        finished: u.finished,
        today: String(u.today),
        refunds: String(refunds),
      });
      for (const k of ["unit", "budget", "daily", "funded"]) c[k] = String(c[k]);
    }
    const rows = report(null, privateView);
    const data = {
      role,
      campaigns,
      mode: "TEST",
      timezone: "Asia/Jakarta",
      updated: iso(now()),
      day: d,
      rows,
    };
    if (privateView) return data;
    data.enabled = !!one("SELECT enabled FROM config").enabled;
    data.reconciliation = reconcile();
    data.delivery = one(`SELECT count(*) AS total,count(o.delivered) AS delivered,
      count(*) FILTER(WHERE d.status IN ('PENDING','IN_FLIGHT')) AS pending,
      count(*) FILTER(WHERE d.status='PENDING' AND d.failures>0) AS retrying,
      count(*) FILTER(WHERE d.status='HELD') AS held,
      count(*) FILTER(WHERE d.status='GONE') AS gone
      FROM outbox o LEFT JOIN delivery_state d ON d.event=o.id`);
    if (role === "admin") {
      check(Number.isSafeInteger(offset) && offset >= 0 && offset % 25 === 0);
      const size = data.delivery.pending + data.delivery.held;
      data.offset = offset < size ? offset : 0;
      data.queue = all(
        `SELECT o.id,o.app,o.attempts,s.completed,d.code,d.status,d.failures,d.stamp,
        CASE WHEN d.status IN ('PENDING','IN_FLIGHT') THEN o.due END AS due
        FROM delivery_state d JOIN outbox o ON d.event=o.id
        JOIN sessions s ON o.session=s.id WHERE d.status<>'GONE'
        ORDER BY d.status='HELD' DESC,s.completed,o.id LIMIT 25 OFFSET ?`,
        data.offset,
      );
    }
    data.audit = all("SELECT * FROM audit ORDER BY id DESC LIMIT 25");
    data.ledger =
      all(`SELECT l.id,c.title,l.stamp,l.kind,CAST(l.amount AS TEXT) AS amount,l.note,l.original,
   (l.kind='CHARGE' AND NOT EXISTS(SELECT 1 FROM ledger WHERE original=l.id)) AS refundable
   FROM ledger l JOIN campaigns c ON l.campaign=c.id ORDER BY l.id DESC LIMIT 100`);
    data.totals = all(
      `SELECT day,kind,COUNT(*) AS entries,CAST(SUM(amount) AS TEXT) AS amount FROM ledger GROUP BY day,kind ORDER BY day DESC,kind LIMIT 180`,
    );
    return data;
  }
  function create(role, b) {
    principal(role, ["admin", "advertiser"]);
    check(
      text(b.title) &&
        text(b.script, 350) &&
        b.rights === true &&
        ["voice-id", "curse-id", "both"].includes(b.target),
    );
    const advertiser = role === "advertiser" ? "Studio" : b.advertiser;
    check(text(advertiser, 60));
    check(dateTime(b.starts_at) && dateTime(b.ends_at));
    const starts = Date.parse(b.starts_at),
      ends = Date.parse(b.ends_at);
    check(starts < ends && now() < ends && ends - starts <= 366 * 86400000);
    check(["HOUSE", "DIRECT_TEST"].includes(b.source));
    let unit = 0,
      budget = 0,
      daily = 0;
    if (b.source === "DIRECT_TEST") {
      // UI enters integer IDR. CPM/1,000 converted to micro-IDR without floats.
      check(
        ["cpm_idr", "budget_idr", "daily_idr"].every(
          (k) => typeof b[k] === "string" && /^[1-9]\d{0,8}$/.test(b[k]),
        ),
      );
      unit = Number(b.cpm_idr) * 1000;
      budget = Number(b.budget_idr) * 1e6;
      daily = Number(b.daily_idr) * 1e6;
      check(daily <= budget && unit <= daily);
    }
    let sample;
    if (b.wav === undefined) {
      const row = one("SELECT audio FROM campaigns WHERE id='house'");
      sample = pcm(Buffer.from(row.audio));
    } else {
      check(typeof b.wav === "string" && b.wav.length <= 2_000_000, "INVALID_CREATIVE", 422);
      sample = pcm(Buffer.from(b.wav, "base64"));
    }
    const id = randomUUID();
    run(
      `INSERT INTO campaigns(id,advertiser,title,script,audio,sha256,duration,target,source,status,starts,ends,unit,budget,daily,created)
    VALUES(?,?,?,?,?,?,?,?,?,'DRAFT',?,?,?,?,?,?)`,
      id,
      advertiser,
      b.title,
      b.script,
      sample.audio,
      sample.digest,
      sample.duration,
      b.target,
      b.source,
      starts,
      ends,
      unit,
      budget,
      daily,
      now(),
    );
    audit(role, id, "DRAFT", b.title);
    return { id };
  }
  function operate(role, path, b) {
    principal(role, ["admin", "advertiser", "finance"]);
    const retry = /^\/v1\/admin\/deliveries\/([a-zA-Z0-9-]+)\/retry$/.exec(path);
    if (retry) {
      principal(role, ["admin"]);
      const id = retry[1];
      const row = one(
        `SELECT d.status,d.failures,d.code FROM delivery_state d
        JOIN outbox o ON o.id=d.event JOIN sessions s ON o.session=s.id
        WHERE d.event=? AND o.delivered IS NULL AND s.state='VERIFIED' AND s.app=o.app`,
        id,
      );
      if (!row || !(row.status === "HELD" || (row.status === "PENDING" && row.failures)))
        conflict();
      run("UPDATE delivery_state SET status='PENDING', failures=0,code=NULL WHERE event=?", id);
      run("UPDATE outbox SET due=? WHERE id=?", now(), id);
      audit(role, id, "RETRY", row.code);
      return { queued: true };
    }
    if (path === "/v1/admin/campaigns") return create(role, b);
    if (path === "/v1/admin/supply") {
      principal(role, ["admin"]);
      check(typeof b.enabled === "boolean");
      run("UPDATE config SET enabled=?", +b.enabled);
      if (!b.enabled)
        for (const s of all(
          "SELECT * FROM sessions WHERE state IN ('RESERVED','PLAYING','OFFERED')",
        ))
          terminate(s, "CANCELLED", "EMERGENCY_STOP");
      audit(role, "ID", b.enabled ? "ENABLE" : "STOP");
      return {};
    }
    if (path === "/v1/admin/reversal") {
      principal(role, ["finance"]);
      check(integer(b.entry, 1e10) && text(b.reason, 120));
      const entry = one("SELECT * FROM ledger WHERE id=? AND kind='CHARGE'", b.entry);
      if (!entry || one("SELECT 1 FROM ledger WHERE original=?", entry.id)) conflict();
      ledger(
        { id: entry.session, day: day(now()), campaign: entry.campaign, unit: entry.amount },
        "REVERSAL",
        b.reason,
        entry.id,
      );
      audit(role, entry.campaign, "REVERSAL", b.reason);
      return {};
    }
    const m = /^\/v1\/admin\/campaigns\/([\w-]+)\/(transition|funding)$/.exec(path);
    check(m, "NOT_FOUND", 404);
    const c = one("SELECT id,advertiser,status,ends,budget,funded FROM campaigns WHERE id=?", m[1]);
    check(c && (role !== "advertiser" || c.advertiser === "Studio"), "NOT_FOUND", 404);
    if (m[2] === "funding") {
      principal(role, ["finance"]);
      check(text(b.reference, 100));
      if (c.status !== "APPROVED" || !c.budget || c.funded) conflict();
      run("UPDATE campaigns SET funded=budget WHERE id=?", c.id);
      ledger({ campaign: c.id, id: null, day: day(now()), unit: c.budget }, "FUND", b.reference);
      audit(role, c.id, "FUND", b.reference);
      return {};
    }
    principal(role, b.status === "IN_REVIEW" ? ["admin", "advertiser"] : ["admin"]);
    const to = {
      DRAFT: ["IN_REVIEW"],
      IN_REVIEW: ["APPROVED", "REJECTED"],
      APPROVED: ["ACTIVE"],
      ACTIVE: ["PAUSED"],
      PAUSED: ["ACTIVE"],
    };
    if (!to[c.status]?.includes(b.status)) conflict();
    if (b.status === "ACTIVE" && (c.budget !== c.funded || c.ends <= now())) conflict();
    if (b.status === "REJECTED") check(text(b.reason, 120));
    run("UPDATE campaigns SET status=? WHERE id=?", b.status, c.id);
    audit(role, c.id, b.status, b.status === "REJECTED" ? b.reason : "");
    return {};
  }
  function preview(role, id) {
    principal(role, ["admin", "advertiser", "finance"]);
    const row = one("SELECT audio,advertiser FROM campaigns WHERE id=?", id);
    check(row && (role !== "advertiser" || row.advertiser === "Studio"), "NOT_FOUND", 404);
    return row.audio;
  }
  function request(user, method, path, b = {}, key = "") {
    return transaction(() => {
      expire();
      if (method === "GET") {
        if (path === "/v1/admin/overview") return dashboard(user, b.offset);
        allowed(Object.hasOwn(placements, user));
        if (path === "/v1/publishers/" + user + "/reports")
          return { mode: "TEST", timezone: "Asia/Jakarta", rows: report(user) };
        const m = /^\/v1\/ad-sessions\/([\w-]+)$/.exec(path);
        check(m, "NOT_FOUND", 404);
        return result(get(m[1], user));
      }
      check(method === "POST" && b && typeof b === "object" && !Array.isArray(b) && token(key));
      const digest = hash(path + "\n" + JSON.stringify(b));
      const old = one("SELECT digest,reply FROM receipts WHERE principal=? AND key=?", user, key);
      if (old) {
        check(digest === old.digest, "IDEMPOTENCY_CONFLICT", 409);
        return JSON.parse(old.reply);
      }
      let reply;
      if (path.startsWith("/v1/admin/")) reply = operate(user, path, b);
      else {
        allowed(
          Object.hasOwn(placements, user) &&
            b.reward === undefined &&
            (b.mode === undefined || b.mode === "TEST"),
        );
        if (path === "/v1/ad-sessions") reply = offer(user, b, digest);
        else {
          const m = /^\/v1\/ad-sessions\/([\w-]+)\/(accept|decline|cancel|events)$/.exec(path);
          check(m, "NOT_FOUND", 404);
          const s = get(m[1], user);
          if (m[2] === "accept") accept(s, b);
          if (m[2] === "events") events(s, b);
          if (m[2] === "decline") {
            if (s.state !== "OFFERED") conflict();
            terminate(s, "DECLINED");
          }
          if (m[2] === "cancel") {
            if (!["OFFERED", "RESERVED", "PLAYING"].includes(s.state)) conflict();
            terminate(s, "CANCELLED");
          }
          reply = result(get(s.id, user));
        }
      }
      run(
        "INSERT INTO receipts VALUES(?,?,?,?,?)",
        user,
        key,
        digest,
        JSON.stringify(reply),
        now(),
      );
      return reply;
    });
  }

  // A lease is committed before network I/O. Crashes retry the same body
  // and event ID; the receiving publisher performs the grant exactly once.
  async function flush(webhooks, send = fetch) {
    const batch = transaction(() => {
      expire();
      const rows = all(
        `SELECT o.*,d.failures, s.app AS expected_app, s.state AS expected_state
        FROM outbox o JOIN delivery_state d ON d.event=o.id JOIN sessions s ON s.id=o.session
        WHERE o.delivered IS NULL AND o.due<=? AND d.status IN ('PENDING','IN_FLIGHT')
        ORDER BY o.due LIMIT 16`,
        now(),
      );
      const ready = [];
      for (const row of rows) {
        // Never forward a reward to another game's server after an inconsistent restore.
        if (row.expected_app !== row.app || row.expected_state !== "VERIFIED") {
          run("UPDATE delivery_state SET status='HELD',code='DATA_MISMATCH' WHERE event=?", row.id);
          audit("system", row.id, "HELD", "DATA_MISMATCH");
          continue;
        }
        ready.push(row);
        run("UPDATE outbox SET attempts=attempts+1,due=? WHERE id=?", now() + 15000, row.id);
        run("UPDATE delivery_state SET status='IN_FLIGHT',stamp=? WHERE event=?", now(), row.id);
      }
      return ready;
    });
    await Promise.all(
      batch.map(async (row) => {
        const url = webhooks[row.app],
          time = now();
        let code = "NOT_CONFIGURED";
        try {
          if (url && keys[row.app]) {
            const signature = mac(keys[row.app], [time, row.id, hash(row.body)].join("."));
            const response = await send(url, {
              method: "POST",
              body: row.body,
              headers: {
                "content-type": "application/json",
                "x-ad-event-id": row.id,
                "x-ad-timestamp": String(time),
                "x-ad-signature": signature,
              },
              signal: AbortSignal.timeout(4000),
              redirect: "error",
            });
            code = response.ok ? "OK" : response.status ? "HTTP_" + response.status : "NETWORK";
            // Ignore the response body. Never record the URL, message or credentials.
            response.body?.cancel().catch(() => {});
          }
        } catch (error) {
          code = error?.name === "TimeoutError" ? "TIMEOUT" : "NETWORK";
        }
        transaction(() => {
          // An expired lease may have been claimed by a newer worker.
          if (
            !one(
              "SELECT 1 FROM outbox WHERE id=? AND delivered IS NULL AND attempts=?",
              row.id,
              row.attempts + 1,
            )
          )
            return;
          if (code === "OK") {
            run("UPDATE outbox SET delivered=? WHERE id=?", now(), row.id);
            return;
          }
          const failures = row.failures + 1;
          const status = code === "HTTP_410" ? "GONE" : failures >= 12 ? "HELD" : "PENDING";
          run(
            "UPDATE delivery_state SET status=?,failures=?,code=? WHERE event=?",
            status,
            failures,
            code,
            row.id,
          );
          if (status === "PENDING") {
            run(
              "UPDATE outbox SET due=? WHERE id=?",
              now() + Math.min(300000, 1000 * 2 ** row.failures),
              row.id,
            );
          } else audit("system", row.id, status, code);
        });
      }),
    );
  }
  return { db, request, preview, media, flush };
}

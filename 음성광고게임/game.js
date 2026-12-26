import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import dasar from "./content/dasar.json" with { type: "json" };
import alam from "./content/alam.json" with { type: "json" };

export const lifetime = 30 * 86400;
const sha = (v) => createHash("sha256").update(v).digest("hex");
const total = 5;
export function check(ok, status = 400, message = "Permintaan tidak valid.") {
  if (!ok) throw Object.assign(Error(message), { status });
}

export function openGame(file = ":memory:") {
  const db = new DatabaseSync(file);
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    )
    .all();
  if (tables.length && !tables.some((t) => t.name === "guests")) {
    db.close();
    throw Error("GAME_DB harus terpisah dari database layanan lain.");
  }
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;",
  );
  db.exec(readFileSync(new URL("schema.sql", import.meta.url), "utf8"));
  const one = (q, ...a) => db.prepare(q).get(...a);
  const rows = (q, ...a) => db.prepare(q).all(...a);
  const run = (q, ...a) => db.prepare(q).run(...a);
  function tx(fn) {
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
  // Immutable content versions keep active rounds stable across deployments.
  tx(() => {
    for (const [pack, items] of Object.entries({ dasar, alam }))
      for (const item of items) {
        run(
          "INSERT OR IGNORE INTO questions(code,version,pack,prompt,answer,explanation) VALUES(?,1,?,?,?,?)",
          item.code,
          pack,
          item.prompt,
          item.answer,
          item.explanation,
        );
      }
  });

  function guest(token, now = Date.now()) {
    if (!token) return;
    return one(
      "SELECT uid FROM guests WHERE cookie_hash=? AND expires>?",
      sha(token),
      now,
    )?.uid;
  }
  function create(now = Date.now(), token = randomBytes(32).toString("hex")) {
    const uid = randomUUID();
    run(
      "INSERT INTO guests(uid,cookie_hash,expires,created) VALUES(?,?,?,?)",
      uid,
      sha(token),
      now + lifetime * 1000,
      now,
    );
    return { uid, token };
  }
  function latest(uid) {
    return one(
      "SELECT * FROM rounds WHERE uid=? ORDER BY started DESC,rowid DESC LIMIT 1",
      uid,
    );
  }
  function round(uid, id) {
    const row = one("SELECT * FROM rounds WHERE id=? AND uid=?", id, uid);
    check(row, 404, "Ronde tidak ditemukan.");
    return row;
  }
  function question(row, i) {
    const [code, version] = JSON.parse(row.deck)[i];
    return one(
      "SELECT * FROM questions WHERE code=? AND version=?",
      code,
      version,
    );
  }
  function summary(row) {
    if (!row || row.status === "EXITED") return null;
    const list = rows(
      "SELECT correct,choice FROM turns WHERE round_id=? ORDER BY seq",
      row.id,
    );
    const answered = list.length;
    const active = row.status === "IN_PROGRESS";
    return {
      id: row.id,
      status: row.status,
      bonus: row.kind === "alam",
      total,
      score: list.filter((x) => x.correct).length,
      marks: list.map((x) =>
        x.choice === "SKIP" ? "skip" : x.correct ? "hit" : "miss",
      ),
      turn: active ? answered + 1 : total,
      code: active ? question(row, answered).code : null,
      prompt: active ? question(row, answered).prompt : null,
      seconds: active
        ? null
        : Math.max(0, Math.floor((row.ended - row.started) / 1000)),
    };
  }
  function profile(uid) {
    return {
      ...one("SELECT tickets FROM guests WHERE uid=?", uid),
      ...one(
        `SELECT count(*) AS played,coalesce(max(score),0) AS best FROM (
        SELECT sum(correct) score FROM rounds JOIN turns ON round_id=rounds.id
        WHERE uid=? AND status='RESULT' GROUP BY rounds.id)`,
        uid,
      ),
    };
  }
  function snapshot(uid) {
    return { profile: profile(uid), round: summary(latest(uid)) };
  }
  function start(uid, body, now) {
    check(body.bonus === undefined || typeof body.bonus === "boolean");
    check(
      latest(uid)?.status !== "IN_PROGRESS",
      409,
      "Selesaikan ronde aktif dulu.",
    );
    const id = randomUUID(),
      pack = body.bonus ? "alam" : "dasar";
    const deck = rows(
      `SELECT code,version FROM questions q WHERE pack=? AND review!='RETIRED'
      AND version=(SELECT max(version) FROM questions WHERE code=q.code)
      ORDER BY random() LIMIT ?`,
      pack,
      total,
    ).map((q) => [q.code, q.version]);
    check(deck.length === total, 503, "Paket soal belum tersedia.");
    run(
      "INSERT INTO rounds VALUES(?,?,?,NULL,?,?,'IN_PROGRESS')",
      id,
      uid,
      now,
      JSON.stringify(deck),
      pack,
    );
    if (body.bonus) {
      check(
        run(
          "UPDATE guests SET tickets=tickets-1 WHERE uid=? AND tickets>0",
          uid,
        ).changes === 1,
        409,
        "Tiket bonus habis.",
      );
      run("INSERT INTO tickets VALUES(?,NULL,?,?,-1,?)", id, uid, id, now);
    }
    return snapshot(uid);
  }
  function change(uid, op, roundId, body, now = Date.now()) {
    check(/^[\w-]{8,80}$/.test(body.id) && typeof body.id === "string");
    return tx(() => {
      const digest = sha(JSON.stringify([op, roundId, body]));
      const prev = one(
        "SELECT digest,reply FROM actions WHERE uid=? AND id=?",
        uid,
        body.id,
      );
      if (prev) {
        check(prev.digest === digest, 409);
        const saved = JSON.parse(prev.reply);
        // A delayed retry from another tab must not move the UI backwards.
        // Reuse the original feedback only while that round is still current.
        if ("round" in saved) {
          const current = snapshot(uid);
          check(
            current.round?.id === saved.round?.id &&
              current.round?.status === saved.round?.status &&
              current.round?.turn === saved.round?.turn,
            409,
            "Ronde sudah berubah. Silakan muat ulang.",
          );
          saved.profile = current.profile;
        }
        return saved;
      }
      let result;
      if (op === "start") result = start(uid, body, now);
      else {
        const row = round(uid, roundId);
        const n = one(
          "SELECT count(*) n FROM turns WHERE round_id=?",
          roundId,
        ).n;
        if (op === "report") {
          check(
            Number.isInteger(body.turn) && body.turn >= 1 && body.turn <= n,
          );
          const q = question(row, body.turn - 1);
          run(
            "INSERT OR IGNORE INTO reports VALUES(?,?,?,?)",
            uid,
            q.code,
            q.version,
            now,
          );
          result = { reported: true };
        } else if (op === "finish") {
          if (row.status === "IN_PROGRESS") {
            check(body.exit === true, 409);
            run(
              "UPDATE rounds SET status='EXITED',ended=? WHERE id=?",
              now,
              roundId,
            );
          }
          result = snapshot(uid);
        } else {
          check(
            op === "turns" && ["BENAR", "SALAH", "SKIP"].includes(body.answer),
          );
          check(
            row.status === "IN_PROGRESS" && body.turn === n + 1 && n < total,
            409,
            "Soal sudah berganti. Silakan muat ulang.",
          );
          const q = question(row, n);
          const correct = q.answer === body.answer;
          run(
            "INSERT INTO turns VALUES(?,?,?,?,?,?)",
            row.id,
            n + 1,
            body.answer,
            +correct,
            body.method === "VOICE" ? "VOICE" : "SCREEN",
            now,
          );
          if (n + 1 === total)
            run(
              "UPDATE rounds SET status='RESULT',ended=? WHERE id=?",
              now,
              roundId,
            );
          result = {
            ...snapshot(uid),
            feedback: {
              code: q.code,
              turn: n + 1,
              correct,
              answer: q.answer,
              explanation: q.explanation,
              skipped: body.answer === "SKIP",
            },
          };
        }
      }
      run(
        "INSERT INTO actions VALUES(?,?,?,?,?)",
        uid,
        body.id,
        digest,
        JSON.stringify(result),
        now,
      );
      return result;
    });
  }
  function eligible(uid, roundId) {
    const row = round(uid, roundId);
    check(
      row.status === "RESULT" &&
        row.kind === "dasar" &&
        latest(uid)?.id === roundId,
      409,
      "Bonus tersedia setelah ronde biasa.",
    );
  }
  // Called only by the verified publisher inbox, in its own transaction.
  function grant(uid, offer, event) {
    check(
      db.isTransaction &&
        event.reward?.type === "BONUS_ROUND" &&
        event.reward.amount === 1,
      409,
    );
    const row = round(uid, offer.roundId);
    check(row.status === "RESULT" && row.kind === "dasar", 409);
    run(
      "INSERT INTO tickets VALUES(?,?,?,?,1,?)",
      event.event_id,
      offer.id,
      uid,
      offer.roundId,
      Date.now(),
    );
    run("UPDATE guests SET tickets=tickets+1 WHERE uid=?", uid);
  }
  function erase(uid, ads) {
    tx(() => {
      ads.erase(uid);
      run("DELETE FROM guests WHERE uid=?", uid);
    });
  }
  function sweep(ads, now = Date.now()) {
    for (const { uid } of rows("SELECT uid FROM guests WHERE expires<=?", now))
      erase(uid, ads);
    run("DELETE FROM actions WHERE stamp<?", now - 86400000);
  }
  return {
    db,
    guest,
    create,
    snapshot,
    profile,
    change,
    eligible,
    grant,
    erase,
    sweep,
  };
}

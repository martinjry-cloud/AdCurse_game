import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as id } from "node:crypto";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { openGame, lifetime } from "../game.js";
import { serve } from "../server.js";

function setup(t) {
  const game = openGame();
  t.after(() => game.db.close());
  const { uid } = game.create();
  const start = (body = { id: id() }) => game.change(uid, "start", null, body);
  const answer = (roundId, turn, answer = "BENAR") =>
    game.change(uid, "turns", roundId, { id: id(), turn, answer });
  function complete() {
    const gameId = start().round.id;
    for (let turn = 1; turn <= 5; turn++) answer(gameId, turn);
    return gameId;
  }
  return { game, uid, start, answer, complete };
}

test("Both packs have offline speech and separate, reviewed content states", (t) => {
  const { game } = setup(t);
  const questions = game.db.prepare("SELECT * FROM questions").all();
  assert.equal(questions.length, 36);
  assert.equal(questions.filter((q) => q.pack === "dasar").length, 24);
  for (const q of questions) {
    assert.equal(q.review, "DRAFT");
    assert.ok(["BENAR", "SALAH"].includes(q.answer));
    for (const suffix of ["q", "a"])
      assert.ok(
        readFileSync(
          new URL(
            "../speech/" + q.code + "-" + suffix + ".mp3",
            import.meta.url,
          ),
        ).length > 1024,
      );
  }
});

test("Server owns question order, truth, score, timing and completion", (t) => {
  const { game, uid, start, answer } = setup(t);
  const body = { id: id(), deck: [], score: 100 };
  const first = start(body);
  assert.deepEqual(first, start(body));
  assert.throws(() => start({ ...body, bonus: true }));
  assert.throws(() => start());
  const seen = new Set();
  const roundId = first.round.id;
  let state = first;
  for (let i = 1; i <= 5; i++) {
    const r = state.round;
    assert.equal(r.turn, i);
    assert.equal(r.status, "IN_PROGRESS");
    assert.equal(r.score, i - 1);
    assert.ok(r.prompt && !r.answer && !r.explanation && !seen.has(r.code));
    seen.add(r.code);
    const q = game.db
      .prepare("SELECT * FROM questions WHERE code=?")
      .get(r.code);
    assert.throws(() => answer(roundId, i + 1));
    assert.throws(() =>
      game.change(game.create().uid, "turns", roundId, {
        id: id(),
        turn: i,
        answer: q.answer,
      }),
    );
    const msg = { id: id(), turn: i, answer: q.answer };
    state = game.change(uid, "turns", roundId, msg);
    assert.deepEqual(state, game.change(uid, "turns", roundId, msg));
    assert.equal(state.feedback.explanation, q.explanation);
    assert.throws(() => answer(roundId, i));
  }
  assert.deepEqual(state.profile, { best: 5, tickets: 0, played: 1 });
  assert.equal(state.round.status, "RESULT");
  assert.equal(state.round.prompt, null);
  assert.throws(() => answer(roundId, 6));
  assert.deepEqual(game.snapshot(uid).round, state.round);
});

test("Exit, skipped turns and reports survive interruption with no premature rewards", (t) => {
  const { uid, game, start, answer } = setup(t);
  const r = start().round;
  assert.throws(() => game.eligible(uid, r.id));
  assert.throws(() => game.change(uid, "finish", r.id, { id: id(), score: 5 }));
  const feedback = answer(r.id, 1, "SKIP").feedback;
  assert.equal(feedback.correct, false);
  assert.ok(feedback.skipped);
  for (let i = 0; i < 2; i++)
    game.change(uid, "report", r.id, { id: id(), turn: 1 });
  assert.equal(game.db.prepare("SELECT COUNT(*) n FROM reports").get().n, 1);
  assert.throws(() => game.change(uid, "report", r.id, { id: id(), turn: 2 }));
  const exit = game.change(uid, "finish", r.id, { id: id(), exit: true });
  assert.equal(exit.round, null);
  assert.equal(exit.profile.played, 0);
  assert.throws(() => game.eligible(uid, r.id));
  assert.throws(() => answer(r.id, 2));
});

test("One verified ticket per completed basic round, atomic consumption and retry", (t) => {
  const { uid, game, start, complete } = setup(t);
  const roundId = complete();
  game.eligible(uid, roundId);
  assert.throws(() => start({ id: id(), bonus: true, reward_amount: 1 }));
  const offer = { roundId, id: id() },
    event = { event_id: id(), reward: { type: "BONUS_ROUND", amount: 1 } };
  assert.throws(() => game.grant(uid, offer, event));
  game.db.exec("BEGIN IMMEDIATE");
  assert.throws(() =>
    game.grant(uid, offer, {
      ...event,
      reward: { type: "BONUS_ROUND", amount: 2 },
    }),
  );
  game.grant(uid, offer, event);
  assert.throws(() => game.grant(uid, offer, event));
  assert.throws(() =>
    game.grant(uid, { roundId, id: id() }, { ...event, event_id: id() }),
  );
  game.db.exec("COMMIT");
  assert.equal(game.profile(uid).tickets, 1);
  const req = { id: id(), bonus: true };
  const bonus = start(req);
  assert.deepEqual(start(req), bonus);
  assert.ok(bonus.round.bonus && bonus.round.code.startsWith("Alam"));
  assert.equal(bonus.profile.tickets, 0);
  assert.throws(() => game.eligible(uid, roundId));
  assert.throws(() => game.eligible(uid, bonus.round.id));
});

test("Expired guest rows are removed with game data and publisher state", (t) => {
  const { uid, game, complete } = setup(t);
  complete();
  let erased;
  game.sweep(
    {
      erase: (x) => {
        erased = x;
      },
    },
    Date.now() + lifetime * 1000 + 1,
  );
  assert.equal(erased, uid);
  for (const table of ["rounds", "turns", "guests", "actions"])
    assert.equal(game.db.prepare("select count(*) n from " + table).get().n, 0);
});

test("Reject accidental reuse of an unrelated service database", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kicau-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const path = join(dir, "other.sqlite");
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE campaigns(id TEXT)");
  db.close();
  assert.throws(() => openGame(path), /GAME_DB/);
});

test("Standalone HTTP session, privacy boundary, no-fill and deletion", async (t) => {
  const server = serve();
  t.after(() => server.close());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  let cookie = "";
  const post = (path, data = {}, headers = {}) =>
    fetch(base + "/v1/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie, ...headers },
      body: JSON.stringify(data),
    });
  assert.equal((await fetch(base + "/content/dasar.json")).status, 404);
  assert.equal(
    (
      await fetch(base + "/speech/OX003-q.mp3", {
        headers: { range: "bytes=0-32" },
      })
    ).status,
    206,
  );
  assert.equal(
    (await post("auth/session", {}, { origin: "https://example.net" })).status,
    403,
  );
  assert.equal((await post("game-sessions", { id: id() })).status, 401);
  const response = await post("auth/session");
  const setCookie = response.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly; SameSite=Strict/);
  cookie = setCookie.split(";")[0];
  const { round } = await (await post("game-sessions", { id: id() })).json();
  const path = "game-sessions/" + round.id + "/";
  assert.equal(
    (await post(path + "ad-offers", { id: id(), event: "OFFER" })).status,
    409,
  );
  for (let turn = 1; turn <= 5; turn++)
    assert.ok(
      (await post(path + "turns", { id: id(), turn, answer: "SKIP" })).ok,
    );
  const result = await (
    await post(path + "ad-offers", { id: id(), event: "OFFER" })
  ).json();
  assert.equal(result.audio.status, "NO_FILL");
  assert.equal(result.profile.tickets, 0);
  assert.ok((await post("game-sessions", { id: id() })).ok);
  assert.equal((await post("me/deletion-request", {})).status, 400);
  assert.ok((await post("me/deletion-request", { confirm: true })).ok);
  assert.equal((await post("game-sessions", { id: id() })).status, 401);
});

test("A lost turn response survives restart; late retries never replace newer progress", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kicau-restart-"));
  const path = join(dir, "voice.sqlite");
  let game = openGame(path);
  t.after(() => {
    game.db.close();
    rmSync(dir, { force: true, recursive: true });
  });
  const { uid, token } = game.create();
  const begin = { id: id() };
  const first = game.change(uid, "start", null, begin);
  const round = first.round.id;
  const req = { id: id(), turn: 1, answer: "BENAR", method: "VOICE" };
  const actual = game.change(uid, "turns", round, req);
  game.db.close();
  game = openGame(path);
  assert.equal(game.guest(token), uid);
  assert.deepEqual(game.change(uid, "turns", round, req), actual);
  assert.equal(game.snapshot(uid).round.turn, 2);
  assert.throws(() => game.change(uid, "start", null, begin), { status: 409 });
  assert.throws(
    () => game.change(uid, "turns", round, { ...req, answer: "SALAH" }),
    { status: 409 },
  );
  game.change(uid, "turns", round, { id: id(), turn: 2, answer: "SKIP" });
  assert.throws(() => game.change(uid, "turns", round, req), { status: 409 });
  assert.equal(game.snapshot(uid).round.turn, 3);
  assert.equal(game.db.prepare("select count(*) n from turns").get().n, 2);
});

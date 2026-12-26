import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { openDB, issue } from "./access.js";
import { game, period } from "./game.js";
import { ID, KR, checkMarket } from "./markets.js";
import { chart } from "./public/chart.js";

const sunday = Date.parse("2026-12-27T16:59:59.000Z");
function setup(t, market = ID) {
  const db = openDB(":memory:", market);
  const act = game(db, market);
  t.after(() => db.close());
  const call = (op, info = {}, uid = "player", now = sunday) =>
    act(
      uid,
      { op, id: randomUUID(), w: period(now, market).week, ...info },
      now,
    );
  function prepare(uid = "player", now = sunday) {
    const doll = call("join", { side: 0 }, uid, now).dolls[0].id;
    call("place", { doll, index: 0 }, uid, now);
    return { doll, index: 0, count: 1, times: [now] };
  }
  return { db, act, call, prepare };
}

test("v2.4 stays Korean, wrong-market migrations fail closed and ID tables are additive", (t) => {
  const kr = setup(t, KR),
    id = setup(t);
  const old = kr.prepare();
  assert.throws(() => game(kr.db, ID));
  assert.throws(() => checkMarket(id.db, KR));
  assert.equal(kr.call("state").dolls[0].id, old.doll);
  assert.equal(
    kr.db
      .prepare(
        "select count(*) n from sqlite_schema where name in ('game_market','rental_inventory','publisher_reward_inbox')",
      )
      .get().n,
    0,
  );
  const d = id.prepare();
  const resumed = game(id.db, ID)("player", { op: "state" }, sunday);
  assert.equal(resumed.dolls[0].id, d.doll);
  assert.equal(resumed.rentals.mode, "TEST");
  assert.equal(resumed.dolls[0].tags[0], resumed.theme.tag);
  assert.equal(ID.rules.tags[0].length, 20);
  assert.equal(ID.rules.quotas.length, 20);
  for (const op of ["rental", "audio", "block"])
    assert.throws(() => kr.call(op));
  for (const op of ["offer", "begin", "redeem", "watch"])
    assert.throws(() => id.call(op, { kind: "doll" }));
});

test("Monday starts two hours apart; Jakarta midnight rotates the chart and settles only ID", (t) => {
  const kr = setup(t, KR),
    id = setup(t);
  for (const group of [kr, id]) {
    const hit = group.prepare();
    assert.equal(group.call("hit", hit).judgment.grade, "PERFECT");
  }
  const prev = id.call("state"),
    korean = kr.call("state");
  assert.equal(prev.end, sunday + 1000);
  assert.equal(korean.w, prev.w + 1);
  assert.equal(prev.broadcast.position, 299000);
  assert.deepEqual(prev.broadcast, chart(sunday, 7));
  const next = id.call("state", {}, "player", sunday + 1000);
  assert.equal(next.broadcast.position, 0);
  assert.equal(next.broadcast.day, prev.day + 1);
  assert.notEqual(next.broadcast.track, prev.broadcast.track);
  assert.equal(next.prev.red, 1);
  assert.equal(next.prev.result[prev.theme.tag].mine.length, 1);
  assert.notEqual(next.theme.name, prev.theme.name);
  assert.equal(next.dolls.length, 0);
  assert.equal(next.red, 0);
  const after = kr.call("state", {}, "player", sunday + 1000);
  assert.equal(after.red, 1);
  assert.equal(after.day, korean.day);
  assert.equal(after.dolls[0].n[0].h, 1);
});

test("ID: anonymous copy, pseudonym opt-in, local tags, curated cheers and sender block", (t) => {
  const { call } = setup(t);
  for (let i = 0; i < 7; i++) call("state", {}, "idle" + i);
  const s = call("join", { side: 0 });
  const doll = s.dolls[0].id;
  const tags = [19, 2, 3, 19];
  call("tags", { doll, tags });
  assert.throws(() => call("tags", { doll, tags: [20, 0, 0, 0] }));
  call("place", { doll, index: 0 });
  call("hit", { doll, index: 0, count: 2 });
  const copy = call("copy", {}, "other").copy;
  assert.deepEqual(copy.tags, tags);
  assert.equal(copy.ownSource, undefined);
  const rank = () => call("state", { span: "week" }, "other").ranks.rows[0];
  assert.equal(rank().nick, "Anonim 1");
  assert.equal(rank().region, 0);
  call("region", { index: 1, publish: true });
  assert.equal(rank().nick, s.profile.nick);
  assert.equal(rank().region, 1);
  call("region", { index: 0, publish: false });
  assert.equal(rank().nick, "Anonim 1");
  for (const body of ["@someone", "kill", "nomor 08123456", "politik", "<img>"])
    assert.throws(() => call("post", { side: 1, body }));
  const msg = { side: 1, body: s.cheers[1] };
  assert.throws(() => call("post", { ...msg, side: 0 }));
  const target = call("post", msg).comments[0].id;
  assert.throws(() => call("post", msg));
  assert.equal(call("block", { target }, "other").comments.length, 0);
  assert.equal(call("state").comments.length, 1);
  assert.equal(call("report", { target }, "third").comments.length, 0);
  assert.equal(call("state").comments.length, 0);
});

test("ID: free group defense uses real participants and falls back to solo", (t) => {
  for (const count of [1, 5]) {
    const { call, prepare } = setup(t);
    const now = sunday - 120000;
    const party = Array.from({ length: count }, (_, i) =>
      prepare("user" + i, now),
    );
    call("join", { side: 1 }, "other", now);
    const m = call("attack", { index: 2 }, "other", now).battles[0];
    assert.equal(m.kind, count === 1 ? 1 : 2);
    for (const i of party.keys())
      call("defend", { target: m.id }, "user" + i, now);
    for (let j = 1; j <= 10; j++) {
      const at = now + j * 1000;
      for (const [i, args] of party.entries()) {
        const grade = call(
          "hit",
          { ...args, times: [at], mission: m.id },
          "user" + i,
          at,
        );
        assert.equal(grade.judgment.grade, "PERFECT");
      }
    }
    assert.equal(
      call("pulse", {}, "other", now + 10100).battles[0].status,
      "cleared",
    );
  }
});

test("ID: an accepted audio trial yields to play in another tab without a bonus", (t) => {
  const { call, prepare } = setup(t);
  const hit = prepare();
  for (const fields of [
    { mode: "LIVE" },
    { country_code: "KR" },
    { placement_id: "attack" },
    { reward: { amount: 99 } },
  ])
    assert.throws(() => call("audio", { event: "OFFER", ...fields }));
  const offer = call("audio", { event: "OFFER" }).audio;
  if (offer.status === "NO_FILL") return t.skip("audio disabled by operator");
  const accepted = call("audio", {
    event: "ACCEPT",
    target: offer.id,
    version: offer.version,
  });
  assert.equal(accepted.audio.status, "RESERVED");
  assert.equal(call("hit", hit).red, 1);
  const s = call("state");
  assert.equal(s.audio.status, "CANCELLED");
  assert.equal(s.bag[0], 0);
});

test("ID opt-in HTTP routes reject cross-market invitations, cookies, accounts and doll IDs", async (t) => {
  process.env.DB = "file:market-tests?mode=memory&cache=shared";
  process.env.BACKUP_DIR = "";
  process.env.ENABLE_ID = "0";
  const db = openDB();
  const kr = issue(db);
  const { handleRequest, enableIndonesia } = await import("./server.js");
  const server = createServer((req, res) =>
    handleRequest(req, res, undefined, false),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    db.close();
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const send = async (path, op, data = {}, cookie = "") =>
    fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base, cookie },
      body: JSON.stringify({ op, id: randomUUID(), ...data }),
    });
  assert.equal((await fetch(base + "/id")).status, 404);
  assert.equal((await send("/api/id", "state")).status, 404);
  process.env.DB = ":memory:";
  const id = issue(enableIndonesia());
  assert.match(await (await fetch(base + "/id")).text(), /lang="id-ID"/);
  const login = async (path, invite) => {
    const res = await send(path, "login", { code: invite.code });
    assert.equal(res.status, 200);
    return res.headers.get("set-cookie").split(";")[0];
  };
  const k = await login("/api", kr);
  const i = await login("/api/id", id);
  assert.match(i, /^inyeon-id=/);
  for (const [path, wrong, token] of [
    ["/api", id, i],
    ["/api/id", kr, k],
  ]) {
    assert.equal((await send(path, "login", { code: wrong.code })).status, 401);
    assert.equal((await send(path, "state", {}, token)).status, 401);
  }
  const both = k + "; " + i;
  const play = async (path, op = "state", fields = {}) =>
    (await send(path, op, fields, both)).json();
  const a = await play("/api"),
    b = await play("/api/id");
  assert.equal(b.market.locale, "id-ID");
  assert.notEqual(a.local, b.local);
  assert.equal(
    (await send("/api/id", "state", { account: a.local }, both)).status,
    409,
  );
  const krDoll = (await play("/api", "join", { side: 0, w: a.w })).dolls[0];
  assert.equal(
    (
      await send(
        "/api/id",
        "place",
        { index: 0, doll: krDoll.id, w: b.w },
        both,
      )
    ).status,
    400,
  );
  assert.equal((await play("/api/id")).dolls.length, 0);
  assert.equal(
    (await send("/api/id", "erase", { account: b.local }, both)).status,
    200,
  );
  assert.equal((await send("/api/id", "state", {}, both)).status, 401);
  assert.equal((await play("/api")).dolls[0].id, krDoll.id);
});

test("ID beta counts real play once per day and only complete return days; erase removes the account", async (t) => {
  const { betaReport } = await import("./beta.js");
  const { db, call } = setup(t);
  const now = sunday + 3600000;
  const d = period(now, ID).day;
  call("state", {}, "idle", now);
  for (const offset of [0, 1, 7]) {
    const time = now + offset * 86400000;
    const doll = call("join", { side: 0 }, "one", time).dolls[0].id;
    call("place", { doll, index: 0 }, "one", time);
    const batch = { doll, index: 0, count: 1, times: [time] };
    call("hit", batch, "one", time);
    call("hit", batch, "one", time + 5);
  }
  const report = betaReport(db, d + 7);
  assert.equal(report.totals.find((r) => r.kind === "play").today, 1);
  assert.equal(report.totals.find((r) => r.kind === "rhythm").people, 1);
  assert.deepEqual(
    report.retention.map((x) => x.returned),
    [1, 0],
  );
  assert.equal(betaReport(db, d + 8).retention[1].returned, 1);
  call("erase", {}, "one", now + 8 * 86400000);
  assert.deepEqual(betaReport(db, d + 8).totals, []);
});

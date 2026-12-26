import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { demo } from "./demo.js";

function client(url) {
  let cookie = "";
  return async (path, body, status = 200, headers = {}) => {
    const res = await fetch(url + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        origin: url,
        cookie,
        ...headers,
      },
      body: JSON.stringify(body),
    });
    if (res.headers.has("set-cookie"))
      cookie = res.headers.get("set-cookie").split(";")[0];
    const text = await res.text();
    assert.equal(res.status, status, path + " " + text.slice(0, 160));
    return text && JSON.parse(text);
  };
}
test(
  "Two games share TEST delivery and signed receipts, but never inventory",
  { timeout: 30000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "adcurse-test-"));

    const { home, ads, voice, curse, roles, stop } = await demo({
      dir,
      ports: [0, 0, 0],
      quiet: true,
    });
    t.after(async () => {
      await stop();
      rmSync(dir, { recursive: true, force: true });
    });
    const html = await (await fetch(home)).text();
    for (const server of [voice, curse, ads]) assert.ok(html.includes(server));
    for (const secret of Object.values(roles))
      assert.ok(!html.includes(secret));
    assert.equal((await fetch(home + "/publisher-keys.json")).status, 404);
    const quiz = client(voice),
      doll = client(curse),
      consoleApi = client(ads);
    const admin = { authorization: "Bearer " + roles.ADS_ADMIN_KEY };
    const ordinary = await doll("/api", { op: "state" });
    assert.equal(ordinary.audio, undefined);
    const before = await doll("/api/id", { op: "state" });
    assert.equal(before.audio.status, "AVAILABLE");
    const nail = (event, b = {}) =>
      doll("/api/id", {
        id: randomUUID(),
        op: "audio",
        w: before.w,
        account: before.local,
        event,
        ...b,
      });
    const init = await quiz("/v1/auth/session", {});
    assert.equal(init.profile.tickets, 0);
    const start = async (bonus = false, status = 200) =>
      quiz("/v1/game-sessions", { id: randomUUID(), bonus }, status);
    async function round() {
      const { round } = await start();
      const path = "/v1/game-sessions/" + round.id;
      await quiz(
        path + "/ad-offers",
        { event: "OFFER", id: randomUUID() },
        409,
      );
      for (let turn = 1; turn <= 5; turn++)
        await quiz(path + "/turns", {
          id: randomUUID(),
          turn,
          answer: "BENAR",
        });
      return (event, b = {}) =>
        quiz(path + "/ad-offers", { event, id: randomUUID(), ...b });
    }
    const bonus = await round();
    const { audio: declined } = await bonus("OFFER");
    assert.equal(declined.media_url, undefined);
    assert.equal(
      (await bonus("DECLINE", { target: declined.id })).audio.status,
      "DECLINED",
    );
    await start(true, 409);
    const { audio: cancelled } = await nail("OFFER");
    const { audio: reserved } = await nail("ACCEPT", {
      target: cancelled.id,
      version: cancelled.version,
    });
    const abort = await nail("PAUSE", { target: reserved.id });
    assert.equal(abort.audio.status, "CANCELLED");
    assert.equal(abort.bag[0], before.bag[0]);
    assert.equal((await fetch(curse + reserved.media_url)).status, 404);
    async function listen(url, send) {
      const { audio: offer } = await send("OFFER");
      assert.equal(offer.status, "OFFERED");
      const target = offer.id;
      const { audio: s } = await send("ACCEPT", {
        target,
        version: offer.version,
        method: url === voice ? "VOICE" : "SCREEN",
      });
      assert.equal(s.status, "RESERVED");
      assert.match(s.media_url, /^\/v1\/audio-media\/[a-f0-9]{64}$/);
      const bytes = await (await fetch(url + s.media_url)).arrayBuffer();
      assert.equal(Buffer.from(bytes, 0, 4).toString(), "RIFF");
      assert.equal(s.duration_ms, 3000);
      let result;
      for (let seq = 1; seq <= 5; seq++) {
        if (seq > 1) await sleep(s.duration_ms / 4 + 30);
        result = await send(
          seq === 1 ? "START" : seq === 5 ? "COMPLETE" : "PROGRESS",
          {
            target,
            seq,
            position_ms: ((seq - 1) * s.duration_ms) / 4,
            duration_ms: s.duration_ms,
            occurred_at: new Date().toISOString(),
          },
        );
      }
      for (let i = 0; result.audio.status === "PENDING" && i < 25; i++) {
        await sleep(120);
        result = await send("STATUS", { target });
      }
      assert.equal(result.audio.status, "REWARDED");
      assert.equal((await send("OFFER")).audio.status, "REWARDED");
      return result;
    }
    const [v, c] = await Promise.all([
      listen(voice, bonus),
      listen(curse, nail),
    ]);
    assert.equal(v.profile.tickets, 1);
    assert.equal(c.bag[0], before.bag[0] + 1);
    assert.equal((await doll("/api", { op: "state" })).bag[0], ordinary.bag[0]);
    const extra = await start(true);
    assert.equal(extra.profile.tickets, 0);
    assert.equal(extra.round.bonus, true);
    await quiz("/v1/game-sessions/" + extra.round.id + "/finish", {
      id: randomUUID(),
      exit: true,
    });
    await start(true, 409);
    await consoleApi("/v1/admin/supply", { enabled: false }, 200, {
      ...admin,
      "Idempotency-Key": randomUUID(),
    });
    const next = await round();
    assert.equal((await next("OFFER")).audio.status, "NO_FILL");
    assert.equal((await start()).round.status, "IN_PROGRESS");
    const db = new DatabaseSync(join(dir, "ads.sqlite"), { readOnly: true });
    try {
      assert.equal(
        db
          .prepare("SELECT count(*) n FROM outbox WHERE delivered IS NOT NULL")
          .get().n,
        2,
      );
      assert.equal(
        db
          .prepare(
            "SELECT count(*) n FROM ledger WHERE kind='ZERO_CHARGE' AND amount=0",
          )
          .get().n,
        2,
      );
      assert.equal(
        db.prepare("SELECT count(*) n FROM ledger WHERE kind='CHARGE'").get().n,
        0,
      );
    } finally {
      db.close();
    }
  },
);

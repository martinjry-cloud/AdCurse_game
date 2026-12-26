import { test } from "node:test";
import { strict as assert } from "node:assert";
import { demo } from "./demo.js";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  mkdtempSync,
  rmSync,
  readdirSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { recover, preserve } from "./saves.js";
import { createServer } from "node:http";
import { once } from "node:events";

function person(root) {
  let cookie = "";
  async function call(path, body, expected = 200, headers = {}) {
    const form = body instanceof URLSearchParams;
    const res = await fetch(root + path, {
      method: body ? "POST" : "GET",
      body: form ? body : JSON.stringify(body),
      redirect: "manual",
      headers: {
        cookie,
        origin: root,
        ...(body && !form ? { "content-type": "application/json" } : {}),
        ...headers,
      },
    });
    assert.equal(res.status, expected, path);
    const value = res.headers.get("set-cookie");
    if (value) cookie = value.split(";")[0];
    return res;
  }
  const json = async (...args) => (await call(...args)).json();
  async function enter(code) {
    const r = await call("/login", new URLSearchParams({ code }), 303);
    assert.match(r.headers.get("set-cookie"), /HttpOnly/);
  }
  return { enter, call, json };
}
const quiz = "/quiz/v1/auth/session";
const options = (dir) => ({
  invite: true,
  ports: [0, 0, 0, 0],
  dir,
  quiet: true,
});
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "adcurse-test-"));
  let app;
  t.after(async () => {
    await app?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    dir,
    run: async (folder = join(dir, "game")) =>
      (app = await demo(options(folder))),
  };
}
test("Invitation-only access, separate accounts, immediate rotation/revocation and protected consoles", async (t) => {
  const { run } = setup(t);
  const { beta, home, voice, curse } = await run();
  const alice = person(home),
    bob = person(home);
  const one = beta.issue(),
    two = beta.issue();
  await alice.call("/id", undefined, 303);
  await alice.call(quiz, {}, 401);
  await alice.call("/api", { op: "state" }, 401);
  await alice.call("/login", new URLSearchParams({ code: "unknown" }), 401);
  await alice.call("/login", new URLSearchParams({ code: one.code }), 403, {
    origin: "https://example.invalid",
  });
  await alice.enter(one.code);
  await bob.enter(two.code);
  assert.match(await (await alice.call("/")).text(), /href="\/quiz\/"/);
  for (const blocked of [
    "/v1/admin/overview",
    "/quiz/v1/admin/overview",
    "/publisher-keys.json",
    "/demo.js",
    "/beta.js",
    "/v1/webhooks/ads-rewards",
    "/quiz/v1/webhooks/ads-rewards",
  ]) {
    await alice.call(blocked, undefined, 404);
  }
  await person(voice).call("/v1/auth/session", {}, 403);
  await person(curse).call("/api/id", { op: "state" }, 403);
  await Promise.all(Array.from({ length: 6 }, () => alice.json(quiz, {})));
  const round = await alice.json("/quiz/v1/game-sessions", {
    id: randomUUID(),
  });
  assert.equal((await bob.json(quiz, {})).round, null);
  const state = await alice.json("/api/id", { op: "state" });
  assert.equal(state.privateBeta, true);
  assert.notEqual(
    state.local,
    (await bob.json("/api/id", { op: "state" })).local,
  );
  assert.notEqual(
    state.local,
    (await alice.json("/api", { op: "state" })).local,
  );
  const newCode = beta.issue(one.number);
  await alice.call("/api/id", { op: "state" }, 401);
  await alice.call("/login", new URLSearchParams({ code: one.code }), 401);
  await alice.enter(newCode.code);
  assert.equal((await alice.json(quiz, {})).round.id, round.round.id);
  assert.equal(
    (await alice.json("/api/id", { op: "state" })).local,
    state.local,
  );
  beta.revoke(one.number);
  await alice.call(quiz, {}, 401);
  await bob.call(quiz, {});
  await bob.call("/logout", new URLSearchParams(), 303);
  await bob.call(quiz, {}, 401);
});
test("Secure tunnel uses a separate secure session and exact HTTPS origin without opening the internet", async (t) => {
  const { run } = setup(t);
  const { beta } = await run();
  const secure = createServer((req, res) =>
    beta.handler(req, res, undefined, true),
  );
  secure.listen(0, "127.0.0.1");
  await once(secure, "listening");
  t.after(() => secure.close());
  const url = "http://127.0.0.1:" + secure.address().port;
  const body = new URLSearchParams({ code: beta.issue().code });
  const headers = { origin: url.replace("http:", "https:") };
  const login = await fetch(url + "/login", {
    method: "POST",
    redirect: "manual",
    headers,
    body,
  });
  assert.equal(login.status, 303);
  const token = login.headers.get("set-cookie");
  assert.match(token, /^__Host-adcurse-beta=.+; Secure$/);
  const auth = {
    cookie: token.split(";")[0],
    "Content-Type": "application/json",
  };
  const check = (origin) =>
    fetch(url + "/api/id", {
      method: "POST",
      headers: { ...auth, origin },
      body: JSON.stringify({ op: "state" }),
    });
  assert.equal((await check(url)).status, 403);
  assert.equal((await check(headers.origin)).status, 200);
});
test("Invite, quiz and doll progress survive restart and restore, sessions do not", async (t) => {
  const { run, dir } = setup(t);
  const first = await run();
  const participant = first.beta.issue();
  const player = person(first.home);
  await player.enter(participant.code);
  const state = await player.json("/api/id", { op: "state" });
  await player.json("/api/id", {
    op: "join",
    side: 0,
    w: state.w,
    id: randomUUID(),
  });
  await player.json(quiz, {});
  const { round } = await player.json("/quiz/v1/game-sessions", {
    id: randomUUID(),
  });
  await player.json("/quiz/v1/game-sessions/" + round.id + "/turns", {
    turn: 1,
    answer: "SALAH",
    id: randomUUID(),
  });
  await first.stop();
  async function verify(app) {
    const next = person(app.home);
    await next.call(quiz, {}, 401);
    await next.enter(participant.code);
    const current = await next.json("/api/id", { op: "state" });
    assert.equal(current.local, state.local);
    assert.equal(current.side, 0);
    assert.equal((await next.json(quiz, {})).round.turn, 2);
    await app.stop();
  }
  await verify(await run());
  const copies = join(first.dir, "backups"),
    folder = join(copies, readdirSync(copies)[0]);
  const snapshot = new DatabaseSync(join(folder, "access.sqlite"), {
    readOnly: true,
  });
  assert.equal(snapshot.prepare("SELECT count(*) n FROM sessions").get().n, 0);
  snapshot.close();
  const destination = join(dir, "restored");
  await assert.rejects(recover(folder, first.dir));
  assert.equal(await recover(folder, destination), true);
  await verify(await run(destination));
  writeFileSync(join(folder, "voice.sqlite"), "bad copy");
  await assert.rejects(recover(folder, join(dir, "bad")));
  assert.ok(!existsSync(join(dir, "bad")));
  await assert.rejects(preserve(first.dir, false));
});

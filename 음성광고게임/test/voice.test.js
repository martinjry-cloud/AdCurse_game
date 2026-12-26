import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.Audio = class {
  pause() {}
};
let spoken,
  recording,
  nativeStops = 0;
globalThis.window = {
  Suara: {
    recognitionAvailable: () => true,
    ttsReady: () => true,
    speak: (id) => {
      spoken = id;
    },
    listen: (id) => {
      recording = id;
    },
    stop: () => {
      nativeStops++;
    },
  },
};
const { command, stop, speak, listen } = await import("../public/voice.js");

test("Ad offer accepts only explicit high-confidence Ya in the right state", () => {
  const choice = (state, text, confidence = 0.95) =>
    command(state, { text, confidence });
  assert.equal(choice("home", "Mulai!"), "start");
  assert.equal(choice("question", "Ya"), "yes");
  assert.equal(choice("question", "Benar", 0.22), null);
  assert.equal(choice("result", "Bonus"), "offer");
  assert.equal(choice("result", "Ya"), undefined);
  assert.equal(choice("question", "Ulangi"), "repeat");
  assert.equal(choice("question", "Berhenti", 0.05), "pause");
  assert.equal(choice("offer", " tidak "), "decline");
  assert.equal(choice("offer", "YA."), "accept");
  for (const text of [
    "benar",
    "ya tidak",
    "bukan ya",
    "iya",
    "setuju",
    "mulai",
  ])
    assert.equal(choice("offer", text), null);
  for (const confidence of [-1, 0, 0.5, 0.79])
    assert.equal(choice("offer", "ya", confidence), null);
});
test("Stopped and stale native callbacks cannot answer a future turn", async () => {
  const speech = speak("Pertanyaan", "key");
  const old = spoken;
  stop();
  assert.equal((await speech).error, "cancelled");
  const input = listen();
  const id = recording;
  assert.notEqual(old, id);
  window.onSuara(old, "ya", 1, "");
  window.onSuara(id, "salah", 0.93, "");
  assert.equal((await input).text, "salah");
  const input2 = listen();
  stop();
  window.onSuara(recording, "benar", 1, "");
  assert.equal((await input2).error, "cancelled");
  assert.ok(nativeStops >= 3);
});
test("Errors, out-of-range confidence and ambiguous results cannot approve ads", () => {
  for (const result of [
    { text: "ya", confidence: 1, error: "cancelled" },
    { text: "ya", confidence: "1" },
    { text: "ya", confidence: 10 },
    { text: null, confidence: 1 },
    { text: "ya, tetapi tidak", confidence: 0.96 },
  ])
    assert.equal(command("offer", result), null);
});

test("Gateway routes API, fallback speech and media without changing direct play", async () => {
  const { quizPath } = await import("../public/ads.js");
  for (const url of [
    "/v1/auth/session",
    "/speech/OX001-q.mp3",
    "/v1/audio-media/key",
  ]) {
    for (const path of ["/", "/index.html", "/quiz-alt/"])
      assert.equal(quizPath(url, path), url);
    for (const path of ["/quiz/", "/quiz/index.html"])
      assert.equal(quizPath(url, path), "/quiz" + url);
  }
});

test("Browser retry keeps the original answer ID, and an interrupted consent cannot start media", async (t) => {
  // The app uses event delegation. Supply only its host elements and the real
  // event callbacks, then drive normal screen actions with a flaky transport.
  const listeners = {};
  const app = { className: "", innerHTML: "" };
  const modal = {
    open: false,
    innerHTML: "",
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
    addEventListener() {},
    contains() {
      return true;
    },
  };
  const client = {
    hidden: false,
    addEventListener(name, fn) {
      listeners[name] = fn;
    },
    getElementById(name) {
      return { app, modal }[name];
    },
  };
  const profile = { tickets: 0, best: 0 };
  const round = {
    id: "f".repeat(36),
    total: 5,
    status: "IN_PROGRESS",
    turn: 5,
    marks: ["miss", "hit", "miss", "hit"],
    code: "OX001",
    prompt: "Benar?",
    score: 2,
  };
  const answers = [],
    events = [];
  const saved = {
    fetch: globalThis.fetch,
    location: globalThis.location,
    document: globalThis.document,
    add: window.addEventListener,
    pause: window.pauseSuara,
  };
  t.after(() => {
    Object.assign(globalThis, {
      fetch: saved.fetch,
      location: saved.location,
      document: saved.document,
    });
    window.addEventListener = saved.add;
    window.pauseSuara = saved.pause;
  });
  window.addEventListener = () => {};
  globalThis.location = { pathname: "/quiz/" };
  globalThis.document = client;
  globalThis.fetch = async (url, { body }) => {
    if (!url.startsWith("/quiz/v1/")) throw Error("Missing invitation prefix");
    if (url.endsWith("/session")) return Response.json({ profile, round });
    if (url.endsWith("/turns")) {
      answers.push(body);
      if (answers.length < 3) throw TypeError("Network error");
      return Response.json({
        profile,
        round: { ...round, status: "RESULT", score: 3, seconds: 15 },
        feedback: {
          code: "OX001",
          turn: 5,
          answer: "BENAR",
          explanation: "Betul.",
          correct: true,
        },
      });
    }
    const { event } = JSON.parse(body);
    events.push(event);
    if (event === "ACCEPT") window.pauseSuara();
    const audio = {
      id: "ad-session",
      duration_ms: 3000,
      status: { OFFER: "OFFERED", ACCEPT: "RESERVED", CANCEL: "CANCELLED" }[
        event
      ],
    };
    if (event === "ACCEPT")
      audio.media_url = "/v1/audio-media/" + "f".repeat(64);
    return Response.json({ profile, audio });
  };
  const click = (a) =>
    listeners.click({
      target: { closest: () => ({ dataset: { a }, isConnected: true }) },
    });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await import("../public/app.js");
  assert.ok(modal.open);
  click("resume");
  click("sound");
  click("yes");
  click("no");
  await new Promise((resolve) => setTimeout(resolve, 550));
  assert.ok(modal.open);
  assert.match(modal.innerHTML, /data-a="retry"/);
  click("retry");
  await settle();
  assert.equal(answers.length, 3);
  assert.equal(new Set(answers).size, 1);
  assert.equal(JSON.parse(answers[0]).answer, "BENAR");
  assert.match(app.className, /feedback/);
  click("next");
  click("offer");
  await settle();
  click("accept");
  await settle();
  assert.deepEqual(events, ["OFFER", "ACCEPT", "CANCEL"]);
  assert.equal(app.className, "result");
  assert.equal(modal.open, false);
  assert.doesNotMatch(app.innerHTML, /data-a="bonus"/);
});

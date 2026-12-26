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

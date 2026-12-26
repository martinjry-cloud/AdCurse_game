import { quizPath } from "./ads.js";
const native = window.Suara;
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const tts = window.speechSynthesis;
const sound = new Audio();
let counter = 0,
  current = null;
export const canListen = () =>
  native
    ? native.recognitionAvailable()
    : !!Recognition && window.isSecureContext;
export function stop() {
  const active = current;
  current = null;
  if (active) active.resolve({ error: "cancelled" });
  active?.close?.();
  native?.stop();
  tts?.cancel();
  sound.pause();
  sound.onended = sound.onerror = null;
}
window.onSuara = (id, text, confidence, error) => {
  if (current?.id === String(id)) current.resolve({ text, confidence, error });
};
function request(timeout, init) {
  stop();
  return new Promise((resolve) => {
    const id = String(++counter);
    const timer = setTimeout(() => {
      if (current?.id === id) {
        const active = current;
        active.resolve({ error: "timeout" });
        active.close?.();
        stop();
      }
    }, timeout);
    const task = (current = {
      id,
      resolve(value) {
        if (current && current.id !== id) return;
        clearTimeout(timer);
        if (current === task) current = null;
        resolve(value);
      },
    });
    try {
      init(task);
    } catch {
      task.resolve({ error: "unavailable" });
    }
  });
}
export async function speak(text, key) {
  const local = tts
    ?.getVoices()
    .find((v) => v.localService && /^id(-|_|$)/i.test(v.lang));
  if (native?.ttsReady() || (!native && local)) {
    const response = await request(15000, ({ id, resolve }) => {
      if (native) return native.speak(id, text);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "id-ID";
      utterance.voice = local;
      utterance.onend = () => resolve({});
      utterance.onerror = () => resolve({ error: "tts" });
      tts.speak(utterance);
    });
    if (!response.error || response.error === "cancelled") return response;
  }
  return request(15000, ({ resolve }) => {
    sound.src = quizPath("/speech/" + key + ".mp3");
    sound.onended = () => resolve({});
    sound.onerror = () => resolve({ error: "audio" });
    sound.play().catch(() => resolve({ error: "audio" }));
  });
}
export function listen() {
  return request(native ? 18000 : 8500, (task) => {
    if (native) return native.listen(task.id);
    const rec = new Recognition();
    task.close = () => rec.abort();
    rec.lang = "id-ID";
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (e) => {
      const { transcript: text, confidence } = e.results[0][0];
      task.resolve({ text, confidence });
      rec.abort();
    };
    rec.onerror = (e) => task.resolve({ error: e.error });
    rec.onend = () => task.resolve({ error: "no-speech" });
    rec.start();
  });
}
export function command(stage, { text = "", confidence = -1, error }) {
  if (error || typeof text !== "string") return null;
  const word = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "");
  if (["berhenti", "selesai", "stop"].includes(word)) return "pause";
  if (word === "ulangi") return "repeat";
  if (!Number.isFinite(confidence) || confidence > 1) return null;
  if (stage === "offer") {
    if (word === "tidak") return "decline";
    return word === "ya" && confidence >= 0.8 ? "accept" : null;
  }
  if (confidence !== -1 && !(confidence >= 0.55)) return null;
  if (stage === "home" && word === "mulai") return "start";
  if (stage === "result") {
    if (word === "mulai") return "start";
    if (word === "bonus") return "offer";
    if (word === "main") return "bonus";
  }
  if (stage === "question") {
    if (["ya", "iya", "benar", "betul"].includes(word)) return "yes";
    if (["tidak", "salah"].includes(word)) return "no";
    if (word === "lewati") return "skip";
  }
}

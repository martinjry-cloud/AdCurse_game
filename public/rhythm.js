import { chart as schedule } from "./chart.js";
import { idMode } from "./locale.js";
export const chart = (now) => schedule(now, idMode ? 7 : 9);
let offset = Date.now() - performance.now(),
  context,
  gain,
  source,
  loaded,
  loading,
  started,
  loudness = 0,
  active = false,
  retryAfter = 0,
  frameId;
export const clock = () => Math.round(performance.now() + offset);
export function sample(server, start) {
  const end = performance.now();
  if (end - start < 900) offset = server - (start + end) / 2;
}
export function unlock() {
  if (!window.AudioContext) return;
  try {
    if (!context) {
      context = new AudioContext({ latencyHint: "interactive" });
      gain = context.createGain();
      gain.connect(context.destination);
    }
    if (context.state !== "running") context.resume().catch(() => {});
    return context;
  } catch {}
}
function stop() {
  source?.stop();
  source = null;
}
export async function music(enabled, volume) {
  active = enabled;
  if (enabled && !frameId) frameId = requestAnimationFrame(frame);
  if (!enabled && frameId) {
    cancelAnimationFrame(frameId);
    frameId = undefined;
  }
  loudness = volume;
  if (!context || !enabled || !volume || document.hidden) {
    stop();
    return;
  }
  gain.gain.value = volume * 0.65;
  const { track } = chart(clock());
  if (loaded?.track !== track) {
    stop();
    if (loading || performance.now() < retryAfter) return;
    loading = true;
    try {
      const response = await fetch("/music/" + track + ".mp3", {
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) return;
      const buffer = await context.decodeAudioData(
        await response.arrayBuffer(),
      );
      if (Math.abs(buffer.duration - 300) > 0.15) return;
      loaded = { track, buffer };
    } catch {
      return;
    } finally {
      if (loaded?.track !== track) retryAfter = performance.now() + 15000;
      loading = false;
    }
    return music(active, loudness);
  }
  if (
    source &&
    Math.abs((clock() - started) / 1000 - context.currentTime) < 0.08
  )
    return;
  stop();
  source = context.createBufferSource();
  source.buffer = loaded.buffer;
  source.loop = true;
  source.loopEnd = 300;
  source.connect(gain);
  const now = clock();
  started = now - context.currentTime * 1000;
  source.start(0, chart(now).position / 1000);
}
export const strip = `<section class="rhythm">
<div class="row"><span id="track"></span><strong id="grade">${idMode ? "Ketuk tepat di garis emas" : "금빛 선에 맞춰 인형을 누르세요"}</strong></div>
<div class="lane" aria-hidden="true"><div class="dots"></div><i class="tap-mark"></i></div>
<div id="chorus"></div><div id="mission"></div></section>`;
function frame() {
  const dots = document.querySelector(".dots");
  if (dots) {
    const { position, track } = chart(clock());
    dots.style.transform = "translateX(" + (-position % 1000) / 40 + "%)";
    const time = Math.floor(position / 1000);
    const text =
      "♪ " +
      (track + 1) +
      " · " +
      Math.floor(time / 60) +
      ":" +
      String(time % 60).padStart(2, "0");
    const label = document.querySelector("#track");
    if (label.textContent !== text) label.textContent = text;
  }
  frameId = requestAnimationFrame(frame);
}

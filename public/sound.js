import { clock, unlock } from "./rhythm.js";
import { chart } from "./chart.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export const contactMs = 32;

// MIDI root and scale degrees of the ten loops in tools/beats.py.
const scales = [
  [50, 0, 2, 3, 7, 10],
  [48, 0, 2, 5, 7, 9],
  [45, 0, 3, 5, 7, 10],
  [52, 0, 1, 5, 7, 8],
  [47, 0, 2, 4, 7, 9],
  [53, 0, 3, 5, 8, 10],
  [46, 0, 2, 5, 7, 10],
  [49, 0, 4, 5, 7, 11],
  [51, 0, 2, 3, 7, 8],
  [44, 0, 3, 5, 7, 9],
];
function note(degree) {
  const row = scales[chart(clock()).track];
  const midi =
    row[0] + 12 + row[1 + (degree % 5)] + 12 * Math.floor(degree / 5);
  return 440 * 2 ** ((midi - 69) / 12);
}

let output,
  bus,
  noise,
  lastStrike = -Infinity;
function prepare(context, volume) {
  // Reserve room for music (gain 0.65) even if multiple contacts overlap.
  output = context.createGain();
  output.gain.value = volume;
  bus = context.createWaveShaper();
  bus.curve = Float32Array.from(
    { length: 2049 },
    (_, i) => 0.34 * Math.tanh(2.7 * (i / 1024 - 1)),
  );
  bus.connect(output).connect(context.destination);
  noise = context.createBuffer(
    1,
    Math.ceil(context.sampleRate * 0.4),
    context.sampleRate,
  );
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
}

// Adjust notes still ringing, including the purification chord.
export function setEffectsVolume(volume) {
  if (output && output.gain.value !== volume) {
    output.gain.setTargetAtTime(volume, output.context.currentTime, 0.008);
  }
}

export function playSound(
  volume,
  material,
  depth,
  blue,
  finish = false,
  combo = 0,
  accent = false,
  first = false,
) {
  if (!volume || !window.AudioContext) return;
  try {
    const ctx = unlock();
    if (!ctx) return;
    if (!output) prepare(ctx, volume);
    else setEffectsVolume(volume);
    const at =
      ctx.currentTime +
      (finish || combo || reduced.matches ? 0 : contactMs / 1000);
    const envelope = (node, offset, length, level) => {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, offset);
      gain.gain.linearRampToValueAtTime(level, offset + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, offset + length);
      node.connect(gain).connect(bus);
    };
    const tone = (hz, length, level, bend = 1, delay = 0) => {
      const osc = ctx.createOscillator(),
        start = at + delay;
      osc.frequency.setValueAtTime(hz, start);
      if (bend !== 1)
        osc.frequency.exponentialRampToValueAtTime(
          hz * bend,
          start + length * 0.32,
        );
      envelope(osc, start, length, level);
      osc.start(start);
      osc.stop(start + length);
    };
    const texture = (hz, length, level, delay = 0) => {
      const src = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter();
      src.buffer = noise;
      filter.type = "bandpass";
      filter.frequency.value = hz;
      src.connect(filter);
      envelope(filter, at + delay, length, level);
      src.start(at + delay, Math.random() * 0.18, length);
    };

    if (finish) {
      [0, 2, 3, 5].forEach((degree, i) => {
        const hz = note(degree);
        tone(hz, 1, 0.18, 1, i * 0.105);
        tone(hz * 2.004, 0.52, 0.05, 1, i * 0.105);
      });
      return;
    }
    if (combo) {
      const hz = note(5 + ((combo - 1) % 5));
      tone(hz, 0.28, 0.12);
      if (combo % 5 === 0) tone(hz * 1.5, 0.44, 0.075, 1, 0.075);
      return;
    }

    // Leave the contact audible in fast runs, shorten the resonant tail.
    const spacing = Math.max(0, Math.min(1, (at - lastStrike) / 0.24));
    lastStrike = at;
    const strength = first ? 1.35 : accent ? 1.16 : 0.72 + spacing * 0.28;
    const tail = 0.45 + spacing * 0.55;
    const pitch = (1 + depth * 0.11) * (0.976 + Math.random() * 0.048);
    if (blue) {
      // The tongs click shut, then the pitch rises as the nail lifts.
      const hz = note(Math.round(depth * 5));
      texture(2100, 0.05, 0.34 * strength);
      tone(hz * 0.76, 0.14, 0.2 * strength, 1.44);
      tone(hz * 2, 0.36 * tail, 0.15 * strength, 1, 0.014);
      tone(hz * 3.01, 0.15 * tail, 0.055 * strength, 1, 0.024);
      return;
    }

    tone(188 * pitch, first || accent ? 0.22 : 0.135, 0.32 * strength, 0.39);
    if (material === 0) {
      // Two short brushes of fibre follow the muted impact.
      tone(238 * pitch, 0.13 * tail, 0.23 * strength, 0.65);
      texture(1610 * pitch, 0.074, 0.7 * strength);
      texture(970 * pitch, 0.175 * tail, 0.27 * strength, 0.019);
    } else if (material === 1) {
      texture(1050 * pitch, 0.063, 0.51 * strength);
      tone(304 * pitch, 0.19 * tail, 0.3 * strength, 0.89);
      tone(681 * pitch, 0.125 * tail, 0.15 * strength);
      tone(1013 * pitch, 0.074 * tail, 0.085 * strength);
    } else {
      texture(3020 * pitch, 0.042, 0.35 * strength);
      tone(624 * pitch, 0.39 * tail, 0.2 * strength, 0.99);
      tone(985 * pitch, 0.24 * tail, 0.105 * strength);
      tone(1717 * pitch, 0.16 * tail, 0.073 * strength);
    }
  } catch {
    // Keep the gesture playable if the device denies audio.
  }
}

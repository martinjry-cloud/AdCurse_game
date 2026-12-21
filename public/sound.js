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
    const envelope = (node, offset, length, level, attack = 0.002) => {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, offset);
      gain.gain.linearRampToValueAtTime(level, offset + attack);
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
    const texture = (hz, length, level, delay = 0, attack) => {
      const src = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter();
      src.buffer = noise;
      filter.type = "bandpass";
      filter.frequency.value = hz;
      src.connect(filter);
      envelope(filter, at + delay, length, level, attack);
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
    const variation = 0.976 + Math.random() * 0.048;
    if (blue) {
      // Friction recedes as the tongs lift the nail free of its material.
      const hz = note(Math.round(depth * 5));
      const scrape = [1350, 1980, 3100][material];
      texture(
        scrape * variation,
        0.08 - 0.04 * depth,
        (0.45 - 0.2 * depth) * strength,
      );
      tone(hz * 0.76, 0.14, 0.2 * strength, 1.44);
      tone(hz * 2, 0.36 * tail, (0.1 + 0.08 * depth) * strength, 1, 0.014);
      tone(hz * 3.01, 0.15 * tail, 0.055 * strength, 1, 0.024);
      return;
    }

    // A shorter exposed shaft has a higher attack and a shorter ring.
    // Transfer weight to the lower body modes as the head seats.
    const pitch = variation * (1 + depth * 0.22);
    const ring = tail * (1 - depth * 0.44);
    const body = strength * (1 + depth * 0.22);
    if (material === 0) {
      // Loose fibres rustle first, packed straw produces a blunt thump.
      tone(188 * variation, first || accent ? 0.22 : 0.135, 0.32 * body, 0.39);
      tone(238 * pitch, 0.13 * ring, 0.23 * strength, 0.65);
      texture(1610 * pitch, 0.074 - depth * 0.032, 0.7 * strength);
      texture(
        970 * pitch,
        0.175 * ring,
        (0.32 - depth * 0.19) * strength,
        0.019,
      );
    } else if (material === 1) {
      // A dry edge crack, the block's hollow knock, then a small splinter snap.
      texture(1960 * pitch, 0.046, 0.56 * strength, 0, 0.0008);
      tone(175 * variation, 0.18 * tail, 0.36 * body, 0.49);
      tone(270 * pitch, 0.17 * ring, 0.32 * strength, 0.89, 0.0014);
      tone(684 * pitch, 0.102 * ring, 0.19 * strength, 0.95);
      tone(1530 * pitch, 0.043, 0.14 * body, 0.76, 0.006);
    } else {
      // The heavy plate settles quickly. Only its inharmonic modes ring on.
      texture(3450 * pitch, 0.036, 0.5 * strength, 0, 0.0005);
      tone(158 * variation, 0.215 * tail, 0.39 * body, 0.45);
      tone(352 * variation, 0.155 * tail, 0.23 * body, 0.94);
      tone(658 * pitch, 0.44 * ring, 0.15 * strength);
      tone(1207 * pitch, 0.235 * ring, 0.1 * strength);
      tone(2348 * pitch, 0.095 * ring, 0.072 * strength);
    }
  } catch {
    // Keep the gesture playable if the device denies audio.
  }
}

import { unlock } from "./rhythm.js";
const milestones = [
  [10, "붉은 실이 떨린다…"],
  [30, "어디선가 인기척이 난다."],
  [50, "차가운 바람이 스친다."],
  [100, "등불이 일렁인다…"],
  [300, "그림자가 움직였다."],
  [500, "어디선가 웃고 있다…"],
  [777, "무언가 깨어나고 있다."],
  [1000, "검은 기운이 흘러내린다."],
  [1250, "실타래가 저절로 풀린다…"],
  [1500, "그림자가 먼저 고개를 돌린다."],
  [1750, "누가 날 부른 것 같은데…"],
  [2000, "드디어 눈이 마주쳤다!"],
];
export function nextReaction(total) {
  return (
    milestones.find(([n]) => n > total)?.[0] ??
    (Math.floor(total / 100) + 1) * 100
  );
}
// Transient feedback only. The API remains authoritative for progress and rewards.
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const streaks = new WeakMap();
let noise, limiter;
const contactMs = 32;
const materialResponse = [
  { kick: 6, ring: 1.05, bass: 125 },
  { kick: 4, ring: 1.2, bass: 96 },
  { kick: 2.6, ring: 1.45, bass: 76 },
];

function playSound(
  volume,
  material,
  depth,
  blue,
  finish = false,
  combo = 0,
  accent = false,
) {
  if (!volume || !window.AudioContext) return;
  try {
    const context = unlock();
    if (!context) return;
    if (!limiter) {
      limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.1;
      limiter.connect(context.destination);
    }
    const t =
      context.currentTime +
      (finish || combo || reduced.matches ? 0 : contactMs / 1000);
    const envelope = (source, at, duration, amplitude) => {
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(volume * amplitude, at + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      source.connect(gain).connect(limiter);
    };
    const tone = (pitch, duration, level, delay = 0, bend = 1) => {
      const osc = context.createOscillator(),
        at = t + delay;
      osc.frequency.setValueAtTime(pitch, at);
      osc.frequency.exponentialRampToValueAtTime(
        pitch * bend,
        at + duration * 0.38,
      );
      envelope(osc, at, duration, level);
      osc.start(at);
      osc.stop(at + duration);
    };
    if (combo) {
      const pitch = [523, 587, 659, 784, 880][(combo - 1) % 5];
      tone(pitch, 0.25, 0.14);
      if (combo % 5 === 0) tone(pitch * 1.5, 0.45, 0.12, 0.075);
      return;
    }
    if (finish) {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.9, 0.23, i * 0.11));
      return;
    }
    if (blue) {
      tone(350 + depth * 190, 0.13, 0.17, 0, 1.5);
      tone(580 + depth * 300, 0.28, 0.27);
      tone(1160 + depth * 600, 0.19, 0.09);
      return;
    }
    if (!noise) {
      noise = context.createBuffer(
        1,
        Math.ceil(context.sampleRate * 0.16),
        context.sampleRate,
      );
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++)
        samples[i] = Math.random() * 2 - 1;
    }
    const tap = context.createBufferSource(),
      filter = context.createBiquadFilter();
    tap.buffer = noise;
    filter.type = "bandpass";
    filter.frequency.value = [1400, 880, 3800][material];
    tap.connect(filter);
    envelope(filter, t, [0.16, 0.08, 0.05][material], 0.75);
    tap.start(t);
    tone(
      materialResponse[material].bass,
      accent ? 0.19 : 0.115,
      accent ? 0.52 : 0.27,
      0,
      0.48,
    );
    const f =
      [126, 235, 705][material] *
      (1 + depth * 0.22) *
      (0.985 + Math.random() * 0.03);
    tone(
      f,
      material === 2 ? 0.36 : 0.145,
      0.44,
      0,
      [0.39, 0.68, 0.99][material],
    );
    if (material === 1) tone(f * 2.45, 0.09, 0.21);
    if (material === 2) tone(f * 2.67, 0.19, 0.17);
  } catch {
    /* Audio may be unavailable in a restricted browser. */
  }
}

// Contact is at the origin. The handle pivots around the player's grip.
const hammer = `<svg viewBox="-32 -86 173 140">
<defs>
<linearGradient id="iron" x2="1" y2=".23">
<stop stop-color="#222334"/><stop offset=".28" stop-color="#858999"/><stop offset=".37" stop-color="#f5f1d7"/><stop offset=".52" stop-color="#707384"/><stop offset=".8" stop-color="#323546"/><stop offset="1" stop-color="#171724"/>
</linearGradient>
<linearGradient id="wood" x2="0" y2="1">
<stop stop-color="#ffe296"/><stop offset=".25" stop-color="#bf6328"/><stop offset=".75" stop-color="#773519"/><stop offset="1" stop-color="#351612"/>
</linearGradient></defs>
<g transform="rotate(42)" stroke="#251820" stroke-width="1.6" stroke-linejoin="round">
<path fill="url(#wood)" d="M-8 -38L107 -42Q118 -31 107 -22L-8 -25Z"/>
<path fill="#76242a" d="M51 -40L100 -42V-22L51 -24Z"/>
<path d="M54 -25l8 -15m1 15 8 -15m1 16 8 -17m1 17 8 -17m1 18 8 -18" stroke="#d85234" stroke-width="4"/>
<path fill="#eeb45d" d="M99 -43h9v22h-9zM45 -42h8v20h-8z"/>
<path fill="url(#iron)" d="M-17 -57H17L14 -15L20 -10V-2H-20V-10L-14 -15Z"/>
<path fill="#e1a755" d="M-16 -46h32v6h-32zM-15 -24h30v5h-30z"/>
<path fill="#fff1c5" d="M0 -39l7 7-7 7-7-7Z"/>
<path d="M-18 -9h36" stroke="#ffffff" opacity=".65"/>
</g></svg>`;
const tongs = `<svg viewBox="-32 -86 173 140"><g transform="rotate(-36)" stroke-linecap="round" fill="none">
${[1, -1]
  .map(
    (
      s,
    ) => `<g transform="scale(1 ${s})"><path d="M-6 -6Q-4 -20 28 0Q55 16 89 10" stroke="#12364d" stroke-width="11"/>
<path d="M-6 -6Q-4 -20 28 0L48 9" stroke="#d6f5ed" stroke-width="7"/>
<path d="M48 9Q67 15 89 10" stroke="#3bd7ca" stroke-width="7"/></g>`,
  )
  .join("")}
<circle cx="28" r="7" fill="#ffe5a6" stroke="#075065" stroke-width="3"/></g></svg>`;

function effect(host, cls, x, y, keyframes, duration, delay = 0) {
  const el = document.createElement("span");
  el.className = cls;
  el.style.left = x + "px";
  el.style.top = y + "px";
  host.append(el);
  const motion = el.animate(keyframes, { duration, delay, fill: "both" });
  motion.onfinish = () => el.remove();
  return el;
}

function burst(host, x, y, material, blue, amount, delay) {
  const size = host.clientWidth;
  for (let i = 0; i < amount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const distance = size * (0.06 + Math.random() * 0.17);
    const dx = distance * Math.cos(angle),
      dy = distance * Math.sin(angle);
    const frames = [0, 0.33, 0.67, 1].map((t) => {
      const drop = blue ? -size * 0.25 * t : size * 0.15 * t * t;
      return {
        opacity: 1 - t * t,
        transform:
          "translate(" +
          dx * t +
          "px," +
          (dy * t + drop) +
          "px) rotate(" +
          (angle + t * 3) +
          "rad) scale(" +
          (1 - t * 0.6) +
          ")",
      };
    });
    const chip = effect(
      host,
      "chip " + (blue ? "petal" : ["straw", "wood", "metal"][material]),
      x,
      y,
      frames,
      320 + Math.random() * (blue ? 590 : 260),
      delay,
    );
    if (blue) chip.textContent = i % 2 ? "✧" : "✦";
  }
}

export function strike(hit, index, d, volume, blue, progress) {
  const layer = hit.parentElement.querySelector(".effects");
  const now = performance.now(),
    previous = streaks.get(layer);
  const count = previous && now - previous.time < 900 ? previous.count + 1 : 1;
  streaks.set(layer, { count, time: now });
  const accent = count % 10 === 0;
  const response = materialResponse[d.m];
  playSound(volume, d.m, progress, blue, false, 0, accent);
  if (count >= 3) {
    layer.querySelector(".streak")?.remove();
    const badge = effect(
      layer,
      "streak",
      layer.clientWidth * 0.93,
      layer.clientHeight * 0.05,
      [{ opacity: 1 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }],
      900,
    );
    badge.textContent = count + " 연속";
  }
  if (reduced.matches) return;
  const head = hit.querySelector('[data-head="' + index + '"]');
  if (!head) return;
  const pt = new DOMPoint(0, -5).matrixTransform(head.getScreenCTM());
  const box = layer.getBoundingClientRect(),
    x = pt.x - box.left,
    y = pt.y - box.top;
  const dir = index % 2 ? -1 : 1;
  layer.querySelector(".tool")?.remove();
  const tool = effect(
    layer,
    "tool",
    x,
    y,
    blue
      ? [
          { opacity: 0, transform: "translate(12%,-12%)" },
          { opacity: 1, transform: "none", offset: contactMs / 330 },
          { opacity: 1, transform: "translate(15%,-16%)", offset: 0.72 },
          { opacity: 0, transform: "translate(20%,-20%)" },
        ]
      : [
          { transform: "rotate(54deg)", opacity: 0.65 },
          { transform: "rotate(0deg)", opacity: 1, offset: contactMs / 235 },
          { transform: "rotate(0deg)", opacity: 1, offset: 0.42 },
          { transform: "rotate(28deg)", opacity: 0 },
        ],
    blue ? 330 : 235,
  );
  tool.style.setProperty("--side", dir);
  tool.innerHTML = blue ? tongs : hammer;
  const figure = hit.querySelector(".figure");
  const force = (accent ? 1.32 : 1) * (blue ? 4 + progress * 2 : response.kick);
  const twist = dir * force * 0.43;
  figure
    .getAnimations()
    .filter((a) => a.id === "kick")
    .forEach((a) => a.cancel());
  figure.animate(
    [
      { translate: "0 0", rotate: "0deg" },
      {
        translate:
          dir * (blue ? 1 : -1) * force * 0.55 +
          "px " +
          (blue ? -force : force) +
          "px",
        rotate: twist + "deg",
        offset: 0.15,
      },
      { translate: "0 -2px", rotate: -twist * 0.38 + "deg", offset: 0.55 },
      { translate: "0 0", rotate: "0deg" },
    ],
    { id: "kick", delay: contactMs, duration: blue ? 260 : 195 },
  );
  burst(layer, x, y, d.m, blue, accent ? 14 : 5, contactMs);
  effect(
    layer,
    "impact",
    x,
    y,
    [
      { opacity: 1, transform: "scale(.1)" },
      {
        opacity: 0,
        transform:
          "scale(" + (blue ? 1.15 : response.ring) * (accent ? 1.35 : 1) + ")",
      },
    ],
    190,
    contactMs,
  );
}

export function confirmed(hit, d, blue, batch, done, volume, judgment) {
  if (!done && judgment?.grade === "PERFECT") {
    playSound(volume, 0, 0, blue, false, judgment.combo);
    if (!reduced.matches) {
      const grade = document.querySelector("#grade");
      grade.animate(
        [
          { textShadow: "0 0 12px #ffd977", color: "#fff" },
          { textShadow: "0 0 0 transparent", color: "#ffd789" },
        ],
        480,
      );
    }
  }
  const layer = hit.parentElement.querySelector(".effects");
  if (blue) {
    if (!done) return;
    playSound(volume, 0, 0, true, true);
    layer.querySelector(".streak")?.remove();
    if (!reduced.matches) {
      burst(
        layer,
        layer.clientWidth / 2,
        layer.clientHeight * 0.43,
        0,
        true,
        36,
        0,
      );
      hit
        .querySelector(".figure")
        .animate(
          [
            { filter: "brightness(1.55) drop-shadow(0 0 24px white)" },
            { filter: "brightness(1.05) drop-shadow(0 0 12px #9ff)" },
          ],
          { duration: 1300, fill: "forwards" },
        );
    }
    return;
  }
  const total = d.n.reduce((n, item) => n + item.h, 0);
  const before = total - batch;
  const happy = d.n.some((n) => n.t === 2 && n.h);
  const phrases = happy
    ? ["오늘도 고생 많았어.", "잠깐 쉬었다 해도 돼.", "우리 제법 친해졌네."]
    : ["망치가 먼저 지치겠어.", "오늘도 야근이었어?", "우리 꽤 친해졌네."];
  const line =
    before >= 2000 && Math.floor(before / 100) < Math.floor(total / 100)
      ? phrases[Math.floor(total / 100) % phrases.length]
      : milestones.find(([n]) => before < n && total >= n)?.[1];
  if (!line) return;
  layer.querySelector(".quote")?.remove();
  const text = effect(
    layer,
    "quote",
    layer.clientWidth / 2,
    layer.clientHeight * 0.61,
    [
      { opacity: 0 },
      { opacity: 1, offset: 0.1 },
      { opacity: 1, offset: 0.84 },
      { opacity: 0 },
    ],
    2000,
  );
  text.textContent = line;
  if (!reduced.matches) {
    const shadow =
      total >= 300
        ? "drop-shadow(22px 6px 3px #130414bd)"
        : "drop-shadow(0 0 12px #ff8c3b)";
    hit
      .querySelector(".figure")
      .animate(
        [{ filter: "none" }, { filter: shadow }, { filter: "none" }],
        950,
      );
    hit.parentElement
      .querySelector(".scene")
      .animate(
        [
          { filter: "brightness(1)" },
          { filter: "brightness(.62) saturate(1.4)" },
          { filter: "brightness(1)" },
        ],
        750,
      );
  }
}

import { playSound, contactMs } from "./sound.js";
import { idMode } from "./locale.js";
// Keep each reaction next to the one threshold used by both editions.
const milestones = [
  [10, "붉은 실이 떨린다…", "Hei, taliku bergoyang!"],
  [30, "촛불이 한쪽으로 기운다…", "Pesawat kertasnya oleng!"],
  [50, "그림자가 따라오지 않는다.", "Kok bayanganku kabur?"],
  [
    100,
    [
      "짚 사이로 먹빛 연기가 샌다.",
      "나뭇결이 쩍 갈라진다.",
      "검은 쇠가 달아오른다.",
    ],
    ["Jeramiku mulai terurai!", "Krek! Kayunya retak.", "Besinya mulai panas!"],
  ],
  [300, "제단에 어둠이 내려앉는다.", "Kabut tinta mulai turun."],
  [
    500,
    [
      "“풀려야 할 건 네 기분인데.”",
      "“나도 결이 있다고.”",
      "“내가 먼저 열 받겠어.”",
    ],
    ["Wah, rambutku berantakan!", "Aku ikut iramanya, deh!", "Panas juga, ya!"],
  ],
  [777, "“777번이나? 소원이라도 빌어 봐.”", "777 ketukan! Hoki banget!"],
  [1000, "검은 기운이 흘러내린다.", "Tinta hitam menetes!"],
  [1250, "실타래가 저절로 풀린다…", "Taliku lepas sendiri!"],
  [1500, "그림자가 먼저 고개를 돌린다.", "Bayanganku duluan lagi!"],
  [1750, "누가 날 부른 것 같은데…", "Ada yang memanggilku?"],
  [2000, "드디어 눈이 마주쳤다!", "Cilukba! Topeng tinta!"],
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

const materialResponse = [
  { kick: 6, ring: 1.05, hold: 60, rebound: 12, settle: 195 },
  { kick: 7, ring: 1.16, hold: 42, rebound: 24, settle: 180 },
  { kick: 4, ring: 1.36, hold: 23, rebound: 41, settle: 140 },
];

function hammerResponse(material, depth) {
  // The shorter the shaft, the less the doll yields and the faster the hammer bounces.
  const base = materialResponse[material];
  return {
    kick: base.kick * (1.08 - 0.33 * depth),
    hold: base.hold * (1 - 0.26 * depth),
    settle: base.settle * (1 - 0.15 * depth),
    rebound: base.rebound + 11 * depth,
    ring: base.ring * (1 + 0.16 * depth),
  };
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
  // Backwards fill would expose the chips and glint before contact.
  if (delay) el.style.opacity = "0";
  const motion = el.animate(keyframes, { duration, delay, fill: "forwards" });
  motion.onfinish = () => el.remove();
  return el;
}

function burst(host, x, y, material, blue, amount, delay, dir = 1) {
  const size = host.clientWidth;
  const budget = size <= 420 ? 26 : 44;
  amount = Math.min(amount, budget - host.querySelectorAll(".chip").length);
  const steel = !blue && material === 2;
  const wood = !blue && material === 1;
  for (let i = 0; i < amount; i++) {
    // Sparks skim off the two edges of the nail head. Splinters tumble and fall.
    const angle = steel
      ? dir * 0.73 + (i % 2) * Math.PI + (Math.random() - 0.5) * 1.16
      : ((i + Math.random()) / amount) * Math.PI * 2;
    const distance = size * (0.06 + Math.random() * (steel ? 0.23 : 0.15));
    const dx = distance * Math.cos(angle),
      dy = distance * Math.sin(angle);
    const spin = wood ? (Math.random() - 0.5) * 14 : 3;
    const frames = [0, 0.24, 0.55, 1].map((t) => {
      const travel = steel || wood ? 1 - (1 - t) ** 2 : t;
      const drop = blue ? -0.25 * t : (steel ? 0.035 : 0.15) * t * t;
      const rotation = steel ? angle - Math.PI / 2 : angle + t * spin;
      const scale = steel ? 1 - t : 1 - t * 0.6;
      return {
        offset: t,
        opacity: 1 - t * t,
        transform: `translate(${dx * travel}px,${dy * travel + size * drop}px) rotate(${rotation}rad) scale(${scale})`,
      };
    });
    const chip = effect(
      host,
      "chip " + (blue ? "petal" : ["straw", "wood", "metal"][material]),
      x,
      y,
      frames,
      steel
        ? 150 + Math.random() * 125
        : 320 + Math.random() * (blue ? 590 : 180),
      delay,
    );
    if (blue) chip.textContent = i % 2 ? "✧" : "✦";
  }
}

// One reaction per layer even if several strikes arrive in the same frame.
function react(node, id, frames, duration, delay = 0) {
  node
    .getAnimations()
    .find((a) => a.id === id)
    ?.cancel();
  return node.animate(frames, { id, duration, delay, easing: "ease-out" });
}

function sway(hit, degrees) {
  hit.querySelectorAll(".cord").forEach((tail, i) => {
    const angle = (i ? -1 : 1) * degrees;
    react(
      tail,
      "tug",
      [0, angle, -angle * 0.5, angle * 0.22, 0].map((a) => ({
        transform: "rotate(" + a + "deg)",
      })),
      690,
      contactMs,
    );
  });
}
function ripple(layer, x, strength) {
  effect(
    layer,
    "water-ring",
    x,
    layer.clientHeight * 0.61,
    [
      { opacity: 0.05, transform: "scale(.15)" },
      { opacity: 0.94, offset: 0.13 },
      { opacity: 0, transform: "scale(" + strength + ")" },
    ],
    760,
    contactMs,
  );
}
function flicker(hit, strong) {
  const lights = hit.parentElement.querySelector(".lights");
  react(
    lights,
    "flare",
    [{ opacity: 0.5 }, { opacity: 1, offset: 0.25 }, { opacity: 0.68 }],
    strong ? 650 : 230,
    contactMs,
  );
  if (strong)
    react(
      hit.parentElement.querySelector(".votive, .paper-plane"),
      "wind",
      [
        { rotate: "0deg" },
        { rotate: "-13deg" },
        { rotate: "6deg" },
        { rotate: "-3deg" },
        { rotate: "0deg" },
      ],
      1500,
    );
}

function wake(hit, threshold, material) {
  const figure = hit.querySelector(".figure");
  const scene = hit.parentElement.querySelector(".scene");
  if (threshold === 10 || threshold === 1250) sway(hit, 10);
  if (threshold === 30) flicker(hit, true);
  if (threshold === 100 || threshold === 500) {
    // The haze gathers behind the figure. Shed fibres, splinters or sparks
    // from the edges, keeping the expression and selected nail readable.
    const layer = hit.parentElement.querySelector(".effects");
    const wide = threshold === 500;
    const tint = ["#fbd570", "#ff883e", "#a3daff"][material];
    react(
      scene.querySelector(".haze"),
      "gather",
      [
        { scale: "1", translate: "0 0" },
        { scale: wide ? "1.5" : "1.25", translate: "0 -9%", offset: 0.4 },
        { scale: "1", translate: "0 0" },
      ],
      1450,
    );
    react(
      figure,
      "edge",
      [
        { filter: "drop-shadow(0 0 0 transparent)" },
        { filter: `drop-shadow(0 0 ${wide ? 14 : 8}px ${tint})`, offset: 0.2 },
        { filter: "drop-shadow(0 0 0 transparent)" },
      ],
      1100,
    );
    for (const side of [-1, 1]) {
      burst(
        layer,
        layer.clientWidth * (0.5 + side * (wide ? 0.2 : 0.07)),
        layer.clientHeight * (wide ? 0.31 : 0.39),
        material,
        false,
        wide ? 9 : 5,
        0,
        side,
      );
    }
    if (wide) flicker(hit, true);
  }
  if (threshold === 50 || threshold === 1500) {
    react(
      figure,
      "shadow",
      [
        { filter: "drop-shadow(1px 4px 4px #150a0a94)" },
        { filter: "drop-shadow(26px 10px 3px #100617ed)" },
        { filter: "drop-shadow(-16px 4px 2px #100617cd)" },
        { filter: "drop-shadow(1px 4px 4px #150a0a94)" },
      ],
      1350,
    );
  }
  if ((threshold === 500 || threshold === 1500) && CSS.registerProperty) {
    // Pivot just the rendered head about its neck. Keep the bow stationary.
    const body = figure.querySelector("image");
    const head = body.cloneNode(false);
    head.removeAttribute("id");
    head.setAttribute("clip-path", "url(#playred-head)");
    head.style.transformBox = "view-box";
    head.style.transformOrigin = "0px 98px";
    head.style.transform = "rotate(var(--head-angle, 0deg))";
    body.style.clipPath = "url(#playred-torso)";
    body.after(head);
    const tilt = threshold === 500 ? 7 : -8;
    const motion = react(
      // Inherit the angle so a replaced .details group stays aligned on rapid hits.
      figure,
      "tilt",
      [0, tilt, tilt, -1, 0].map((a) => ({
        "--head-angle": a + "deg",
      })),
      1550,
    );
    motion.onfinish = () => {
      body.style.clipPath = "";
      head.remove();
    };
  }
  if (threshold === 777 || threshold === 2000) {
    const layer = hit.parentElement.querySelector(".effects");
    burst(
      layer,
      layer.clientWidth / 2,
      layer.clientHeight * 0.31,
      2,
      false,
      24,
      0,
    );
    react(
      scene.querySelector(".haze"),
      "eclipse",
      [{ opacity: 1 }, { opacity: 0.08 }, { opacity: 1 }],
      1500,
    );
    react(
      figure,
      "aura",
      [
        { filter: "none" },
        { filter: "drop-shadow(0 0 22px #ffcf7b)" },
        { filter: "none" },
      ],
      1200,
    );
  }
}

function swing(dir, response) {
  const release = contactMs + response.hold;
  const frame = (time, angle, opacity) => ({
    offset: time / 235,
    transform: `rotate(${angle * dir}deg)`,
    opacity,
  });
  return [
    frame(0, 54, 0.65),
    frame(contactMs, 0, 1),
    frame(release, 0, 1),
    frame(release + 55, response.rebound, 0.84),
    frame(235, response.rebound + 7, 0),
  ];
}

// Pause at full compression, then let the harder materials rebound faster.
function recoil(figure, response, blue, progress, accent, arm, dir, index) {
  const force = (accent ? 1.32 : 1) * (blue ? 4 + progress * 2 : response.kick);
  const twist = (blue ? -1 : 1) * force * (arm * 3.2 + dir * 0.13);
  const lift = (blue ? -force : force) * (index >= 3 ? 0.7 : 1);
  const lateral = dir * (blue ? 1 : -1) * force * 0.55;
  const frame = (offset, amount) => ({
    offset,
    translate: `${lateral * amount}px ${lift * amount}px`,
    rotate: `${twist * amount}deg`,
  });
  const frames = blue
    ? [frame(0, 0), frame(0.2, 1), frame(0.6, -0.36), frame(1, 0)]
    : [
        frame(0, 0),
        frame(0.085, 1),
        frame(response.hold / response.settle, 1),
        frame(0.51, -response.rebound / 70),
        frame(0.72, 0.14),
        frame(1, 0),
      ];
  figure.animate(frames, {
    id: "kick",
    delay: contactMs,
    duration: blue ? 260 : response.settle,
  });
}

export function strike(hit, index, d, volume, blue, progress, first) {
  const layer = hit.parentElement.querySelector(".effects");
  const now = performance.now(),
    previous = streaks.get(layer);
  const count = previous && now - previous.time < 900 ? previous.count + 1 : 1;
  streaks.set(layer, { count, time: now });
  const accent = first || count % 10 === 0;
  const response = blue ? null : hammerResponse(d.m, progress);
  playSound(volume, d.m, progress, blue, false, 0, accent, first);
  if (count >= 3) {
    layer.querySelector(".streak")?.remove();
    const badge = effect(
      layer,
      "streak",
      layer.clientWidth * (idMode ? 0.06 : 0.93),
      layer.clientHeight * 0.05,
      [{ opacity: 1 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }],
      900,
    );
    badge.textContent = idMode ? "Kombo ×" + count : count + " 연속";
  }
  if (reduced.matches) return;
  const head = hit.querySelector('[data-head="' + index + '"]');
  if (!head) return;
  // Measure the resting nail, even if the previous strike is mid-recoil.
  const figure = hit.querySelector(".figure");
  figure
    .getAnimations()
    .find((a) => a.id === "kick")
    ?.cancel();
  const pt = new DOMPoint(0, -5).matrixTransform(head.getScreenCTM());
  const box = layer.getBoundingClientRect(),
    x = pt.x - box.left,
    y = pt.y - box.top;
  const dir = index % 2 ? -1 : 1;
  const released = blue && progress >= 1;
  if (blue && (released || accent || count % 3 === 1))
    ripple(layer, x, released ? 2.1 : accent ? 1.85 : 1.12);
  if (!blue && (accent || count % 3 === 1)) flicker(hit, false);
  if (accent || count % 4 === 1) sway(hit, accent ? 5 : 2.5);
  layer.querySelector(".tool")?.remove();
  const tool = effect(
    layer,
    "tool",
    x,
    y,
    blue
      ? [
          { opacity: 0, transform: `translate(${12 * dir}%,-12%)` },
          { opacity: 1, transform: "none", offset: contactMs / 330 },
          {
            opacity: 1,
            transform: `translate(${dir * (9 + 10 * progress)}%,-${10 + 10 * progress}%)`,
            offset: 0.72,
          },
          { opacity: 0, transform: "translate(" + 20 * dir + "%,-20%)" },
        ]
      : swing(dir, response),
    blue ? 330 : 235,
  );
  tool.style.setProperty("--side", dir);
  // Mirror the grip as well as the head when hitting a left-facing nail.
  if (dir === -1) tool.style.transformOrigin = "-37% 91%";
  tool.innerHTML = blue ? tongs : hammer;
  recoil(
    figure,
    response,
    blue,
    progress,
    accent,
    x / box.width - 0.5,
    dir,
    index,
  );
  burst(layer, x, y, d.m, blue, released || accent ? 14 : 5, contactMs, dir);
  if (!blue && d.m !== 0) {
    const steel = d.m === 2;
    effect(
      layer,
      steel ? "glint spark" : "glint split",
      x,
      y,
      [
        { transform: "scale(.35)", opacity: 1 },
        { transform: "scale(1)", opacity: 0.94, offset: 0.24 },
        { transform: "scale(1.12)", opacity: 0 },
      ],
      steel ? 98 : 80,
      contactMs,
    ).style.rotate = dir * 42 + "deg";
  }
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

const portraitLines = {
  10: "“잠깐, 내 차례 벌써 시작이야?”",
  30: "“망치 내려놓고 얘기할까?”",
  50: "“나 지금 땀나는데.”",
  100: "“이제 네 차례지?”",
  500: "“별이 다 보이네!”",
  1000: "“나 잠깐 나갔다 올게.”",
};
export function confirmed(
  hit,
  d,
  blue,
  batch,
  done,
  volume,
  judgment,
  turnHits = null,
) {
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
      ripple(layer, layer.clientWidth / 2, 2.7);
      const lotus = hit.querySelector(".purified");
      if (lotus) react(lotus, "bloom", [{ opacity: 0 }, { opacity: 1 }], 820);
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
  const total =
    !idMode && turnHits !== null
      ? turnHits
      : d.n.reduce((n, item) => n + item.h, 0);
  const before = total - batch;
  const happy = d.n.some((n) => n.t === 2 && n.h);
  const phrases = idMode
    ? happy
      ? ["Kamu hebat!", "Istirahat dulu, yuk.", "Kita kompak, ya!"]
      : ["Palunya mulai lelah!", "Ketukannya seru!", "Kita duet lagi?"]
    : happy
      ? ["오늘도 고생 많았어.", "잠깐 쉬었다 해도 돼.", "우리 제법 친해졌네."]
      : ["망치가 먼저 지치겠어.", "오늘도 야근이었어?", "우리 꽤 친해졌네."];
  const change = milestones.find(([n]) => before < n && total >= n);
  const line =
    before >= 2000 && Math.floor(before / 100) < Math.floor(total / 100)
      ? phrases[Math.floor(total / 100) % phrases.length]
      : change?.[idMode ? 2 : 1];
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
  const reply =
    !idMode && turnHits !== null && change && portraitLines[change[0]];
  text.textContent = reply || (Array.isArray(line) ? line[d.m] : line);
  if (reply && !reduced.matches) {
    const badge = hit.querySelector(".portrait-reaction");
    if (badge)
      react(
        badge,
        "pop",
        [0.3, 1.3, 0.93, 1].map((scale) => ({ scale })),
        380,
      );
  }
  if (!reduced.matches && change) wake(hit, change[0], d.m);
}

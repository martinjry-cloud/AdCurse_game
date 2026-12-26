import { idMode } from "./locale.js";

// Original layered landscapes and bound craft figures, in a 500 × 560 frame.
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join("");
function random(seed) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const path = (d, c, o = 1) => `<path d="${d}" fill="${c}" opacity="${o}"/>`;
const line = (d, c, w, o = 1) =>
  `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" opacity="${o}" stroke-linecap="round"/>`;
const circle = (x, y, r, c, o = 1) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="${o}"/>`;
const group = (t, a) => `<g transform="${t}">${a}</g>`;
// Paper-cut bay at dusk or dawn. Keep the many small details in a few static
// paths. Only the existing haze, lights and paper plane react to each strike.
function bay(blue) {
  const rnd = random(blue ? 24 : 81);
  const stars = many(47, () => {
    const size = rnd() > 0.8 ? 2 : 1;
    return `M${Math.round(rnd() * 500)} ${Math.round(rnd() * 181)}h${size}v${size}h-${size}Z`;
  });
  let windows = "";
  const city = many(25, (i) => {
    const x = i * 20,
      y = 188 - Math.round(rnd() * 63);
    for (let j = y + 7; j < 194; j += 7) {
      if (rnd() < 0.5) windows += `M${x + 5} ${j}h3v3h-3Z`;
      if (rnd() < 0.3) windows += `M${x + 12} ${j}h3v3h-3Z`;
    }
    return `M${x} 209V${y}h5v-4h10v4h5V209Z`;
  });
  const ripples = many(46, (i) => {
    const y = 216 + i * 3;
    const x = i % 2 ? 375 + i * (rnd() * 4 - 2) : 470 * rnd();
    return `M${Math.floor(x)} ${y}h${Math.round(rnd() * 44 + 6)}`;
  });
  const leaves = path(
    "M0 0Q-14 -47 -8 -81Q4 -56 6 -13Q13 -76 55 -89Q42 -48 13 -13Q43 -41 77 -37Q48 -11 14 1Q43 -7 66 5Q39 13 0 0Z",
    "var(--shore)",
  );
  const cloud = path(
    "M0 0Q6 -12 31 -10C33 -34 68 -40 78 -17Q107 -25 115 -5L152 0Z",
    "#fff8dd",
    0.33,
  );
  return `<span aria-hidden="true" class="scene bay ${blue ? "dawn" : "dusk"}">
    <span class="sun"></span>
    <svg class="coast" viewBox="0 0 500 560" preserveAspectRatio="none">
      ${path(stars, "#fff6d7", 0.85)}
      ${group("translate(-25 84)", cloud)}
      ${group("translate(305 113) scale(.87 .76)", cloud)}
      ${group("translate(151 112) scale(.52 .48)", cloud)}
      ${line("M112 93q10 -3 15 5q3 -11 13 -12M145 68q6 -2 10 4q2 -8 10 -8", "var(--ridge)", 2.4)}
      ${path("M0 108Q69 115 98 166L168 133L253 185L318 148L339 161L401 119L500 161V220H0Z", "var(--ridge)", 0.55)}
      ${path(city, "var(--city)")}
      ${path(windows, "#ffefac", 0.73)}
      ${path("M0 202Q84 188 198 200Q307 209 500 193V228H0Z", "var(--shore)")}
      ${path("M0 211H500V560H0Z", "var(--sea)")}
      ${line(ripples, "var(--glint)", 2.4, 0.5)}
      ${path("M0 262Q103 300 151 423H327Q392 291 500 279V560H0Z", "var(--shore)")}
      ${group("translate(12 293) scale(1.25)", leaves)}
      ${group("translate(74 341) rotate(12)", leaves)}
      ${group("translate(488 300) scale(-1.3 1.3)", leaves)}
      ${group("translate(426 338) scale(-.8 .8)", leaves)}
    </svg>
    <span class="haze"></span>
    <svg class="paper-plane" viewBox="0 0 64 51">
      ${path("M2 12L62 2L36 48L25 28L10 38L14 21Z", "#ffbe50")}
      ${path("M2 12L62 2L14 21ZM19 24L62 2L36 48Z", "#fff6cc")}
      ${path("M19 24L10 38L25 28Z", "#b75737")}
    </svg>
    <span class="lights">${[
      [9, 30],
      [31, 17],
      [74, 29],
      [89, 42],
      [65, 54],
      [22, 52],
      [15, 64],
    ]
      .map(
        ([x, y], i) =>
          `<i style="left:${x}%;top:${y}%;animation-delay:-${i * 1.37}s"></i>`,
      )
      .join("")}</span>
    <span class="pool"></span>
  </span>`;
}
// The painted sky and altar stay still. Only the light and near objects move.
export function landscape(blue) {
  if (idMode) return bay(blue);
  const lights = blue
    ? [
        [14, 47],
        [78, 35],
        [87, 59],
        [24, 24],
        [68, 18],
        [33, 57],
        [19, 68],
      ]
    : [
        [8.4, 45],
        [3.8, 51],
        [14.9, 53],
        [12.3, 58],
        [92, 43],
        [87.8, 50],
        [82.6, 55],
        [96, 58],
      ];
  const talisman = `<svg class="votive" viewBox="0 0 24 158">
    <path d="M12 0V82" stroke="#8b251b" stroke-width="1.5"/>
    <path d="M12 50l8 10-8 10-8-10zM7 60h10m-5-6v12" stroke="#fd9d53" fill="#6f1c11"/>
    <path d="M2 78h20v68l-10 5-10-5z" fill="#cd8a43" stroke="#702922"/>
    <path d="M5 82h14v58H5zM12 85l5 6-5 6-5-6zM12 97v36m-4-32h8l-8 13h8l-8 12h8" stroke="#8c2516" stroke-width="1.4" fill="none"/>
    </svg>`;
  return `<span aria-hidden="true" class="scene ${blue ? "pond" : "altar"}">
    <span class="haze"></span>
    ${blue ? '<span class="reflection"></span>' : talisman}
    <span class="lights">${lights.map(([x, y], i) => `<i style="left:${x}%;top:${y}%;animation-delay:-${i * 1.37}s"></i>`).join("")}</span>
    <span class="pool"></span>
    </span>`;
}
// The preview and the confirmed SVG share exactly the same geometry.
export function nailLength(n, rate, power, pending = 0) {
  const depth =
    1 - Math.exp(-rate * power[n.t] * (n.h + (n.total ? 0 : pending)));
  const lifted = n.total ? 1 - Math.max(0, n.left - pending) / n.total : 0;
  return 42 - 29 * depth * (1 - lifted) + 14 * lifted;
}
export const shaftPath = (len) => `M-2 0L-4 -${len}H4L2 0Z`;
// Work in local coordinates along the grain. Align the same hand-drawn edges
// with the arms and taper them to fit the narrower legs without stretching a nail.
const spots = [
  [0, 147, ""],
  [-63, 132, "rotate(90) scale(.64 .91)"],
  [63, 132, "rotate(-90) scale(-.64 .91)"],
  [-20, 207, "rotate(9) scale(-.53 1)"],
  [20, 207, "rotate(-9) scale(.53 1)"],
];
const fractionLeft = (n) => (n.left === 0 ? 0 : n.total ? n.left / n.total : 1);
const fixed = (x) => Number(x.toFixed(3));

function frayedStraw() {
  const stalks =
    "M-6 7Q-14 1 -19 -14M-3 -1L-6 -13 -4 -24M4 -1L10 -19M2 2L10 11 17 14M-4 5L-10 15M5 2Q12 0 19 -7";
  return (
    path(
      "M-9 5L-15 -12 -3 -4 0 -15 3 -3 17 -10 7 5 9 13 0 6 -9 14Z",
      "#48200b",
      0.79,
    ) +
    line(stalks, "#56250e", 3.6) +
    line(stalks, "#ffd575", 1.8) +
    path(
      "M-4 0L-14 -21 -7 -12ZM1 4L3 17 6 7ZM6 0L17 -16 12 -2ZM-6 4L-22 7 -10 9Z",
      "#fff4b4",
    )
  );
}

function binding(strength, i) {
  const drop = fixed(3 + 17 * strength);
  const y = i === 1 || i === 2 ? 28 : 23;
  const loop = `M-22 ${y}q17 ${drop} 34 0q7 -4 10 -1M11 ${y}q8 ${drop} 14 3`;
  return (
    `<g opacity="${fixed(Math.min(1, strength * 2))}" transform="scale(${i === 0 ? 1 : 0.68} 1)">` +
    line(loop, "#291510", 3.2) +
    line(loop, "#b0763e", 1.25) +
    "</g>"
  );
}

function cracks(strength) {
  const split =
    "M-6 -25L-11 -12 -6 -8 -9 -4 0 0 -5 9 -4 12 -10 17M0 0L8 -6 14 -5 20 -15M0 0L7 4 8 10 16 14";
  const width = fixed(1.2 + strength * 1.6);
  return (
    group("translate(1.3 1)", line(split, "#ffe49e", width)) +
    line(split, "#331408", width) +
    path(
      "M-11 -13L-2 -6 -6 -7 -3 -1 -8 -2 -9 -5 -6 -8ZM3 2L12 8 15 5 17 13 8 10ZM-1 1L-3 9 -8 14 -5 8Z",
      "#5c2311",
    ) +
    path("M3 2L12 8 15 5 13 12ZM-10 -13L-2 -6 -5 -7Z", "#f5b767") +
    line(
      "M-9 -5L-16 -3 -20 -7M8 -6L11 -17 9 -21M-5 9L-13 8 -16 13M12 -5L18 0 22 -1",
      "#431709",
      fixed(0.6 + strength),
    )
  );
}

function dent(strength, id) {
  const heat = fixed(Math.max(0, strength * 1.3 - 0.3));
  return (
    path(
      "M-15 -4L-8 -13 5 -14 14 -8 16 4 9 12 -3 15 -13 9Z",
      `url(#${id}-dent)`,
    ) +
    line(
      "M-12 -7L-19 -15M-8 -9L-12 -22M-6 10L-14 15M8 6L21 0M2 -11L8 -19",
      "#b9dcf8",
      1.2,
      0.84,
    ) +
    path("M-12 -4L-7 -11 1 -10 9 -12 12 -2 10 7 0 11 -8 8Z", "#0f111b") +
    `<g opacity="${heat}">` +
    circle(0, 0, 20, `url(#${id}-heat)`) +
    line(
      "M-12 -5L-7 -11 0 -10M12 0L9 7 1 11 -5 9M-4 -9L-6 -19M-9 6L-18 12",
      "#ff7824",
      2.6,
    ) +
    line("M-10 -8L-7 -11 -5 -11M9 7L3 10M-9 6L-14 9", "#fff6b4", 1.4) +
    "</g>"
  );
}

function wear(n, i, material, id) {
  if (!n.h || n.left === 0) return "";
  const [x, y, axis] = spots[i];
  // A logarithmic curve keeps the first strike readable. Scale after taking
  // the logarithm so even a deep mark disappears steadily during extraction.
  const left = fractionLeft(n);
  const strength = fixed(Math.min(1, Math.log1p(n.h) / Math.log(501)) * left);
  const size = fixed(0.34 + strength * 0.66);
  const marks =
    material === 0
      ? frayedStraw()
      : material === 1
        ? cracks(strength)
        : dent(strength, id);
  return `<g class="wear" opacity="${fixed(left)}" transform="translate(${x} ${y}) ${axis}">${group(`scale(${size})`, marks)}${material === 0 ? binding(strength, i) : ""}</g>`;
}

// Leave the carved edges, eyes and bow clear even after many thousands of hits.
function soot(m, stage, head) {
  if (stage < 3) return "";
  const rnd = random(head ? 77 : 83);
  const color = m === 2 ? "#261544" : "#181014";
  return many(Math.min(20, (stage - 2) * 4), () =>
    circle(
      fixed(rnd() * 36 - 18),
      fixed(head ? 16 + rnd() * 14 : 132 + rnd() * 26),
      fixed(2 + rnd() * 5),
      color,
      0.5,
    ),
  );
}

// Only embed an explicit, already cropped canvas export. Never read portraits
// from a doll's saved data or use a URL that would load a remote picture.
function portraitFrame(m, id, photo, hits, happy) {
  if (
    typeof photo !== "string" ||
    photo.length > 524288 ||
    !/^data:image\/(?:jpeg;base64,\/9j\/|png;base64,iVBORw0KGgo)[a-zA-Z0-9+/]+={0,2}$/.test(
      photo,
    )
  )
    return "";
  const shape = [
    "M0 50Q18 49 21 64Q24 77 15 87Q1 99 -14 88Q-23 81 -21 64Q-18 50 0 50Z",
    "M-13 51L12 50L21 59V79L14 87L0 93L-14 87L-21 79V59Z",
    "M-15 50H15L21 56V81L10 91H-10L-21 81V56Z",
  ][m];
  const [dark, light, edge] = [
    ["#56311a", "#ffdda0", "#cd8b46"],
    ["#53260f", "#ffc879", "#9f4c21"],
    ["#131b2c", "#dcefff", "#506887"],
  ][m];
  const trim =
    m === 0
      ? `<path d="${shape}" fill="none" stroke="#844724" stroke-width="1.6" stroke-dasharray="3 2"/>`
      : m === 1
        ? line("M-16 50L-22 57V68M21 74V81L14 88L3 93", "#ffe4aa", 1.3)
        : [-1, 1]
            .map((side) =>
              group(
                `scale(${side} 1)`,
                circle(19, 55, 2.4, dark) +
                  circle(19, 54.5, 1.8, "#ffc875") +
                  circle(19, 82, 2.4, dark) +
                  circle(19, 81.5, 1.8, "#ffc875"),
              ),
            )
            .join("");
  const [mood, badge] = portraitMood(hits, happy);
  return `<g class="portrait" data-mood="${mood}" style="transform-origin:0px 98px;transform-box:view-box;transform:rotate(var(--head-angle, 0deg))">
    <defs>
      <clipPath id="${id}-patch"><path d="${shape}"/></clipPath>
      <linearGradient id="${id}-rim" x2=".25" y2="1">
        <stop stop-color="${light}"/><stop offset=".44" stop-color="${edge}"/>
        <stop offset=".72" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/>
      </linearGradient>
    </defs>
    <g class="portrait-frame" stroke-linejoin="round">
      <path d="${shape}" transform="translate(0 1)" fill="${dark}" stroke="${dark}" stroke-width="7"/>
      <image class="portrait-photo" href="${photo}" x="-22" y="49" width="44" height="44" clip-path="url(#${id}-patch)"/>
      <path d="${shape}" fill="url(#${id}-rim)" fill-opacity=".09" stroke="${dark}" stroke-width="4.8"/>
      <path d="${shape}" fill="none" stroke="url(#${id}-rim)" stroke-width="3.3"/>
      ${trim}
    </g>
    <g class="portrait-reaction" stroke="#321d25" stroke-width="2" stroke-linejoin="round">${badge}</g>
  </g>`;
}

function portraitMood(hits, happy) {
  const gleam = "M0 -10Q1 -1 7 0Q1 1 0 10Q-1 1 -7 0Q-1 -1 0 -10Z";
  if (happy)
    return [
      "joy",
      path(
        "M31 58Q14 49 21 42Q25 38 30 43Q34 34 40 40Q46 46 31 58Z",
        "#ff657e",
      ) + group("translate(-30 54)", path(gleam, "#faffd2")),
    ];
  if (hits >= 1000)
    return [
      "spirit",
      path(
        "M26 60Q42 53 36 46Q29 34 39 29Q49 25 52 34Q56 44 46 53Q39 60 26 60Z",
        "#fff9da",
      ) + line("M40 36V39M46 35V38", "#342737", 2.6),
    ];
  if (hits >= 500)
    return [
      "stars",
      [-1, 1]
        .map((side) =>
          group(
            `translate(${side * 34} ${side < 0 ? 53 : 42}) rotate(${side * 12})`,
            path(
              "M0 -12L3 -4L12 -3L5 3L7 11L0 6L-7 11L-5 3L-12 -3L-3 -4Z",
              "#ffcc43",
            ),
          ),
        )
        .join(""),
    ];
  if (hits >= 100)
    return [
      "pout",
      path(
        "M27 38Q29 46 20 47L21 51Q30 49 31 58L35 57Q32 49 41 48L40 44Q31 47 31 37Z",
        "#ff6450",
      ),
    ];
  if (hits >= 50)
    return [
      "sweat",
      path("M29 38Q24 47 26 54Q31 63 37 56Q42 50 29 38Z", "#83efff") +
        line("M30 49V53", "#fff", 2),
    ];
  if (hits >= 10)
    return [
      "surprise",
      path("M28 52L29 36L36 38L31 53Z", "#ffe68f") +
        circle(29, 58, 2.9, "#fff4db"),
    ];
  return ["ready", ""];
}

// Public topic IDs are stable. Draw the inconvenience as a picture instead of
// displaying a player's private note or accepting arbitrary SVG from a tag.
const topics = [
  "M-12 6V0L-8 -8H8L12 0V6ZM-9 6V10M9 6V10M-12 0H12M-8 3H-6M6 3H8", // traffic
  "M-10 9V6M-3 9V0M4 9V-5M11 9V-11", // signal
  "M-12 -4Q0 -15 12 -4M-8 2Q0 -6 8 2M-3 7Q0 4 3 7M0 11V11", // Wi-Fi
  "M0 -11A11 11 0 1 1 0 11A11 11 0 1 1 0 -11M0 -6V0L6 3", // deadline
  "M0 -8A9 9 0 1 1 0 10A9 9 0 1 1 0 -8M0 -3V1H4M-12 -7L-8 -11M12 -7L8 -11M-8 11L-6 8M8 11L6 8", // alarm
  "M-12 0Q-11 -10 0 -10Q11 -10 12 0Q6 -3 0 0Q-6 -3 -12 0ZM0 0V8Q-4 13 -6 8", // rain
  "M-5 1A6 6 0 1 1 -5 -11A6 6 0 1 1 -5 1M0 0L10 10M4 4L7 1M8 8L11 5", // key
  "M-11 -6L0 -11L11 -6V6L0 11L-11 6ZM-11 -6L0 0L11 -6M0 0V11M-6 -8L5 -3", // parcel
  "M-12 -7H9V7H-12ZM12 -2V2M-8 -3V3", // battery
  "M-12 -8H12V-2Q7 0 12 3V8H-12V3Q-7 0 -12 -2ZM-3 4V-4H3L-3 4", // queue ticket
  "M-12 0H12Q9 9 0 9Q-9 9 -12 0ZM-6 -5Q-8 -8 -5 -11M0 -5Q-2 -8 1 -11M6 -5Q4 -8 7 -11", // meal
  "M-12 -8H12V8H-12ZM-12 -7L0 2L12 -7", // message
  "M-9 -1H9V11H-9ZM-6 -1V-5A6 6 0 0 1 6 -5V-1M0 4V7", // password
  "M-8 -11H8V10H-8ZM-3 -5H3M-3 0H3M-3 5H1", // tasks
  "M-9 -10H9V8H-9ZM-9 -6H9M-9 1H9M-6 11V8M6 11V8M-6 4H-5M6 4H5", // bus
  "M-11 7V-6L-5 -3L-1 -7L6 -1Q12 -1 12 7ZM-11 3H12M-1 -1L1 -4", // shoe
  "M-11 11L-9 4L6 -11L11 -6L-4 9ZM-8 4L-4 8M3 -8L8 -3", // pen
  "M-9 -5H9L6 11H-6ZM-11 -5H11M0 -5L3 -11H9M-7 1H7", // drink
  "M-12 -9H-3L0 -6H12V9H-12ZM-12 -2H12", // file
  "M-12 -9H12V6H-12ZM0 6V10M-6 10H6M0 -5V-2M0 2V2", // screen
];
const sparkle = "M0 -10Q1 -1 8 0Q1 1 0 10Q-1 1 -8 0Q-1 -1 0 -10Z";
function topicBubble(topic, blue, purified) {
  const tag = Number.isInteger(topic) && topics[topic] ? topic : blue ? 5 : 0;
  return `<g class="topic" data-topic="${tag}" transform="translate(-69 52) rotate(-8)" stroke="#1f2049" stroke-linejoin="round">
      <path d="M14 16A22 22 0 1 1 21 7L30 20Z" fill="${blue ? "#9cf8e6" : "#ffcf68"}" stroke-width="2.5"/>
      ${circle(0, 0, 17, "#fffbec")}
      ${line(purified ? "M-9 0L-2 7L10 -7" : topics[tag], "#26234c", 2.8)}
    </g>`;
}

function buttonFace(hits, happy, stage) {
  const grin = happy || stage >= 2;
  const eyes = [-1, 1]
    .map((side) => {
      const closed =
        happy || (side < 0 && ((hits >= 10 && hits < 50) || stage >= 2));
      const eye = closed
        ? line("M-6 1Q0 -8 6 1", "#fff1be", 6) +
          line("M-6 1Q0 -8 6 1", "#201935", 3.6)
        : circle(0, 0, 7, "#fff2ca") +
          circle(0, 0, 5.7, "#191532") +
          (hits >= 500 && stage < 2
            ? group("scale(.52)", path(sparkle, "#ffdb5c"))
            : circle(-1.5, -1.8, 2.1, "#fff") + circle(2, 2, 1, "#9deff9"));
      return group(
        `translate(${side * 13} 67)`,
        eye + `<ellipse cy="9" rx="4.8" ry="2.6" fill="#ff7a78"/>`,
      );
    })
    .join("");
  const mouth = grin
    ? "M-7 77Q0 80 7 77Q0 93 -7 77Z"
    : hits >= 100
      ? "M-3 80a3 4 0 1 0 6 0a3 4 0 1 0 -6 0"
      : "M-5 77q5 8 10 0";
  return `<g class="expression" style="transform-origin:0px 98px;transform-box:view-box;transform:rotate(var(--head-angle, 0deg))">
    ${stage >= 2 ? '<path class="ink-mask" fill="#19162e" stroke="#8b80ed" d="M3 60Q5 54 13 57Q22 54 21 70L19 82Q16 87 15 81Q14 74 6 72Q0 69 3 60Z"/>' : ""}
    ${eyes}
    ${line(mouth, "#fff1be", 4.5)}
    <path d="${mouth}" fill="${grin || hits >= 100 ? "#451e3c" : "none"}" stroke="#241632" stroke-width="2.7" stroke-linecap="round"/>
    ${grin ? line("M-2 81Q0 80 2 81", "#ff9897", 2) : ""}
    ${hits >= 50 && hits < 100 ? path("M26 46Q15 61 26 62Q37 61 26 46", "#8bf1ff") : ""}
    ${soot(2, stage, true)}
    ${hairClips}
  </g>`;
}

function orbit(purified) {
  return `<g class="${purified ? "purified" : "ink"}">${many(8, (i) => {
    const x = [-56, 42, -81, 93, -88, 68, 38, 59][i];
    const y = [185, 194, 208, 234, 72, 66, 35, 140][i];
    const size = i % 2 ? 0.68 : 1;
    return group(
      `translate(${x} ${y}) scale(${size})`,
      purified
        ? path(sparkle, i % 2 ? "#fff5b9" : "#b7fff3")
        : circle(0, 0, 7, "#9287ee") +
            circle(0, 0, 6, "#141631") +
            circle(-2, -3, 1.5, "#b4bdff"),
    );
  })}</g>`;
}

// All three trial decorations fit together. CSS tracks the server's list of
// active rentals, even if the user returns one with the same doll mounted.
const hairClips = `<g fill="none" stroke="#302247" stroke-width="1.7" stroke-linejoin="round">
  <g class="ember" display="none" transform="translate(-28 27) rotate(-21)">
    <path fill="#ff9d3b" d="M0 -18Q18 0 9 8Q0 15 -8 8Q-13 3 -8 -8L-4 -2Q1 -8 0 -18Z"/>
    ${path("M0 8Q-6 7 0 -3Q6 6 0 8", "#fff29d")}
  </g>
  <g class="mint" display="none" transform="translate(22 34)">
    <path fill="#6ff1c1" d="M0 0Q-16 0 -15 -13Q-3 -14 0 0Q3 -20 18 -21Q20 -6 0 0L0 6Z"/>
    ${line("M1 0L10 -12M-1 0L-8 -8", "#14987f", 1.5)}
  </g>
</g>`;
const brooch = `<g stroke="#302247" stroke-width="1.7" class="violet" display="none" transform="translate(0 106)">
    ${circle(0, 0, 11, "#e4bdff")}
    ${circle(0, 0, 8, "#8650bb")}
    ${group("scale(.8)", path(sparkle, "#fff2bf"))}
  </g>`;

export function doll(
  d,
  blue,
  key,
  rate,
  power = [1, 2, 1],
  portrait = null,
  turnHits,
) {
  const m = d.m,
    purified = blue && d.n.length > 0 && d.n.every((n) => n.left === 0),
    happy = purified || d.n.some((n) => n.t === 2 && n.h && n.left !== 0);
  const hits = d.n.reduce((a, n) => a + n.h * fractionLeft(n), 0),
    stage = Math.floor(hits / 1000);
  const drip = (x, y, l) =>
    group(
      `translate(${x} ${y})`,
      path(`M-6 0Q-1 8 -2 ${l}q3 8 5 0L4 0Z`, "#120d18") +
        circle(0, l, 3, "#080912"),
    );
  const ink = m === 2 ? (happy ? "#d6fffa" : "#ffc089") : "#211320";
  const eyes = happy
    ? "M-32 0q9 -15 18 0M14 0q9 -15 18 0"
    : stage >= 2
      ? "M-32 -6l17 6M32 -6L15 0"
      : hits >= 500
        ? "M-30 -9L-17 2M-17 -9L-30 2M17 -9L30 2M30 -9L17 2"
        : "M-30 -1L-16 -2M16 -2L30 -1";
  const mouth = happy
    ? "M-13 14q13 18 26 0"
    : stage >= 2
      ? "M-18 13Q0 31 22 7"
      : hits >= 500
        ? "M-16 17l8 -6 8 6 8 -6 8 6"
        : "M-7 14H7";
  const face = idMode
    ? topicBubble(d.tags?.[0], blue, purified) +
      buttonFace(hits, happy || (blue && d.n.every((n) => !n.total)), stage) +
      brooch
    : happy || hits >= 100
      ? `<g class="expression" style="transform-origin:0px 98px;transform-box:view-box;transform:rotate(var(--head-angle, 0deg))">` +
        soot(m, stage, true) +
        group(
          "translate(0 67) scale(.69)",
          line(eyes, ink, 6) +
            line(mouth, ink, 5) +
            (stage >= 2 ? drip(-23, 0, 34) + drip(23, 0, 26) : ""),
        ) +
        "</g>"
      : "";
  const side = blue ? "blue" : "red";
  const id = key + side;
  return (
    `<svg class="figure" viewBox="-159 -10 318 318" aria-hidden="true">
      <defs>
        <clipPath id="${id}-head">
          <path d="M-55 -10H55V69Q25 72 19 98H-19Q-23 73 -55 68Z"/>
        </clipPath>
        <clipPath id="${id}-torso">
          <path d="M-159 -10H-55V68Q-23 73 -19 93H19Q25 72 55 69V-10H159V308H-159Z"/>
        </clipPath>
        ${
          m === 2
            ? `<linearGradient id="${id}-dent" x2=".4" y2="1">
          <stop stop-color="#06070e"/><stop offset=".45" stop-color="#475164"/>
          <stop offset=".75" stop-color="#f1f6ff"/><stop offset="1" stop-color="#6684a5"/>
        </linearGradient>
        <radialGradient id="${id}-heat">
          <stop stop-color="#6a1410"/><stop offset=".54" stop-color="#f8460c" stop-opacity=".9"/>
          <stop offset="1" stop-color="#ff5300" stop-opacity="0"/>
        </radialGradient>`
            : ""
        }
        <linearGradient id="${id}-mint">
          <stop stop-color="#22697a"/><stop offset=".25" stop-color="#efffff"/>
          <stop offset=".5" stop-color="#c9fffe"/><stop offset="1" stop-color="#16878e"/>
        </linearGradient>
        <linearGradient id="${key}-shaft-${+blue}">
          <stop stop-color="#181a21"/><stop offset=".27" stop-color="#adbcc8"/>
          <stop offset=".44" stop-color="#fff"/><stop offset=".6" stop-color="#728293"/>
          <stop offset="1" stop-color="#1e2331"/>
        </linearGradient>
      </defs>
      <image id="${id}-body" href="/${side}${m}.webp?v=2.2" x="-159" y="-10" width="318" height="318"/>
      ${["left", "right"].map((dir) => `<image class="cord ${dir}" href="/cord-${side}-${dir}.webp" x="-159" y="-10" width="318" height="318"/>`).join("")}
      <g class="details">` +
    soot(m, stage, false) +
    (stage ? drip(-12, 145, 40) + drip(12, 147, 47) : "") +
    d.n.map((n, i) => wear(n, i, m, id)).join("") +
    (idMode
      ? purified || stage
        ? orbit(purified)
        : ""
      : purified
        ? `<g class="purified">
      <ellipse cx="-19" cy="74" rx="6" ry="3" fill="#fa7682" opacity=".8"/>
      <ellipse cx="19" cy="74" rx="6" ry="3" fill="#fa7682" opacity=".8"/>
      ${many(7, (i) => group("translate(0 119) rotate(" + (i - 3) * 21 + ")", path("M0 0 Q-10 -14 0 -28 Q10 -14 0 0", "#eaffff", 0.84)))}
      ${circle(0, 116, 5, "#ffe6a2")}
    </g>`
        : "") +
    ((!idMode && portraitFrame(m, id, portrait, turnHits ?? hits, happy)) ||
      face) +
    d.n
      .map((n, i) => {
        if (n.left === 0) return "";
        const len = nailLength(n, rate, power);
        const metal = n.t === 2 ? id + "-mint" : key + "-shaft-" + Number(blue);
        return group(
          `translate(${spots[i][0]} ${spots[i][1]}) rotate(${i % 2 ? -42 : 42})`,
          `<ellipse rx="6" ry="4" fill="#150b0a" opacity=".65"/>
          <path data-shaft="${i}" d="${shaftPath(len)}" fill="url(#${metal})" stroke="#1b1920" stroke-width=".75"/>
          <g data-head="${i}" transform="translate(0 -${len})">
            ${n.t === 2 ? '<circle cy="-5" r="16" fill="#98fff8" opacity=".35"/>' : ""}
            <ellipse rx="11" ry="5" fill="#1a1921"/>
            <rect x="-11" y="-5" width="22" height="6" fill="url(#${metal})"/>
            <ellipse cy="-5" rx="11" ry="5" fill="${["#abbac7", "#5e718b", "#43e6de"][n.t]}" stroke="#272636"/>
            ${n.t === 2 ? '<path d="M0 -10 4 -5 0 0 -4 -5Z" fill="white" stroke="#0b8b8f"/>' : ""}
            <path d="M-9 -6Q-5 -10 6 -8" stroke="white" fill="none" stroke-width="1.6"/>
          </g>`,
        );
      })
      .join("") +
    "</g></svg>"
  );
}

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
// The painted sky and altar stay still. Only the light and near objects move.
export function landscape(blue) {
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
export function doll(d, blue, key, rate, power = [1, 2, 1]) {
  const m = d.m,
    rnd = random(77),
    purified = blue && d.n.length > 0 && d.n.every((n) => n.left === 0),
    happy = purified || d.n.some((n) => n.t === 2 && n.h && n.left !== 0);
  const hits = d.n.reduce(
      (a, n) => a + n.h * (n.total ? n.left / n.total : 1),
      0,
    ),
    stage = Math.floor(hits / 1000);
  const drip = (x, y, l) =>
    group(
      `translate(${x} ${y})`,
      path(`M-6 0Q-1 8 -2 ${l}q3 8 5 0L4 0Z`, "#120d18") +
        circle(0, l, 3, "#080912"),
    );
  const ink = m === 2 ? (happy ? "#d6fffa" : "#ffc089") : "#211320";
  const face =
    happy || stage >= 2
      ? group(
          "translate(0 67) scale(.69)",
          line(
            happy
              ? "M-32 0q9 -15 18 0M14 0q9 -15 18 0"
              : "M-32 -6l17 6M32 -6L15 0",
            ink,
            6,
          ) +
            line(
              happy ? "M-13 14q13 18 26 0" : "M-18 13Q0 31 22 7",
              ink,
              5,
            ) +
            (stage >= 2 ? drip(-23, 0, 34) + drip(23, 0, 26) : ""),
        )
      : "";
  const side = blue ? "blue" : "red";
  const id = key + side;
  const spots = [
    [0, 147],
    [-63, 132],
    [63, 132],
    [-20, 207],
    [20, 207],
  ];
  return (
    `<svg class="figure" viewBox="-159 -10 318 318" aria-hidden="true">
      <defs>
        <clipPath id="${id}-head">
          <path d="M-55 -10H55V69Q25 72 19 98H-19Q-23 73 -55 68Z"/>
        </clipPath>
        <clipPath id="${id}-torso">
          <path d="M-159 -10H-55V68Q-23 73 -19 93H19Q25 72 55 69V-10H159V308H-159Z"/>
        </clipPath>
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
    (stage ? drip(-8, 145, 40) + drip(5, 148, 49) : "") +
    (purified
      ? `<g class="purified">
      <ellipse cx="-19" cy="74" rx="6" ry="3" fill="#fa7682" opacity=".8"/>
      <ellipse cx="19" cy="74" rx="6" ry="3" fill="#fa7682" opacity=".8"/>
      ${many(7, (i) => group("translate(0 119) rotate(" + (i - 3) * 21 + ")", path("M0 0 Q-10 -14 0 -28 Q10 -14 0 0", "#eaffff", 0.84)))}
      ${circle(0, 116, 5, "#ffe6a2")}
    </g>`
      : "") +
    face +
    many(Math.min(100, Math.max(0, stage - 2) * 9), () =>
      circle(
        rnd() * 53 - 26,
        16 + rnd() * 148,
        rnd() * 12,
        m === 2 ? "#261544" : "#181014",
        0.48,
      ),
    ) +
    d.n
      .map((n, i) => {
        if (n.left === 0) return "";
        const len = nailLength(n, rate, power);
        const metal = n.t === 2 ? id + "-mint" : key + "-shaft-" + Number(blue);
        return group(
          `translate(${spots[i].join(" ")}) rotate(${i % 2 ? -42 : 42})`,
          `${
            n.h
              ? `<ellipse rx="${7 + Math.min(4, Math.log1p(n.h))}" ry="6" fill="#180c07" opacity=".48"/>
            ${m === 1 ? '<path d="M0 0l13 5-1 4 11 5M0 0l-9 -7 -6 2 -6 -6" stroke="#321714" stroke-width="1.6" fill="none"/>' : ""}`
              : ""
          }
          <ellipse rx="6" ry="4" fill="#150b0a" opacity=".65"/>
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

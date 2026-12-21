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
function gradient(id, colors, radial = false) {
  const tag = radial ? "radialGradient" : "linearGradient";
  return `<${tag} id="${id}" ${radial ? "" : 'x2="0" y2="1"'}>${many(colors.length, (i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${colors[i]}"/>`)}</${tag}>`;
}
export function landscape(blue, key) {
  const rnd = random(65 + blue),
    ink = blue ? "#081e34" : "#240e1a",
    sun = blue ? "#e3ffff" : "#ffe4a2",
    a = blue ? "#9afaff" : "#ffb140";
  const sky = blue
    ? ["#0e2443", "#337f9f", "#9be7df", "#338098", "#143153", ink]
    : ["#361022", "#b2342d", "#ff9860", "#ac3327", "#531722", ink];
  function tree(x, y, s) {
    return group(
      `translate(${x} ${y}) scale(${s})`,
      line("M0 0L-3 -160", ink, 5) +
        many(24, (i) => {
          const w = (i + 2) * (1 + rnd()),
            h = -162 + i * 6;
          return path(
            `M0 ${h - 10}l${w} 18 -9 -2 4 6 -${w} -9 -${w} 8 9 -8 -12 4Z`,
            ink,
          );
        }),
    );
  }
  function ridge(y, c) {
    return path(
      "M-10 600 " +
        many(
          110,
          (i) =>
            `L${i * 5 - 10} ${y + Math.sin(i * 0.16) * 18 + Math.sin(i * 0.37) * 6 + rnd() * 12 - Math.abs(50 - i) * 1.6}`,
        ) +
        "V600Z",
      c,
      0.72,
    );
  }
  function branch(x, y, s) {
    return group(
      `translate(${x} ${y}) scale(${s} 1)`,
      line(
        "M-10 15Q55 53 111 12L169 -15M48 32Q77 38 127 77M82 45L149 44",
        ink,
        5,
      ) +
        many(85, (i) => {
          const x = rnd() * 158,
            y = (i % 2 ? 38 - x * 0.25 : x * 0.46) + (rnd() - 0.5) * 34;
          return group(
            `translate(${x} ${y}) rotate(${rnd() * 160})`,
            path(
              "M0 0Q7 -8 17 0Q8 6 0 0",
              i % 4 ? ink : blue ? "#317487" : "#94272b",
            ),
          );
        }),
    );
  }
  function lamp(x, y, s) {
    return group(
      `translate(${x} ${y}) scale(${s})`,
      line("M0 -220V55", ink, 2) +
        circle(0, 0, 42, "url(#" + key + "light)", 0.5) +
        `<rect x="-16" y="-22" rx="12" width="32" height="44" fill="${a}"/>` +
        many(7, (i) =>
          line("M-15 " + (i * 5 - 15) + "q15 4 30 0", ink, 1, 0.4),
        ) +
        line("M-10 -22h20M-10 22h20M0 44v14", ink, 6),
    );
  }
  return (
    `<svg class="scene" viewBox="0 0 500 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>${gradient(key, sky)}${gradient(key + "light", [sun, a, blue ? "#49baff00" : "#ff4c0000"], true)}${gradient(key + "shade", [ink + "00", ink + "df", ink])}</defs>
 <rect width="500" height="560" fill="url(#${key})"/>` +
    circle(250, 178, 215, "url(#" + key + "light)", 0.73) +
    circle(250, 178, 115, sun, 0.96) +
    many(
      3,
      (i) =>
        `<circle cx="250" cy="178" r="${123 + i * 15}" fill="none" stroke="${sun}" stroke-opacity=".55" stroke-dasharray="${i === 1 ? "1 6" : "none"}"/>`,
    ) +
    many(36, (i) =>
      group(`rotate(${10 * i} 250 178)`, path("M250 19l2 6 -2 5 -2 -5Z", sun)),
    ) +
    many(50, (i) =>
      group(
        `translate(${rnd() * 500} ${120 + rnd() * 160})`,
        path("M-100 0q80 -6 137 -2l60 2Z", sun, 0.25),
      ),
    ) +
    ridge(267, sky[3]) +
    ridge(305, sky[4]) +
    many(45, (i) => tree(rnd() * 500, 358, 0.15 + rnd() * 0.34)) +
    (blue
      ? many(48, (i) =>
          line(
            `M${rnd() * 500} ${315 + rnd() * 70}h${rnd() * 80}`,
            sun,
            1,
            0.4,
          ),
        )
      : group(
          "translate(70 266) rotate(-5)",
          line("M-28 68V-46M28 68V-46M-48 -26H48", ink, 8) +
            path("M-64 -57Q0 -41 64 -57L56 -44Q0 -32 -56 -44Z", ink),
        )) +
    tree(-4, 355, 1.5) +
    tree(496, 340, 1.3) +
    branch(0, 0, 1) +
    branch(500, 0, -1) +
    (blue
      ? ""
      : lamp(44, 117, 0.9) + lamp(87, 92, 0.53) + lamp(456, 155, 0.85)) +
    many(65, (i) =>
      group(
        `translate(${rnd() * 500} ${rnd() * 370}) rotate(${rnd() * 360}) scale(${0.2 + rnd()})`,
        i % 4
          ? circle(0, 0, 1.6, sun)
          : path("M-7 0Q0 -6 7 0Q0 5 -7 0", blue ? "#dcffff" : "#ff6433"),
      ),
    ) +
    many(2, (k) =>
      group(
        k ? "translate(500 0) scale(-1 1)" : "",
        many(22, (i) =>
          group(
            `translate(${rnd() * 125} ${360 + rnd() * 92}) rotate(${rnd() * 90 - 65})`,
            path("M0 0Q-14 -56 0 -105Q8 -52 0 0", ink, 0.85),
          ),
        ) +
          (blue
            ? group(
                "translate(61 317)",
                circle(0, 0, 60, "url(#" + key + "light)", 0.6) +
                  many(7, (i) =>
                    group(
                      "rotate(" + (i - 3) * 25 + ")",
                      path(
                        "M0 0Q-19 -22 0 -49Q19 -22 0 0",
                        i % 2 ? "#96e6eb" : "#ebffff",
                        0.9,
                      ),
                    ),
                  ),
              )
            : ""),
      ),
    ) +
    `<rect y="274" width="500" height="286" fill="url(#${key}shade)"/></svg>`
  );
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
  const face =
    happy || stage >= 2
      ? group(
          "translate(0 67) scale(.69)",
          line(
            happy
              ? "M-32 0q9 -15 18 0M14 0q9 -15 18 0"
              : "M-32 -6l17 6M32 -6L15 0",
            "#211320",
            6,
          ) +
            line(
              happy ? "M-13 14q13 18 26 0" : "M-18 13Q0 31 22 7",
              "#211320",
              5,
            ) +
            (stage >= 2 ? drip(-23, 0, 34) + drip(23, 0, 26) : ""),
        )
      : "";
  const spots = [
    [0, 147],
    [-63, 132],
    [63, 132],
    [-20, 207],
    [20, 207],
  ];
  return (
    `<svg class="figure" viewBox="-159 -10 318 318" aria-hidden="true">
      <image href="/${blue ? "blue" : "red"}${m}.png" x="-159" y="-10" width="318" height="318"/>
      <defs>
        <linearGradient id="${key}-shaft-${+blue}">
          <stop stop-color="#181a21"/><stop offset=".27" stop-color="#adbcc8"/>
          <stop offset=".44" stop-color="#fff"/><stop offset=".6" stop-color="#728293"/>
          <stop offset="1" stop-color="#1e2331"/>
        </linearGradient>
      </defs>` +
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
        return group(
          `translate(${spots[i].join(" ")}) rotate(${i % 2 ? -42 : 42})`,
          `<ellipse rx="6" ry="4" fill="#150b0a" opacity=".65"/>
          <path data-shaft="${i}" d="${shaftPath(len)}" fill="url(#${key}-shaft-${+blue})" stroke="#1b1920" stroke-width=".75"/>
          <g data-head="${i}" transform="translate(0 -${len})">
            <ellipse rx="11" ry="5" fill="#1a1921"/>
            <rect x="-11" y="-5" width="22" height="6" fill="url(#${key}-shaft-${+blue})"/>
            <ellipse cy="-5" rx="11" ry="5" fill="${["#abbac7", "#5e718b", "#43e6de"][n.t]}" stroke="#272636"/>
            <path d="M-9 -6Q-5 -10 6 -8" stroke="white" fill="none" stroke-width="1.6"/>
          </g>`,
        );
      })
      .join("") +
    "</svg>"
  );
}

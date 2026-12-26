const icons = {
  play: '<path fill="currentColor" d="M6 4v16l13-8Z"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v1a7 7 0 0014 0v-1M12 18v4M8 22h8"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.2"/>',
  sound: '<path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14"/>',
  muted: '<path d="M3 9h4l5-5v16l-5-5H3zM16 10l5 5m0-5-5 5"/>',
  star: '<path fill="#ffd450" d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>',
  pause: '<path stroke-width="5" d="M7 5v14M17 5v14"/>',
  ticket:
    '<path d="M2 5h20v4a3 3 0 000 6v4H2v-4a3 3 0 000-6zM15 5v3m0 3v2m0 3v3"/>',
  yes: '<path stroke-width="3.5" d="m3 12 6 6L21 6"/>',
  no: '<path stroke-width="3.5" d="M5 5l14 14M5 19 19 5"/>',
  replay: '<path d="M3 4v6h6M3.5 10a9 9 0 11.8 6"/>',
  next: '<path d="M3 12h18m-8-8 8 8-8 8"/>',
  logo: '<path stroke-width="3" d="M2 11v3m5-8v12M12 3v18m5-15v12m5-7v3"/>',
};
export const icon = (name) =>
  `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;

export const scene = `<svg class="scene" aria-hidden="true" viewBox="0 0 620 560" fill="none" stroke="#123d3b" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
  <defs>
    <path id="spark" d="M0-32Q4-4 23 0 4 5 0 32-5 4-23 0-5-4 0-32" fill="#fffdf0" stroke-width="4"/>
    <g id="leaf" stroke-width="4"><path d="M0 0Q-70-105-4-175Q65-76 0 0Z"/><path d="M1 10-5-137M-3-73l23-30M-3-48l-23-32M-5-110l-14-18" fill="none"/></g>
  </defs>
  <circle cx="315" cy="275" r="240" stroke="none" fill="#8ee6c3"/>
  <ellipse cx="310" cy="511" rx="208" ry="17" stroke="none" fill="#8ee6c3"/>
  <g stroke="#faffe9" stroke-dasharray="11 15" stroke-width="4"><path d="M61 332A252 252 0 0 1 501 106M564 283q-1 48-32 118"/></g>
  <g fill="#46be91">
    <use href="#leaf" transform="translate(208 473) rotate(-53) scale(1.23)"/>
    <use href="#leaf" fill="#94dc62" transform="translate(210 460) rotate(-21) scale(1.1)"/>
    <use href="#leaf" transform="translate(420 487) rotate(33) scale(1.21)"/>
    <use href="#leaf" fill="#98e377" transform="translate(446 488) rotate(64) scale(.87)"/>
  </g>
  <path d="m130 462 324 10q47-4 75-17l10 21q-59 34-122 25l-303-11Z" fill="#b67d58"/>
  <path d="m392 483 53 2m32-4 14-2m-346-2 29 2" stroke="#865d4b"/>
  <g class="bird">
    <path d="M285 388Q197 416 99 423q-42 8 5 30l52 15q-26 30 18 33 95 5 159-74" fill="#13535c"/>
    <path d="M247 422q-49 32-91 46"/>
    <rect x="365" y="138" width="85" height="122" rx="40" fill="#5e7eff"/>
    <path d="M447 256q-4 42-38 64 21 132-81 138-121 9-158-69-26-55-1-129 17-41 28-87 20-81 103-84 121-5 147 167Z" fill="#154755"/>
    <path d="M375 142q56 7 60 94l-26 73q19 127-65 137-56-4-73-81-10-46 11-93-4-125 93-130Z" fill="#fff8dc" stroke="none"/>
    <path d="M312 301Q438 407 519 292L383 246Z" fill="#f07d42"/>
    <path d="M338 108Q248 73 207 111q-57 60-41 149l-23 1Q116 148 192 84q61-50 166-29 64 11 77 83l-21 6Q391 107 338 108Z" fill="#4f65e4"/>
    <path d="M149 191Q155 53 314 64" stroke="#8fbaff" stroke-width="9"/>
    <path d="M293 165Q245 52 334 80l-17 29q74-23 50 29" fill="#154755"/>
    <ellipse cx="339" cy="209" rx="21" ry="31" fill="#123d3b"/>
    <circle cx="346" cy="200" r="8" fill="white" stroke="none"/>
    <path d="M314 168q11-13 24-11" stroke-width="6"/>
    <ellipse cx="316" cy="255" rx="23" ry="11" fill="#ff9e7c" stroke="none"/>
    <path d="M360 248Q394 145 493 163q103 18 72 151-52-31-140-14-77 18-65-52Z" fill="#ffb536"/>
    <path d="M364 267q25 21 79 8 49-7 114 13l6 19q-47-28-140-10-57 11-59-30" fill="#ff8140" stroke="none"/>
    <path d="M524 177q-41 34-27 116 38 0 68 21 21-98-41-137Z" fill="#224957"/>
    <path d="M400 211q29-34 78-29" stroke="#ffed92" stroke-width="13"/>
    <path d="M327 280q16 24 45 14"/>
    <path d="M230 307Q165 348 77 270q-24-22-25 12-1 42 41 67-49-10-27 21 26 36 91 35 48-3 77-42" fill="#217079"/>
    <path d="M92 349q35 21 64 18m-64-56q26 30 67 31" stroke="#469a9b" stroke-width="8"/>
    <g transform="rotate(-11 208 242)">
    <rect x="145" y="164" width="124" height="141" rx="56" fill="#819afc"/>
    <rect x="171" y="161" width="103" height="150" rx="45" fill="#344e7d"/>
    <rect x="132" y="161" width="107" height="146" rx="49" fill="#617dfa"/>
    <path d="M146 213q1-31 31-37" stroke="#b0cfff" stroke-width="9"/>
    <ellipse cx="185" cy="238" rx="37" ry="44" stroke-width="5" fill="#475cd6"/>
    <path d="M165 234v8m10-18v27m11-39v49m11-38v30m10-19v9" stroke="#f8fff5" stroke-width="6"/>
    </g>
    <path d="M190 301q7 101 90 59" fill="none"/>
    <rect x="260" y="342" width="52" height="32" rx="16" fill="#506cba" transform="rotate(-14 282 359)"/>
    <path d="M252 455q-3-31 25-15 17-12 24 3 19-5 20 16-3 32-20 16-13 15-27-3-22 17-22-17Zm80 5q-4-31 20-18 17-11 24 4 22-8 21 18-2 29-21 11-12 13-25-1-18 11-19-14Z" fill="#ffb536" stroke-width="5"/>
  </g>
  <use href="#spark" x="122" y="91"/>
  <use href="#spark" x="558" y="357"/>
  <use href="#spark" transform="translate(452 42) scale(.64)"/>
  <g class="chirp" stroke-width="10">
    <path d="m540 136 29-27m-56 7 7-27m42 67 33-2"/>
    <path d="M87 193v26m-20-36v49m-20-35v15" stroke="#238b75"/>
  </g>
</svg>`;

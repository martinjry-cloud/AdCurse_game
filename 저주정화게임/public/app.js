import { idMode, txt } from "./locale.js";
import { openAudio } from "./ads.js";
import { openRentals } from "./rentals.js";
import { strip, clock, sample, unlock, music } from "./rhythm.js";
import { openPortrait } from "./portrait.js";
import { setEffectsVolume } from "./sound.js";
import { strike, confirmed, nextReaction } from "./feedback.js";
import { landscape, doll, nailLength, shaftPath } from "./art.js";
const endpoint = idMode ? "/api/id" : "/api";
const locale = idMode ? "id-ID" : "ko-KR";
const switcher = idMode
  ? '<a class="market" href="/" lang="ko">한국판</a>'
  : document.documentElement.hasAttribute("data-indonesia")
    ? '<a class="market" href="/id" lang="id">Indonesia</a>'
    : "";
const brand = txt("인연록");
let audioFocus = false;
const $ = (s) => document.querySelector(s),
  main = $("main"),
  modal = $("dialog");
const icons = {
  logo: "M12 1L23 12 12 23 1 12Z M12 5C-3 12 12 21 12 12S26 12 12 19C5 19 5 5 12 5S19 19 12 19M3 12H21",
  clock: "M12 3a9 9 0 1 0 .01 0M12 7v5l4 2",
  sound: "M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14",
  mute: "M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6",
  settings:
    "M9 2h6l1 3 3 1 3 5-2 2v3l-4 5-4-1-4 1-5-5 1-4-2-3 4-4h2ZM12 8a4 4 0 1 0 .01 0",
  portrait:
    "M12 22a10 10 0 1 0 0-20 10 10 0 1 0 0 20M8.5 9v1m7-1v1M8 14q4 5 8 0",
  hammer: "M2 20l10-11 3 3L5 23ZM8 5l5-4 9 9-4 5Z",
  lotus:
    "M12 20Q4 14 12 4Q20 14 12 20ZM12 20Q2 21 1 9L7 12M12 20Q22 21 23 9L17 12",
  trophy:
    "M6 4h12v6a6 6 0 0 1-12 0zM6 6H2q0 7 5 7M18 6h4q0 7-5 7M12 16v4M8 21h8",
};
const icon = (k) =>
  `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg>`;
const esc = (t) =>
  String(t)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const btn = (a, label, c = "", disabled = false) =>
  `<button data-a="${a}" class="btn ${c}" ${disabled ? "disabled" : ""}>${label}</button>`;
const names = [txt("저주술사"), txt("정화의 사도")],
  titles = [txt("저주인형"), txt("정화의 사도")];
const uuid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) =>
    x.toString(16).padStart(8, "0"),
  ).join("");
// Private modes and full devices may deny browser storage. The game and
// audio controls must remain usable even when preferences cannot persist.
function preference(name) {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}
function savePreference(name, value) {
  try {
    localStorage.setItem(name, value);
    return true;
  } catch {
    return false;
  }
}
function volume(name, fallback) {
  const value = Number(preference(name) ?? fallback);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
}
function clearNotes(key) {
  try {
    Object.keys(localStorage)
      .filter((x) => x.startsWith(key))
      .forEach((x) => localStorage.removeItem(x));
    return true;
  } catch {
    return false;
  }
}
let s,
  r,
  page = "home",
  selected = 0,
  nail = 0,
  board = 0,
  pending = 0,
  busy = false,
  toastTimer,
  effects = volume("volume", 0.35),
  backing = volume("backing", effects ? 0.25 : 0),
  muted = preference("muted") === "true";
const effectsLevel = () => (muted ? 0 : effects);
function applyAudio() {
  savePreference("volume", effects);
  savePreference("backing", backing);
  savePreference("muted", muted);
  setEffectsVolume(effectsLevel());
  soundtrack();
  bar();
}
const current = () => (page === "blue" ? s.copy : s.dolls[selected]);
const prefix = () => "note-" + s.local + "-";
function notes(d) {
  try {
    const saved = JSON.parse(preference(prefix() + d.id));
    if (
      Array.isArray(saved) &&
      saved.length === 2 &&
      saved.every((v) => typeof v === "string")
    )
      return saved;
  } catch {}
  return ["", ""];
}
const tags = (d) => d.tags.map((x, i) => "#" + r.tags[i][x]).join(" ");
const hits = (d) => d.n.reduce((a, n) => a + n.h, 0);
const verdict = (x) =>
  x
    ? x.red === x.blue
      ? txt("균형의 날")
      : x.red > x.blue
        ? txt("저주의 날")
        : txt("정화의 날")
    : txt("아직 결산 기록이 없습니다");
function toast(t) {
  clearTimeout(toastTimer);
  $("[role=status]").textContent = t;
  toastTimer = setTimeout(() => ($("[role=status]").textContent = ""), 3000);
}
let reconnecting = false;
function waitForConnection(delay) {
  return new Promise((resolve) => {
    function resume() {
      clearTimeout(timer);
      window.removeEventListener("online", resume);
      resolve();
    }
    const timer = setTimeout(resume, delay);
    window.addEventListener("online", resume);
  });
}
async function api(op, data = {}) {
  const id = uuid();
  const body = JSON.stringify({ op, id, w: s?.w, account: s?.local, ...data });
  let res, a;
  const batch = op === "hit" || op === "pull";
  // Keep this exact request (including id, account, target and timestamps)
  // until acknowledged. A lost response can follow a committed transaction.
  for (let attempt = 0; ; attempt++) {
    try {
      const start = performance.now();
      res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (batch && res.status >= 500) throw Error();
      a = await res.json();
      if (a.now) sample(a.now, start);
      break;
    } catch {
      if (batch) {
        reconnecting = true;
        $("#grade").textContent = txt("연결 복구 중 · 이 화면을 유지해 주세요");
        await waitForConnection(Math.min(5000, 400 * 2 ** attempt));
        continue;
      }
      if (attempt || op !== "state")
        throw Error(txt("연결을 확인한 후 다시 시도해 주세요."));
    }
  }
  if (res.status === 401 && op !== "login") {
    gate();
    throw Error(txt("초대 코드로 입장해 주세요"));
  }
  if (res.status === 409) location.reload();
  if (a.error) {
    if (a.error.startsWith("새 시즌") || a.error.startsWith("Musim berganti"))
      location.reload();
    throw Error(a.error);
  }
  if (["login", "logout", "erase"].includes(op)) return;
  if (batch && reconnecting) {
    $("#grade").textContent = txt("연결 복구 · 기록 확인 완료");
  }
  if (a.compact) {
    s = { ...s, ...a };
    return;
  }
  if (s && (s.w !== a.w || s.local !== a.local)) {
    portrait = null;
    selected = 0;
    nail = 0;
    page = "home";
  }
  s = a;
  r = a.rules;
  if (idMode)
    for (const item of s.rentals.items)
      document.body.classList.toggle(
        "rental-" + item.id,
        s.rentals.active.includes(item.id),
      );
  return id;
}
function gate() {
  if (s?.privateBeta) {
    portrait = null;
    location.replace("/");
    return;
  }
  for (const item of s?.rentals?.active || [])
    document.body.classList.remove("rental-" + item);
  portrait = null;
  if (modal.open) modal.close();
  s = null;
  queued = null;
  music(false, 0);
  pending = 0;
  selected = 0;
  nail = 0;
  page = "home";
  $("#bar").innerHTML =
    '<div class="brand">' +
    icon("logo") +
    brand +
    "</div><small>" +
    (idMode ? "Uji terbatas" : "비공개 테스트") +
    "</small>" +
    switcher;
  main.innerHTML = `<section class="gate">
    <div class="gate-scene">${landscape(0)}${doll({ m: 0, n: [] }, 0, "intro", 0.045)}</div>
    <form id="entry">
      <h1>${idMode ? "Hoki vs Apes" : txt("의식의 뜰")}</h1>
      <p>${txt("인형에 못을 박거나, 누군가의 인형에서 못을 뽑아 정화해 보세요.")}</p>
      <label for="code">${txt("개인 초대 코드")}</label>
      <input id="code" required type="password" autocomplete="current-password" maxlength="64" placeholder="${txt("전달받은 코드를 붙여넣으세요")}">
      <button class="cta" type="submit">${txt("입장하기")}</button>
      <div id="warning" role="alert"></div>
      <small>${txt("같은 코드로 다시 입장하면 이어서 플레이할 수 있습니다. 다른 사람에게 코드를 공유하지 마세요.")}</small>
      <details><summary>${txt("테스트 및 개인정보 안내")}</summary>
        <p>${txt("실제 광고와 결제는 없습니다. 도구함의 보상은 게임 테스트용입니다. 로그인 쿠키는 7일간 유지됩니다. 초대 번호에 연결된 플레이 기록과 게시글을 서버에 저장합니다. 자동 별명과 선택 지역, 순위, 진영, 게시글은 참여자에게 공개됩니다. 주간 순위와 누적 기록은 참여 종료까지 보관합니다. 실명이나 연락처는 입력하지 마세요.")}</p>
        <p>${txt("내 얼굴 붙이기는 성인 본인용입니다. 사진은 이 탭에서만 표시되며 서버에 전송되지 않습니다. 비공개 메모는 현재 브라우저에만 남습니다. 주간 진행도와 게시글은 월요일 0시(한국 시간)에 초기화되고, 개인 결과는 다음 주까지 보관합니다. 설정에서 기록과 코드를 삭제할 수 있습니다. 자동 백업에는 최대 7일간 남을 수 있습니다. 문의는 초대장을 보낸 운영자에게 해 주세요.")}</p>
      </details>
    </form></section>`;
  $("#entry").onsubmit = async (e) => {
    e.preventDefault();
    const button = e.target.querySelector("button");
    button.disabled = true;
    try {
      await api("login", { code: $("#code").value });
      await enter();
    } catch (err) {
      if ($("#warning")) $("#warning").textContent = err.message;
      else disconnected();
    } finally {
      button.disabled = false;
    }
  };
}

function bar() {
  const selector = s.privateBeta
    ? `<a class="market" href="/">${txt("게임 선택")}</a>`
    : switcher;
  $("#bar").innerHTML =
    `<button class="brand" data-a="home">${icon("logo")}${brand}</button><nav>${["home", "results", "board", "rank", "items"].map((x, i) => `<button data-a="${x}" class="${page === x || (!i && ["red", "blue"].includes(page)) ? "on" : ""}">${[txt("의식의 뜰"), txt("주간 결산"), txt("게시판"), txt("순위"), txt("도구함")][i]}</button>`).join("")}</nav><div class="tools">${page === "home" ? selector : ""}<button data-a="sound" aria-label="${txt("소리 전환")}">${icon(!muted && (effects || backing) ? "sound" : "mute")}</button><button data-a="settings" aria-label="${txt("설정")}">${icon("settings")}</button></div>`;
}
function timer() {
  const t = $("#time");
  if (!t) return;
  const min = Math.max(0, Math.floor((s.end - clock()) / 60000));
  if (idMode) {
    t.textContent =
      Math.floor(min / 1440) +
      "h " +
      (Math.floor(min / 60) % 24) +
      "j " +
      (min % 60) +
      "m lagi";
    return;
  }
  t.textContent =
    Math.floor(min / 1440) +
    "일 " +
    (Math.floor(min / 60) % 24) +
    "시간 " +
    (min % 60) +
    "분 남음";
}
function season() {
  const score =
    s.red + s.blue ? Math.round((s.red / (s.red + s.blue)) * 100) : 50;
  const team = (i) =>
    `<b class="${i ? "blue" : "red"}">${icon(i ? "lotus" : "hammer")}${names[i]} <strong>${i ? 100 - score : score}%</strong> <small>${(i ? s.blue : s.red).toLocaleString(locale)} P</small></b>`;
  return `<section class="panel season"><div class="center">${idMode ? s.theme.name : "이번 주 진영 대결"} <span class="timer">${icon("clock")} <span id="time"></span></span></div><div class="balance">${team(0)}${team(1)}</div><div class="track"><i style="width:${score}%"></i></div></section>`;
}
// Show the next available action before the player chooses today's side.
function purificationPreview() {
  if (s.copy?.n.some((n) => n.left))
    return [txt("남은 못을 뽑아 인형을 회복시켜 주세요"), txt("정화 이어하기")];
  if (s.ready ?? s.counts.some(Boolean))
    return [txt("복제본에서 못을 뽑아 인형을 회복시켜요"), txt("정화 시작")];
  return [txt("먼저 저주인형을 한 번 두드려 주세요"), txt("정화 대기")];
}
function home() {
  const [hint, action] = purificationPreview();
  return (
    season() +
    '<div id="news"></div>' +
    '<div class="cards">' +
    titles
      .map(
        (title, i) =>
          `<button class="card ${i ? "cool" : ""}" data-a="join:${i}">${landscape(i)}${doll(
            {
              m: i ? 2 : 0,
              tags: idMode ? [s.theme.tag] : undefined,
              n: i
                ? [
                    { t: 0, h: 10 },
                    { t: 1, h: 6 },
                  ]
                : [],
            },
            i,
            "a",
            0.04,
          )}<div class="copy"><h2>${title}</h2><p>${i ? hint : txt("인형을 눌러 못을 놓고 두드려 보세요")}</p><span class="cta">${icon(i ? "lotus" : "hammer")}<span>${i ? action : txt("저주 시작")}</span></span></div></button>`,
      )
      .join("") +
    `</div><button class="last" style="width:100%" data-a="results">${icon("trophy")} ${txt("지난주 결과")}　${verdict(s.prev)} ›</button>`
  );
}
// Never attach a portrait to s, a request, or either browser storage area.
let portrait = null;
function onThisDoll(d, blue) {
  return (
    portrait &&
    portrait.account === s.local &&
    portrait.id === (blue ? d.ownSource : d.id)
  );
}
function forgetPortrait() {
  portrait = null;
  $(".effects .quote")?.remove();
  if ($(".play .hit")) {
    updatePlay();
    if (pending || inFlight) displayPending();
  }
}
window.addEventListener("pagehide", () => {
  if (portrait) forgetPortrait();
});
function editPortrait() {
  const d = current();
  const account = s.local;
  openPortrait(modal, show, d, (photo) => {
    if (!s || s.local !== account || page !== "red" || current()?.id !== d.id)
      return;
    portrait = { account, id: d.id, photo, count: 0 };
    updatePlay();
    toast("이 탭에서만 보여요.");
  });
}
function figure(d, blue) {
  const rate = r.depthRate / r.difficulty[d.m];
  return doll(
    d,
    blue,
    "play",
    rate,
    r.power,
    onThisDoll(d, blue) ? portrait.photo : null,
    !blue && onThisDoll(d, blue) ? portrait.count : undefined,
  );
}
function strikeHint(blue, n, total, queued = 0) {
  if (blue) {
    const left = n.left - queued;
    if (left <= 0) return txt("마지막 한 번, 못이 빠집니다");
    return left === n.total
      ? txt("인형을 여러 번 눌러 못을 뽑으세요")
      : idMode
        ? `Tinggal ${left} ketukan`
        : "이 못을 뽑기까지 " + left + "회";
  }
  if (onThisDoll(current(), false)) {
    const turn = portrait.count + queued;
    return (
      "이번 차례 " +
      turn +
      "회 · 다음 반응까지 " +
      (nextReaction(turn) - turn) +
      "회"
    );
  }
  if (!total) return txt("한 번 더 누르면 망치가 내려칩니다");
  if (total < 10)
    return idMode
      ? `${10 - total} ketukan lagi sampai bereaksi`
      : "인형의 첫 반응까지 " + (10 - total) + "회";
  return idMode
    ? `${nextReaction(total) - total} ketukan lagi sampai berubah`
    : "다음 변화까지 " + (nextReaction(total) - total) + "회";
}
function playHint({ blue, d, n, done, noTarget, total, available, resume }) {
  if (blue) {
    if (noTarget) return txt("저주인형을 한 번 두드리면 정화할 수 있어요");
    if (done) return txt("못을 모두 뽑았어요. 인형이 회복됐습니다");
    if (!d) return txt("인형을 눌러 복제본을 받으세요");
  }
  if (!n) {
    if (available >= 0) return txt("인형을 눌러 못을 놓으세요");
    if (s.slot) return txt("인형을 눌러 오늘의 못을 뽑으세요");
    return resume >= 0
      ? txt("이미 놓은 못은 계속 두드릴 수 있어요")
      : txt("내일 일반 못이 지급됩니다");
  }
  return strikeHint(blue, n, total);
}
function dollInfo(d, blue, visibleFace) {
  if (visibleFace) {
    if (blue) return "<b>내 인형의 복제본 · 사진은 이 탭에만 보여요</b>";
    return `<div class="row portrait-turn"><div><b>친구와 번갈아 하기</b><br><small>넘기면 사진이 지워져요. 기록은 이어집니다.</small></div>${btn("portrait-next", "다음 사람", "next-face")}</div>`;
  }
  const labels = "<b>" + tags(d) + "</b>";
  if (blue) return labels;
  return (
    labels +
    `<p>🔒 ${notes(d).filter(Boolean).map(esc).join(" · ") || txt("비공개 메모 없음")}</p>${btn("edit", txt("태그 · 메모 편집"))}`
  );
}
function playing(compact = false) {
  const blue = page === "blue",
    d = current(),
    n = d?.n[nail],
    done = blue && d && !d.n.some((x) => x.left);
  const total = d ? hits(d) : 0;
  const resume = !blue && !n ? s.dolls.findIndex((item) => item.n.length) : -1;
  const phase = blue
    ? done
      ? "clear"
      : "pond"
    : total >= 1000
      ? "curse"
      : total >= 300
        ? "dusk"
        : total >= 100
          ? "smoke"
          : "altar";
  const pct = n
    ? Math.round(
        100 *
          (blue
            ? 1 - n.left / n.total
            : 1 -
              Math.exp(
                (-r.depthRate * r.power[n.t] * n.h) / r.difficulty[d.m],
              )),
      )
    : 0;
  const available = s.bag.findIndex((x) => x > 0);
  const noTarget = blue && (!d || done) && !(s.ready ?? s.counts.some(Boolean));
  const title = noTarget
    ? txt("저주인형으로 이동")
    : blue
      ? done
        ? txt("다음 복제본 받기")
        : d
          ? txt("못 뽑기")
          : txt("복제본 받기")
      : n
        ? txt("망치질")
        : available >= 0
          ? idMode
            ? "Pasang " + r.nails[available].toLowerCase()
            : r.nails[available] + " 놓기"
          : s.slot
            ? txt("오늘의 못 뽑기")
            : resume >= 0
              ? idMode
                ? "Lanjut boneka " + (resume + 1)
                : resume + 1 + "번 인형 계속하기"
              : txt("못이 없습니다");
  const action = noTarget
    ? "join:0"
    : blue
      ? done || !d
        ? "copy"
        : "strike"
      : n
        ? "strike"
        : available >= 0
          ? "place:" + available
          : s.slot
            ? "slot"
            : resume >= 0
              ? "select:" + resume
              : "empty";
  const visibleFace = d && onThisDoll(d, blue);
  const note =
    !blue && !visibleFace ? notes(d).filter(Boolean).join(" · ") : "";
  return (
    strip +
    `<div class="play"><div data-phase="${phase}" class="card ${blue ? "cool" : ""}">${compact ? "" : landscape(blue)}
 <button class="hit" data-a="${action}">${figure(d || { m: 2, n: [] }, blue)}<span class="stage">${idMode ? (blue ? `Salinan · ${s.clean} pulih` : `${r.materials[d.m]} · No. ${d.number || selected + 1}`) : blue ? "익명 복제본 · " + s.clean + "개 정화" : r.materials[d.m] + " · " + (d.number || selected + 1) + "번 인형"}</span>
 ${note ? '<span class="note">' + esc(note) + "</span>" : ""}
 <div class="copy"><strong id="counter">${blue ? (done ? txt("정화 완료") : n ? n.total - n.left + " / " + n.total : txt("정화의 사도")) : total + (idMode ? " ketukan" : " 회")}</strong>
 <p>${playHint({ blue, d, n, done, noTarget, total, available, resume })}</p>
 <span class="cta">${icon(blue && !noTarget ? "lotus" : "hammer")}${title}</span></div></button><div aria-hidden="true" class="effects"></div>
 <div class="face-tools">${idMode ? "" : visibleFace ? btn("portrait-remove", "얼굴 지우기") : blue ? "" : btn("portrait", icon("portrait") + " 내 얼굴 붙이기")}</div></div>
 <section class="panel ${blue ? "cool" : ""}"><div class="row"><h3>${titles[+blue]}</h3>${btn("home", txt("뜰로 돌아가기"))}</div>
 ${blue ? `<p>${txt("복제본에서 못을 뽑을수록 상처가 사라집니다. 원본과 타격 기록은 그대로 남아요.")}</p>` : `<div class="wrap">${s.dolls.map((x, i) => btn("select:" + i, i + 1 + " " + r.materials[x.m], i === selected ? "active" : "")).join("")}${btn("draw", txt("＋ 뽑기 (") + s.free + ")", "", !s.free || s.dolls.length >= s.cap)}</div><small>${txt("보관함")} ${s.dolls.length} / ${s.cap} · ${txt("첫 입장 시 1개 자동 지급")}</small>`}
 ${
   d
     ? `<hr>${dollInfo(d, blue, visibleFace)}
 <hr><h3>${blue ? txt("남은 못") : txt("배치한 못")} · ${blue ? d.n.filter((x) => x.left).length : d.n.length + " / 5"}</h3>
 <div class="wrap">${d.n.map((x, i) => (x.left === 0 ? "" : btn("nail:" + i, i + 1 + " " + r.nails[x.t], i === nail ? "active" : ""))).join("")}</div>
 ${n && !done ? `<div class="row"><span>${blue ? txt("제거 진행") : idMode ? n.h + " ketukan · Kedalaman" : "타격 " + n.h + "회 · 깊이"}</span><b>${pct}%</b></div><progress value="${pct}" max="100"></progress>` : "<p>" + (blue ? txt("다음 복제본을 받을 수 있어요.") : txt("못을 선택한 뒤 인형을 눌러 주세요.")) + "</p>"}`
     : ""
 }
 ${
   blue
     ? noTarget
       ? btn("join:1", txt("정화할 인형 다시 찾기"))
       : btn("join:0", txt("저주인형으로 이동"))
     : `<hr><h3>${txt("못 놓기")}</h3><div class="wrap">${s.bag.map((x, i) => btn("place:" + i, r.nails[i] + " × " + x, "", !x || d.n.length >= 5)).join("")}</div>
 <small>${txt("매일 일반 못 1개 · 정화의 못은 표정만 바꿉니다.")}</small><div class="wrap">${btn("slot", s.slot ? txt("오늘의 못 뽑기") : txt("뽑기 완료"), "", !s.slot)}</div>`
 }
 </section></div>`
  );
}
function results() {
  const prev = s.prev;
  return (
    season() +
    '<div id="news"></div>' +
    `<section class="panel"><h2>${txt("지난주 진영")} · ${verdict(prev)}</h2>${prev ? (idMode ? "Apes " : "저주 ") + prev.red + (idMode ? " P · Hoki " : " P · 정화 ") + prev.blue + " P" : ""}<hr><h3>${txt("나의 지난주 저주")}</h3>
 ${prev?.result.flatMap((q, i) => q.mine.map((x) => `<p>${txt("인형")} ${x.number} · #${r.tags[3][i]} · ${txt("가중치")} ${x.score.toFixed(2)} · ${x.win ? txt("발동! 운명의 장난이 시작됩니다.") : txt("빗나감! 담당 악마가 서류를 반려했습니다.")}</p>`)).join("") || txt("지난주 신청 내역이 없습니다.")}
 <hr><h3>${txt("이번 주 결과별 신청")}</h3>${r.quotas.map((x, i) => `<p>#${r.tags[3][i]}　${txt("신청")} ${s.counts[i]} · ${txt("기본 총량")} ${x}</p>`).join("")}
 <p>${txt("한 번이라도 타격한 인형마다 한 건씩 신청합니다. 재질과 못, 타격 수를 반영한 가중 추첨이며 총량은 개인 확률이 아닙니다.")}</p>
 <small>${txt("매주 월요일 0시 KST 결산 후 인형, 못, 복제본, 게시글이 초기화됩니다.")}</small></section>`
  );
}
function bulletin() {
  const allowed = s.side !== null && board !== s.side && !s.posted;
  return `<section class="panel"><h2>${txt("진영 게시판")}</h2><div class="wrap">${names.map((x, i) => btn("tab:" + i, x, i === board ? "active" : "")).join("")}</div>
 <p>${s.side === null ? txt("먼저 뜰에서 진영을 선택하세요.") : txt("오늘의 첫 진영 · ") + names[s.side] + "　" + (s.posted ? txt("오늘 작성 완료") : txt("상대 게시판에 하루 한 번만 작성할 수 있습니다."))}</p>
 ${allowed ? (idMode ? `<div class="wrap"><select id="message" aria-label="Pilih ucapan">${s.cheers.map((x) => "<option>" + esc(x) + "</option>").join("")}</select>${btn("post", "Kirim", "primary")}</div>` : `<input type="text" id="message" placeholder="실명과 개인정보 없이 응원 한마디" maxlength="${r.commentLimit}">${btn("post", txt("등록"), "primary")}`) : ""}<hr>
 ${
   s.comments
     .filter((x) => x.side === board)
     .map(
       (x) =>
         `<article>${esc(x.body)}<div class="wrap">${x.mine ? btn("delete:" + x.id, txt("삭제")) : btn("report:" + x.id, txt("신고")) + btn("hide:" + x.id, txt("숨김")) + (idMode ? btn("block:" + x.id, "Blokir pengirim") : "")}</div></article>`,
     )
     .join("") || txt("아직 게시글이 없습니다.")
 }</section>`;
}
let span = "week",
  filter = "total",
  polling = false;
function soundtrack() {
  music(
    !audioFocus && !!s && !!$(".hit") && (!modal.open || !$("#rewardTimer")),
    muted ? 0 : backing,
  );
}
function status(m) {
  if (!m) return "";
  const t = s.trial;
  const title =
    names[1 - m.target] + " → " + names[m.target] + " · " + t.attacks[m.kind];
  if (m.status !== "active" || clock() >= m.until)
    return (
      title +
      (m.status === "cleared" ? txt(" · 방어 성공") : txt(" · 안개 소멸"))
    );
  const remaining = Math.ceil((m.until - clock()) / 1000);
  const condition = idMode
    ? m.kind === 0
      ? "Gunakan kipas"
      : (m.kind === 1 ? "Solo" : `${t.group} pemain serentak`) +
        ` · PERFECT ${m.progress}/${t.goal} · ${m.members} ikut` +
        (m.kind === 2
          ? ` · Terakhir ${m.together}/${t.group}`
          : m.joined
            ? ` · Saya ${m.mine}`
            : "")
    : m.kind === 0
      ? txt("부적으로 해제")
      : (m.kind === 1 ? txt("한 명이") : "같은 박자에 " + t.group + "명이") +
        " PERFECT " +
        m.progress +
        "/" +
        t.goal +
        " · 참여 " +
        m.members +
        "명" +
        (m.kind === 2
          ? " · 최근 " + m.together + "/" + t.group + "명"
          : m.joined
            ? " · 나 " + m.mine + "회"
            : "");
  const eligible = s.side === m.target;
  const action = !eligible
    ? ""
    : m.kind === 0
      ? s.stock[3]
        ? btn("dispel", txt("부적 사용"))
        : btn("items", txt("부적 받기"))
      : m.joined
        ? ""
        : btn(
            "defend",
            txt("방어 참여"),
            "",
            m.kind === 2 && m.members >= t.group,
          );
  if (idMode)
    return `${title} · Kabut ${remaining} dtk<br>${condition} ${action}`;
  return title + " · 안개 " + remaining + "초<br>" + condition + " " + action;
}
function updateLive() {
  if (!s) return;
  const sync = s.sync;
  if ($("#news")) {
    const gap = s.red - s.blue;
    const battles = s.battles.filter(Boolean);
    $("#news").textContent =
      page === "home" && s.side === null
        ? txt("첫 선택이 오늘의 소속이 됩니다. 양쪽 모두 플레이할 수 있어요.")
        : battles.length
          ? battles
              .map(
                (m) =>
                  names[m.target] +
                  (m.status === "cleared"
                    ? txt(" · 방어 성공")
                    : m.status === "active" && m.until > clock()
                      ? txt(" · 안개 발생, 도구함에서 방어에 참여하세요")
                      : txt(" · 안개 소멸")),
              )
              .join(" / ")
          : gap
            ? idMode
              ? `${names[+(gap < 0)]} unggul ${Math.abs(gap).toLocaleString(locale)} poin.`
              : names[+(gap < 0)] +
                " 진영이 " +
                Math.abs(gap).toLocaleString(locale) +
                "점 앞서고 있습니다."
            : "";
  }
  if ($("#chorus")) {
    $("#chorus").textContent = sync
      ? idMode
        ? `Serentak ${sync.n} · Apes ${sync.red} / Hoki ${sync.blue} · ${sync.accuracy}% ${sync.regions.map((x) => s.trial.regions[x.region] + " " + x.n).join(" ")}`
        : "함께 " +
          sync.n +
          "명 · 저주 " +
          sync.red +
          " / 정화 " +
          sync.blue +
          " · " +
          sync.accuracy +
          "% " +
          sync.regions
            .map((x) => s.trial.regions[x.region] + " " + x.n)
            .join(" ")
      : txt("박자를 놓쳐도 일반 타격은 계속됩니다");
    const m = s.battles[+(page === "blue")];
    $("#mission").innerHTML = status(m);
    $(".play").classList.toggle(
      "mist",
      m?.status === "active" && clock() < m.until,
    );
    $(".play").classList.toggle(
      "glowing",
      s.tool?.kind === 1 && s.tool.until > clock(),
    );
  }
  if ($("#war"))
    $("#war").innerHTML =
      s.battles.map(status).filter(Boolean).join("<hr>") ||
      txt("현재 두 진영 모두 평온합니다.");
  if ($("#rewardTimer") && s.offer) {
    const left = Math.ceil(
      (s.offer.started + r.mockSeconds * 1000 - clock()) / 1000,
    );
    $("#rewardTimer").textContent =
      left > 0 ? left + "초 후 수령 가능" : "시연 완료";
    $("[data-a=redeem]").disabled = left > 0;
  }
}
async function poll() {
  if (
    !s ||
    document.hidden ||
    polling ||
    busy ||
    (!$(".hit") && !$("#war") && !$("#news"))
  )
    return;
  const waiting =
    (page === "blue" || page === "home") && !s.copy?.n.some((x) => x.left);
  const account = s.local,
    start = performance.now();
  polling = true;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "pulse", account, waiting }),
      signal: AbortSignal.timeout(4500),
    });
    if (s?.local !== account || busy) return;
    if (response.status === 401 && !saving && !pending) return gate();
    if (response.status === 409) return location.reload();
    if (!response.ok) return;
    const live = await response.json();
    if (s?.local !== account || busy || live.now < s.now) return;
    if (
      waiting &&
      (page === "blue" || page === "home") &&
      !s.copy?.n.some((x) => x.left) &&
      live.ready !== (s.ready ?? s.counts.some(Boolean))
    ) {
      s.ready = live.ready;
      if (page === "home") {
        const [hint, action] = purificationPreview();
        $(".cards .cool .copy p").textContent = hint;
        $(".cards .cool .cta span").textContent = action;
      } else {
        updatePlay();
        if (live.ready) toast(txt("정화할 인형이 도착했어요."));
      }
    }
    sample(live.now, start);
    if ($("#news") && (s.red !== live.red || s.blue !== live.blue)) {
      s.red = live.red;
      s.blue = live.blue;
      $(".season").outerHTML = season();
      timer();
    }
    s.battles = live.battles;
    s.sync = live.sync;
    s.now = live.now;
    updateLive();
    soundtrack();
  } catch {
  } finally {
    polling = false;
  }
}
setInterval(poll, 1000);
setInterval(() => {
  if ($("#rewardTimer")) updateLive();
}, 250);
document.addEventListener("visibilitychange", () => {
  soundtrack();
  if (!document.hidden) poll();
});
modal.addEventListener("close", () => {
  soundtrack();
  poll();
});
function items() {
  const t = s.trial;
  show(
    txt("진영 도구함"),
    idMode
      ? `<div class="extras">
    ${btn("rental", "Pinjam efek")} ${btn("audio", s.audio.status === "REWARDED" ? "Bonus sudah diambil" : "Audio uji · +1 paku", "", s.audio.status === "REWARDED")}</div>
    <small>Opsional dan gratis. Audio uji maksimal 15 detik, sekali sehari.</small>
    <hr><h3>${names[s.side] || "Pilih tim dulu"}</h3>
    <div id="war"></div><hr><h3>Kirim kabut</h3>
    <p>Kabut hilang dalam ${t.duration / 1000} detik. Kamu tetap bisa mengetuk. Jika lawan aktif kurang dari ${t.group}, tantangan tim menjadi solo.</p>
    <div class="wrap">${t.attacks.map((x, i) => btn("attack:" + i, x + " × " + s.stock[i], "", !s.stock[i] || s.side === null)).join("")}</div>
    <small>Kipas × ${s.stock[3]} · Stok alat gratis diisi ulang setiap tengah malam WIB.</small>`
      : `<p>오늘 소속 · ${names[s.side] || "미선택"}<br>첫 선택으로 자정까지 정해집니다. 소속 진영에서 방어하세요.</p>
 <div id="war"></div><hr><h3>상대 진영에 안개 보내기</h3>
 <p>최대 ${t.duration / 1000}초 뒤 자동 해제 · 타격은 계속할 수 있어요. 최근 ${t.duration / 1000}초간 활동한 상대가 ${t.group}명 미만이면 공동 결계가 개인 돌파로 바뀝니다.</p>
 <div class="wrap">${t.attacks.map((x, i) => btn("attack:" + i, x + " × " + s.stock[i], "", !s.stock[i] || s.side === null)).join("")}</div>
 <p>긴급 해제 부적 × ${s.stock[3]} ${s.tool?.until > clock() ? " · " + (s.tool.kind ? "빛" : "광클") + " 망치 적용 중" : ""}</p>
 <hr><h3>모의 보상 · 실제 광고와 결제 없음</h3>
 <p>종류를 고르면 확률을 확인할 수 있어요. 도구는 수령 즉시 60초 적용되고 이전 도구를 대체합니다. 주간 초기화 시 소지품이 사라집니다.</p>
 <div class="wrap">${["doll", "nail", "tool", "attack", "defense"].map((x, i) => btn("offer:" + x, ["인형", "못", "망치", "공격", "방어"][i], "", !t.mocks || (i === 0 && s.dolls.length >= s.cap))).join("")}${btn("none", "공통 총량 · 준비 중", "", true)}</div>`,
  );
  updateLive();
}
function odds() {
  const e = s.offer;
  show(
    "모의 보상",
    `<p>무작위 1개 · 확률표 v${e.version}</p>${e.names.map((x, i) => "<p>" + x + " · " + e.weights[i] + "%</p>").join("")}${e.kind === "tool" ? "<p>이번 주 빠른 연타에 따라 광클 망치 확률이 최대 70%까지 올라갑니다.</p>" : ""}<p>실제 광고나 결제는 없습니다.</p><div class="wrap">${btn("startMock", r.mockSeconds + "초 시연 시작")}${btn("skip", "취소")}</div>`,
  );
}
function ranking() {
  const { rows, history } = s.ranks,
    regions = s.trial.regions;
  const groups = new Map();
  for (const row of rows) {
    if (
      (filter === "region" && !row.region) ||
      (filter === "red" && row.side) ||
      (filter === "blue" && !row.side)
    )
      continue;
    const key = filter === "region" ? regions[row.region] : row.nick;
    const g = groups.get(key) || {
      raw: 0,
      points: 0,
      notes: 0,
      accuracy: 0,
      peak: 0,
      best: 0,
      sides: [],
      region: row.region,
      mine: row.mine,
      key,
    };
    for (const k of ["raw", "points", "notes", "accuracy"]) g[k] += row[k];
    for (const k of ["best", "peak"]) g[k] = Math.max(g[k], row[k]);
    g.sides.push(row.side ? txt("정화") : txt("저주"));
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => b.raw - a.raw);
  show(
    txt("순위표"),
    `<div class="wrap">${btn("items", txt("진영 도구함"))} ${s.profile.nick} ${idMode ? `<label><input id="publish" type="checkbox" ${s.profile.publish ? "checked" : ""}> Tampilkan nama samaran</label>` : ""}<select aria-label="${txt("공개 지역")}" id="region">${regions.map((x, i) => '<option value="' + i + '" ' + (s.profile.region === i ? "selected" : "") + ">" + x + "</option>").join("")}</select>${btn("region", txt("저장"))}</div>
 <p>${txt("지역 선택은 자유입니다. 현재 선택한 지역으로 누적 순위에도 공개됩니다.")}</p>
 <div class="wrap">${["week", "last", "all"].map((x, i) => btn("span:" + x, [txt("이번 주"), txt("지난주"), txt("누적")][i], x === span ? "red" : "")).join("")}</div>
 <div class="wrap">${["total", "red", "blue", "region"].map((x, i) => btn("filter:" + x, [txt("전체"), txt("저주"), txt("정화"), txt("지역")][i], x === filter ? "red" : "")).join("")}</div>
 <p>${txt("클릭 수 기준 · 유효 타격과 정확도는 별도 집계")}</p>
 ${list.map((g, i) => `<div class="rank"><b>${i + 1}　${g.key} ${filter === "region" ? "" : (g.mine ? txt("(나) ") : "") + regions[g.region] + " · " + g.sides.join("/")}</b>　${g.raw}${idMode ? " ketukan" : "회"}<br><small>${txt("유효")} ${(g.points / 100).toFixed(2)} · ${txt("정확도")} ${g.notes ? Math.round(g.accuracy / g.notes) + "%" : "—"} · ${txt("콤보")} ${g.best} · ${txt("동시 최대")} ${g.peak}${idMode ? "" : "명"}</small></div>`).join("") || txt("<p>아직 기록이 없습니다.</p>")}
 <hr><h3>${txt("최근 진영 결산")}</h3>${history.map((x) => "<p>" + new Date((x.w * 7 + 4) * 86400000).toISOString().slice(0, 10) + " · " + verdict(x) + " " + x.red + " : " + x.blue + "</p>").join("") || txt("첫 결산을 기다리고 있어요.")}`,
  );
}

function render() {
  bar();
  if (idMode) {
    document.body.classList.toggle(
      "theme-light",
      preference("idTheme") === "light",
    );
    if (s.solo)
      $("footer").textContent =
        "Mode lokal · Disimpan di perangkat ini. Ini permainan fiksi. · v2.5";
  } else if (s.solo) {
    document.title = "인연록 · 로컬 모드";
    $("footer").textContent =
      "로컬 모드 · 이 기기에만 저장됩니다　·　v2.5 시제품";
  }
  main.innerHTML = {
    home,
    results,
    board: bulletin,
    red: playing,
    blue: playing,
  }[page]();
  timer();
  updateLive();
  soundtrack();
}
function show(title, html) {
  modal.onchange = null;
  modal.innerHTML = `<div class="row"><h2>${title}</h2><button data-a="close" class="round" aria-label="${txt("닫기")}">✕</button></div>${html}`;
  modal.showModal();
  modal.scrollTop = 0;
}
function edit() {
  const d = current();
  show(
    txt("저주 기록"),
    r.tags
      .map(
        (list, i) =>
          `<label>${[txt("대상"), txt("사유"), txt("행위"), txt("결과")][i]} <select>${list.map((v, j) => `<option value="${j}" ${d.tags[i] === j ? "selected" : ""}>#${v}</option>`).join("")}</select></label> ${i < 2 ? `<input type="text" maxlength="36" aria-label="${idMode ? "Catatan pribadi" : "비공개"} ${i + 1}" placeholder="[${txt("나만 보는 메모")}]" value="${esc(notes(d)[i]).replaceAll('"', "&quot;")}">` : ""}`,
      )
      .join("") +
      `<p>${txt("공개 미리보기")}</p><b id="preview">${tags(d)}</b><p>${txt("메모는 이 브라우저에만 보관됩니다. 공유 기기에서는 입력에 주의하세요.")}</p>` +
      btn("save", txt("저장"), "primary"),
  );
  modal.onchange = (event) => {
    const fields = modal.querySelectorAll("select");
    if (idMode && event.target === fields[0]) fields[3].value = fields[0].value;
    $("#preview").textContent = tags({ tags: choices() });
  };
}
const choices = () =>
  [...modal.querySelectorAll("select")].map((x) => +x.value);
function updatePlay() {
  const template = document.createElement("template");
  template.innerHTML = playing(true);
  const next = template.content.querySelector(".hit");
  const hit = $(".hit");
  hit.dataset.a = next.dataset.a;
  const figure = hit.querySelector(".figure");
  hit.parentElement.dataset.phase = next.parentElement.dataset.phase;
  // Keep the scene, cords and doll mounted so animations survive batch replies.
  const nextFigure = next.querySelector(".figure");
  if (
    figure.querySelector("image").getAttribute("href") !==
    nextFigure.querySelector("image").getAttribute("href")
  ) {
    figure.replaceChildren(...nextFigure.childNodes);
  } else {
    figure
      .querySelector(".details")
      .replaceWith(nextFigure.querySelector(".details"));
  }
  // Keep the labels mounted during bursts, especially on slow mobile renderers.
  for (const selector of [".stage", "#counter", ".copy p"]) {
    const label = hit.querySelector(selector);
    const text = next.querySelector(selector).textContent;
    if (label.textContent !== text) label.textContent = text;
  }
  const cta = hit.querySelector(".cta");
  const nextCta = next.querySelector(".cta");
  if (!cta.isEqualNode(nextCta)) cta.replaceWith(nextCta);
  const note = hit.querySelector(".note");
  const nextNote = next.querySelector(".note");
  if (note?.textContent !== nextNote?.textContent) {
    note?.remove();
    if (nextNote) hit.querySelector(".copy").before(nextNote);
  }
  const tools = $(".play .face-tools");
  const nextTools = template.content.querySelector(".face-tools");
  if (!tools.isEqualNode(nextTools)) tools.replaceWith(nextTools);
  $(".play .panel").replaceWith(template.content.querySelector(".panel"));
}
// Count acknowledged batches over the last second so a rapid burst cannot
// cause the server to discard a whole group of otherwise valid strikes.
let recentBatches = [];
// Refresh old tabs at the market day boundary before a new action.
setInterval(async () => {
  if (!s || busy || saving || pending || document.hidden || modal.open) return;
  const day = Math.floor((clock() + (idMode ? 7 : 9) * 3600000) / 86400000);
  if (day === s.day) return;
  busy = true;
  try {
    await api("state");
    render();
  } catch (e) {
    toast(e.message);
  } finally {
    busy = false;
  }
}, 15000);
let inFlight = 0,
  completedAt = -Infinity,
  sent = null,
  queued = null;

// One submitted batch and one waiting batch per tab. Retrying the same IDs
// is safe even if pagehide delivered the first request but lost its response.
// Never serialize a player snapshot, photo, private note or invitation code.
const pendingKey = "inyeon-pending-" + locale;
function checkpoint(batches = [sent, queued].filter(Boolean)) {
  try {
    if (!batches.length) sessionStorage.removeItem(pendingKey);
    else
      sessionStorage.setItem(
        pendingKey,
        JSON.stringify({ account: s.local, w: s.w, batches }),
      );
  } catch {}
}
async function enter() {
  await api("state");
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem(pendingKey));
  } catch {}
  if (
    saved?.account !== s.local ||
    saved.w !== s.w ||
    !Array.isArray(saved.batches) ||
    saved.batches.length > 2
  ) {
    checkpoint([]);
    return render();
  }
  busy = true;
  main.innerHTML =
    '<section class="panel" id="grade">' +
    txt("기록을 확인하고 있습니다.") +
    "</section>";
  let failed = false;
  try {
    while (saved.batches.length) {
      const { op, id, doll, index, times, mission } =
        saved.batches.shift() || {};
      const d =
        op === "pull"
          ? s.copy
          : op === "hit"
            ? s.dolls.find((item) => item.id === doll)
            : null;
      if (
        d &&
        d.id === doll &&
        Number.isInteger(index) &&
        d.n[index] &&
        (op !== "pull" || d.n[index].left > 0) &&
        typeof id === "string" &&
        /^[a-f0-9]{32}$/.test(id) &&
        Array.isArray(times) &&
        times.length > 0 &&
        times.length <= r.batch &&
        times.every(Number.isSafeInteger)
      ) {
        try {
          await api(op, {
            id,
            doll,
            index,
            times,
            count: times.length,
            mission: typeof mission === "string" ? mission : undefined,
          });
          recentBatches.push({ at: performance.now(), count: times.length });
        } catch (e) {
          if (!s) throw e;
          failed = true;
        }
      }
      checkpoint(saved.batches);
    }
    await api("state");
    render();
    toast(
      failed ? txt("기록을 확인해 주세요") : txt("연결 복구 · 기록 확인 완료"),
    );
  } finally {
    busy = false;
    reconnecting = false;
  }
}
function displayPending() {
  const d = current(),
    n = d.n[nail];
  if (!n) return;
  const unconfirmed = pending + inFlight;
  const len = nailLength(
    n,
    r.depthRate / r.difficulty[d.m],
    r.power,
    unconfirmed,
  );
  $(`[data-shaft="${nail}"]`).setAttribute("d", shaftPath(len));
  $(`[data-head="${nail}"]`).setAttribute("transform", `translate(0 -${len})`);
  const blue = page === "blue";
  const total = (blue ? n.total - n.left : hits(d)) + unconfirmed;
  $("#counter").textContent = blue
    ? total + " / " + n.total
    : total + (idMode ? " ketukan" : " 회");
  $(".hit .copy p").textContent = strikeHint(blue, n, total, unconfirmed);
}
// Only one batch can update the active doll at a time. A navigation
// request locks new input, then waits for both the current and queued hits.
let saving = null;
function flush() {
  if (saving) return saving;
  if (!pending || !s) return;
  clearTimeout(batchTimer);
  batchTimer = undefined;
  lastSend = performance.now();
  saving = sendBatch().finally(() => {
    saving = null;
    if (!busy && pending) {
      if (document.hidden) flush();
      else scheduleBatch();
    }
  });
  return saving;
}
async function sendBatch() {
  inFlight = pending;
  const count = pending;
  pending = 0;
  try {
    sent = queued;
    queued = null;
    await api(sent.op, { ...sent, count });
    recentBatches.push({ at: performance.now(), count });
    if (page === "blue" && !current().n[nail]?.left) {
      nail = current().n.findIndex((x) => x.left);
      pending = 0;
      queued = null;
    }
    inFlight = 0;
    // A new participant gets the early reactions, without resetting the game.
    const ownTurn = page === "red" && onThisDoll(current(), false);
    if (ownTurn) portrait.count += count;
    updatePlay();
    if (s.judgment && $("#grade")) {
      $("#grade").dataset.grade = s.judgment.grade;
      $("#grade").textContent =
        s.judgment.grade +
        " · +" +
        (s.judgment.points / 100).toFixed(2) +
        (s.judgment.combo
          ? " · " + s.judgment.combo + (idMode ? " kombo" : " 콤보")
          : "");
    }
    const done = page === "blue" && nail === -1;
    if (done) completedAt = performance.now();
    confirmed(
      $(".hit"),
      current(),
      page === "blue",
      count,
      done,
      effectsLevel(),
      s.judgment,
      ownTurn ? portrait.count : null,
    );
    if (pending) displayPending();
  } catch (e) {
    toast(e.message);
    if (s && $(".hit")) {
      $("#grade").textContent = txt("기록을 확인해 주세요");
      if (page === "blue") {
        // Another tab may have finished this copy. Never redirect queued
        // withdrawals to a newly selected nail or to the next copy.
        reconnecting = true;
        queued = null;
        pending = 0;
        try {
          await api("state");
          if (page === "blue") {
            nail = s.copy?.n.findIndex((x) => x.left) ?? 0;
          }
          render();
          return;
        } catch {}
      }
      if (s && $(".hit")) updatePlay();
    }
  } finally {
    sent = null;
    checkpoint();
    reconnecting = false;
    inFlight = 0;
  }
}
// A short first window returns the rhythm verdict quickly. Continuous
// hits stay batched so the server receives at most about five batches/s.
let batchTimer,
  lastSend = -Infinity;
function scheduleBatch() {
  if (batchTimer) return;
  const delay = Math.max(55, 210 - (performance.now() - lastSend));
  batchTimer = setTimeout(() => {
    batchTimer = undefined;
    flush();
  }, delay);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flush();
});
setInterval(timer, 10000);
modal.oncancel = (e) => {
  e.preventDefault();
  const close = modal.querySelector("[data-a=close], [data-rental-close]");
  close?.click();
};
// Judge the initial press. A scroll/cancel must never count as a hit.
let press;
document.addEventListener("pointerdown", (e) => {
  const hit = e.target.closest('.hit[data-a="strike"]');
  press =
    hit && e.isPrimary && e.button === 0 && !busy && !reconnecting
      ? { hit, id: e.pointerId, time: clock() }
      : null;
  if (press) unlock();
});
document.addEventListener("pointercancel", () => {
  press = null;
});
document.addEventListener("click", async (e) => {
  const down = press;
  press = null;
  const target = e.target.closest("[data-a]");
  if (!target || audioFocus || (modal.open && !modal.contains(target))) return;
  const [a, arg] = target.dataset.a.split(":"),
    i = +arg;
  // Withdrawal must work even while an offline strike is waiting for a retry.
  if (a === "portrait-remove") {
    if (modal.open) modal.close();
    forgetPortrait();
    toast("사진을 지웠습니다.");
    return;
  }
  if (["join", "sound", "strike"].includes(a)) unlock();
  if (a === "strike") {
    if (busy || reconnecting) return;
    const blue = page === "blue",
      d = current(),
      n = d.n[nail];
    if (!n || pending >= r.batch || (blue && inFlight + pending >= n.left))
      return;
    recentBatches = recentBatches.filter(
      (b) => performance.now() - b.at < 1000,
    );
    if (
      recentBatches.reduce((sum, b) => sum + b.count, pending + inFlight) >=
      r.rate
    )
      return;
    if (!pending)
      queued = {
        op: blue ? "pull" : "hit",
        id: uuid(),
        doll: d.id,
        index: nail,
        times: [],
        mission: s.battles[+blue]?.id,
      };
    const now = clock();
    const stamp =
      e.detail &&
      down?.hit === target &&
      (!e.pointerType || down.id === e.pointerId) &&
      now - down.time < 400
        ? down.time
        : now;
    queued.times.push(stamp);
    checkpoint();
    const marker = $(".tap-mark");
    const delta = stamp - Math.round(stamp / 1000) * 1000;
    marker.style.left = 25 - delta / 40 + "%";
    marker.classList.toggle("on-beat", Math.abs(delta) <= s.trial.windows[0]);
    marker.getAnimations().forEach((animation) => animation.cancel());
    marker.animate(
      [{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }],
      360,
    );
    pending++;
    scheduleBatch();
    displayPending();
    const progress = blue
      ? (n.total - n.left + pending + inFlight) / n.total
      : 1 -
        Math.exp(
          (-r.depthRate * r.power[n.t] * (n.h + pending + inFlight)) /
            r.difficulty[d.m],
        );
    const first =
      pending + inFlight === 1 &&
      d.n.every((x) => (blue ? x.total === x.left : !x.h));
    strike(target, nail, d, effectsLevel(), blue, progress, first);
    if (
      e.pointerType === "touch" &&
      effectsLevel() &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      navigator.vibrate?.(first ? 16 : blue ? 5 : 9);
    return;
  }
  if (busy || (a === "copy" && performance.now() - completedAt < 900)) return;
  busy = true;
  try {
    if (saving) await saving;
    if (pending) await flush();
    if (!s) return;
    switch (a) {
      case "rank":
      case "span":
      case "region":
        if (a === "region")
          await api("region", {
            index: +$("#region").value,
            publish: $("#publish")?.checked,
          });
        if (a === "span") span = arg;
        await api("state", { span });
        return ranking();
      case "filter":
        filter = arg;
        return ranking();
      case "items":
        await api("state");
        return items();
      case "rental":
        if (!idMode || !e.isTrusted) return;
        return openRentals({
          dialog: modal,
          state: () => s?.rentals,
          toast,
          act: async (data) => {
            await api("rental", data);
            return s?.rentals;
          },
        });
      case "audio":
        if (!idMode || !e.isTrusted) return;
        return await openAudio({
          dialog: modal,
          state: () => s?.audio,
          toast,
          act: async (data) => {
            await api("audio", data);
            return s?.audio;
          },
          focusAudio: (on) => {
            audioFocus = on;
            if (!on && s) render();
            else soundtrack();
          },
        });
      case "offer":
        await api("offer", { kind: arg });
        if (!s.offer) throw Error("모의 보상 이용 불가");
        return odds();
      case "startMock":
        await api("watch", { target: s.offer.id });
        show(
          "모의 보상",
          '<p id="rewardTimer"></p>' +
            btn("redeem", "수령", "", true) +
            btn("skip", "취소"),
        );
        soundtrack();
        return updateLive();
      case "skip":
      case "redeem":
        await api(a, { target: s.offer.id });
        modal.close();
        if (a === "redeem") toast(s.prize + txt(" 획득"));
        break;
      case "attack":
      case "defend":
      case "dispel":
        await api(a, { index: i, target: s.battles[s.side]?.id });
        modal.close();
        toast(
          a === "attack"
            ? i === 2 && s.battles[1 - s.side]?.kind === 1
              ? txt("상대 인원이 적어 개인 돌파로 적용됐어요")
              : txt("안개를 보냈습니다")
            : a === "defend"
              ? txt("소속 진영에서 박자에 맞춰 인형을 누르세요")
              : txt("안개가 사라졌습니다"),
        );
        break;
      case "close":
        if (s.offer && ($("#rewardTimer") || $("[data-a=startMock]")))
          await api("skip", { target: s.offer.id });
        modal.close();
        return;
      case "home":
      case "results":
      case "board":
        await api("state");
        page = a;
        board = s.side === 0 ? 1 : 0;
        break;
      case "tab":
        board = i;
        await api("state");
        break;
      case "join":
        await api("join", { side: i });
        page = i ? "blue" : "red";
        selected = 0;
        nail = i && s.copy ? s.copy.n.findIndex((n) => n.left) : 0;
        break;
      case "copy":
        await api("copy");
        nail = 0;
        break;
      case "select":
        selected = i;
        nail = 0;
        break;
      case "nail":
        nail = i;
        break;
      case "draw":
        await api(a);
        selected = s.dolls.length - 1;
        nail = 0;
        break;
      case "slot": {
        const old = s.bag;
        await api(a);
        toast(r.nails[s.bag.findIndex((v, j) => v > old[j])] + txt(" 획득"));
        break;
      }
      case "place":
        await api(a, { doll: current().id, index: i });
        nail = current().n.length - 1;
        break;
      case "empty":
        return toast(
          txt("다른 인형에 박힌 못을 선택하거나 내일 무료 못을 받아 주세요."),
        );
      case "portrait":
      case "portrait-next":
        if (idMode || page !== "red" || !current()) return;
        if (a === "portrait-next") forgetPortrait();
        return editPortrait();
      case "edit":
        return edit();
      case "save":
        await api("tags", { doll: current().id, tags: choices() });
        const saved = savePreference(
          prefix() + current().id,
          JSON.stringify(
            [...modal.querySelectorAll("input")].map((x) => x.value),
          ),
        );
        modal.close();
        if (!saved)
          toast(txt("태그만 저장됐어요. 브라우저의 메모 저장이 차단됐습니다."));
        break;
      case "post":
        await api(a, { side: board, body: $("#message").value });
        break;
      case "block":
      case "report":
      case "hide":
      case "delete":
        await api(a, { target: arg });
        break;
      case "sound":
        if (!effects && !backing) {
          effects = 0.35;
          backing = 0.25;
          muted = false;
        } else muted = !muted;
        applyAudio();
        return;
      case "settings":
        show(
          txt("설정"),
          `<div class="levels">
          <label>${txt("효과음")} <input type="range" name="effects" min="0" max="1" step=".05" value="${effects}"><output>${Math.round(effects * 100)}%</output></label>
          <label>${txt("배경음악")} <input type="range" name="music" min="0" max="1" step=".05" value="${backing}"><output>${Math.round(backing * 100)}%</output></label>
          </div><p>${txt("인형 확률")} · ${r.materials.map((x, j) => x + " " + r.weights[j] + "%").join(" / ")}</p><p>${txt("못 확률")} · ${r.nails.map((x, j) => x + " " + r.lottery[j] + "%").join(" / ")}</p><p>${idMode ? `Maks. ${r.rate} ketukan/detik · Reset pukul 00.00 WIB` : `초당 최대 ${r.rate}회 집계 · 매일 자정 KST 갱신`}</p>${idMode ? `<label class="wrap">Suasana <select id="theme"><option value="night">Malam</option><option value="light" ${preference("idTheme") === "light" ? "selected" : ""}>Siang</option></select></label><label class="wrap">Zona waktu <select id="tz">${["WIB", "WITA", "WIT"].map((x) => `<option ${x === preference("idZone") ? "selected" : ""}>${x}</option>`).join("")}</select></label><p id="resetTime"></p>` : ""}<p>${s.solo ? txt("로컬 모드 · 이 컴퓨터에 게임 기록이 자동 저장됩니다. 메모는 지금 사용 중인 브라우저에 저장됩니다.") : txt("입장 코드를 보관해 주세요. 메모는 직접 삭제할 때까지 이 기기에 남습니다.")}</p>` +
            (portrait
              ? '<div class="wrap">' +
                btn("portrait-remove", "이 탭의 얼굴 지우기", "red") +
                "</div>"
              : "") +
            btn("clear", txt("이 기기의 내 메모 삭제")) +
            '<hr><div class="wrap">' +
            (s.solo ? "" : btn("logout", txt("로그아웃"))) +
            btn(
              "eraseAsk",
              s.privateBeta
                ? txt("이 게임 기록 삭제")
                : s.solo
                  ? txt("내 로컬 기록 삭제")
                  : txt("참여 종료 · 기록 삭제"),
              "red",
            ) +
            "</div>",
        );
        if (idMode) {
          $("#theme").onchange = () => {
            savePreference("idTheme", $("#theme").value);
            document.body.classList.toggle(
              "theme-light",
              preference("idTheme") === "light",
            );
          };
          const refreshZone = () => {
            const zone = $("#tz");
            $("#resetTime").textContent =
              "Akhir musim · Senin 0" +
              zone.selectedIndex +
              ".00 " +
              zone.value;
          };
          $("#tz").onchange = () => {
            savePreference("idZone", $("#tz").value);
            refreshZone();
          };
          refreshZone();
        }
        for (const slider of modal.querySelectorAll(".levels input"))
          slider.oninput = () => {
            unlock();
            const value = +slider.value;
            if (slider.name === "effects") effects = value;
            else backing = value;
            slider.nextElementSibling.textContent =
              Math.round(value * 100) + "%";
            muted = false;
            applyAudio();
          };
        return;
      case "clear":
        modal.close();
        toast(
          clearNotes(prefix())
            ? txt("메모를 삭제했습니다")
            : txt("브라우저에서 메모 삭제를 차단했습니다."),
        );
        break;
      case "logout":
        if (portrait) forgetPortrait();
        await api("logout");
        location.reload();
        return;
      case "eraseAsk":
        show(
          s.privateBeta
            ? txt("이 게임 기록을 삭제할까요?")
            : s.solo
              ? txt("내 로컬 기록을 삭제할까요?")
              : txt("참여를 종료할까요?"),
          (s.privateBeta
            ? "<p>" +
              txt(
                "현재 게임판의 진행 기록과 게시글, 이 브라우저의 내 메모가 삭제됩니다. 초대 코드와 다른 게임 기록은 유지됩니다. 삭제한 기록은 복구할 수 없습니다.",
              ) +
              "</p>"
            : s.solo
              ? txt(
                  "<p>이 컴퓨터에 저장한 개인 진행 기록, 게시글과 이 브라우저의 내 메모가 삭제됩니다. 진영 점수 합계는 유지됩니다. 복구할 수 없습니다.</p>",
                )
              : txt(
                  "<p>초대 코드가 폐기되고 서버의 내 진행 기록, 게시글, 이 브라우저의 내 메모가 삭제됩니다. 복구할 수 없습니다.</p><p>합산 점수와 이미 만들어진 익명 복제본은 유지됩니다. 다른 기기의 메모는 해당 기기에서 먼저 삭제해 주세요.</p>",
                )) +
            btn(
              "erase",
              s.solo || s.privateBeta
                ? txt("삭제하고 다시 시작")
                : txt("삭제하고 나가기"),
              "red",
            ),
        );
        return;
      case "erase": {
        const key = prefix();
        if (portrait) forgetPortrait();
        await api("erase");
        if (!clearNotes(key))
          window.alert(txt("브라우저에서 메모 삭제를 차단했습니다."));
        location.reload();
        return;
      }
    }
    render();
    if (["home", "board", "results", "join"].includes(a)) window.scrollTo(0, 0);
  } catch (e) {
    if (modal.open) modal.close();
    toast(e.message);
  } finally {
    busy = false;
  }
});
function disconnected() {
  if (!$("#entry")) {
    main.innerHTML = `<section class="panel">${txt("서버에 연결할 수 없습니다.")} <button class="btn">${txt("다시 시도")}</button></section>`;
    main.querySelector("button").onclick = () => location.reload();
  }
}
try {
  await enter();
} catch {
  disconnected();
}

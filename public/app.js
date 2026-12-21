import { strike, confirmed, nextReaction } from "./feedback.js";
import { landscape, doll } from "./art.js";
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
const names = ["저주술사", "정화의 사도"],
  titles = ["저주인형", "정화의 사도"];
const uuid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) =>
    x.toString(16).padStart(8, "0"),
  ).join("");
let s,
  r,
  page = "home",
  selected = 0,
  nail = 0,
  board = 0,
  pending = 0,
  busy = false,
  toastTimer,
  volume = Number(localStorage.volume ?? 0.35);
const current = () => (page === "blue" ? s.copy : s.dolls[selected]);
const prefix = () => "note-" + s.local + "-";
const notes = (d) =>
  JSON.parse(localStorage.getItem(prefix() + d.id) || '["",""]');
const tags = (d) => d.tags.map((x, i) => "#" + r.tags[i][x]).join(" ");
const hits = (d) => d.n.reduce((a, n) => a + n.h, 0);
const verdict = (x) =>
  x
    ? x.red === x.blue
      ? "균형의 날"
      : x.red > x.blue
        ? "저주의 날"
        : "정화의 날"
    : "아직 결산 기록이 없습니다";
function toast(t) {
  clearTimeout(toastTimer);
  $("[role=status]").textContent = t;
  toastTimer = setTimeout(() => ($("[role=status]").textContent = ""), 3000);
}
async function api(op, data = {}) {
  const id = uuid();
  const body = JSON.stringify({ op, id, w: s?.w, account: s?.local, ...data });
  let res, a;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetch("/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body,
        signal: AbortSignal.timeout(8000),
      });
      a = await res.json();
      break;
    } catch {
      if (attempt || !["hit", "pull", "state"].includes(op))
        throw Error("연결을 확인한 후 다시 시도해 주세요.");
    }
  }
  if (res.status === 401 && op !== "login") {
    gate();
    throw Error("초대 코드로 입장해 주세요");
  }
  if (res.status === 409) location.reload();
  if (a.error) {
    if (a.error.startsWith("새 시즌")) location.reload();
    throw Error(a.error);
  }
  if (["login", "logout", "erase"].includes(op)) return;
  if (a.compact) {
    s = { ...s, ...a };
    return;
  }
  if (s && s.w !== a.w) {
    selected = 0;
    nail = 0;
    page = "home";
  }
  s = a;
  r = a.rules;
  return id;
}
function gate() {
  if (modal.open) modal.close();
  s = null;
  pending = 0;
  selected = 0;
  nail = 0;
  page = "home";
  $("#bar").innerHTML =
    '<div class="brand">' +
    icon("logo") +
    "인연록</div><small>비공개 테스트</small>";
  main.innerHTML = `<section class="gate">
    <div class="gate-scene">${landscape(0, "gateSky")}${doll({ m: 0, n: [] }, 0, "intro", 0.045)}</div>
    <form id="entry">
      <h1>의식의 뜰</h1>
      <p>인형에 못을 박거나, 누군가의 인형에서 못을 뽑아 정화해 보세요.</p>
      <label for="code">개인 초대 코드</label>
      <input id="code" required type="password" autocomplete="current-password" maxlength="64" placeholder="전달받은 코드를 붙여넣으세요">
      <button class="cta" type="submit">입장하기</button>
      <div id="warning" role="alert"></div>
      <small>같은 코드로 다시 입장하면 이어서 플레이할 수 있습니다. 다른 사람에게 코드를 공유하지 마세요.</small>
      <details><summary>테스트 및 개인정보 안내</summary>
        <p>광고와 결제는 없습니다. 로그인 쿠키는 7일간 유지됩니다. 초대 번호에 연결된 플레이 기록과 게시글을 서버에 저장합니다. 게시글은 참여자에게 공개됩니다. 실명이나 연락처는 입력하지 마세요.</p>
        <p>비공개 메모는 현재 브라우저에만 남습니다. 주간 진행도와 게시글은 월요일 0시(한국 시간)에 초기화되고, 개인 결과는 다음 주까지 보관합니다. 설정에서 기록과 코드를 삭제할 수 있습니다. 자동 백업에는 최대 7일간 남을 수 있습니다. 문의는 초대장을 보낸 운영자에게 해 주세요.</p>
      </details>
    </form></section>`;
  $("#entry").onsubmit = async (e) => {
    e.preventDefault();
    const button = e.target.querySelector("button");
    button.disabled = true;
    try {
      await api("login", { code: $("#code").value });
      await api("state");
      render();
    } catch (err) {
      if ($("#warning")) $("#warning").textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
}

function bar() {
  $("#bar").innerHTML =
    `<button class="brand" data-a="home">${icon("logo")}인연록</button><nav>${["home", "results", "board"].map((x, i) => `<button data-a="${x}" class="${page === x || (!i && ["red", "blue"].includes(page)) ? "on" : ""}">${["의식의 뜰", "주간 결산", "진영 게시판"][i]}</button>`).join("")}</nav><div class="tools"><button data-a="sound" aria-label="소리 전환">${icon(volume ? "sound" : "mute")}</button><button data-a="settings" aria-label="설정">${icon("settings")}</button></div>`;
}
function timer() {
  const t = $("#time");
  if (!t) return;
  const min = Math.max(0, Math.floor((s.end - Date.now()) / 60000));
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
    `<b class="${i ? "blue" : "red"}">${icon(i ? "lotus" : "hammer")}${names[i]} <strong>${i ? 100 - score : score}%</strong> <small>${(i ? s.blue : s.red).toLocaleString()} P</small></b>`;
  return `<section class="panel season"><div class="center">이번 주 진영 대결 <span class="timer">${icon("clock")} <span id="time"></span></span></div><div class="balance">${team(0)}${team(1)}</div><div class="track"><i style="width:${score}%"></i></div></section>`;
}
function home() {
  return (
    season() +
    '<div class="cards">' +
    titles
      .map(
        (title, i) =>
          `<button class="card ${i ? "cool" : ""}" data-a="join:${i}">${landscape(i, "sky" + i)}${doll(
            {
              m: i ? 2 : 0,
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
          )}<div class="copy"><h2>${title}</h2><p>${i ? "익명의 인형에서 못을 뽑아 정화하세요" : "인형에 못을 박아 저주를 쌓으세요"}</p><span class="cta">${icon(i ? "lotus" : "hammer")}${i ? "정화 시작" : "저주 시작"}</span></div></button>`,
      )
      .join("") +
    `</div><button class="last" style="width:100%" data-a="results">${icon("trophy")} 지난주 결과　${verdict(s.prev)} ›</button>`
  );
}
function figure(d, blue) {
  const rate = r.depthRate / r.difficulty[d.m];
  return doll(d, blue, "play", rate, r.power);
}
function playing() {
  const blue = page === "blue",
    d = current(),
    n = d?.n[nail],
    done = blue && d && !d.n.some((x) => x.left);
  const total = d ? hits(d) : 0;
  const nextMark = nextReaction(total);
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
  const noTarget = blue && !d && !s.counts.some(Boolean);
  const title = noTarget
    ? "저주인형으로 이동"
    : blue
      ? done
        ? "다음 복제본 받기"
        : d
          ? "못 뽑기"
          : "복제본 받기"
      : n
        ? "망치질"
        : available >= 0
          ? r.nails[available] + " 놓기"
          : s.slot
            ? "오늘의 못 뽑기"
            : "못이 없습니다";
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
            : "empty";
  const note = !blue ? notes(d).filter(Boolean).join(" · ") : "";
  return `<div class="play"><div class="card ${blue ? "cool" : ""}">${landscape(+blue, "play")}
 <button class="hit" data-a="${action}">${figure(d || { m: 2, n: [] }, blue)}<span class="stage">${blue ? "익명 복제본 · " + s.clean + "개 정화" : r.materials[d.m] + " · " + Math.floor(total / 1000) + "단계"}</span>
 ${note ? '<span class="note">' + esc(note) + "</span>" : ""}
 <div class="copy"><strong id="counter">${blue ? (done ? "정화 완료" : n ? n.total - n.left + " / " + n.total : "정화의 사도") : total + " 회"}</strong>
 <p>${blue ? (d ? "정화 집게 · 원본은 그대로 유지됩니다" : noTarget ? "아직 정화할 못이 없어요. 먼저 못을 박아 보세요." : "복제본을 받고 인형을 눌러 보세요") : "다음 변화까지 " + (nextMark - total) + "회"}</p>
 <span class="cta">${icon(blue && !noTarget ? "lotus" : "hammer")}${title}</span></div></button><div aria-hidden="true" class="effects"></div></div>
 <section class="panel ${blue ? "cool" : ""}"><div class="row"><h3>${titles[+blue]}</h3>${btn("home", "뜰로 돌아가기")}</div>
 ${blue ? "<p>다른 인형이 없으면 내 인형을 복제합니다. 못이 하나도 없을 땐 저주인형을 먼저 한 번 두드려 보세요.</p>" : `<div class="wrap">${s.dolls.map((x, i) => btn("select:" + i, i + 1 + " " + r.materials[x.m], i === selected ? "active" : "")).join("")}${btn("draw", "＋ 뽑기 (" + s.free + ")", "", !s.free || s.dolls.length >= s.cap)}</div><small>보관함 ${s.dolls.length} / ${s.cap} · 첫 입장 시 1개 자동 지급</small>`}
 ${
   d
     ? `<hr><b>${tags(d)}</b>${blue ? "" : `<p>🔒 ${notes(d).filter(Boolean).map(esc).join(" · ") || "비공개 메모 없음"}</p>${btn("edit", "태그 · 메모 편집")}`}
 <hr><h3>${blue ? "남은 못" : "배치한 못"} · ${blue ? d.n.filter((x) => x.left).length : d.n.length + " / 5"}</h3>
 <div class="wrap">${d.n.map((x, i) => (x.left === 0 ? "" : btn("nail:" + i, i + 1 + " " + r.nails[x.t], i === nail ? "active" : ""))).join("")}</div>
 ${n && !done ? `<div class="row"><span>${blue ? "제거 진행" : "타격 " + n.h + "회 · 깊이"}</span><b>${pct}%</b></div><progress value="${pct}" max="100"></progress>` : "<p>" + (blue ? "다음 복제본을 받을 수 있어요." : "못을 선택한 뒤 인형을 눌러 주세요.") + "</p>"}`
     : ""
 }
 ${
   blue
     ? noTarget
       ? btn("join:1", "정화할 인형 다시 찾기")
       : btn("join:0", "저주인형으로 이동")
     : `<hr><h3>못 놓기</h3><div class="wrap">${s.bag.map((x, i) => btn("place:" + i, r.nails[i] + " × " + x, "", !x || d.n.length >= 5)).join("")}</div>
 <small>매일 일반 못 1개 · 정화의 못은 표정만 바꿉니다.</small><div class="wrap">${btn("slot", s.slot ? "오늘의 못 뽑기" : "뽑기 완료", "", !s.slot)}</div>`
 }
 </section></div>`;
}
function results() {
  const prev = s.prev;
  return (
    season() +
    `<section class="panel"><h2>지난주 진영 · ${verdict(prev)}</h2>${prev ? "저주 " + prev.red + " P · 정화 " + prev.blue + " P" : ""}<hr><h3>나의 지난주 저주</h3>
 ${prev?.result.flatMap((q, i) => q.mine.map((x) => `<p>인형 ${x.number} · #${r.tags[3][i]} · 가중치 ${x.score.toFixed(2)} · ${x.win ? "발동! 운명의 장난이 시작됩니다." : "빗나감! 담당 악마가 서류를 반려했습니다."}</p>`)).join("") || "지난주 신청 내역이 없습니다."}
 <hr><h3>이번 주 결과별 신청</h3>${r.quotas.map((x, i) => `<p>#${r.tags[3][i]}　신청 ${s.counts[i]} · 기본 총량 ${x}</p>`).join("")}
 <p>한 번이라도 타격한 인형마다 한 건씩 신청합니다. 재질과 못, 타격 수를 반영한 가중 추첨이며 총량은 개인 확률이 아닙니다.</p>
 <small>매주 월요일 0시 KST 결산 후 인형, 못, 복제본, 게시글이 초기화됩니다.</small></section>`
  );
}
function bulletin() {
  const allowed = s.side !== null && board !== s.side && !s.posted;
  return `<section class="panel"><h2>진영 게시판</h2><div class="wrap">${names.map((x, i) => btn("tab:" + i, x, i === board ? "active" : "")).join("")}</div>
 <p>${s.side === null ? "먼저 뜰에서 진영을 선택하세요." : "오늘의 첫 진영 · " + names[s.side] + "　" + (s.posted ? "오늘 작성 완료" : "상대 게시판에 하루 한 번만 작성할 수 있습니다.")}</p>
 ${allowed ? `<input type="text" id="message" placeholder="실명과 개인정보 없이 응원 한마디" maxlength="${r.commentLimit}">${btn("post", "등록", "primary")}` : ""}<hr>
 ${
   s.comments
     .filter((x) => x.side === board)
     .map(
       (x) =>
         `<article>${esc(x.body)}<div class="wrap">${x.mine ? btn("delete:" + x.id, "삭제") : btn("report:" + x.id, "신고") + btn("hide:" + x.id, "숨김")}</div></article>`,
     )
     .join("") || "아직 게시글이 없습니다."
 }</section>`;
}
function render() {
  bar();
  main.innerHTML = {
    home,
    results,
    board: bulletin,
    red: playing,
    blue: playing,
  }[page]();
  timer();
}
function show(title, html) {
  modal.onchange = null;
  modal.innerHTML = `<div class="row"><h2>${title}</h2><button data-a="close" class="round" aria-label="닫기">✕</button></div>${html}`;
  modal.showModal();
}
function edit() {
  const d = current();
  show(
    "저주 기록",
    r.tags
      .map(
        (list, i) =>
          `<label>${["대상", "사유", "행위", "결과"][i]} <select>${list.map((v, j) => `<option value="${j}" ${d.tags[i] === j ? "selected" : ""}>#${v}</option>`).join("")}</select></label> ${i < 2 ? `<input type="text" maxlength="36" aria-label="비공개 ${i + 1}" placeholder="[나만 보는 메모]" value="${esc(notes(d)[i]).replaceAll('"', "&quot;")}">` : ""}`,
      )
      .join("") +
      `<p>공개 미리보기</p><b id="preview">${tags(d)}</b><p>메모는 이 브라우저에만 보관됩니다. 공유 기기에서는 입력에 주의하세요.</p>` +
      btn("save", "저장", "primary"),
  );
  modal.onchange = () =>
    ($("#preview").textContent = tags({ tags: choices() }));
}
const choices = () =>
  [...modal.querySelectorAll("select")].map((x) => +x.value);
function updatePlay() {
  const template = document.createElement("template");
  template.innerHTML = playing();
  const next = template.content.querySelector(".hit");
  const hit = $(".hit");
  hit.dataset.a = next.dataset.a;
  const figure = hit.querySelector(".figure");
  figure.innerHTML = next.querySelector(".figure").innerHTML;
  next.querySelector(".figure").remove();
  for (const child of [...hit.children]) if (child !== figure) child.remove();
  hit.append(...next.childNodes);
  $(".play .panel").replaceWith(template.content.querySelector(".panel"));
}
// Count acknowledged batches over the last second so a rapid burst cannot
// cause the server to discard a whole group of otherwise valid strikes.
let recentBatches = [];
// Refresh old tabs at the KST day boundary before a new action.
setInterval(async () => {
  if (!s || busy || saving || pending || document.hidden || modal.open) return;
  const day = Math.floor((Date.now() + 9 * 3600000) / 86400000);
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
  completedAt = -Infinity;
function displayPending() {
  const d = current(),
    n = d.n[nail];
  if (!n) return;
  const unconfirmed = pending + inFlight;
  $("#counter").textContent =
    page === "blue"
      ? n.total - n.left + unconfirmed + " / " + n.total
      : hits(d) + unconfirmed + " 회";
}
// Only one batch can update the active doll at a time. A navigation
// request locks new input, then waits for both the current and queued hits.
let saving = null;
function flush() {
  if (saving) return saving;
  if (!pending || !s) return;
  saving = sendBatch().finally(() => {
    saving = null;
    if (!busy && document.hidden && pending) flush();
  });
  return saving;
}
async function sendBatch() {
  inFlight = pending;
  const count = pending;
  pending = 0;
  try {
    await api(page === "blue" ? "pull" : "hit", {
      count,
      doll: current().id,
      index: nail,
    });
    recentBatches.push({ at: performance.now(), count });
    if (page === "blue" && !current().n[nail].left) {
      nail = current().n.findIndex((x) => x.left);
      pending = 0;
    }
    inFlight = 0;
    updatePlay();
    const done = page === "blue" && nail === -1;
    if (done) completedAt = performance.now();
    confirmed($(".hit"), current(), page === "blue", count, done, volume);
    if (pending) displayPending();
  } catch (e) {
    toast(e.message);
    if (s && $(".hit")) updatePlay();
  } finally {
    inFlight = 0;
  }
}
setInterval(flush, 320);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flush();
});
setInterval(timer, 10000);
modal.oncancel = (e) => {
  e.preventDefault();
  modal.querySelector("[data-a=close]").click();
};
document.addEventListener("click", async (e) => {
  const target = e.target.closest("[data-a]");
  if (!target) return;
  const [a, arg] = target.dataset.a.split(":"),
    i = +arg;
  if (a === "strike") {
    if (busy) return;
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
    pending++;
    displayPending();
    const progress = blue
      ? (n.total - n.left + pending + inFlight) / n.total
      : 1 -
        Math.exp(
          (-r.depthRate * r.power[n.t] * (n.h + pending + inFlight)) /
            r.difficulty[d.m],
        );
    strike(target, nail, d, volume, blue, progress);
    if (
      e.pointerType === "touch" &&
      volume &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      navigator.vibrate?.(blue ? 5 : 9);
    return;
  }
  if (busy || (a === "copy" && performance.now() - completedAt < 900)) return;
  busy = true;
  try {
    if (saving) await saving;
    if (pending) await flush();
    if (!s) return;
    switch (a) {
      case "close":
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
        toast(r.nails[s.bag.findIndex((v, j) => v > old[j])] + " 획득");
        break;
      }
      case "place":
        await api(a, { doll: current().id, index: i });
        nail = current().n.length - 1;
        break;
      case "empty":
        return toast(
          "다른 인형에 박힌 못을 선택하거나 내일 무료 못을 받아 주세요.",
        );
      case "edit":
        return edit();
      case "save":
        await api("tags", { doll: current().id, tags: choices() });
        localStorage.setItem(
          prefix() + current().id,
          JSON.stringify(
            [...modal.querySelectorAll("input")].map((x) => x.value),
          ),
        );
        modal.close();
        break;
      case "post":
        await api(a, { side: board, body: $("#message").value });
        break;
      case "report":
      case "hide":
      case "delete":
        await api(a, { target: arg });
        break;
      case "sound":
        volume = volume ? 0 : 0.35;
        localStorage.volume = volume;
        break;
      case "settings":
        show(
          "설정",
          `<p>효과음 <input type="range" min="0" max="1" step=".05" value="${volume}" aria-label="음량"></p><p>인형 확률 · ${r.materials.map((x, j) => x + " " + r.weights[j] + "%").join(" / ")}</p><p>못 확률 · ${r.nails.map((x, j) => x + " " + r.lottery[j] + "%").join(" / ")}</p><p>초당 최대 ${r.rate}회 집계 · 매일 자정 KST 갱신</p><p>입장 코드를 보관해 주세요. 메모는 직접 삭제할 때까지 이 기기에 남습니다.</p>` +
            btn("clear", "이 기기의 내 메모 삭제") +
            '<hr><div class="wrap">' +
            btn("logout", "로그아웃") +
            btn("eraseAsk", "참여 종료 · 기록 삭제", "red") +
            "</div>",
        );
        modal.querySelector("input").oninput = (e) => {
          volume = +e.target.value;
          localStorage.volume = volume;
          bar();
        };
        return;
      case "clear":
        Object.keys(localStorage)
          .filter((x) => x.startsWith(prefix()))
          .forEach((x) => localStorage.removeItem(x));
        modal.close();
        toast("메모를 삭제했습니다");
        break;
      case "logout":
        await api("logout");
        location.reload();
        return;
      case "eraseAsk":
        show(
          "참여를 종료할까요?",
          "<p>초대 코드가 폐기되고 서버의 내 진행 기록, 게시글, 이 브라우저의 내 메모가 삭제됩니다. 복구할 수 없습니다.</p><p>합산 점수와 이미 만들어진 익명 복제본은 유지됩니다. 다른 기기의 메모는 해당 기기에서 먼저 삭제해 주세요.</p>" +
            btn("erase", "삭제하고 나가기", "red"),
        );
        return;
      case "erase": {
        const key = prefix();
        await api("erase");
        Object.keys(localStorage)
          .filter((x) => x.startsWith(key))
          .forEach((x) => localStorage.removeItem(x));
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
try {
  await api("state");
  render();
} catch (e) {
  if (!$("#entry")) {
    main.innerHTML =
      '<section class="panel">서버에 연결할 수 없습니다. <button class="btn">다시 시도</button></section>';
    main.querySelector("button").onclick = () => location.reload();
  }
}

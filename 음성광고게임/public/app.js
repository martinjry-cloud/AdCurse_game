import { scene, icon } from "./art.js";
import { canListen, speak, stop, listen, command } from "./voice.js";
import { playAd, quizPath } from "./ads.js";

const app = document.getElementById("app"),
  modal = document.getElementById("modal");
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const btn = (action, label, symbol, style = "") =>
  `<button type="button" data-a="${action}" class="${style}">${symbol ? icon(symbol) : ""}${label}</button>`;
const small = (action, label, symbol) =>
  `<button type="button" class="small" data-a="${action}" aria-label="${label}" title="${label}">${icon(symbol)}</button>`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const uuid = () =>
  crypto.randomUUID?.() ||
  Array.from(crypto.getRandomValues(new Uint8Array(20)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
let profile = {},
  round,
  feedback,
  audio,
  stage = "home",
  busy = false,
  voice = false,
  sound = true,
  generation = 0,
  notice = "",
  retryAction = null,
  cancelAd = null,
  paused = false;
const path = (op) => "/v1/game-sessions/" + round.id + "/" + op;
async function post(url, data = {}, keepalive = false) {
  // Only replay gameplay writes covered by the game server's action ledger.
  // Invitations, ad consent, microphone access and deletion are never replayed.
  const safe = data.id && !data.event;
  const body = JSON.stringify(data);
  let json;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(quizPath(url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive,
        signal: AbortSignal.timeout(safe ? 4500 : 9000),
      });
      if (!response.ok && response.status < 500) {
        const error = await response.json().catch(() => ({}));
        throw Object.assign(Error(error.error || "Permintaan gagal."), {
          status: response.status,
        });
      }
      if (!response.ok) throw Error();
      json = await response.json();
      break;
    } catch (error) {
      if (error.status) throw error;
      if (!safe || attempt || document.hidden)
        throw Object.assign(Error("Periksa koneksi ke server game."), {
          offline: true,
        });
      status("Menyambung kembali…");
      await wait(450);
    }
  }
  const { round, profile, audio, feedback } = json;
  const invalid = () => {
    throw Error("Data tidak valid.");
  };
  if (profile && ![profile.best, profile.tickets].every(Number.isSafeInteger))
    invalid();
  if (
    round &&
    (![round.turn, round.total, round.score, round.seconds ?? 0].every(
      Number.isSafeInteger,
    ) ||
      !Array.isArray(round.marks) ||
      !round.marks.every((key) => ["hit", "miss", "skip"].includes(key)) ||
      !/^[0-9a-f-]{36}$/.test(round.id))
  )
    invalid();
  if (
    audio?.status === "RESERVED" &&
    (!Number.isSafeInteger(audio.duration_ms) ||
      audio.duration_ms < 1000 ||
      audio.duration_ms > 15000 ||
      !audio.media_url)
  )
    invalid();
  if (
    audio?.media_url &&
    !/^\/v1\/audio-media\/[0-9a-f]{64}$/.test(audio.media_url)
  )
    invalid();
  if (
    [round?.code, feedback?.code].some(
      (code) => code != null && !/^[A-Za-z0-9]+$/.test(code),
    )
  )
    invalid();
  return json;
}
function set(data) {
  round = data.round;
  feedback = data.feedback;
  profile = data.profile;
  audio = data.audio;
  stage = !round
    ? "home"
    : feedback
      ? "feedback"
      : round.status === "RESULT"
        ? "result"
        : "question";
}
function halt() {
  generation++;
  stop();
}
function micControl() {
  return btn(
    "voice",
    voice ? "Matikan mikrofon" : "Mode suara",
    "mic",
    voice ? "light active" : "light",
  );
}
function stats() {
  return `<div class="stats"><span>${icon("star")} Terbaik <b>${profile.best}/5</b></span><span>${icon("ticket")} Tiket <b>${profile.tickets}</b></span></div>`;
}
function marks() {
  return `<div class="marks" aria-label="Skor ${round.score} dari 5">${Array.from({ length: 5 }, (_, i) => `<span class="${round.marks[i] || ""}">${round.marks[i] ? icon(round.marks[i] === "hit" ? "yes" : "no") : i + 1}</span>`).join("")}</div>`;
}
function bonus() {
  return profile.tickets
    ? btn(
        "bonus",
        "Main bonus alam (" + profile.tickets + ")",
        "ticket",
        "gold",
      )
    : "";
}
function content() {
  if (stage === "home")
    return `<h1>Benar<br><em>atau</em> Salah<span>?</span></h1>
    <p>Tebak 5 pernyataan bersama Kiko.<br>Jawab dengan suara atau ketukan.</p>
    <div class="actions">${btn("start", "Mulai main", "play", "gold")}${bonus()}${micControl()}</div>${stats()}`;
  if (stage === "question")
    return `<div class="eyebrow">${round.bonus ? "Bonus alam" : "Benar atau salah?"} · ${round.turn}/5</div>
    ${marks()}<h2>${escape(round.prompt)}</h2>
    <div class="answers">${btn("yes", "Benar", "yes", "green")}${btn("no", "Salah", "no", "coral")}</div>
    <div class="links">${btn("repeat", "Ulangi", "replay")}${btn("skip", "Lewati", "next")}</div>${micControl()}`;
  if (stage === "feedback")
    return `${marks()}<h2>${feedback.correct ? "Tepat!" : feedback.skipped ? "Dilewati" : "Belum tepat"}</h2>
    <p>Jawaban · <b>${feedback.answer === "BENAR" ? "Benar" : "Salah"}</b><br>${escape(feedback.explanation)}</p>
    ${btn("next", feedback.turn === 5 ? "Lihat hasil" : "Soal berikutnya", "next", "gold")}
    <div class="links">${btn("repeat", "Ulangi", "replay")}${btn("report", "Laporkan soal")}</div>`;
  if (stage === "result") {
    const status = audio?.status || "AVAILABLE";
    const message = {
      REWARDED: "Tiket bonus alam diterima!",
      PENDING: "Bonus sedang diperiksa. Kamu boleh main lagi.",
      NO_FILL: "Iklan belum tersedia. Kamu tetap bisa main.",
      DECLINED: "Iklan dilewati.",
      CANCELLED: "Iklan dihentikan.",
    }[status];
    return `<div class="eyebrow">${round.bonus ? "Bonus alam" : "Ronde selesai"} · ${round.seconds} detik</div>
      <h2>${round.score === 5 ? "Sempurna!" : round.score >= 3 ? "Bagus sekali!" : "Terus berlatih!"}<br><strong>${round.score}/5</strong></h2>
      ${marks()}${message ? `<p>${message}</p>` : ""}
      <div class="actions">${btn("start", "Main lagi", "replay", "gold")}${bonus()}
      ${round.bonus ? "" : status === "PENDING" ? btn("verify", "Periksa bonus", "ticket") : ["AVAILABLE", "OFFERED"].includes(status) ? btn("offer", "Bonus alam · Iklan", "ticket") : ""}
      ${btn("home", "Kembali ke awal", null, "plain")}</div>${stats()}`;
  }
  if (stage === "offer")
    return `<div class="eyebrow">Iklan uji coba</div><h2>Satu tiket bonus alam</h2>
    <p>Dengarkan iklan suara selama ${Math.ceil(audio.duration_ms / 1000)} detik sampai selesai untuk 1 ronde bonus. Mikrofon akan dimatikan.</p>
    <div class="actions">${btn("accept", "Ya, dengarkan", "sound", "gold")}${btn("decline", "Tidak, terima kasih")}</div>`;
  if (stage === "playing")
    return `<div class="eyebrow">Iklan uji coba</div><h2>${Math.ceil(audio.duration_ms / 1000)} detik</h2>
    <progress max="1" value="0"></progress><p>Mikrofon mati</p>${btn("cancel", "Hentikan iklan", "no", "coral")}`;
}
function render() {
  app.className =
    stage + (stage === "feedback" && feedback.correct ? " correct" : "");
  const brand = `<i>${icon("logo")}</i>Kuis Kicau`;
  const heading = location.pathname.startsWith("/quiz/")
    ? `<a href="/" class="brand" title="Pilih permainan" aria-label="Kembali ke pilihan permainan">${brand}</a>`
    : `<div class="brand">${brand}</div>`;
  app.innerHTML = `<header>${heading}<nav>
    ${stage === "playing" ? "" : small("sound", sound ? "Matikan suara" : "Aktifkan suara", sound ? "sound" : "muted") + small("info", "Cara bermain", "info")}
    ${["question", "feedback"].includes(stage) ? small("pause", "Jeda", "pause") : ""}</nav></header>
    <main><div class="illustration">${scene}</div><section><div id="notice" role="status">${escape(notice)}</div>${content()}</section></main>
    <footer><span>Bahasa Indonesia</span><span>Mode uji coba</span></footer>`;
  if (paused) pauseDialog();
}
function dialog(title, body) {
  status("");
  modal.innerHTML = `<h2 id="modalTitle">${title}</h2>${body}`;
  if (!modal.open) modal.showModal();
}
function pauseDialog() {
  dialog(
    "Dijeda",
    `<p>${stage === "question" ? `Soal ${round.turn} dari ${round.total} · Skor ${round.score}<br>` : ""}Suara dan mikrofon berhenti.</p><div class="actions">${btn("resume", "Lanjutkan", "play", "gold")}${btn("exit", "Akhiri ronde")}</div>`,
  );
}
function status(message) {
  const el = document.getElementById("notice");
  if (el) el.textContent = message;
}
function interrupted() {
  halt();
  if (cancelAd) {
    cancelAd();
    return;
  }
  // Invalidate any pending offer prompt. An interruption can never stand in
  // for consent. Resume is explicit, with touch-only confirmation on offers.
  if (stage === "offer") voice = false;
  if (busy || voice || ["question", "feedback", "offer"].includes(stage)) {
    paused = true;
    if (busy) status("Menjeda…");
    else if (!modal.open) pauseDialog();
  }
}
window.pauseSuara = interrupted;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) interrupted();
});
window.addEventListener("pagehide", interrupted);
modal.addEventListener("cancel", (e) => {
  e.preventDefault();
  if (modal.querySelector('[data-a="reload"]')) return;
  if (paused) pauseDialog();
  else act("close");
});
function narration() {
  if (stage === "home")
    return [["Siap bermain? Katakan Mulai untuk bermain.", "welcome"]];
  if (stage === "question")
    return [[round.prompt + " Benar atau salah?", round.code + "-q"]];
  if (stage === "feedback")
    return [
      feedback.skipped
        ? ["Dilewati.", "skip"]
        : feedback.correct
          ? ["Tepat!", "correct"]
          : ["Belum tepat.", "wrong"],
      [feedback.explanation, feedback.code + "-a"],
    ];
  if (stage === "result") {
    const status = audio?.status;
    if (status === "PENDING")
      return [["Iklan selesai. Bonus sedang diperiksa.", "pending"]];
    if (status === "CANCELLED") return [["Iklan dihentikan.", "cancel"]];
    if (status === "REWARDED")
      return [["Satu ronde bonus siap dimainkan!", "prize"]];
    if (status === "NO_FILL") return [["Iklan belum tersedia.", "nofill"]];
    if (status === "DECLINED") return [["Tidak masalah.", "decline"]];
    return [
      [
        `Skor kamu ${round.score} dari lima. Katakan Mulai untuk main lagi.${round.bonus ? "" : " Atau Bonus untuk tawaran sponsor."}`,
        "score" + round.score,
      ],
    ];
  }
  if (stage === "offer")
    return [
      [
        `Dengarkan iklan suara ${Math.ceil(audio.duration_ms / 1000)} detik untuk satu ronde bonus? Katakan ya atau tidak.`,
        audio.duration_ms === 3000 ? "offer" : "offer-any",
      ],
    ];
  return [];
}
async function narrate(retry = false) {
  halt();
  const id = generation;
  const valid = () =>
    generation === id && !document.hidden && !paused && !modal.open;
  if (!sound || !valid() || stage === "playing") return;
  for (const [text, key] of retry
    ? [["Katakan benar atau salah.", "retry"]]
    : narration()) {
    status("Kiko berbicara…");
    const { error } = await speak(text, key);
    if (!valid()) return;
    if (error) {
      voice = false;
      notice = "Audio tidak tersedia. Gunakan tombol.";
      render();
      return;
    }
  }
  status("");
  if (!voice) return;
  await wait(300);
  if (!valid()) return;
  if (stage === "feedback") return act("next");
  status(
    "Mendengarkan · " +
      {
        home: "Mulai",
        question: "Benar / Salah",
        offer: "Ya / Tidak",
        result: "Mulai / Berhenti",
      }[stage],
  );
  const result = await listen();
  if (!valid()) return;
  stop();
  const action = command(stage, result);
  if (
    action &&
    (["pause", "repeat"].includes(action) ||
      app.querySelector('[data-a="' + action + '"]'))
  )
    return act(action, "VOICE");
  if (
    result.error &&
    !["timeout", "no-speech", "NO_MATCH", "TIMEOUT"].includes(result.error)
  ) {
    voice = false;
    notice = "Mikrofon tidak tersedia. Gunakan tombol.";
    render();
  } else if (stage === "question") {
    if (!retry) return narrate(true);
    act("skip", "VOICE");
  } else {
    voice = false;
    notice = "Belum terdengar jelas. Gunakan tombol.";
    render();
  }
}
async function adEvent(event, data = {}, method = "SCREEN") {
  const current = round.id;
  const response = await post(
    path("ad-offers"),
    {
      event,
      id: uuid(),
      target: audio?.id,
      version: audio?.version,
      method,
      ...data,
    },
    event === "CANCEL",
  ).catch((error) => {
    // The server may already have accepted COMPLETE. A lost response is
    // ambiguous: only a status query or signed callback can resolve it.
    if (event !== "COMPLETE" || !error.offline) throw error;
    return { audio: { ...audio, status: "PENDING" }, profile };
  });
  if (current !== round?.id) return;
  if (
    event === "STATUS" &&
    ["PLAYING", "RESERVED"].includes(response.audio?.status)
  ) {
    // A previous COMPLETE never reached the server. Stop the abandoned
    // playback instead of restarting audio or inventing a completion.
    return adEvent("CANCEL");
  }
  if (
    ["START", "PROGRESS"].includes(event) &&
    response.audio?.status !== "PLAYING"
  )
    throw Error("Iklan dihentikan.");
  if (
    event === "CANCEL" ||
    stage !== "playing" ||
    !["START", "PROGRESS"].includes(event)
  ) {
    audio = response.audio;
    profile = response.profile;
  }
  return response.audio;
}
async function verify(announce = true) {
  const id = generation;
  for (let i = 0; i < 5 && audio?.status === "PENDING"; i++) {
    await wait(1400);
    if (generation !== id || document.hidden) return;
    try {
      await adEvent("STATUS");
    } catch {
      if (generation !== id) return;
      status("Belum terhubung. Bonus bisa diperiksa lagi.");
      continue;
    }
    if (generation !== id) return;
    render();
    if (announce && audio.status === "REWARDED") narrate();
  }
}
async function act(action, method = "SCREEN", requestId = uuid()) {
  if (action === "retry") {
    if (!retryAction || busy) return;
    const saved = retryAction;
    return act(saved.action, saved.method, saved.requestId);
  }
  if (action === "cancel") {
    cancelAd?.();
    return;
  }
  if (action === "pause") {
    interrupted();
    return;
  }
  if (busy || stage === "playing" || document.hidden) return;
  if (
    paused &&
    !["resume", "exit", "reload", "close"].includes(action) &&
    !retryAction
  ) {
    pauseDialog();
    return;
  }
  halt();
  busy = true;
  retryAction = null;
  const working = setTimeout(() => status("Menyambung ke server…"), 650);
  notice = "";
  if (modal.open) modal.close();
  try {
    switch (action) {
      case "info":
        return dialog(
          "Cara bermain",
          `<p>Jawab 5 soal benar atau salah. Tiap jawaban tepat bernilai satu. Ronde biasa selalu gratis.</p><p>Dalam mode suara, tunggu “Mendengarkan”. Katakan “ulangi”, “lewati”, atau “berhenti” untuk jeda.</p><p>Sesi tamu, riwayat jawaban dan tiket disimpan selama 30 hari di server game. Tidak ada uang asli.</p><div class="actions">${btn("close", "Kembali", null, "gold")}${btn("delete", "Hapus data tamu", null, "plain")}</div>`,
        );
      case "delete":
        return dialog(
          "Hapus data?",
          `<p>Riwayat, tiket bonus dan sesi tamu ini akan dihapus permanen.</p><div class="actions">${btn("close", "Batal")}${btn("erase", "Ya, hapus", null, "coral")}</div>`,
        );
      case "erase":
        await post("/v1/me/deletion-request", { confirm: true });
        round = audio = feedback = null;
        paused = false;
        stage = "home";
        app.innerHTML =
          "<main><section><h2>Data dihapus</h2>" +
          btn("reload", "Mulai sesi baru", "play", "gold") +
          "</section></main>";
        voice = false;
        return;
      case "voice":
        if (voice) {
          voice = false;
          render();
          return;
        }
        return dialog(
          "Mode suara",
          `<p>Layar harus tetap menyala. Tunggu “Mendengarkan”, lalu katakan “Mulai”, “Benar” atau “Salah”.</p><p>Mikrofon aktif saat giliranmu. Penyedia pengenalan suara perangkat mungkin mengirim audio ke servernya. Server game hanya menerima pilihan jawaban.</p><p>Gunakan saat duduk, jangan sambil berkendara.</p><div class="actions">${canListen() ? btn("allowVoice", "Setuju dan aktifkan", "mic", "gold") : "<p>Mikrofon tidak tersedia di sini.</p>"}${btn("close", "Pakai tombol")}</div>`,
        );
      case "allowVoice":
        sound = voice = true;
        break;
      case "close":
        if (paused) return pauseDialog();
        render();
        if (voice) narrate();
        return;
      case "sound":
        sound = !sound;
        if (!sound) voice = false;
        break;
      case "exit":
        if (stage === "offer") await adEvent("DECLINE");
        if (round?.status === "IN_PROGRESS")
          await post(path("finish"), { id: requestId, exit: true });
      // fall through
      case "home":
        paused = voice = false;
        stage = "home";
        round = audio = feedback = null;
        render();
        return;
      case "resume":
        paused = false;
        break;
      case "repeat":
        sound = true;
        break;
      case "start":
      case "bonus":
        set(
          await post("/v1/game-sessions", {
            id: requestId,
            bonus: action === "bonus",
          }),
        );
        break;
      case "yes":
      case "no":
      case "skip":
        set(
          await post(path("turns"), {
            id: requestId,
            turn: round.turn,
            answer: { yes: "BENAR", no: "SALAH", skip: "SKIP" }[action],
            method,
          }),
        );
        break;
      case "next":
        feedback = null;
        stage = round.status === "RESULT" ? "result" : "question";
        break;
      case "report":
        await post(path("report"), { id: requestId, turn: feedback.turn });
        notice = "Terima kasih. Soal dilaporkan.";
        render();
        return;
      case "offer":
        if (audio?.status !== "OFFERED") await adEvent("OFFER", {}, method);
        if (audio.status === "OFFERED") stage = "offer";
        break;
      case "decline":
        await adEvent("DECLINE", {}, method);
        stage = "result";
        voice = false;
        break;
      case "accept": {
        voice = false;
        const session = await adEvent("ACCEPT", {}, method);
        if (session.status !== "RESERVED") {
          stage = "result";
          break;
        }
        if (paused || document.hidden) {
          await adEvent("CANCEL");
          stage = "result";
          paused = false;
          render();
          return;
        }
        stage = "playing";
        render();
        cancelAd = playAd(
          session,
          adEvent,
          (value) => {
            document.querySelector("progress").value = value;
          },
          (end) => {
            cancelAd = null;
            stage = "result";
            paused = false;
            if (
              end === "CANCELLED" &&
              !["PENDING", "REWARDED"].includes(audio?.status)
            )
              audio = { status: "CANCELLED" };
            render();
            if (end === "COMPLETE") {
              if (audio.status === "PENDING") {
                narrate();
                verify();
              } else if (audio.status === "REWARDED") narrate();
            }
          },
        );
        return;
      }
      case "verify":
        await adEvent("STATUS");
        break;
      case "reload":
        return await connect();
      default:
        return;
    }
    render();
    narrate();
  } catch (err) {
    voice = false;
    if (
      err.offline &&
      (["start", "bonus", "yes", "no", "skip", "report"].includes(action) ||
        (action === "exit" && round?.status === "IN_PROGRESS"))
    ) {
      retryAction = { action, method, requestId };
    }
    dialog(
      err.offline ? "Koneksi terputus" : "Coba lagi",
      `<p>${escape(err.message)}</p><div class="actions">${retryAction ? btn("retry", "Kirim ulang", "replay", "gold") : ""}${btn("reload", "Muat ulang", "replay", retryAction ? "plain" : "gold")}</div>`,
    );
  } finally {
    clearTimeout(working);
    busy = false;
  }
}
// A finger touches down before the browser dispatches click. Stop a pending
// recognizer immediately so its final callback cannot override that answer.
document.addEventListener("pointerdown", (event) => {
  if (
    voice &&
    !busy &&
    stage !== "playing" &&
    event.target.closest("[data-a]")
  ) {
    halt();
    status("");
  }
});
document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-a]");
  if (target && target.isConnected && (!modal.open || modal.contains(target)))
    act(target.dataset.a);
});
async function connect() {
  halt();
  voice = paused = false;
  try {
    set(await post("/v1/auth/session"));
    // Opening the page must not activate a microphone, narration or playback.
    paused = stage === "question";
    if (["RESERVED", "PLAYING"].includes(audio?.status))
      await adEvent("CANCEL");
    render();
    if (audio?.status === "PENDING") verify(false);
  } catch {
    dialog(
      "Koneksi terputus",
      `<p>${window.Suara ? "Sambungkan USB ke PC, jalankan server, dan periksa adb reverse." : "Periksa koneksi ke server game."}</p><div class="actions">${btn("reload", "Coba lagi", "replay", "gold")}${location.pathname.startsWith("/quiz/") ? '<a href="/">Kembali ke pilihan permainan</a>' : ""}</div>`,
    );
  }
}
await connect();

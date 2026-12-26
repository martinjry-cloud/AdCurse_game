// A short rustling-paper effect for the TEST placement. No remote media,
// microphone, tracking SDK or dependence on the shared rhythm soundtrack.
function paper(ctx, ms) {
  const buffer = ctx.createBuffer(
    1,
    (ctx.sampleRate * ms) / 1000,
    ctx.sampleRate,
  );
  const samples = buffer.getChannelData(0);
  let smooth = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = ((i / samples.length) * 4) % 1;
    smooth += (Math.random() - 0.5 - smooth) * (0.05 + 0.35 * x);
    samples[i] = smooth * x * (1 - x) * (1 - x) * 1.6;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  return source;
}

export async function openAudio({ dialog, act, state, focusAudio, toast }) {
  if (document.hidden) return;
  const previousCancel = dialog.oncancel;
  const listeners = new AbortController();
  const { signal } = listeners;
  let ctx,
    session,
    frame,
    timer,
    finishing = false;
  let resolve;
  const finished = new Promise((done) => {
    resolve = done;
  });
  let pending = Promise.resolve();
  const request = (event, fields = {}) => {
    const target = session?.id;
    // Preserve the playback sequence even on a slow connection.
    pending = pending.then(async () => {
      const result = await act({ event, target, ...fields });
      if (
        !result ||
        (target && result.id !== target && result.status !== "REWARDED")
      )
        throw Error();
      session = result;
      return result;
    });
    return pending;
  };

  const interrupted = "Audio terhenti. Kamu tetap bisa bermain.";
  const skip = "Tidak masalah. Kamu tetap bisa bermain.";
  async function finish(event, message) {
    if (finishing) return;
    finishing = true;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    if (ctx) {
      ctx.onstatechange = null;
      ctx.close().catch(() => {});
    }
    try {
      await pending;
      if (
        state() &&
        event &&
        ["OFFERED", "RESERVED", "PLAYING"].includes(session?.status)
      )
        await request(
          event === "CANCEL" && session.status === "OFFERED"
            ? "DECLINE"
            : event,
        );
    } catch {
      message = interrupted;
    } finally {
      resolve(message);
    }
  }
  const fail = () => finish("ERROR", interrupted);
  const cancel = () => finish("CANCEL", skip);
  const button = (id, label, action, primary = false) => {
    const b = document.createElement("button");
    b.className = "btn" + (primary ? " primary" : "");
    b.dataset.audio = id;
    b.textContent = label;
    b.onclick = (e) => {
      if (!finishing && e.isTrusted) {
        b.disabled = true;
        action();
      }
    };
    dialog.querySelector(".wrap").append(b);
  };
  function panel(text) {
    dialog.innerHTML = '<h2>Audio uji coba</h2><p></p><div class="wrap"></div>';
    dialog.querySelector("p").textContent = text;
  }

  async function accept() {
    if (document.hidden) return cancel();
    panel("Menyiapkan audio…");
    button("cancel", "Batalkan", cancel);
    try {
      // Create and unlock the context only within the explicit user gesture.
      ctx = new AudioContext();
      await ctx.resume();
      if (finishing) return;
      const { status, duration_ms: ms } = await request("ACCEPT", {
        version: session.version,
      });
      if (finishing) return;
      if (status !== "RESERVED" || ctx.state !== "running" || document.hidden)
        return fail();
      let source;
      if (session.media_url) {
        const res = await fetch(session.media_url, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
        });
        if (!res.ok) throw Error();
        const audio = await ctx.decodeAudioData(await res.arrayBuffer());
        if (finishing) return;
        if (
          Math.abs(audio.duration * 1000 - ms) > 10 ||
          document.hidden ||
          ctx.state !== "running"
        )
          return fail();
        source = ctx.createBufferSource();
        source.buffer = audio;
        source.connect(ctx.destination);
      } else source = paper(ctx, ms);
      const meter = document.createElement("progress");
      meter.setAttribute("aria-label", "Audio uji coba");
      meter.max = ms;
      meter.value = 0;
      dialog.querySelector("p").textContent =
        `Sedang diputar · ${Math.ceil(ms / 1000)} detik`;
      dialog.querySelector("p").after(meter);
      let seq = 0;
      const send = (event) => {
        const position_ms = Math.round((seq * ms) / 4);
        return request(event, {
          seq: ++seq,
          position_ms,
          duration_ms: ms,
          audio_state: "UNKNOWN",
          occurred_at: new Date().toISOString(),
        });
      };
      ctx.onstatechange = () => {
        if (ctx.state !== "running") finish("PAUSE", interrupted);
      };
      const start = ctx.currentTime;
      function tick() {
        if (finishing) return;
        meter.value = (ctx.currentTime - start) * 1000;
        while (seq < 4 && meter.value >= (seq * ms) / 4)
          send("PROGRESS").catch(fail);
        frame = requestAnimationFrame(tick);
      }
      const wall = performance.now();
      source.onended = () => {
        if (finishing) return;
        if (document.hidden || ctx.state !== "running" || seq !== 4)
          return fail();
        cancelAnimationFrame(frame);
        meter.value = ms;
        timer = setTimeout(
          async () => {
            if (finishing) return;
            dialog.querySelector("p").textContent = "Memeriksa hasil…";
            dialog.querySelector("button").disabled = true;
            try {
              let result = await send("COMPLETE");
              for (let i = 0; result.status === "PENDING" && i < 10; i++) {
                await new Promise((done) => setTimeout(done, 300));
                if (finishing) return;
                result = await request("STATUS");
              }
              if (result.status === "PENDING")
                return finish(
                  null,
                  "Hadiah sedang diperiksa. Kamu tetap bisa bermain.",
                );
              if (result.status !== "REWARDED") return fail();
              finish(null, "Kamu mendapat 1 paku biasa!");
            } catch {
              fail();
            }
          },
          Math.max(0, ms + 50 - (performance.now() - wall)),
        );
      };
      source.start();
      send("START").catch(fail);
      tick();
    } catch {
      fail();
    }
  }

  focusAudio(true);
  dialog.onchange = null;
  dialog.oncancel = (e) => {
    e.preventDefault();
    cancel();
  };
  dialog.addEventListener("close", cancel, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) finish("PAUSE", interrupted);
    },
    { signal },
  );
  panel("Memeriksa ketersediaan…");
  if (!dialog.open) dialog.showModal();
  try {
    const offer = await request("OFFER");
    if (!finishing) {
      if (offer.status === "OFFERED") {
        panel(
          `Putar audio uji ${Math.ceil(offer.duration_ms / 1000)} detik untuk mendapat 1 paku biasa? Sekali sehari, tanpa biaya. Suara akan diputar meski gim dibisukan.`,
        );
        button("accept", "Putar audio", accept, true);
        button("decline", "Lewati", cancel);
      } else {
        panel(
          offer.status === "NO_FILL"
            ? "Audio belum tersedia. Kamu tetap bisa bermain."
            : offer.status === "PENDING"
              ? "Hadiah sedang diperiksa. Kamu tetap bisa bermain."
              : offer.status === "REWARDED"
                ? "Hadiah hari ini sudah diambil."
                : "Sesi sebelumnya masih aktif. Batalkan sesi ini untuk mencoba lagi.",
        );
        button("cancel", "Kembali", cancel);
      }
    }
  } catch {
    fail();
  }
  const message = await finished;
  listeners.abort();
  dialog.oncancel = previousCancel;
  if (dialog.open) dialog.close();
  focusAudio(false);
  if (message) toast(message);
}

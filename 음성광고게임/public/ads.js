// Route browser requests through the invitation gateway when mounted there.
export const quizPath = (path, pathname = globalThis.location?.pathname) =>
  pathname?.startsWith("/quiz/") ? "/quiz" + path : path;

// Serialize actual audio clock events. A timer alone can never earn a ticket.
export function playAd(session, event, progress, onFinish) {
  const audio = new Audio();
  const abort = new AbortController();
  let media = null;
  let closed = false;
  const duration = session.duration_ms;
  let seq = 0,
    queue = Promise.resolve();
  const release = () => {
    window.Suara?.media(false);
    clearInterval(clock);
    clearTimeout(expiry);
    abort.abort();
    if (media) URL.revokeObjectURL(media);
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    for (const action of ["pause", "stop"])
      try {
        navigator.mediaSession?.setActionHandler(action, null);
      } catch {}
  };
  const cancel = () => {
    if (closed) return;
    closed = true;
    release();
    event("CANCEL", {})
      .catch(() => null)
      .finally(() => onFinish("CANCELLED"));
  };
  const send = (name, position) => {
    const payload = {
      seq: ++seq,
      position_ms: position,
      duration_ms: duration,
      occurred_at: new Date().toISOString(),
    };
    queue = queue
      .then(() => {
        if (!closed) return event(name, payload);
      })
      .catch(cancel);
  };
  function tick() {
    if (closed || !seq || audio.paused) return;
    const ms = Math.min(duration, Math.round(audio.currentTime * 1000));
    progress(ms / duration);
    if (seq <= 3 && ms >= (duration * seq) / 4)
      send("PROGRESS", Math.round((duration * seq) / 4));
  }
  const clock = setInterval(tick, 40);
  const expiry = setTimeout(cancel, duration + 12000);
  audio.onplaying = () => {
    if (!seq && !closed) send("START", 0);
  };
  audio.onpause = () => {
    if (!audio.ended) cancel();
  };
  audio.onerror = audio.onseeking = cancel;
  audio.onvolumechange = () => {
    if (!audio.volume || audio.muted) cancel();
  };
  audio.onended = async () => {
    if (closed) return;
    if (seq !== 4 || Math.abs(audio.currentTime - duration / 1000) > 0.2)
      return cancel();
    progress(1);
    send("COMPLETE", duration);
    await queue;
    if (closed) return;
    closed = true;
    release();
    onFinish("COMPLETE");
  };
  for (const action of ["pause", "stop"])
    try {
      navigator.mediaSession?.setActionHandler(action, cancel);
    } catch {}
  if (window.Suara && !window.Suara.media(true)) cancel();
  else {
    // The publisher URL is short-lived. Download it once so the player can seek
    // its local metadata without making a second network request for the media.
    fetch(quizPath(session.media_url), {
      signal: abort.signal,
      redirect: "error",
    })
      .then((response) => {
        if (
          !response.ok ||
          response.headers.get("content-type") !== "audio/wav"
        )
          throw Error();
        return response.blob();
      })
      .then((blob) => {
        if (closed) return;
        media = URL.createObjectURL(blob);
        audio.src = media;
        return audio.play();
      })
      .catch(cancel);
  }
  return cancel;
}

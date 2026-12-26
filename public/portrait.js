// Photo data lives only in this editor and the active tab. No account/DB fields.
import { doll } from "./art.js";

const edge = 192;
const accept = "image/jpeg,image/png,image/webp";

async function decode(file) {
  if (!file.size || file.size > 10 * 1024 * 1024)
    throw Error("10MB 이하의 사진을 골라 주세요.");
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const starts = (...prefix) => prefix.every((b, i) => bytes[i] === b);
  const type = starts(255, 216, 255)
    ? "image/jpeg"
    : starts(137, 80, 78, 71, 13, 10, 26, 10)
      ? "image/png"
      : starts(82, 73, 70, 70) &&
          String.fromCharCode(...bytes.slice(8)) === "WEBP"
        ? "image/webp"
        : "";
  if (!type || (file.type && file.type !== type))
    throw Error("JPG, PNG, WebP 사진만 사용할 수 있어요.");
  if (!window.createImageBitmap)
    throw Error("사진을 처리하려면 최신 브라우저에서 열어 주세요.");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw Error("사진을 읽지 못했어요. 다른 사진을 선택해 주세요.");
  if (bitmap.width * bitmap.height > 50000000) {
    bitmap.close();
    throw Error("사진이 너무 큽니다. 크기를 줄여 주세요.");
  }
  return bitmap;
}

export function openPortrait(modal, show, d, onApply) {
  show(
    "내 얼굴 붙이기",
    `<div class="portrait-editor">
    <div class="portrait-preview" role="group" aria-label="인형 미리보기 · 방향키로 위치 조절">
      <div class="portrait-model"></div>
      <span class="portrait-guide">얼굴을 가운데 맞춰 주세요</span>
    </div>
    <div class="portrait-options">
      <div class="portrait-privacy">내 화면 전용 · 새로고침하면 삭제</div>
      <p>이 인형과 내가 정화하는 내 인형에만 보여요. 사진은 서버에 보내지 않아요.</p>
      <label class="portrait-consent"><input id="portrait-consent" type="checkbox" autocomplete="off">
        <span>저는 성인이며, 저만 나온 제 사진을 인형에 붙이는 데 동의합니다.</span></label>
      <small>방송이나 녹화에는 별도 동의가 필요해요.</small>
      <label class="portrait-file btn"><input type="file" id="portrait-file" aria-label="내 사진 선택" accept="${accept}" disabled>
        <span>사진 선택</span><small>JPG · PNG · WebP / 10MB</small></label>
      <div class="portrait-zoom" hidden>
        <label for="portrait-zoom">확대</label>
        <input id="portrait-zoom" type="range" min="1" max="4" value="1" step="0.05">
        <button class="btn" id="portrait-reset">원위치</button>
      </div>
      <div id="portrait-error" role="alert"></div>
      <button class="btn primary" id="portrait-apply" disabled>이 인형에 붙이기</button>
    </div>
  </div>`,
  );
  const get = (selector) => modal.querySelector(selector);
  const editor = get(".portrait-editor");
  const consent = get("#portrait-consent");
  const input = get("#portrait-file");
  const button = get("#portrait-apply");
  const preview = get(".portrait-preview");
  const model = get(".portrait-model");
  const zoom = get("#portrait-zoom");
  const error = get("#portrait-error");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = edge;
  const ctx = canvas.getContext("2d", { alpha: false });
  let bitmap,
    crop,
    drag,
    frame,
    revision = 0;
  let x, y, size;
  function paint(photo) {
    model.innerHTML = doll(
      { m: d.m, n: [] },
      false,
      "portraitPreview",
      0.04,
      undefined,
      photo,
    );
    model.querySelector("svg").setAttribute("viewBox", "-72 7 144 124");
  }
  function discard() {
    revision++;
    cancelAnimationFrame(frame);
    bitmap?.close();
    bitmap = crop = drag = null;
    input.value = "";
    error.textContent = "";
    ctx.clearRect(0, 0, edge, edge);
    model.replaceChildren();
    button.disabled = true;
    preview.removeAttribute("tabindex");
    preview.classList.remove("loaded");
    zoomRow.hidden = true;
    fileText.textContent = "사진 선택";
    guide.textContent = "얼굴을 가운데 맞춰 주세요";
  }
  const guide = get(".portrait-guide");
  const fileText = get(".portrait-file span");
  const zoomRow = get(".portrait-zoom");
  function close() {
    modal.removeEventListener("close", close);
    window.removeEventListener("pagehide", close);
    discard();
    consent.checked = false;
    if (editor.isConnected) {
      modal.close();
      modal.replaceChildren();
    }
  }
  modal.addEventListener("close", close);
  window.addEventListener("pagehide", close);
  const clamp = (v, limit) => Math.min(limit - size / 2, Math.max(size / 2, v));
  function draw() {
    if (!bitmap) return;
    size = Math.min(bitmap.width, bitmap.height) / Number(zoom.value);
    x = clamp(x, bitmap.width);
    y = clamp(y, bitmap.height);
    ctx.fillStyle = "#f5dfba";
    ctx.fillRect(0, 0, edge, edge);
    ctx.drawImage(
      bitmap,
      x - size / 2,
      y - size / 2,
      size,
      size,
      0,
      0,
      edge,
      edge,
    );
    crop = canvas.toDataURL("image/jpeg", 0.9);
    const photo = model.querySelector(".portrait-photo");
    if (photo) photo.setAttribute("href", crop);
    else paint(crop);
  }
  function reset() {
    if (!bitmap) return;
    zoom.value = "1";
    x = bitmap.width / 2;
    y = bitmap.height / 2;
    draw();
  }
  paint(null);
  consent.onchange = () => {
    input.disabled = !consent.checked;
    if (!consent.checked) {
      discard();
      paint(null);
    }
  };
  input.onchange = async () => {
    const file = input.files[0];
    if (!file || !consent.checked) return;
    discard();
    const token = revision;
    paint(null);
    guide.textContent = "사진을 준비하고 있어요";
    try {
      const image = await decode(file);
      if (
        token !== revision ||
        !modal.open ||
        !editor.isConnected ||
        !consent.checked
      ) {
        image.close();
        return;
      }
      bitmap = image;
      reset();
      preview.tabIndex = 0;
      preview.classList.add("loaded");
      fileText.textContent = "다른 사진";
      guide.textContent = "드래그하거나 방향키로 위치 조절";
      zoomRow.hidden = false;
      button.disabled = false;
    } catch (err) {
      if (token !== revision) return;
      discard();
      paint(null);
      error.textContent = err.message;
    }
  };
  zoom.oninput = draw;
  get("#portrait-reset").onclick = reset;
  preview.onpointerdown = (event) => {
    if (!bitmap || !event.isPrimary || event.button !== 0) return;
    preview.setPointerCapture(event.pointerId);
    const width = model
      .querySelector(".portrait-photo")
      .getBoundingClientRect().width;
    drag = {
      id: event.pointerId,
      x,
      y,
      left: event.clientX,
      top: event.clientY,
      ratio: size / width,
    };
  };
  preview.onlostpointercapture = () => {
    drag = null;
  };
  preview.onpointermove = (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    x = drag.x - (event.clientX - drag.left) * drag.ratio;
    y = drag.y - (event.clientY - drag.top) * drag.ratio;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };
  preview.onkeydown = (event) => {
    if (!bitmap || !event.key.startsWith("Arrow")) return;
    event.preventDefault();
    x +=
      ((Number(event.key === "ArrowLeft") -
        Number(event.key === "ArrowRight")) *
        size) /
      24;
    y +=
      ((Number(event.key === "ArrowUp") - Number(event.key === "ArrowDown")) *
        size) /
      24;
    draw();
  };
  button.onclick = () => {
    if (!bitmap || !consent.checked || !modal.open) return;
    draw();
    const value = crop;
    close();
    onApply(value);
  };
}

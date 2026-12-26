const effects = {
  ember: ["Bara", "#d48012"],
  mint: ["Mint", "#19a687"],
  violet: ["Ungu", "#905bca"],
};

function effectRow(item, tier, full) {
  const [name, color] = effects[item.id];
  const locked = tier < item.minTier;
  const label = item.rentalId
    ? "Kembalikan"
    : locked
      ? "Level " + item.minTier + "+"
      : !item.left
        ? "Habis"
        : "Pinjam";
  return `<div class="rank row">
    <div><b><span aria-hidden="true" style="color:${color}">◆</span> ${name}</b>
      <br><small>Sisa ${item.left} dari ${item.total}</small></div>
    <button class="btn ${item.rentalId ? "active" : ""}" data-${item.rentalId ? "return" : "borrow"}="${item.id}"
      aria-label="${label} · ${name}" ${!item.rentalId && (locked || full || !item.left) ? "disabled" : ""}>${label}</button>
  </div>`;
}

export function openRentals({ dialog, act, state }) {
  const root = document.createElement("section");
  dialog.onchange = null;
  dialog.replaceChildren(root);
  function draw({ active, tier, limit, items }) {
    const full = active.length >= limit;
    root.innerHTML = `
      <div class="row"><h2>Pinjam efek</h2><button class="round" data-rental-close aria-label="Tutup">✕</button></div>
      <b>Simulasi langganan · Gratis</b>
      <div class="wrap" role="group" aria-label="Pilih level">
        ${[0, 1, 2, 3].map((n) => `<button class="btn ${tier === n ? "active" : ""}" data-tier="${n}" aria-pressed="${tier === n}" aria-label="${n ? "Level " + n : "Tanpa langganan"}">${n || "Tanpa"}</button>`).join("")}
      </div>
      <div data-rental-note aria-live="polite">${!tier ? "Pilih level untuk mencoba." : `Level ${tier} · ${active.length}/${limit} efek dipinjam`}</div>
      ${items.map((item) => effectRow(item, tier, full)).join("")}
      <small>Efek hanya menghias boneka dan ketukan. Skor tetap sama. Stok terbatas dan tidak dijamin oleh level.</small>
      <p><small>Pinjaman berakhir Senin pukul 00.00 WIB. Jika level turun, efek yang tidak diizinkan otomatis dikembalikan.</small></p>`;
  }

  draw(state());
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  root.onclick = async (e) => {
    const button = e.target.closest("button");
    if (!button || button.disabled) return;
    if (button.hasAttribute("data-rental-close")) return dialog.close();
    if (!e.isTrusted) return;
    const data = button.dataset;
    const item = data.borrow ?? data.return;
    const action =
      data.tier !== undefined
        ? { event: "tier", tier: Number(data.tier) }
        : data.borrow
          ? { event: "borrow", item }
          : {
              event: "return",
              item,
              target: state().items.find((i) => i.id === item)?.rentalId,
            };
    const buttons = root.querySelectorAll("button:enabled");
    for (const b of buttons) b.disabled = true;
    const note = root.querySelector("[data-rental-note]");
    note.textContent = "Menyimpan…";
    try {
      const updated = await act(action);
      if (!dialog.open || !root.isConnected) return;
      if (!updated) throw Error("Buka kembali daftar untuk memeriksa stok.");
      draw(updated);
      const focus = item
        ? `[data-return="${item}"],[data-borrow="${item}"]`
        : `[data-tier="${data.tier}"]`;
      root.querySelector(focus)?.focus({ preventScroll: true });
    } catch (err) {
      note.textContent = err.message;
      note.classList.add("red");
      for (const b of buttons) b.disabled = false;
    }
  };
}

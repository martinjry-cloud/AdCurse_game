const $ = (selector) => document.querySelector(selector);
const el = {
  login: $("#login"),
  user: $("#identity"),
  nav: $("nav"),
  panel: $("#panel"),
  draft: $("#draft"),
  info: $("#detail"),
  player: $("audio"),
};
const roles = { system: "Sistem", admin: "Admin", finance: "Keuangan", advertiser: "Pengiklan" };
const tabs = {
  campaigns: "Kampanye",
  reports: "Laporan",
  rewards: "Hadiah",
  ledger: "Buku besar",
  audit: "Aktivitas",
};
const labels = { both: "Kedua permainan", "voice-id": "Kuis suara", "curse-id": "Boneka" };
const states = {
  ACTIVE: "Aktif",
  PAUSED: "Dijeda",
  DRAFT: "Draf",
  IN_REVIEW: "Ditinjau",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
};
const verbs = {
  IN_REVIEW: "Ajukan",
  APPROVED: "Setujui",
  REJECTED: "Tolak",
  ACTIVE: "Aktifkan",
  PAUSED: "Jeda",
  FUND: "Konfirmasi dana",
};
const changes = {
  DRAFT: ["IN_REVIEW"],
  IN_REVIEW: ["APPROVED", "REJECTED"],
  APPROVED: ["ACTIVE"],
  ACTIVE: ["PAUSED"],
  PAUSED: ["ACTIVE"],
};
const kinds = {
  FUND: "Pendanaan",
  RESERVE: "Reservasi",
  RELEASE: "Pelepasan",
  ZERO_CHARGE: "Gratis",
  CHARGE: "Terpakai",
  REVERSAL: "Koreksi",
};
const errors = {
  UNAUTHENTICATED: "Kunci tidak dikenal. Periksa kembali kunci Anda.",
  FORBIDDEN: "Tindakan tidak diizinkan untuk peran ini.",
  INVALID_CREATIVE: "Gunakan WAV PCM mono 16 bit, 1–15 detik, maksimal 1,5 MB.",
  INVALID_REQUEST: "Periksa tanggal, materi, dan anggaran yang diisi.",
  STATE_CONFLICT: "Status telah berubah. Segarkan lalu coba kembali.",
  RATE_LIMIT: "Terlalu banyak permintaan. Coba lagi sebentar lagi.",
};
const count = (n) => Number(n).toLocaleString("id-ID");
const rupiah = (n) => "Rp" + count(Number(n) / 1e6);
const clock = (ms) =>
  new Date(ms).toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " WIB";
const safe = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const button = (id, action, label, css = "") =>
  `<button data-id="${safe(id)}" data-action="${action}" class="${css}">${label}</button>`;
const card = (title, value, note) =>
  `<div class="card"><span class="over">${title}</span><strong>${value}</strong><small>${note}</small></div>`;
const section = (title, desc, cols, rows, action = "") =>
  `<article class="block"><div class="row"><div><h2>${title}</h2><p>${desc}</p></div>${action}</div>${rows.length ? `<div class="scroll"><table><thead><tr>${cols.map((c) => "<th>" + c + "</th>").join("")}</tr></thead><tbody>${rows.map((row) => "<tr>" + row.map((v) => "<td>" + v + "</td>").join("") + "</tr>").join("")}</tbody></table></div>` : `<p class="empty">Belum ada data.</p>`}</article>`;
let key,
  view,
  tab = "campaigns",
  busy = false,
  blob;
const home = "/v1/admin/";
const campaigns = home + "campaigns";
async function api(path, body, media = false) {
  const headers = { authorization: "Bearer " + key };
  const opts = { headers, signal: AbortSignal.timeout(10000), redirect: "error" };
  if (body) {
    opts.method = "POST";
    headers["content-type"] = "application/json";
    headers["idempotency-key"] = crypto.randomUUID();
    opts.body = JSON.stringify(body);
  }
  const response = await fetch(path, opts);
  if (media && response.ok) return response.blob();
  const result = await response.json();
  if (!response.ok) throw Error(result.code);
  return result;
}
async function run(job) {
  if (busy) return;
  busy = true;
  document.querySelectorAll("[role=alert]").forEach((p) => (p.textContent = ""));
  try {
    await job();
  } catch (e) {
    const scope = $("dialog[open]") || (!el.login.hidden ? el.login : $("#workspace"));
    scope.querySelector("[role=alert]").textContent =
      errors[e.message] || "Tidak dapat terhubung ke server. Coba lagi.";
  } finally {
    busy = false;
  }
}
async function refresh(offset = view?.offset || 0) {
  view = await api(home + "overview?offset=" + offset);
  el.login.hidden = true;
  $("#workspace").hidden = el.nav.hidden = $("#logout").hidden = false;
  el.user.textContent = roles[view.role];
  render();
}
function allowed(c) {
  if (view.role === "finance")
    return c.status === "APPROVED" && c.funded !== c.budget ? ["FUND"] : [];
  if (view.role === "advertiser" && c.status !== "DRAFT") return [];
  if (c.status === "APPROVED" && c.funded !== c.budget) return [];
  return changes[c.status] || [];
}
function summary() {
  const today = view.rows.filter((r) => r.day === view.day);
  const total = (key) => today.reduce((s, r) => s + r[key], 0);
  const active = view.campaigns.filter((c) => c.status === "ACTIVE").length;
  const done = total("verified"),
    offers = total("offers");
  return `<div class="cards">${card("KAMPANYE AKTIF", active, "Dari " + view.campaigns.length + " kampanye")}${card("PENAWARAN", count(offers), "Diterima hari ini · " + count(total("accepted")))}${card("SELESAI", count(done), "Terverifikasi hari ini")}${view.delivery ? card("WEBHOOK", count(view.delivery.delivered), "Terkirim · " + (view.delivery.pending + view.delivery.held) + " tertunda") : card("DIMULAI", count(total("started")), "Pemutaran hari ini")}</div>`;
}
function notices() {
  if (!view.delivery) return "";
  const d = view.delivery,
    r = view.reconciliation,
    warnings = [];
  if (d.held) warnings.push(count(d.held) + " hadiah ditahan untuk diperiksa.");
  if (d.retrying) warnings.push(count(d.retrying) + " pengiriman akan dicoba lagi.");
  if (r.ledger_mismatches || r.event_mismatches)
    warnings.push("Ada sesi yang perlu dicocokkan dengan catatan transaksi.");
  return warnings.length
    ? `<aside class="notice row" role="status"><strong>${warnings.join(" ")}</strong>${button("", "rewards", "Periksa hadiah")}</aside>`
    : "";
}
function rewards() {
  const { delivery: d, reconciliation: r, queue, offset } = view;
  const total = d.pending + d.held;
  const cards = `<div class="cards">${card("TERKIRIM", count(d.delivered), "Dari " + count(d.total) + " hadiah")}${card("DALAM ANTREAN", count(d.pending), count(d.retrying) + " menunggu percobaan ulang")}${card("DITAHAN", count(d.held), "Perlu tindakan admin")}${card("DIHENTIKAN", count(d.gone), "Akun dihapus · HTTP 410")}</div>`;
  const mismatch = r.ledger_mismatches || r.event_mismatches;
  const check = section(
    "Pencocokan sesi",
    "Pemeriksaan seluruh sesi sejak awal pengujian.",
    ["Catatan", "Sesi selesai", "Entri", "Sesi berbeda"],
    [
      ["Buku besar", count(r.verified), count(r.booked), count(r.ledger_mismatches)],
      ["Perintah pengiriman", count(r.verified), count(d.total), count(r.event_mismatches)],
    ],
    `<span class="badge ${mismatch ? "REJECTED" : "ACTIVE"}">${mismatch ? "Perlu diperiksa" : "Sesuai"}</span>`,
  );
  if (!queue?.length) return cards + check;
  const pager =
    (offset ? button(offset - 25, "page", "← Sebelumnya") : "") +
    (offset + queue.length < total ? button(offset + 25, "page", "Berikutnya →") : "");
  const reasons = {
    DATA_MISMATCH: "Sesi tidak sesuai. Periksa cadangan.",
    NOT_CONFIGURED: "URL atau kunci belum diatur",
    NETWORK: "Server tidak terhubung",
    TIMEOUT: "Batas waktu terlampaui",
    HTTP_403: "Periksa kunci dan data permainan (403)",
    HTTP_404: "Periksa alamat tujuan (404)",
  };
  const pending = section(
    "Pengiriman tertunda",
    `Menampilkan ${offset + 1}–${offset + queue.length} dari ${total}. Periksa server, kunci, dan basis data permainan sebelum mencoba lagi.`,
    ["Permainan · ID peristiwa", "Status", "Upaya", "Terakhir (WIB)", "Berikutnya", "Tindakan"],
    queue.map((row) => {
      const sending = row.status === "IN_FLIGHT",
        held = row.status === "HELD";
      const note = row.code ? safe(reasons[row.code] || row.code.replace("_", " ")) : "";
      return [
        `<b>${labels[row.app]}</b><small>${safe(row.id)}</small>`,
        `<span class="badge ${held ? "REJECTED" : "PAUSED"}">${held ? "Ditahan" : sending ? "Mengirim" : "Menunggu"}</span><small>${note}</small>`,
        count(row.attempts),
        row.stamp ? clock(row.stamp) : "—",
        held ? "Manual" : sending ? "—" : clock(row.due),
        !sending && (held || row.failures)
          ? button(row.id, "retry", "Kirim ulang", "primary")
          : "—",
      ];
    }),
    `<div class="tools">${pager}</div>`,
  );
  return cards + pending + check;
}
function inventory() {
  const rows = view.campaigns.map((c) => {
    const actions = allowed(c)
      .map((action) => button(c.id, action, verbs[action], action === "REJECTED" ? "warn" : ""))
      .join("");
    const pricing = c.source === "HOUSE" ? "Gratis" : rupiah(c.spent) + " / " + rupiah(c.budget);
    const warning =
      c.status === "APPROVED" && c.funded !== c.budget
        ? "Menunggu dana"
        : Number(c.unit) > 0 && Number(c.today) + Number(c.unit) > Number(c.daily)
          ? "Batas harian"
          : Number(c.unit) > 0 &&
              Number(c.reserved) + Number(c.spent) + Number(c.unit) > Number(c.budget)
            ? "Anggaran habis"
            : "";
    return [
      `<b>${safe(c.title)}</b><small>${safe(c.advertiser)} · ${c.source === "HOUSE" ? "House" : "Langsung"}</small>`,
      `${labels[c.target]}<small>${count(c.duration / 1000)} detik</small>`,
      `<span class="badge ${c.status}">${states[c.status]}</span><small>${warning}</small>`,
      pricing + `<small>${count(c.finished)} selesai</small>`,
      button(c.id, "info", "Detail") + actions,
    ];
  });
  return (
    summary() +
    notices() +
    section(
      "Daftar kampanye",
      view.enabled === false
        ? "Penayangan dimatikan. Semua permintaan menghasilkan NO_FILL."
        : "Biaya simulasi dan jumlah selesai selama masa kampanye.",
      ["Nama", "Permainan", "Status", "Pemakaian", "Tindakan"],
      rows,
    )
  );
}
function render() {
  $("#title").textContent = tabs[tab];
  $("#stamp").textContent = clock(view.updated);
  el.nav.innerHTML = Object.entries(tabs)
    .filter(([id]) => view.role !== "advertiser" || ["campaigns", "reports"].includes(id))
    .map(
      ([id, title]) =>
        `<button data-tab="${id}" ${id === tab ? 'aria-current="page"' : ""}>${title}</button>`,
    )
    .join("");
  $("#create").hidden = tab !== "campaigns" || view.role === "finance";
  $("#supply").hidden = tab !== "campaigns" || view.role !== "admin";
  $("#supply").className = view.enabled ? "warn" : "";
  $("#supply").textContent = view.enabled ? "Hentikan semua" : "Buka penayangan";
  if (tab === "campaigns") el.panel.innerHTML = inventory();
  if (tab === "rewards") el.panel.innerHTML = rewards();
  if (tab === "reports")
    el.panel.innerHTML =
      summary() +
      section(
        "Pemutaran harian",
        "Dikelompokkan menurut hari permintaan di Indonesia barat. Maks. 120 baris.",
        [
          "Tanggal",
          "Permainan",
          "Diminta",
          "Ditawarkan",
          "Diterima",
          "Dimulai",
          "Selesai",
          "Kosong",
          "Ditolak",
          "Batal",
          "Kedaluwarsa",
        ],
        view.rows.map((r) => [
          r.day,
          labels[r.app],
          r.requests,
          r.offers,
          r.accepted,
          r.started,
          r.verified,
          r.no_fill,
          r.declined,
          r.cancelled,
          r.expired,
        ]),
        button("rows", "csv", "Unduh CSV"),
      );
  if (tab === "ledger")
    el.panel.innerHTML =
      section(
        "Ringkasan harian",
        "Simulasi dalam rupiah. CSV menggunakan mikro-IDR. Maks. 180 baris.",
        ["Tanggal", "Jenis", "Entri", "Jumlah"],
        view.totals.map((r) => [r.day, kinds[r.kind], r.entries, rupiah(r.amount)]),
        button("totals", "csv", "Unduh CSV"),
      ) +
      section(
        "Transaksi",
        "100 entri terakhir. Koreksi dicatat sebagai entri baru.",
        ["Waktu", "Kampanye", "Jenis", "Jumlah", "Keterangan", ""],
        view.ledger.map((r) => [
          clock(r.stamp) + "<small>#" + r.id + "</small>",
          safe(r.title),
          kinds[r.kind],
          rupiah(r.amount),
          safe(r.note),
          r.refundable && view.role === "finance"
            ? button(r.id, "reverse", "Koreksi")
            : r.original
              ? "#" + r.original
              : "",
        ]),
      );
  if (tab === "audit")
    el.panel.innerHTML = section(
      "Aktivitas operator",
      "25 tindakan terakhir.",
      ["Waktu", "Peran", "Tindakan", "Keterangan", "Tujuan"],
      view.audit.map((r) => [
        clock(r.stamp),
        roles[r.role],
        safe(r.action),
        safe(r.detail),
        safe(r.target),
      ]),
    );
}
async function info(c) {
  $("#name").textContent = c.title;
  $("#info").innerHTML =
    `<p>${safe(c.advertiser)} · ${labels[c.target]} · ${states[c.status]}</p>
 <p>${c.id === "house" ? "Sepanjang uji lokal" : clock(c.starts) + " – " + clock(c.ends)}</p>
 <p>${safe(c.script)}</p><p><small>SHA-256 · ${safe(c.sha256)}</small></p>` +
    (c.source === "HOUSE"
      ? ""
      : `<p>CPM ${rupiah(c.unit * 1000)} · Dana ${rupiah(c.funded)} dari ${rupiah(c.budget)}<br>Hari ini ${rupiah(c.today)} dari ${rupiah(c.daily)}<br>Reservasi ${rupiah(c.reserved)} · Terpakai ${rupiah(c.spent)} · Koreksi ${rupiah(c.refunds)}</p>`);
  blob = URL.createObjectURL(await api(campaigns + "/" + c.id + "/audio", null, true));
  el.player.src = blob;
  el.info.showModal();
}
el.info.onclose = () => {
  el.player.pause();
  el.player.removeAttribute("src");
  el.player.load();
  URL.revokeObjectURL(blob);
};
function csv(id) {
  const rows = view[id];
  if (!rows.length) return;
  // Only aggregate numeric data and server-defined dates/identifiers.
  const keys = Object.keys(rows[0]);
  const contents = [keys.join(","), ...rows.map((r) => keys.map((k) => r[k]).join(","))].join(
    "\r\n",
  );
  const a = document.createElement("a");
  a.download = "suara-" + id + "-" + view.day + ".csv";
  a.href = URL.createObjectURL(new Blob([contents], { type: "text/csv" }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
el.panel.onclick = (e) => {
  const { id, action } = e.target.dataset;
  if (!action) return;
  run(async () => {
    if (action === "csv") return csv(id);
    if (action === "page") return refresh(Number(id));
    if (action === "rewards") {
      tab = "rewards";
      render();
      return;
    }
    if (action === "retry") {
      if (!confirm("Kirim ulang peristiwa " + id + "? ID dan hadiah tetap sama.")) return;
      await api(home + "deliveries/" + id + "/retry", {});
      await refresh();
      return;
    }
    if (action === "info") return info(view.campaigns.find((c) => c.id === id));
    if (action === "reverse") {
      const reason = prompt("Alasan koreksi entri #" + id + " (maks. 120 karakter)");
      if (!reason) return;
      await api(home + "reversal", { entry: Number(id), reason });
    } else if (action === "FUND") {
      const reference = prompt("Referensi simulasi pendanaan (maks. 100 karakter)");
      if (!reference) return;
      await api(campaigns + "/" + id + "/funding", { reference });
    } else {
      const body = { status: action };
      if (action === "REJECTED") {
        body.reason = prompt("Alasan penolakan (maks. 120 karakter)");
        if (!body.reason) return;
      }
      await api(campaigns + "/" + id + "/transition", body);
    }
    await refresh();
  });
};
$("#supply").onclick = () =>
  run(async () => {
    if (view.enabled && !confirm("Hentikan semua penayangan dan batalkan sesi yang belum selesai?"))
      return;
    await api(home + "supply", { enabled: !view.enabled });
    await refresh();
  });
el.nav.onclick = (e) => {
  if (e.target.dataset.tab) {
    tab = e.target.dataset.tab;
    render();
  }
};
$("#reload").onclick = () => run(refresh);
$("#logout").onclick = () => {
  key = "";
  location.reload();
};
$("#access").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    key = $("#key").value;
    $("#key").value = "";
    await refresh();
  });
};
const fields = el.draft.elements;
fields.source.onchange = () =>
  ($("#pricing").disabled = $("#pricing").hidden = fields.source.value === "HOUSE");
$("#create").onclick = () => {
  el.draft.reset();
  fields.advertiser.readOnly = view.role === "advertiser";
  const now = Date.now() + 7 * 3600000;
  fields.start.value = new Date(now).toISOString().slice(0, 16);
  fields.end.value = new Date(now + 7 * 86400000).toISOString().slice(0, 16);
  fields.source.onchange();
  $("#new [role=alert]").textContent = "";
  $("#new").showModal();
};
document
  .querySelectorAll("[data-close]")
  .forEach((b) => (b.onclick = () => b.closest("dialog").close()));
el.draft.onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const { start, end, audio, ...data } = Object.fromEntries(new FormData(el.draft));
    data.starts_at = start + ":00+07:00";
    data.ends_at = end + ":00+07:00";
    data.rights = fields.rights.checked;
    if (audio.name) {
      if (audio.size > 1500000) throw Error("INVALID_CREATIVE");
      data.wav = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = () => reject(Error("INVALID_CREATIVE"));
        reader.readAsDataURL(audio);
      });
    }
    await api(campaigns, data);
    $("#new").close();
    await refresh();
  });
};
$("#wave").innerHTML = Array.from({ length: 84 }, (_, i) => {
  const h =
    5 + Math.abs(Math.sin(i * 0.19) ** 3 * Math.cos(i * 0.47)) * 63 + Math.sin(i * 0.76) ** 2 * 14;
  return `<path d="M${i * 6 + 1} ${82 - h}v${2 * h}" stroke="${i < 59 ? "#60ebcc" : "#ffa577"}" stroke-linecap="round" stroke-width="3"/>`;
}).join("");

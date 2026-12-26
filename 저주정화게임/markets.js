// One market per SQLite database. A URL or a request field is never a DB path.
import { join } from "node:path";
import { rules, trial } from "./rules.js";

export const KR = {
  code: "KR",
  locale: "ko-KR",
  zone: "Asia/Seoul",
  offset: 9,
  art: "ORIGINAL",
  rules,
  trial,
  names: ["달빛", "새벽", "여울", "노을", "별빛", "안개"],
};

// Indexes are saved in the existing four tag slots. Append only within pack v1.
const situations = [
  ["Macet", "JalanLancar"],
  ["SinyalLemot", "SinyalNgebut"],
  ["WiFiPutus", "WiFiAman"],
  ["Deadline", "TugasSelesai"],
  ["BangunKesiangan", "AlarmBerhasil"],
  ["HujanDadakan", "BawaPayung"],
  ["LupaKunci", "KetemuKunci"],
  ["PaketTelat", "PaketSampai"],
  ["BateraiHabis", "BateraiPenuh"],
  ["AntrianPanjang", "AntrianCepat"],
  ["MakananDingin", "MakananHangat"],
  ["SalahKirim", "AmanTerkirim"],
  ["LupaPassword", "IngatPassword"],
  ["TugasMenumpuk", "SatuSatuBeres"],
  ["KetinggalanBus", "DatangTepatWaktu"],
  ["SepatuBasah", "SepatuKering"],
  ["PulpenHilang", "KetemuPulpen"],
  ["MinumanTumpah", "MejaBersih"],
  ["FileHilang", "FileKetemu"],
  ["LayarMacet", "LancarLagi"],
];
const themes = [
  ["Pekan Anti-Macet", 0],
  ["Pekan Sinyal", 1],
  ["Pekan Deadline", 3],
  ["Pekan Barang Hilang", 6],
  ["Pekan Hujan", 5],
  ["Pekan Hoki", 7],
];
export const ID = {
  code: "ID",
  locale: "id-ID",
  zone: "Asia/Jakarta",
  offset: 7,
  art: "FANTASY_SAFE",
  version: 1,
  review: "DRAFT",
  names: ["Awan", "Bintang", "Pelangi", "Senja", "Embun", "Rembulan"],
  // Only these messages may be posted. No arbitrary names, contacts or links.
  cheers: [
    "Semangat, tim sebelah!",
    "Ayo kejar skornya!",
    "Keren, kombo kalian kompak!",
    "Sampai jumpa di ketukan berikutnya!",
    "Seru banget main bareng!",
    "Good game!",
  ],
  rules: {
    ...rules,
    materials: ["Jerami", "Kayu", "Besi"],
    nails: ["Paku biasa", "Paku baja", "Paku senyum"],
    tags: [
      situations.map(([tag]) => tag),
      ["BuruBuru", "KurangTidur", "BanyakUrusan", "TidakTerduga"],
      ["Ketuk", "UsirApes", "Pulihkan", "BawaHoki"],
      situations.map(([, result]) => result),
    ],
    quotas: situations.map((_, i) => rules.quotas[i % rules.quotas.length]),
    mockAds: false,
  },
  trial: {
    ...trial,
    mocks: false,
    regions: [
      "Tidak ditampilkan",
      "Jakarta",
      "Bandung",
      "Surabaya",
      "Medan",
      "Makassar",
      "Yogyakarta",
      "Lainnya",
    ],
    attacks: ["Kabut tipis", "Tantangan solo", "Tantangan tim"],
  },
  theme(w) {
    const [name, tag] = themes[w % themes.length];
    return { name, tag };
  },
};

// Source launches share the pre-v2.5 repository-root save. Desktop, solo
// and Docker set DB explicitly, including when started outside this tree.
export function databaseFile() {
  return process.env.DB || join(import.meta.dirname, "..", "game.sqlite");
}

export function idFile(kr = databaseFile()) {
  if (kr === ":memory:") return kr;
  if (kr.startsWith("file:"))
    throw Error("인도네시아판은 DB 파일 경로를 지정하세요");
  return kr + ".id.sqlite";
}

// Never reinterpret an unmarked legacy file as Indonesia, even when the
// operator changes DB or restores a backup to the wrong path.
export function checkMarket(db, market, initialize = false) {
  const tables = db
    .prepare(
      "select name from sqlite_schema where type='table' and name not like 'sqlite_%'",
    )
    .all();
  if (tables.some((t) => t.name === "game_market")) {
    const meta = db
      .prepare("select code,version from game_market where singleton=1")
      .get();
    if (meta?.code !== market.code || meta.version !== market.version)
      throw Error("게임 국가 또는 데이터 버전이 일치하지 않습니다");
  } else if (market === ID) {
    if (tables.length || !initialize)
      throw Error("기존 DB를 인도네시아판으로 사용할 수 없습니다");
    db.exec(`CREATE TABLE IF NOT EXISTS game_market(singleton integer primary key check(singleton=1),code text not null,version integer not null);
      INSERT OR IGNORE INTO game_market VALUES (1,'ID',1);`);
  }
}

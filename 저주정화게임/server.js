import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { openDB, authenticate, login, logout, lifetime } from "./access.js";
import { milestones } from "./beta.js";
import { game } from "./game.js";
import { rules } from "./rules.js";
import { KR, ID, idFile } from "./markets.js";
import { idError } from "./public/locale.js";
import { join } from "node:path";
import { daily } from "./backup.js";
process.umask(0o077);
// Standalone v2.5 packages still work without the sibling service.
const adapter =
  process.env.ADS_URL &&
  process.env.ID_TEST_AUDIO !== "0" &&
  process.env.TRIAL_REWARDS !== "0"
    ? (await import("../독립오디오광고플랫폼/publisher.js")).publisher
    : null;

function service(market) {
  const db = market === ID ? openDB(idFile(), ID) : openDB();
  const mark = adapter && market === ID ? milestones(db) : null;
  const remote =
    mark &&
    adapter(db, {
      app: "curse-id",
      grant(uid, link, event, digest) {
        const day = Number(link.roundId);
        // Both the standalone and connected modes share the same daily limit.
        const inserted = db
          .prepare(
            "insert or ignore into publisher_reward_inbox values(?,?,?,?,?,?,?)",
          )
          .run(
            event.event_id,
            link.id,
            link.external,
            digest,
            uid,
            day,
            Date.now(),
          );
        if (!inserted.changes) return;
        const update = db
          .prepare(
            `update players set data=json_set(data,'$.bag[0]',json_extract(data,'$.bag[0]')+1)
          where id=? and json_type(data,'$.bag[0]')='integer'`,
          )
          .run(uid);
        if (!update.changes) throw Error("Pemain tidak ditemukan.");
        mark(uid, day, "audio_reward");
      },
    });
  return { db, act: game(db, market, remote), market, remote, mark };
}
const korea = service(KR);
let indonesia;
const services = [korea];
const privateKey = process.env.PLAYTEST_KEY;
const secureDefault = process.env.SECURE_COOKIE === "1";
const attempts = new Map();
function sweep() {
  for (const { db, act } of services) {
    act(null, null);
    db.prepare("delete from sessions where expires<=?").run(Date.now());
  }
}
const renders = ["red", "blue"].flatMap((side) =>
  rules.materials.map((_, i) => side + i + ".webp"),
);
const files = Object.fromEntries(
  [
    "index.html",
    "style.css",
    "app.js",
    "locale.js",
    "ads.js",
    "rentals.js",
    "indonesia.css",
    "fantasy.css",
    "chart.js",
    "rhythm.js",
    ...Array.from({ length: 10 }, (_, i) => "music/" + i + ".mp3"),
    "art.js",
    "portrait.js",
    "feedback.js",
    "sound.js",
    "altar.webp",
    "pond.webp",
    ...["red", "blue"].flatMap((side) =>
      ["left", "right"].map((dir) => "cord-" + side + "-" + dir + ".webp"),
    ),
    ...renders,
  ].map((x) => ["/" + x, readFileSync(join(import.meta.dirname, "public", x))]),
);
const html = files["/index.html"].toString();
// Explicit startup option or the operator's local console. Never an HTTP action.
export function enableIndonesia() {
  if (indonesia) return indonesia.db;
  indonesia = service(ID);
  services.push(indonesia);
  files["/index.html"] = Buffer.from(
    html.replace('<html lang="ko">', '<html lang="ko" data-indonesia>'),
  );
  files["/id"] = Buffer.from(
    html
      .replace('lang="ko"', 'lang="id-ID"')
      .replace(
        /<title>.*?<\/title>/,
        "<title>Boneka Apes · Hoki vs Apes</title>",
      )
      .replace(
        "</head>",
        '<link rel="stylesheet" href="/indonesia.css"><link rel="stylesheet" href="/fantasy.css"></head>',
      )
      .replace(
        /<footer>[^]*?<\/footer>/,
        "<footer>Ini permainan fiksi. Tidak memengaruhi nasib orang atau peristiwa nyata. · Uji terbatas v2.5</footer>",
      ),
  );
  return indonesia.db;
}
if (process.env.ENABLE_ID === "1") enableIndonesia();
sweep();
let backupFailed = false;
if (process.env.BACKUP_DIR) {
  let running = false;
  const save = async () => {
    if (running) return;
    running = true;
    try {
      for (const { db, market } of services) {
        const dir =
          market === ID
            ? join(process.env.BACKUP_DIR, "ID")
            : process.env.BACKUP_DIR;
        await daily(db, dir, Date.now(), market.offset);
      }
      backupFailed = false;
    } catch {
      backupFailed = true;
      console.error("Daily backup failed");
    } finally {
      running = false;
    }
  };
  save();
  setInterval(save, 15 * 60000).unref();
}
setInterval(() => {
  try {
    sweep();
  } catch {
    console.error("Maintenance failed");
  }
}, 60000).unref();
setInterval(() => attempts.clear(), 60000).unref();
export async function handleRequest(
  req,
  res,
  localPlayer,
  secure = secureDefault,
) {
  const route = req.url.split("?")[0];
  const path = route === "/" ? "/index.html" : route === "/id/" ? "/id" : route;
  const isID = path === "/api/id";
  const target = isID ? indonesia : korea;
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  );
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (indonesia?.remote && (await indonesia.remote.route(req, res))) return;
  if (path === "/healthz") {
    try {
      if (backupFailed) throw Error();
      for (const { db } of services)
        db.prepare("select count(*) from invites").get();
      res.end("ok");
    } catch {
      res.writeHead(503);
      res.end("unavailable");
    }
    return;
  }
  const participant = req.headers["x-playtest-user"];
  if (
    privateKey &&
    (req.headers.authorization !== "Bearer " + privateKey ||
      !/^[a-f0-9]{64}$/.test(participant))
  ) {
    res.writeHead(403);
    return res.end();
  }
  if (Object.hasOwn(files, path)) {
    if (path.endsWith(".webp") || path.endsWith(".mp3")) {
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader(
        "Content-Type",
        path.endsWith(".webp") ? "image/webp" : "audio/mpeg",
      );
      return res.end(files[path]);
    }
    res.setHeader(
      "Content-Type",
      {
        "/id": "text/html",
        css: "text/css",
        html: "text/html",
        js: "text/javascript",
      }[path.split(".").pop()] + "; charset=utf-8",
    );
    return res.end(files[path]);
  }
  if (
    !target ||
    (!isID && path !== "/api") ||
    req.method !== "POST" ||
    req.headers["content-type"] !== "application/json"
  ) {
    res.writeHead(404);
    return res.end();
  }
  const { db, act, market } = target;
  res.setHeader("Content-Type", "application/json");
  try {
    const fail = (status, error) => {
      if (isID) error = idError(error);
      res.writeHead(status);
      res.end(JSON.stringify({ error }));
    };
    if (
      req.headers["sec-fetch-site"] === "cross-site" ||
      (req.headers.origin &&
        new URL(req.headers.origin).host !== req.headers.host)
    )
      return fail(403, "같은 사이트에서 접속해 주세요");
    let buf = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      buf += chunk;
      if (buf.length > 4096) throw Error("요청이 너무 깁니다");
    }
    const body = JSON.parse(buf);
    if (!body || typeof body.op !== "string")
      return fail(400, "올바른 요청이 아닙니다");
    const cookieName =
      (secure ? "__Host-inyeon" : "inyeon") + (isID ? "-id" : "");
    const session = req.headers.cookie
      ?.split(/; */)
      .find((x) => x.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1);
    const cookie = (value) =>
      res.setHeader(
        "Set-Cookie",
        cookieName +
          "=" +
          value +
          "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
          (value ? lifetime : 0) +
          (secure ? "; Secure" : ""),
      );
    if ((localPlayer || privateKey) && ["login", "logout"].includes(body.op))
      return fail(400, "로컬 모드에서는 로그인하지 않습니다");
    if (body.op === "login") {
      const ip = market.code + "/" + req.socket.remoteAddress;
      if ((attempts.get(ip) || 0) >= 100)
        return fail(429, "잠시 후 다시 시도하세요");
      const result = login(db, body.code);
      if (!result) {
        attempts.set(ip, (attempts.get(ip) || 0) + 1);
        return fail(401, "초대 코드를 확인해 주세요");
      }
      cookie(result.session);
      return res.end('{"ok":true}');
    }
    const player = privateKey
      ? participant
      : localPlayer
        ? isID
          ? "solo-id"
          : localPlayer
        : authenticate(db, session);
    if (!player) return fail(401, "초대 코드로 입장해 주세요");
    // A different tab may have replaced the session after this page loaded.
    if (body.account !== undefined || body.op === "erase") {
      const owner = db
        .prepare(
          "select json_extract(data,'$.local') as local from players where id=?",
        )
        .get(player);
      if (!owner || owner.local !== body.account)
        return fail(409, "계정이 변경됐습니다. 다시 입장해 주세요.");
    }
    if (body.op === "logout") {
      logout(db, session);
      cookie("");
      return res.end('{"ok":true}');
    }
    if (["begin", "claim", "cancel"].includes(body.op))
      return fail(403, "비공개 테스트에서는 상점을 이용할 수 없습니다");
    let data = act(player, body);
    if (target.remote && data.compact && ["hit", "pull"].includes(body.op))
      target.remote.interrupt(player, String(data.day));
    if (data.dispatchAudio) {
      const result = await target.remote.action(player, String(data.day), body);
      const owner = db
        .prepare(
          "select json_extract(data,'$.local') as local from players where id=?",
        )
        .get(player);
      if (owner?.local !== data.local)
        return fail(409, "계정이 변경됐습니다. 다시 입장해 주세요.");
      if (body.event === "ACCEPT" && result.status === "RESERVED")
        target.mark(player, data.day, "audio_accept");
      if (result.status === "CANCELLED")
        target.mark(player, data.day, "audio_stop");
      data = act(player, { op: "state" });
    }
    if (!localPlayer && body.op === "erase") cookie("");
    res.end(
      JSON.stringify(
        body.op === "pulse" || data.compact || data.deleted
          ? data
          : {
              ...data,
              solo: !!localPlayer,
              ...(privateKey ? { privateBeta: true } : {}),
              market: {
                code: market.code,
                zone: market.zone,
                locale: market.locale,
                art: market.art,
                review: market.review,
                version: market.version,
              },
              rules: { ...market.rules, mockAds: false },
            },
      ),
    );
  } catch (e) {
    if (e.code || e instanceof SyntaxError || e instanceof TypeError) {
      const status = e.code?.includes("SQLITE") ? 503 : 400;
      res.writeHead(status);
      return res.end(
        JSON.stringify({
          error: isID
            ? "Coba lagi sebentar."
            : status === 503
              ? "잠시 후 다시 시도해 주세요"
              : "요청을 확인해 주세요",
        }),
      );
    }
    res.writeHead(400);
    res.end(JSON.stringify({ error: isID ? idError(e.message) : e.message }));
  }
}

// The network service always authenticates with the invitation cookie.
export function startServer() {
  return createServer((req, res) => handleRequest(req, res)).listen(
    process.env.PORT || 3000,
    process.env.HOST || "127.0.0.1",
  );
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) startServer();

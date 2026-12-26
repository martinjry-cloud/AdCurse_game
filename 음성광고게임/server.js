import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { publisher } from "../독립오디오광고플랫폼/publisher.js";
import { openGame, check, lifetime } from "./game.js";

async function readBody(req) {
  check(req.headers["content-type"]?.split(";")[0] === "application/json", 415);
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    check(length <= 4096, 413);
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks));
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {}
  check(false);
}

function serveStatic(req, res, path) {
  const isSpeech = /^\/speech\/[A-Za-z0-9-]+\.mp3$/.test(path);
  if (
    !isSpeech &&
    ![
      "/",
      "/index.html",
      "/app.js",
      "/art.js",
      "/ads.js",
      "/voice.js",
      "/style.css",
      "/baloo.woff2",
      "/baloo-LICENSE.txt",
    ].includes(path)
  )
    return false;
  const relative = isSpeech
    ? "." + path
    : "public" + (path === "/" ? "/index.html" : path);
  const ext = relative.split(".").pop();
  const type = {
    html: "text/html; charset=utf-8",
    js: "text/javascript; charset=utf-8",
    css: "text/css; charset=utf-8",
    woff2: "font/woff2",
    txt: "text/plain; charset=utf-8",
    mp3: "audio/mpeg",
  }[ext];
  let data;
  try {
    data = readFileSync(new URL(relative, import.meta.url));
  } catch {
    check(false, 404);
  }
  res.setHeader("Content-Type", type);
  if (isSpeech) {
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "public,max-age=86400");
    if (req.headers.range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
      check(match, 416);
      const from = Number(match[1]),
        to = match[2]
          ? Math.min(Number(match[2]), data.length - 1)
          : data.length - 1;
      check(from <= to, 416);
      res.setHeader("Content-Range", `bytes ${from}-${to}/${data.length}`);
      res.statusCode = 206;
      data = data.subarray(from, to + 1);
    }
  }
  res.setHeader("Content-Length", data.length);
  res.end(req.method === "HEAD" ? undefined : data);
  return true;
}
export function serve(file = ":memory:", makePublisher = publisher) {
  const game = openGame(file);
  const privateKey = process.env.PLAYTEST_KEY;
  const ads = makePublisher(game.db, { app: "voice-id", grant: game.grant });
  const limits = new Map();
  function sweep() {
    limits.clear();
    game.sweep(ads);
  }
  sweep();
  const job = setInterval(sweep, 60000).unref();
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Permissions-Policy",
      "microphone=(self), camera=(), geolocation=()",
    );
    function send(value, status = 200) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(value));
    }
    try {
      const host = req.headers.host?.replace(/:\d+$/, "");
      check(
        ["127.0.0.1", "localhost", "[::1]"].includes(host) ||
          (host && host === process.env.VOICE_PUBLIC_HOST),
        403,
      );
      const { pathname: path, searchParams } = new URL(
        req.url,
        "http://localhost",
      );
      if (path === "/healthz")
        return send({ ok: true, app: "voice-id", mode: "TEST" });
      const participant = req.headers["x-playtest-user"];
      if (privateKey && path !== "/v1/webhooks/ads-rewards")
        check(
          req.headers.authorization === "Bearer " + privateKey &&
            /^[a-f0-9]{64}$/.test(participant),
          403,
        );
      if (
        (req.method === "GET" || req.method === "HEAD") &&
        serveStatic(req, res, path)
      )
        return;
      if (await ads.route(req, res)) return;
      check(path.startsWith("/v1/"), 404);
      const origin = req.headers.origin;
      check(
        !origin ||
          [
            "http://" + req.headers.host,
            "https://" + req.headers.host,
          ].includes(origin),
        403,
      );
      check(
        !req.headers["sec-fetch-site"] ||
          ["none", "same-origin"].includes(req.headers["sec-fetch-site"]),
        403,
      );
      if (req.method === "GET" && path === "/v1/games")
        return send({
          games:
            !searchParams.has("country") || searchParams.get("country") === "ID"
              ? [
                  {
                    id: "benar-salah",
                    locale: "id-ID",
                    version: 1,
                    questions: 5,
                    mode: "TEST",
                  },
                ]
              : [],
        });
      const token = privateKey
        ? participant
        : /(?:^|;\s*)kicau=([a-f\d]{64})(?:;|$)/.exec(
            req.headers.cookie || "",
          )?.[1];
      let uid = game.guest(token);
      const key = uid || req.socket.remoteAddress;
      const count = 1 + (limits.get(key) || 0);
      limits.set(key, count);
      check(count <= (uid ? 180 : 120), 429, "Tunggu sebentar dan coba lagi.");
      const cookie = (value, age) =>
        res.setHeader(
          "Set-Cookie",
          `kicau=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${process.env.SECURE_COOKIE === "1" ? "; Secure" : ""}`,
        );
      if (req.method === "GET" && path === "/v1/me/rewards") {
        check(uid, 401);
        return send(game.profile(uid));
      }
      check(req.method === "POST", 405);
      const body = await readBody(req);
      if (path === "/v1/auth/session") {
        if (privateKey) uid = game.guest(participant);
        if (!uid) {
          if (privateKey) game.sweep(ads);
          const guest = game.create(
            Date.now(),
            privateKey ? participant : undefined,
          );
          uid = guest.uid;
          if (!privateKey) cookie(guest.token, lifetime);
        }
        const snap = game.snapshot(uid);
        if (snap.round?.status === "RESULT" && !snap.round.bonus)
          snap.audio = ads.view(uid, snap.round.id);
        return send(snap);
      }
      check(uid, 401, "Sesi berakhir. Silakan muat ulang.");
      if (path === "/v1/me/deletion-request") {
        check(body.confirm === true);
        game.erase(uid, ads);
        cookie("", 0);
        return send({ deleted: true });
      }
      if (path === "/v1/game-sessions" || path === "/v1/me/rewards/consume") {
        check(
          (!body.game || body.game === "benar-salah") &&
            (!body.country || body.country === "ID"),
        );
        if (path.endsWith("/consume")) check(body.bonus === true);
        const previous = game.snapshot(uid).round;
        const next = game.change(uid, "start", null, body);
        // A second tab starting a round also stops any unfinished ad. Pending
        // rewards still settle independently through the publisher inbox.
        if (
          previous?.status === "RESULT" &&
          previous.id !== next.round.id &&
          game.snapshot(uid).round?.id === next.round.id
        ) {
          ads.interrupt(uid, previous.id);
        }
        return send(next);
      }
      const parts =
        /^\/v1\/game-sessions\/([a-f0-9-]{36})\/(turns|finish|report|ad-offers)$/.exec(
          path,
        );
      check(parts, 404);
      const [, roundId, op] = parts;
      if (op === "ad-offers") {
        game.eligible(uid, roundId);
        let audio;
        try {
          audio = await ads.action(uid, roundId, body);
        } catch {
          check(false, 409, "Sesi audio tidak valid.");
        }
        return send({ audio, profile: game.profile(uid) });
      }
      return send(game.change(uid, op, roundId, body));
    } catch (err) {
      if (res.headersSent) return res.destroy();
      if (!err.status)
        console.warn("Kicau request failed", err.code || err.name);
      send(
        { error: err.status ? err.message : "Layanan belum tersedia." },
        err.status || 500,
      );
    }
  });
  server.on("close", () => {
    clearInterval(job);
    game.db.close();
  });
  return server;
}
if (import.meta.main) {
  const host = process.env.HOST || "127.0.0.1",
    port = Number(process.env.PORT || 3220);
  serve(
    process.env.GAME_DB ||
      fileURLToPath(new URL("voice.sqlite", import.meta.url)),
  ).listen(port, host, () =>
    console.log(`Kuis Kicau · TEST · http://${host}:${port}`),
  );
}

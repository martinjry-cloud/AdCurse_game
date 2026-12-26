import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { check, openAds, same } from "./service.js";

const files = {
  "/": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/style.css": ["style.css", "text/css"],
};
const json = (res, obj, status = 200) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
};
function localHook(value) {
  if (!value) return null;
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    url.username ||
    url.password ||
    url.hash ||
    url.search
  )
    throw Error("Webhook must be an HTTP URL on 127.0.0.1, without credentials, query or fragment");
  return url.href;
}
async function payload(req, path) {
  const max = path === "/v1/admin/campaigns" ? 2_100_000 : 16_384;
  check(/^application\/json(?:;|$)/i.test(req.headers["content-type"] || ""));
  check(!(+req.headers["content-length"] > max), "BODY_TOO_LARGE", 413);
  let size = 0;
  const chunks = [];
  for await (const bytes of req) {
    size += bytes.length;
    check(size <= max, "BODY_TOO_LARGE", 413);
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    check(false);
  }
}
export function makeServer(env) {
  const credentials = {
    admin: env.ADS_ADMIN_KEY,
    advertiser: env.ADS_ADVERTISER_KEY,
    finance: env.ADS_FINANCE_KEY,
    "voice-id": env.VOICE_AD_KEY,
    "curse-id": env.CURSE_AD_KEY,
  };
  const users = Object.entries(credentials).filter(([, key]) => key);
  if (
    users.some(([, key]) => !/^[!-~]{32,256}$/.test(key)) ||
    new Set(users.map(([, key]) => key)).size !== users.length
  )
    throw Error("Use separate keys of 32–256 printable ASCII characters without spaces");
  const hooks = {
    "voice-id": localHook(env.VOICE_WEBHOOK),
    "curse-id": localHook(env.CURSE_WEBHOOK),
  };
  const ads = openAds({
    file: env.ADS_DB || join(import.meta.dirname, "ads.sqlite"),
    keys: credentials,
  });
  const flush = () => ads.flush(hooks).catch(() => console.warn("Outbox temporarily unavailable"));
  const timer = setInterval(flush, 1000);
  timer.unref();
  const counts = new Map();
  function limit(user, max) {
    const period = Math.floor(Date.now() / 60000);
    const last = counts.get(user);
    const n = last?.period === period ? last.n + 1 : 1;
    counts.set(user, { period, n });
    check(n <= max, "RATE_LIMIT", 429);
  }
  const server = createServer({ requestTimeout: 12000, headersTimeout: 8000 }, async (req, res) => {
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("cross-origin-resource-policy", "same-origin");
    res.setHeader(
      "content-security-policy",
      "default-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    const id = randomUUID();
    res.setHeader("x-request-id", id);
    try {
      const { host, origin, authorization } = req.headers;
      check(
        /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) && (!origin || origin === "http://" + host),
        "FORBIDDEN",
        403,
      );
      const url = new URL(req.url, "http://" + host),
        path = url.pathname;
      const get = req.method === "GET";
      check(get || req.method === "POST", "METHOD_NOT_ALLOWED", 405);
      if (get && path === "/healthz") return json(res, { ok: true, mode: "TEST" });
      if (get && path === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (get && Object.hasOwn(files, path)) {
        const [name, type] = files[path];
        res.setHeader("content-type", type + "; charset=utf-8");
        res.end(readFileSync(new URL("./public/" + name, import.meta.url)));
        return;
      }
      const audio = (bytes) => {
        res.writeHead(200, { "content-type": "audio/wav", "content-length": bytes.byteLength });
        res.end(bytes);
      };
      const track = /^\/media\/([\w-]+)$/.exec(path);
      if (get && track) return audio(ads.media(track[1], url.searchParams.get("sig")));
      const user = users.find(([, key]) => same(authorization, "Bearer " + key))?.[0];
      limit(user, user ? 1200 : 60);
      check(user, "UNAUTHENTICATED", 401);
      const preview = /^\/v1\/admin\/campaigns\/([\w-]+)\/audio$/.exec(path);
      if (get && preview) return audio(ads.preview(user, preview[1]));
      const b = get ? { offset: Number(url.searchParams.get("offset")) } : await payload(req, path);
      const result = ads.request(user, req.method, path, b, req.headers["idempotency-key"]);
      json(res, result);
      if (!get && (result.state === "VERIFIED" || result.queued)) flush();
    } catch (e) {
      const status = Number.isInteger(e.status) ? e.status : 503;
      const code = status === 503 ? "TEMPORARY_UNAVAILABLE" : e.message;
      json(
        res,
        {
          code,
          message: "error." + code.toLowerCase(),
          retryable: [429, 503].includes(status),
          request_id: id,
        },
        status,
      );
    }
  });
  server.on("close", () => {
    clearInterval(timer);
    ads.db.close();
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  const port = Number(process.env.PORT || 3210);
  const admin = process.env.ADS_ADMIN_KEY || randomBytes(24).toString("hex");
  const server = makeServer({ ...process.env, ADS_ADMIN_KEY: admin });
  server.listen(port, "127.0.0.1", () => {
    console.log("Suara Ads · TEST · http://127.0.0.1:" + server.address().port);
    if (!process.env.ADS_ADMIN_KEY) console.log("Kunci admin lokal sementara:", admin);
  });
}

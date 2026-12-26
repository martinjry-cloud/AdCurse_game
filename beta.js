// One invitation per participant. Game servers only see game-scoped identifiers.
// The console and signed delivery endpoints are never forwarded to a visitor.
import { createServer, request } from "node:http";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import {
  openDB,
  issue,
  invalidate,
  login,
  logout,
  authenticate,
  lifetime,
} from "./저주정화게임/access.js";
import { share } from "./저주정화게임/tunnel.js";
import { scene } from "./음성광고게임/public/art.js";

const root = import.meta.dirname;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const payload = async (req) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw Error();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};
function forward(req, res, url, path, body, user, key) {
  // Construct fresh upstream headers. No client cookies, forwarding headers,
  // admin credentials, arbitrary destinations or injected identity are accepted.
  const headers = {
    authorization: "Bearer " + key,
    "x-playtest-user": user,
    origin: url,
  };
  if (body) {
    headers["content-type"] = "application/json";
    headers["content-length"] = body.length;
  }
  if (req.headers.range && /^bytes=\d+-\d*$/.test(req.headers.range))
    headers.range = req.headers.range;
  const failed = () => {
    if (res.headersSent) res.destroy();
    else res.writeHead(503).end('{"error":"Coba lagi sebentar."}');
  };
  const rpc = request(
    url,
    { path, method: req.method, headers, signal: AbortSignal.timeout(15000) },
    (reply) => {
      for (const [name, value] of Object.entries(reply.headers)) {
        if (
          [
            "content-type",
            "content-length",
            "content-range",
            "accept-ranges",
            "content-security-policy",
            "permissions-policy",
            "cross-origin-resource-policy",
          ].includes(name)
        )
          res.setHeader(name, value);
      }
      res.writeHead(reply.statusCode);
      reply.on("error", failed).pipe(res);
    },
  );
  rpc.on("error", failed);
  res.once("close", () => {
    if (!res.writableEnded) rpc.destroy();
  });
  rpc.end(body);
}

export function gateway({ dir, voice, curse, keys }) {
  const db = openDB(join(dir, "access.sqlite"));
  const template = readFileSync(join(root, "beta.html"), "utf8");
  const page = (signed, error = false) =>
    template
      .replace(
        /<!--(guest|member)-->([\s\S]*?)<!--end-->/g,
        (_, group, section) => ((group === "member") === signed ? section : ""),
      )
      .replace(
        "{{error}}",
        error ? "Periksa kode undangan. 초대 코드를 확인해 주세요." : "",
      )
      .replace("{{bird}}", scene);
  const signed = page(true),
    guest = page(false),
    bad = page(false, true);

  // Sessions from a previous server process cannot be revived by backup restore.
  db.exec("DELETE FROM sessions");
  let failures = 0;
  const sweep = setInterval(() => {
    failures = 0;
    db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  }, 60000);
  sweep.unref();
  const handler = async (req, res, _local, secure = false) => {
    const fail = (status) =>
      res
        .writeHead(status, {
          "content-type": "application/json; charset=utf-8",
        })
        .end('{"error":"Akses tidak tersedia."}');
    const html = (content, status = 200) =>
      res
        .writeHead(status, { "content-type": "text/html; charset=utf-8" })
        .end(content);
    const home = () => res.writeHead(303, { location: "/" }).end();
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    try {
      const authority = req.headers.host;
      if (!secure && authority !== "127.0.0.1:" + req.socket.localPort)
        return fail(403);
      const post = req.method === "POST";
      if (!post && !["GET", "HEAD"].includes(req.method)) return fail(405);
      if (
        post &&
        (req.headers.origin !== (secure ? "https://" : "http://") + authority ||
          (req.headers["sec-fetch-site"] &&
            req.headers["sec-fetch-site"] !== "same-origin"))
      )
        return fail(403);
      const path = req.url.split("?")[0];
      if (
        !/^\/[a-zA-Z0-9_.\/-]*$/.test(path) ||
        path.includes("..") ||
        path.includes("//")
      )
        return fail(404);
      if (!post && path === "/healthz") return res.end("ok");
      const name = secure ? "__Host-adcurse-beta" : "adcurse-beta";
      const token = req.headers.cookie
        ?.split(/; */)
        .find((v) => v.startsWith(name + "="))
        ?.slice(name.length + 1);
      const session = token && /^[a-f0-9]{64}$/.test(token) ? token : null;
      const set = (value) =>
        res.setHeader(
          "Set-Cookie",
          name +
            "=" +
            value +
            "; HttpOnly; Path=/; SameSite=Lax; Max-Age=" +
            (value ? lifetime : 0) +
            (secure ? "; Secure" : ""),
        );
      const member = authenticate(db, session);
      if (path === "/login" && post) {
        if (failures >= 80) return fail(429);
        if (
          !req.headers["content-type"]?.startsWith(
            "application/x-www-form-urlencoded",
          )
        )
          return fail(415);
        const code = new URLSearchParams((await payload(req)).toString()).get(
          "code",
        );
        const result = login(db, code);
        if (!result) {
          failures++;
          return html(bad, 401);
        }
        if (session) logout(db, session);
        set(result.session);
        return home();
      }
      if (!post && path === "/") return html(member ? signed : guest);
      if (!member) {
        if (!post && ["/id", "/id/", "/kr", "/quiz/", "/quiz"].includes(path))
          return home();
        return fail(401);
      }
      if (post && path === "/logout") {
        logout(db, session);
        set("");
        return home();
      }
      if (!post && path === "/quiz")
        return res.writeHead(303, { location: "/quiz/" }).end();
      const quiz = path.startsWith("/quiz/");
      const route = quiz ? path.slice(5) : path === "/kr" ? "/" : path;
      if (
        route.startsWith("/v1/webhooks") ||
        route.startsWith("/v1/admin") ||
        route === "/healthz"
      )
        return fail(404);
      const api = ["/api", "/api/id"].includes(route);
      if (post && (quiz ? !route.startsWith("/v1/") : !api)) return fail(404);
      if (
        post &&
        req.headers["content-type"]?.split(";")[0] !== "application/json"
      )
        return fail(415);
      const body = post ? await payload(req) : null;
      // Recheck after a slow body read. The console may have revoked access.
      if (post && authenticate(db, session) !== member) return fail(401);
      if (api && post) {
        const data = JSON.parse(body);
        if (data.op === "logout") {
          logout(db, session);
          set("");
          return res.end('{"ok":true}');
        }
        if (data.op === "login") return fail(403);
      }
      const scope = quiz ? "voice" : route === "/api/id" ? "id" : "kr";
      forward(
        req,
        res,
        quiz ? voice : curse,
        route,
        body,
        sha(scope + "." + member),
        quiz ? keys.voice : keys.curse,
      );
    } catch {
      if (res.headersSent) res.destroy();
      else fail(400);
    }
  };
  const server = createServer(
    { requestTimeout: 16000, headersTimeout: 10000 },
    handler,
  );
  let endShare,
    closed = false;
  function close() {
    if (closed) return;
    closed = true;
    endShare?.();
    clearInterval(sweep);
    db.close();
  }
  server.once("close", close);
  const list = () =>
    db
      .prepare(
        "SELECT number,digest is not null AS active FROM invites ORDER BY number",
      )
      .all();
  return {
    server,
    handler,
    close,
    list,
    issue: (number) => issue(db, number),
    revoke: (number) => invalidate(db, number),
    async share(log) {
      if (endShare) return log("공유 중이거나 연결을 기다리는 중입니다.");
      if (
        !existsSync(
          join(root, "저주정화게임/runtime/cloudflared-windows-amd64.exe"),
        )
      )
        return log("공유 도구가 포함된 Windows 초대 서버판에서 사용하세요.");
      endShare = await share(handler, log, () => {
        endShare = undefined;
      });
      if (closed) endShare?.();
    },
    unshare: () => endShare?.(),
  };
}

export function operator({ home, ads, roles, dir, beta, stop }) {
  const show = ({ number, code }) =>
    console.log("초대 번호", number, " · 코드", code);
  console.log(
    "\nAdCurse · 비공개 테스트 서버\n내 PC 입장 화면",
    home,
    "\n기록과 백업",
    dir,
  );
  if (!beta.list().length) {
    console.log("본인용 코드를 안전하게 보관하세요.");
    show(beta.issue());
  }
  console.log(
    "1  초대 코드 발급    4  번호 확인    R 번호  재발급    D 번호  폐기",
  );
  console.log(
    "2  외부 공유 시작    3  공유 중단    A  광고 콘솔 키    0  종료",
  );
  console.log(
    "현재 PC에서만 열립니다. 2를 입력하면 Cloudflare 임시 HTTPS로 입장 화면이 공개됩니다.",
  );
  console.log(
    "https://www.cloudflare.com/website-terms/ · 주소와 개인별 코드는 별도로 전달하세요.",
  );
  const input = createInterface({ input: process.stdin, terminal: false });
  beta.server.once("close", () => input.close());
  void (async () => {
    for await (const line of input) {
      const cmd = line.trim().toUpperCase();
      const edit = /^(R|D) ([1-9]\d{0,7})$/.exec(cmd);
      try {
        if (cmd === "0") {
          input.close();
          await stop();
          break;
        } else if (cmd === "1") show(beta.issue());
        else if (cmd === "2") await beta.share(console.log);
        else if (cmd === "3") {
          beta.unshare();
          console.log("외부 공유가 꺼졌습니다.");
        } else if (cmd === "4")
          console.log(
            "초대 번호",
            beta
              .list()
              .map((r) => r.number + (r.active ? "" : "(폐기)"))
              .join(", "),
          );
        else if (edit && edit[1] === "R") show(beta.issue(Number(edit[2])));
        else if (edit) {
          beta.revoke(Number(edit[2]));
          console.log("번호", edit[2], "폐기 완료");
        } else if (cmd === "A")
          console.log(
            "외부 공유 금지",
            ads,
            "\n관리자",
            roles.ADS_ADMIN_KEY,
            "\n광고주",
            roles.ADS_ADVERTISER_KEY,
            "\n재무 담당",
            roles.ADS_FINANCE_KEY,
          );
        else
          console.log(
            "1 발급  2 공유  3 중단  4 목록  R 번호  D 번호  A 콘솔  0 종료",
          );
      } catch {
        console.error("번호와 서버 상태를 확인해 주세요.");
      }
    }
  })().catch(() => console.error("콘솔 입력을 확인하세요."));
}

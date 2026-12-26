import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { request } from "node:http";
import { PassThrough } from "node:stream";
import { issue, openDB } from "./access.js";
import { quickAddress, share } from "./tunnel.js";

test("only Quick Tunnel game addresses are recognized", () => {
  assert.equal(
    quickAddress("| https://first-123.trycloudflare.com  |"),
    "first-123.trycloudflare.com",
  );
  for (const url of [
    "http://example.trycloudflare.com",
    "https://api.trycloudflare.com/tunnel",
    "https://host.trycloudflare.com.other.invalid",
    "https://foo.trycloudflare.com@other.invalid",
  ]) {
    assert.equal(quickAddress(url), undefined);
  }
});

test(
  "desktop sharing waits for the correct origin, uses secure invitations, and disconnects",
  { timeout: 10000 },
  async (t) => {
    // No external service or user data. Simulate only the transport to the real local game handler.
    process.env.DB = "file:desktop-test?mode=memory&cache=shared";
    process.env.BACKUP_DIR = "";
    const db = openDB();
    t.after(() => db.close());
    const owner = issue(db);
    const { handleRequest } = await import("./server.js");
    const hostname = "desktop-check.trycloudflare.com";
    const https = "https://" + hostname;
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      pid: 1,
      exitCode: null,
      kill() {
        this.exitCode = 0;
      },
    });
    let base;
    function run(executable, args, options) {
      assert.ok(executable.endsWith("cloudflared-windows-amd64.exe"));
      assert.equal(args[1], "--config");
      assert.ok(args[2].endsWith("quick.yml"));
      assert.equal(options.env.TUNNEL_NAME, undefined);
      base = args.at(-1);
      assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
      return child;
    }
    function send(path, data, override = {}) {
      return new Promise((resolve, reject) => {
        const req = request(
          base + path,
          {
            method: data ? "POST" : "GET",
            headers: {
              host: hostname,
              "x-forwarded-proto": "https",
              origin: https,
              "content-type": "application/json",
              ...override,
            },
          },
          async (res) => {
            let text = "";
            for await (const block of res) text += block;
            resolve({ status: res.statusCode, text, headers: res.headers });
          },
        );
        req.on("error", reject);
        req.end(JSON.stringify(data));
      });
    }
    const ready = Promise.withResolvers();
    let attempts = 0,
      closed = 0;
    const stop = await share(
      handleRequest,
      (line) => {
        if (line.includes(https)) ready.resolve(attempts);
      },
      () => closed++,
      run,
      async (url) => {
        assert.equal(url, https + "/healthz");
        // A healthy unrelated upstream must not result in a shareable link.
        if (++attempts === 1) return new Response("ok");
        const result = await send("/healthz");
        return new Response(result.text, {
          headers: result.headers,
          status: result.status,
        });
      },
    );
    t.after(() => stop());
    assert.equal((await send("/")).status, 403);
    child.stderr.write("| " + https + " |\n");
    assert.equal(await ready.promise, 2);
    assert.equal(
      (await send("/", null, { host: "wrong.invalid" })).status,
      403,
    );
    assert.equal(
      (await send("/", null, { "x-forwarded-proto": "http" })).status,
      403,
    );
    assert.equal(
      (await send("/api", { op: "state" }, { origin: "https://other.invalid" }))
        .status,
      403,
    );
    assert.equal((await send("/api", { op: "state" })).status, 401);
    const login = await send("/api", { op: "login", code: owner.code });
    assert.equal(login.status, 200);
    const token = login.headers["set-cookie"][0];
    assert.match(token, /^__Host-inyeon=.*; Secure$/);
    const cookie = token.split(";")[0];
    const stored = await send("/api", { op: "state" }, { cookie });
    assert.equal(stored.status, 200);
    assert.equal(JSON.parse(stored.text).solo, false);
    assert.equal(
      (
        await send(
          "/api",
          { op: "state" },
          { cookie: cookie.replace("__Host-", "") },
        )
      ).status,
      401,
    );
    stop();
    assert.equal(child.exitCode, 0);
    assert.equal(closed, 1);
    await assert.rejects(send("/"));
  },
);

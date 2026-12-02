import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { createBetaAccessRouter, accessToken, readCookie, BETA_COOKIE } =
  await import("./beta-access.ts");
const { env } = await import("../env.ts");

const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

function serve(code = "100326", secure = false) {
  const app = express();
  app.use(express.json());
  app.use(createBetaAccessRouter({ code: () => code, secure: () => secure }));
  return new Promise<string>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      servers.push(server);
      const addr = server.address();
      if (addr === null || typeof addr === "string") throw new Error("no port");
      resolve(`http://127.0.0.1:${String(addr.port)}`);
    });
  });
}

const post = (origin: string, body: unknown) =>
  fetch(`${origin}/api/beta-access`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const status = (origin: string, cookie?: string) =>
  fetch(`${origin}/api/beta-access`, cookie ? { headers: { cookie } } : {});

void describe("beta access code", () => {
  void it("defaults to the owner's code when the env var is unset", () => {
    assert.equal(env.BETA_ACCESS_CODE, process.env.BETA_ACCESS_CODE ?? "100326");
  });

  void it("lets the right code in with a long-lived httpOnly cookie", async () => {
    const origin = await serve();
    const res = await post(origin, { code: " 100326 " });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    const set = res.headers.get("set-cookie") ?? "";
    assert.match(set, new RegExp(`^${BETA_COOKIE}=${accessToken("100326")};`));
    assert.match(set, /HttpOnly/i);
    assert.match(set, /SameSite=Lax/i);
    assert.match(set, /Path=\//);
    assert.match(set, /Max-Age=31536000/);
    assert.doesNotMatch(set, /100326/, "the cookie never carries the code itself");
    assert.doesNotMatch(set, /Secure/i, "plain http outside production");
  });

  void it("marks the cookie Secure in production", async () => {
    const origin = await serve("100326", true);
    const res = await post(origin, { code: "100326" });
    assert.match(res.headers.get("set-cookie") ?? "", /Secure/i);
  });

  void it("refuses a wrong code with a short error and no cookie", async () => {
    const origin = await serve();
    const res = await post(origin, { code: "123456" });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: "That code didn't work.", code: "WRONG_CODE" });
    assert.equal(res.headers.get("set-cookie"), null);
  });

  void it("refuses an empty or missing code as a bad request", async () => {
    const origin = await serve();
    assert.equal((await post(origin, { code: "   " })).status, 400);
    assert.equal((await post(origin, {})).status, 400);
  });

  void it("answers whether this browser holds the cookie", async () => {
    const origin = await serve();
    const none = await status(origin);
    assert.equal(none.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await none.json(), { granted: false });
    assert.deepEqual(await (await status(origin, `${BETA_COOKIE}=forged`)).json(), {
      granted: false,
    });
    const good = `theme=dark; ${BETA_COOKIE}=${accessToken("100326")}`;
    assert.deepEqual(await (await status(origin, good)).json(), { granted: true });
  });

  void it("signs every browser out when the code changes", async () => {
    const origin = await serve("777777");
    const old = `${BETA_COOKIE}=${accessToken("100326")}`;
    assert.deepEqual(await (await status(origin, old)).json(), { granted: false });
  });
});

void describe("readCookie", () => {
  void it("finds one cookie among several and decodes it", () => {
    assert.equal(readCookie("a=1; b=two%20words; c=3", "b"), "two words");
    assert.equal(readCookie("a=1", "b"), null);
    assert.equal(readCookie(undefined, "b"), null);
    assert.equal(readCookie("b=%E0%A4%A", "b"), null);
  });
});

/**
 * SEC-015 residual — the auth middleware on `@privy-io/node`.
 *
 * 1. The SDK's own verifier, fed real ES256 tokens signed here with a
 *    throwaway key: a good token passes, and a wrong audience, a wrong
 *    issuer, an expired token, another key and an HS256 token all fail.
 * 2. The middleware: a verified token sets the user and the first linked
 *    wallet (lower-cased); any failure leaves the request unauthenticated.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import { webcrypto } from "node:crypto";
import { SignJWT } from "jose";
import { verifyAccessToken } from "@privy-io/node";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { createAttachAuth } = await import("./auth.ts");

const APP_ID = "app-synthetic-1";
const USER = "did:privy:synthetic-user";

const es256 = (): Promise<webcrypto.CryptoKeyPair> =>
  webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const { privateKey, publicKey } = await es256();
const other = await es256();

async function token(
  over: { aud?: string; iss?: string; exp?: number; key?: webcrypto.CryptoKey } = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ sid: "session-1" })
    .setProtectedHeader({ alg: "ES256", typ: "JWT" })
    .setSubject(USER)
    .setIssuer(over.iss ?? "privy.io")
    .setAudience(over.aud ?? APP_ID)
    .setIssuedAt(now - 10)
    .setExpirationTime(over.exp ?? now + 3600)
    .sign(over.key ?? privateKey);
}

const verify = (t: string) =>
  verifyAccessToken({ access_token: t, app_id: APP_ID, verification_key: publicKey });

void describe("SEC-015 residual — @privy-io/node token verification", () => {
  void it("accepts a token for this app from privy.io", async () => {
    const claims = await verify(await token());
    assert.equal(claims.user_id, USER);
    assert.equal(claims.app_id, APP_ID);
  });

  void it("refuses another app's, another issuer's, an expired, or a foreign-key token", async () => {
    const past = Math.floor(Date.now() / 1000) - 60;
    for (const [what, t] of [
      ["audience", await token({ aud: "another-app" })],
      ["issuer", await token({ iss: "evil.example" })],
      ["expired", await token({ exp: past })],
      ["key", await token({ key: other.privateKey })],
    ] as const) {
      await assert.rejects(verify(t), Error, what);
    }
  });

  void it("refuses an HS256 token (no algorithm confusion)", async () => {
    const hs = await new SignJWT({ sid: "s" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(USER)
      .setIssuer("privy.io")
      .setAudience(APP_ID)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("a".repeat(32)));
    await assert.rejects(verify(hs));
  });
});

function run(
  api: Parameters<typeof createAttachAuth>[0],
  authorization?: string,
): Promise<Request> {
  const req = {
    get: (h: string) => (h.toLowerCase() === "authorization" ? authorization : undefined),
  } as unknown as Request;
  return new Promise((resolve) => {
    void createAttachAuth(api)(req, {} as unknown as Response, () => {
      resolve(req);
    });
  });
}

void describe("SEC-015 residual — attachAuth on the new SDK", () => {
  const good = {
    verifyAccessToken: () => Promise.resolve({ user_id: USER }),
    linkedAccounts: () =>
      Promise.resolve([
        { type: "email", address: "someone@example.test" },
        { type: "wallet", address: "0xABCDEF0000000000000000000000000000000001" },
        { type: "wallet", address: "0x0000000000000000000000000000000000000002" },
      ]),
  };

  void it("sets the user and the first linked wallet, lower-cased", async () => {
    const req = await run(good, "Bearer t");
    assert.equal(req.privyUserId, USER);
    assert.equal(req.walletAddress, "0xabcdef0000000000000000000000000000000001");
  });

  void it("a refused token leaves the request unauthenticated", async () => {
    const req = await run(
      { ...good, verifyAccessToken: () => Promise.reject(new Error("invalid")) },
      "Bearer t",
    );
    assert.equal(req.privyUserId, undefined);
    assert.equal(req.walletAddress, undefined);
  });

  void it("no header, or an empty bearer, never calls Privy", async () => {
    const never = {
      verifyAccessToken: () => Promise.reject(new Error("must not be called")),
      linkedAccounts: () => Promise.reject(new Error("must not be called")),
    };
    assert.equal((await run(never)).privyUserId, undefined);
    assert.equal((await run(never, "Bearer   ")).privyUserId, undefined);
  });

  void it("a user with no wallet is authenticated without an address", async () => {
    const req = await run(
      { ...good, linkedAccounts: () => Promise.resolve([{ type: "email" }]) },
      "Bearer t",
    );
    assert.equal(req.privyUserId, USER);
    assert.equal(req.walletAddress, undefined);
  });
});

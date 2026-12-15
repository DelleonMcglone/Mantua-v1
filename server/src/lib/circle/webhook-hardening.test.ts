/**
 * SEC-006 residual — the Circle webhook's key-id pin, negative key cache and
 * refused-delivery rate limit. Synthetic values only; `fetch` is replaced,
 * so nothing reaches Circle.
 */
import { describe, it, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";

const PINNED = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-8888-4777-8666-555555555555";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";
process.env.CIRCLE_API_KEY = "TEST_API_KEY:synthetic:synthetic";
process.env.CIRCLE_WEBHOOK_KEY_ID = PINNED;

const {
  circleWebhookPublicKey,
  verifyCircleWebhookSignature,
  webhookKeyIdAllowed,
  resetCircleKeyCachesForTests,
  NEGATIVE_CACHE_TTL_MS,
} = await import("./webhook-verify.ts");
const { makeWebhookFailureRateLimiter } = await import("../../middleware/rate-limit.ts");

/** Replace fetch with a counter answering `status`; returns the call log. */
function stubFetch(status: number): { calls: string[]; restore: () => void } {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (input: string | URL | Request) => {
    calls.push(input instanceof Request ? input.url : input.toString());
    return Promise.resolve(new Response(JSON.stringify({}), { status }));
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

beforeEach(() => {
  resetCircleKeyCachesForTests();
});

void describe("SEC-006 residual — key id pinned to CIRCLE_WEBHOOK_KEY_ID", () => {
  void it("allows only the configured id when one is set, any id when unset", () => {
    assert.equal(webhookKeyIdAllowed(PINNED, PINNED), true);
    assert.equal(webhookKeyIdAllowed(PINNED.toUpperCase(), PINNED), true);
    assert.equal(webhookKeyIdAllowed(OTHER, PINNED), false);
    assert.equal(webhookKeyIdAllowed(OTHER, undefined), true);
    assert.equal(webhookKeyIdAllowed(OTHER, ""), true);
  });

  void it("refuses another well-formed id without fetching", async () => {
    const f = stubFetch(200);
    try {
      const ok = await verifyCircleWebhookSignature({
        rawBody: Buffer.from("{}"),
        signature: "c2ln",
        keyId: OTHER,
      });
      assert.equal(ok, false);
    } finally {
      f.restore();
    }
    assert.equal(f.calls.length, 0);
  });
});

void describe("SEC-006 residual — negative key lookups are cached", () => {
  void it("a 4xx answer is remembered: the second lookup does not fetch", async () => {
    const f = stubFetch(404);
    try {
      const t = 1_000_000;
      assert.equal(await circleWebhookPublicKey(OTHER, t), null);
      assert.equal(await circleWebhookPublicKey(OTHER, t + 1000), null);
      assert.equal(f.calls.length, 1);
      // After the TTL the id is looked up again.
      assert.equal(await circleWebhookPublicKey(OTHER, t + NEGATIVE_CACHE_TTL_MS + 1), null);
      assert.equal(f.calls.length, 2);
    } finally {
      f.restore();
    }
  });

  void it("a 5xx answer is Circle's outage, not a verdict: it is retried", async () => {
    const f = stubFetch(503);
    try {
      assert.equal(await circleWebhookPublicKey(OTHER), null);
      assert.equal(await circleWebhookPublicKey(OTHER), null);
      assert.equal(f.calls.length, 2);
    } finally {
      f.restore();
    }
  });
});

void describe("SEC-006 residual — refused deliveries are rate-limited", () => {
  const servers: Server[] = [];
  after(() => {
    for (const s of servers) s.close();
  });

  async function serve(status: number): Promise<string> {
    const app = express();
    app.post("/hook", makeWebhookFailureRateLimiter({ skip: () => false, limit: 3 }), (_r, res) => {
      res.status(status).json({});
    });
    return new Promise((resolve) => {
      const server = app.listen(0, "127.0.0.1", () => {
        servers.push(server);
        const addr = server.address();
        if (addr === null || typeof addr === "string") throw new Error("no port");
        resolve(`http://127.0.0.1:${String(addr.port)}/hook`);
      });
    });
  }

  void it("the fourth refused delivery in a minute gets 429", async () => {
    const url = await serve(401);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await fetch(url, { method: "POST" })).status);
    assert.deepEqual(statuses, [401, 401, 401, 429]);
  });

  void it("signed (200) deliveries are never counted", async () => {
    const url = await serve(200);
    for (let i = 0; i < 6; i++) {
      assert.equal((await fetch(url, { method: "POST" })).status, 200);
    }
  });
});

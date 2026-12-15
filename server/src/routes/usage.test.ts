import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";
process.env.CRON_SECRET = "test-cron-secret-0123456789";

const { createUsageRouter, createUsageSummaryRouter } = await import("./usage.ts");
type Stored = { name: string; surface: string; elapsedMs: number | null };

const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

function serve(router: express.Router): Promise<string> {
  const app = express();
  app.use(express.json());
  app.use(router);
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      servers.push(server);
      resolve(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`);
    });
  });
}

const post = (base: string, body: unknown) =>
  fetch(`${base}/api/usage`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "a-browser/1.0" },
    body: JSON.stringify(body),
  });

describe("POST /api/usage", () => {
  it("stores the name, surface and elapsed time, and nothing else", async () => {
    const stored: Stored[] = [];
    const base = await serve(
      createUsageRouter({
        enabled: () => true,
        save: (e) => {
          stored.push(e);
          return Promise.resolve();
        },
      }),
    );
    const res = await post(base, {
      name: "ask_first_open",
      surface: "phone",
      elapsedMs: 5120,
      message: "analyze the Eagles",
      wallet: "0xabc",
    });
    assert.equal(res.status, 204);
    assert.equal(await res.text(), "");
    assert.deepEqual(stored, [{ name: "ask_first_open", surface: "phone", elapsedMs: 5120 }]);
  });

  it("drops the event while the owner's switch is off", async () => {
    let saves = 0;
    const base = await serve(
      createUsageRouter({
        enabled: () => false,
        save: () => {
          saves += 1;
          return Promise.resolve();
        },
      }),
    );
    assert.equal((await post(base, { name: "agent_manage", surface: "desktop" })).status, 204);
    assert.equal(saves, 0);
  });

  it("refuses a name that is not on the list", async () => {
    let saves = 0;
    const base = await serve(
      createUsageRouter({
        enabled: () => true,
        save: () => {
          saves += 1;
          return Promise.resolve();
        },
      }),
    );
    assert.equal((await post(base, { name: "free text", surface: "desktop" })).status, 400);
    assert.equal(saves, 0);
  });

  it("still answers 204 when the store fails", async () => {
    const base = await serve(
      createUsageRouter({
        enabled: () => true,
        save: () => Promise.reject(new Error("db down")),
      }),
    );
    assert.equal((await post(base, { name: "agent_create", surface: "desktop" })).status, 204);
  });
});

describe("GET /api/ops/usage", () => {
  const router = () =>
    createUsageSummaryRouter({
      now: () => new Date("2026-12-15T00:00:00Z"),
      since: (from) => {
        assert.equal(from.toISOString(), "2026-12-08T00:00:00.000Z");
        return Promise.resolve([
          { name: "ask_first_open", surface: "desktop", elapsedMs: 3000 },
          { name: "trade_submitted", surface: "desktop", elapsedMs: null },
        ]);
      },
    });

  it("is the owner's: no secret, no counts", async () => {
    const base = await serve(router());
    assert.equal((await fetch(`${base}/api/ops/usage?days=7`)).status, 401);
  });

  it("returns the summary for the window asked", async () => {
    const base = await serve(router());
    const res = await fetch(`${base}/api/ops/usage?days=7`, {
      headers: { authorization: "Bearer test-cron-secret-0123456789" },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      days: number;
      firstOpen: { medianMs: number };
      researchToTrade: { trades: number; share: number };
    };
    assert.equal(body.days, 7);
    assert.equal(body.firstOpen.medianMs, 3000);
    assert.deepEqual(body.researchToTrade, { trades: 1, afterResearch: 0, share: 0 });
  });

  it("refuses a window that is not 1 to 365 days", async () => {
    const base = await serve(router());
    const res = await fetch(`${base}/api/ops/usage?days=0`, {
      headers: { authorization: "Bearer test-cron-secret-0123456789" },
    });
    assert.equal(res.status, 400);
  });
});

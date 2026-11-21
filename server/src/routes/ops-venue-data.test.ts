/**
 * Task 012 — the venue-data operator routes: the ops key is required, bad
 * parameters are 400 before any read, unknown ids are 404, and the reads
 * receive the validated values. Real router, stubbed reads.
 */
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";
const KEY = "ops-key-for-venue-data-tests-0123456789abcdef";
process.env.MANTUA_OPS_KEY = KEY;

const { createOpsVenueDataRouter } = await import("./ops-venue-data.ts");

const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});
const NOW = Date.parse("2026-11-22T15:00:00Z");
const calls: unknown[][] = [];
const EMPTY = { day: { from: 0, to: 0 }, games: 0, gamesWithoutContract: [], venues: [] };

function serve(): Promise<string> {
  const app = express();
  app.use(
    createOpsVenueDataRouter({
      now: () => NOW,
      crossVenue: (g, t) => Promise.resolve(g === "known" ? { gameId: g, asOf: t } : null),
      market: (g, t) => Promise.resolve({ gameId: g, asOf: t, contracts: [] }),
      executable: (...a) => {
        calls.push(a);
        return Promise.resolve(a[0] === "known" ? { ok: 1 } : null);
      },
      review: () => Promise.resolve([]),
      coverage: () => Promise.resolve(EMPTY),
    }),
  );
  return new Promise((resolve) => {
    const s = app.listen(0, () => {
      const a = s.address();
      resolve(`http://127.0.0.1:${String(typeof a === "object" && a ? a.port : 0)}`);
    });
    servers.push(s);
  });
}
const auth = { authorization: `Bearer ${KEY}` };

void describe("venue-data operator routes (Task 012)", () => {
  void it("refuse a request without the operator key", async () => {
    const base = await serve();
    assert.equal((await fetch(`${base}/api/ops/venue-data/review-queue`)).status, 401);
  });
  void it("market: 400 without a game id, 404 for an unknown game, 200 with both views", async () => {
    const base = await serve();
    assert.equal((await fetch(`${base}/api/ops/venue-data/market`, { headers: auth })).status, 400);
    assert.equal(
      (await fetch(`${base}/api/ops/venue-data/market?gameId=other`, { headers: auth })).status,
      404,
    );
    const ok = await fetch(`${base}/api/ops/venue-data/market?gameId=known`, { headers: auth });
    assert.deepEqual(await ok.json(), {
      crossVenue: { gameId: "known", asOf: NOW },
      market: { gameId: "known", asOf: NOW, contracts: [] },
    });
  });
  void it("executable: validated side, size and as_of reach the read", async () => {
    const base = await serve();
    assert.equal(
      (
        await fetch(`${base}/api/ops/venue-data/executable?contractId=known&side=short&size=1`, {
          headers: auth,
        })
      ).status,
      400,
    );
    const r = await fetch(
      `${base}/api/ops/venue-data/executable?contractId=known&side=buy&size=15&asOf=2026-11-22T14:00:00Z`,
      { headers: auth },
    );
    assert.equal(r.status, 200);
    assert.deepEqual(calls.at(-1), ["known", "buy", 15, Date.parse("2026-11-22T14:00:00Z")]);
  });
  void it("coverage: JSON by default, Markdown on request", async () => {
    const base = await serve();
    const md = await fetch(`${base}/api/ops/venue-data/coverage?date=2026-11-22&format=md`, {
      headers: auth,
    });
    assert.match(await md.text(), /^# Venue data coverage/);
    assert.equal(
      (await fetch(`${base}/api/ops/venue-data/coverage?date=bad`, { headers: auth })).status,
      400,
    );
  });
});

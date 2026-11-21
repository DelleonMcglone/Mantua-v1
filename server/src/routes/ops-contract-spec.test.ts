/**
 * Task 013 — the contract-spec operator routes: the ops key is required,
 * bad parameters are 400, no spec in force is 404, and a spec comes back
 * with its completeness and plain-language summary. Real router, stubbed reads.
 */
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";
const KEY = "ops-key-for-contract-spec-tests-0123456789";
process.env.MANTUA_OPS_KEY = KEY;

const { createOpsContractSpecRouter } = await import("./ops-contract-spec.ts");
const { input, RETRIEVED } = await import("../lib/contract-spec/extract-fake.ts");
const { extractPolymarketSpec } = await import("../lib/contract-spec/polymarket-extract.ts");

const spec = extractPolymarketSpec(input("moneyline", "Bills"));
const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

function serve(): Promise<string> {
  const app = express();
  app.use(
    createOpsContractSpecRouter({
      now: () => RETRIEVED + 1,
      spec: (id) =>
        Promise.resolve(
          id === "known"
            ? {
                contractId: id,
                version: 1,
                validFrom: RETRIEVED,
                rawHash: "h",
                spec,
                complete: false,
                missing: [],
                diff: null,
                reviewStatus: "initial" as const,
              }
            : null,
        ),
      review: () => Promise.resolve([]),
      history: () => Promise.resolve([]),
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

void describe("contract-spec operator routes (Task 013)", () => {
  void it("refuse a request without the operator key", async () => {
    const base = await serve();
    assert.equal((await fetch(`${base}/api/ops/contract-spec/settlements`)).status, 401);
  });
  void it("400 without an id, 404 with no spec in force, 200 with completeness and summary", async () => {
    const base = await serve();
    assert.equal((await fetch(`${base}/api/ops/contract-spec`, { headers: auth })).status, 400);
    assert.equal(
      (await fetch(`${base}/api/ops/contract-spec?contractId=other`, { headers: auth })).status,
      404,
    );
    const r = (await (
      await fetch(`${base}/api/ops/contract-spec?contractId=known`, { headers: auth })
    ).json()) as { completeness: { complete: boolean }; summary: { nonStandard: string[] } };
    assert.equal(r.completeness.complete, false);
    assert.equal(r.summary.nonStandard[0], "If the game ends tied, YES pays half.");
  });
});

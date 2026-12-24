/**
 * A5 — the portfolio reads answer to the operator key, the one the ops
 * pages send, and no longer to the cron secret. Real router and real
 * guard; the requests that pass the guard stop at the parameter check, so
 * nothing reads a database.
 */
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";
const KEY = "ops-key-for-portfolio-tests-0123456789abcdef";
const CRON = "cron-secret-for-portfolio-tests-0123456789";
process.env.MANTUA_OPS_KEY = KEY;
process.env.CRON_SECRET = CRON;

const { opsPortfolioRouter } = await import("./ops-portfolio.ts");
const { env } = await import("../env.ts");

const PATHS = ["balances", "positions", "pnl", "exposure", "risk"].map(
  (x) => `/api/ops/portfolio/${x}`,
);
const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});
function serve(): Promise<string> {
  const app = express();
  app.use(opsPortfolioRouter);
  return new Promise((resolve) => {
    const s = app.listen(0, () => {
      const a = s.address();
      resolve(`http://127.0.0.1:${String(typeof a === "object" && a ? a.port : 0)}`);
    });
    servers.push(s);
  });
}
const statuses = async (headers: Record<string, string>): Promise<number[]> => {
  const base = await serve();
  return Promise.all(PATHS.map(async (p) => (await fetch(`${base}${p}`, { headers })).status));
};
const each = (status: number) => PATHS.map(() => status);

void describe("the operator's portfolio reads (Task 022, A5)", () => {
  void it("accept the operator key: the request reaches the parameter check", async () => {
    assert.deepEqual(await statuses({ authorization: `Bearer ${KEY}` }), each(400));
  });
  void it("refuse the cron secret, a wrong key and no key", async () => {
    assert.deepEqual(await statuses({ authorization: `Bearer ${CRON}` }), each(401));
    assert.deepEqual(await statuses({ authorization: `Bearer ${KEY}x` }), each(401));
    assert.deepEqual(await statuses({}), each(401));
  });
  void it("are off, not open, when no operator key is set", async () => {
    const e = env as { MANTUA_OPS_KEY?: string | undefined };
    e.MANTUA_OPS_KEY = undefined;
    try {
      assert.deepEqual(await statuses({ authorization: `Bearer ${CRON}` }), each(503));
      assert.deepEqual(await statuses({}), each(503));
    } finally {
      e.MANTUA_OPS_KEY = KEY;
    }
  });
  void it("every route in the file is behind the operator guard, and these are all of them", () => {
    const src = readFileSync(new URL("./ops-portfolio.ts", import.meta.url), "utf8");
    const routes = [...src.matchAll(/opsPortfolioRouter\.\w+\(\s*"([^"]+)",\s*(\w+)/g)];
    assert.deepEqual(
      routes.map((m) => [m[1], m[2]]),
      PATHS.map((p) => [p, "requireOpsAuth"]),
    );
  });
});

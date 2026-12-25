import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { describe, it } from "node:test";

// With these unset the operator routes answer "not configured" before they
// look at the caller. The app reads them when it is imported.
process.env.MANTUA_OPS_KEY = "o".repeat(48);
process.env.CRON_SECRET = "c".repeat(48);
process.env.RESOLUTION_OPS_KEY = "r".repeat(48);
const { app } = await import("../app.ts");

/**
 * D-201 — what a visitor who has not signed in cannot reach. Every route
 * under a private prefix, and every trade route, is asked of the real app
 * with no session and must refuse on identity alone. A new route in these
 * families is covered as soon as it is registered.
 */
const PRIVATE = [
  /^\/api\/(portfolio|paper|activity|notifications|ops|agent)(\/|$)/,
  /^\/api\/(markets|combos)\/(trade|positions|redeem)(\/|$)/,
];
/** What each family refuses a stranger with: sign in, not allowed, or not there at all. */
const REFUSED = new Set([401, 403, 404]);

/** Public on purpose: the uptime monitor's probe, which gives alert ids and counts only. */
const PUBLIC = new Set(["/api/ops/alerts/probe"]);

const ROUTE = /\.(get|post|patch|put|delete)\(\s*"(\/api\/[^"]+)"/g;

function privateRoutes(): { method: string; path: string }[] {
  const dir = import.meta.dirname;
  return readdirSync(dir)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .flatMap((f) => [...readFileSync(join(dir, f), "utf8").matchAll(ROUTE)])
    .map((m) => ({ method: m[1].toUpperCase(), path: m[2] }))
    .filter((r) => PRIVATE.some((p) => p.test(r.path)) && !PUBLIC.has(r.path));
}

void describe("a visitor who has not signed in", () => {
  void it("is refused every trade, paper, portfolio, agent and operator route", async () => {
    const routes = privateRoutes();
    for (const known of [
      "/api/markets/trade/calldata",
      "/api/paper/portfolio",
      "/api/portfolio",
      "/api/agent/chat",
      "/api/ops/metrics",
    ])
      assert.ok(
        routes.some((r) => r.path === known),
        `${known} was not found: the search is broken`,
      );
    const server = app.listen(0);
    try {
      const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
      const open: string[] = [];
      for (const { method, path } of routes) {
        const res = await fetch(base + path.replace(/:\w+/g, "1"), {
          method,
          ...(method === "GET"
            ? {}
            : { headers: { "content-type": "application/json" }, body: "{}" }),
        });
        await res.body?.cancel();
        if (!REFUSED.has(res.status)) open.push(`${method} ${path} ${String(res.status)}`);
      }
      assert.deepEqual(open, []);
    } finally {
      server.close();
    }
  });
});

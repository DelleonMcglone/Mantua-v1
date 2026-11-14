import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";

/**
 * Task 070 / AE-005, D-151 — /api/agent/profile boundary: the patch is
 * validated strictly (handle rule, no posting keys), and an in-range
 * request reaches the lib layer (409 without a user record).
 * Style: `routes/agent-policy.test.ts`.
 */

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { agentProfileRouter } = await import("./agent-profile.ts");
const { db } = await import("../db/client.ts");

const servers: Server[] = [];
const realSelect = db.select.bind(db);
after(() => {
  (db as { select: unknown }).select = realSelect;
  for (const s of servers) s.close();
});

function serve(): Promise<string> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.privyUserId = "did:privy:test-user";
    next();
  });
  app.use(agentProfileRouter);
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      servers.push(server);
      const addr = server.address();
      if (addr === null || typeof addr === "string") throw new Error("no ephemeral port");
      resolve(`http://127.0.0.1:${String(addr.port)}`);
    });
  });
}

function stubNoUser(): void {
  (db as { select: unknown }).select = () => ({
    from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }),
  });
}

async function send(
  origin: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  return fetch(`${origin}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

void describe("/api/agent/profile", () => {
  void it("PATCH rejects an empty patch, a bad handle, an unknown key and the removed posting keys", async () => {
    const origin = await serve();
    for (const body of [
      {},
      { handle: "Bad Handle" },
      { nickname: "x" },
      { postingEnabled: true },
      { postingPolicy: { templates: ["market_update"] } },
    ]) {
      const res = await send(origin, "PATCH", "/api/agent/profile", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(((await res.json()) as { code?: string }).code, "BAD_REQUEST");
    }
  });

  void it("an in-range patch and the read reach the lib layer (409 without a user record)", async () => {
    const origin = await serve();
    stubNoUser();
    const patch = await send(origin, "PATCH", "/api/agent/profile", {
      handle: "sideline_sage",
      displayName: "Sage",
    });
    assert.equal(patch.status, 409);
    assert.equal(((await patch.json()) as { code?: string }).code, "USER_NOT_FOUND");
    assert.equal((await send(origin, "GET", "/api/agent/profile")).status, 409);
  });
});

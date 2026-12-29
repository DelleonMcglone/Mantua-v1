import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, describe, it } from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { createAccountDeletionRouter } = await import("./account-deletion.ts");
type Deps = import("./account-deletion.ts").AccountDeletionDeps;
type Open = NonNullable<Awaited<ReturnType<Deps["open"]>>>;

const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

const row = (status: string): Open => ({
  status,
  requestedAt: new Date("2026-12-29T00:00:00Z"),
  executeAfter: new Date("2027-01-12T00:00:00Z"),
  blockers: [],
});

/** The real router; the caller is named by a header the way a token would name them. */
async function serve(state: { open: Open | null; blockers?: string[]; broken?: boolean }) {
  const seen: string[] = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const who = req.get("x-test-user");
    if (who) req.privyUserId = who;
    next();
  });
  app.use(
    createAccountDeletionRouter({
      ensureUser: (privy) => Promise.resolve(`id-of-${privy}`),
      open: () => (state.broken ? Promise.reject(new Error("db")) : Promise.resolve(state.open)),
      blockers: () => Promise.resolve((state.blockers ?? []) as never),
      schedule: (id) => {
        seen.push(`schedule ${id}`);
        state.open = row("scheduled");
        return Promise.resolve(state.open);
      },
      cancel: (id) => {
        seen.push(`cancel ${id}`);
        if (state.open?.status !== "scheduled") return Promise.resolve(false);
        state.open = null;
        return Promise.resolve(true);
      },
    }),
  );
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => {
      resolve(s);
    });
  });
  servers.push(server);
  const port = (server.address() as { port: number }).port;
  const call = async (method: string, body?: unknown, user: string | null = "me") => {
    const res = await fetch(`http://127.0.0.1:${String(port)}/api/account/deletion`, {
      method,
      headers: { "content-type": "application/json", ...(user ? { "x-test-user": user } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { call, seen };
}

void describe("/api/account/deletion", () => {
  void it("answers no one who is not signed in", async () => {
    const { call, seen } = await serve({ open: null });
    for (const method of ["GET", "POST", "DELETE"])
      assert.equal(
        (await call(method, method === "GET" ? undefined : { confirm: "DELETE" }, null)).status,
        401,
      );
    assert.deepEqual(seen, []);
  });
  void it("deletes the caller's account and no other, whatever the body names", async () => {
    const { call, seen } = await serve({ open: null });
    const res = await call("POST", { confirm: "DELETE", userId: "victim", privyUserId: "victim" });
    assert.equal(res.status, 201);
    assert.deepEqual(seen, ["schedule id-of-me"]);
  });
  void it("needs the exact word", async () => {
    const { call, seen } = await serve({ open: null });
    for (const body of [{}, { confirm: "delete" }, { confirm: true }])
      assert.equal((await call("POST", body)).status, 400);
    assert.deepEqual(seen, []);
  });
  void it("says what must happen first, and schedules nothing", async () => {
    const { call, seen } = await serve({ open: null, blockers: ["funds", "unreadable"] });
    const res = await call("POST", { confirm: "DELETE" });
    assert.equal(res.status, 409);
    assert.deepEqual(
      (res.body["details"] as { code: string }[]).map((d) => d.code),
      ["funds", "unreadable"],
    );
    assert.deepEqual(seen, []);
  });
  void it("returns the open request when asked twice", async () => {
    const { call, seen } = await serve({ open: row("scheduled") });
    assert.equal((await call("POST", { confirm: "DELETE" })).status, 200);
    assert.deepEqual(seen, []);
  });
  void it("cancels while it can, and says when it cannot", async () => {
    const waiting = await serve({ open: row("scheduled") });
    assert.equal((await waiting.call("DELETE", {})).status, 200);
    const started = await serve({ open: row("running") });
    const res = await started.call("DELETE", {});
    assert.equal(res.status, 409);
    assert.equal(res.body["code"], "ALREADY_STARTED");
  });
  void it("does not pass on an internal error", async () => {
    const { call } = await serve({ open: null, broken: true });
    const res = await call("GET");
    assert.equal(res.status, 500);
    assert.ok(!JSON.stringify(res.body).includes("db"));
  });
});

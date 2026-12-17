import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { withJobLease } = await import("./job-lease.ts");
type Store = import("./job-lease.ts").LeaseStore;

/** In-memory lease with the same rule as the SQL: free or expired → take. */
function memoryStore(): Store & { rows: Map<string, { holder: string; expires: number }> } {
  const rows = new Map<string, { holder: string; expires: number }>();
  return {
    rows,
    acquire(name, holder, now, ttlMs) {
      const cur = rows.get(name);
      if (cur && cur.expires >= now.getTime()) return Promise.resolve(false);
      rows.set(name, { holder, expires: now.getTime() + ttlMs });
      return Promise.resolve(true);
    },
    release(name, holder) {
      if (rows.get(name)?.holder === holder) rows.delete(name);
      return Promise.resolve();
    },
  };
}

const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

async function serve(store: Store, gate: Promise<void>, now?: () => Date): Promise<string> {
  const app = express();
  const opts = { name: "resolution", ttlMs: 60_000, store: () => store, ...(now ? { now } : {}) };
  app.get("/job", withJobLease(opts), (_req, res) => {
    void gate.then(() => res.json({ ok: true }));
  });
  return new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => {
      servers.push(s);
      const addr = s.address() as { port: number };
      resolve(`http://127.0.0.1:${String(addr.port)}`);
    });
  });
}

void describe("withJobLease (Track A2)", () => {
  void it("refuses a second run while the first holds the lease, then frees it", async () => {
    const store = memoryStore();
    let finish!: () => void;
    const gate = new Promise<void>((r) => (finish = r));
    const origin = await serve(store, gate);

    const first = fetch(`${origin}/job`);
    await new Promise((r) => setTimeout(r, 50));
    const second = await fetch(`${origin}/job`);
    assert.equal(second.status, 409);
    assert.equal(((await second.json()) as { code: string }).code, "JOB_BUSY");

    finish();
    assert.equal((await first).status, 200);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(store.rows.size, 0, "released after the response");
    assert.equal((await fetch(`${origin}/job`)).status, 200);
  });

  void it("review F-14: a client that disconnects does not free the lease mid-run", async () => {
    const store = memoryStore();
    let finish!: () => void;
    const gate = new Promise<void>((r) => (finish = r));
    const origin = await serve(store, gate);
    const ac = new AbortController();
    const first = fetch(`${origin}/job`, { signal: ac.signal }).catch(() => null);
    await new Promise((r) => setTimeout(r, 50));
    ac.abort(); // like `curl -m 280`
    await first;
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(store.rows.size, 1, "still held while the handler works");
    assert.equal((await fetch(`${origin}/job`)).status, 409);
    finish();
  });

  void it("takes over a lease whose holder died (expired)", async () => {
    const store = memoryStore();
    store.rows.set("resolution", {
      holder: "crashed",
      expires: Date.parse("2026-12-16T00:00:00Z"),
    });
    const origin = await serve(store, Promise.resolve(), () => new Date("2026-12-16T00:00:01Z"));
    assert.equal((await fetch(`${origin}/job`)).status, 200);
  });

  void it("fails closed (503) when the lease cannot be read", async () => {
    const broken: Store = {
      acquire: () => Promise.reject(new Error("db down")),
      release: () => Promise.resolve(),
    };
    const origin = await serve(broken, Promise.resolve());
    const res = await fetch(`${origin}/job`);
    assert.equal(res.status, 503);
    assert.equal(((await res.json()) as { code: string }).code, "JOB_LEASE_UNAVAILABLE");
  });
});

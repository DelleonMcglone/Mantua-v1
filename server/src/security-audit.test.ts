/**
 * Security audit 2026-12-15 (SECURITY_AUDIT_REPORT.md) — negative and
 * regression tests for the findings fixed on this branch, plus a runtime
 * sweep that every operator and cron route refuses an anonymous caller.
 *
 * Synthetic data only: fake wallets, fake receipts, in-memory ledgers.
 * Nothing here reaches a database, a chain or Circle.
 */
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";
// Synthetic operator and cron keys, so the V01 sweep proves "wrong key →
// 401" rather than only "unconfigured → 503". Never a real credential.
process.env.MANTUA_OPS_KEY = "synthetic-ops-key-for-tests-0123456789abcdef";
process.env.CRON_SECRET = "synthetic-cron-secret-for-tests-0123456789ab";
process.env.RESOLUTION_OPS_KEY = "synthetic-resolution-ops-key-for-tests-0123";

const { createMarketFillsRouter } = await import("./routes/market-fills.ts");
type MarketFillsDeps = import("./routes/market-fills.ts").MarketFillsDeps;
const { swapLogs } = await import("./lib/combos/swap-receipt-fixture.ts");
const { makeReserveSpending, reservedSpend } = await import("./lib/spending-cap.ts");
const { buildFinalizationPlan } = await import("./lib/circle/finalize.ts");
const { readFileSync } = await import("node:fs");
const { SafetyError } = await import("./lib/errors.ts");
const { sendFromAgentWallet } = await import("./lib/agent-send.ts");
type AgentSendDeps = import("./lib/agent-send.ts").AgentSendDeps;
const { ensureSession } = await import("./lib/agent-chat.ts");
const { redeemRecordRefusal } = await import("./routes/market-redeem.ts");
const { circleWebhookPublicKey } = await import("./lib/circle/webhook-verify.ts");
const { secretsEqual } = await import("./middleware/cron-auth.ts");
const { isPushServiceEndpoint } = await import("./lib/push/endpoint-host.ts");
const { MARKET_ABI } = await import("./lib/markets-contracts.ts");
const { encodeFunctionData } = await import("viem");

const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

function listen(app: express.Express): Promise<string> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      servers.push(server);
      const addr = server.address();
      if (addr === null || typeof addr === "string") throw new Error("no ephemeral port");
      resolve(`http://127.0.0.1:${String(addr.port)}`);
    });
  });
}

// ─── SEC-001: fills are credited from the receipt, to the caller only ──────

const ROUTER = "0x00000000000000000000000000000000000000f1" as const;
const USDC = "0x3600000000000000000000000000000000000000" as const;
const YES_A = "0x00000000000000000000000000000000000000e2" as const;
const YES_B = "0x00000000000000000000000000000000000000e3" as const;
const ALICE = "0x00000000000000000000000000000000000000a1" as const;
const MALLORY = "0x00000000000000000000000000000000000000b2" as const;
const MARKET_A = `0x${"a".repeat(64)}`;
const MARKET_B = `0x${"b".repeat(64)}`;
const TX = `0x${"c".repeat(64)}`;

interface FillHarness {
  origin: string;
  inserted: { address: string; marketId: string; tokensRaw: string; usdcRaw: string }[];
  artifacts: string[];
}

async function fillsHarness(a: {
  caller: string | undefined;
  txFrom: `0x${string}`;
  logs: ReturnType<typeof swapLogs>;
}): Promise<FillHarness> {
  const inserted: FillHarness["inserted"] = [];
  const artifacts: string[] = [];
  const rpc: MarketFillsDeps["rpc"] = () => ({
    getTransactionReceipt: () => Promise.resolve({ status: "success", logs: a.logs }),
    getTransaction: () => Promise.resolve({ to: ROUTER, from: a.txFrom, input: "0x" as const }),
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.privyUserId = "did:privy:synthetic-caller";
    if (a.caller) req.walletAddress = a.caller;
    next();
  });
  app.use(
    createMarketFillsRouter({
      rpc,
      swapRouterFor: () => ROUTER,
      hookFor: () => null,
      collateralFor: () => USDC,
      yesTokenFor: (marketId) =>
        Promise.resolve(marketId === MARKET_A ? YES_A : marketId === MARKET_B ? YES_B : null),
      insertFill: (row) => {
        inserted.push({
          address: row.address,
          marketId: row.marketId,
          tokensRaw: row.tokensRaw,
          usdcRaw: row.usdcRaw,
        });
        return Promise.resolve(true);
      },
      fillExists: () => Promise.resolve(false),
      recordArtifacts: (_u, marketId, direction, tokensRaw, usdcRaw) => {
        artifacts.push(`${direction}:${marketId}:${tokensRaw}:${usdcRaw}`);
        return Promise.resolve();
      },
      invalidatePositions: () => Promise.resolve(),
      recordActivity: () => Promise.resolve(null),
    }),
  );
  return { origin: await listen(app), inserted, artifacts };
}

async function reportFill(origin: string, body: Record<string, unknown>) {
  const res = await fetch(`${origin}/api/markets/fills`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const aliceBuyOnA = swapLogs({
  yesToken: YES_A,
  usdc: USDC,
  wallet: ALICE,
  direction: "buy",
  tokensRaw: 20_000_000n,
  usdcRaw: 10_000_000n,
});

void describe("SEC-001 — POST /api/markets/fills trusts the receipt, not the report", () => {
  void it("cross-account: another wallet's transaction is refused (403) and nothing is recorded", async () => {
    const h = await fillsHarness({ caller: MALLORY, txFrom: ALICE, logs: aliceBuyOnA });
    const r = await reportFill(h.origin, {
      txHash: TX,
      marketId: MARKET_A,
      direction: "buy",
      tokensRaw: "1",
      usdcRaw: "1",
      chainId: 5042,
    });
    assert.equal(r.status, 403);
    assert.equal(r.body["code"], "WALLET_MISMATCH");
    assert.deepEqual(h.inserted, []);
    assert.deepEqual(h.artifacts, []);
  });

  void it("tampered amounts are ignored: the row carries what the chain moved", async () => {
    const h = await fillsHarness({ caller: ALICE, txFrom: ALICE, logs: aliceBuyOnA });
    const r = await reportFill(h.origin, {
      txHash: TX,
      marketId: MARKET_A,
      direction: "buy",
      // A forged price: 10^29 tokens for 1 micro-USDC would write a ~0% tick.
      tokensRaw: "100000000000000000000000000000",
      usdcRaw: "1",
      chainId: 5042,
    });
    assert.equal(r.status, 201);
    assert.deepEqual(h.inserted, [
      { address: ALICE, marketId: MARKET_A, tokensRaw: "20000000", usdcRaw: "10000000" },
    ]);
    assert.deepEqual(h.artifacts, [`buy:${MARKET_A}:20000000:10000000`]);
  });

  void it("a receipt for market A cannot be reported as a trade of market B (422)", async () => {
    const h = await fillsHarness({ caller: ALICE, txFrom: ALICE, logs: aliceBuyOnA });
    const r = await reportFill(h.origin, {
      txHash: TX,
      marketId: MARKET_B,
      direction: "buy",
      tokensRaw: "20000000",
      usdcRaw: "10000000",
      chainId: 5042,
    });
    assert.equal(r.status, 422);
    assert.equal(r.body["code"], "WRONG_MARKET");
    assert.deepEqual(h.inserted, []);
  });

  void it("a buy receipt cannot be reported as a sell (422)", async () => {
    const h = await fillsHarness({ caller: ALICE, txFrom: ALICE, logs: aliceBuyOnA });
    const r = await reportFill(h.origin, {
      txHash: TX,
      marketId: MARKET_A,
      direction: "sell",
      tokensRaw: "20000000",
      usdcRaw: "10000000",
      chainId: 5042,
    });
    assert.equal(r.status, 422);
    assert.deepEqual(h.inserted, []);
  });

  void it("a caller with no linked wallet is refused (401)", async () => {
    const h = await fillsHarness({ caller: undefined, txFrom: ALICE, logs: aliceBuyOnA });
    const r = await reportFill(h.origin, {
      txHash: TX,
      marketId: MARKET_A,
      direction: "buy",
      tokensRaw: "20000000",
      usdcRaw: "10000000",
    });
    assert.equal(r.status, 401);
    assert.deepEqual(h.inserted, []);
  });

  void it("malformed quantities are rejected before any chain read (400)", async () => {
    const h = await fillsHarness({ caller: ALICE, txFrom: ALICE, logs: aliceBuyOnA });
    for (const bad of ["-1", "1.5", "NaN", "Infinity", "1e30", "9".repeat(31), ""]) {
      const r = await reportFill(h.origin, {
        txHash: TX,
        marketId: MARKET_A,
        direction: "buy",
        tokensRaw: bad,
        usdcRaw: "1",
      });
      assert.equal(r.status, 400, `tokensRaw=${bad}`);
    }
    assert.deepEqual(h.inserted, []);
  });
});

// ─── SEC-002: the agent wallet's daily cap is reserved atomically ──────────

/** An in-process mutex standing in for the Postgres advisory lock. */
function mutex() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(_key: string, fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };
}

function ledger(cap: number) {
  let spent = 0;
  const sleep = () => new Promise((r) => setTimeout(r, 5));
  return {
    spent: () => spent,
    check: async (_a: string, usd: number) => {
      await sleep(); // a real read takes time — the window the race used
      if (spent + usd > cap) {
        throw new SafetyError("spending_cap_exceeded", "over cap", { cap, spent, usd });
      }
    },
    record: async (_a: string, usd: number) => {
      await sleep();
      spent += usd;
      return "2026-12-23";
    },
  };
}

void describe("SEC-002 — concurrent agent sends cannot exceed the daily cap", () => {
  void it("five parallel reservations of 60% of the cap: exactly one passes", async () => {
    const l = ledger(100);
    const reserve = makeReserveSpending({
      lockKey: (a) => Promise.resolve(`k:${a}`),
      withLock: mutex(),
      check: l.check,
      record: l.record,
    });
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => reserve("0xAgent", 60)),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(l.spent(), 60);
  });

  void it("without the lock the same check/record pair overspends (the original bug)", async () => {
    const l = ledger(100);
    const unlocked = makeReserveSpending({
      lockKey: (a) => Promise.resolve(a),
      withLock: (_k, fn) => fn(),
      check: l.check,
      record: l.record,
    });
    await Promise.allSettled(Array.from({ length: 5 }, () => unlocked("0xAgent", 60)));
    assert.ok(l.spent() > 100, "documents why the lock is needed");
  });

  void it("rejects NaN, infinite and negative reservations", async () => {
    const l = ledger(100);
    const reserve = makeReserveSpending({
      lockKey: (a) => Promise.resolve(a),
      withLock: mutex(),
      check: l.check,
      record: l.record,
    });
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      await assert.rejects(reserve("0xAgent", bad));
    }
    assert.equal(l.spent(), 0);
  });

  function sendDeps(over: Partial<AgentSendDeps>, log: string[]): Partial<AgentSendDeps> {
    return {
      getAgentWallet: () =>
        Promise.resolve({
          id: "w1",
          userId: "u1",
          address: "0x00000000000000000000000000000000000000c1",
          circleWalletId: "circle-w1",
        } as unknown as import("./db/schema/agent.ts").AgentWallet),
      assertCustodySend: () => Promise.resolve(),
      priceUsd: () => Promise.resolve(25),
      reserve: (_a, usd) => {
        log.push(`reserve:${String(usd)}`);
        return Promise.resolve("2026-12-23");
      },
      reverse: (_a, usd, spendDate) => {
        assert.equal(spendDate, "2026-12-23", "SC-4: refunds the row it reserved on");
        log.push(`reverse:${String(usd)}`);
        return Promise.resolve();
      },
      create: () => {
        log.push("create");
        return Promise.resolve({ id: "circle-tx-1" });
      },
      recordPending: (row) => {
        const p = row.payload as { provisionalSpendingUsd?: number; provisionalSpendDate?: string };
        assert.equal(p.provisionalSpendDate, "2026-12-23", "the finalizer needs the ledger date");
        log.push(`pending:provisional=${String(p.provisionalSpendingUsd)}`);
        return Promise.resolve();
      },
      awaitReceipt: () =>
        Promise.resolve({ id: "circle-tx-1", txHash: `0x${"9".repeat(64)}`, state: "COMPLETE" }),
      claim: () => Promise.resolve("won"),
      recordPortfolioTx: () => Promise.resolve(),
      transition: () => Promise.resolve(),
      ...over,
    };
  }
  const sendArgs = {
    privyUserId: "did:privy:synthetic",
    to: "0x00000000000000000000000000000000000000d1" as const,
    symbol: "USDC" as const,
    amount: "25",
  };

  void it("reserves before creating the transfer and never records a second time", async () => {
    const log: string[] = [];
    await sendFromAgentWallet(sendArgs, sendDeps({}, log));
    assert.deepEqual(log, ["reserve:25", "create", "pending:provisional=25"]);
  });

  void it("a cap refusal stops the send before Circle is called", async () => {
    const log: string[] = [];
    await assert.rejects(
      sendFromAgentWallet(
        sendArgs,
        sendDeps(
          {
            reserve: () => Promise.reject(new SafetyError("spending_cap_exceeded", "over cap", {})),
          },
          log,
        ),
      ),
      /over cap/,
    );
    assert.deepEqual(log, []);
  });

  void it("a transfer Circle refused hands the reservation back; a lost response keeps it", async () => {
    const refusal = Object.assign(new Error("insufficient funds"), { status: 400 });
    const refused: string[] = [];
    await assert.rejects(
      sendFromAgentWallet(sendArgs, sendDeps({ create: () => Promise.reject(refusal) }, refused)),
      /insufficient funds/,
    );
    assert.deepEqual(refused, ["reserve:25", "reverse:25"]);

    // SC-10 — Circle may have created the transfer before the socket dropped.
    const lost: string[] = [];
    await assert.rejects(
      sendFromAgentWallet(
        sendArgs,
        sendDeps({ create: () => Promise.reject(new Error("socket hang up")) }, lost),
      ),
      /socket hang up/,
    );
    assert.deepEqual(lost, ["reserve:25"]);
  });
});

// ─── SEC-003: a chat session id is honoured only for its owner ─────────────

void describe("SEC-003 — ensureSession scopes the lookup to the caller", () => {
  function fakeDb(found: { id: string }[]) {
    const wheres: SQL[] = [];
    const inserts: unknown[] = [];
    const d = {
      select: () => ({
        from: () => ({
          where: (cond: SQL) => {
            wheres.push(cond);
            return { limit: () => Promise.resolve(found) };
          },
        }),
      }),
      insert: () => ({
        values: (v: unknown) => {
          inserts.push(v);
          return { returning: () => Promise.resolve([{ id: "new-session" }]) };
        },
      }),
    };
    return { d, wheres, inserts };
  }
  const SESSION_A = "11111111-1111-4111-8111-111111111111";

  void it("the session query binds the caller's user id", async () => {
    const f = fakeDb([]);
    await ensureSession(SESSION_A, "user-b", "hi", f.d as never);
    const q = new PgDialect().sqlToQuery(f.wheres[0]);
    assert.match(q.sql, /"user_id"/);
    assert.ok(q.params.includes("user-b"), "owner bound as a parameter");
    assert.ok(q.params.includes(SESSION_A));
  });

  void it("another user's session id (no owned row) starts a fresh session", async () => {
    const f = fakeDb([]);
    const id = await ensureSession(SESSION_A, "user-b", "hi", f.d as never);
    assert.equal(id, "new-session");
    assert.equal(f.inserts.length, 1);
  });

  void it("the owner keeps their session", async () => {
    const f = fakeDb([{ id: SESSION_A }]);
    assert.equal(await ensureSession(SESSION_A, "user-a", "hi", f.d as never), SESSION_A);
    assert.equal(f.inserts.length, 0);
  });
});

// ─── SEC-005: redemption reports ───────────────────────────────────────────

void describe("SEC-005 — /api/markets/redeem/record proves sender and call", () => {
  const redeem = encodeFunctionData({ abi: MARKET_ABI, functionName: "redeem" });
  void it("refuses another wallet's transaction", () => {
    assert.equal(
      redeemRecordRefusal({ txFrom: ALICE, txInput: redeem, callerWallet: MALLORY })?.code,
      "WALLET_MISMATCH",
    );
  });
  void it("refuses a non-redemption call to the market (e.g. split)", () => {
    assert.equal(
      redeemRecordRefusal({ txFrom: ALICE, txInput: "0x12345678", callerWallet: ALICE })?.code,
      "NOT_A_REDEMPTION",
    );
  });
  void it("refuses a caller with no wallet", () => {
    assert.equal(
      redeemRecordRefusal({ txFrom: ALICE, txInput: redeem, callerWallet: undefined })?.status,
      401,
    );
  });
  void it("accepts the caller's own redeem()", () => {
    assert.equal(
      redeemRecordRefusal({ txFrom: ALICE, txInput: redeem, callerWallet: ALICE.toUpperCase() }),
      null,
    );
  });
});

// ─── SEC-006: Circle webhook key id ────────────────────────────────────────

void describe("SEC-006 — a crafted Circle key id is refused without a fetch", () => {
  void it("path segments and junk never reach the authenticated URL", async () => {
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = () => {
      calls += 1;
      return Promise.reject(new Error("must not fetch"));
    };
    try {
      for (const keyId of ["../../v1/w3s/wallets", "abc", "x".repeat(500), "", "a/b"]) {
        assert.equal(await circleWebhookPublicKey(keyId), null, keyId);
      }
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(calls, 0);
  });
});

// ─── SEC-007: constant-time secret comparison ──────────────────────────────

void describe("SEC-007 — secretsEqual", () => {
  void it("matches only the exact secret", () => {
    assert.equal(secretsEqual("s3cret-value", "s3cret-value"), true);
    assert.equal(secretsEqual("s3cret-valuX", "s3cret-value"), false);
    assert.equal(secretsEqual("s3cret", "s3cret-value"), false);
    assert.equal(secretsEqual("", "s3cret-value"), false);
  });
});

// ─── SEC-008: push subscription endpoints ──────────────────────────────────

void describe("SEC-008 — push endpoints must be a browser push service", () => {
  void it("accepts the real push services", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/QGx",
      "https://wns2-par02p.notify.windows.com/w/?token=x",
    ]) {
      assert.equal(isPushServiceEndpoint(ok), true, ok);
    }
  });
  void it("refuses internal, look-alike and non-https targets", () => {
    for (const bad of [
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/hook",
      "https://10.0.0.5/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evilfcm.googleapis.com.example/x",
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://user:pw@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "not a url",
    ]) {
      assert.equal(isPushServiceEndpoint(bad), false, bad);
    }
  });
});

// ─── V01: every operator / cron route refuses an anonymous caller ──────────

void describe("V01 — anonymous callers cannot reach operator or cron routes", () => {
  /** Unauthenticated by design, with the reason (see routes/ops-metrics.ts). */
  const PUBLIC_OPS = new Set(["GET /api/ops/alerts/probe"]);

  void it("every /api/ops/* and /api/cron/* route answers 401 without a valid credential", async () => {
    const { app } = await import("./app.ts");
    const routes: { method: string; path: string }[] = [];
    const walk = (stack: unknown[]) => {
      for (const layer of stack as {
        route?: { path: string | string[]; methods: Record<string, boolean> };
        handle?: { stack?: unknown[] };
      }[]) {
        if (layer.route) {
          const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
          for (const p of paths) {
            for (const m of Object.keys(layer.route.methods)) {
              routes.push({ method: m.toUpperCase(), path: p });
            }
          }
        } else if (layer.handle?.stack) walk(layer.handle.stack);
      }
    };
    walk((app as unknown as { router: { stack: unknown[] } }).router.stack);
    const guarded = routes.filter(
      (r) =>
        (r.path.startsWith("/api/ops/") || r.path.startsWith("/api/cron/")) &&
        r.method !== "OPTIONS" &&
        !PUBLIC_OPS.has(`${r.method} ${r.path}`),
    );
    assert.ok(
      guarded.length >= 40,
      `expected many guarded routes, found ${String(guarded.length)}`,
    );
    const origin = await listen(app);
    const open: string[] = [];
    for (const r of guarded) {
      const url = origin + r.path.replace(/:[A-Za-z]+/g, "00000000-0000-4000-8000-000000000000");
      for (const auth of [undefined, "Bearer wrong-key"]) {
        const headers: Record<string, string> = { "content-type": "application/json" };
        if (auth) headers["authorization"] = auth;
        const res = await fetch(url, {
          method: r.method,
          headers,
          ...(r.method === "GET" || r.method === "HEAD" ? {} : { body: "{}" }),
        });
        await res.arrayBuffer();
        if (res.status !== 401) {
          open.push(
            `${r.method} ${r.path} (${auth ? "bad key" : "no key"}) → ${String(res.status)}`,
          );
        }
      }
    }
    assert.deepEqual(open, [], "operator/cron routes reachable without a valid credential");
  });
});

// ─── SEC-009: request logs never carry credentials ─────────────────────────

void describe("SEC-009 — the request logger redacts credentials", () => {
  void it("Authorization, cookies, the load-test secret and the platform's own tokens do not reach a log line", async () => {
    const pino = (await import("pino")).default;
    const pinoHttp = (await import("pino-http")).default;
    const { loggerOptions } = await import("./lib/logger.ts");
    const lines: string[] = [];
    const logger = pino(loggerOptions, {
      write: (s: string) => {
        lines.push(s);
      },
    });
    const app = express();
    app.use(pinoHttp({ logger }));
    app.get("/x", (_req, res) => {
      res.cookie("mantua_beta", "SYNTHETIC-SET-COOKIE").json({});
    });
    const origin = await listen(app);
    await (
      await fetch(`${origin}/x`, {
        headers: {
          authorization: "Bearer SYNTHETIC-TOKEN-123",
          cookie: "mantua_beta=SYNTHETIC-COOKIE",
          "x-mantua-load-test": "SYNTHETIC-LOAD-SECRET",
          "x-vercel-oidc-token": "SYNTHETIC-OIDC",
          "x-vercel-proxy-signature": "Bearer SYNTHETIC-PROXY-SIGNATURE",
          "x-vercel-sc-headers": '{"Authorization":"Bearer SYNTHETIC-SC"}',
          forwarded: "for=192.0.2.1;host=example.test;sig=SYNTHETIC-FORWARDED",
        },
      })
    ).arrayBuffer();
    await new Promise((r) => setTimeout(r, 50));
    const all = lines.join("");
    assert.ok(all.includes("[redacted]"), "the request was logged, redacted");
    for (const secret of [
      "SYNTHETIC-TOKEN-123",
      "SYNTHETIC-COOKIE",
      "SYNTHETIC-LOAD-SECRET",
      "SYNTHETIC-SET-COOKIE",
      "SYNTHETIC-OIDC",
      "SYNTHETIC-PROXY-SIGNATURE",
      "SYNTHETIC-SC",
      "SYNTHETIC-FORWARDED",
    ]) {
      assert.equal(all.includes(secret), false, secret);
    }
  });
});

/**
 * SEC-010b — the remaining agent money paths (trade buys, basket legs,
 * combos, commerce) reserve the cap before anything is sent, and the
 * reservation is settled exactly once: kept on success, reversed when
 * nothing moved, left to the finalizer once a pending execution exists.
 */
void describe("SEC-010b — agent trades, baskets, combos and commerce reserve the cap", () => {
  function lockedIo(cap: number) {
    const l = ledger(cap);
    const reserve = makeReserveSpending({
      lockKey: (a) => Promise.resolve(`k:${a}`),
      withLock: mutex(),
      check: l.check,
      record: l.record,
    });
    let reversed = 0;
    return {
      l,
      io: {
        reserve,
        reverse: async (_a: string, usd: number) => {
          reversed += usd;
          await l.record(_a, -usd);
        },
      },
      reversed: () => reversed,
    };
  }
  const timeout = () => Object.assign(new Error("pending"), { name: "CircleReceiptTimeoutError" });

  void it("five parallel buys of 60% of the cap: exactly one is sent", async () => {
    const { l, io } = lockedIo(100);
    let sent = 0;
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        reservedSpend(
          "0xAgent",
          60,
          () => {
            sent += 1;
            return Promise.resolve("0xtx");
          },
          { finalizerSettles: true },
          io,
        ),
      ),
    );
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(sent, 1, "refused buys never reach Circle");
    assert.equal(l.spent(), 60);
  });

  void it("a failure before submission hands the reservation back", async () => {
    const { l, io, reversed } = lockedIo(100);
    await assert.rejects(
      reservedSpend(
        "0xAgent",
        40,
        () => Promise.reject(new Error("quote failed")),
        {
          finalizerSettles: true,
        },
        io,
      ),
    );
    assert.equal(reversed(), 40);
    assert.equal(l.spent(), 0);
  });

  void it("after submission a ledgered trade leaves settlement to the finalizer (no double refund)", async () => {
    const { l, io, reversed } = lockedIo(100);
    await assert.rejects(
      reservedSpend(
        "0xAgent",
        40,
        (spend) => {
          spend.sending();
          spend.submitted();
          return Promise.reject(new Error("Circle transaction FAILED"));
        },
        { finalizerSettles: true },
        io,
      ),
    );
    assert.equal(reversed(), 0);
    assert.equal(l.spent(), 40, "the webhook finalizer reverses it from provisionalSpendingUsd");
  });

  void it("an unledgered leg that reverts is reversed; one that times out is kept", async () => {
    const a = lockedIo(100);
    await assert.rejects(
      reservedSpend(
        "0xAgent",
        30,
        (spend) => {
          spend.sending();
          return Promise.reject(
            Object.assign(new Error("reverted"), { name: "CircleTransactionFailedError" }),
          );
        },
        {
          finalizerSettles: false,
        },
        a.io,
      ),
    );
    assert.equal(a.l.spent(), 0);

    const b = lockedIo(100);
    await assert.rejects(
      reservedSpend(
        "0xAgent",
        30,
        (spend) => {
          spend.sending();
          return Promise.reject(timeout());
        },
        { finalizerSettles: false },
        b.io,
      ),
    );
    assert.equal(b.l.spent(), 30, "outcome unknown: the cap keeps it (fails closed)");
  });

  const base = {
    circleTxId: "ctx_1",
    txHash: "0xabc",
    errorReason: null,
    status: "pending",
    source: "webhook" as const,
  };
  const tradePayload = {
    agentAddress: "0xAgent",
    providerEventId: "401",
    outcomeIndex: 0,
    direction: "buy",
    amountRaw: "25000000",
  };
  const comboPayload = {
    comboId: null,
    userId: "usr_1",
    marketId: "0xmarket",
    direction: "buy",
    amountRaw: "25000000",
    expectedOutRaw: "40000000",
    agentAddress: "0xAgent",
  };
  const spendEffects = (plan: ReturnType<typeof buildFinalizationPlan>) =>
    (plan?.effects ?? []).filter((e) => e.type === "record_spend" || e.type === "reverse_spend");

  for (const [kind, payload] of [
    ["agent_trade", tradePayload],
    ["combo_trade", comboPayload],
  ] as const) {
    void it(`${kind}: a reserved buy is not recorded twice on confirm, and is reversed on failure`, () => {
      const p = { ...payload, provisionalSpendingUsd: 25, provisionalSpendDate: "2026-12-23" };
      const ok = buildFinalizationPlan({ ...base, kind, state: "COMPLETE", payload: p });
      assert.deepEqual(spendEffects(ok), []);
      const failed = buildFinalizationPlan({ ...base, kind, state: "FAILED", payload: p });
      assert.deepEqual(spendEffects(failed), [
        {
          type: "reverse_spend",
          walletAddress: "0xAgent",
          usdValue: 25,
          spendDate: "2026-12-23",
        },
      ]);
    });

    void it(`${kind}: with no valid date nothing is refunded, but it is still finalized (SC-4)`, () => {
      for (const date of [undefined, null, "", "2026-13-01", "0000-01-01", "tomorrow", 20261223]) {
        const failed = buildFinalizationPlan({
          ...base,
          kind,
          state: "FAILED",
          payload: { ...payload, provisionalSpendingUsd: 25, provisionalSpendDate: date },
        });
        assert.equal(failed?.outcome, "failed");
        assert.deepEqual(spendEffects(failed), []);
        assert.ok(failed.effects.some((e) => e.type === "audit"));
      }
    });

    void it(`${kind}: an unreserved buy (monitor hedge, older rows) still records at confirm`, () => {
      const ok = buildFinalizationPlan({ ...base, kind, state: "COMPLETE", payload });
      assert.deepEqual(spendEffects(ok), [
        { type: "record_spend", walletAddress: "0xAgent", usdValue: 25 },
      ]);
      const failed = buildFinalizationPlan({ ...base, kind, state: "FAILED", payload });
      assert.deepEqual(spendEffects(failed), []);
    });
  }

  void it("agent_send: the refund names the stored date, and needs a valid one (SC-4)", () => {
    const failed = (provisionalSpendDate: unknown) =>
      buildFinalizationPlan({
        ...base,
        kind: "agent_send",
        state: "FAILED",
        payload: {
          to: "0xTo",
          symbol: "USDC",
          amountDecimal: "25",
          amountAtomic: "25000000",
          usdValue: 25,
          network: "arc",
          agentAddress: "0xAgent",
          provisionalSpendingUsd: 25,
          provisionalSpendDate,
        },
      });
    assert.deepEqual(spendEffects(failed("2026-12-23")), [
      {
        type: "reverse_spend",
        walletAddress: "0xAgent",
        usdValue: 25,
        spendDate: "2026-12-23",
      },
    ]);
    for (const bad of [undefined, null, "", "0000-01-01"]) {
      assert.equal(failed(bad)?.outcome, "failed");
      assert.deepEqual(spendEffects(failed(bad)), []);
    }
  });

  void it("no agent money path uses the racy check-then-record pair any more", () => {
    for (const file of [
      "lib/agent-chat.ts",
      "lib/agent-commerce.ts",
      "lib/combos/combo-agent-tools.ts",
      "lib/agent-send.ts",
    ]) {
      const src = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(src, /\bcheckSpendingCap\(|\brecordSpending\(/, file);
    }
  });

  void it("SC-2: the user-signed trade routes never write the spending ledger themselves", () => {
    // They reserve through guardSpend, atomically and before calldata exists.
    for (const file of ["routes/market-trade.ts", "routes/combos-trade.ts"]) {
      const src = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      assert.match(src, /\bguardSpend\(/, file);
      assert.doesNotMatch(src, /\brecordSpending\b|\breverseSpending\b/, file);
    }
  });

  void it("SC-2: the reservation locks, and reads and writes only on the locked transaction", () => {
    // CI has no database, so guard-spend-db.test.ts does not run there. This
    // keeps the properties it proves from being edited away unnoticed.
    const src = readFileSync(new URL("./lib/spending-cap.ts", import.meta.url), "utf8");
    const body = src.slice(
      src.indexOf("const reserve = async (tx: Conn)"),
      src.indexOf("liveReservations.add(reservation)"),
    );
    assert.ok(body.length > 0);
    const order = [
      /set_config\('lock_timeout'/,
      /capAddressGroup\(lower, tx\)/,
      /for \(const member of \[\.\.\.group\]\.sort\(\)\)/,
      /tx\.execute\(sql`select pg_advisory_xact_lock\(hashtext\(\$\{capLockName\(member\)\}\)\)`\)/,
      /const spendDate = utcDate\(\)/,
      /getDailyCap\(lower, tx\)/,
      /getDailySpend\(member, spendDate, tx\)/,
      /assertCapHeadroom\(cap, spends, usdAmount\)/,
      /writeSpend\(tx, lower, spendDate, usdAmount\)/,
      /isolationLevel: "read committed"/,
    ].map((re) => body.search(re));
    assert.ok(!order.includes(-1), `a step is missing: ${order.join(",")}`);
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
      "the steps are in order",
    );
    // The institution check runs before the transaction opens.
    const fn = src.slice(src.indexOf("export async function reserveSpendIntent"));
    const custody = fn.indexOf("await assertCustodySpend(address, usdAmount)");
    assert.ok(custody > 0 && custody < fn.indexOf("db.transaction"));
    // `db` may appear only to open the transaction.
    assert.equal(body.match(/\bdb\b/g)?.length, 1);
    assert.match(body, /db\.transaction\(reserve/);
  });
});

/**
 * SEC-017 — /api/rpc: a batch is capped, and only the app's own host, the
 * Privy iframe and (outside production) localhost get CORS. Nothing here
 * reaches an upstream: every request is refused, or is a preflight.
 */
void describe("SEC-017 — /api/rpc batch cap and origin check", () => {
  async function proxy(): Promise<string> {
    const { rpcProxyRouter } = await import("./routes/rpc-proxy.ts");
    const app = express();
    app.use(express.json({ limit: "1mb" }));
    app.use(rpcProxyRouter);
    return listen(app);
  }
  const call = (i: number) => ({ jsonrpc: "2.0", id: i, method: "eth_chainId" });

  void it("refuses a batch over the cap and an empty batch, before forwarding", async () => {
    const base = await proxy();
    for (const body of [Array.from({ length: 101 }, (_, i) => call(i)), []]) {
      const res = await fetch(`${base}/api/rpc`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 400);
      const json = (await res.json()) as { error: { code: number } };
      assert.equal(json.error.code, -32600);
    }
  });

  void it("a third-party site gets no CORS and its POST is refused", async () => {
    const base = await proxy();
    const pre = await fetch(`${base}/api/rpc`, {
      method: "OPTIONS",
      headers: { origin: "https://evil.example" },
    });
    assert.equal(pre.headers.get("access-control-allow-origin"), null);
    const res = await fetch(`${base}/api/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify(call(1)),
    });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  });

  void it("the Privy iframe is allowed (preflight echoes its origin, never *)", async () => {
    const base = await proxy();
    const pre = await fetch(`${base}/api/rpc`, {
      method: "OPTIONS",
      headers: { origin: "https://auth.privy.io" },
    });
    assert.equal(pre.headers.get("access-control-allow-origin"), "https://auth.privy.io");
    assert.match(pre.headers.get("vary") ?? "", /Origin/);
  });

  void it("origin rules", async () => {
    const { rpcOriginAllowed, rpcBatchRefusal, MAX_RPC_BATCH } =
      await import("./routes/rpc-proxy.ts");
    assert.equal(rpcOriginAllowed("https://mantua.app", "mantua.app", true), true);
    assert.equal(rpcOriginAllowed("http://mantua.app", "mantua.app", true), false);
    assert.equal(rpcOriginAllowed("https://auth.privy.io", "mantua.app", true), true);
    assert.equal(rpcOriginAllowed("https://privy.io.evil.example", "mantua.app", true), false);
    assert.equal(rpcOriginAllowed("https://evilprivy.io", "mantua.app", true), false);
    assert.equal(rpcOriginAllowed("http://localhost:5173", "localhost:3001", false), true);
    assert.equal(rpcOriginAllowed("http://localhost:5173", "mantua.app", true), false);
    assert.equal(rpcOriginAllowed("null", "mantua.app", true), false);
    assert.equal(rpcBatchRefusal({ method: "eth_chainId" }), null);
    assert.equal(rpcBatchRefusal(Array.from({ length: MAX_RPC_BATCH }, (_, i) => i)), null);
  });
});

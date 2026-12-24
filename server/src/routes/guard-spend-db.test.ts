import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { after, afterEach, describe, it, mock } from "node:test";
import express, { type Router } from "express";
import pg from "pg";

/**
 * SC-2 — the user-signed cap guard against a real Postgres, through the real
 * market and combo routes: concurrency, sibling wallets, failed issuance,
 * retries, database failure, pool exhaustion and the UTC rollover.
 *
 * Runs at the production default pool size (5). Needs a migrated throwaway
 * database (VENUE_TEST_DATABASE_URL); CI has none, so this file is local
 * evidence and is skipped there.
 */
const url = process.env.VENUE_TEST_DATABASE_URL;
const skip = !url && "VENUE_TEST_DATABASE_URL not set";

if (url) {
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = url;
  process.env.DATABASE_POOL_MAX = "5";
  process.env.DATABASE_CONNECT_TIMEOUT_MS = "1500";
  process.env.DATABASE_QUERY_TIMEOUT_MS = "3000";
  // The combo ticket limit sits below the cap; raise it so the cap decides.
  process.env.COMBO_MAX_STAKE_USDC = "10000";
  process.env.PRIVY_APP_ID ??= "test-stub";
  process.env.PRIVY_APP_SECRET ??= "test-stub";
  process.env.LOAD_TEST_SECRET ??= "guard-spend-db-test-secret";
}

const MARKET = `0x${"ab".repeat(32)}`;
const LEGS = [
  { providerEventId: "1", outcomeIndex: 0 },
  { providerEventId: "2", outcomeIndex: 1 },
];
const usdc = (usd: number) => String(usd * 1e6);
const today = () => new Date().toISOString().slice(0, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

void describe("guardSpend against Postgres (SC-2)", { skip }, () => {
  const admin = new pg.Client({ connectionString: url });
  const used: string[] = [];
  const users: string[] = [];
  const servers: Server[] = [];
  let connected = false;
  const sql = async (text: string, params: unknown[] = []) => {
    if (!connected) {
      await admin.connect();
      connected = true;
    }
    return admin.query(text, params);
  };
  const wallet = (prefix = "") => {
    const w = `0x${prefix}${randomBytes(20).toString("hex").slice(prefix.length)}`;
    used.push(w);
    return w;
  };
  /** Dollars and transaction count inked for a wallet on a date. */
  const row = async (w: string, date = today()) => {
    const r = (await sql(
      "select spent_usd::float8 as usd, tx_count as n from daily_wallet_spend where wallet_address = $1 and spend_date = $2",
      [w, date],
    )) as { rows: { usd: number; n: number }[] };
    return r.rows[0] ?? { usd: 0, n: 0 };
  };
  const makeUser = async () => {
    const id = randomUUID();
    users.push(id);
    await sql("insert into users(id, privy_user_id) values ($1, $2)", [id, `test:${id}`]);
    return id;
  };
  const addAgentWallet = (userId: string, address: string, cap: number, chain: string) =>
    sql(
      "insert into agent_wallets(user_id, circle_wallet_id, address, daily_cap_usd, blockchain) values ($1, $2, $3, $4, $5)",
      [userId, `test-${randomUUID()}`, address, cap, chain],
    );
  /** A second connection that holds a lock. Closed after each test even if an
   *  assertion failed first, so a regression fails instead of hanging. */
  const holders: pg.Client[] = [];
  const lockHolder = () => {
    const c = new pg.Client({ connectionString: url });
    holders.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of holders.splice(0)) await c.end().catch(() => undefined);
  });
  const lib = () => import("../lib/spending-cap.ts");
  const pool = async () => {
    const { db } = await import("../db/client.ts");
    return (db as unknown as { $client: pg.Pool }).$client;
  };

  /** A router on an ephemeral app; the caller names its wallet in a header. */
  const serve = (router: Router): Promise<string> => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.privyUserId = "did:privy:test-user";
      req.walletAddress = req.header("x-test-wallet") as `0x${string}`;
      next();
    });
    app.use(router);
    return new Promise((resolve) => {
      const server = app.listen(0, "127.0.0.1", () => {
        servers.push(server);
        const addr = server.address();
        if (addr === null || typeof addr === "string") throw new Error("no port");
        resolve(`http://127.0.0.1:${String(addr.port)}`);
      });
    });
  };
  const post = async (origin: string, path: string, from: string, body: unknown) => {
    const res = await fetch(`${origin}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-test-wallet": from,
        "x-mantua-load-test": process.env.LOAD_TEST_SECRET ?? "",
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as { code?: string; data?: string } };
  };

  /** Both routes with their REAL spending guard; only the builder is fake. */
  const routes = async (build: () => Promise<unknown>) => {
    const { createMarketTradeRouter } = await import("./market-trade.ts");
    const { createComboTradeRouter } = await import("./combos-trade.ts");
    const { DEFAULT_POLICY } = await import("../lib/agent/policy.ts");
    const market = await serve(createMarketTradeRouter({ build: build as never }));
    const leg = (id: string) => {
      const r = {
        marketId: `0x${id.repeat(64)}`,
        providerEventId: id,
        outcomeIndex: 0,
        marketState: "OPEN",
        eventStatus: "scheduled",
        startsAt: new Date(Date.now() + 3_600_000),
        lastPolledAt: new Date(),
        homeTeam: `H${id}`,
        awayTeam: `A${id}`,
        league: "nfl",
      };
      const candidate = {
        marketId: r.marketId,
        providerEventId: id,
        outcomeIndex: 0,
        teamName: r.homeTeam,
        opponentName: r.awayTeam,
        league: "nfl",
        kickoffAt: Math.floor(r.startsAt.getTime() / 1000),
        marketState: "OPEN",
        eventStatus: "scheduled",
        priceBps: 5_000,
        playoffs: false,
      };
      return { r, candidate };
    };
    const legs = [leg("1"), leg("2")];
    const combo = await serve(
      createComboTradeRouter({
        build: build as never,
        userIdOf: () => Promise.resolve("user-1"),
        context: () =>
          Promise.resolve({
            rows: legs.map((l) => l.r),
            candidates: legs.map((l) => l.candidate),
            legs: legs.map((l) => ({ row: l.r, result: "pending" })),
            policy: {
              ...DEFAULT_POLICY,
              combo: {
                ...DEFAULT_POLICY.combo,
                enabled: true,
                maxStakeUsd: 10_000,
                maxOpenExposureUsd: 100_000,
                maxPayoutUsd: 1_000_000,
              },
            },
            openExposureUsd: 0,
          } as never),
      }),
    );
    return {
      market: (from: string, usd: number) =>
        post(market, "/api/markets/trade/calldata", from, {
          providerEventId: "401547401",
          outcomeIndex: 0,
          direction: "buy",
          amountRaw: usdc(usd),
        }),
      marketSell: (from: string, usd: number) =>
        post(market, "/api/markets/trade/calldata", from, {
          providerEventId: "401547401",
          outcomeIndex: 0,
          direction: "sell",
          amountRaw: usdc(usd),
        }),
      combo: (from: string, usd: number) =>
        post(combo, "/api/combos/calldata", from, {
          marketId: MARKET,
          legs: LEGS,
          direction: "buy",
          amountRaw: usdc(usd),
        }),
    };
  };
  const slowBuild = async () => {
    await sleep(40);
    return { to: `0x${"f1".repeat(20)}`, data: "0xdeadbeef", value: "0", quote: {} };
  };
  const ok = (rs: { status: number }[]) => rs.filter((r) => r.status === 200).length;

  after(async () => {
    for (const s of servers) s.close();
    if (!connected) return;
    await sql("delete from daily_wallet_spend where wallet_address = any($1)", [used]);
    await sql("delete from users where id = any($1::uuid[])", [users]);
    await admin.end();
    await (await pool()).end();
  });

  void it("ten concurrent $400 requests against a $500 cap: exactly one calldata, on each route", async () => {
    const r = await routes(slowBuild);
    for (const route of ["market", "combo"] as const) {
      const w = wallet();
      const results = await Promise.all(Array.from({ length: 10 }, () => r[route](w, 400)));
      assert.equal(ok(results), 1, route);
      for (const x of results.filter((x) => x.status !== 200)) {
        assert.equal(x.body.code, "spending_cap_exceeded", route);
        assert.equal(x.body.data, undefined, "a refused request carries no calldata");
      }
      assert.deepEqual(await row(w), { usd: 400, n: 1 }, route);
    }
  });

  void it("the two routes and the agent reservation share one cap when they race", async () => {
    const r = await routes(slowBuild);
    const { reserveSpending } = await lib();
    const w = wallet();
    const agent = { passed: 0 };
    const results = await Promise.all([
      ...Array.from({ length: 6 }, () => r.market(w, 150)),
      ...Array.from({ length: 6 }, () => r.combo(w, 150)),
      reserveSpending(w, 150).then(
        () => agent.passed++,
        () => undefined,
      ),
    ]);
    const issued = ok(
      results.filter((x): x is { status: number; body: object } => typeof x === "object"),
    );
    const { usd } = await row(w);
    assert.equal(usd, (issued + agent.passed) * 150, "the ledger is exactly what was let through");
    assert.ok(usd <= 500, `ledger ${String(usd)}`);
  });

  void it("sibling wallets cannot exceed their shared cap together", async () => {
    const r = await routes(slowBuild);
    const userId = await makeUser();
    const a = wallet();
    const b = wallet();
    await addAgentWallet(userId, a, 500, "ARC");
    await addAgentWallet(userId, b, 500, "ARC-TESTNET");
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        i % 2 ? r.market(i % 4 === 1 ? a : b, 120) : r.combo(i % 4 === 0 ? a : b, 120),
      ),
    );
    assert.equal(ok(results), 4, "4 x 120 = 480 of 500");
    for (const x of results.filter((x) => x.status !== 200)) {
      assert.equal(x.body.code, "spending_cap_exceeded");
    }
    assert.equal((await row(a)).usd + (await row(b)).usd, 480);
  });

  void it("two siblings, one fit: only one of a simultaneous pair is ever issued", async () => {
    const { reserveSpendIntent } = await lib();
    const userId = await makeUser();
    const a = wallet();
    const b = wallet();
    await addAgentWallet(userId, a, 500, "ARC");
    await addAgentWallet(userId, b, 500, "ARC-TESTNET");
    for (let round = 0; round < 25; round++) {
      await sql("delete from daily_wallet_spend where wallet_address = any($1)", [[a, b]]);
      const pair = await Promise.allSettled([
        reserveSpendIntent(a, 400),
        reserveSpendIntent(b, 400),
      ]);
      assert.equal(
        pair.filter((x) => x.status === "fulfilled").length,
        1,
        `round ${String(round)}`,
      );
    }
  });

  void it("a sibling that spends before the first request gets its lock is counted", async () => {
    const { reserveSpendIntent } = await lib();
    const userId = await makeUser();
    const late = wallet("00");
    const first = wallet("ff");
    await addAgentWallet(userId, first, 100, "ARC");
    const holder = lockHolder();
    await holder.connect();
    await holder.query("begin");
    await holder.query("select pg_advisory_xact_lock(hashtext($1))", [`mantua:spend:${first}`]);
    const waiting = Promise.allSettled([reserveSpendIntent(first, 80)]);
    await sleep(100);
    await addAgentWallet(userId, late, 100, "ARC-TESTNET");
    await sql(
      "insert into daily_wallet_spend(wallet_address, spend_date, spent_usd, tx_count) values ($1, $2, 80, 1)",
      [late, today()],
    );
    await holder.query("commit");
    await holder.end();
    const [settled] = await waiting;
    assert.equal(settled.status, "rejected", "the group was read again under the lock");
    assert.equal((await row(first)).usd, 0);
  });

  void it("a connection dropped mid-reservation is a refusal, not a crash", async () => {
    const { guardSpend } = await lib();
    const w = wallet();
    const holder = lockHolder();
    await holder.connect();
    await holder.query("begin");
    await holder.query("select pg_advisory_xact_lock(hashtext($1))", [`mantua:spend:${w}`]);
    const issued = { n: 0 };
    const attempt = Promise.allSettled([
      guardSpend(
        () => Promise.resolve(10),
        w,
        () => {
          issued.n++;
          return Promise.resolve("calldata");
        },
      ),
    ]);
    await sleep(150);
    await sql(
      "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'mantua-api' and wait_event_type = 'Lock'",
    );
    const [settled] = await attempt;
    await holder.query("rollback");
    await holder.end();
    assert.equal(settled.status, "rejected");
    assert.equal(issued.n, 0);
    assert.deepEqual(await row(w), { usd: 0, n: 0 });
  });

  void it("a lock held too long is refused, and the connection goes back clean", async () => {
    const { reserveSpendIntent, recordSpending } = await lib();
    const w = wallet();
    const holder = lockHolder();
    await holder.connect();
    await holder.query("begin");
    await holder.query("select pg_advisory_xact_lock(hashtext($1))", [`mantua:spend:${w}`]);
    await assert.rejects(reserveSpendIntent(w, 10));
    const open = (await sql(
      "select count(*)::int as n from pg_stat_activity where application_name = 'mantua-api' and state like 'idle in transaction%'",
    )) as { rows: { n: number }[] };
    assert.equal(open.rows[0]?.n, 0, "no transaction left open on a pooled connection");
    for (let i = 0; i < 5; i++) await recordSpending(w, 7);
    assert.equal((await row(w)).usd, 35, "later writes on the pool really commit");
    await holder.query("rollback");
    await holder.end();
  });

  void it("the hard ceiling refuses before anything is written", async () => {
    const { reserveSpendIntent } = await lib();
    const w = wallet();
    await assert.rejects(reserveSpendIntent(w, 50_000.01), /absolute ceiling/);
    assert.deepEqual(await row(w), { usd: 0, n: 0 });
  });

  void it("a sibling wallet created mid-request is still held to the shared cap", async () => {
    const { reserveSpendIntent } = await lib();
    const userId = await makeUser();
    const late = wallet("00");
    const first = wallet("ff");
    await addAgentWallet(userId, first, 100, "ARC");
    // Hold the first wallet's lock, start a request on it, then create a
    // sibling that sorts lower and reserve on both.
    const holder = lockHolder();
    await holder.connect();
    await holder.query("begin");
    await holder.query("select pg_advisory_xact_lock(hashtext($1))", [`mantua:spend:${first}`]);
    const waiting = reserveSpendIntent(first, 80);
    await sleep(100);
    await addAgentWallet(userId, late, 100, "ARC-TESTNET");
    const sibling = reserveSpendIntent(late, 80);
    const both = Promise.allSettled([waiting, sibling]);
    await sleep(100);
    await holder.query("commit");
    await holder.end();
    const settled = await both;
    assert.ok(settled.filter((s) => s.status === "fulfilled").length <= 1);
    assert.ok((await row(first)).usd + (await row(late)).usd <= 100);
  });

  void it("a failed issuance gives back exactly its own reservation", async () => {
    const good = await routes(slowBuild);
    const bad = await routes(() => Promise.reject(new Error("quoter reverted")));
    for (const route of ["market", "combo"] as const) {
      const w = wallet();
      assert.equal((await good[route](w, 100)).status, 200);
      const failed = await Promise.all(Array.from({ length: 4 }, () => bad[route](w, 90)));
      assert.equal(ok(failed), 0);
      assert.deepEqual(await row(w), { usd: 100, n: 1 }, "the earlier spend is untouched");
      assert.equal((await good[route](w, 400)).status, 200, "the headroom is usable again");
      const over = await good[route](w, 0.01);
      assert.equal(over.body.code, "spending_cap_exceeded", route);
    }
  });

  void it("a reservation cannot be released twice, copied or invented", async () => {
    const { reserveSpendIntent, releaseSpendIntent } = await lib();
    const w = wallet();
    const kept = await reserveSpendIntent(w, 300);
    const mine = await reserveSpendIntent(w, 100);
    const twice = await Promise.allSettled([releaseSpendIntent(mine), releaseSpendIntent(mine)]);
    assert.equal(twice.filter((x) => x.status === "fulfilled").length, 1);
    await assert.rejects(releaseSpendIntent({ ...kept }), /not a live reservation/);
    await assert.rejects(
      releaseSpendIntent({ address: w, usdAmount: 300, spendDate: today() }),
      /not a live reservation/,
    );
    assert.throws(() => {
      (kept as { usdAmount: number }).usdAmount = 1e6;
    }, TypeError);
    assert.deepEqual(await row(w), { usd: 300, n: 1 });
  });

  void it("retries and duplicates each consume headroom; abandoned calldata keeps it", async () => {
    const r = await routes(slowBuild);
    const w = wallet();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await r.market(w, 200)).status);
    assert.deepEqual(statuses, [200, 200, 400, 400]);
    assert.deepEqual(await row(w), { usd: 400, n: 2 });
  });

  void it("a failed write or a failed commit issues nothing and leaves no ink", async () => {
    const { guardSpend } = await lib();
    const w = wallet();
    const fn = `guard_spend_test_${randomBytes(4).toString("hex")}`;
    await sql(
      `create function ${fn}() returns trigger language plpgsql as $f$ begin if new.wallet_address = '${w}' then raise exception 'injected ledger failure'; end if; return new; end $f$`,
    );
    try {
      for (const timing of [
        `create trigger ${fn} before insert on daily_wallet_spend for each row execute function ${fn}()`,
        `create constraint trigger ${fn} after insert on daily_wallet_spend deferrable initially deferred for each row execute function ${fn}()`,
      ]) {
        await sql(timing);
        const issued = { n: 0 };
        await assert.rejects(
          guardSpend(
            () => Promise.resolve(10),
            w,
            () => {
              issued.n++;
              return Promise.resolve("calldata");
            },
          ),
        );
        assert.equal(issued.n, 0);
        assert.deepEqual(await row(w), { usd: 0, n: 0 });
        await sql(`drop trigger ${fn} on daily_wallet_spend`);
      }
    } finally {
      await sql(`drop function if exists ${fn}() cascade`);
    }
  });

  void it("an exhausted connection pool issues nothing, and recovers", async () => {
    const r = await routes(slowBuild);
    const w = wallet();
    const p = await pool();
    const taken = await Promise.all(Array.from({ length: 5 }, () => p.connect()));
    try {
      const refused = await Promise.all([r.market(w, 10), r.combo(w, 10)]);
      assert.equal(ok(refused), 0);
      for (const x of refused) {
        assert.equal(x.body.code, "QUOTE_FAILED", "the ledger was unreachable");
        assert.equal(x.body.data, undefined);
      }
    } finally {
      for (const c of taken) c.release();
    }
    assert.deepEqual(await row(w), { usd: 0, n: 0 });
    assert.equal((await r.market(w, 10)).status, 200);
  });

  void it("a burst far above the pool size queues instead of failing (one cap and many)", async () => {
    const { reserveSpendIntent } = await lib();
    const one = wallet();
    const same = await Promise.allSettled(
      Array.from({ length: 30 }, () => reserveSpendIntent(one, 100)),
    );
    assert.equal(same.filter((x) => x.status === "fulfilled").length, 5);
    for (const x of same) {
      if (x.status === "rejected") {
        assert.match((x.reason as Error).message, /would be exceeded/);
      }
    }
    const many = await Promise.allSettled(
      Array.from({ length: 30 }, () => reserveSpendIntent(wallet(), 100)),
    );
    assert.equal(many.filter((x) => x.status === "fulfilled").length, 30);
  });

  void it("an unverifiable cap or spend issues nothing", async () => {
    const r = await routes(slowBuild);
    const w = wallet();
    await sql(
      "insert into daily_wallet_spend(wallet_address, spend_date, spent_usd) values ($1, $2, 'NaN')",
      [w, today()],
    );
    for (const x of [await r.market(w, 1), await r.combo(w, 1)]) {
      assert.equal(x.body.code, "spending_cap_exceeded");
      assert.equal(x.body.data, undefined);
    }
  });

  void it("UTC midnight: a release goes to the day that was inked; a wait lands on the new day", async () => {
    const { reserveSpendIntent, releaseSpendIntent } = await lib();
    const w = wallet();
    mock.timers.enable({ apis: ["Date"], now: new Date("2030-01-01T23:59:59Z") });
    try {
      const old = await reserveSpendIntent(w, 400);
      const holder = lockHolder();
      await holder.connect();
      await holder.query("begin");
      await holder.query("select pg_advisory_xact_lock(hashtext($1))", [`mantua:spend:${w}`]);
      const waiting = reserveSpendIntent(w, 450);
      await sleep(100);
      mock.timers.setTime(new Date("2030-01-02T00:00:01Z").getTime());
      await holder.query("commit");
      await holder.end();
      assert.equal((await waiting).spendDate, "2030-01-02");
      await releaseSpendIntent(old);
      assert.deepEqual(await row(w, "2030-01-01"), { usd: 0, n: 0 });
      assert.deepEqual(await row(w, "2030-01-02"), { usd: 450, n: 1 }, "no extra headroom today");
      await assert.rejects(reserveSpendIntent(w, 51), /would be exceeded/);
    } finally {
      mock.timers.reset();
    }
  });

  void it("sells still touch no cap, and the same valid buys pass one after another", async () => {
    const r = await routes(slowBuild);
    const w = wallet();
    assert.equal((await r.marketSell(w, 5_000)).status, 200);
    assert.deepEqual(await row(w), { usd: 0, n: 0 });
    for (const usd of [100, 0.5, 399.5]) assert.equal((await r.market(w, usd)).status, 200);
    assert.deepEqual(await row(w), { usd: 500, n: 3 });
    assert.equal((await r.market(w, 1)).status, 400);
  });
});

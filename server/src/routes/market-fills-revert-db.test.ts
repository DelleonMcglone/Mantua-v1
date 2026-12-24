import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { after, describe, it } from "node:test";
import express from "express";
import pg from "pg";
import type { Log } from "viem";

/**
 * P-1 / D-198 — a reported revert cannot return daily cap headroom, against a
 * real Postgres: the real calldata route with its real spending guard, the
 * real fills route with its real stores. Only the quote builder and the chain
 * are fake.
 *
 * Needs a migrated throwaway database (VENUE_TEST_DATABASE_URL); CI has none,
 * so this file is local evidence and is skipped there.
 */
const url = process.env.VENUE_TEST_DATABASE_URL;
const skip = !url && "VENUE_TEST_DATABASE_URL not set";

if (url) {
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = url;
  process.env.PRIVY_APP_ID ??= "test-stub";
  process.env.PRIVY_APP_SECRET ??= "test-stub";
  process.env.LOAD_TEST_SECRET ??= "market-fills-revert-db-secret";
}

type Hex = `0x${string}`;
const ROUTER: Hex = `0x${"f1".repeat(20)}`;
const USDC: Hex = "0x3600000000000000000000000000000000000000";
const YES: Hex = `0x${"e2".repeat(20)}`;
const HOOK: Hex = `0x${"e3".repeat(20)}`;
const usdc = (usd: number) => BigInt(usd) * 1_000_000n;
const hex = (bytes: number): Hex => `0x${randomBytes(bytes).toString("hex")}`;
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

void describe("reported reverts against Postgres (P-1)", { skip }, () => {
  const admin = new pg.Client({ connectionString: url });
  const ready = skip ? null : admin.connect();
  const servers: Server[] = [];
  const wallets: string[] = [];
  const markets: string[] = [];
  const privyIds: string[] = [];
  const mined = new Map<string, { status: "success" | "reverted"; from: Hex; logs: Log[] }>();

  const sql = async (text: string, params: unknown[]) => {
    await ready;
    return (await admin.query(text, params)).rows as Record<string, unknown>[];
  };
  const spend = async (w: string, date = day()) => {
    const rows = await sql(
      "select spent_usd::float8 as usd, tx_count as n from daily_wallet_spend where wallet_address = $1 and spend_date = $2",
      [w, date],
    );
    return rows.length ? rows[0] : { usd: 0, n: 0 };
  };
  const count = async (table: "market_fills" | "activity", txHash: string) =>
    Number((await sql(`select count(*) as n from ${table} where tx_hash = $1`, [txHash]))[0]?.n);

  /** The swap calldata the real builder encodes, deadline included. */
  const buyCalldata = async (raw: bigint): Promise<Hex> => {
    const { encodeAbiParameters, encodeFunctionData } = await import("viem");
    const { POOL_SWAP_TEST_ABI } = await import("../lib/v4-contracts.ts");
    return encodeFunctionData({
      abi: POOL_SWAP_TEST_ABI,
      functionName: "swap",
      args: [
        { currency0: YES, currency1: USDC, fee: 0, tickSpacing: 60, hooks: HOOK },
        { zeroForOne: false, amountSpecified: -raw, sqrtPriceLimitX96: 1n << 96n },
        { takeClaims: false, settleUsingBurn: false },
        encodeAbiParameters([{ type: "uint256" }], [BigInt(Math.floor(Date.now() / 1000) + 600)]),
      ],
    });
  };

  const setup = async () => {
    const { createMarketTradeRouter } = await import("./market-trade.ts");
    const { createMarketFillsRouter } = await import("./market-fills.ts");
    const wallet = hex(20);
    const marketId = hex(32);
    const privyId = `did:privy:p1-${randomUUID()}`;
    wallets.push(wallet);
    markets.push(marketId);
    privyIds.push(privyId);
    // Fills need a parent market. Its event is irrelevant here, so the foreign
    // key is skipped for this one insert (the throwaway role is a superuser).
    await sql("set session_replication_role = replica", []);
    await sql("insert into markets(market_id, event_id, outcome_index) values ($1, $2, 0)", [
      marketId,
      randomUUID(),
    ]);
    await sql("set session_replication_role = origin", []);
    /** Every calldata mined for this wallet, so the chain can answer for it. */
    const inputs = new Map<string, Hex>();
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.privyUserId = privyId;
      req.walletAddress = wallet;
      next();
    });
    app.use(
      createMarketTradeRouter({
        build: (async (a: { amountRaw: bigint }) => ({
          to: ROUTER,
          data: await buyCalldata(a.amountRaw),
          value: "0",
          marketId,
          quote: {},
        })) as never,
      }),
    );
    app.use(
      createMarketFillsRouter({
        rpc: () => ({
          getTransactionReceipt: ({ hash }) => {
            const tx = mined.get(hash);
            return tx
              ? Promise.resolve({ status: tx.status, logs: tx.logs })
              : Promise.reject(new Error("no receipt"));
          },
          getTransaction: ({ hash }) =>
            Promise.resolve({
              to: ROUTER,
              from: mined.get(hash)?.from ?? wallet,
              input: inputs.get(hash) ?? "0x",
            }),
        }),
        swapRouterFor: () => ROUTER,
        hookFor: () => null,
        collateralFor: () => USDC,
        yesTokenFor: () => Promise.resolve(YES),
      }),
    );
    const origin = await new Promise<string>((resolve) => {
      const server = app.listen(0, "127.0.0.1", () => {
        servers.push(server);
        const addr = server.address();
        if (addr === null || typeof addr === "string") throw new Error("no port");
        resolve(`http://127.0.0.1:${String(addr.port)}`);
      });
    });
    const post = async (path: string, body: unknown) => {
      const res = await fetch(`${origin}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-mantua-load-test": process.env.LOAD_TEST_SECRET ?? "",
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    return {
      wallet,
      marketId,
      buy: (usd: number) =>
        post("/api/markets/trade/calldata", {
          providerEventId: "401547401",
          outcomeIndex: 0,
          direction: "buy",
          amountRaw: usdc(usd).toString(),
        }),
      /** Mine this calldata as reverted and return its hash. */
      revert: (input: Hex): string => {
        const hash = hex(32);
        mined.set(hash, { status: "reverted", from: wallet, logs: [] });
        inputs.set(hash, input);
        return hash;
      },
      report: (txHash: string, usd: number) =>
        post("/api/markets/fills", {
          chainId: 5042,
          txHash,
          marketId,
          direction: "buy",
          tokensRaw: (usdc(usd) * 2n).toString(),
          usdcRaw: usdc(usd).toString(),
        }),
    };
  };
  const failed = { error: "Transaction did not succeed", code: "TX_FAILED" };

  after(async () => {
    for (const s of servers) s.close();
    if (skip) return;
    // market_fills is append-only; its trigger is skipped for this cleanup.
    await sql("set session_replication_role = replica", []);
    await sql("delete from daily_wallet_spend where wallet_address = any($1)", [wallets]);
    await sql("delete from activity where wallet_address = any($1)", [wallets]);
    await sql("delete from market_fills where address = any($1)", [wallets]);
    await sql("delete from market_positions where wallet_address = any($1)", [wallets]);
    await sql("delete from market_prices where market_id = any($1)", [markets]);
    await sql("delete from markets where market_id = any($1)", [markets]);
    await sql("delete from users where privy_user_id = any($1)", [privyIds]);
    await admin.end();
    const { db } = await import("../db/client.ts");
    await (db as unknown as { $client: pg.Pool }).$client.end();
  });

  void it("a genuine revert of calldata this server issued keeps its reservation", async () => {
    const t = await setup();
    const issued = await t.buy(400);
    assert.equal(issued.status, 200);
    const tx = t.revert(issued.body["data"] as Hex);
    const res = await t.report(tx, 400);
    assert.equal(res.status, 422);
    assert.deepEqual(res.body, failed);
    assert.deepEqual(await spend(t.wallet), { usd: 400, n: 1 });
    assert.equal((await t.buy(200)).body["code"], "spending_cap_exceeded");
    assert.equal((await t.buy(100)).status, 200, "what was left of the cap still works");
    assert.equal(await count("activity", tx), 0);
    assert.equal(await count("market_fills", tx), 0);
  });

  void it("the P-1 exploit: self-built reverts between trades buy no extra headroom", async () => {
    const t = await setup();
    let issuedUsd = 0;
    for (let i = 0; i < 5; i++) {
      if ((await t.buy(400)).status === 200) issuedUsd += 400;
      const res = await t.report(t.revert(await buyCalldata(usdc(400))), 400);
      assert.equal(res.status, 422);
    }
    assert.equal(issuedUsd, 400, "one $400 trade fits a $500 cap");
    assert.deepEqual(await spend(t.wallet), { usd: 400, n: 1 });
  });

  void it("duplicate and replayed reports, at once and in turn, change nothing", async () => {
    const t = await setup();
    const issued = await t.buy(500);
    const tx = t.revert(issued.body["data"] as Hex);
    const upper = `0x${tx.slice(2).toUpperCase()}`;
    mined.set(upper, { status: "reverted", from: t.wallet, logs: [] });
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => t.report(i % 2 ? tx : upper, 500)),
    );
    for (let i = 0; i < 5; i++) results.push(await t.report(tx, 500));
    for (const r of results) assert.deepEqual(r.body, failed);
    assert.deepEqual(await spend(t.wallet), { usd: 500, n: 1 });
    assert.equal((await t.buy(1)).body["code"], "spending_cap_exceeded");
  });

  void it("the reservation belongs to its UTC day: a report after midnight frees neither day", async () => {
    const t = await setup();
    const issued = await t.buy(500);
    const tx = t.revert(issued.body["data"] as Hex);
    await sql("update daily_wallet_spend set spend_date = $2 where wallet_address = $1", [
      t.wallet,
      day(-1),
    ]);
    assert.equal((await t.buy(300)).status, 200, "a new day starts with the full cap");
    assert.deepEqual((await t.report(tx, 500)).body, failed);
    assert.deepEqual(await spend(t.wallet, day(-1)), { usd: 500, n: 1 });
    assert.deepEqual(await spend(t.wallet), { usd: 300, n: 1 });
  });

  void it("a successful trade is recorded once, in full, and leaves the ledger alone", async () => {
    const { swapLogs } = await import("../lib/combos/swap-receipt-fixture.ts");
    const t = await setup();
    assert.equal((await t.buy(200)).status, 200);
    const tx = hex(32);
    // First seen reverted, then successful: the early report must not stop
    // the real fill from being recorded.
    mined.set(tx, { status: "reverted", from: t.wallet, logs: [] });
    assert.deepEqual((await t.report(tx, 200)).body, failed);
    mined.set(tx, {
      status: "success",
      from: t.wallet,
      logs: swapLogs({
        yesToken: YES,
        usdc: USDC,
        wallet: t.wallet,
        direction: "buy",
        tokensRaw: usdc(400),
        usdcRaw: usdc(200),
      }),
    });
    for (let i = 0; i < 2; i++) {
      const res = await t.report(tx, 200);
      assert.equal(res.status, 201);
      assert.deepEqual(res.body, { ok: true, recorded: true });
    }
    const [fill] = await sql(
      "select address, market_id, direction, usdc_raw::text as usdc, tokens_raw::text as tokens from market_fills where tx_hash = $1",
      [tx],
    );
    assert.deepEqual(fill, {
      address: t.wallet,
      market_id: t.marketId,
      direction: "buy",
      usdc: "200000000",
      tokens: "400000000",
    });
    assert.equal(await count("market_fills", tx), 1);
    const activity = await sql("select kind, status from activity where tx_hash = $1", [tx]);
    assert.deepEqual(activity, [{ kind: "market_buy", status: "completed" }]);
    const positions = await sql(
      "select size::text as size from market_positions where wallet_address = $1",
      [t.wallet],
    );
    assert.deepEqual(positions, [{ size: "400000000" }]);
    assert.deepEqual(await spend(t.wallet), { usd: 200, n: 1 });
  });
});

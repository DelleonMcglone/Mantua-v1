import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, afterEach, before, describe, it, mock } from "node:test";
import pg from "pg";

/**
 * SC-10 — agent spends whose outcome is unknown stay on the cap ledger,
 * against a real Postgres: the real reservation, trade, transfer and
 * finalizer code. Only Circle and the quote builder are fake.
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
}

const TARGET = "0x00000000000000000000000000000000000000f1" as const;
const USDC = "0x3600000000000000000000000000000000000000" as const;
const http = (status: number) => Object.assign(new Error(`HTTP ${String(status)}`), { status });
const dropped = () => new Error("socket hang up");

void describe("unknown agent spend outcomes against Postgres (SC-10)", { skip }, () => {
  const admin = new pg.Client({ connectionString: url });
  const users: string[] = [];
  const wallets: string[] = [];
  const circleIds: string[] = [];
  const realSetTimeout = globalThis.setTimeout;

  before(async () => {
    await admin.connect();
    const { registerDynamicTargets } = await import("./circle/allowed-targets.ts");
    registerDynamicTargets([TARGET, USDC]);
    // Skip the 1.5 s wait between receipt reads.
    globalThis.setTimeout = ((fn: () => void, ms?: number) =>
      realSetTimeout(fn, ms === 1_500 ? 0 : ms)) as typeof setTimeout;
  });
  afterEach(async () => {
    (await import("./circle/client.ts")).setCircleClientForTesting(null);
  });
  after(async () => {
    globalThis.setTimeout = realSetTimeout;
    await admin.query("delete from daily_wallet_spend where wallet_address = any($1)", [wallets]);
    await admin.query("delete from activity where wallet_address = any($1)", [wallets]);
    await admin.query("delete from circle_executions where circle_tx_id = any($1)", [circleIds]);
    await admin.query("delete from users where id = any($1::uuid[])", [users]);
    await admin.end();
    const { db } = await import("../db/client.ts");
    await (db as unknown as { $client: pg.Pool }).$client.end();
  });

  /** A user whose agent wallet has a $500 daily cap. */
  const agentWallet = async () => {
    const userId = randomUUID();
    const address = `0x${randomBytes(20).toString("hex")}`;
    users.push(userId);
    wallets.push(address);
    await admin.query("insert into users(id, privy_user_id) values ($1, $2)", [
      userId,
      `test:${userId}`,
    ]);
    await admin.query(
      "insert into agent_wallets(user_id, circle_wallet_id, address, daily_cap_usd, blockchain) values ($1, $2, $3, 500, 'ARC')",
      [userId, `test-${userId}`, address],
    );
    return { userId, address, privyUserId: `test:${userId}` };
  };
  const spent = async (address: string) => {
    const { rows } = await admin.query<{ usd: number }>(
      "select coalesce(sum(spent_usd), 0)::float8 as usd from daily_wallet_spend where wallet_address = $1",
      [address],
    );
    return rows[0].usd;
  };
  const circle = async (a: { create?: Error; poll?: Error | "FAILED" }) => {
    const { setCircleClientForTesting } = await import("./circle/client.ts");
    setCircleClientForTesting({
      createContractExecutionTransaction: () => {
        if (a.create) return Promise.reject(a.create);
        const id = randomUUID();
        circleIds.push(id);
        return Promise.resolve({ data: { id } });
      },
      getTransaction: () =>
        a.poll instanceof Error
          ? Promise.reject(a.poll)
          : Promise.resolve({
              data: { transaction: { state: a.poll ?? "COMPLETE", txHash: `0x${"9".repeat(64)}` } },
            }),
    } as never);
  };
  const buy = async (
    w: { address: string; userId: string },
    usd: number,
    ledgered = false,
  ): Promise<unknown> => {
    const { reservedSpend } = await import("./spending-cap.ts");
    const { agentMarketTrade } = await import("./sports/market-agent-trade.ts");
    const amountRaw = BigInt(usd) * 1_000_000n;
    return reservedSpend(
      w.address,
      usd,
      (spend) =>
        agentMarketTrade(
          {
            walletId: "w",
            providerEventId: "401",
            outcomeIndex: 0,
            direction: "buy",
            amountRaw,
            spend,
            ...(ledgered
              ? {
                  ledger: {
                    kind: "agent_trade" as const,
                    action: "agent_market_trade",
                    userId: w.userId,
                    walletAddress: w.address,
                    payload: {
                      agentAddress: w.address,
                      providerEventId: "401",
                      outcomeIndex: 0,
                      direction: "buy",
                      amountRaw: amountRaw.toString(),
                      provisionalSpendingUsd: usd,
                    },
                  },
                }
              : {}),
          },
          () =>
            Promise.resolve({
              to: TARGET,
              data: "0xdeadbeef",
              approvalTarget: null,
              inputToken: USDC,
              yesToken: USDC,
              marketAddress: TARGET,
              marketId: "0xm",
              quote: { amountIn: "1", amountOut: "2", effectivePriceBps: 5_000 },
            } as never),
        ),
      { finalizerSettles: ledgered },
    );
  };

  void it("trades whose status read failed still count against the cap", async () => {
    const w = await agentWallet();
    await circle({ poll: http(429) });
    for (let i = 0; i < 4; i++) await assert.rejects(buy(w, 100), /HTTP 429/);
    assert.equal(await spent(w.address), 400);
    await assert.rejects(buy(w, 200), (e: { code?: string }) => e.code === "spending_cap_exceeded");
    await circle({});
    await buy(w, 100);
    assert.equal(await spent(w.address), 500, "what is left of the cap still works");
  });

  void it("concurrent unknown outcomes never exceed the cap", async () => {
    const w = await agentWallet();
    await circle({ create: dropped() });
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => buy(w, 200)));
    assert.equal(results.filter((r) => r.status === "rejected").length, 4);
    assert.equal(await spent(w.address), 400, "two reached Circle, two were refused by the cap");
  });

  void it("a trade that certainly failed frees its headroom", async () => {
    const w = await agentWallet();
    for (const steps of [{ create: http(400) }, { poll: "FAILED" as const }]) {
      await circle(steps);
      await assert.rejects(buy(w, 500));
      assert.equal(await spent(w.address), 0);
    }
  });

  void it("a transfer: a lost response is kept, a refusal is returned", async () => {
    const { sendFromAgentWallet } = await import("./agent-send.ts");
    const w = await agentWallet();
    const send = () =>
      sendFromAgentWallet(
        { privyUserId: w.privyUserId, to: TARGET, symbol: "USDC", amount: "100" },
        { priceUsd: () => Promise.resolve(100) },
      );
    await circle({ create: http(400) });
    await assert.rejects(send(), /HTTP 400/);
    assert.equal(await spent(w.address), 0);
    await circle({ create: dropped() });
    await assert.rejects(send(), /socket hang up/);
    assert.equal(await spent(w.address), 100);
  });

  const buyCombo = async (w: { address: string; userId: string }, usd: number) => {
    const { reservedSpend } = await import("./spending-cap.ts");
    const { agentComboTrade } = await import("./combos/combo-agent-trade.ts");
    return reservedSpend(
      w.address,
      usd,
      (spend) =>
        agentComboTrade(
          {
            walletId: "w",
            walletAddress: w.address,
            userId: w.userId,
            comboId: null,
            trade: { direction: "buy", amountRaw: BigInt(usd) * 1_000_000n } as never,
            provisionalSpendingUsd: usd,
            spend,
          },
          () =>
            Promise.resolve({
              to: TARGET,
              data: "0xdeadbeef",
              approvalTarget: null,
              inputToken: USDC,
              marketId: "0xm",
              quote: { amountIn: "1", amountOut: "2" },
            } as never),
        ),
      { finalizerSettles: true },
    );
  };

  /** What the webhook finalizer does when Circle reports the last trade failed. */
  const finalizeLastAsFailed = async () => {
    const { applyFinalization, buildFinalizationPlan } = await import("./circle/finalize.ts");
    const id = circleIds.at(-1);
    const { rows } = await admin.query<{ kind: string; status: string; payload: unknown }>(
      "select kind, status, payload from circle_executions where circle_tx_id = $1",
      [id],
    );
    const plan = buildFinalizationPlan({
      ...rows[0],
      circleTxId: id ?? "",
      state: "FAILED",
      txHash: null,
      errorReason: "reverted",
      source: "webhook",
    } as never);
    assert.ok(plan);
    assert.equal(plan.outcome, "failed");
    await applyFinalization(plan);
  };
  type Trade = (w: { address: string; userId: string; privyUserId: string }) => Promise<unknown>;

  /** Spend $100 for good, fail a $300 ledgered trade, then finalize it. */
  const refundedOnce = async (trade: Trade) => {
    const w = await agentWallet();
    await circle({});
    await buy(w, 100);
    await circle({ poll: "FAILED" });
    await assert.rejects(trade(w));
    assert.equal(await spent(w.address), 400, "left to the finalizer");
    await finalizeLastAsFailed();
    assert.equal(await spent(w.address), 100, "refunded exactly once");
  };

  void it("a failed ledgered trade is refunded once, by the finalizer", async () => {
    await refundedOnce((w) => buy(w, 300, true));
  });

  void it("a failed combo is refunded once, by the finalizer", async () => {
    await refundedOnce((w) => buyCombo(w, 300));
  });

  // SC-4 — a failure reported after 00:00 UTC.
  const day = (date: string, at: string) => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: Date.parse(`${date}T${at}Z`) });
  };
  const ledger = async (address: string) => {
    const { rows } = await admin.query<{ day: string; usd: number; n: number }>(
      "select spend_date::text as day, spent_usd::float8 as usd, tx_count as n from daily_wallet_spend where wallet_address = $1 order by 1",
      [address],
    );
    return rows.map((r) => [r.day, r.usd, r.n]);
  };
  const send = async (w: { privyUserId: string }, usd: number) => {
    const { sendFromAgentWallet } = await import("./agent-send.ts");
    return sendFromAgentWallet(
      { privyUserId: w.privyUserId, to: TARGET, symbol: "USDC", amount: String(usd) },
      { priceUsd: () => Promise.resolve(usd) },
    );
  };
  for (const [name, trade] of [
    ["trade", (w) => buy(w, 400, true)],
    ["combo", (w) => buyCombo(w, 400)],
    ["transfer", (w) => send(w, 400)],
  ] as [string, Trade][]) {
    void it(`a ${name} failing after midnight does not pay for the new day's spending`, async () => {
      try {
        const w = await agentWallet();
        day("2026-12-23", "23:59:00");
        await circle({ poll: "FAILED" });
        await assert.rejects(trade(w));
        day("2026-12-24", "00:01:00");
        await circle({});
        const failedId = circleIds.at(-1);
        await buy(w, 450);
        circleIds.push(failedId ?? "");
        await finalizeLastAsFailed();
        assert.deepEqual(await ledger(w.address), [
          ["2026-12-23", 0, 0],
          ["2026-12-24", 450, 1],
        ]);
        await assert.rejects(
          buy(w, 450),
          (e: { code?: string }) => e.code === "spending_cap_exceeded",
        );
      } finally {
        mock.timers.reset();
      }
    });
  }

  void it("a refund made here after midnight also lands on the day it reserved", async () => {
    const { reservedSpend } = await import("./spending-cap.ts");
    try {
      const w = await agentWallet();
      day("2026-12-23", "23:59:59");
      await assert.rejects(
        reservedSpend(
          w.address,
          400,
          async () => {
            day("2026-12-24", "00:00:01");
            await circle({});
            await buy(w, 450);
            throw new Error("quote failed");
          },
          { finalizerSettles: false },
        ),
        /quote failed/,
      );
      assert.deepEqual(await ledger(w.address), [
        ["2026-12-23", 0, 0],
        ["2026-12-24", 450, 1],
      ]);
    } finally {
      mock.timers.reset();
    }
  });

  void it("a trade stored before this fix is finalized without a refund", async () => {
    const w = await agentWallet();
    await circle({ poll: "FAILED" });
    await assert.rejects(buy(w, 300, true));
    await admin.query(
      "update circle_executions set payload = payload - 'provisionalSpendDate' where circle_tx_id = $1",
      [circleIds.at(-1)],
    );
    await finalizeLastAsFailed();
    assert.equal(await spent(w.address), 300, "the row is unknown, so the cap keeps it");
  });
});

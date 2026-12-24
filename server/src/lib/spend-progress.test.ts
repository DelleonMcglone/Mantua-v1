import assert from "node:assert/strict";
import { after, afterEach, before, describe, it, mock } from "node:test";
import { readFileSync } from "node:fs";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

/**
 * SC-10 — an agent spend's reservation is handed back only when nothing was
 * spent. These drive the real trade, combo and escrow code with a fake Circle
 * client, so the hooks are proven where the money moves.
 */
const { reservedSpend, reverseSpending } = await import("./spending-cap.ts");
const { db } = await import("../db/client.ts");
const { isCreateRefusal } = await import("./spend-progress.ts");
const { agentMarketTrade } = await import("./sports/market-agent-trade.ts");
const { agentComboTrade } = await import("./combos/combo-agent-trade.ts");
const { approveAndFund } = await import("./agent-commerce.ts");
const { setCircleClientForTesting } = await import("./circle/client.ts");
const { registerDynamicTargets } = await import("./circle/allowed-targets.ts");
type SpendProgress = import("./spend-progress.ts").SpendProgress;

const WALLET = "0x00000000000000000000000000000000000000a1";
const TARGET = "0x00000000000000000000000000000000000000f1" as const;
const USDC = "0x3600000000000000000000000000000000000000" as const;
registerDynamicTargets([TARGET, USDC]);

/** The error shape Circle's SDK throws for an HTTP response (v10.8.1). */
const http = (status: number) => Object.assign(new Error(`HTTP ${String(status)}`), { status });
const dropped = () => Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });

type Step = "ok" | "FAILED" | Error;
/** A Circle client whose approve and spend steps each succeed or fail. */
function circle(a: { approve?: Step; create?: Step; poll?: Step }) {
  const created: string[] = [];
  setCircleClientForTesting({
    createContractExecutionTransaction: (input: { abiFunctionSignature?: string }) => {
      const id = input.abiFunctionSignature ? "approve" : "spend";
      if (id === "spend" && a.create instanceof Error) return Promise.reject(a.create);
      created.push(id);
      return Promise.resolve({ data: { id } });
    },
    getTransaction: ({ id }: { id: string }) => {
      const step = (id === "approve" ? a.approve : a.poll) ?? "ok";
      if (step instanceof Error) return Promise.reject(step);
      const transaction =
        step === "ok" ? { state: "COMPLETE", txHash: "0xabc" } : { state: step, txHash: "0xabc" };
      return Promise.resolve({ data: { transaction } });
    },
  } as never);
  return created;
}
afterEach(() => {
  setCircleClientForTesting(null);
});

/** The receipt poll waits 1.5 s between reads; nothing here depends on it. */
const realSetTimeout = globalThis.setTimeout;
before(() => {
  globalThis.setTimeout = ((fn: () => void, ms?: number) =>
    realSetTimeout(fn, ms === 1_500 ? 0 : ms)) as typeof setTimeout;
});
after(() => {
  globalThis.setTimeout = realSetTimeout;
});

const built = {
  to: TARGET,
  data: "0xdeadbeef",
  value: "0",
  approvalTarget: TARGET,
  inputToken: USDC,
  yesToken: USDC,
  marketAddress: TARGET,
  marketId: "0xm",
  quote: { amountIn: "1", amountOut: "2", effectivePriceBps: 5_000 },
};
const paths: Record<string, (spend: SpendProgress) => Promise<unknown>> = {
  "basket leg": (spend) =>
    agentMarketTrade(
      {
        walletId: "w",
        providerEventId: "401",
        outcomeIndex: 0,
        direction: "buy",
        amountRaw: 1n,
        spend,
      },
      () => Promise.resolve(built as never),
    ),
  "job escrow": (spend) =>
    approveAndFund({ walletId: "w", contract: TARGET, usdc: USDC, jobId: "1", units: 1n }, spend),
};

async function outcome(run: (spend: SpendProgress) => Promise<unknown>, finalizerSettles = false) {
  const log: string[] = [];
  const result = await reservedSpend(
    WALLET,
    40,
    run,
    { finalizerSettles },
    {
      reserve: () => {
        log.push("reserve");
        return Promise.resolve("2026-12-23");
      },
      reverse: (_a, _usd, spendDate) => {
        assert.equal(spendDate, "2026-12-23", "refunds the row it reserved on");
        log.push("reverse");
        return Promise.resolve();
      },
    },
  ).then(
    () => "returned",
    (err: unknown) => (err as Error).message,
  );
  return { result, kept: !log.includes("reverse"), log };
}

void describe("SC-10 — real spending paths, fake Circle", { concurrency: false }, () => {
  for (const [name, run] of Object.entries(paths)) {
    void it(`${name}: an unknown outcome keeps the reservation`, async () => {
      const unknown: Parameters<typeof circle>[0][] = [
        { create: dropped() },
        { create: http(500) },
        { create: http(503) },
        { create: http(408) },
        { create: http(409) },
        { poll: dropped() },
        { poll: http(429) },
        { poll: http(400) },
        { poll: http(500) },
      ];
      for (const steps of unknown) {
        circle(steps);
        const r = await outcome(run);
        assert.notEqual(r.result, "returned");
        assert.equal(r.kept, true, `${JSON.stringify(steps)}: ${r.result}`);
      }
    });

    void it(`${name}: a certain failure hands it back once`, async () => {
      const certain: Parameters<typeof circle>[0][] = [
        { approve: dropped() },
        { approve: "FAILED" },
        { create: http(400) },
        { create: http(429) },
        { poll: "FAILED" },
      ];
      for (const steps of certain) {
        const created = circle(steps);
        const r = await outcome(run);
        assert.notEqual(r.result, "returned");
        assert.deepEqual(r.log, ["reserve", "reverse"], `${JSON.stringify(steps)}: ${r.result}`);
        if (steps.approve) assert.deepEqual(created, ["approve"], "nothing was spent");
      }
    });

    void it(`${name}: success keeps it`, async () => {
      circle({});
      const r = await outcome(run);
      assert.equal(r.result, "returned");
      assert.equal(r.kept, true);
    });
  }

  void it("a ledgered trade: a refused create is handed back, a lost one is kept", async () => {
    // No database here, so storing the pending execution fails after Circle
    // accepted the trade: the outcome is unknown and the reservation stays.
    const market = (spend: SpendProgress) =>
      agentMarketTrade(
        {
          walletId: "w",
          providerEventId: "401",
          outcomeIndex: 0,
          direction: "buy",
          amountRaw: 1n,
          spend,
          ledger: { kind: "agent_trade", payload: {} },
        },
        () => Promise.resolve(built as never),
      );
    const combo = (spend: SpendProgress) =>
      agentComboTrade(
        {
          walletId: "w",
          walletAddress: WALLET,
          userId: "u",
          comboId: null,
          trade: { direction: "buy", amountRaw: 1n } as never,
          spend,
        },
        () => Promise.resolve(built as never),
      );
    for (const run of [market, combo]) {
      circle({ create: http(422) });
      assert.deepEqual((await outcome(run, true)).log, ["reserve", "reverse"]);
      circle({ create: dropped() });
      assert.deepEqual((await outcome(run, true)).log, ["reserve"]);
      const created = circle({});
      assert.deepEqual((await outcome(run, true)).log, ["reserve"]);
      assert.ok(created.includes("spend"), "Circle had accepted it");

      // SC-4 — the stored row names the ledger date the finalizer refunds.
      const rows: { payload?: { provisionalSpendDate?: string } }[] = [];
      const insert = mock.method(db, "insert", (() => ({
        values: (row: (typeof rows)[number]) => {
          rows.push(row);
          return { onConflictDoNothing: () => Promise.resolve() };
        },
      })) as never);
      circle({ poll: "FAILED" });
      assert.deepEqual((await outcome(run, true)).log, ["reserve"]);
      insert.mock.restore();
      assert.equal(rows[0]?.payload?.provisionalSpendDate, "2026-12-23");
    }
  });

  void it("a build failure hands it back before Circle is called", async () => {
    const created = circle({});
    const r = await outcome((spend) =>
      agentMarketTrade(
        {
          walletId: "w",
          providerEventId: "401",
          outcomeIndex: 0,
          direction: "buy",
          amountRaw: 1n,
          spend,
        },
        () => Promise.reject(new Error("no liquidity")),
      ),
    );
    assert.deepEqual(r.log, ["reserve", "reverse"]);
    assert.deepEqual(created, []);
  });
});

void describe("SC-4 — a refund names the ledger row it lowers", () => {
  const lowered = async (refund: () => Promise<void>) => {
    const wheres: SQL[] = [];
    const update = mock.method(db, "update", (() => ({
      set: () => ({
        where: (cond: SQL) => {
          wheres.push(cond);
          return Promise.resolve();
        },
      }),
    })) as never);
    try {
      await refund();
    } finally {
      update.mock.restore();
    }
    assert.equal(wheres.length, 1);
    const q = new PgDialect().sqlToQuery(wheres[0]);
    assert.match(q.sql, /"wallet_address" = \$1 and .*"spend_date" = \$2/);
    assert.deepEqual(q.params, [WALLET, "2020-02-29"]);
  };

  void it("updates that wallet and date only, never today", async () => {
    await lowered(() =>
      reverseSpending(WALLET.toUpperCase().replace("0X", "0x"), 40, "2020-02-29"),
    );
  });

  void it("the Circle finalizer passes the stored date on", async () => {
    const { applyFinalization } = await import("./circle/finalize.ts");
    await lowered(() =>
      applyFinalization({
        outcome: "failed",
        source: "webhook",
        effects: [
          {
            type: "reverse_spend",
            walletAddress: WALLET,
            usdValue: 40,
            spendDate: "2020-02-29",
          },
        ],
      }),
    );
  });
});

void describe("SC-10 — the rule itself", () => {
  void it("only named statuses and never-sent errors count as a refusal", () => {
    for (const s of [400, 401, 403, 404, 422, 429]) assert.equal(isCreateRefusal(http(s)), true);
    for (const s of [200, 408, 409, 499, 500, 502, 503, 504]) {
      assert.equal(isCreateRefusal(http(s)), false, String(s));
    }
    for (const name of [
      "TargetNotAllowedError",
      "SponsorshipNotConfiguredError",
      "CircleUnavailableError",
    ]) {
      assert.equal(isCreateRefusal(Object.assign(new Error("x"), { name })), true);
    }
    // "Use a new idempotency key": the transaction may already exist.
    for (const [status, code] of [
      [403, 156020],
      [400, 177607],
    ]) {
      assert.equal(isCreateRefusal(Object.assign(http(status), { code })), false);
      assert.equal(isCreateRefusal(Object.assign(http(status), { code: 2 })), true);
    }
    for (const bad of [dropped(), new Error("x"), "400", null, undefined, { status: 400 }]) {
      assert.equal(isCreateRefusal(bad), false);
    }
  });

  void it("once the finalizer owns it, nothing here hands it back", async () => {
    const failed = Object.assign(new Error("x"), { name: "CircleTransactionFailedError" });
    const r = await outcome((spend) => {
      spend.sending();
      spend.submitted();
      return Promise.reject(failed);
    }, true);
    assert.deepEqual(r.log, ["reserve"]);
  });

  void it("ledgered trades hand over to the finalizer once the pending row is stored", () => {
    // Without this a failed trade is refunded here and by the finalizer.
    for (const file of ["sports/market-agent-trade.ts", "combos/combo-agent-trade.ts"]) {
      const src = readFileSync(new URL(file, import.meta.url), "utf8");
      const stored = src.indexOf("await recordPendingExecution(");
      const handedOver = src.indexOf("args.spend?.submitted();");
      const polled = src.indexOf("await awaitReceipt(");
      assert.ok(stored > 0 && stored < handedOver && handedOver < polled, file);
    }
  });

  void it("every reserved spend in the code passes its progress on", () => {
    // Without the hooks a failure looks unsent and would be refunded.
    const files: Record<string, RegExp> = {
      "agent-commerce.ts": /reservedSpend\([\s\S]{0,80}\(spend\) =>[\s\S]{0,300}?\n\s+spend,\n/,
      "combos/combo-agent-tools.ts":
        /reservedSpend\([\s\S]{0,80}\(spend\) =>[\s\S]{0,800}?\n\s+spend,\n/,
      "combos/combo-monitor-run.ts":
        /reservedSpend\([\s\S]{0,80}\(spend\) =>[\s\S]{0,1200}?\n\s+spend,\n/,
    };
    for (const [file, wired] of Object.entries(files)) {
      const src = readFileSync(new URL(file, import.meta.url), "utf8");
      assert.equal(src.match(/reservedSpend\(\n/g)?.length, 1, file);
      assert.match(src, wired, file);
    }
    const chat = readFileSync(new URL("agent-chat.ts", import.meta.url), "utf8");
    assert.equal(chat.match(/await reservedSpend\(/g)?.length, 2);
    assert.match(chat, /await reservedSpend\([\s\S]{0,80}\(spend\) =>[\s\S]{0,500}?\n\s+spend,\n/);
    assert.match(chat, /const trade = \(spend\?: SpendProgress\) =>[\s\S]{0,900}?\{ spend \}/);
    assert.match(chat, /await reservedSpend\(wallet\.address, amountNum, trade,/);
  });
});

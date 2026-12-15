/**
 * SEC-012 — a basket leg is simulated again immediately before it is sent,
 * and refused when it is no longer executable (the user's policy changed,
 * the market closed) or moved materially from the simulation the user
 * approved. Synthetic quotes and policies only.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SimulationDeps, TradeSimulation } from "./trade-simulation.ts";
import type { MarketTradeQuote } from "../sports/market-trade-build.ts";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { simulateMarketTrade } = await import("./trade-simulation.ts");
const { approvedLegSimulation, basketLegRefusal } = await import("./basket.ts");
const { DEFAULT_POLICY } = await import("./policy.ts");

const MARKET = "0x2222222222222222222222222222222222222222222222222222222222222222" as const;

function quoteOf(effectivePriceBps: number, amountOut = "20000000"): MarketTradeQuote {
  return {
    marketId: MARKET,
    marketAddress: "0x3333333333333333333333333333333333333333",
    yesToken: "0x3333333333333333333333333333333333333333",
    quote: { amountIn: "10000000", amountOut, amountOutMinimum: "19800000", effectivePriceBps },
    fee: {
      feePips: 0,
      ratePips: 0,
      probabilityBps: 5000,
      playoffs: false,
      stale: false,
      feeRaw: "0",
      feeUsdcRaw: "0",
      breakdown: {
        minRate: 0,
        liquidityPremium: 0,
        volatilityPremium: 0,
        activityPremium: 0,
        uncertaintyPremium: 0,
        rate: 0,
        probabilityBps: 5000,
        playoffs: false,
        stale: false,
      },
    },
  };
}

function deps(over: Partial<SimulationDeps> = {}, price = 5000, out?: string): SimulationDeps {
  return {
    quote: () => Promise.resolve(quoteOf(price, out)),
    wallet: () =>
      Promise.resolve({
        usdcBalanceRaw: 100_000_000n,
        yesBalanceRaw: 0n,
        dailyCapUsd: 100,
        spentTodayUsd: 0,
      }),
    policy: () => Promise.resolve(null),
    league: () => Promise.resolve("nfl"),
    marketImpliedBps: () => Promise.resolve(5000),
    now: () => 1_000_000,
    id: () => "sim",
    ...over,
  };
}

const LEG = {
  providerEventId: "401",
  outcomeIndex: 0 as const,
  direction: "buy" as const,
  amountRaw: 10_000_000n,
};
const sim = (d: SimulationDeps): Promise<TradeSimulation> => simulateMarketTrade(d, LEG, 5042);

void describe("SEC-012 — basket legs are re-checked at execution", () => {
  void it("an unchanged leg is placed", async () => {
    const approved = await sim(deps());
    assert.equal(basketLegRefusal(approved, await sim(deps())), null);
  });

  void it("a policy tightened after approval refuses the leg", async () => {
    const approved = await sim(deps());
    const fresh = await sim(
      deps({
        policy: () => Promise.resolve({ ...DEFAULT_POLICY, maxStakePerTradeUsd: 5 }),
      }),
    );
    assert.match(basketLegRefusal(approved, fresh) ?? "", /Per-trade limit/);
  });

  void it("a paused policy refuses the leg", async () => {
    const approved = await sim(deps());
    const fresh = await sim(
      deps({ policy: () => Promise.resolve({ ...DEFAULT_POLICY, status: "paused" }) }),
    );
    assert.match(basketLegRefusal(approved, fresh) ?? "", /paused/);
  });

  void it("a material price move refuses the leg", async () => {
    const approved = await sim(deps({}, 5000));
    const fresh = await sim(deps({}, 6500, "15000000"));
    assert.match(basketLegRefusal(approved, fresh) ?? "", /price moved|expected output fell/);
  });

  void it("without an approved simulation (autonomous) the fresh one must be executable", async () => {
    assert.equal(basketLegRefusal(null, await sim(deps())), null);
    const blocked = await sim(
      deps({ policy: () => Promise.resolve({ ...DEFAULT_POLICY, status: "paused" }) }),
    );
    assert.match(basketLegRefusal(null, blocked) ?? "", /not executable/);
  });

  void it("approved simulations are matched on parameters, never on position", async () => {
    const approved = await sim(deps());
    assert.equal(approvedLegSimulation([approved], LEG), approved);
    assert.equal(approvedLegSimulation([approved], { ...LEG, amountRaw: 20_000_000n }), null);
    assert.equal(approvedLegSimulation([approved], { ...LEG, outcomeIndex: 1 }), null);
    assert.equal(approvedLegSimulation(null, LEG), null);
  });
});

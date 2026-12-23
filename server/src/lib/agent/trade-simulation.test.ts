import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type {
  SimulationArgs,
  SimulationDeps,
  TradeSimulation,
  WalletPolicyRead,
  UserPolicyRead,
} from "./trade-simulation.ts";
import type { MarketTradeQuote } from "../sports/market-trade-build.ts";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { MATERIAL_PRICE_MOVE_BPS, SIMULATION_TTL_MS, materialDrift, simulateMarketTrade } =
  await import("./trade-simulation.ts");
const { MarketClosedError, MarketUnfundedError } = await import("../sports/market-trade-build.ts");

/**
 * Phase 8 / A-025, A-030 — the simulation's verdict and the drift rule,
 * over injected readers (no chain, no db).
 */

const MARKET = "0x1111111111111111111111111111111111111111111111111111111111111111" as const;

function FEE(playoffs: boolean): MarketTradeQuote["fee"] {
  return {
    feePips: 0,
    ratePips: 0,
    probabilityBps: 5000,
    playoffs,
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
      playoffs,
      stale: false,
    },
  };
}

function quoteOf(
  over: { amountOut?: string; effectivePriceBps?: number; playoffs?: boolean } = {},
): MarketTradeQuote {
  return {
    marketId: MARKET,
    marketAddress: "0x3333333333333333333333333333333333333333",
    yesToken: "0x3333333333333333333333333333333333333333",
    quote: {
      amountIn: "10000000",
      amountOut: over.amountOut ?? "16000000",
      amountOutMinimum: "15840000",
      effectivePriceBps: over.effectivePriceBps ?? 6250,
    },
    fee: FEE(over.playoffs ?? false),
  };
}

const ARGS: SimulationArgs = {
  providerEventId: "401",
  outcomeIndex: 0,
  direction: "buy",
  amountRaw: 10_000_000n,
};

function deps(over: {
  quote?: SimulationDeps["quote"];
  wallet?: Partial<WalletPolicyRead>;
  policy?: UserPolicyRead | null;
  league?: string | null;
  impliedBps?: number | null;
}): SimulationDeps {
  return {
    quote: over.quote ?? (() => Promise.resolve(quoteOf())),
    wallet: () =>
      Promise.resolve({
        usdcBalanceRaw: 50_000_000n,
        yesBalanceRaw: 0n,
        dailyCapUsd: 100,
        spentTodayUsd: 0,
        ...over.wallet,
      }),
    policy: () => Promise.resolve(over.policy === undefined ? null : over.policy),
    league: () => Promise.resolve(over.league === undefined ? "nfl" : over.league),
    marketImpliedBps: () => Promise.resolve(over.impliedBps === undefined ? 6000 : over.impliedBps),
    now: () => 1_000_000,
    id: () => "sim-1",
  };
}

void describe("simulateMarketTrade", () => {
  void it("is executable with the full estimate, fees, position and policy results", async () => {
    const sim = await simulateMarketTrade(deps({}), ARGS, 5042);
    assert.equal(sim.executable, true);
    assert.deepEqual(sim.blockers, []);
    assert.equal(sim.expiresAt, 1_000_000 + SIMULATION_TTL_MS);
    assert.equal(sim.market.tradability, "open");
    assert.equal(sim.market.marketId, MARKET);
    assert.equal(sim.market.league, "nfl");
    assert.ok(sim.estimate);
    assert.equal(sim.estimate.amountOut, "16000000");
    // 62.50% effective vs 60.00% implied → 250 bps of impact on a buy.
    assert.equal(sim.estimate.priceImpactBps, 250);
    assert.equal(sim.position.beforeRaw, "0");
    assert.equal(sim.position.afterRaw, "16000000");
    assert.equal(sim.position.exposureUsd, 10);
    assert.equal(sim.walletPolicy.ok, true);
    assert.equal(sim.walletPolicy.remainingTodayUsd, 100);
    assert.equal(sim.marketPolicy.ok, true);
    assert.equal(sim.marketPolicy.leagueAllowed, true);
  });

  void it("reports a closed market as a blocker, keeping the wallet numbers", async () => {
    const sim = await simulateMarketTrade(
      deps({ quote: () => Promise.reject(new MarketClosedError("Market closed: game is final")) }),
      ARGS,
      5042,
    );
    assert.equal(sim.executable, false);
    assert.equal(sim.market.tradability, "closed");
    assert.equal(sim.estimate, null);
    assert.match(sim.blockers[0] ?? "", /closed/);
    assert.equal(sim.walletPolicy.usdcBalance, 50);
  });

  void it("D-189: an unfunded market is a blocker, not a tool error", async () => {
    const sim = await simulateMarketTrade(
      deps({ quote: () => Promise.reject(new MarketUnfundedError("401", "not funded")) }),
      ARGS,
      5042,
    );
    assert.equal(sim.executable, false);
    assert.equal(sim.market.tradability, "unfunded");
    assert.match(sim.blockers[0] ?? "", /not open for buying yet/);
  });

  void it("blocks on balance, then on the daily cap", async () => {
    const poor = await simulateMarketTrade(
      deps({ wallet: { usdcBalanceRaw: 5_000_000n } }),
      ARGS,
      5042,
    );
    assert.equal(poor.executable, false);
    assert.match(poor.walletPolicy.reason ?? "", /Insufficient agent balance/);

    const capped = await simulateMarketTrade(
      deps({ wallet: { dailyCapUsd: 25, spentTodayUsd: 20 } }),
      ARGS,
      5042,
    );
    assert.equal(capped.executable, false);
    assert.match(capped.walletPolicy.reason ?? "", /Daily cap/);
    assert.equal(capped.walletPolicy.remainingTodayUsd, 5);
  });

  void it("applies the user's policy: paused, per-trade limit, league allowlist", async () => {
    const paused = await simulateMarketTrade(
      deps({ policy: { status: "paused", maxStakePerTradeUsd: 25, allowedLeagues: [] } }),
      ARGS,
      5042,
    );
    assert.match(paused.marketPolicy.reason ?? "", /paused/);

    const limit = await simulateMarketTrade(
      deps({ policy: { status: "active", maxStakePerTradeUsd: 5, allowedLeagues: [] } }),
      ARGS,
      5042,
    );
    assert.match(limit.marketPolicy.reason ?? "", /Per-trade limit/);

    const league = await simulateMarketTrade(
      deps({ policy: { status: "active", maxStakePerTradeUsd: 25, allowedLeagues: ["nba"] } }),
      ARGS,
      5042,
    );
    assert.equal(league.marketPolicy.leagueAllowed, false);
    assert.equal(league.executable, false);

    const ok = await simulateMarketTrade(
      deps({
        policy: { status: "active", maxStakePerTradeUsd: 25, allowedLeagues: ["nfl", "nba"] },
      }),
      ARGS,
      5042,
    );
    assert.equal(ok.executable, true);
  });

  void it("blocks a buy that would exceed the policy's per-market exposure ceiling (D-109)", async () => {
    const sim = await simulateMarketTrade(
      deps({
        policy: {
          status: "active",
          maxStakePerTradeUsd: 25,
          allowedLeagues: [],
          maxExposureUsd: 5,
        },
      }),
      ARGS,
      5042,
    );
    assert.equal(sim.executable, false);
    assert.match(sim.marketPolicy.reason ?? "", /Exposure limit/);
    const fine = await simulateMarketTrade(
      deps({
        policy: {
          status: "active",
          maxStakePerTradeUsd: 25,
          allowedLeagues: [],
          maxExposureUsd: 50,
        },
      }),
      ARGS,
      5042,
    );
    assert.equal(fine.executable, true);
  });

  void it("sells spend YES tokens, touch no cap, and reduce the position", async () => {
    const sell: SimulationArgs = { ...ARGS, direction: "sell", amountRaw: 4_000_000n };
    const short = await simulateMarketTrade(
      deps({ wallet: { yesBalanceRaw: 1_000_000n } }),
      sell,
      5042,
    );
    assert.match(short.walletPolicy.reason ?? "", /Insufficient position/);

    const sim = await simulateMarketTrade(
      deps({ wallet: { yesBalanceRaw: 10_000_000n, dailyCapUsd: 1, spentTodayUsd: 1 } }),
      sell,
      5042,
    );
    assert.equal(sim.executable, true, "a sell is not capped");
    assert.equal(sim.position.afterRaw, "6000000");
  });
});

void describe("materialDrift", () => {
  async function pair(
    fresh: Parameters<typeof deps>[0],
  ): Promise<[TradeSimulation, TradeSimulation]> {
    return [
      await simulateMarketTrade(deps({}), ARGS, 5042),
      await simulateMarketTrade(deps(fresh), ARGS, 5042),
    ];
  }

  void it("is empty when the fresh simulation matches", async () => {
    const [a, b] = await pair({});
    assert.deepEqual(materialDrift(a, b), []);
  });

  void it("flags a price move over the limit, a shrunken output, a state change, and a fee-season flip", async () => {
    const [a, moved] = await pair({
      quote: () =>
        Promise.resolve(quoteOf({ effectivePriceBps: 6250 + MATERIAL_PRICE_MOVE_BPS + 1 })),
    });
    assert.match(materialDrift(a, moved).join(";"), /price moved/);

    const [, shrunk] = await pair({
      quote: () => Promise.resolve(quoteOf({ amountOut: "15000000" })),
    });
    assert.match(materialDrift(a, shrunk).join(";"), /expected output fell/);

    const [, closed] = await pair({ quote: () => Promise.reject(new MarketClosedError("final")) });
    const reasons = materialDrift(a, closed);
    assert.match(reasons.join(";"), /no longer executable/);
    assert.match(reasons.join(";"), /open to closed/);

    const [, playoffs] = await pair({ quote: () => Promise.resolve(quoteOf({ playoffs: true })) });
    assert.match(materialDrift(a, playoffs).join(";"), /fee season/);
  });

  void it("tolerates a small move", async () => {
    const [a, b] = await pair({
      quote: () => Promise.resolve(quoteOf({ effectivePriceBps: 6300, amountOut: "15900000" })),
    });
    assert.deepEqual(materialDrift(a, b), []);
  });

  void it("flags different parameters", async () => {
    const a = await simulateMarketTrade(deps({}), ARGS, 5042);
    const b = await simulateMarketTrade(deps({}), { ...ARGS, outcomeIndex: 1 }, 5042);
    assert.match(materialDrift(a, b).join(";"), /parameters differ/);
  });
});

/**
 * Review finding F-2 (PR #576 register): every comparison with NaN is false,
 * so a cap, spend or limit that was not a real number blocked nothing.
 *
 * Executable before the fix (true bypasses): a cap of NaN, Infinity or a
 * non-number; a spend of NaN, -Infinity or -1; a per-trade or exposure limit
 * of NaN or Infinity; an exposure that cannot be computed; a zero or negative
 * amount. The remaining invalid values (for example a cap of -1) were already
 * refused, with a message that described them as a real limit; they are
 * covered here so the refusal names the actual cause.
 */
void describe("simulateMarketTrade refuses limits that are not valid amounts", () => {
  const POLICY: UserPolicyRead = { status: "active", maxStakePerTradeUsd: 25, allowedLeagues: [] };
  const INVALID = [NaN, Infinity, -Infinity, -1] as const;
  const junk = (v: unknown) => v as number;

  for (const bad of INVALID) {
    void it(`blocks a buy when the daily cap is ${String(bad)}`, async () => {
      const sim = await simulateMarketTrade(deps({ wallet: { dailyCapUsd: bad } }), ARGS, 5042);
      assert.equal(sim.executable, false);
      assert.equal(sim.walletPolicy.ok, false);
      assert.match(sim.walletPolicy.reason ?? "", /Daily cap unavailable/);
      assert.equal(sim.walletPolicy.remainingTodayUsd, 0);
    });

    void it(`blocks a buy when today's spend is ${String(bad)}`, async () => {
      const sim = await simulateMarketTrade(deps({ wallet: { spentTodayUsd: bad } }), ARGS, 5042);
      assert.equal(sim.executable, false);
      assert.match(sim.walletPolicy.reason ?? "", /Daily cap unavailable/);
    });

    void it(`blocks a buy when the per-trade limit is ${String(bad)}`, async () => {
      const sim = await simulateMarketTrade(
        deps({ policy: { ...POLICY, maxStakePerTradeUsd: bad } }),
        ARGS,
        5042,
      );
      assert.equal(sim.executable, false);
      assert.equal(sim.marketPolicy.ok, false);
      assert.match(sim.marketPolicy.reason ?? "", /Per-trade limit unavailable/);
    });

    void it(`blocks a buy when the exposure limit is ${String(bad)}`, async () => {
      const sim = await simulateMarketTrade(
        deps({ policy: { ...POLICY, maxExposureUsd: bad } }),
        ARGS,
        5042,
      );
      assert.equal(sim.executable, false);
      assert.match(sim.marketPolicy.reason ?? "", /Exposure limit unavailable/);
    });
  }

  void it("blocks a buy when a limit is not a number at all", async () => {
    for (const bad of [undefined, null, "100", {}]) {
      const cap = await simulateMarketTrade(
        deps({ wallet: { dailyCapUsd: junk(bad) } }),
        ARGS,
        5042,
      );
      assert.equal(cap.executable, false, `cap of type ${typeof bad}`);
      const stake = await simulateMarketTrade(
        deps({ policy: { ...POLICY, maxStakePerTradeUsd: junk(bad) } }),
        ARGS,
        5042,
      );
      assert.equal(stake.executable, false, `stake of type ${typeof bad}`);
    }
  });

  void it("blocks a buy when the resulting exposure cannot be computed", async () => {
    const sim = await simulateMarketTrade(
      deps({
        quote: () => Promise.resolve(quoteOf({ effectivePriceBps: NaN })),
        policy: { ...POLICY, maxExposureUsd: 100 },
      }),
      ARGS,
      5042,
    );
    assert.equal(sim.executable, false);
    assert.match(sim.marketPolicy.reason ?? "", /Exposure limit unavailable/);
  });

  void it("blocks an amount that is zero or negative, which would pass every cap", async () => {
    for (const amountRaw of [0n, -1n, -10_000_000n]) {
      for (const direction of ["buy", "sell"] as const) {
        const sim = await simulateMarketTrade(
          deps({ policy: POLICY }),
          { ...ARGS, direction, amountRaw },
          5042,
        );
        assert.equal(sim.executable, false, `${direction} ${String(amountRaw)}`);
        assert.match(sim.walletPolicy.reason ?? "", /Invalid amount/);
      }
    }
  });

  void it("blocks an amount too large to be a number of dollars", async () => {
    const amountRaw = 10n ** 320n;
    for (const direction of ["buy", "sell"] as const) {
      const sim = await simulateMarketTrade(
        deps({ wallet: { usdcBalanceRaw: amountRaw, yesBalanceRaw: amountRaw } }),
        { ...ARGS, direction, amountRaw },
        5042,
      );
      assert.equal(sim.executable, false, direction);
      assert.match(sim.walletPolicy.reason ?? "", /Invalid amount/);
    }
  });

  void it("still names the real reason first: balance before an unreadable cap, pause before a bad limit", async () => {
    const poor = await simulateMarketTrade(
      deps({ wallet: { usdcBalanceRaw: 1n, dailyCapUsd: NaN } }),
      ARGS,
      5042,
    );
    assert.match(poor.walletPolicy.reason ?? "", /Insufficient agent balance/);
    const paused = await simulateMarketTrade(
      deps({ policy: { ...POLICY, status: "paused", maxStakePerTradeUsd: NaN } }),
      ARGS,
      5042,
    );
    assert.match(paused.marketPolicy.reason ?? "", /paused/);
  });

  void it("leaves valid trades exactly as before", async () => {
    const cases: [Parameters<typeof deps>[0], boolean, RegExp | null][] = [
      [{}, true, null],
      [{ wallet: { dailyCapUsd: 10, spentTodayUsd: 0 } }, true, null],
      [{ wallet: { dailyCapUsd: 10, spentTodayUsd: 0.01 } }, false, /Daily cap: \$10 cap/],
      [{ wallet: { dailyCapUsd: 0 } }, false, /Daily cap: \$0 cap/],
      [{ wallet: { dailyCapUsd: 5, spentTodayUsd: 9 } }, false, /\$0\.00 remaining/],
      [{ policy: { ...POLICY, maxStakePerTradeUsd: 10 } }, true, null],
      [{ policy: { ...POLICY, maxStakePerTradeUsd: 9.99 } }, false, /Per-trade limit: this buy/],
      [{ policy: { ...POLICY, maxExposureUsd: 10 } }, true, null],
      [{ policy: { ...POLICY, maxExposureUsd: 9.99 } }, false, /Exposure limit: this buy/],
      [{ policy: { ...POLICY, maxExposureUsd: 0 } }, false, /Exposure limit: this buy/],
    ];
    for (const [over, executable, reason] of cases) {
      const sim = await simulateMarketTrade(deps(over), ARGS, 5042);
      assert.equal(sim.executable, executable, JSON.stringify(over));
      if (reason) assert.match(sim.blockers.join(";"), reason);
      else assert.deepEqual(sim.blockers, []);
    }
  });

  void it("does not apply the cap or the per-trade limit to a sell, as before", async () => {
    const sim = await simulateMarketTrade(
      deps({
        wallet: { yesBalanceRaw: 20_000_000n, dailyCapUsd: NaN, spentTodayUsd: NaN },
        policy: { ...POLICY, maxStakePerTradeUsd: NaN, maxExposureUsd: NaN },
      }),
      { ...ARGS, direction: "sell" },
      5042,
    );
    assert.equal(sim.executable, true);
    assert.deepEqual(sim.blockers, []);
  });
});

void describe("materialDrift refuses figures it cannot compare", () => {
  async function base(): Promise<TradeSimulation> {
    return simulateMarketTrade(deps({}), ARGS, 5042);
  }
  const withEstimate = (
    sim: TradeSimulation,
    over: Partial<NonNullable<TradeSimulation["estimate"]>>,
  ): TradeSimulation => ({
    ...sim,
    estimate: sim.estimate ? { ...sim.estimate, ...over } : null,
  });

  void it("reports a price that is not a number on either side", async () => {
    const a = await base();
    for (const bad of [NaN, Infinity, -Infinity]) {
      assert.match(
        materialDrift(a, withEstimate(a, { effectivePriceBps: bad })).join(";"),
        /price could not be compared/,
      );
      assert.match(
        materialDrift(withEstimate(a, { effectivePriceBps: bad }), a).join(";"),
        /price could not be compared/,
      );
    }
  });

  void it("reports an expected output that is not a number on either side", async () => {
    const a = await base();
    for (const bad of ["NaN", "abc", "Infinity"]) {
      assert.match(
        materialDrift(a, withEstimate(a, { amountOut: bad })).join(";"),
        /expected output could not be compared/,
      );
      assert.match(
        materialDrift(withEstimate(a, { amountOut: bad }), a).join(";"),
        /expected output could not be compared/,
      );
    }
  });
});

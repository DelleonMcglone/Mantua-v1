/**
 * R-1 — the seeder seeds and reclaims only through its own liquidity router
 * (contracts/src/markets/SeederLiquidityRouter.sol). Without it configured,
 * no market is created and no capital is reserved.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARC_CHAIN_ID } from "../chains.ts";
import {
  MARKETS_PERIPHERY_BY_CHAIN,
  RETIRED_SEEDER_ROUTERS,
  seedPriceGuard,
} from "../markets-contracts.ts";
import type { PlannedMarket } from "./ingest.ts";
import type { MarketWriter } from "./market-writer.ts";
import { createMarketsOnChain, NO_SEEDER_ROUTER } from "./markets-onchain.ts";

const writer: MarketWriter = {
  address: "0x77cb5d60837fbbcb0d7ea2fcb4c36ffab26781ba",
  kind: "raw-key",
  send: () => Promise.reject(new Error("nothing may be sent")),
};

const planned: PlannedMarket = {
  marketId: `0x${"ab".repeat(32)}`,
  providerEventId: "401",
  league: "nfl",
  marketType: "moneyline",
  outcomeIndex: 0,
  label: "Home to beat Away",
  kickoffTimestamp: Math.floor(Date.now() / 1000) + 86_400,
  openingProbability: 0.6,
} as PlannedMarket;

void describe("seeder liquidity router (R-1)", () => {
  void it("is never the public test router, on any chain", () => {
    for (const p of Object.values(MARKETS_PERIPHERY_BY_CHAIN)) {
      if (!p.seederLiquidityRouter || !p.poolModifyLiquidityTest) continue;
      assert.notEqual(
        p.seederLiquidityRouter.toLowerCase(),
        p.poolModifyLiquidityTest.toLowerCase(),
        "anyone can withdraw positions held by PoolModifyLiquidityTest",
      );
    }
  });

  void it("is never a retired router (v1 has no price guard, review F-1)", () => {
    for (const p of Object.values(MARKETS_PERIPHERY_BY_CHAIN)) {
      const r = p.seederLiquidityRouter?.toLowerCase();
      if (!r) continue;
      assert.ok(!RETIRED_SEEDER_ROUTERS.some((x) => x.toLowerCase() === r), `${r} is retired`);
    }
  });

  void it("every seed carries a ±1% guard around the planned price", () => {
    const target = 79_228_162_514_264_337_593_543_950_336n; // price 1
    const g = seedPriceGuard(target);
    assert.equal(g.target, target);
    assert.ok(g.min < target && target < g.max);
    assert.equal(g.max - target, target / 100n);
    assert.ok(target - g.min - target / 100n <= 1n); // floor rounding
  });

  void it("without it, creation refuses before anything is sent or reserved", async () => {
    const periphery = MARKETS_PERIPHERY_BY_CHAIN[ARC_CHAIN_ID];
    assert.ok(periphery);
    const deployed = periphery.seederLiquidityRouter;
    periphery.seederLiquidityRouter = null;
    let opened = false;
    const summary = await createMarketsOnChain([planned], ARC_CHAIN_ID, 10_000_000n, {
      writer,
      openCapital: () => {
        opened = true;
        return Promise.reject(new Error("no capital pass may open"));
      },
    });
    assert.ok(summary);
    assert.equal(summary.capital.status, "blocked");
    assert.equal(summary.capital.detail, NO_SEEDER_ROUTER);
    assert.equal(summary.submitted, 0);
    assert.equal(opened, false);
    periphery.seederLiquidityRouter = deployed;
  });
});

void describe("seeder liquidity router v3 on Arc", () => {
  void it("is the router deployed 2026-12-19 that follows the recovery contract (F-17)", () => {
    assert.equal(
      MARKETS_PERIPHERY_BY_CHAIN[ARC_CHAIN_ID]?.seederLiquidityRouter?.toLowerCase(),
      "0x6e77bc024d7e2a8bc0e5e5c489fa128c07a1c258",
    );
  });
});

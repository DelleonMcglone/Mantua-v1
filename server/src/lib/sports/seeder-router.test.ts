/**
 * R-1 — the seeder seeds and reclaims only through its own liquidity router
 * (contracts/src/markets/SeederLiquidityRouter.sol). Without it configured,
 * no market is created and no capital is reserved.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARC_CHAIN_ID } from "../chains.ts";
import { MARKETS_PERIPHERY_BY_CHAIN } from "../markets-contracts.ts";
import type { PlannedMarket } from "./ingest.ts";
import type { MarketWriter } from "./market-writer.ts";
import {
  createMarketsOnChain,
  NO_SEEDER_ROUTER,
  seederLiquidityRouter,
} from "./markets-onchain.ts";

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

  void it("Arc uses the router deployed 2026-12-17", () => {
    assert.equal(
      seederLiquidityRouter(ARC_CHAIN_ID)?.toLowerCase(),
      "0xbab0dd0a59206bb66d4eb0de11506a61817d710e",
    );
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

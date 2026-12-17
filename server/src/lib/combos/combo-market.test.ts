import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { comboLiquidityAllowed } from "./combo-market.ts";

void describe("review F-10 — comboLiquidityAllowed", () => {
  void it("is off by default (no combo allocation) and on only with room for a seed", () => {
    assert.equal(comboLiquidityAllowed({}), false);
    assert.equal(
      comboLiquidityAllowed({
        SEEDER_COMBO_MAX_ACTIVE_MARKETS: "1",
        SEEDER_COMBO_DAILY_DEPLOY_USDC: "1",
        SEEDER_COMBO_MAX_EXPOSURE_USDC: "1",
      }),
      false,
      "1 USDC cannot hold one combo seed's ceiling",
    );
    assert.equal(
      comboLiquidityAllowed({
        SEEDER_COMBO_MAX_ACTIVE_MARKETS: "2",
        SEEDER_COMBO_DAILY_DEPLOY_USDC: "100",
        SEEDER_COMBO_MAX_EXPOSURE_USDC: "100",
      }),
      true,
    );
  });
});

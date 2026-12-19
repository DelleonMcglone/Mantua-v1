/** Review F-15 — the seeder's own call policy (address + function). */
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { parseAbi } from "viem";
import { ARC_CHAIN_ID } from "../chains.ts";
import { MARKETS_BY_CHAIN, MARKETS_PERIPHERY_BY_CHAIN } from "../markets-contracts.ts";
import { DYNAMIC_MARKET_BY_CHAIN } from "../v4-contracts.ts";
import {
  allowSeederContracts,
  resetSeederContractsForTests,
  seederMayCall,
} from "./seeder-call-policy.ts";

const ABI = parseAbi(["function x()"]);
const markets = MARKETS_BY_CHAIN[ARC_CHAIN_ID];
const periphery = MARKETS_PERIPHERY_BY_CHAIN[ARC_CHAIN_ID];
const dm = DYNAMIC_MARKET_BY_CHAIN[ARC_CHAIN_ID];
const MARKET = "0x1111111111111111111111111111111111111111" as const;
const YES = "0x2222222222222222222222222222222222222222" as const;
const STRANGER = "0x000000000000000000000000000000000000dEaD" as const;

const call = (address: string, functionName: string, args: readonly unknown[] = []) => ({
  address: address as `0x${string}`,
  abi: ABI,
  functionName,
  args,
});

void describe("review F-15 — seederMayCall", () => {
  beforeEach(() => {
    resetSeederContractsForTests();
    allowSeederContracts(ARC_CHAIN_ID, [MARKET, YES]);
  });

  void it("allows the seeding flow's calls", () => {
    assert.ok(markets && periphery && dm);
    const router = periphery.seederLiquidityRouter;
    assert.ok(router);
    for (const c of [
      call(markets.factory, "createMarketIfAbsent"),
      // Review F-17: operator writes go through the recovery contract.
      call(dm.operatorRecovery ?? dm.registry, "registerPool"),
      call(dm.operatorRecovery ?? dm.registry, "setPaused"),
      call(router, "modifyLiquidity"),
      call(MARKET, "split"),
      call(MARKET, "merge"),
      call(MARKET, "redeem"),
      call(markets.collateral, "approve", [MARKET, 1n]),
      call(YES, "approve", [router, 1n]),
    ]) {
      assert.ok(seederMayCall(ARC_CHAIN_ID, c), `${c.functionName} on ${c.address}`);
    }
  });

  void it("refuses a USDC transfer, an approval to a stranger, and other functions", () => {
    assert.ok(markets && dm);
    for (const c of [
      call(markets.collateral, "transfer", [STRANGER, 1n]),
      call(markets.collateral, "approve", [STRANGER, 1n]),
      call(YES, "approve", [STRANGER, 1n]),
      call(YES, "transfer", [STRANGER, 1n]),
      call(dm.registry, "setKeeper", [STRANGER]),
      // The registry itself takes no operator write from the seeder now.
      ...(dm.operatorRecovery
        ? [
            call(dm.registry, "registerPool"),
            call(dm.registry, "setPaused"),
            call(dm.operatorRecovery, "initiate", [1, STRANGER]),
            call(dm.operatorRecovery, "emergencyPause"),
          ]
        : []),
      call(dm.registry, "proposeOperator", [STRANGER]),
      call(markets.factory, "transferOwnership", [STRANGER]),
      call(STRANGER, "split"),
    ]) {
      assert.equal(seederMayCall(ARC_CHAIN_ID, c), false, `${c.functionName} on ${c.address}`);
    }
  });

  void it("refuses the old public test router, whatever the function", () => {
    const old = periphery?.poolModifyLiquidityTest;
    if (old) assert.equal(seederMayCall(ARC_CHAIN_ID, call(old, "modifyLiquidity")), false);
    assert.equal(
      seederMayCall(
        ARC_CHAIN_ID,
        call("0xbAB0dd0A59206Bb66D4Eb0dE11506a61817D710e", "modifyLiquidity"),
      ),
      false,
    );
  });
});

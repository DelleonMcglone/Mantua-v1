/**
 * Review F-17 — once the OperatorRecovery contract holds the registry's
 * operator seat, the seeder's operator writes go through it (as its
 * primary), the halt watchdog still pauses, and the call policy refuses
 * direct registry writes.
 */
import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { parseAbi, toHex } from "viem";
import type { DB } from "../../db/client.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import {
  DYNAMIC_MARKET_BY_CHAIN,
  operatorWriteTarget,
  type DynamicMarketDeployment,
} from "../v4-contracts.ts";
import type { ContractCall, MarketWriter } from "./market-writer.ts";
import { actingOperator, runHaltWatchdog } from "./halt-watchdog.ts";
import { seederMayCall } from "./seeder-call-policy.ts";

const RECOVERY = "0x7777777777777777777777777777777777777777" as const;
const PRIMARY = "0x5555555555555555555555555555555555555555" as const;
const ABI = parseAbi(["function x()"]);
const pool = (n: number) => toHex(n, { size: 32 });
const deployments = DYNAMIC_MARKET_BY_CHAIN as Record<number, DynamicMarketDeployment>;
const arcDeployment = DYNAMIC_MARKET_BY_CHAIN[ARC_CHAIN_ID];
assert.ok(arcDeployment, "Arc deployment missing");
const original: DynamicMarketDeployment = arcDeployment;

function withRecovery() {
  deployments[ARC_CHAIN_ID] = { ...original, operatorRecovery: RECOVERY };
}
afterEach(() => {
  deployments[ARC_CHAIN_ID] = original;
});

/** The registry's operator is the recovery contract; its primary is PRIMARY. */
const chain = {
  readContract: (args: { address: string; functionName: string }) =>
    Promise.resolve(
      (args.functionName === "operator"
        ? RECOVERY
        : args.functionName === "primary"
          ? PRIMARY
          : { registered: true, paused: false, eventState: 1 }) as never,
    ),
};

void describe("review F-17 — operator writes through the recovery contract", () => {
  void it("operatorWriteTarget is the registry until a recovery contract is configured", () => {
    assert.equal(operatorWriteTarget(original), original.registry);
    assert.equal(operatorWriteTarget({ ...original, operatorRecovery: RECOVERY }), RECOVERY);
  });

  void it("the acting operator is the recovery contract's primary", async () => {
    assert.equal(
      await actingOperator(chain as never, { ...original, operatorRecovery: RECOVERY }),
      PRIMARY,
    );
    // Not configured: the raw operator answer stands.
    assert.equal(await actingOperator(chain as never, original), RECOVERY);
  });

  void it("the halt watchdog pauses through the recovery contract as its primary", async () => {
    withRecovery();
    const sent: ContractCall[] = [];
    const writer: MarketWriter = {
      address: PRIMARY,
      kind: "circle",
      send: (c) => {
        sent.push(c);
        return Promise.resolve(pool(9));
      },
    };
    const r = await runHaltWatchdog(null as unknown as DB, ARC_CHAIN_ID, {
      writer,
      client: chain as never,
      candidates: () =>
        Promise.resolve([
          { marketId: toHex(1, { size: 20 }), poolId: pool(1), eventStatus: "final" },
        ]),
    });
    assert.ok(typeof r === "object");
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.address, RECOVERY);
    assert.equal(sent[0]?.functionName, "setPaused");
  });

  void it("the call policy sends operator writes to the recovery contract only", () => {
    withRecovery();
    const call = (address: string, functionName: string) => ({
      address: address as `0x${string}`,
      abi: ABI,
      functionName,
      args: [],
    });
    assert.equal(seederMayCall(ARC_CHAIN_ID, call(RECOVERY, "registerPool")), true);
    assert.equal(seederMayCall(ARC_CHAIN_ID, call(RECOVERY, "setPaused")), true);
    // The primary has no business with the recovery contract's key changes.
    for (const fn of ["setGlobalPaused", "setKeeper", "cancel", "initiate", "complete"]) {
      assert.equal(seederMayCall(ARC_CHAIN_ID, call(RECOVERY, fn)), false, fn);
    }
    // Direct registry writes are refused once the seat has moved.
    assert.equal(seederMayCall(ARC_CHAIN_ID, call(original.registry, "registerPool")), false);
    assert.equal(seederMayCall(ARC_CHAIN_ID, call(original.registry, "setPaused")), false);
  });
});

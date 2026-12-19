import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARC_CHAIN_ID } from "../chains.ts";
import { DYNAMIC_MARKET_BY_CHAIN } from "../v4-contracts.ts";
import {
  operatorRecoveryAlerts,
  recoveryAlertsFrom,
  type RecoveryState,
} from "./operator-recovery-alerts.ts";

const RECOVERY = "0xeA7140cBEEd3eeF6e46964f74a855f879d97de21";
const ZERO = "0x0000000000000000000000000000000000000000";
const OTHER = "0x00000000000000000000000000000000000000Aa";

const quiet: RecoveryState = {
  recovery: RECOVERY,
  seatHolder: RECOVERY,
  locked: false,
  pending: { kind: 0, target: ZERO, readyAt: 0 },
};

describe("operator recovery alerts (review F-17)", () => {
  it("raises nothing while the contract holds the seat, unlocked, with no change pending", () => {
    assert.deepEqual(recoveryAlertsFrom(quiet), []);
  });

  it("pages on an emergency pause", () => {
    const [a] = recoveryAlertsFrom({ ...quiet, locked: true });
    assert.ok(a);
    assert.equal(a.id, "operator_recovery_locked");
    assert.equal(a.severity, "critical");
  });

  it("pages on a pending change, naming what it is, its target and when it can complete", () => {
    const [a] = recoveryAlertsFrom({
      ...quiet,
      pending: { kind: 1, target: OTHER, readyAt: 1_800_000_000 },
    });
    assert.ok(a);
    assert.equal(a.id, "operator_recovery_change_pending");
    assert.equal(a.severity, "critical");
    assert.match(a.detail, /replace the primary/);
    assert.match(a.detail, new RegExp(OTHER));
    assert.match(a.detail, /2027-01-15T08:00:00\.000Z/);
  });

  it("names every kind the contract has", () => {
    for (const [kind, text] of [
      [2, /hand the operator seat/],
      [3, /rotate the recovery key/],
      [4, /set the keeper/],
    ] as const) {
      const [a] = recoveryAlertsFrom({ ...quiet, pending: { kind, target: OTHER, readyAt: 1 } });
      assert.ok(a);
      assert.match(a.detail, text);
    }
  });

  it("pages when the seat is no longer the recovery contract's", () => {
    const [a] = recoveryAlertsFrom({ ...quiet, seatHolder: OTHER });
    assert.ok(a);
    assert.equal(a.id, "operator_recovery_seat_moved");
    assert.equal(a.severity, "critical");
  });

  it("reads the configured contract: registry.operator(), locked() and pending()", async () => {
    const dm = DYNAMIC_MARKET_BY_CHAIN[ARC_CHAIN_ID];
    assert.ok(dm?.operatorRecovery);
    const calls: string[] = [];
    const client = {
      readContract: (args: { address: string; functionName: string }) => {
        calls.push(`${args.address}:${args.functionName}`);
        if (args.functionName === "operator") return Promise.resolve(dm.operatorRecovery);
        if (args.functionName === "locked") return Promise.resolve(true);
        return Promise.resolve([4, OTHER, 1_800_000_000n]);
      },
    };
    const alerts = await operatorRecoveryAlerts(ARC_CHAIN_ID, client as never);
    assert.deepEqual(alerts.map((a) => a.id).sort(), [
      "operator_recovery_change_pending",
      "operator_recovery_locked",
    ]);
    assert.deepEqual(
      calls.sort(),
      [
        `${dm.operatorRecovery}:locked`,
        `${dm.operatorRecovery}:pending`,
        `${dm.registry}:operator`,
      ].sort(),
    );
  });

  it("a failed read is a warning, not silence", async () => {
    const client = { readContract: () => Promise.reject(new Error("rpc down")) };
    const [a] = await operatorRecoveryAlerts(ARC_CHAIN_ID, client);
    assert.ok(a);
    assert.equal(a.id, "operator_recovery_unreadable");
    assert.equal(a.severity, "warn");
    assert.match(a.detail, /rpc down/);
  });
});

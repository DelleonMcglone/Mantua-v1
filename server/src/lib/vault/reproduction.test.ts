/**
 * Task 011 — a logged reproduction of the one vault evaluation: allowed
 * only after a completed evaluation and with a stated reason, logged under
 * its own purpose, and never counted as an evaluation (a second
 * evaluation still needs a documented evaluation-code bug).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openVault, PLAN_ID, type VaultDeps, type VaultLogEntry } from "./access.ts";

function deps(): VaultDeps & { log: VaultLogEntry[] } {
  const log: VaultLogEntry[] = [];
  return {
    log,
    planStatus: () => ({ exists: true, tracked: true, clean: true, commit: "abc", sha256: "f00d" }),
    readLog: () => log,
    appendLog: (e) => log.push(e),
    now: () => new Date("2026-11-21T00:00:00Z"),
    gitHead: () => "head",
  };
}

describe("vault reproduction", () => {
  it("needs a completed evaluation to reproduce and a stated reason", () => {
    assert.throws(
      () => openVault({ planId: PLAN_ID, purpose: "reproduction", reason: "audit" }, deps()),
      /completed evaluation/,
    );
    const d = deps();
    openVault({ planId: PLAN_ID, purpose: "evaluation" }, d).complete("done");
    assert.throws(() => openVault({ planId: PLAN_ID, purpose: "reproduction" }, d), /reason/);
  });

  it("is logged under its own purpose with its reason, and is not an evaluation", () => {
    const d = deps();
    openVault({ planId: PLAN_ID, purpose: "evaluation" }, d).complete("done");
    openVault(
      {
        planId: PLAN_ID,
        purpose: "reproduction",
        reason: "Task 011 gate: frozen-code reproduction",
      },
      d,
    ).complete("matched");
    assert.deepEqual(
      d.log.map((e) => `${e.event}:${e.purpose}`),
      [
        "opened:evaluation",
        "completed:evaluation",
        "opened:reproduction",
        "completed:reproduction",
      ],
    );
    assert.equal(d.log[2].reason, "Task 011 gate: frozen-code reproduction");
    assert.throws(() => openVault({ planId: PLAN_ID, purpose: "evaluation" }, d), /once/);
  });
});

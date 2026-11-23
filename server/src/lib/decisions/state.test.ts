/**
 * Task 033 — a decision's state from its steps: open until it settles,
 * the next step is the first flow step not taken, the latest step of each
 * kind wins, the watchlist keeps the latest entry per game and contract,
 * and a decision on a game picks up the contract a step chose.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { foldWatchlist, latestByKind, nextStep, statusOf, type Step } from "./state.ts";
import { contractOf } from "./view.ts";

const step = (kind: Step["kind"], at: number, ref: Record<string, unknown> = {}): Step => ({
  at,
  kind,
  actor: "user",
  source: "test",
  ref,
  summary: `${kind} at ${String(at)}`,
  durationMs: null,
});

void describe("decision state (Task 033)", () => {
  it("is open until the contract settles or the review is written", () => {
    assert.equal(statusOf([step("opened", 1), step("call", 2)]), "open");
    assert.equal(statusOf([step("opened", 1), step("settled", 2)]), "settled");
    assert.equal(statusOf([step("opened", 1), step("review", 2)]), "settled");
  });

  it("offers the first flow step not taken yet, then nothing", () => {
    assert.equal(nextStep([step("opened", 1)]), "findings");
    assert.equal(nextStep([step("findings", 1), step("comparison", 2)]), "call");
    assert.equal(nextStep([step("findings", 1), step("call", 2)]), "comparison");
    const all = ["findings", "comparison", "call", "thesis", "scenarios", "preview", "paper_order"];
    assert.equal(nextStep(all.map((k, i) => step(k as Step["kind"], i))), null);
  });

  it("keeps the latest step of each kind", () => {
    const l = latestByKind([step("call", 1), step("thesis", 2), step("call", 3)]);
    assert.equal(l.call?.at, 3);
    assert.equal(l.thesis?.at, 2);
    assert.equal(l.preview, undefined);
  });

  it("folds the watchlist: the latest entry for a game and contract wins", () => {
    const w = foldWatchlist([
      { action: "add", gameId: "G1", contractId: null, at: 1 },
      { action: "add", gameId: "G2", contractId: "C2", at: 2 },
      { action: "remove", gameId: "G1", contractId: null, at: 3 },
      { action: "add", gameId: "G2", contractId: null, at: 4 },
    ]);
    assert.deepEqual(w, [
      { gameId: "G2", contractId: "C2", since: 2 },
      { gameId: "G2", contractId: null, since: 4 },
    ]);
  });

  it("takes the decision's contract, else the latest one a step chose", () => {
    const steps = [
      step("call", 1, { input: { contractId: "C-old" } }),
      step("findings", 2, { input: { gameId: "G" } }),
      step("thesis", 3, { input: { contractId: "C-new" } }),
    ];
    assert.equal(contractOf({ contractId: "C-own" }, steps), "C-own");
    assert.equal(contractOf({ contractId: null }, steps), "C-new");
    assert.equal(contractOf({ contractId: null }, [step("opened", 1)]), null);
  });
});

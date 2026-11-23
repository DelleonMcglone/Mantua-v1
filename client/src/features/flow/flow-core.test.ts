import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { actorLabel, decisionInLink, isFlowPath, previewInLink, targetOf } from "./flow-core.ts";

/**
 * Task 033 — the flow page's helpers: its path, what a link asks it to
 * open (a decision, or a game from an opportunity, alert or watchlist),
 * the in-page links chat offers, and who took a step.
 */
void describe("flow page helpers (Task 033)", () => {
  it("knows its path", () => {
    assert.ok(isFlowPath("/ops/flow"));
    assert.ok(isFlowPath("/ops/flow/"));
    assert.ok(!isFlowPath("/ops/flows"));
  });

  it("reads a decision or a game to open from the link", () => {
    assert.deepEqual(targetOf("?d=D-1"), { kind: "decision", id: "D-1" });
    assert.deepEqual(targetOf("?game=G&contract=C&contractSide=no&origin=alert"), {
      kind: "game",
      gameId: "G",
      contractId: "C",
      side: "no",
      origin: "alert",
    });
    assert.deepEqual(targetOf("?game=G&origin=elsewhere&contractSide=maybe"), {
      kind: "game",
      gameId: "G",
      contractId: null,
      side: null,
      origin: "slate",
    });
    assert.equal(targetOf(""), null);
  });

  it("opens chat's links in place", () => {
    assert.equal(decisionInLink("/ops/flow?d=D-9"), "D-9");
    assert.equal(decisionInLink("/ops/preview?id=pv-1"), null);
    assert.equal(previewInLink("/ops/preview?id=pv-1"), "pv-1");
    assert.equal(previewInLink("https://example.com/ops/preview?id=x"), null);
  });

  it("says who took a step", () => {
    assert.equal(actorLabel("chat"), "in chat");
    assert.equal(actorLabel("user"), "by you");
    assert.equal(actorLabel("mantua"), "by Mantua");
  });
});

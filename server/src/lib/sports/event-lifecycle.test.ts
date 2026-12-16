import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  lifecycleOf,
  LIFECYCLE_STATES,
  NORMAL_TRANSITIONS,
  ON_CHAIN,
  type RevisionLike,
} from "./event-lifecycle.ts";

let t = 0;
const r = (
  status: string,
  home: number | null = null,
  away: number | null = null,
): RevisionLike => ({
  status,
  homeScore: home,
  awayScore: away,
  observedAt: new Date(Date.UTC(2026, 11, 13) + (t += 60_000)),
});

void describe("extended lifecycle (Track D2)", () => {
  void it("every state has a transition row and a meaning on chain", () => {
    for (const s of LIFECYCLE_STATES) {
      assert.ok(NORMAL_TRANSITIONS[s]);
      assert.ok(ON_CHAIN[s].settlement.length > 0);
    }
    assert.deepEqual(NORMAL_TRANSITIONS.final, []);
    assert.deepEqual(NORMAL_TRANSITIONS.cancelled, []);
  });

  void it("an ordinary game needs no review", () => {
    const l = lifecycleOf([
      r("scheduled"),
      r("in_progress", 0, 0),
      r("in_progress", 7, 3),
      r("final", 24, 17),
    ]);
    assert.equal(l.state, "final");
    assert.equal(l.needsReview, false);
    assert.deepEqual(
      l.steps.map((s) => s.to),
      ["scheduled", "in_progress", "final"],
    );
  });

  void it("tells a suspension from a postponement, and flags it", () => {
    const p = lifecycleOf([r("scheduled"), r("postponed"), r("scheduled")]);
    assert.equal(p.state, "scheduled");
    assert.equal(p.needsReview, false);
    const s = lifecycleOf([
      r("scheduled"),
      r("in_progress", 2, 1),
      r("postponed", 2, 1),
      r("in_progress", 2, 1),
      r("final", 4, 1),
    ]);
    assert.deepEqual(
      s.steps.map((x) => x.to),
      ["scheduled", "in_progress", "suspended", "in_progress", "final"],
    );
    assert.equal(s.needsReview, true);
    assert.match(s.steps[2].reason ?? "", /void/);
  });

  void it("flags a reopened final and a changed final score", () => {
    assert.ok(lifecycleOf([r("final", 3, 2), r("in_progress", 3, 2)]).needsReview);
    const changed = lifecycleOf([r("final", 3, 2), r("final", 3, 3)]);
    assert.equal(changed.needsReview, true);
    assert.match(changed.steps.at(-1)?.reason ?? "", /3-2 → 3-3/);
    assert.ok(lifecycleOf([r("cancelled"), r("scheduled")]).needsReview);
    assert.ok(lifecycleOf([r("weird")]).needsReview);
  });

  void it("orders revisions by time, not by input order", () => {
    const a = r("scheduled");
    const b = r("final", 1, 0);
    assert.equal(lifecycleOf([b, a]).state, "final");
  });
});

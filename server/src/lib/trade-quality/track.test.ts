import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import { assess } from "./call.ts";
import { facts, rules } from "./facts-fake.ts";
import { renderReport } from "./render.ts";
import { scoreRecorded, type CallRow } from "./track-read.ts";
import { trackRecord, type ScoredCall } from "./track.ts";

const r = seededRandom(20);
const many = (
  n: number,
  call: ScoredCall["call"],
  mean: number,
  over: Partial<ScoredCall> = {},
): ScoredCall[] =>
  Array.from({ length: n }, () => ({
    call,
    predicted: 0.04,
    realized: mean + (r() - 0.5) * 0.2,
    ...over,
  }));

void describe("the track record of the calls (Task 020)", () => {
  void it("no call yet is said plainly, with nothing invented", () => {
    const t = trackRecord([]);
    assert.deepEqual(
      [t.calls, t.note, t.actionable.n, t.actionable.mean, t.proposals],
      [0, "no call recorded or replayed yet", 0, null, []],
    );
  });
  void it("Actionable against Pass: each call type's mean realized result with its interval", () => {
    const t = trackRecord([...many(60, "Actionable", 0.05), ...many(60, "Pass", -0.03)]);
    assert.ok(t.actionable.mean !== null && t.pass.mean !== null);
    assert.ok(Math.abs(t.actionable.mean - 0.05) < 0.02 && Math.abs(t.pass.mean + 0.03) < 0.02);
    assert.ok(t.actionable.lo > t.pass.hi);
    assert.deepEqual(t.proposals, []);
  });
  void it("calibration of Actionable: realized ÷ predicted, by hand", () => {
    const t = trackRecord([
      { call: "Actionable", predicted: 0.04, realized: 0.06 },
      { call: "Actionable", predicted: 0.04, realized: -0.02 },
      { call: "Actionable", predicted: 0.02, realized: 0.01 },
    ]);
    // (0.06 − 0.02 + 0.01) ÷ (0.04 + 0.04 + 0.02) = 0.5
    assert.deepEqual([t.calibration.n, t.calibration.realizedOverPredicted], [3, 0.5]);
    assert.ok(t.calibration.ci !== null);
  });
  void it("Wait: the result at the trigger less the result at the original time; Investigate: what it resolved to", () => {
    const t = trackRecord([
      { call: "Wait", predicted: 0.03, realized: -0.5, realizedAtTrigger: 0.1 },
      { call: "Wait", predicted: 0.03, realized: 0.2, realizedAtTrigger: 0.3 },
      { call: "Investigate", predicted: 0.03, realized: null, resolvedTo: "Actionable" },
      { call: "Investigate", predicted: 0.03, realized: null, resolvedTo: "Pass" },
      { call: "Investigate", predicted: 0.03, realized: null, resolvedTo: "Pass" },
      { call: "Investigate", predicted: 0.03, realized: null, resolvedTo: null },
    ]);
    // gains 0.6 and 0.1 → mean 0.35
    assert.deepEqual([t.waitGain.n, t.waitGain.mean], [2, 0.35]);
    assert.deepEqual(t.investigate, { n: 4, resolvedToActionable: 0.25, resolvedToPass: 0.5 });
  });
  void it("a call type that does no better than its alternative is reported, with a proposal for the owner", () => {
    const flat = trackRecord([...many(60, "Actionable", 0), ...many(60, "Pass", 0)]);
    assert.equal(flat.proposals.length, 1);
    assert.match(
      flat.proposals[0] ?? "",
      /^Actionable calls did no better than Pass calls .* Proposed for the owner's approval; nothing is changed automatically\.$/,
    );
    const noGain = trackRecord(many(40, "Wait", 0, { realizedAtTrigger: -0.3 }));
    assert.match(noGain.proposals[0] ?? "", /^Waiting did not improve results/);
  });
  void it("seeded: the same calls give the same intervals", () => {
    const calls = [...many(40, "Actionable", 0.02), ...many(40, "Pass", -0.01)];
    assert.deepEqual(trackRecord(calls), trackRecord(calls));
  });
});

void describe("scoring the recorded calls and rendering the report (Task 020)", () => {
  const row = (id: number, call: CallRow["call"], over: Partial<CallRow> = {}): CallRow => ({
    id,
    contractId: "c1",
    side: "yes",
    kind: "call",
    call,
    previousId: null,
    predicted: 0.03,
    price: 0.6,
    ...over,
  });
  void it("the call standing at kickoff is scored at its own price; an unsettled contract has no result", () => {
    const rows = [
      row(1, "Actionable", { price: 0.55 }),
      row(2, "Pass", { price: 0.6 }),
      row(3, "Pass", { contractId: "c2", price: 0.4 }),
      row(4, "Actionable", { contractId: "c3", side: "no", price: 0.3 }),
    ];
    // c1 paid 1: the standing Pass at 0.6 → 0.4. c2 unsettled. c3 YES paid 1, so NO paid 0 → −0.3.
    const paid = new Map([
      ["c1", 1],
      ["c3", 1],
    ]);
    assert.deepEqual(scoreRecorded(rows, paid), [
      { call: "Pass", predicted: 0.03, realized: 0.4 },
      { call: "Pass", predicted: 0.03, realized: null },
      { call: "Actionable", predicted: 0.03, realized: -0.3 },
    ]);
  });
  void it("a wait is scored at its own price and at its trigger's; an expired wait has no trigger result; an investigate carries what followed", () => {
    const rows = [
      row(1, "Wait", { price: 0.7 }),
      row(2, "Actionable", { kind: "reassessment", previousId: 1, price: 0.62 }),
      row(3, "Wait", { contractId: "c2", price: 0.5 }),
      row(4, "Wait", { contractId: "c2", kind: "expiry", previousId: 3, price: 0.5 }),
      row(5, "Investigate", { contractId: "c3", price: 0.45 }),
      row(6, "Pass", { contractId: "c3", price: 0.5 }),
    ];
    const paid = new Map([
      ["c1", 1],
      ["c2", 0],
      ["c3", 0],
    ]);
    assert.deepEqual(scoreRecorded(rows, paid), [
      { call: "Actionable", predicted: 0.03, realized: 0.38 },
      {
        call: "Wait",
        predicted: 0.03,
        realized: 0.3,
        realizedAtTrigger: 0.38,
        resolvedTo: "Actionable",
      },
      { call: "Wait", predicted: 0.03, realized: -0.5, realizedAtTrigger: null, resolvedTo: null },
      { call: "Pass", predicted: 0.03, realized: -0.5 },
      { call: "Investigate", predicted: 0.03, realized: -0.45, resolvedTo: "Pass" },
    ]);
  });
  void it("the report shows a slate with nothing actionable plainly, and never tells the reader to trade", () => {
    const a = assess(
      facts({ signal: { approved: false, source: "the market consensus", evidence: false } }),
      rules(),
    );
    const md = renderReport({
      at: a.asOf,
      slate: {
        asOf: a.asOf,
        all: [{ assessment: a, facts: facts() }],
        actionable: [],
        wait: [],
        investigate: [],
        pass: [a],
        note: "No actionable opportunity on this slate. That is a normal result.",
        venues: "one venue priced",
      },
      recordedThisRun: null,
      recorded: trackRecord([]),
      replay: trackRecord([]),
    });
    assert.match(md, /1 opportunities assessed .* 0 actionable, 0 wait, 0 investigate, 1 pass\./);
    assert.match(md, /No actionable opportunity on this slate\. That is a normal result\./);
    assert.match(md, /\| no approved signal: the probability is the market consensus \| 1 \|/);
    assert.match(md, /No call recorded or replayed yet\./);
    assert.doesNotMatch(md, /\b(buy|sell|you should|we recommend|place (an|the) order now)\b/i);
  });
});

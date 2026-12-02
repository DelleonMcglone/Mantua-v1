import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCalibrationReport } from "../../routes/calibration.ts";
import { rec } from "./fixture.ts";
import { minDetectableBrierDiff, table } from "./scorecard-format.ts";
import {
  limitations,
  renderScorecard,
  SCORECARD_VERSION,
  type ScorecardInput,
} from "./scorecard.ts";

const kick = new Date("2026-11-01T18:00:00Z");
const records = [
  rec({
    id: "a",
    agentBps: 6200,
    referenceBookBps: 6500,
    closingBps: 6600,
    outcome: 1,
    eventStartsAt: kick,
  }),
  rec({
    id: "b",
    agentBps: 4500,
    referenceBookBps: 4000,
    closingBps: 3800,
    outcome: 0,
    eventStartsAt: kick,
  }),
  rec({
    id: "c",
    agentBps: 5500,
    referenceBookBps: 5000,
    referencePoolBps: 5200,
    liquidityUsdc: 900,
    closingBps: 5600,
    outcome: 1,
    eventStartsAt: kick,
  }),
  rec({ id: "d", outcome: null, eventStartsAt: new Date("2026-11-08T18:00:00Z") }),
  rec({
    id: "s1",
    providerEventId: "a",
    source: "shadow_elo",
    modelVersion: "elo-shadow-test",
    checkpoint: "t1",
    agentBps: 6400,
    referenceBookBps: 6500,
    closingBps: 6600,
    outcome: 1,
    eventStartsAt: kick,
    createdAt: new Date("2026-11-01T17:30:00Z"),
  }),
  rec({
    id: "s2",
    providerEventId: "b",
    source: "shadow_elo",
    modelVersion: "elo-shadow-test",
    checkpoint: "t1",
    agentBps: 4200,
    referenceBookBps: 4000,
    closingBps: 3800,
    outcome: 0,
    eventStartsAt: kick,
    createdAt: new Date("2026-11-01T17:30:00Z"),
  }),
];
const report = buildCalibrationReport(
  records,
  Date.parse("2026-11-04T12:00:00Z"),
) as ScorecardInput;
const opts = { source: "fixture", renderedAt: new Date("2026-11-04T12:34:56Z") };

void describe("scorecard (Task 090, roadmap P0.4)", () => {
  void it("renders every section with provenance, versions and the input hash", () => {
    const md = renderScorecard(report, opts);
    for (const h of [
      "# Mantua forecast scorecard — 2026-11-04",
      "| Scorecard renderer | " + SCORECARD_VERSION,
      "| Input SHA-256 | ",
      "| Shadow model versions | elo-shadow-test",
      "## 1. Sample",
      "## 2. Forecast quality — legacy independent model",
      "## 3. Matched games — independent model vs sportsbook line",
      "## 4. Shadow models vs legacy",
      "### elo-shadow-test",
      "## 5. Market movement and closing-line value — evidence, not profit",
      "## 6. Hypothetical trade simulation — never executed",
      "## 7. Human-in-the-loop and autonomy readiness",
      "## 8. Limitations",
      "| Scoreable (settled, pregame, not voided) | 3 |",
      "| Pending (not yet settled) | 1 |",
      "| Rows / settled / paired | 2 / 2 / 2 |",
    ]) {
      assert.ok(md.includes(h), `missing: ${h}`);
    }
  });

  void it("is deterministic for the same input and changes its hash when the input changes", () => {
    const a = renderScorecard(report, opts);
    const b = renderScorecard(report, opts);
    assert.equal(a, b);
    const other = buildCalibrationReport(
      records.slice(0, 3),
      Date.parse("2026-11-04T12:00:00Z"),
    ) as ScorecardInput;
    const c = renderScorecard(other, opts);
    const hash = (s: string) => /\| Input SHA-256 \| ([0-9a-f]{64}) \|/.exec(s)?.[1];
    assert.ok(hash(a));
    assert.notEqual(hash(a), hash(c));
  });

  void it("limitations are generated from the counts: sample size, detectable difference, alignment and closing-line provenance", () => {
    const ls = limitations(report);
    assert.ok(ls.some((l) => l.startsWith("Legacy sample: 3 scoreable views")));
    const mdd = minDetectableBrierDiff(2);
    assert.ok(
      mdd !== null && ls.some((l) => l.includes("2 paired games") && l.includes(mdd.toFixed(4))),
    );
    // The fixture report carries Task 088's alignment fields; the legacy rows
    // use the fixture's default timestamp, eight days before the shadow rows,
    // so neither pair is aligned and the report says so.
    assert.ok(!ls.some((l) => l.includes("no time-alignment data")));
    assert.ok(ls.some((l) => l.includes("only 0 of 2 pairs sit inside the alignment window")));
    assert.ok(ls.some((l) => l.includes("0 post-kickoff captures were replaced")));
    const { closingCapturedAfterKickoff: _k, ...totalsPre089 } = report.totals;
    assert.ok(
      limitations({ ...report, totals: totalsPre089 }).some((l) => l.includes("predates Task 089")),
    );
    // A report rendered before Task 088 has no alignment fields: say so.
    const pre088: ScorecardInput = {
      ...report,
      shadow: report.shadow.map(
        ({
          alignmentVersion: _a,
          alignment: _b,
          pairedAligned: _c,
          promotionAligned: _d,
          ...rest
        }) => rest,
      ),
    };
    assert.ok(limitations(pre088).some((l) => l.includes("no time-alignment data (pre-Task 088)")));
    assert.ok(
      renderScorecard(pre088, opts).includes("| Alignment windows version | not in report |"),
    );
    // With the later fields present the wording changes.
    const later: ScorecardInput = {
      ...report,
      totals: { ...report.totals, closingCapturedAfterKickoff: 4 },
      shadow: report.shadow.map((s) => ({
        ...s,
        alignmentVersion: "2026-11-04.1",
        pairedAligned: 1,
        alignment: [],
        promotionAligned: s.promotion,
      })),
    };
    const ls2 = limitations(later);
    assert.ok(ls2.some((l) => l.includes("4 post-kickoff captures were replaced")));
    assert.ok(ls2.some((l) => l.includes("only 1 of 2 pairs sit inside the alignment window")));
    const md = renderScorecard(later, opts);
    assert.ok(md.includes("aligned pairs only (equal information)"));
    assert.ok(md.includes("| Alignment windows version | 2026-11-04.1 |"));
  });

  void it("renders an empty shadow section and empty tables without throwing", () => {
    const none = buildCalibrationReport([rec({ id: "x", outcome: null })], 0) as ScorecardInput;
    const md = renderScorecard(none, opts);
    assert.ok(md.includes("_No shadow rows on the ledger yet._"));
    assert.equal(table(["a"], []), "_none_\n");
  });

  void it("escapes pipe characters inside cells so a |p − 50%| label keeps its column", () => {
    const md = table(["k", "v"], [["Mean |p − 50%|", "9.5 pts"]]);
    assert.ok(md.includes("| Mean \\|p − 50%\\| | 9.5 pts |"));
    const full = renderScorecard(report, opts);
    assert.ok(full.includes("| Mean \\|p − 50%\\| — model |"));
  });

  void it("minimum detectable paired Brier difference follows 1.96·SD/√n", () => {
    assert.equal(minDetectableBrierDiff(1), null);
    const at120 = minDetectableBrierDiff(120);
    assert.ok(at120 !== null && Math.abs(at120 - 0.01664) < 1e-4);
  });
});

void describe("scorecard — forecast coverage (Task 104)", () => {
  void it("renders the coverage table and the limitation names the denominator", () => {
    const withCoverage = buildCalibrationReport(records, Date.parse("2026-11-04T12:00:00Z"), [
      { providerEventId: "a", startsAt: kick },
      { providerEventId: "b", startsAt: kick },
      { providerEventId: "c", startsAt: kick },
      { providerEventId: "z", startsAt: kick },
    ]) as ScorecardInput;
    const md = renderScorecard(withCoverage, opts);
    assert.ok(md.includes("**Forecast coverage (version"));
    assert.ok(md.includes("| a legacy pregame view | 3 (75.0%) |"));
    assert.ok(md.includes("Total resolved games: 4."));
    assert.ok(limitations(withCoverage).some((l) => l.startsWith("Forecast coverage: 3 of 4")));
  });

  void it("an older report without coverage keeps the predates-Task-104 limitation", () => {
    assert.ok(limitations(report).some((l) => l.includes("predates Task 104")));
    assert.ok(!renderScorecard(report, opts).includes("Forecast coverage (version"));
  });
});

void describe("scorecard — promotion looks (Task 106)", () => {
  void it("names the look and whether promotion is proposed", () => {
    const md = renderScorecard(report, opts);
    assert.ok(
      md.includes("look: collecting (n ≥ 0, below the first look); promotion proposed: no"),
    );
  });

  void it("a report rendered before Task 106 prints no look line", () => {
    const older = {
      ...report,
      shadow: report.shadow.map((s) => {
        const { look: _l, promotable: _p, ...promotion } = s.promotion;
        return { ...s, promotion, promotionAligned: promotion };
      }),
    } as ScorecardInput;
    const md = renderScorecard(older, opts);
    assert.ok(!md.includes("look:"));
    assert.ok(md.includes("every pair (best available)**: all met: no\n"));
  });
});

void describe("scorecard — confidence section (Task 108)", () => {
  void it("renders the section and its limitation when the report carries the measure", () => {
    const md = renderScorecard(report, opts);
    assert.ok(md.includes("## 3b. Confidence — does the model sit too close to 50%?"));
    assert.ok(md.includes("Temperature grid"));
    assert.ok(limitations(report).some((l) => l.startsWith("Confidence (section 3b) is read on")));
  });

  void it("an older report without the measure renders no section", () => {
    const { confidence: _c, ...older } = report;
    const md = renderScorecard(older, opts);
    assert.ok(!md.includes("3b. Confidence"));
    assert.ok(!limitations(older).some((l) => l.startsWith("Confidence (section 3b)")));
  });
});

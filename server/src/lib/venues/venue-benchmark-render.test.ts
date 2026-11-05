import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { renderVenueBenchmark } from "./venue-benchmark-render.ts";
import { DISCLOSURE, type VenueBenchmark } from "./venue-benchmark.ts";

const report: VenueBenchmark = {
  venue: "polymarket",
  generatedAt: "2026-11-05T03:00:00.000Z",
  termsEffectiveDate: "2026-08-11",
  coverage: { rows: 3, games: 2, quarantinedRows: 1, byLabel: { t24: 2, t1: 1 } },
  checkpoints: [
    {
      checkpoint: "t24",
      venueGames: 2,
      settled: 2,
      comparisons: [
        {
          subject: "legacy",
          n: 2,
          subjectBrier: 0.21,
          subjectLogLoss: 0.6,
          brierDiffVsVenue: -0.0123,
          brierDiffCi95: [-0.05, 0.02],
          meanAbsGapBps: 850,
          sameFavourite: 0.5,
        },
      ],
    },
    { checkpoint: "t1", venueGames: 0, settled: 0, comparisons: [] },
  ],
  disclosure: DISCLOSURE,
};

void describe("renderVenueBenchmark (Task 101)", () => {
  void it("renders coverage, one table per checkpoint and the disclosure, with no venue price", () => {
    const md = renderVenueBenchmark(report);
    assert.match(md, /^# Venue benchmark — polymarket \(internal\)/);
    assert.match(md, /Venue rows: 3 across 2 games \(quarantined: 1\)/);
    assert.match(md, /By checkpoint: t24 2, t1 1\./);
    assert.match(md, /## Checkpoint t24/);
    assert.match(
      md,
      /\| Legacy model \(latest pregame view\) \| 2 \| 0\.2100 \| 0\.6000 \| -0\.0123 \| \[-0\.0500, 0\.0200\] \| 8\.5 pts \| 50% \|/,
    );
    assert.match(md, /## Checkpoint t1/);
    assert.ok(md.includes(DISCLOSURE));
    assert.ok(md.endsWith("\n"));
  });
});

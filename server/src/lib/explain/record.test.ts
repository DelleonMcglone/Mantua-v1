/**
 * Task 009 — the track record of disagreement types: out-of-sample rows
 * only (in-sample and vault refused), loss difference and closing line
 * value per cell with intervals, small cells marked, and timing's default.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recordFor, trackRecord } from "./track-record.ts";

const row = (i: number, over: Record<string, unknown> = {}) => ({
  season: 2023,
  trainedThrough: 2022,
  decision: "kickoff − 1 h",
  category: "structural" as const,
  dominant: "team strength",
  model: "elo",
  lossDiff: i % 2 ? 0.05 : 0.01,
  clv: i % 3 ? -0.02 : null,
  ...over,
});
const opts = { seed: 1, resamples: 300, minGames: 30 };

describe("trackRecord", () => {
  it("summarises each cell with a mean, an interval and its count", () => {
    const cells = trackRecord(
      Array.from({ length: 40 }, (_, i) => row(i)),
      opts,
    );
    const c = recordFor(cells, "kickoff − 1 h", "structural", "team strength");
    assert.ok(c && c.n === 40 && c.lossDiff && c.lossDiff.lo > 0);
    assert.equal(c.judgement, "model lost to the market");
    assert.ok(c.clv && c.clvN > 0);
  });

  it("marks cells under the minimum as too few to judge", () => {
    const cells = trackRecord(
      Array.from({ length: 5 }, (_, i) => row(i)),
      opts,
    );
    assert.equal(
      recordFor(cells, "kickoff − 1 h", "structural", "team strength")?.judgement,
      "too few to judge",
    );
  });

  it("refuses in-sample and vault rows", () => {
    assert.throws(() => trackRecord([row(0, { trainedThrough: 2023 })], opts), /in-sample/);
    assert.throws(
      () => trackRecord([row(0, { season: 2008, trainedThrough: 2005 })], opts),
      /vault/,
    );
  });

  it("information timing defaults to 'market likely better informed' unless the record shows the model ahead", () => {
    const t = (i: number) =>
      row(i, { category: "information timing", lossDiff: i % 2 ? 0.02 : -0.03 });
    const c = recordFor(
      trackRecord(
        Array.from({ length: 60 }, (_, i) => t(i)),
        opts,
      ),
      "kickoff − 1 h",
      "information timing",
      "team strength",
    );
    assert.equal(c?.judgement, "market likely better informed");
  });
});

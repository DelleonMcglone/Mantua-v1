/**
 * Task 011 — the report changes made for the independent review: the
 * can't-tell section's segment threshold (30 games, plan §7) and time
 * estimates, identical vault results named, the Task 005 development
 * leads shown under "beats the market", and the economic and playoff views.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cantTellSection } from "./report-cant-tell.ts";
import { devLeads, type DevModels } from "./report-dev.ts";
import { extraSection } from "./report-extra.ts";
import { distinctResults, twinOf } from "./report-rows.ts";
import { unsourced } from "./sourced.ts";
import { EXCL, RUN } from "./report-fixtures.ts";

const iv = (mean: number, lo: number, hi: number) => ({ mean, lo, hi });

describe("cantTellSection", () => {
  const md = cantTellSection(RUN, {
    runId: "p",
    path: "benchmarks/p/run.json",
    needed: [{ label: "outcome", n: 1385, about: "5 seasons" }],
  });
  it("counts untested cells under the plan's 30-game threshold, with time estimates", () => {
    assert.match(md, /too few games \(under 30, not tested\)/);
    assert.match(md, /1,385 \| 5 seasons/);
    assert.deepEqual(unsourced(md), []);
  });
});

describe("twinOf", () => {
  it("names an earlier line with identical vault results", () => {
    const run = { ...RUN, lines: [RUN.lines[0], { ...RUN.lines[0], model: "injury" }] };
    assert.equal(twinOf(run, 1), "elo (kickoff − 24 h)");
    assert.equal(twinOf(run, 0), "—");
    assert.equal(distinctResults(run), 1);
  });
});

describe("devLeads", () => {
  const dev: DevModels = {
    runId: "models",
    path: "benchmarks/models/run.json",
    modes: [
      {
        mode: "inactives",
        results: [
          {
            name: "efficiency",
            info: {
              n: 1420,
              coefficient: iv(-0.1, -0.3, 0.1),
              deltaLogLoss: iv(0, -0.001, 0.001),
              verdict: "no measurable value",
            },
            infoConsensus2025: {
              n: 284,
              coefficient: iv(-0.1, -0.3, 0.1),
              deltaLogLoss: iv(-0.0027, -0.0047, -0.0006),
              verdict: "adds information",
            },
          },
        ],
      },
    ],
  };
  it("lists every development test read as adding information, sourced", () => {
    const md = devLeads(dev, EXCL);
    assert.match(md, /1 of 2 tests/);
    assert.match(md, /\| efficiency \| kickoff − 1 h \| decision-time consensus, 2025 \|/);
    assert.match(md, /modes\[0\]\.results\[0\]\.infoConsensus2025/);
    assert.deepEqual(unsourced(md), []);
  });
});

describe("extraSection", () => {
  it("shows the economic check and playoff games with sources", () => {
    const md = extraSection(
      {
        runId: "v",
        path: "benchmarks/v/run.json",
        lines: [
          {
            model: "elo",
            mode: "kickoff − 24 h",
            playoffs: { n: 42, paired: { logLoss: { mean: -0.004, ci: [-0.08, 0.07] } } },
          },
        ],
        economic: [
          {
            model: "elo",
            fee: 0.02,
            r: { games: 890, bets: 700, roi: 0.03, roiCi: [-0.1, 0.15], hitRate: 0.35 },
          },
        ],
      },
      EXCL,
    );
    assert.match(md, /\| elo \| 2% \| 890 \| 700 \|/);
    assert.match(md, /\| elo \| kickoff − 24 h \| 42 \|/);
    assert.deepEqual(unsourced(md), []);
  });
});

/**
 * Task 011 — the Stage 1 evidence report generator: every number carries
 * its source run, the "market more reliable" section lists every line
 * and every such segment cell, a look-ahead-excluded line shows direction
 * only (no magnitude), and nothing unflattering is dropped.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { exclusionsFrom } from "./exclusions.ts";
import { EXCL, RUN } from "./report-fixtures.ts";
import { unsourced } from "./sourced.ts";
import { beatsSection, marketSection } from "./report-evidence.ts";

describe("unsourced", () => {
  it("flags a table row or a sentence with a decimal number and no source link", () => {
    const md = [
      "| a | b | source |",
      "| --- | --- | --- |",
      "| x | 0.12 | [r](benchmarks/r/run.json) |",
      "| y | 0.13 | none |",
      "The gap is 0.05 per game.",
      "The gap is 0.05 per game ([r](benchmarks/r/run.json)).",
      "Tasks 001–010 were audited.",
    ].join("\n");
    assert.deepEqual(unsourced(md), ["| y | 0.13 | none |", "The gap is 0.05 per game."]);
  });
});

describe("exclusionsFrom", () => {
  it("excludes every (model, decision) whose forecast changed under truncation", () => {
    const pairs = [
      {
        gameId: "g1",
        decision: "inactives",
        failed: ["qb", "injury"],
        restoredBy: { snaps: ["injury"], starters: ["qb"] },
      },
      {
        gameId: "g2",
        decision: "inactives",
        failed: ["injury"],
        restoredBy: { snaps: ["injury"], starters: [] },
      },
      { gameId: "g3", decision: "report", failed: [], restoredBy: {} },
    ];
    assert.deepEqual(exclusionsFrom(pairs), [
      {
        model: "injury",
        mode: "kickoff − 1 h",
        reason: "look-ahead: the game's own snap counts (2 of 2 pairs at kickoff − 1 h: g1, g2)",
      },
      {
        model: "qb",
        mode: "kickoff − 1 h",
        reason:
          "look-ahead: recorded starters, a proxy for the announced starter (1 of 2 pairs at kickoff − 1 h: g1)",
      },
    ]);
  });
});

describe("marketSection", () => {
  const md = marketSection(RUN, EXCL);
  it("lists every line with a source and no unsourced number", () => {
    assert.match(md, /\| elo \|/);
    assert.match(md, /\| qb \|/);
    assert.deepEqual(unsourced(md), []);
  });
  it("shows an excluded line's direction only, never its magnitude", () => {
    const qbRow = md.split("\n").find((l) => l.startsWith("| qb |")) ?? "";
    assert.match(qbRow, /excluded/);
    assert.doesNotMatch(qbRow, /0\.0123/);
  });
  it("lists every 'market more reliable' segment cell", () => {
    assert.match(md, /50–60/);
    assert.match(md, /60–70/);
  });
});

describe("beatsSection", () => {
  it("says so plainly when nothing beats the market, with the counts", () => {
    const md = beatsSection(RUN, [], { runId: "e", path: "benchmarks/e/run.json" });
    assert.match(md, /0 of 2 lines/);
    assert.match(md, /0 of 4 segment cells/);
    assert.deepEqual(unsourced(md), []);
  });
  it("lists a disagreement cell where the model beat the market", () => {
    const won = {
      decision: "kickoff − 24 h forecast at kickoff − 1 h",
      category: "input difference",
      dominant: "residual",
      n: 59,
      lossDiff: { mean: -0.04, lo: -0.079, hi: -0.008 },
      clvN: 59,
      clv: { mean: -0.0085, lo: -0.0155, hi: -0.0021 },
      judgement: "model beat the market",
    };
    const md = beatsSection(RUN, [won], { runId: "e", path: "benchmarks/e/run.json" });
    assert.match(md, /residual/);
    assert.match(md, /−0\.0400|-0\.0400/);
    assert.deepEqual(unsourced(md), []);
  });
});

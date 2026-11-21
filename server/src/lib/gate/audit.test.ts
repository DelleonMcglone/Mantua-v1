/**
 * Task 011 — the gate's pure audit checks on known answers: an
 * independent Benjamini–Hochberg recomputation, the registry scan for
 * vault seasons outside the vault run, plans committed before their runs,
 * the vault access log, and run reproduction compared number by number.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { benjaminiHochberg } from "./bh-check.ts";
import { compareRuns } from "./compare-runs.ts";
import { preregistered } from "./prereg.ts";
import { vaultSeasonUses } from "./registry-scan.ts";
import { checkVaultLog } from "./vault-log.ts";

describe("benjaminiHochberg", () => {
  it("matches a worked example (monotone step-up, capped at 1)", () => {
    const q = benjaminiHochberg([0.01, 0.04, 0.03, 0.2]);
    assert.deepEqual(
      q.map((x) => Number(x.toFixed(6))),
      [0.04, 0.053333, 0.053333, 0.2],
    );
  });
});

describe("vaultSeasonUses", () => {
  it("flags a vault season in any training, tuning or calibration list, and allows the vault run's test seasons", () => {
    const runs = [
      {
        runId: "vault-007",
        config: { vault: { tests: [2006, 2007], plan: { fixed: [2001, 2005] } } },
      },
      { runId: "bad", config: { dev: { trainSeasons: [2008, 2016] } } },
      { runId: "ok", config: { seasons: [2021, 2025] } },
    ];
    const hits = vaultSeasonUses(runs, ["vault-007"]);
    assert.deepEqual(
      hits.map((h) => `${h.runId}:${h.path}`),
      ["bad:config.dev.trainSeasons"],
    );
  });
});

describe("preregistered", () => {
  it("passes when the plan was committed before every run it governs", () => {
    const r = preregistered({ name: "p", commitMs: 100 }, [
      { runId: "a", createdMs: 200 },
      { runId: "b", createdMs: 50 },
    ]);
    assert.equal(r.pass, false);
    assert.deepEqual(r.late, ["b"]);
  });
});

describe("checkVaultLog", () => {
  const e = (event: string, purpose = "evaluation") => ({
    at: "t",
    event,
    planId: "evaluation-plan-007",
    purpose,
  });
  it("accepts one evaluation and logged reproductions; refuses a second evaluation or an unclosed opening", () => {
    assert.equal(checkVaultLog([e("opened"), e("completed")]).pass, true);
    assert.equal(
      checkVaultLog([
        e("opened"),
        e("completed"),
        e("opened", "reproduction"),
        e("completed", "reproduction"),
      ]).pass,
      true,
    );
    assert.equal(
      checkVaultLog([e("opened"), e("completed"), e("opened"), e("completed")]).pass,
      false,
    );
    assert.equal(checkVaultLog([e("opened")]).pass, false);
  });
});

describe("compareRuns", () => {
  it("equal within tolerance except ignored keys; reports the first differences by path", () => {
    const a = { createdAt: "x", lines: [{ p: 0.1, q: [1, 2] }] };
    assert.deepEqual(
      compareRuns(a, { createdAt: "y", lines: [{ p: 0.1 + 1e-15, q: [1, 2] }] }, ["createdAt"]),
      [],
    );
    assert.deepEqual(compareRuns(a, { createdAt: "x", lines: [{ p: 0.2, q: [1, 2] }] }, []), [
      "lines.0.p: 0.1 vs 0.2",
    ]);
  });
});

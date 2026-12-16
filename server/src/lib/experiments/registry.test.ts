/**
 * Track B1 + B2 + B6 — the committed registries follow their rules, every
 * benchmark run is registered, and the ladder authorizes nothing.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";

import {
  holdoutsSchema,
  maxEvidenceLevel,
  registryProblems,
  registrySchema,
  type Experiment,
} from "./registry.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const LIB = resolve(import.meta.dirname, "..");
const read = (p: string): unknown => JSON.parse(readFileSync(resolve(ROOT, p), "utf8"));

const registry = registrySchema.parse(read("docs/experiments/registry.json"));
const holdouts = holdoutsSchema.parse(read("docs/experiments/holdouts.json"));

void describe("experiment registry (Track B1)", () => {
  void it("follows every rule", () => {
    assert.deepEqual(registryProblems(registry.experiments, holdouts.holdouts), []);
  });

  void it("points only at files that exist", () => {
    for (const e of registry.experiments) {
      for (const a of [...e.artifacts, ...(e.preregistration ? [e.preregistration] : [])]) {
        assert.ok(existsSync(resolve(ROOT, a)), `${e.id}: ${a} does not exist`);
      }
    }
    for (const h of holdouts.holdouts) {
      if (h.accessLog) assert.ok(existsSync(resolve(ROOT, h.accessLog)), h.accessLog);
    }
  });

  void it("registers every committed benchmark run", () => {
    const registered = new Set(registry.experiments.flatMap((e) => e.artifacts));
    const runs = readdirSync(resolve(ROOT, "docs/benchmarks"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => `docs/benchmarks/${d.name}`);
    const missing = runs.filter((r) => !registered.has(r));
    assert.deepEqual(missing, [], "add an entry to docs/experiments/registry.json for each run");
  });

  void it("lists the stopped and the empty runs too", () => {
    const statuses = new Set(registry.experiments.map((e) => e.status));
    assert.ok(statuses.has("stopped") && statuses.has("no data"));
  });
});

void describe("evidence ladder (Track B2)", () => {
  const base: Experiment = {
    id: "EXP-900",
    title: "t",
    task: null,
    date: "2026-12-16",
    question: "q",
    family: { correction: "none", role: "confirmatory" },
    preregistration: null,
    artifacts: ["x"],
    seed: null,
    holdouts: [],
    outOfSample: false,
    marketBenchmark: false,
    prospective: false,
    evidence: null,
    status: "completed",
    supersededBy: null,
    result: "r",
    decisions: [],
  };

  void it("climbs only as each requirement is met", () => {
    assert.equal(maxEvidenceLevel({ ...base, status: "running" }), 1);
    assert.equal(maxEvidenceLevel(base), 2);
    const corrected = {
      ...base,
      family: { correction: "holm" as const, role: "confirmatory" as const },
    };
    assert.equal(maxEvidenceLevel(corrected), 3);
    const oos = {
      ...corrected,
      holdouts: ["h"],
      outOfSample: true,
      marketBenchmark: true,
      preregistration: "p",
    };
    assert.equal(maxEvidenceLevel(oos), 4);
    assert.equal(maxEvidenceLevel({ ...oos, prospective: true }), 5);
    assert.equal(
      maxEvidenceLevel({ ...oos, family: { correction: "holm", role: "descriptive" } }),
      2,
    );
  });

  void it("refuses an entry that claims more than its fields support", () => {
    const over = { ...base, evidence: { type: "predictive" as const, level: 3, basis: "b" } };
    assert.match(registryProblems([over], []).join(), /claims evidence level 3/);
  });

  void it("refuses a second confirming use of a holdout", () => {
    const strong = {
      ...base,
      family: { correction: "bh" as const, role: "confirmatory" as const },
      preregistration: "p",
      holdouts: ["h"],
      outOfSample: true,
      marketBenchmark: true,
      evidence: { type: "predictive" as const, level: 4, basis: "b" },
    };
    const problems = registryProblems(
      [strong, { ...strong, id: "EXP-901" }],
      [
        {
          id: "h",
          what: "w",
          status: "spent",
          accessLog: null,
          uses: ["EXP-900", "EXP-901"],
          detail: "d",
        },
      ],
    );
    assert.match(problems.join(), /confirmed more than once/);
  });

  void it("authorizes nothing: no lifecycle or gate module imports the registry", () => {
    const SPEC = /(?:import|export)\s[^"';]*?from\s+["'](\.{1,2}\/[^"']+\.ts)["']/g;
    const target = resolve(LIB, "experiments/registry.ts");
    const importers: string[] = [];
    for (const dir of ["lifecycle", "gate", "gate2", "ev", "sizing", "trade-quality"]) {
      for (const f of readdirSync(resolve(LIB, dir))) {
        if (!f.endsWith(".ts") || f.endsWith(".test.ts")) continue;
        const file = resolve(LIB, dir, f);
        for (const m of readFileSync(file, "utf8").matchAll(SPEC)) {
          if (resolve(dirname(file), m[1]) === target) importers.push(`${dir}/${f}`);
        }
      }
    }
    assert.deepEqual(importers, []);
  });
});

/**
 * Track B1 + B2 + B6 — the committed registries follow their rules, every
 * benchmark run is registered, and the ladder authorizes nothing.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";

import { reconcile } from "./reconcile.ts";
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
    const target = resolve(LIB, "experiments");
    const importers: string[] = [];
    for (const dir of ["lifecycle", "gate", "gate2", "ev", "sizing", "trade-quality"]) {
      for (const f of readdirSync(resolve(LIB, dir))) {
        if (!f.endsWith(".ts") || f.endsWith(".test.ts")) continue;
        const file = resolve(LIB, dir, f);
        for (const m of readFileSync(file, "utf8").matchAll(SPEC)) {
          if (dirname(resolve(dirname(file), m[1])) === target) importers.push(`${dir}/${f}`);
        }
      }
    }
    assert.deepEqual(importers, []);
  });
});

void describe("research reconciliation", () => {
  const entries = registry.experiments;
  const sets = holdouts.holdouts;
  void it("classifies all historical purposes without raising evidence levels", () => {
    const report = reconcile(entries, sets);
    assert.deepEqual(report.problems, []);
    const historical = report.rows.slice(0, 41);
    assert.equal(historical.length, 41);
    assert.deepEqual(
      historical.filter((r) => r.track === "execution").map((r) => [r.id, r.level]),
      [
        ["EXP-019", null],
        ["EXP-020", null],
      ],
    );
    assert.deepEqual(
      historical.filter((r) => r.track === "economic").map((r) => r.level),
      [null, null, null, 1, 1],
    );
    assert.match(
      historical.find((r) => r.id === "EXP-012")?.result ?? "",
      /no forecaster adds information/,
    );
    assert.equal(historical.find((r) => r.id === "EXP-025")?.status, "stopped");
  });
  void it("rejects rewritten verdicts and supports append-only additions", () => {
    const base = entries.find((e) => e.id === "EXP-012");
    assert.ok(base);
    assert.match(
      reconcile(
        entries.map((e) => (e === base ? { ...base, result: "positive" } : e)),
        sets,
      ).problems.join(),
      /Historical registry/,
    );
    const next = { ...base, id: "EXP-999", holdouts: [], status: "draft" as const, evidence: null };
    assert.match(reconcile([...entries, next], sets).problems.join(), /unclassified/);
    assert.deepEqual(
      reconcile(
        [...entries, { ...next, evidence: { type: "execution", level: 1, basis: "planned" } }],
        sets,
      ).problems,
      [],
    );
  });
  void it("detects erased consumption, duplicate ids, duplicate uses and empty spent sets", () => {
    const vault = sets.find((h) => h.id === "vault-2006-2009");
    assert.ok(vault);
    const changed = sets.map((h) =>
      h === vault ? { ...h, status: "sealed" as const, uses: [] } : h,
    );
    assert.match(reconcile(entries, changed).problems.join(), /historical consumption lost/);
    assert.match(registryProblems(entries, [...sets, vault]).join(), /duplicate holdout id/);
    assert.match(
      registryProblems(entries, [{ ...vault, uses: [...vault.uses, ...vault.uses] }]).join(),
      /duplicate use/,
    );
    assert.match(registryProblems(entries, [{ ...vault, uses: [] }]).join(), /spent without/);
  });
  void it("accounts for every study result and artifact directory in docs/experiments", () => {
    const { rows } = reconcile(entries, sets);
    const files = readdirSync(resolve(ROOT, "docs/experiments"), {
      recursive: true,
      encoding: "utf8",
    });
    for (const file of files) {
      const match = /^exp-(\d+)-(?:.+-results\.md|artifacts\/.+)$/.exec(file);
      if (!match) continue;
      const owner = rows.find((row) => row.id === "EXP-" + match[1]);
      assert.ok(owner?.artifacts.includes("docs/experiments/" + file), file);
    }
    for (const row of rows)
      for (const file of row.artifacts) assert.ok(existsSync(resolve(ROOT, file)), file);
  });
});

void it("a low-level first read still spends the holdout", () => {
  const first = registry.experiments.find((e) => e.id === "EXP-003");
  const later = registry.experiments.find((e) => e.id === "EXP-012");
  const h = holdouts.holdouts.find((row) => row.id === "nfl-2025-confirmation");
  assert.ok(first && later && h);
  const problems = registryProblems(
    [first, { ...later, holdouts: [h.id] }],
    [{ ...h, uses: [first.id, later.id] }],
  );
  assert.match(problems.join(), /later use cannot confirm/);
});

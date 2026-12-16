/**
 * Track B5 — the Mantua score (D-181) is display only. It is a model's
 * probability shown beside the market's as "model disagreement" (#476);
 * it is not an approved signal under D-163 and must never reach the code
 * that prices, sizes, grades or promotes.
 *
 * This walks the runtime import graph from every module of expected value, sizing,
 * trade quality, the Stage 1 and Stage 2 gates and the lifecycle's
 * promotion criteria and guards, and fails if any of them can reach the
 * score's modules. If this fails, the score has been wired into a decision
 * path: that needs the owner's decision and an approved signal, not a test
 * change.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { test } from "node:test";

const LIB = resolve(import.meta.dirname, "..");
const SRC = resolve(LIB, "..");

/**
 * Runtime imports only. Unlike the frozen-family walker (vault/freeze.ts),
 * which hashes type imports too, this skips `import type` / `export type`:
 * TypeScript erases them, so no value can travel along them.
 */
const RUNTIME_SPEC =
  /(?:^|\n)\s*(?:import|export)(?!\s+type\b)\s[^"';]*?from\s+["'](\.{1,2}\/[^"']+\.ts)["']/g;

function runtimeClosure(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file) || file.endsWith(".test.ts")) return;
    seen.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(RUNTIME_SPEC)) {
      visit(resolve(dirname(file), m[1]));
    }
  };
  visit(resolve(entry));
  return seen;
}

/** The modules that make the Mantua score. */
const SCORE = ["lifecycle/score-model.ts", "lifecycle/public-scores.ts"].map((p) =>
  resolve(LIB, p),
);

/** Every non-test module in these folders, plus these single files. */
const DECISION_DIRS = ["ev", "sizing", "trade-quality", "gate", "gate2"];
const DECISION_FILES = ["lifecycle/criteria.ts", "lifecycle/approval.ts", "lifecycle/commands.ts"];

function decisionEntries(): string[] {
  const out = DECISION_FILES.map((f) => resolve(LIB, f));
  for (const dir of DECISION_DIRS) {
    for (const f of readdirSync(resolve(LIB, dir))) {
      if (f.endsWith(".ts") && !f.endsWith(".test.ts")) out.push(resolve(LIB, dir, f));
    }
  }
  return out;
}

void test("no expected value, sizing, grading, gate or promotion module can reach the Mantua score", () => {
  const entries = decisionEntries();
  assert.ok(entries.length > 50, `expected many decision modules, found ${String(entries.length)}`);
  const leaks: string[] = [];
  for (const entry of entries) {
    const closure = runtimeClosure(entry);
    for (const s of SCORE) {
      if (closure.has(s)) leaks.push(`${relative(SRC, entry)} → ${relative(SRC, s)}`);
    }
  }
  assert.deepEqual(leaks, [], `the Mantua score reaches a decision path:\n${leaks.join("\n")}`);
});

void test("the walker does find the score where it is meant to be used", () => {
  // A positive control: the public scores read does import the score
  // model, so an empty result above is not the walker missing everything.
  const closure = runtimeClosure(resolve(LIB, "lifecycle/public-scores.ts"));
  assert.ok(closure.has(SCORE[0]));
});

void test("no decision module can reach the research harnesses (Track C6)", () => {
  const research = readdirSync(resolve(LIB, "harness"))
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map((f) => resolve(LIB, "harness", f));
  assert.ok(research.length > 0);
  const leaks: string[] = [];
  for (const entry of decisionEntries()) {
    const closure = runtimeClosure(entry);
    for (const r of research)
      if (closure.has(r)) leaks.push(`${relative(SRC, entry)} → ${relative(SRC, r)}`);
  }
  assert.deepEqual(leaks, [], `a research harness reaches a decision path:\n${leaks.join("\n")}`);
});

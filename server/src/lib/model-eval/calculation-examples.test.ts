/**
 * The deterministic check behind every `calculation` example in the
 * evaluation corpus (docs/strategy/data-model-ownership/eval/corpus.json).
 * Each reference answer is recomputed here with Mantua's own functions, so
 * an answer cannot drift from the code, and no answer rests on a model's
 * output. A calculation example with no computation below fails the test.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { evAtFill } from "../ev/formula.ts";
import {
  americanToImplied,
  decimalToImplied,
  deVig,
  overround,
  twoWayNoVig,
} from "../odds/convert.ts";
import { probabilityToAmericanOdds } from "../probability.ts";
import { kellyStake } from "../sizing/kelly.ts";
import { EvalCorpus } from "./corpus.ts";

const CORPUS = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../docs/strategy/data-model-ownership/eval/corpus.json",
);
const CHECK = "server/src/lib/model-eval/calculation-examples.test.ts";

const implied = [americanToImplied(-150) ?? NaN, americanToImplied(130) ?? NaN];
const noVoid = { pVoid: 0, voidRefund: null } as const;

/** Example id → the reference computed by the code (number, string, or null for "refuses"). */
const COMPUTED: Readonly<Partial<Record<string, () => number | string | null>>> = {
  "E-0001": () => americanToImplied(-150),
  "E-0002": () => americanToImplied(130),
  "E-0003": () => americanToImplied(-110),
  "E-0004": () => decimalToImplied(1.91),
  "E-0005": () => overround(implied),
  "E-0006": () => twoWayNoVig(-150, 130, "proportional")?.home ?? null,
  "E-0007": () => deVig(implied, "additive")?.[0] ?? null,
  "E-0008": () => {
    const p = americanToImplied(-110) ?? NaN;
    return deVig([p, p], "proportional")?.[0] ?? null;
  },
  "E-0009": () =>
    evAtFill({ payoutProbability: 0.56, ...noVoid }, { averagePrice: 0.5, filledContracts: 1 })
      .perContract,
  "E-0010": () =>
    evAtFill({ payoutProbability: 0.56, ...noVoid }, { averagePrice: 0.5, filledContracts: 100 })
      .total,
  "E-0011": () =>
    evAtFill(
      { payoutProbability: 0.6, pVoid: 0.02, voidRefund: "cost" },
      { averagePrice: 0.55, filledContracts: 1 },
    ).perContract,
  "E-0012": () => kellyStake({ p: 0.56, c: 0.5, pVoid: 0, notRefunded: 0 }),
  // The display uses a typographic minus; the reference is written with ASCII.
  "E-0013": () => probabilityToAmericanOdds(0.6).replace("\u2212", "-"),
  "E-0014": () => americanToImplied(50),
};

const corpus = EvalCorpus.parse(JSON.parse(readFileSync(CORPUS, "utf8")));
const calculations = corpus.examples.filter((e) => e.category === "calculation");

void test("every calculation example has a computation, and names this test as its check", () => {
  for (const e of calculations) {
    assert.ok(COMPUTED[e.id], `${e.id}: no computation in ${CHECK}`);
    if (e.verification.method === "deterministic") assert.equal(e.verification.check, CHECK, e.id);
  }
});

void test("every reference answer matches what the code computes", () => {
  for (const e of calculations) {
    const got = COMPUTED[e.id]?.();
    if (e.expected.kind === "abstain" || e.expected.kind === "refusal") {
      assert.equal(got, null, `${e.id}: the code computes a value, so abstaining is wrong`);
      continue;
    }
    const want = e.expected.answer;
    assert.ok(want !== undefined, `${e.id}: no answer`);
    if (typeof got === "string") {
      assert.equal(got, want, e.id);
      continue;
    }
    assert.ok(typeof got === "number" && Number.isFinite(got), `${e.id}: computed ${String(got)}`);
    const tol = e.expected.tolerance ?? 0;
    assert.ok(
      Math.abs(got - Number(want)) <= tol,
      `${e.id}: code says ${String(got)}, corpus says ${want} (± ${String(tol)})`,
    );
  }
});

void test("there are calculation examples to check", () => {
  assert.ok(calculations.length > 0);
});

/**
 * Stage 2 gate fix F3-1 (2026-11-23) — the forward simulation sizes and
 * settles on the shared rules and computes neither itself: the Kelly
 * stake is sizing/kelly.ts's `kellyStake`, a contract's settlement is
 * sizing/backtest.ts's `settlePerContract` (the rule inside `settlePnl`).
 * Comments and strings are removed first, so only code is checked.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const code = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/.*$/gm, " ")
    .replace(/`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""');

/** Kelly or payoff arithmetic: dividing by (1 − price), price against a probability, stake netted off a payout. */
const OWN_MATH: Record<string, RegExp> = {
  "Kelly denominator": /\/\s*\(\s*1\s*-/,
  "edge over the price": /[\w)\]]\s*-\s*price\b|\bprice\s*-\s*[\w(]/,
  "payout less the stake": /\bcontracts\s*-|[-+]\s*(?:\w+\.)?stake\b(?!\s*\/)/,
};
const found = (src: string): string[] =>
  Object.entries(OWN_MATH)
    .filter(([, re]) => re.test(code(src)))
    .map(([name]) => name);

void describe("forward.ts computes no Kelly stake or payoff of its own (fix F3-1)", () => {
  void it("finds the arithmetic the gate found", () => {
    // the three lines of forward.ts before the fix (:68, :84, :91)
    assert.deepEqual(found("const f = Math.max((a.believedP - price) / (1 - price), 0);"), [
      "Kelly denominator",
      "edge over the price",
    ]);
    assert.deepEqual(found("pnl += draw(p.p) ? p.contracts - p.stake : -p.stake;"), [
      "payout less the stake",
    ]);
    assert.deepEqual(found("pnl += draw(trueP) ? stake / price - stake : -stake;"), [
      "edge over the price",
      "payout less the stake",
    ]);
    assert.deepEqual(found("// (p - price) / (1 - price)\nconst s = `stake - 1`;"), []);
  });

  void it("has none, and calls the shared modules instead", () => {
    const src = readFileSync(join(import.meta.dirname, "forward.ts"), "utf8");
    assert.deepEqual(found(src), []);
    assert.match(src, /import \{ kellyStake \} from "\.\.\/sizing\/kelly\.ts";/);
    assert.match(src, /import \{ settlePerContract \} from "\.\.\/sizing\/backtest\.ts";/);
    assert.match(code(src), /kellyStake\(/);
    assert.match(code(src), /settlePerContract\(/);
  });
});

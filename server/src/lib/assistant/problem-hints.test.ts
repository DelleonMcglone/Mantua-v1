/** B4: a rewrite is asked for by kind and count, and quotes nothing of the answer. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkFaithfulness } from "./faithful.ts";
import { problemHints } from "./problem-hints.ts";
import { ruleProblems } from "./rules.ts";

void test("names the kinds, never the words", () => {
  const answer = "Patrick Mahomes is a guaranteed lock at 0.4127. Pass on it.";
  const hints = problemHints(checkFaithfulness(answer, []), ruleProblems(answer, ["pnl"])).join();
  for (const kind of [/figure/, /name/, /call words/, /hype/, /not labeled paper/])
    assert.match(hints, kind);
  assert.doesNotMatch(hints, /Mahomes|0\.4127|guaranteed|lock/i);
  assert.deepEqual(problemHints(null, []), []);
});

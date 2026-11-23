/**
 * Task 030 — faithfulness of claims to excerpts and of summary sentences
 * to findings, including statements that must fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { claimProblems, sentenceProblems } from "./faithful.ts";

const EX = "Carson Beck (QB) status: Out. Beck did not practice Friday because of a back injury.";

test("a claim restating its excerpt passes", () => {
  assert.deepEqual(claimProblems("Carson Beck is listed as out with a back injury.", [EX]), []);
});

test("a claim with a status, name or number its excerpt lacks fails", () => {
  assert.match(
    claimProblems("Carson Beck is expected to play.", [EX]).join(),
    /status "available"/,
  );
  assert.match(claimProblems("Kyler Murray is out.", [EX]).join(), /name "Kyler"/);
  assert.match(claimProblems("Carson Beck is out for 3 weeks.", [EX]).join(), /number 3/);
});

test("hype, certainty, trading instructions and probabilities fail", () => {
  assert.match(claimProblems("Carson Beck is definitely out.", [EX]).join(), /banned/);
  assert.match(claimProblems("Carson Beck is out, so bet the Commanders.", [EX]).join(), /banned/);
  assert.match(
    claimProblems("Carson Beck is out, a 70% chance the line moves.", [EX]).join(),
    /probability or price/,
  );
});

test("a summary sentence must cite findings that state what it says", () => {
  const cited = ["Carson Beck is listed as out with a back injury."];
  assert.deepEqual(sentenceProblems("Carson Beck is listed as out (back).", cited), []);
  assert.deepEqual(sentenceProblems("Carson Beck is out.", []), ["cites no finding"]);
  assert.match(
    sentenceProblems("Carson Beck should return next week.", cited).join(),
    /available|name/,
  );
  assert.match(
    sentenceProblems("Carson Beck is out, which makes Arizona the underdog.", cited).join(),
    /probability or price/,
  );
});

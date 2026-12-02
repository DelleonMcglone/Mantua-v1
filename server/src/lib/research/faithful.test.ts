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

test("number words and ordinals count as numbers (first production run, finding 14)", () => {
  const ex = ["Fernando Mendoza settling in as Raiders' starting QB", "ESPN"];
  assert.match(
    claimProblems("ESPN reports Fernando Mendoza made his second start.", ex).join(),
    /number second/,
  );
  assert.match(claimProblems("Fernando Mendoza will miss three weeks.", ex).join(), /number three/);
  assert.deepEqual(
    claimProblems("ESPN reports Fernando Mendoza is settling in as starting QB.", ex),
    [],
  );
});

test("a status word is checked as a status, never reported as a name", () => {
  const p = claimProblems("ESPN lists A.J. Brown as Doubtful.", [
    "A.J. Brown (WR) has a hamstring injury.",
    "ESPN",
  ]);
  assert.ok(p.includes('status "doubtful"'));
  assert.ok(!p.some((x) => x.startsWith("name") && /Doubtful/.test(x)), p.join());
  const ir = claimProblems("ESPN lists Romeo Doubs on Injured Reserve.", [
    "Romeo Doubs (WR) status: Injured Reserve.",
    "ESPN",
  ]);
  assert.deepEqual(ir, []);
});

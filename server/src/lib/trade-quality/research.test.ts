/**
 * Task 030 rule R-2 in Task 020: important news not yet in Mantua's
 * inputs makes an Actionable call Investigate, listing the finding; it
 * changes no number and cannot rescue a Pass.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { assess } from "./call.ts";
import { facts, rules } from "./facts-fake.ts";

const news = {
  unreflected: [{ key: "F-0123456789abcdef", claim: "ESPN lists Carson Beck as out." }],
};

test("unreflected news turns Actionable into Investigate and says what to check", () => {
  assert.equal(assess(facts(), rules()).call, "Actionable");
  const a = assess(facts({ research: news }), rules());
  assert.equal(a.call, "Investigate");
  assert.deepEqual(a.toCheck, [
    "important news not yet in Mantua's inputs: ESPN lists Carson Beck as out. (finding F-0123456789abcdef)",
  ]);
});

test("no findings, or none unreflected, leave the call alone", () => {
  assert.equal(assess(facts({ research: { unreflected: [] } }), rules()).call, "Actionable");
});

test("news never changes a number and never turns a Pass into anything else", () => {
  const f = facts({ research: news });
  assert.deepEqual(f.ev, facts().ev);
  const pass = facts({
    research: news,
    signal: { ...facts().signal, approved: false },
  });
  assert.equal(assess(pass, rules()).call, "Pass");
});

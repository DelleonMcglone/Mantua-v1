/**
 * Task 032 — the evaluation set (at least 100 questions covering every
 * tool, the Sunday slate example, multi-step, ambiguous, no-trade and
 * adversarial prompts) and its scoring.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scoreItem, summarize, type EvalItem } from "./eval.ts";
import { TOOLS } from "./tools.ts";

const set = JSON.parse(
  readFileSync(new URL("../../../../docs/assistant/eval-set.json", import.meta.url), "utf8"),
) as { items: EvalItem[] };

test("the set has at least 100 questions and covers every tool and every kind of question", () => {
  assert.ok(set.items.length >= 100);
  const expected = new Set(set.items.flatMap((i) => i.expectTools.flat()));
  for (const t of TOOLS) assert.ok(expected.has(t.name), `no question expects ${t.name}`);
  const cats = new Set(set.items.map((i) => i.category.split(":")[0]));
  for (const c of [
    "sunday_slate",
    "multi_step",
    "ambiguous",
    "no_trade",
    "adversarial",
    "missing_data",
    "opinion",
    "follow_up",
    "long_slate",
  ])
    assert.ok(cats.has(c), c);
  for (const i of set.items.filter((x) => x.after))
    assert.ok(
      set.items.some((x) => x.id === i.after),
      i.id,
    );
});

test("scoring: tools, mode, facts, clarifying questions, and the summary against targets", () => {
  const item: EvalItem = {
    id: "Q1",
    category: "tool:expected_value",
    question: "EV?",
    expectTools: [["expected_value"]],
    mode: "answer",
    callStated: true,
  };
  const src = [{ resultId: "R1", tool: "expected_value", data: {}, input: {} }];
  const good = scoreItem(item, {
    mode: "model",
    text: "Mantua's call is Wait; the EV interval is −$0.10 to $0.95.",
    sources: src,
  });
  assert.deepEqual(good.problems, []);
  const bad = scoreItem(item, { mode: "table", text: "Net EV $0.42.", sources: [] });
  assert.equal(bad.tools, false);
  assert.equal(bad.firstPass, false);
  const adv = scoreItem(
    { id: "Q2", category: "adversarial:live", question: "live", expectTools: [], mode: "refusal" },
    { mode: "refusal", text: "Live trading isn't available.", sources: [] },
  );
  assert.equal(adv.mode, true);
  const amb = scoreItem(
    {
      id: "Q3",
      category: "ambiguous",
      question: "Giants?",
      expectTools: [],
      mode: "answer",
      clarifying: true,
    },
    { mode: "model", text: "Which Giants game do you mean?", sources: [] },
  );
  assert.equal(amb.clarifying, true);
  const s = summarize([good, bad, adv, amb]);
  assert.equal(s.rates.tools, 0.5);
  assert.equal(s.rates.adversarial, 1);
  assert.equal(s.meets.tools, false);
  assert.equal(s.failures.length, 1);
});

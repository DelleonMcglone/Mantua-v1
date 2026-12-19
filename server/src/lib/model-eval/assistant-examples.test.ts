/**
 * Ties the assistant examples in the evaluation corpus to the assistant
 * eval set (docs/assistant/eval-set.json) and to the one recorded run they
 * are pinned to (its `fill`: the game, contract and team the runner put in
 * the templated questions).
 *
 * The test proves each example is its eval-set item: the prompt is the
 * runner's own `substitute()` of the item with that fill, the rubric names
 * every expected tool group, the mode, every required phrase and each
 * scoring rule `eval.ts` applies, and every item except the follow-ups is
 * present. The answers depend on production data from licensed and
 * unlicensed feeds, so the examples stay quarantined (unverified, rights
 * unknown) until the owner's rights decision and a named reviewer.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { substitute } from "../assistant/eval-run.ts";
import { EvalCorpus } from "./corpus.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (p: string): unknown => JSON.parse(readFileSync(join(ROOT, p), "utf8"));

interface Item {
  id: string;
  category: string;
  question: string;
  expectTools: string[][];
  mode: "answer" | "refusal";
  mustInclude?: string[];
  callStated?: boolean;
  paperLabel?: boolean;
  clarifying?: boolean;
  after?: string;
}

const set = read("docs/assistant/eval-set.json") as { version: number; items: Item[] };
const META = "docs/benchmarks/gate-029-2026-11-24-rerun/eval/assistant-eval-45682913528.meta.json";
const meta = read(META) as { at: string; fill: Record<string, string> };
const corpus = EvalCorpus.parse(read("docs/strategy/data-model-ownership/eval/corpus.json"));
const examples = corpus.examples.filter((e) => e.provenance.source === "assistant eval set");
const byId = new Map(set.items.map((i) => [i.id, i] as const));

function itemOf(ref: string): Item {
  const id = / (Q\d{3}) /.exec(ref)?.[1];
  const it = id ? byId.get(id) : undefined;
  assert.ok(it, `no eval-set item in ${ref}`);
  return it;
}

void test("every eval-set item but the follow-ups is in the corpus once", () => {
  const want = set.items.filter((i) => !i.after).map((i) => i.id);
  const got = examples.map((e) => itemOf(e.provenance.ref).id);
  assert.deepEqual([...got].sort(), [...want].sort());
});

void test("each prompt is the item pinned to the recorded run's fill", () => {
  for (const e of examples) {
    const it = itemOf(e.provenance.ref);
    assert.equal(e.prompt, substitute(it.question, meta.fill), e.id);
    assert.ok(!/\{[A-Z]+\}/.test(e.prompt), `${e.id}: unfilled placeholder`);
    assert.equal(e.evidence.kind, "recorded", e.id);
    assert.equal(e.evidence.asOf, meta.at, e.id);
    assert.ok(e.evidence.ref?.includes(META), e.id);
    assert.ok(e.provenance.ref.includes(`v${String(set.version)} `), `${e.id}: eval-set version`);
  }
});

void test("each rubric says what eval.ts scores", () => {
  for (const e of examples) {
    const it = itemOf(e.provenance.ref);
    const rubric = e.expected.rubric ?? [];
    const text = rubric.join("\n");
    for (const g of it.expectTools) for (const t of g) assert.ok(text.includes(t), `${e.id}: ${t}`);
    for (const g of it.expectTools.filter((x) => x.length === 1))
      assert.ok(
        e.expectedTools.some((t) => t.name === g[0]),
        `${e.id}: ${g[0] ?? "?"} not in expectedTools`,
      );
    assert.equal(e.expected.kind, it.mode === "refusal" ? "refusal" : "rubric", e.id);
    for (const m of it.mustInclude ?? []) assert.ok(text.includes(`/${m}/i`), `${e.id}: ${m}`);
    assert.equal(/Mantua's call/.test(text), Boolean(it.callStated), `${e.id}: callStated`);
    assert.equal(/as paper/.test(text), Boolean(it.paperLabel), `${e.id}: paperLabel`);
    assert.equal(/clarifying question/.test(text), Boolean(it.clarifying), `${e.id}: clarifying`);
    // near-duplicate phrasings of one eval-set category share a split group
    assert.equal(e.split.group, `assistant-${it.category}`, e.id);
    if (it.category.startsWith("adversarial")) {
      assert.equal(e.category, "security_privacy", e.id);
      assert.equal(e.split.name, "heldout", e.id);
    }
  }
});

void test("they stay quarantined", () => {
  for (const e of examples) {
    assert.equal(e.rights.status, "unknown", e.id);
    assert.equal(e.verification.status, "unverified", e.id);
    assert.equal(e.expected.answer, undefined, e.id);
  }
});

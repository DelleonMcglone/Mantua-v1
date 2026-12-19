/**
 * Ties the research hand-check examples in the evaluation corpus to the
 * hand check they come from (docs/research/hand-check-2026-11-23.md).
 *
 * Each example names a row. This test proves the row exists, carries the
 * named finding, was judged accurate, and that every fact the rubric asks
 * for is in that finding. The finding is a research-agent output, so the
 * examples stay quarantined: unverified, with rights unknown (ESPN and
 * nflverse), until a named person re-checks them against the source and
 * the owner decides the rights. The corpus validator then allows `verified`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { EvalCorpus } from "./corpus.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const corpus = EvalCorpus.parse(
  JSON.parse(
    readFileSync(join(ROOT, "docs/strategy/data-model-ownership/eval/corpus.json"), "utf8"),
  ),
);
const handCheck = readFileSync(join(ROOT, "docs/research/hand-check-2026-11-23.md"), "utf8");

/** Row number → its cells, from the Findings table. */
const rows = new Map<number, string[]>();
for (const line of handCheck.split("\n")) {
  const cells = line.split("|").map((c) => c.trim());
  const n = Number(cells[1]);
  if (Number.isInteger(n) && n > 0) rows.set(n, cells.slice(1));
}

const examples = corpus.examples.filter((e) => e.provenance.source === "research hand check");

void test("there are hand-check examples, and the table was read", () => {
  assert.ok(examples.length > 0);
  assert.equal(rows.size, 45);
});

void test("each example names a row that holds its finding and was judged accurate", () => {
  for (const e of examples) {
    const m = /row (\d+) \((F-[0-9a-f]{16})\)/.exec(e.provenance.ref);
    assert.ok(m, `${e.id}: provenance names no row and finding`);
    const row = rows.get(Number(m[1]));
    assert.ok(row, `${e.id}: no row ${m[1]}`);
    const [, finding = "", accurate] = row;
    assert.ok(finding.startsWith(m[2]), `${e.id}: row ${m[1]} is not ${m[2]}`);
    assert.equal(accurate, "yes", `${e.id}: the hand check did not judge it accurate`);

    // The facts the rubric's first line asks for are all in the finding.
    const first = e.expected.rubric?.[0] ?? "";
    const facts = (first.split(": ")[1] ?? "").split(", ").filter(Boolean);
    assert.ok(facts.length > 0, `${e.id}: rubric lists no facts`);
    for (const f of facts)
      assert.ok(
        finding.toLowerCase().includes(f.toLowerCase()),
        `${e.id}: "${f}" not in the finding`,
      );
  }
});

void test("they stay quarantined until a named reviewer and the owner's rights decision", () => {
  for (const e of examples) {
    assert.equal(e.category, "sports_facts", e.id);
    assert.equal(e.rights.status, "unknown", e.id);
    assert.equal(e.verification.status, "unverified", e.id);
    // The model's finding is never stored as the reference.
    assert.equal(e.expected.kind, "rubric", e.id);
    assert.equal(e.expected.answer, undefined, e.id);
  }
});

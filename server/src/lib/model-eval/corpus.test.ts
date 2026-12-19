import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { countCorpus, EvalCorpus, validateCorpus, type EvalExample } from "./corpus.ts";

const CORPUS = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../docs/strategy/data-model-ownership/eval/corpus.json",
);

function example(over: Partial<EvalExample> = {}): EvalExample {
  return {
    id: "E-0001",
    category: "calculation",
    league: "nfl",
    prompt: "A moneyline of -150: what probability does it imply, before removing the margin?",
    evidence: { kind: "none" },
    expectedTools: [],
    expected: { kind: "exact", answer: "0.6", tolerance: 0.0005 },
    verification: {
      status: "verified",
      method: "deterministic",
      check: "server/src/lib/odds/convert.test.ts",
    },
    provenance: { source: "unit test", ref: "odds/convert.test.ts" },
    rights: { status: "authorized", basis: "no third-party data" },
    split: { name: "dev", group: "calc-moneyline" },
    observedOutputs: [],
    ...over,
  };
}

const corpus = (examples: unknown[]) => ({
  version: "0.1.0",
  updatedOn: "2026-12-18",
  note: "",
  examples,
});

void test("the committed corpus is valid", () => {
  const raw: unknown = JSON.parse(readFileSync(CORPUS, "utf8"));
  assert.deepEqual(validateCorpus(raw), []);
  const counts = countCorpus(EvalCorpus.parse(raw));
  assert.equal(typeof counts.total, "number");
});

void test("a deterministic, authorized example passes", () => {
  assert.deepEqual(validateCorpus(corpus([example()])), []);
});

void test("a model's output is never the reference answer", () => {
  const e = example({
    observedOutputs: [{ model: "claude-opus-5-5", at: "2026-12-18T00:00:00Z", text: "0.6" }],
  });
  assert.match(validateCorpus(corpus([e])).join(), /observed output/);
});

void test("a model cannot be the reviewer", () => {
  const e = example({
    verification: {
      status: "verified",
      method: "human",
      reviewer: "Claude",
      reviewedOn: "2026-12-18",
    },
  });
  assert.match(validateCorpus(corpus([e])).join(), /reviewer must be a person/);
});

void test("human review needs a named reviewer and a date", () => {
  const e = example({ verification: { status: "verified", method: "human" } });
  assert.match(validateCorpus(corpus([e])).join(), /needs a reviewer/);
});

void test("unknown rights stay unverified; excluded material is refused", () => {
  const unknown = example({ rights: { status: "unknown", basis: "Sportradar terms unread" } });
  assert.match(validateCorpus(corpus([unknown])).join(), /unknown rights/);
  const quarantined = example({
    rights: { status: "unknown", basis: "Sportradar terms unread" },
    verification: { status: "unverified" },
  });
  assert.deepEqual(validateCorpus(corpus([quarantined])), []);
  const excluded = example({ rights: { status: "excluded", basis: "customer chat, no consent" } });
  assert.match(validateCorpus(corpus([excluded])).join(), /excluded/);
});

void test("a split group sits in one split only", () => {
  const a = example({ id: "E-0001", split: { name: "dev", group: "g1" } });
  const b = example({ id: "E-0002", split: { name: "heldout", group: "g1" } });
  assert.match(validateCorpus(corpus([a, b])).join(), /both dev and heldout/);
});

void test("duplicate ids, secrets and emails in prompts are refused", () => {
  const dup = validateCorpus(corpus([example(), example()]));
  assert.match(dup.join(), /duplicate id/);
  const key = example({ prompt: `sign with 0x${"ab".repeat(32)}` });
  assert.match(validateCorpus(corpus([key])).join(), /secret/);
  const mail = example({ prompt: "email me at someone@example.com" });
  assert.match(validateCorpus(corpus([mail])).join(), /email/);
});

void test("shape errors are reported, not thrown", () => {
  const bad = validateCorpus({ version: "x", examples: [{ id: "nope" }] });
  assert.ok(bad.length > 0);
});

void test("counts report by category, league, rights, verification and split", () => {
  const c = countCorpus(
    EvalCorpus.parse(corpus([example(), example({ id: "E-0002", league: "nba" })])),
  );
  assert.equal(c.total, 2);
  assert.deepEqual(c.byLeague, { nfl: 1, nba: 1 });
  assert.deepEqual(c.byVerification, { verified: 2 });
});

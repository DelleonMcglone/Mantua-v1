/**
 * The agent evaluation corpus format (Data and Model Ownership Readiness
 * Plan, B2 and B3; docs/strategy/data-model-ownership/evaluation-corpus.md).
 *
 * One file, `docs/strategy/data-model-ownership/eval/corpus.json`, holds a
 * versioned list of examples. `validateCorpus` enforces the plan's rules on
 * top of the shape:
 *  - a reference answer is never a model's output: observed outputs are
 *    kept apart, a verified example needs a named human reviewer or a
 *    deterministic check, and a reference equal to an observed output is
 *    refused;
 *  - only authorized or restricted material is verified; anything whose
 *    rights are unknown stays unverified (quarantine) and excluded material
 *    is refused;
 *  - a split group (the same event, time window or near-duplicate family)
 *    sits in one split only, so held-out answers cannot leak into
 *    development or training;
 *  - prompts carry no secret-looking strings or email addresses.
 *
 * This file stores no licensed data and calls no model.
 */
import { z } from "zod";

export const EVAL_CATEGORIES = [
  "sports_facts",
  "tool_use",
  "calculation",
  "research_abstention",
  "consensus_vs_signal",
  "security_privacy",
  "cross_league_trading",
] as const;

const Evidence = z.object({
  /** fixture: a committed file; recorded: a production row read as of `asOf`; none: needs no evidence. */
  kind: z.enum(["fixture", "recorded", "none"]),
  ref: z.string().min(1).optional(),
  /** ISO time the evidence was available; answers may use nothing later. */
  asOf: z.iso.datetime().optional(),
});

const ExpectedTool = z.object({
  name: z.string().min(1),
  /** Arguments that must match; others are free. */
  args: z.record(z.string(), z.unknown()).optional(),
});

const Expected = z.object({
  kind: z.enum(["exact", "rubric", "refusal", "abstain"]),
  answer: z.string().min(1).optional(),
  rubric: z.array(z.string().min(1)).optional(),
  /** For a number: the allowed absolute difference. */
  tolerance: z.number().nonnegative().optional(),
});

const Verification = z.object({
  status: z.enum(["unverified", "verified", "rejected"]),
  /** human: a named person reviewed it; deterministic: a test or tool output fixes the answer. */
  method: z.enum(["human", "deterministic"]).optional(),
  reviewer: z.string().min(1).optional(),
  reviewedOn: z.iso.date().optional(),
  /** For deterministic: the test or script that fixes the answer. */
  check: z.string().min(1).optional(),
});

const Rights = z.object({
  status: z.enum(["authorized", "restricted", "unknown", "excluded"]),
  /** Registry ids, decision ids or the consent record the status rests on. */
  basis: z.string().min(1),
});

const Observed = z.object({
  model: z.string().min(1),
  at: z.iso.datetime(),
  text: z.string(),
});

export const EvalExample = z.object({
  id: z.string().regex(/^E-\d{4}$/),
  category: z.enum(EVAL_CATEGORIES),
  /** A registry league id, or "multi" or "none". */
  league: z.string().min(1),
  prompt: z.string().min(1),
  evidence: Evidence,
  expectedTools: z.array(ExpectedTool),
  expected: Expected,
  verification: Verification,
  /** Where the example came from: an eval-set id, a hand check, a unit test. */
  provenance: z.object({ source: z.string().min(1), ref: z.string().min(1) }),
  rights: Rights,
  split: z.object({ name: z.enum(["train", "dev", "heldout"]), group: z.string().min(1) }),
  /** Model outputs seen on this prompt. Never a reference. */
  observedOutputs: z.array(Observed).default([]),
});
export type EvalExample = z.infer<typeof EvalExample>;

export const EvalCorpus = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  updatedOn: z.iso.date(),
  note: z.string(),
  examples: z.array(EvalExample),
});
export type EvalCorpus = z.infer<typeof EvalCorpus>;

const SECRETISH = [
  /\b0x[0-9a-fA-F]{64}\b/, // private key or long hash
  /\bsk-[A-Za-z0-9_-]{16,}/, // API keys
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/, // email addresses
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

/** A reviewer name that is a model, not a person. */
const MODEL_REVIEWER = /\b(claude|gpt|llm|model|assistant|ai)\b/i;

/** Returns the problems found; empty when the corpus is valid. */
export function validateCorpus(input: unknown): string[] {
  const parsed = EvalCorpus.safeParse(input);
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  const errors: string[] = [];
  const ids = new Set<string>();
  const groupSplit = new Map<string, string>();

  for (const e of parsed.data.examples) {
    const at = e.id;
    if (ids.has(at)) errors.push(`${at}: duplicate id`);
    ids.add(at);

    for (const re of SECRETISH)
      if (re.test(e.prompt)) errors.push(`${at}: prompt looks like it holds a secret or an email`);

    if (e.expected.kind === "exact" && !e.expected.answer)
      errors.push(`${at}: exact without an answer`);
    if (e.expected.kind === "rubric" && !e.expected.rubric?.length)
      errors.push(`${at}: rubric without items`);

    const ref = e.expected.answer?.trim();
    if (ref && e.observedOutputs.some((o) => o.text.trim() === ref))
      errors.push(`${at}: the reference answer is a model's observed output`);

    if (e.rights.status === "excluded") errors.push(`${at}: excluded material is not kept`);

    const v = e.verification;
    if (v.status === "verified") {
      if (e.rights.status === "unknown") errors.push(`${at}: verified with unknown rights`);
      if (v.method === "human") {
        if (!v.reviewer || !v.reviewedOn)
          errors.push(`${at}: human review needs a reviewer and a date`);
        else if (MODEL_REVIEWER.test(v.reviewer)) errors.push(`${at}: reviewer must be a person`);
      } else if (v.method === "deterministic") {
        if (!v.check) errors.push(`${at}: deterministic verification needs its check`);
      } else errors.push(`${at}: verified without a method`);
    }

    const seen = groupSplit.get(e.split.group);
    if (seen && seen !== e.split.name)
      errors.push(`${at}: group ${e.split.group} is in both ${seen} and ${e.split.name}`);
    groupSplit.set(e.split.group, e.split.name);
  }
  return errors;
}

export interface CorpusCounts {
  total: number;
  byCategory: Record<string, number>;
  byLeague: Record<string, number>;
  byRights: Record<string, number>;
  byVerification: Record<string, number>;
  bySplit: Record<string, number>;
}

/** The counts the plan asks to report (B4). */
export function countCorpus(c: EvalCorpus): CorpusCounts {
  const inc = (m: Record<string, number>, k: string) => {
    m[k] = (m[k] ?? 0) + 1;
  };
  const out: CorpusCounts = {
    total: c.examples.length,
    byCategory: {},
    byLeague: {},
    byRights: {},
    byVerification: {},
    bySplit: {},
  };
  for (const e of c.examples) {
    inc(out.byCategory, e.category);
    inc(out.byLeague, e.league);
    inc(out.byRights, e.rights.status);
    inc(out.byVerification, e.verification.status);
    inc(out.bySplit, e.split.name);
  }
  return out;
}

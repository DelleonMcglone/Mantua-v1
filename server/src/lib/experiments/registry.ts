/**
 * Track B1 + B2 + B6 — the experiment registry, the evidence ladder and the
 * holdout registry, as typed data with the rules they must follow.
 *
 * The registry (`docs/experiments/registry.json`) lists every experiment,
 * including failed, stopped and empty ones, so a later result can be read
 * against everything that was tried. The holdout registry
 * (`docs/experiments/holdouts.json`) lists every held-out set and who has
 * read it for a verdict.
 *
 * The evidence ladder (spec section 2):
 *   1 research hypothesis       — a question, or a run with no result yet
 *   2 observed performance      — a result, without multiplicity control
 *   3 statistical evidence      — a declared correction for its family
 *   4 independent out-of-sample — plus an untouched holdout and the market
 *   5 prospective validation    — plus a frozen method on new observations
 * `maxEvidenceLevel` says the highest level an entry's fields support, and
 * the test refuses an entry that claims more. A level describes how strong
 * the evidence is, not which way it points (the vault is level 4 evidence
 * FOR the market).
 *
 * A level never authorizes anything. Promotion goes only through the
 * lifecycle criteria and the owner (D-162, D-163); `registry.test.ts`
 * checks that no lifecycle or gate module imports this one. Pure.
 */
import { z } from "zod";

export const EVIDENCE_TYPES = ["predictive", "execution", "economic"] as const;

const evidenceSchema = z.object({
  type: z.enum(EVIDENCE_TYPES),
  level: z.number().int().min(1).max(5),
  basis: z.string().min(1),
});

export const experimentSchema = z.object({
  id: z.string().regex(/^EXP-\d{3,}$/),
  title: z.string().min(1),
  task: z.string().nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  question: z.string().min(1),
  family: z.object({
    correction: z.enum(["holm", "bonferroni", "bh", "none"]),
    role: z.enum(["confirmatory", "exploratory", "descriptive"]),
  }),
  preregistration: z.string().nullable(),
  artifacts: z.array(z.string().min(1)).min(1),
  seed: z.number().int().nullable(),
  holdouts: z.array(z.string()),
  outOfSample: z.boolean(),
  marketBenchmark: z.boolean(),
  prospective: z.boolean(),
  /** Null for runs that are not evidence about a question (audits, planning). */
  evidence: evidenceSchema.nullable(),
  status: z.enum(["draft", "running", "completed", "superseded", "stopped", "no data"]),
  supersededBy: z.string().nullable(),
  result: z.string().min(1),
  decisions: z.array(z.string().regex(/^D-\d+$/)),
});
export type Experiment = z.infer<typeof experimentSchema>;

export const holdoutSchema = z.object({
  id: z.string().min(1),
  what: z.string().min(1),
  status: z.enum(["sealed", "spent"]),
  accessLog: z.string().nullable(),
  uses: z.array(z.string()),
  detail: z.string().min(1),
});
export type Holdout = z.infer<typeof holdoutSchema>;

export const registrySchema = z.object({
  note: z.string(),
  experiments: z.array(experimentSchema),
});
export const holdoutsSchema = z.object({ note: z.string(), holdouts: z.array(holdoutSchema) });

const HAS_RESULT = new Set<Experiment["status"]>(["completed", "superseded"]);

/** The highest evidence level an entry's own fields support. */
export function maxEvidenceLevel(e: Experiment): 1 | 2 | 3 | 4 | 5 {
  if (!HAS_RESULT.has(e.status)) return 1;
  if (e.family.correction === "none" || e.family.role === "descriptive") return 2;
  if (e.holdouts.length === 0 || !e.outOfSample || !e.marketBenchmark || !e.preregistration) {
    return 3;
  }
  return e.prospective ? 5 : 4;
}

/** Every rule the two registries must follow; returns one line per breach. */
export function registryProblems(
  experiments: readonly Experiment[],
  holdouts: readonly Holdout[],
): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const e of experiments) {
    if (ids.has(e.id)) out.push(`${e.id}: duplicate id`);
    ids.add(e.id);
  }
  const holdoutById = new Map(holdouts.map((h) => [h.id, h]));
  if (holdoutById.size !== holdouts.length) out.push("duplicate holdout id");
  for (const e of experiments) {
    if (new Set(e.holdouts).size !== e.holdouts.length)
      out.push(e.id + ": duplicate holdout reference");
    if (e.evidence && e.evidence.level > maxEvidenceLevel(e)) {
      out.push(
        `${e.id}: claims evidence level ${String(e.evidence.level)}, its fields support ${String(maxEvidenceLevel(e))}`,
      );
    }
    if (e.status === "superseded" && (!e.supersededBy || !ids.has(e.supersededBy))) {
      out.push(`${e.id}: superseded by an unknown entry`);
    }
    if (e.family.role === "confirmatory" && e.status === "completed" && !e.preregistration) {
      out.push(`${e.id}: a completed confirmatory test needs its pre-registration`);
    }
    for (const h of e.holdouts) {
      const holdout = holdoutById.get(h);
      if (!holdout) out.push(`${e.id}: unknown holdout ${h}`);
      else if (!holdout.uses.includes(e.id)) out.push(`${e.id}: not recorded as a use of ${h}`);
    }
  }
  for (const h of holdouts) {
    if (new Set(h.uses).size !== h.uses.length) out.push(h.id + ": duplicate use");
    if (h.status === "spent" && !h.uses.length) out.push(h.id + ": spent without a recorded use");
    for (const use of h.uses) {
      const e = experiments.find((x) => x.id === use);
      if (!e) out.push(`${h.id}: use by unknown entry ${use}`);
      else if (!e.holdouts.includes(h.id)) out.push(`${h.id}: ${use} does not list it`);
    }
    if (h.status === "sealed" && h.uses.length > 0) out.push(`${h.id}: sealed but has uses`);
    // A holdout confirms once. Any further read is a reproduction or
    // development use and may not itself claim confirmatory strength.
    const confirming = h.uses.filter((u) => {
      const e = experiments.find((x) => x.id === u);
      return (e?.evidence?.level ?? 0) >= 3;
    });
    if (confirming.some((use) => use !== h.uses[0])) {
      out.push(h.id + ": a later use cannot confirm a consumed holdout");
    }
    if (confirming.length > 1) {
      out.push(
        `${h.id}: confirmed more than once (${confirming.join(", ")}); a spent holdout is reused`,
      );
    }
  }
  return out;
}

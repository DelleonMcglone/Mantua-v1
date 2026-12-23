import { createHash } from "node:crypto";
import { EVIDENCE_TYPES, registryProblems, type Experiment, type Holdout } from "./registry.ts";

type Track = (typeof EVIDENCE_TYPES)[number];
type Scope = Track | "support";
// A research subject is distinct from an awarded evidence level. Preserve nulls.
const ungraded = new Map<string, [Scope, string]>([
  ["EXP-009", ["predictive", "Descriptive calibration scorecards"]],
  ["EXP-010", ["support", "Power planning"]],
  ["EXP-011", ["support", "Pipeline rehearsal"]],
  ["EXP-014", ["support", "Explanation accounting"]],
  ["EXP-015", ["support", "Reproduction of a spent vault"]],
  ["EXP-016", ["support", "Stage 1 gate audit"]],
  ["EXP-017", ["economic", "EV bias without settled books"]],
  ["EXP-018", ["predictive", "Descriptive consensus uncertainty"]],
  ["EXP-019", ["execution", "Cost schedule only, no measured fills or delay"]],
  ["EXP-020", ["execution", "Liquidity without local books"]],
  ["EXP-021", ["economic", "Sizing without bets"]],
  ["EXP-022", ["economic", "Scenarios without venue data"]],
  ["EXP-023", ["support", "Constructed thesis review"]],
  ["EXP-024", ["support", "Stage 2 gate audit"]],
  ["EXP-031", ["support", "Clustered power planning"]],
  ["EXP-032", ["support", "Unrun likelihood harness"]],
  ["EXP-038", ["support", "Standings implementation validation"]],
  ["EXP-039", ["support", "Recording interruption"]],
]);

// Preserve the consumed sets even if both registries are edited together.
const consumed: Record<string, string[]> = {
  "vault-2006-2009": ["EXP-012", "EXP-015"],
  "nfl-2025-confirmation": ["EXP-003"],
  "nfl-2026-w1-8": ["EXP-027"],
  "nfl-playoff-odds-2011-2019": ["EXP-041"],
  "nfl-division-topseed-2002-2005": ["EXP-042"],
};

export function reconcile(experiments: Experiment[], holdouts: Holdout[]) {
  const problems = registryProblems(experiments, holdouts);
  for (const [id, uses] of Object.entries(consumed)) {
    const h = holdouts.find((row) => row.id === id);
    if (h?.status !== "spent" || uses.some((use, i) => h.uses[i] !== use))
      problems.push(id + ": historical consumption lost");
  }
  // Pin the original 41 records by parsed value, independent of JSON formatting.
  const digest = createHash("sha256")
    .update(JSON.stringify(experiments.slice(0, 41)))
    .digest("hex");
  if (digest !== "df7f375330a30e57dfc44679efdd0a0d08fc70d64f76cdfb031de3e8c44401a8")
    problems.push("Historical registry changed. Append a superseding record.");
  const rows = experiments.map((e) => {
    const review = ungraded.get(e.id);
    const track = e.evidence?.type ?? review?.[0];
    if (!track) problems.push(e.id + ": unclassified research purpose");
    return {
      id: e.id,
      track,
      status: e.status,
      level: e.evidence?.level ?? null,
      basis: e.evidence?.basis ?? review?.[1],
      result: e.result,
      holdouts: e.holdouts,
      artifacts:
        e.id === "EXP-038"
          ? [...e.artifacts, "docs/experiments/exp-038-artifacts/nflseedr-meta.txt"]
          : e.artifacts,
    };
  });
  const summary = ([...EVIDENCE_TYPES, "support"] as const).map((track) => {
    const matching = rows.filter((row) => row.track === track);
    return {
      track,
      entries: matching.length,
      ungraded: matching.filter((row) => row.level === null).length,
      levels: [1, 2, 3, 4, 5].map((level) => matching.filter((row) => row.level === level).length),
    };
  });
  return {
    problems,
    summary,
    rows,
    holdouts: holdouts.map(({ id, status, uses }) => ({ id, status, uses })),
  };
}

import { createHash } from "node:crypto";
import { permissionFor } from "../data-sources/rights-registry.ts";
import { TARGETS } from "../evidence/prospective.ts";
import {
  MIN_GAMES,
  MIN_COVERAGE,
  MAX_FAILURE_RATE,
  NOT_WORSE,
  EQUAL_BAND,
} from "../lifecycle/criteria.ts";
import { moneyline } from "../benchmark/sport-metrics.ts";

// A proposal only. Registration must precede the first observation.
export const proposal = {
  status: "draft",
  league: "nfl",
  ruleHash: moneyline("nfl").ruleHash,
  contract: "home",
  hoursBefore: [24, 1],
  hypothesis:
    "At each horizon the frozen 50:50 candidate and consensus probability blend reduces mean log loss versus consensus by at least 0.005.",
  practicalGain: 0.005,
  gamesPerHorizon: TARGETS.outcome,
  minimumWeeks: 115,
  stopping:
    "One analysis after the sixth complete season. No interim tests, replacements or extensions. Insufficient paired games or weeks is inconclusive.",
  uncertainty: { unit: "season-week", resamples: 10000, seed: 202712, level: 0.95 },
  family: { tests: 2, adjustment: "Holm", alpha: 0.05, alternative: "one-sided loss reduction" },
  maximumAgeMs: 300000,
  size: 5,
  sources: { results: "sportradar-nfl", consensus: "the-odds-api", depth: "kalshi" },
  promotion: {
    criteria: "docs/shadow-promotion-criteria.md",
    MIN_GAMES,
    MIN_COVERAGE,
    MAX_FAILURE_RATE,
    NOT_WORSE,
    EQUAL_BAND,
  },
} as const;

export function preflight() {
  const permissions = Object.values(proposal.sources).map((source) => ({
    source,
    storage: permissionFor(source, "ingest_store"),
    evaluation: permissionFor(source, "evaluation"),
  }));
  return {
    proposal,
    sha256: createHash("sha256").update(JSON.stringify(proposal)).digest("hex"),
    permissions,
    blockers: [
      "Owner and independent review pending",
      "No registered experiment, frozen candidate or fresh cohort",
      "No approved collection window",
      ...permissions
        .filter((p) => p.storage !== "authorized" || p.evaluation !== "authorized")
        .map((p) => p.source + " rights"),
    ],
    collectionAllowed: false,
    promotionAllowed: false,
  };
}

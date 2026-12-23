import { createHash } from "node:crypto";
import { DATA_SOURCES } from "../data-sources/registry.ts";
import {
  benchmarkReview,
  trialProducts,
  trialTerms,
  permissionFor,
  retentionFor,
  type BenchmarkRole,
} from "../data-sources/rights-registry.ts";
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

export function sourceReadiness() {
  return DATA_SOURCES.map((entry) => {
    const source = entry.id;
    const storage = permissionFor(source, "ingest_store");
    const role = (Object.keys(proposal.sources) as BenchmarkRole[]).find(
      (k) => proposal.sources[k] === source,
    );
    const review = role ? benchmarkReview(source, proposal.league, role) : null;
    const evaluation = review?.evaluation ?? "unverified";
    const derivatives = review?.derivatives ?? "unverified";
    const retention = review?.retention ?? "unverified";
    const policy = retentionFor(source);
    const internalRetention = policy.status;
    const league = entry.leagues.includes(proposal.league);
    return {
      source,
      role,
      review,
      internalRetention,
      policy,
      storage,
      evaluation,
      derivatives,
      retention,
      league,
      ready:
        league &&
        storage === "authorized" &&
        evaluation === "authorized" &&
        derivatives === "authorized" &&
        retention === "permitted indefinitely" &&
        internalRetention === "set",
    };
  });
}

export function preflight() {
  const inventory = sourceReadiness();
  const permissions = Object.values(proposal.sources).map((source) => {
    const entry = inventory.find((record) => record.source === source);
    if (!entry) throw new Error("Unregistered research source");
    return entry;
  });
  return {
    proposal,
    sha256: createHash("sha256").update(JSON.stringify(proposal)).digest("hex"),
    researchAuthorization: "D-194",
    researchResumed: true,
    developmentTrials: {
      listed: trialProducts.length,
      endDate: trialTerms.endDate,
      purpose: trialTerms.purpose,
      eligibleForScoring: false,
    },
    inventory: {
      registered: inventory.length,
      evaluationAuthorized: inventory.filter((r) => r.evaluation === "authorized").length,
      eligible: inventory.filter((r) => r.ready).map((r) => r.source),
    },
    permissions,
    blockers: [
      "Independent statistical review pending",
      "No registered experiment, frozen candidate or fresh cohort",
      "No approved collection window",
      ...permissions
        .filter((p) => !p.ready)
        .map(
          (p) =>
            p.source +
            " — " +
            (p.evaluation === "authorized" && p.internalRetention === "unset"
              ? "internal retention window unset"
              : (p.review?.basis ?? "outside reviewed scope")),
        ),
    ],
    collectionAllowed: false,
    liveTradingAllowed: false,
    promotionAllowed: false,
  };
}

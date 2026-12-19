/**
 * Per-use rights, in the shape the owner's Data and Model Ownership
 * Readiness Plan asks for (A1: collection, storage, retention, display,
 * commercial use, training, evaluation, derivatives, redistribution,
 * transfer on acquisition), plus two uses the plan gates separately:
 * sending data to an outside model provider, and settlement.
 *
 * Read-only view over `registry.ts`. It adds no permission: `assertUse`
 * stays the gate, and anything the registry does not record comes out
 * `unknown`, which the plan treats as deny. Nothing here was inferred from
 * a source being public or from another use being approved.
 *
 * `OBSERVED_BEYOND_REGISTER` lists what code does today that the registry
 * does not allow, as the gap analysis found it
 * (docs/strategy/data-model-ownership/gap-analysis.md §1, §2.1). Each entry
 * waits on the owner; this file does not stop or allow any of them.
 */

import { DATA_SOURCES, getDataSource, type DataSource } from "./registry.ts";

export const RIGHTS_QUESTIONS = [
  "collect",
  "store",
  "retain",
  "display",
  "commercial_use",
  "model_training",
  "model_evaluation",
  "derivatives",
  "redistribute",
  "transfer_on_acquisition",
  "model_provider",
  "settlement",
] as const;
export type RightsQuestion = (typeof RIGHTS_QUESTIONS)[number];

/** The plan's per-use decision. `unknown` is denied until decided. */
export type RightsDecision = "approved" | "restricted" | "unknown" | "prohibited";

export interface RightsAnswer {
  decision: RightsDecision;
  /** Where the answer comes from: a registry field, a decision id, or "not recorded". */
  basis: string;
}

export type SourceRights = Record<RightsQuestion, RightsAnswer>;

const UNKNOWN: RightsAnswer = { decision: "unknown", basis: "not recorded" };

function decisions(s: DataSource): string {
  const ids = s.ownerDecision.join(", ");
  return ids ? `registry uses (${ids})` : `registry uses (${s.approvedBy ?? "no decision id"})`;
}

/** The registry's answer to each rights question for one source. */
export function rightsOf(s: DataSource): SourceRights {
  const usable = s.status === "in_use" || s.status === "approved";
  const has = (u: DataSource["uses"][number]) => usable && s.uses.includes(u);
  const fromUse = (u: DataSource["uses"][number]): RightsAnswer =>
    has(u) ? { decision: "approved", basis: decisions(s) } : UNKNOWN;

  const commercial: RightsAnswer =
    s.commercial === "permitted"
      ? { decision: "approved", basis: "registry commercial: permitted" }
      : s.commercial === "permitted_with_conditions"
        ? { decision: "restricted", basis: "registry commercial: permitted_with_conditions" }
        : s.commercial === "not_permitted"
          ? { decision: "prohibited", basis: "registry commercial: not_permitted" }
          : UNKNOWN;

  return {
    collect: fromUse("ingest_store"),
    store: fromUse("ingest_store"),
    // Approval to store says nothing about how long (plan §7).
    retain: UNKNOWN,
    display: fromUse("display"),
    commercial_use: commercial,
    model_training: fromUse("model_training"),
    // The registry's model_training covers fitting and evaluating (registry.ts DataUse).
    model_evaluation: fromUse("model_training"),
    derivatives: UNKNOWN,
    redistribute: fromUse("redistribute"),
    transfer_on_acquisition: UNKNOWN,
    model_provider: UNKNOWN,
    settlement: UNKNOWN,
  };
}

export function rightsFor(sourceId: string): SourceRights | undefined {
  const s = getDataSource(sourceId);
  return s ? rightsOf(s) : undefined;
}

/** Every source with its rights, for the register report. */
export function rightsRegister(): { id: string; rights: SourceRights }[] {
  return DATA_SOURCES.map((s) => ({ id: s.id, rights: rightsOf(s) }));
}

export interface ObservedUse {
  source: string;
  question: RightsQuestion;
  /** Where in the code it happens. */
  where: string;
  note: string;
}

/**
 * Uses happening in code that the registry does not approve. Recorded so
 * they are visible, not allowed. The owner decides each (gap analysis §5).
 */
export const OBSERVED_BEYOND_REGISTER: readonly ObservedUse[] = [
  {
    source: "espn-site-api",
    question: "model_training",
    where: "lib/forecast/schedule-elo (v1 rates each league from the stored ESPN finals)",
    note: "Per-league Elo shadow forecasts are fitted on ESPN scores",
  },
  {
    source: "espn-site-api",
    question: "settlement",
    where: "routes/cron-resolution.ts (checked as ingest_store)",
    note: "Primary settlement source for every league",
  },
  {
    source: "espn-site-api",
    question: "model_provider",
    where: "lib/research/fetch.ts, chat tools in agent-chat.ts and analyst-sports-tools.ts",
    note: "ESPN content is placed in Claude prompts",
  },
  {
    source: "sportradar-nfl",
    question: "settlement",
    where: "routes/cron-resolution.ts (second-source check, D-186)",
    note: "Agreement text not in the repository",
  },
  {
    source: "sportradar-nfl",
    question: "model_provider",
    where: "lib/research/fetch.ts",
    note: "Sportradar content is placed in Claude prompts; agreement terms on processors unread",
  },
  {
    source: "nflverse",
    question: "model_provider",
    where: "research agents and chat tools",
    note: "nflverse-derived facts reach Claude prompts; OD-1 still open",
  },
  {
    source: "polymarket-intl",
    question: "store",
    where: "venue_observations, venue_* (lib/venue-data/store.ts), switched",
    note: "Stored behind POLYMARKET_OBSERVATIONS_ENABLED / VENUE_DATA_ENABLED",
  },
  {
    source: "polymarket-intl",
    question: "derivatives",
    where: "lib/paper (paper fills priced from venue quotes, D-182)",
    note: "Paper fills are priced from Polymarket quotes",
  },
  {
    source: "kalshi",
    question: "derivatives",
    where: "lib/paper (one stored price per paper fill, D-182)",
    note: "D-182 allows it; the registry does not record it",
  },
];

import { researchExpiry } from "../data-sources/rights-registry.ts";
import { proposal } from "../experiments/prospective-plan.ts";
import type { DepthQuote, Result } from "./sport-metrics.ts";

export interface Estimate {
  p: number;
  observedAt: number;
  receivedAt: number;
  source: string;
  /** Required for The Odds API. Earliest input receipt, never replay time. */
  firstReceipt?: number;
  earlierDeadline?: number;
}
export interface Observation {
  eventId: string;
  league: string;
  ruleHash: string;
  side: number;
  horizon: number;
  candidate: Estimate | null;
  consensus: Estimate | null;
  close: Estimate | null;
  quote: (DepthQuote & { feePerContract: number | null; feeKnownAt: number | null }) | null;
}
export interface Scheduled {
  eventId: string;
  league: string;
  kickoff: number;
  result: Result | null;
}

/** UTC milliseconds. Timing validation alone never grants permission. */
export interface ProspectiveWindow {
  registeredAt: number;
  startsAt: number;
  endsAt: number;
  reportAt: number;
}

export function checkWindow(window: ProspectiveWindow, schedule: Scheduled[]) {
  const { registeredAt, startsAt, endsAt, reportAt } = window;
  if (
    ![registeredAt, startsAt, endsAt, reportAt].every(Number.isSafeInteger) ||
    registeredAt <= 0 ||
    registeredAt >= startsAt ||
    startsAt >= endsAt ||
    reportAt < endsAt
  )
    throw new Error("Invalid or unfinished prospective window");
  const lead = Math.max(...proposal.hoursBefore) * 3600000;
  for (const game of schedule) {
    if (
      !Number.isSafeInteger(game.kickoff) ||
      game.kickoff - lead < startsAt ||
      game.kickoff >= endsAt
    )
      throw new Error("Game outside prospective window");
  }
}

// Preserve scheduled denominators. Never give a backfilled component credit.
export function windowObservation(row: Observation, window: ProspectiveWindow): Observation {
  const within = (t: number) =>
    Number.isSafeInteger(t) && t >= window.startsAt && t < window.endsAt;
  const fresh = (value: Observation["candidate"]) => {
    if (!value || !within(value.observedAt) || !within(value.receivedAt)) return null;
    if (value.source === proposal.sources.consensus) {
      const first = value.firstReceipt;
      if (first === undefined || !within(first) || first > value.receivedAt) return null;
      const expires = researchExpiry(
        value.source,
        row.league,
        "consensus",
        first,
        value.earlierDeadline,
      );
      if (expires === null || window.reportAt >= expires) return null;
    }
    return value;
  };
  const q = row.quote;
  return {
    ...row,
    candidate: fresh(row.candidate),
    consensus: fresh(row.consensus),
    close: fresh(row.close),
    quote:
      q && within(q.venueTs) && within(q.receivedAt)
        ? { ...q, feeKnownAt: q.feeKnownAt !== null && within(q.feeKnownAt) ? q.feeKnownAt : null }
        : null,
  };
}

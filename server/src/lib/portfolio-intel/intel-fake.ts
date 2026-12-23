/**
 * Synthetic fixtures for the portfolio-intelligence tests. Nothing here is
 * real: the events, prices, books, fee schedule and the "approved" signal
 * are made up so the optimizer can be exercised. Production has no
 * approved signal (D-163).
 */

import { estimateCosts } from "../costs/estimate.ts";
import { FORMULA, type FeeVersion } from "../costs/schedule.ts";
import type { CostResult } from "../costs/types.ts";
import type { Eligibility } from "../ev/signal.ts";
import type { CorrelationModel } from "../exposure/correlation-model.ts";
import { limitsAt, type Limits } from "../risk/policy.ts";
import type { RiskSettings } from "../sizing/settings.ts";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import type { ApprovedReturn, Candidate, OptimizerInput } from "./optimizer.ts";
import type { IntelEvent, IntelPosition } from "./types.ts";

export const AS_OF = Date.parse("2026-12-20T15:00:00Z");
export const DAY = 86_400_000;
export const CAPITAL = 10_000;

export const event = (
  eventId: string,
  league: string,
  probabilities: readonly number[] | null,
  over: Partial<IntelEvent> = {},
): IntelEvent => ({
  eventId,
  league,
  home: `${league}:${eventId}:H`,
  away: `${league}:${eventId}:A`,
  week: "slate 1",
  outcomes: probabilities?.length === 3 ? ["home", "draw", "away"] : ["home", "away"],
  probabilities,
  ...over,
});

/** A two-way NFL game, a three-way soccer match, and two-way games in two more leagues. */
export const EVENTS: IntelEvent[] = [
  event("g1", "nfl", [0.6, 0.4]),
  event("g2", "nfl", [0.5, 0.5]),
  event("m1", "epl", [0.45, 0.27, 0.28]),
  event("b1", "nba", [0.55, 0.45]),
  event("h1", "nhl", [0.5, 0.5]),
];

let seq = 0;
export const pos = (over: Partial<IntelPosition> = {}): IntelPosition => {
  seq += 1;
  const outcome = over.outcome ?? "home";
  const eventId = over.eventId ?? "g1";
  return {
    id: `p${String(seq)}`,
    accountType: "paper",
    accountId: "paper-1",
    venue: "polymarket",
    contractId: `${eventId}:${outcome}:${over.side ?? "yes"}:${over.venue ?? "polymarket"}`,
    eventId,
    outcome,
    side: "yes",
    teamKey: outcome === "draw" ? null : `${eventId}:${outcome}`,
    contracts: 100,
    costUsd: 50,
    openedAt: AS_OF - 30 * DAY,
    ...over,
  };
};

const est = (rho: number, small = false) => ({
  pairs: small ? 20 : 5000,
  raw: rho,
  lambda: 1,
  rho,
  ci: { lo: rho - 0.02, hi: rho + 0.02 },
  small,
});
export const model = (sameWeek: number, small = false): CorrelationModel => ({
  version: 9,
  fittedAt: 0,
  data: { source: "synthetic", seasons: [2025], games: 272, from: "a", to: "b" },
  estimates: { same_team: est(0.3), same_week: est(sameWeek, small), other: est(0) },
});

export const FEES: FeeVersion = {
  version: 1,
  validFrom: 0,
  retrievedAt: 0,
  summary: "synthetic schedule for tests",
  sources: [],
  feeTypes: {
    synthetic: {
      formula: FORMULA,
      takerRate: 0.05,
      exponent: 1,
      takerOnly: true,
      makerRate: 0,
      roundDecimals: 5,
      minFeeUsd: 0.00001,
    },
  },
  other: [],
  assumptions: ["synthetic"],
  review: "reviewed",
};

const lv = (rows: [number, number][]): BookLevel[] =>
  rows.map(([p, s]) => level(p.toFixed(2), String(s))).filter((l): l is BookLevel => l !== null);

/**
 * The costs module's estimate against a synthetic book: half the depth at
 * the ask, half one cent higher.
 */
export const costsAt =
  (ask: number, depth = 20_000, feeType: string | null = "synthetic") =>
  (contracts: number): CostResult =>
    estimateCosts({
      venue: "synthetic",
      contractId: "c",
      side: "buy",
      orderType: "taker",
      path: "hold_to_settlement",
      size: contracts,
      asOf: AS_OF,
      book: makeBook(
        lv([[ask - 0.02, depth]]),
        lv([
          [ask, depth / 2],
          [ask + 0.01, depth / 2],
        ]),
      ),
      versions: [FEES],
      feeType,
      priceRisk: null,
    });

export const SIGNAL = { signal: "synthetic-model", version: "v1" } as const;
/** A made-up eligibility list with one approved signal. Not the committed list. */
export const APPROVED: Eligibility = [
  {
    ...SIGNAL,
    decision: "every decision time",
    status: "approved",
    segments: ["all"],
  },
];

export const edge = (pCentral: number, spread = 0.02): ApprovedReturn => ({
  ...SIGNAL,
  decision: "early",
  segment: "all",
  pCentral,
  p25: pCentral - spread,
  p10: pCentral - 2 * spread,
});

export const candidate = (over: Partial<Candidate> = {}): Candidate => {
  const eventId = over.eventId ?? "g1";
  const outcome = over.outcome ?? "home";
  const venue = over.venue ?? "polymarket";
  return {
    id: `${eventId}-${outcome}-${venue}`,
    contractId: `${eventId}:${outcome}:yes:${venue}`,
    venue,
    eventId,
    outcome,
    side: "yes",
    teamKey: outcome === "draw" ? null : `${eventId}:${outcome}`,
    minContracts: 5,
    venueMaxContracts: null,
    venuePositionLimit: null,
    liquidityLabel: "adequate",
    capacityContracts: 5000,
    settlesAt: AS_OF + 2 * DAY,
    costs: costsAt(0.6),
    expectedReturn: edge(0.7),
    ...over,
  };
};

/** The committed risk policy's limits at the fixture's as_of, read through the risk module. */
export const POLICY_LIMITS = limitsAt(AS_OF);

export const settingsFor = (l: Limits, over: Partial<RiskSettings> = {}): RiskSettings => ({
  mode: "sized",
  kellyFraction: 0.25,
  conservativePercentile: 25,
  totalKellyBudget: l.totalKellyBudget ?? 1,
  maxPctPerPosition: l.maxPctPerPosition,
  maxPctPerGame: l.maxPctPerGame,
  maxPctPerTeam: l.maxPctPerTeam,
  maxPctPerDay: l.maxPctPerDay,
  maxPctPerWeek: l.maxPctPerWeek,
  maxPctNflExposure: l.maxPctNflExposure,
  minNetEvPerDollar: 0,
  allowThin: false,
  maxKellyStake: l.maxKellyStake ?? 1,
  ...over,
});

export const input = (over: Partial<OptimizerInput> = {}): OptimizerInput => ({
  asOf: AS_OF,
  accountType: "paper",
  capitalUsd: CAPITAL,
  availableUsd: CAPITAL,
  existing: [],
  events: EVENTS,
  candidates: [candidate()],
  settings: settingsFor(over.limits ?? POLICY_LIMITS),
  limits: POLICY_LIMITS,
  eligibility: APPROVED,
  risk: { simulations: 4000 },
  ...over,
});

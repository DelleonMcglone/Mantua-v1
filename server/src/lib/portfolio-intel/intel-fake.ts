/**
 * THE TEST KIT. Synthetic fixtures for the portfolio-intelligence tests,
 * and the only caller of `registerForTestKit` (`context.ts`): the
 * injectable forms of the optimizer and the change analysis run only on
 * an input or a context built here. No file other than a test may import
 * this one; `review-fixes.test.ts` checks that. Nothing here is
 * real: the events, prices, books, fee schedule and the "approved" signal
 * are made up so the optimizer can be exercised. Production has no
 * approved signal (D-163).
 */

import { estimateCosts } from "../costs/estimate.ts";
import { FORMULA, type FeeVersion } from "../costs/schedule.ts";
import type { CostResult } from "../costs/types.ts";
import { parseEligibility, type Eligibility } from "../ev/signal.ts";
import { ELIGIBILITY_SCHEMA } from "../gate/eligibility.ts";
import type { CorrelationModel } from "../exposure/correlation-model.ts";
import { limitsAt, type Limits } from "../risk/policy.ts";
import type { RiskSettings } from "../sizing/settings.ts";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import type { InjectedAnalysisInput } from "./change-analysis.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import { input as specInput } from "../contract-spec/extract-fake.ts";
import type { PayoutRule } from "../scenarios/position-payout.ts";
import { registerForTestKit, type Context, type RiskState } from "./context.ts";
import type {
  AllocationRequest,
  ApprovedReturn,
  Candidate,
  CandidateRequest,
  OptimizerInput,
  SignalLoader,
} from "./optimizer-internal.ts";
import type { IntelEvent, IntelPosition } from "./types.ts";

export const AS_OF = Date.parse("2026-12-20T15:00:00Z");
export const DAY = 86_400_000;
export const CAPITAL = 10_000;
/** Every fixture event kicks off two days after as_of: the decision time is "early". */
export const KICKOFF = AS_OF + 2 * DAY;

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
  kickoffMs: KICKOFF,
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
/** A made-up model as a caller would send one: not the stored model, and not registered. */
export const strangeModel = (sameWeek: number, small = false): CorrelationModel => ({
  version: 9,
  fittedAt: 0,
  data: { source: "synthetic", seasons: [2025], games: 272, from: "a", to: "b" },
  estimates: { same_team: est(0.3), same_week: est(sameWeek, small), other: est(0) },
});
/** The same, registered as the test kit's, so it stands in for a stored model. */
export const model = (sameWeek: number, small = false): CorrelationModel =>
  registerForTestKit(strangeModel(sameWeek, small));

/** A risk state with no response on, as `riskStateAt` gives it. */
export const calm = (asOf = AS_OF, drawdownPct = 0): RiskState => ({
  state: "none active",
  asOf,
  drawdownPct,
});

const SPEC = extractPolymarketSpec(specInput("moneyline", "Bills"));
/** A stored payout rule for one side of an event: a moneyline that counts overtime and pays half on a tie. */
export const ruleFor = (
  eventId: string,
  outcome: string,
  seasonType: "REG" | "POST" = "POST",
): PayoutRule => ({
  seasonType,
  spec: {
    ...SPEC,
    identity: {
      ...SPEC.identity,
      canonicalGameId: eventId,
      homeTeamKey: `${eventId}:home`,
      awayTeamKey: `${eventId}:away`,
      outcome: { kind: "winner", teamKey: `${eventId}:${outcome}` },
    },
  },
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
    rule: ruleFor(eventId, outcome),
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

/** An engine input with made-up limits, settings and list, registered as the test kit's so the injectable forms accept it. */
export const input = (over: Partial<OptimizerInput> = {}): OptimizerInput =>
  registerForTestKit(rawInput(over));
const rawInput = (over: Partial<OptimizerInput>): OptimizerInput => ({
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

/** A made-up eligibility document in the committed file's shape, with one approved signal. `parseEligibility` accepts it as it stands. */
export const eligibilityDoc = (over: Record<string, unknown> = {}, approvedModels = 1) => ({
  schema: ELIGIBILITY_SCHEMA,
  approvedModels,
  signals: [
    {
      ...SIGNAL,
      decision: "early",
      segments: ["all"],
      status: "approved",
      integrity: "clean",
      vaultVerdict: "adds information beyond market",
      kind: "independent",
      ...over,
    },
  ],
});

/** A made-up context: the committed limits, sized settings, and a list read through `parseEligibility`. Not the committed context. */
export const contextFor = (doc: unknown, over: Partial<Context> = {}): Context =>
  registerForTestKit({
    limits: POLICY_LIMITS,
    settings: settingsFor(over.limits ?? POLICY_LIMITS),
    eligibility: parseEligibility(doc),
    ...over,
  });

/** A change-analysis input carrying its own limits, registered as the test kit's. */
export const analysisInput = (i: InjectedAnalysisInput): InjectedAnalysisInput =>
  registerForTestKit(i);

/** A made-up stored forecast of the synthetic signal: P(home) 0.70, read a minute before as_of. */
export const loader =
  (over: Record<string, unknown> = {}, calls: string[] = []): SignalLoader =>
  (signal, gameId, asOf) => {
    calls.push(gameId);
    return Promise.resolve({
      source: "signal" as const,
      signal,
      version: SIGNAL.version,
      pHome: 0.7,
      samples: [0.66, 0.68, 0.69, 0.7, 0.71, 0.72, 0.74],
      evidence: true,
      asOf: asOf - 60_000,
      ...over,
    });
  };

/** A candidate as the readers give it: the contract's facts, rule and costs, no expected return. */
export const candidateRequest = (over: Partial<Candidate> = {}): CandidateRequest => {
  const { expectedReturn: _dropped, ...rest } = candidate(over);
  return rest;
};

export const request = (over: Partial<AllocationRequest> = {}): AllocationRequest => ({
  asOf: AS_OF,
  accountType: "paper",
  capitalUsd: CAPITAL,
  availableUsd: CAPITAL,
  existing: [],
  events: EVENTS,
  candidates: [candidateRequest()],
  loadSignal: loader(),
  ...over,
});

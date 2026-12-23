/**
 * PORT-03 / PORT-05 — the allocation engine and its injectable forms.
 *
 * INTERNAL. This file is not the optimizer's public surface. Production
 * code calls `optimizeAllocation` in `optimizer.ts` (and
 * `probabilitySensitivity` in `sensitivity.ts`), which read the risk
 * policy, the sizing settings and the eligibility list themselves and
 * accept none of them from a caller.
 *
 * The forms exported here that take limits, settings or an eligibility
 * list as arguments (`allocateInjected`, `sensitivityInjected`, and
 * `resolveInput` / `allocateFrom` / `sensitivityFrom` when handed a
 * context that `committedContext` did not build) exist for the tests
 * only. They run only on an input or a context that the test kit
 * (`intel-fake.ts`) registered through the registration function in
 * `context.ts`,
 * and throw on anything else.
 *
 * That is a static, reviewable control and not a runtime barrier against
 * a deliberate deep import: nothing here reads the environment, and code
 * that chose to import the kit or the registration function could run
 * these forms. What stops it is the import graph, which a test
 * (`review-fixes.test.ts`) checks: no file under server/src other than a
 * test or the kit may import this file (the two entry points excepted) or
 * the kit, or name the registration function.
 *
 * Two gates stand between a candidate and a stake:
 *   1. `resolveInput` gives a candidate an expected return only from
 *      `eligibleProbability` (`ev/signal.ts`): the list must approve
 *      exactly one signal for the decision time, which is derived from
 *      as_of and the event's kickoff; the loader's output must carry that
 *      signal, version and evidence and be no later than as_of. Anything a
 *      caller declares about a candidate's signal, decision time, segment
 *      or probabilities is dropped.
 *   2. the engine checks the resolved return against the list again
 *      (`approvalOf`), with the decision time derived the same way.
 *
 * Method: a greedy allocation in rank order, then a proportional
 * scale-back for scenario risk.
 *   1. Screen. A candidate is left out, with its reason, when it has no
 *      approved return, its event cannot be simulated, its inputs are
 *      malformed (a size cap that is not a finite number, no team on a
 *      side that pays on one), its liquidity label is not allowed, its
 *      capital would be locked longer than the caller allows, the costs
 *      module cannot price it, it would offset a position already held on
 *      its event, or a better candidate on the same event was kept (one
 *      exposure per event).
 *   2. Rank by conservative net expected value per dollar (the payout
 *      probability at the settings' conservative percentile, less the net
 *      effective price from the costs module) and, in that order, give
 *      each the largest whole number of contracts that passes every test:
 *      the fractional Kelly stake (`sizing/kelly.ts`), positive
 *      conservative net value after costs at that size, the venue's and
 *      liquidity's contract caps, and every hard limit `constraints.ts`
 *      checks, with the stakes already given counted in.
 *   3. If the policy sets a weekly risk budget and the conservative
 *      bad-week loss of the whole portfolio (`scenario-risk.ts`, at the
 *      policy's percentile) is over it, scale every new stake down by one
 *      factor until it fits. Each reduced size passes the Kelly and
 *      positive-value tests again or is dropped.
 *   4. Check every hard limit again on the final numbers. An allocation
 *      that fails is not returned.
 *
 * Refused outright, before anything is sized: a policy limit the checker
 * cannot evaluate (`constraints.ts` `unevaluatedLimits`), limits or
 * settings that are not numbers, a bad-week percentile outside (0, 0.5],
 * a malformed held position, an event named twice, and anything that
 * throws while the risk is computed.
 *
 * Limits of the method: greedy is not a global optimum when several
 * limits bind at once; it never proposes a hedge or a sale; the per-game
 * limit counts gross cost, so offsetting positions get no credit; one
 * period only; an approved signal's home probability is used for
 * two-outcome events only, the away side taken as one minus it. Pure and
 * deterministic; no order is placed or prepared.
 */

import { seededRandom } from "../calibration/random.ts";
import type { CostResult } from "../costs/types.ts";
import type { Probability } from "../ev/evaluate.ts";
import {
  approvedSignal,
  decisionOf,
  eligibleProbability,
  type Decision,
  type Eligibility,
} from "../ev/signal.ts";
import type { LiquidityLabel } from "../liquidity/label.ts";
import type { Limits } from "../risk/policy.ts";
import type { ActiveResponse } from "../risk/responses.ts";
import { normalFrom } from "../scenarios/gaussian.ts";
import { kellyStake } from "../sizing/kelly.ts";
import type { RiskSettings } from "../sizing/settings.ts";
import { quantile } from "../uncertainty/summarize.ts";
import {
  hardLimits,
  limitsProblem,
  unevaluatedLimits,
  violations,
  type HardLimit,
} from "./constraints.ts";
import { isCommitted, isTestKitObject, type Context } from "./context.ts";
import {
  duplicateEventId,
  eventGroups,
  positionProblem,
  unpricedReason,
  type Models,
} from "./dependency.ts";
import {
  badWeekLossUsd,
  jointRisk,
  summaryOf,
  type JointRisk,
  type RiskOptions,
  type RiskSummary,
} from "./scenario-risk.ts";
import {
  ADVISORY_NOTE,
  cmp,
  r2,
  r4,
  type AccountType,
  type IntelEvent,
  type IntelPosition,
} from "./types.ts";

export const NO_SIGNAL_REASON =
  "no approved signal (D-163): the market consensus is the baseline, not a signal, so there is no expected return to allocate to";
export const METHOD =
  "greedy allocation in rank order of conservative net expected value per dollar, capped by fractional Kelly and every hard limit, then a proportional scale-back to the weekly risk budget";

/** An expected return, with the marker that says which approved signal it came from. */
export interface ApprovedReturn {
  signal: string;
  version: string;
  decision: Decision;
  segment: string;
  /** The payout probability of the contract side: central, 25th and 10th percentile. */
  pCentral: number;
  p25: number;
  p10: number;
}

/** What a caller describes of a candidate. It holds no expected return: that is never the caller's to give. */
export interface CandidateRequest {
  id: string;
  contractId: string;
  venue: string;
  eventId: string;
  outcome: string;
  side: "yes" | "no";
  teamKey: string | null;
  payoutBy?: Readonly<Record<string, number>>;
  /** The venue's smallest size, in contracts. */
  minContracts: number;
  /** The venue's largest single size and position limit (Task 013); null when it publishes none. */
  venueMaxContracts: number | null;
  venuePositionLimit: number | null;
  liquidityLabel: LiquidityLabel;
  /** Task 017's conservative capacity, contracts. */
  capacityContracts: number;
  /** When the contract settles and the stake is released; null when not known. */
  settlesAt: number | null;
  /** The costs module's estimate at a size (`costs/estimate.ts`): the only source of costs. */
  costs: (contracts: number) => CostResult;
}

/** The engine's candidate: the request plus the return `resolveInput` gave it (tests build it by hand). */
export interface Candidate extends CandidateRequest {
  /** Null: no signal. A value is used only when the eligibility list approves its signal for the derived decision time. */
  expectedReturn: ApprovedReturn | null;
}

/** The engine's input. Limits, settings and the list are arguments here: internal, for the tests only. */
export interface OptimizerInput {
  asOf: number;
  accountType: AccountType;
  capitalUsd: number;
  availableUsd: number;
  existing: readonly IntelPosition[];
  events: readonly IntelEvent[];
  candidates: readonly Candidate[];
  /** Task 018's settings in force, with the policy's active responses applied. */
  settings: RiskSettings;
  /** The risk policy's limits in force (`limitsAt`). */
  limits: Limits & { policyVersion?: number };
  /** The Task 011 eligibility list (`readEligibility`). */
  eligibility: Eligibility;
  models?: Models;
  /** The caller's longest acceptable lock-up; null or absent: no bound. */
  maxLockupDays?: number | null;
  /** The seed, and (tests only) fewer paths than the default, never below the floor. The percentile is the policy's. */
  risk?: RiskOptions & { simulations?: number };
}

/** A loader of a signal's stored forecast (`eligibleProbability`'s). It cannot confer eligibility on its own output. */
export type SignalLoader = (
  signal: string,
  gameId: string,
  asOf: number,
) => Promise<Probability | null>;

/** What the public entry points take. No limits, no settings, no eligibility list, no expected return. */
export interface AllocationRequest {
  asOf: number;
  accountType: AccountType;
  capitalUsd: number;
  availableUsd: number;
  existing: readonly IntelPosition[];
  /** Each with its kickoff: an event without one has no decision time and no signal. */
  events: readonly IntelEvent[];
  candidates: readonly CandidateRequest[];
  /** The risk policy's responses in force for the account (`risk/responses-read.ts` `riskResponsesAt`); empty when none is on. */
  responses: readonly ActiveResponse[];
  models?: Models;
  maxLockupDays?: number | null;
  /** The simulation seed: the only risk option a caller has. */
  seed?: number;
  /** Reads the approved signal's stored forecast; without it no candidate has a return. */
  loadSignal?: SignalLoader;
}

export interface AdviceLine {
  candidateId: string;
  contractId: string;
  venue: string;
  eventId: string;
  outcome: string;
  side: "yes" | "no";
  contracts: number;
  /** Cash paid: the fill plus every cost on top of it, rounded up to the cent. */
  stakeUsd: number;
  pctOfCapital: number;
  pricePerContract: number;
  /** The venue's fees only. */
  feesUsd: number;
  /** The costs module's other costs on top of the fill price (delay and other): not fees. */
  otherCostsUsd: number;
  approvedSignal: string;
  centralProbability: number;
  conservativeProbability: number;
  expectedNetUsd: { central: number; conservative: number };
  /** What stopped the size from being larger. */
  bindingConstraint: string;
  lockupDays: number | null;
}

export interface AllocationAdvice {
  kind: "advisory";
  /** Always false: this is data for a person or an agent to read, not something that can be sent to a venue. */
  executable: false;
  status: "allocated" | "no_action" | "refused";
  reasons: string[];
  asOf: number;
  accountType: AccountType;
  policyVersion: number | null;
  method: string;
  allocations: AdviceLine[];
  leftOut: { candidateId: string; reason: string }[];
  bindingConstraints: { constraint: string; candidates: string[] }[];
  totals: {
    stakeUsd: number;
    pctOfCapital: number;
    feesUsd: number;
    otherCostsUsd: number;
    expectedNetUsd: { central: number; conservative: number };
    capitalDaysLocked: number | null;
    longestLockupDays: number | null;
  };
  /** Every hard limit with the allocation counted in. */
  limits: HardLimit[];
  comparison: {
    /** Nothing is traded: the existing positions held to settlement. */
    noAction: RiskSummary;
    /** The existing portfolio. In this one-period model it is the no-action baseline. */
    current: RiskSummary;
    proposed: RiskSummary;
    note: string;
  };
  uncertainty: string[];
  note: string;
}

const DAY = 86_400_000;
const upCent = (x: number): number => Math.ceil(x * 100 - 1e-7) / 100 + 0;
const COMPARISON_NOTE =
  "No action and current are the same holdings: this is a one-period model, so doing nothing is holding what is held. Risk figures use market probabilities and assume no edge.";
const EMPTY: RiskSummary = {
  positions: 0,
  costUsd: 0,
  expectedPnlAtMarketUsd: null,
  worstCaseUsd: 0,
  badWeekCentralUsd: 0,
  badWeekConservativeUsd: 0,
  expectedShortfallConservativeUsd: 0,
  probabilityOfLoss: 0,
};
const text = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The injectable forms run only on what the test kit registered (the registration function in `context.ts`). */
function assertTestKit(o: object, what: string): void {
  if (!isTestKitObject(o))
    throw new Error(
      `${what} takes its limits, settings or eligibility list as arguments and runs only on an object the test kit registered: use optimizeAllocation in optimizer.ts`,
    );
}

/**
 * An advice that sizes nothing because the request could not be analysed.
 * @param head what is known of the request
 * @param reasons why
 */
export function refusedAdvice(
  head: { asOf: number; accountType: AccountType; policyVersion?: number | null },
  reasons: string[],
): AllocationAdvice {
  return {
    kind: "advisory",
    executable: false,
    status: "refused",
    reasons,
    asOf: head.asOf,
    accountType: head.accountType,
    policyVersion: head.policyVersion ?? null,
    method: METHOD,
    allocations: [],
    leftOut: [],
    bindingConstraints: [],
    totals: {
      stakeUsd: 0,
      pctOfCapital: 0,
      feesUsd: 0,
      otherCostsUsd: 0,
      expectedNetUsd: { central: 0, conservative: 0 },
      capitalDaysLocked: null,
      longestLockupDays: null,
    },
    limits: [],
    comparison: { noAction: EMPTY, current: EMPTY, proposed: EMPTY, note: COMPARISON_NOTE },
    uncertainty: [],
    note: ADVISORY_NOTE,
  };
}

/**
 * Whether a candidate's expected return may be used. The decision time is
 * derived from as_of and the event's kickoff: the return's own label must
 * agree with it and is never taken on trust.
 * @param c the candidate
 * @param list the eligibility list
 * @param when as_of and the event's kickoff (null or absent: none known)
 * @returns the approved identity, or the reason there is none
 */
export function approvalOf(
  c: Pick<Candidate, "expectedReturn">,
  list: Eligibility,
  when: { asOf: number; kickoffMs: number | null | undefined },
): { approved: true; identity: string } | { approved: false; reason: string } {
  const er = c.expectedReturn;
  if (!er) return { approved: false, reason: NO_SIGNAL_REASON };
  const { asOf, kickoffMs } = when;
  if (kickoffMs == null || !Number.isSafeInteger(asOf) || !Number.isSafeInteger(kickoffMs))
    return {
      approved: false,
      reason: `its event has no kickoff time, so the decision time is not known: ${NO_SIGNAL_REASON}`,
    };
  if (asOf >= kickoffMs)
    return {
      approved: false,
      reason: `its event has kicked off, and no signal is used in play: ${NO_SIGNAL_REASON}`,
    };
  const decision = decisionOf(asOf, kickoffMs);
  const entry = approvedSignal(list, decision, er.segment);
  if (er.decision !== decision || entry?.signal !== er.signal || entry.version !== er.version)
    return {
      approved: false,
      reason: `${er.signal}@${er.version} is not approved on the eligibility list for ${decision} (the decision time at as_of), segment ${er.segment}: ${NO_SIGNAL_REASON}`,
    };
  const ps = [er.p10, er.p25, er.pCentral];
  if (
    ps.some((p) => !Number.isFinite(p) || p <= 0 || p >= 1) ||
    er.p10 > er.p25 ||
    er.p25 > er.pCentral
  )
    return {
      approved: false,
      reason:
        "the expected return's probabilities are not usable (each must be between 0 and 1, with the 10th percentile ≤ the 25th ≤ the central)",
    };
  return { approved: true, identity: `${er.signal}@${er.version}` };
}

/** Why the settings cannot be used, or null. */
function settingsProblem(s: RiskSettings): string | null {
  const share = (x: unknown): boolean =>
    typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1;
  // the types say these cannot fail; the checks are for input that does not honour its type
  const mode: string = s.mode;
  const percentile: number = s.conservativePercentile;
  if (mode !== "sized" && mode !== "no_trades") return "the sizing mode is not a known mode";
  if (!share(s.kellyFraction)) return "the Kelly fraction is not a number between 0 and 1";
  if (percentile !== 25 && percentile !== 10)
    return "the conservative percentile is neither 25 nor 10";
  if (!(Number.isFinite(s.minNetEvPerDollar) && s.minNetEvPerDollar >= 0))
    return "the smallest net expected value per dollar is not a number of zero or more";
  if (!share(s.maxKellyStake)) return "the largest Kelly stake is not a number between 0 and 1";
  if (typeof s.allowThin !== "boolean") return "the thin-liquidity switch is not yes or no";
  return null;
}

/** Why a candidate's own fields cannot be used, or null. */
function candidateProblem(c: Candidate, e: IntelEvent): string | null {
  const cap = (x: unknown): boolean =>
    typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= Number.MAX_SAFE_INTEGER;
  const side: string = c.side;
  if (side !== "yes" && side !== "no") return "its side is neither yes nor no";
  if (!(Number.isSafeInteger(c.minContracts) && c.minContracts >= 1))
    return "its smallest size is not a whole number of contracts";
  if (!cap(c.capacityContracts))
    return "its liquidity capacity is not a finite number of contracts";
  if (c.venueMaxContracts !== null && !cap(c.venueMaxContracts))
    return "its venue maximum size is not a finite number of contracts";
  if (c.venuePositionLimit !== null && !cap(c.venuePositionLimit))
    return "its venue position limit is not a finite number of contracts";
  if (c.settlesAt !== null && !Number.isFinite(c.settlesAt))
    return "its settlement time is not a time";
  if (c.payoutBy && Object.values(c.payoutBy).some((x) => !(Number.isFinite(x) && x >= 0)))
    return "one of its payouts is not a number of zero or more";
  if (c.teamKey !== null && (typeof c.teamKey !== "string" || c.teamKey.trim() === ""))
    return "its team key is neither a name nor null";
  // only a middle outcome of three or more (a draw, a tie) pays on no team
  const k = e.outcomes.indexOf(c.outcome);
  const middle = e.outcomes.length >= 3 && k > 0 && k < e.outcomes.length - 1;
  if (c.teamKey === null && !middle)
    return "it names no team on a side that pays on one, so the per-team limit cannot be checked";
  return null;
}

interface Sized {
  c: Candidate;
  identity: string;
  p: number;
  contracts: number;
  price: number;
  stakeUsd: number;
  feesUsd: number;
  otherCostsUsd: number;
  binding: string;
}

/** The engine. Not exported: reached through `allocateInjected` (tests) or a resolved request. */
function allocate(i: OptimizerInput): AllocationAdvice {
  try {
    return allocateUnguarded(i);
  } catch (e) {
    // nothing that throws may leave as an allocation
    return refusedAdvice(
      { asOf: i.asOf, accountType: i.accountType, policyVersion: i.limits.policyVersion ?? null },
      [`the inputs could not be analysed, so nothing is sized: ${text(e)}`],
    );
  }
}

function allocateUnguarded(i: OptimizerInput): AllocationAdvice {
  const models = i.models ?? new Map();
  const leftOut: AllocationAdvice["leftOut"] = [];
  const out = (c: Candidate, reason: string) => leftOut.push({ candidateId: c.id, reason });
  // the percentile is the policy's and nothing else: no option can replace it
  const riskOf = (ps: readonly IntelPosition[]) =>
    jointRisk(ps, i.events, models, {
      percentile: i.limits.badWeekPercentile,
      ...(i.risk?.seed === undefined ? {} : { seed: i.risk.seed }),
      ...(i.risk?.simulations === undefined ? {} : { simulations: i.risk.simulations }),
    });
  const finish = (
    status: AllocationAdvice["status"],
    reasons: string[],
    sized: readonly Sized[],
    before: JointRisk | null,
    after: JointRisk | null,
    limits: HardLimit[],
  ): AllocationAdvice => {
    const added = sized.map((s) => positionOf(i, s.c, s.contracts, s.stakeUsd));
    const current = before ? summaryOf(i.existing, before) : EMPTY;
    const lines: AdviceLine[] = sized.map((s) => {
      const er = s.c.expectedReturn;
      const days = s.c.settlesAt === null ? null : r2(Math.max(s.c.settlesAt - i.asOf, 0) / DAY);
      return {
        candidateId: s.c.id,
        contractId: s.c.contractId,
        venue: s.c.venue,
        eventId: s.c.eventId,
        outcome: s.c.outcome,
        side: s.c.side,
        contracts: s.contracts,
        stakeUsd: s.stakeUsd,
        pctOfCapital: r4(s.stakeUsd / i.capitalUsd),
        pricePerContract: r4(s.price),
        feesUsd: r2(s.feesUsd),
        otherCostsUsd: r2(s.otherCostsUsd),
        approvedSignal: s.identity,
        centralProbability: r4(er?.pCentral ?? 0),
        conservativeProbability: r4(s.p),
        expectedNetUsd: {
          central: r2(s.contracts * (er?.pCentral ?? 0) - s.stakeUsd),
          conservative: r2(s.contracts * s.p - s.stakeUsd),
        },
        bindingConstraint: s.binding,
        lockupDays: days,
      };
    });
    const stake = r2(lines.reduce((a, x) => a + x.stakeUsd, 0));
    const days = lines.map((x) => x.lockupDays);
    const known = days.every((d): d is number => d !== null);
    const names = [...new Set(lines.map((x) => x.bindingConstraint))].sort(cmp);
    return {
      kind: "advisory",
      executable: false,
      status,
      reasons,
      asOf: i.asOf,
      accountType: i.accountType,
      policyVersion: i.limits.policyVersion ?? null,
      method: METHOD,
      allocations: lines,
      leftOut: [...leftOut].sort((a, b) => cmp(a.candidateId, b.candidateId)),
      bindingConstraints: names.map((constraint) => ({
        constraint,
        candidates: lines
          .filter((x) => x.bindingConstraint === constraint)
          .map((x) => x.candidateId),
      })),
      totals: {
        stakeUsd: stake,
        pctOfCapital: i.capitalUsd > 0 ? r4(stake / i.capitalUsd) : 0,
        feesUsd: r2(lines.reduce((a, x) => a + x.feesUsd, 0)),
        otherCostsUsd: r2(lines.reduce((a, x) => a + x.otherCostsUsd, 0)),
        expectedNetUsd: {
          central: r2(lines.reduce((a, x) => a + x.expectedNetUsd.central, 0)),
          conservative: r2(lines.reduce((a, x) => a + x.expectedNetUsd.conservative, 0)),
        },
        capitalDaysLocked:
          known && lines.length > 0
            ? r2(lines.reduce((a, x) => a + x.stakeUsd * (x.lockupDays ?? 0), 0))
            : null,
        longestLockupDays: known && lines.length > 0 ? Math.max(...days) : null,
      },
      limits,
      comparison: {
        noAction: current,
        current,
        proposed: after ? summaryOf([...i.existing, ...added], after) : current,
        note: COMPARISON_NOTE,
      },
      uncertainty: (after ?? before)?.flags ?? [],
      note: ADVISORY_NOTE,
    };
  };
  const refuse = (reason: string) => finish("refused", [reason], [], null, null, []);

  // refusals: inputs that cannot be analysed at all
  if (!Number.isSafeInteger(i.asOf)) return refuse("as_of is not a time in whole milliseconds");
  const wrong = i.existing.find((p) => p.accountType !== i.accountType);
  if (wrong)
    return refuse(
      `${wrong.id} is a ${wrong.accountType} position: paper and live are never combined in one allocation`,
    );
  if (!(Number.isFinite(i.capitalUsd) && i.capitalUsd > 0) || !Number.isFinite(i.availableUsd))
    return refuse("capital is not a positive dollar amount");
  if (new Set(i.candidates.map((c) => c.id)).size !== i.candidates.length)
    return refuse("two candidates share an id");
  const dup = duplicateEventId(i.events);
  if (dup !== null)
    return refuse(`the event list names ${dup} more than once: which entry is meant is not known`);
  const malformed = i.existing.map(positionProblem).find((x) => x !== null);
  if (malformed != null) return refuse(`a held position cannot be read (${malformed})`);
  const badLimits = limitsProblem(i.limits);
  if (badLimits !== null) return refuse(badLimits);
  const blind = unevaluatedLimits(i.limits);
  if (blind.length > 0)
    return refuse(
      `the risk policy sets a limit this optimizer cannot evaluate (${blind.join(", ")}): nothing is sized rather than sized without it`,
    );
  const badSettings = settingsProblem(i.settings);
  if (badSettings !== null) return refuse(badSettings);
  if (i.maxLockupDays != null && !(Number.isFinite(i.maxLockupDays) && i.maxLockupDays >= 0))
    return refuse("the longest acceptable lock-up is not a number of days of zero or more");

  const byId = new Map(i.events.map((e) => [e.eventId, e]));
  const whenOf = (c: Candidate) => ({ asOf: i.asOf, kickoffMs: byId.get(c.eventId)?.kickoffMs });
  const before = riskOf(i.existing);
  const lossBefore = badWeekLossUsd(before);
  const limitsFor = (added: readonly IntelPosition[], loss: number | null) =>
    hardLimits({
      asOf: i.asOf,
      capitalUsd: i.capitalUsd,
      availableUsd: Math.max(i.availableUsd, 0),
      existing: i.existing,
      added,
      limits: i.limits,
      badWeekLossUsd: loss,
      badWeekLossBeforeUsd: lossBefore,
    });
  const nothing = (reasons: string[]) =>
    finish("no_action", reasons, [], before, before, limitsFor([], lossBefore));

  // 1. screen
  const s = i.settings;
  const approved: { c: Candidate; identity: string; p: number }[] = [];
  /** A declared return on an event that is not in the list: the missing event is the reason, not the signal. */
  const orphan = (c: Candidate) => c.expectedReturn !== null && !byId.has(c.eventId);
  for (const c of [...i.candidates].sort((a, b) => cmp(a.id, b.id))) {
    const e = byId.get(c.eventId);
    const why = unpricedReason(e);
    const a = approvalOf(c, i.eligibility, whenOf(c));
    if (!orphan(c) && (!a.approved || !c.expectedReturn)) {
      out(c, a.approved ? NO_SIGNAL_REASON : a.reason);
      continue;
    }
    if (!a.approved || !c.expectedReturn) {
      out(c, `its event cannot be simulated (${why ?? ""}), so its scenario risk is unknown`);
      continue;
    }
    if (why !== null || !e?.outcomes.includes(c.outcome)) {
      out(
        c,
        `its event cannot be simulated (${why ?? "the outcome is not one of the event's"}), so its scenario risk is unknown`,
      );
      continue;
    }
    const broken = candidateProblem(c, e);
    if (broken !== null) {
      out(c, broken);
      continue;
    }
    if (c.liquidityLabel === "not tradeable" || (c.liquidityLabel === "thin" && !s.allowThin)) {
      out(c, `liquidity is ${c.liquidityLabel}`);
      continue;
    }
    if (i.maxLockupDays != null) {
      if (c.settlesAt === null) {
        out(c, "its settlement time is not known, so the lock-up cannot be bounded");
        continue;
      }
      if (c.settlesAt - i.asOf > i.maxLockupDays * DAY) {
        out(c, `capital would be locked for more than ${String(i.maxLockupDays)} days`);
        continue;
      }
    }
    const held = i.existing.find(
      (p) => p.eventId === c.eventId && (p.outcome !== c.outcome || p.side !== c.side),
    );
    if (held) {
      out(c, `would offset the position already held on ${held.outcome} in this event`);
      continue;
    }
    approved.push({
      c,
      identity: a.identity,
      p: s.conservativePercentile === 25 ? c.expectedReturn.p25 : c.expectedReturn.p10,
    });
  }
  if (approved.length === 0) {
    const none = i.candidates.every(
      (c) => !orphan(c) && !approvalOf(c, i.eligibility, whenOf(c)).approved,
    );
    return nothing(
      i.candidates.length === 0
        ? ["no candidates were given"]
        : none
          ? [NO_SIGNAL_REASON]
          : ["no candidate passed the screens: see each one's reason"],
    );
  }
  if (s.mode === "no_trades")
    return nothing([
      "the sizing settings in force are in no-trades mode: every size is zero until the owner changes them",
    ]);
  if (s.policyStop) return nothing([s.policyStop]);

  // 2. rank, then size each in turn
  const quote = (c: Candidate, n: number) => {
    let k: CostResult;
    try {
      k = c.costs(n);
    } catch {
      // a costs estimate that throws is a size that cannot be priced
      return null;
    }
    if (!k.available || k.unfilledContracts > 0 || k.filledContracts !== n) return null;
    const amounts = [k.averagePrice, k.subtractPerContract, k.subtractUsd];
    if (amounts.some((x) => !(Number.isFinite(x) && x >= 0))) return null;
    // the cash that leaves: the fill plus everything on top, never less than the per-contract figure says
    const cash = Math.max(
      n * (k.averagePrice + k.subtractPerContract),
      n * k.averagePrice + k.subtractUsd,
    );
    const price = cash / n;
    if (!(price > 0 && price < 1)) return null;
    const fees = k.components
      .filter((x) => x.name === "fees" && !x.inFillPrice)
      .reduce((a, x) => a + x.usd, 0);
    if (!(Number.isFinite(fees) && fees >= 0)) return null;
    return {
      price,
      stakeUsd: upCent(cash),
      feesUsd: fees,
      otherCostsUsd: Math.max(k.subtractUsd - fees, 0),
    };
  };
  const evPerDollar = (p: number, price: number) => (p - price) / price;
  type Quoted = NonNullable<ReturnType<typeof quote>>;
  /** The value and Kelly tests at a size: the first one failed, or null. */
  const sizeProblem = (p: number, n: number, q: Quoted): string | null => {
    const ev = evPerDollar(p, q.price);
    if (!(ev > 0) || ev < s.minNetEvPerDollar) return "conservative net expected value after costs";
    const kelly =
      (s.kellyFraction *
        kellyStake({ p, c: q.price, pVoid: 0, notRefunded: 0 }, s.maxKellyStake) *
        i.capitalUsd) /
      q.price;
    // a Kelly stake that is not a number sizes nothing
    return n <= Math.floor(kelly + 1e-9) ? null : "fractional Kelly stake";
  };
  const ranked = approved
    .map((x) => {
      const q = quote(x.c, x.c.minContracts);
      return { ...x, key: q ? evPerDollar(x.p, q.price) : null };
    })
    .sort((a, b) => (b.key ?? -Infinity) - (a.key ?? -Infinity) || cmp(a.c.id, b.c.id));
  let sized: Sized[] = [];
  const addedOf = (xs: readonly Sized[]) =>
    xs.map((x) => positionOf(i, x.c, x.contracts, x.stakeUsd));
  const takenEvents = new Map<string, string>();
  for (const x of ranked) {
    const { c, p } = x;
    if (x.key === null) {
      out(c, "the costs module cannot price its smallest size");
      continue;
    }
    const taken = takenEvents.get(c.eventId);
    if (taken !== undefined) {
      out(c, `same event as ${taken}: one exposure per event, and the better one is used`);
      continue;
    }
    const heldContracts = i.existing
      .filter((h) => h.contractId === c.contractId)
      .reduce((a, h) => a + h.contracts, 0);
    const caps = [
      { name: "conservative liquidity capacity", n: Math.floor(c.capacityContracts) },
      ...(c.venueMaxContracts === null
        ? []
        : [{ name: "venue maximum size", n: Math.floor(c.venueMaxContracts) }]),
      ...(c.venuePositionLimit === null
        ? []
        : [{ name: "venue position limit", n: Math.floor(c.venuePositionLimit - heldContracts) }]),
    ].sort((a, b) => a.n - b.n);
    const upper = caps[0];
    const base = addedOf(sized);
    /** The first test a size fails, or null when it passes all of them. */
    const failing = (n: number): string | null => {
      if (!(n <= upper.n)) return upper.name;
      const q = quote(c, n);
      if (!q) return "book depth (the costs module cannot fill this size)";
      const own = sizeProblem(p, n, q);
      if (own !== null) return own;
      const bad = violations(limitsFor([...base, positionOf(i, c, n, q.stakeUsd)], null)).at(0);
      return bad ? `${bad.limit} (${bad.scope})` : null;
    };
    const first = failing(c.minContracts);
    if (first !== null) {
      out(c, `its smallest size does not pass: ${first}`);
      continue;
    }
    let lo = c.minContracts;
    let hi = Math.max(upper.n, lo);
    // every cap is a finite whole number here, so the search halves a finite range
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (failing(mid) === null) lo = mid;
      else hi = mid - 1;
    }
    const q = quote(c, lo);
    if (!q) {
      out(c, "the costs module cannot price the chosen size");
      continue;
    }
    sized.push({
      c,
      identity: x.identity,
      p,
      contracts: lo,
      price: q.price,
      stakeUsd: q.stakeUsd,
      feesUsd: q.feesUsd,
      otherCostsUsd: q.otherCostsUsd,
      binding: failing(lo + 1) ?? upper.name,
    });
    takenEvents.set(c.eventId, c.id);
  }
  if (sized.length === 0)
    return nothing(["no candidate could be sized within the limits: see each one's reason"]);

  // 3. the weekly risk budget, against the conservative bad-week loss
  const budget =
    i.limits.weeklyRiskBudgetPct === null ? null : i.limits.weeklyRiskBudgetPct * i.capitalUsd;
  const scaled = (f: number): Sized[] =>
    sized.flatMap((x) => {
      const n = Math.floor(x.contracts * f + 1e-9);
      const q = n >= x.c.minContracts ? quote(x.c, n) : null;
      // the reduced size is a new size: it passes the value and Kelly tests itself, or it is dropped
      return q && sizeProblem(x.p, n, q) === null
        ? [
            {
              ...x,
              contracts: n,
              price: q.price,
              stakeUsd: q.stakeUsd,
              feesUsd: q.feesUsd,
              otherCostsUsd: q.otherCostsUsd,
            },
          ]
        : [];
    });
  let after = riskOf([...i.existing, ...addedOf(sized)]);
  if (budget !== null && badWeekLossUsd(after) > budget + 1e-6) {
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 12; k += 1) {
      const mid = (lo + hi) / 2;
      if (badWeekLossUsd(riskOf([...i.existing, ...addedOf(scaled(mid))])) <= budget + 1e-6)
        lo = mid;
      else hi = mid;
    }
    const kept = scaled(lo);
    for (const x of sized)
      if (!kept.some((k) => k.c.id === x.c.id))
        out(x.c, "scaled out to keep the conservative bad-week loss within the weekly risk budget");
    sized = kept.map((x) => ({
      ...x,
      binding: "weekly risk budget (conservative bad-week loss)",
    }));
    after = riskOf([...i.existing, ...addedOf(sized)]);
    if (sized.length === 0 || badWeekLossUsd(after) > budget + 1e-6) {
      for (const x of sized) out(x.c, "the weekly risk budget leaves no room");
      return nothing([
        "the conservative bad-week loss leaves no room under the weekly risk budget for any new stake",
      ]);
    }
  }

  // 4. verify the final numbers against every hard limit
  const limits = limitsFor(addedOf(sized), badWeekLossUsd(after));
  const broken = violations(limits);
  if (broken.length > 0)
    return finish(
      "refused",
      [
        `the allocation failed its final check (${broken.map((b) => `${b.limit}: ${b.scope}`).join("; ")}), so none is returned`,
      ],
      [],
      before,
      before,
      limitsFor([], lossBefore),
    );
  return finish("allocated", [], sized, before, after, limits);
}

function positionOf(
  i: OptimizerInput,
  c: Candidate,
  contracts: number,
  stakeUsd: number,
): IntelPosition {
  return {
    id: `proposed:${c.id}`,
    accountType: i.accountType,
    accountId: "proposed",
    venue: c.venue,
    contractId: c.contractId,
    eventId: c.eventId,
    outcome: c.outcome,
    side: c.side,
    teamKey: c.teamKey,
    contracts,
    costUsd: stakeUsd,
    ...(c.payoutBy ? { payoutBy: c.payoutBy } : {}),
    openedAt: i.asOf,
  };
}

/** The dependency groups of the existing portfolio with an allocation added: what the allocation does to each event. */
export function groupsWith(i: OptimizerInput, advice: AllocationAdvice) {
  const added = advice.allocations.flatMap((a) => {
    const c = i.candidates.find((x) => x.id === a.candidateId);
    return c ? [positionOf(i, c, a.contracts, a.stakeUsd)] : [];
  });
  return eventGroups([...i.existing, ...added], i.events);
}

/**
 * TEST-ONLY. The engine with limits, settings and the eligibility list as
 * arguments. Throws unless the test kit registered the input.
 * @param i the portfolio, the candidates, and the limits, settings and list to run under
 * @returns advisory allocations, or no action with the reason
 */
export function allocateInjected(i: OptimizerInput): AllocationAdvice {
  assertTestKit(i, "allocateInjected");
  return allocate(i);
}

/**
 * The expected return an approved signal gives a candidate, or null.
 * Everything comes from `eligibleProbability`; nothing from the candidate.
 */
async function expectedReturnOf(
  c: CandidateRequest,
  e: IntelEvent | undefined,
  asOf: number,
  list: Eligibility,
  load: SignalLoader | undefined,
): Promise<ApprovedReturn | null> {
  const kickoff = e?.kickoffMs;
  if (!e || kickoff == null || !Number.isSafeInteger(kickoff)) return null;
  let p: Probability | null;
  try {
    p = await eligibleProbability(list, c.eventId, kickoff, asOf, load);
  } catch {
    // a loader that throws gives no return
    return null;
  }
  if (p?.source !== "signal") return null;
  // the signal gives P(home): enough for the two sides of a two-outcome event paying 1 or 0, and nothing else
  const k = e.outcomes.indexOf(c.outcome);
  if (e.outcomes.length !== 2 || k < 0 || c.payoutBy) return null;
  const side: string = c.side;
  if (side !== "yes" && side !== "no") return null;
  const of = (home: number): number => {
    const outcome = k === 0 ? home : 1 - home;
    return c.side === "yes" ? outcome : 1 - outcome;
  };
  const samples = p.samples.map(of).sort((a, b) => a - b);
  const pCentral = of(p.pHome);
  const p25 = Math.min(quantile(samples, 0.25), pCentral);
  const p10 = Math.min(quantile(samples, 0.1), p25);
  return {
    signal: p.signal,
    version: p.version,
    decision: decisionOf(asOf, kickoff),
    segment: "all",
    pCentral,
    p25,
    p10,
  };
}

/**
 * A request made into the engine's input under a context. Only the
 * request's own fields are read: limits, settings, an eligibility list, a
 * percentile or an expected return put on the request or on a candidate
 * are dropped. Under any context but the committed one this is TEST-ONLY
 * and throws unless the test kit registered the context.
 * @param req the caller's request
 * @param ctx the limits, settings and list (`committedContext`)
 * @param test tests only: fewer simulated paths than the default
 */
export async function resolveInput(
  req: AllocationRequest,
  ctx: Context,
  test?: { simulations?: number },
): Promise<OptimizerInput> {
  // the committed context with nothing else, or a context the test kit registered
  if (!isCommitted(ctx) || test !== undefined)
    assertTestKit(ctx, "resolveInput with an injected context or a test option");
  const dup = duplicateEventId(req.events);
  const byId = new Map(req.events.map((e) => [e.eventId, e]));
  const candidates: Candidate[] = [];
  for (const c of req.candidates) {
    candidates.push({
      id: c.id,
      contractId: c.contractId,
      venue: c.venue,
      eventId: c.eventId,
      outcome: c.outcome,
      side: c.side,
      teamKey: c.teamKey,
      ...(c.payoutBy ? { payoutBy: c.payoutBy } : {}),
      minContracts: c.minContracts,
      venueMaxContracts: c.venueMaxContracts,
      venuePositionLimit: c.venuePositionLimit,
      liquidityLabel: c.liquidityLabel,
      capacityContracts: c.capacityContracts,
      settlesAt: c.settlesAt,
      costs: c.costs,
      // with an event named twice the engine refuses; no return is resolved against either entry
      expectedReturn:
        dup === null
          ? await expectedReturnOf(
              c,
              byId.get(c.eventId),
              req.asOf,
              ctx.eligibility,
              req.loadSignal,
            )
          : null,
    });
  }
  return {
    asOf: req.asOf,
    accountType: req.accountType,
    capitalUsd: req.capitalUsd,
    availableUsd: req.availableUsd,
    existing: req.existing,
    events: req.events,
    candidates,
    settings: ctx.settings,
    limits: ctx.limits,
    eligibility: ctx.eligibility,
    ...(req.models ? { models: req.models } : {}),
    ...(req.maxLockupDays === undefined ? {} : { maxLockupDays: req.maxLockupDays }),
    risk: {
      ...(req.seed === undefined ? {} : { seed: req.seed }),
      ...(test?.simulations === undefined ? {} : { simulations: test.simulations }),
    },
  };
}

/**
 * A request allocated under a context: the path `optimizeAllocation`
 * takes with the committed one. Under any other context TEST-ONLY.
 * @param req the caller's request
 * @param ctx the limits, settings and list
 * @param test tests only: fewer simulated paths than the default
 */
export async function allocateFrom(
  req: AllocationRequest,
  ctx: Context,
  test?: { simulations?: number },
): Promise<AllocationAdvice> {
  return allocate(await resolveInput(req, ctx, test));
}

export const DEFAULT_SHIFTS = [-0.05, -0.02, -0.01, 0.01, 0.02, 0.05] as const;
export const SENSITIVITY_SEED = 20261223;
/** The most allocations one sensitivity call may ask for. */
export const MAX_DRAWS = 500;
export const MAX_SHIFTS = 50;
export interface SensitivityOptions {
  shifts?: readonly number[];
  noiseSd?: number;
  draws?: number;
  seed?: number;
}
const clamp = (x: number): number => Math.min(Math.max(x, 0.0001), 0.9999);

const moved = (c: Candidate, by: number): Candidate =>
  c.expectedReturn
    ? {
        ...c,
        expectedReturn: {
          ...c.expectedReturn,
          pCentral: clamp(c.expectedReturn.pCentral + by),
          p25: clamp(c.expectedReturn.p25 + by),
          p10: clamp(c.expectedReturn.p10 + by),
        },
      }
    : c;

function sensitivityOf(i: OptimizerInput, o: SensitivityOptions) {
  const shiftsGiven = o.shifts ?? DEFAULT_SHIFTS;
  const sd = o.noiseSd ?? 0.02;
  const draws = o.draws ?? 50;
  const seed = o.seed ?? SENSITIVITY_SEED;
  if (shiftsGiven.length > MAX_SHIFTS || shiftsGiven.some((x) => !Number.isFinite(x)))
    throw new RangeError(`the shifts must be at most ${String(MAX_SHIFTS)} finite numbers`);
  if (!(Number.isSafeInteger(draws) && draws >= 0 && draws <= MAX_DRAWS))
    throw new RangeError(
      `the number of draws must be a whole number from 0 to ${String(MAX_DRAWS)}`,
    );
  if (!(Number.isFinite(sd) && sd >= 0 && sd <= 0.5))
    throw new RangeError("the size of the random error must be a number from 0 to 0.5");
  if (!Number.isSafeInteger(seed)) throw new RangeError("the seed must be a whole number");
  const base = allocate(i);
  const contractsOf = (a: typeof base, id: string) =>
    a.allocations.find((x) => x.candidateId === id)?.contracts ?? 0;
  const ids = i.candidates.map((c) => c.id).sort(cmp);
  const shifts = shiftsGiven.map((shift) => {
    const a = allocate({ ...i, candidates: i.candidates.map((c) => moved(c, shift)) });
    return {
      shift,
      status: a.status,
      stakeUsd: a.totals.stakeUsd,
      stakeChangeUsd: r2(a.totals.stakeUsd - base.totals.stakeUsd),
      candidates: ids.map((id) => ({
        candidateId: id,
        contracts: contractsOf(a, id),
        change: contractsOf(a, id) - contractsOf(base, id),
      })),
    };
  });
  const normal = normalFrom(seededRandom(seed));
  const runs = Array.from({ length: draws }, () =>
    allocate({
      ...i,
      candidates: [...i.candidates]
        .sort((a, b) => cmp(a.id, b.id))
        .map((c) => moved(c, normal() * sd)),
    }),
  );
  const stakes = runs.map((a) => a.totals.stakeUsd);
  const mean = (xs: readonly number[]) =>
    xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0;
  const downOnePoint = shifts.find((x) => x.shift === -0.01);
  return {
    kind: "advisory" as const,
    executable: false as const,
    /** Why nothing was analysed; empty unless the base allocation was refused. */
    reasons: base.status === "refused" ? base.reasons : [],
    base: { status: base.status, stakeUsd: base.totals.stakeUsd },
    shifts,
    noise: {
      sd,
      draws,
      seed,
      meanStakeUsd: r2(mean(stakes)),
      minStakeUsd: r2(Math.min(...stakes, Infinity) === Infinity ? 0 : Math.min(...stakes)),
      maxStakeUsd: r2(Math.max(...stakes, 0)),
      shareWithNoStake: draws > 0 ? r4(stakes.filter((x) => x === 0).length / draws) : 0,
      candidates: ids.map((id) => ({
        candidateId: id,
        baseContracts: contractsOf(base, id),
        meanContracts: r2(mean(runs.map((a) => contractsOf(a, id)))),
        shareDropped:
          draws > 0 ? r4(runs.filter((a) => contractsOf(a, id) === 0).length / draws) : 0,
      })),
    },
    /** The share of the base stake that goes when every probability is one point lower; null without that shift or a base stake. */
    stakeLostPerPointDown:
      downOnePoint && base.totals.stakeUsd > 0
        ? r4(-downOnePoint.stakeChangeUsd / base.totals.stakeUsd)
        : null,
  };
}
export type Sensitivity = ReturnType<typeof sensitivityOf>;

/**
 * A sensitivity that analysed nothing because the request could not be run.
 * @param reasons why
 */
export function refusedSensitivity(reasons: string[]): Sensitivity {
  return {
    kind: "advisory",
    executable: false,
    reasons,
    base: { status: "refused", stakeUsd: 0 },
    shifts: [],
    noise: {
      sd: 0,
      draws: 0,
      seed: SENSITIVITY_SEED,
      meanStakeUsd: 0,
      minStakeUsd: 0,
      maxStakeUsd: 0,
      shareWithNoStake: 0,
      candidates: [],
    },
    stakeLostPerPointDown: null,
  };
}

/**
 * TEST-ONLY. The sensitivity of the engine on an input with injected
 * limits, settings and list. Throws unless the test kit registered the input.
 * @param i the engine's input
 * @param o the shifts, and the size, number and seed of the random errors
 * @throws when an option is out of its bounds
 */
export function sensitivityInjected(i: OptimizerInput, o: SensitivityOptions = {}): Sensitivity {
  assertTestKit(i, "sensitivityInjected");
  return sensitivityOf(i, o);
}

/**
 * The sensitivity of a request under a context: the path
 * `probabilitySensitivity` takes with the committed one. Under any other
 * context TEST-ONLY.
 * @param req the caller's request
 * @param ctx the limits, settings and list
 * @param o the shifts, and the size, number and seed of the random errors
 * @throws when an option is out of its bounds
 */
export async function sensitivityFrom(
  req: AllocationRequest,
  ctx: Context,
  o: SensitivityOptions = {},
  test?: { simulations?: number },
): Promise<Sensitivity> {
  return sensitivityOf(await resolveInput(req, ctx, test), o);
}

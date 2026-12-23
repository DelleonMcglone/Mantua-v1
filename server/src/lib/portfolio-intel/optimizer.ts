/**
 * PORT-03 — the constrained allocation optimizer. Advisory only.
 *
 * It never makes an expected return. A candidate is sized only when it
 * carries an expected return from a signal that the Task 011 eligibility
 * list approves for its decision time and segment (`approvedSignal` in
 * `ev/signal.ts`, the same check EV uses). The market consensus is the
 * baseline, not a signal: under D-163 no signal is approved, so the
 * result today is no action, with the reason.
 *
 * Method: a greedy allocation in rank order, then a proportional
 * scale-back for scenario risk.
 *   1. Screen. A candidate is left out, with its reason, when it has no
 *      approved return, its event cannot be simulated, its liquidity label
 *      is not allowed, its capital would be locked longer than the caller
 *      allows, the costs module cannot price it, it would offset a
 *      position already held on its event, or a better candidate on the
 *      same event was kept (one exposure per event).
 *   2. Rank by conservative net expected value per dollar (the payout
 *      probability at the settings' conservative percentile, less the net
 *      effective price from the costs module) and, in that order, give
 *      each the largest whole number of contracts that passes every test:
 *      the fractional Kelly stake (`sizing/kelly.ts`), positive
 *      conservative net value after costs at that size, the venue's and
 *      liquidity's contract caps, and every hard limit of the risk policy
 *      (`constraints.ts`) with the stakes already given counted in.
 *   3. If the policy sets a weekly risk budget and the conservative
 *      bad-week loss of the whole portfolio (`scenario-risk.ts`) is over
 *      it, scale every new stake down by one factor until it fits.
 *   4. Check every hard limit again on the final numbers. An allocation
 *      that fails is not returned.
 *
 * Limits of the method: greedy is not a global optimum when several
 * limits bind at once; it never proposes a hedge or a sale; the per-game
 * limit counts gross cost, so offsetting positions get no credit; one
 * period only. Pure and deterministic; no order is placed or prepared.
 */

import type { CostResult } from "../costs/types.ts";
import { approvedSignal, type Decision, type Eligibility } from "../ev/signal.ts";
import type { LiquidityLabel } from "../liquidity/label.ts";
import type { Limits } from "../risk/policy.ts";
import { kellyStake } from "../sizing/kelly.ts";
import type { RiskSettings } from "../sizing/settings.ts";
import { hardLimits, violations, type HardLimit } from "./constraints.ts";
import { eventGroups, unpricedReason, type Models } from "./dependency.ts";
import { badWeekLossUsd, jointRisk, type JointRisk, type RiskOptions } from "./scenario-risk.ts";
import {
  ADVISORY_NOTE,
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

export interface Candidate {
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
  /** Null: no signal. A value is used only when the eligibility list approves its signal. */
  expectedReturn: ApprovedReturn | null;
}

export interface OptimizerInput {
  asOf: number;
  accountType: AccountType;
  capitalUsd: number;
  availableUsd: number;
  existing: readonly IntelPosition[];
  events: readonly IntelEvent[];
  candidates: readonly Candidate[];
  /** Task 018's settings in force (Kelly fraction, conservative percentile, mode). */
  settings: RiskSettings;
  /** The risk policy's limits in force (`limitsAt`). */
  limits: Limits & { policyVersion?: number };
  /** The Task 011 eligibility list (`readEligibility`). */
  eligibility: Eligibility;
  models?: Models;
  /** The caller's longest acceptable lock-up; null or absent: no bound. */
  maxLockupDays?: number | null;
  risk?: RiskOptions;
}

export interface RiskSummary {
  positions: number;
  costUsd: number;
  /** Expected P&L at market probabilities (no edge assumed); null when an event has none. */
  expectedPnlAtMarketUsd: number | null;
  worstCaseUsd: number;
  badWeekCentralUsd: number;
  badWeekConservativeUsd: number;
  expectedShortfallConservativeUsd: number;
  probabilityOfLoss: number;
}

export interface AdviceLine {
  candidateId: string;
  contractId: string;
  venue: string;
  eventId: string;
  outcome: string;
  side: "yes" | "no";
  contracts: number;
  stakeUsd: number;
  pctOfCapital: number;
  pricePerContract: number;
  feesUsd: number;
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

/** A portfolio's risk in the few figures the comparisons use. */
export function summaryOf(positions: readonly IntelPosition[], r: JointRisk): RiskSummary {
  return {
    positions: positions.length,
    costUsd: r2(positions.reduce((a, p) => a + p.costUsd, 0)),
    expectedPnlAtMarketUsd: r.exact.expectedPnlUsd,
    worstCaseUsd: r.exact.worstCaseUsd,
    badWeekCentralUsd: r.central.badWeekUsd,
    badWeekConservativeUsd: r.conservative.badWeekUsd,
    expectedShortfallConservativeUsd: r.conservative.expectedShortfallUsd,
    probabilityOfLoss: r.conservative.probabilityOfLoss,
  };
}

/**
 * Whether a candidate's expected return may be used.
 * @param c the candidate
 * @param list the eligibility list
 * @returns the approved identity, or the reason there is none
 */
export function approvalOf(
  c: Pick<Candidate, "expectedReturn">,
  list: Eligibility,
): { approved: true; identity: string } | { approved: false; reason: string } {
  const er = c.expectedReturn;
  if (!er) return { approved: false, reason: NO_SIGNAL_REASON };
  const entry = approvedSignal(list, er.decision, er.segment);
  if (entry?.signal !== er.signal || entry.version !== er.version)
    return {
      approved: false,
      reason: `${er.signal}@${er.version} is not approved on the eligibility list for ${er.decision}, segment ${er.segment}: ${NO_SIGNAL_REASON}`,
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

interface Sized {
  c: Candidate;
  identity: string;
  p: number;
  contracts: number;
  price: number;
  stakeUsd: number;
  feesUsd: number;
  binding: string;
}

/** @param i the portfolio, the candidates and the limits in force @returns advisory allocations, or no action with the reason */
export function optimizeAllocation(i: OptimizerInput): AllocationAdvice {
  const models = i.models ?? new Map();
  const leftOut: AllocationAdvice["leftOut"] = [];
  const out = (c: Candidate, reason: string) => leftOut.push({ candidateId: c.id, reason });
  const riskOf = (ps: readonly IntelPosition[]) =>
    jointRisk(ps, i.events, models, { percentile: i.limits.badWeekPercentile, ...i.risk });
  const finish = (
    status: AllocationAdvice["status"],
    reasons: string[],
    sized: readonly Sized[],
    before: JointRisk | null,
    after: JointRisk | null,
    limits: HardLimit[],
  ): AllocationAdvice => {
    const empty: RiskSummary = {
      positions: 0,
      costUsd: 0,
      expectedPnlAtMarketUsd: null,
      worstCaseUsd: 0,
      badWeekCentralUsd: 0,
      badWeekConservativeUsd: 0,
      expectedShortfallConservativeUsd: 0,
      probabilityOfLoss: 0,
    };
    const added = sized.map((s) => positionOf(i, s.c, s.contracts, s.stakeUsd));
    const current = before ? summaryOf(i.existing, before) : empty;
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
    const names = [...new Set(lines.map((x) => x.bindingConstraint))].sort();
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
      leftOut: [...leftOut].sort((a, b) => a.candidateId.localeCompare(b.candidateId)),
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
        note: "No action and current are the same holdings: this is a one-period model, so doing nothing is holding what is held. Risk figures use market probabilities and assume no edge.",
      },
      uncertainty: (after ?? before)?.flags ?? [],
      note: ADVISORY_NOTE,
    };
  };

  // refusals: inputs that cannot be analysed at all
  const wrong = i.existing.find((p) => p.accountType !== i.accountType);
  if (wrong)
    return finish(
      "refused",
      [
        `${wrong.id} is a ${wrong.accountType} position: paper and live are never combined in one allocation`,
      ],
      [],
      null,
      null,
      [],
    );
  if (!(Number.isFinite(i.capitalUsd) && i.capitalUsd > 0) || !Number.isFinite(i.availableUsd))
    return finish("refused", ["capital is not a positive dollar amount"], [], null, null, []);
  if (new Set(i.candidates.map((c) => c.id)).size !== i.candidates.length)
    return finish("refused", ["two candidates share an id"], [], null, null, []);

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
  for (const c of [...i.candidates].sort((a, b) => a.id.localeCompare(b.id))) {
    const a = approvalOf(c, i.eligibility);
    if (!a.approved || !c.expectedReturn) {
      out(c, a.approved ? NO_SIGNAL_REASON : a.reason);
      continue;
    }
    const e = i.events.find((x) => x.eventId === c.eventId);
    const why = unpricedReason(e);
    if (why !== null || !e?.outcomes.includes(c.outcome)) {
      out(
        c,
        `its event cannot be simulated (${why ?? "the outcome is not one of the event's"}), so its scenario risk is unknown`,
      );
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
    if (!(Number.isInteger(c.minContracts) && c.minContracts >= 1)) {
      out(c, "its smallest size is not a whole number of contracts");
      continue;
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
    const none = i.candidates.every((c) => !approvalOf(c, i.eligibility).approved);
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
    const k = c.costs(n);
    if (!k.available || k.unfilledContracts > 0 || k.filledContracts !== n) return null;
    const price = k.averagePrice + k.subtractPerContract;
    if (!(price > 0 && price < 1)) return null;
    return { price, stakeUsd: upCent(n * price), feesUsd: k.subtractUsd };
  };
  const evPerDollar = (p: number, price: number) => (p - price) / price;
  const ranked = approved
    .map((x) => {
      const q = quote(x.c, x.c.minContracts);
      return { ...x, key: q ? evPerDollar(x.p, q.price) : null };
    })
    .sort((a, b) => (b.key ?? -Infinity) - (a.key ?? -Infinity) || a.c.id.localeCompare(b.c.id));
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
      if (n > upper.n) return upper.name;
      const q = quote(c, n);
      if (!q) return "book depth (the costs module cannot fill this size)";
      const ev = evPerDollar(p, q.price);
      if (!(ev > 0) || ev < s.minNetEvPerDollar)
        return "conservative net expected value after costs";
      const kelly =
        (s.kellyFraction *
          kellyStake({ p, c: q.price, pVoid: 0, notRefunded: 0 }, s.maxKellyStake) *
          i.capitalUsd) /
        q.price;
      if (n > Math.floor(kelly + 1e-9)) return "fractional Kelly stake";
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
      return q
        ? [{ ...x, contracts: n, price: q.price, stakeUsd: q.stakeUsd, feesUsd: q.feesUsd }]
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

/**
 * PORT-04 — a proposed change to a portfolio, set beside the portfolio as
 * it is and beside doing nothing, in a form an agent can present.
 *
 * For each of the three: tail loss (the bad-week loss and the expected
 * loss beyond it, on the conservative run of `scenario-risk.ts`), the
 * exact worst case, named stress scenarios, what a bad week would do to
 * the drawdown and which of the risk policy's drawdown responses it would
 * reach, concentration by event, league and venue, and the hedges inside
 * each event. The tradeoff sentences are built from those numbers by
 * fixed templates: no sentence says more than its numbers do.
 *
 * Risk is measured at market probabilities with no edge assumed, so the
 * change's expected P&L is its costs. A reduction is shown as the risk
 * that remains: what selling would bring in or cost is not modelled here.
 *
 * `analyzeChange` takes an account type and the change, as contracts and
 * sizes, and reads the rest itself as of the server's clock: the holdings
 * and capital, what an addition costs, the events, the stored correlation
 * model, the policy, and the account's risk state, which must be known. A
 * request that carries any of these is refused. The reads are not one
 * database snapshot (`request.ts`). The analysis itself is pure and
 * seeded. Advisory only.
 */

import type { DB } from "../../db/client.ts";
import { limitsAt, type Limits } from "../risk/policy.ts";
import { isTestKitObject, readError, responsesOf } from "./context.ts";
import {
  duplicateEventId,
  eventGroups,
  positionProblem,
  type EventGroup,
  type Models,
} from "./dependency.ts";
import { storedEventsAt } from "./forecast-read.ts";
import { storedModelsAt } from "./models-read.ts";
import {
  refId,
  storedAdditionAt,
  storedPortfolioAt,
  type ContractRef,
  type Read,
} from "./portfolio-read.ts";
import {
  accepted,
  accountTypeOf,
  distinct,
  idOf,
  listOnce,
  MAX_LISTED,
  numberOf,
  once,
  refOf,
  seedOf,
} from "./request.ts";
import { riskStateAt } from "./risk-state-read.ts";
import {
  badWeekLossUsd,
  jointRisk,
  percentileProblem,
  summaryOf,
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

export interface ProposedChange {
  add: readonly IntelPosition[];
  /** Contracts to take off a held position. */
  reduce: readonly { positionId: string; contracts: number }[];
}

/*
 * Two bases meet here and are never mixed. A P&L is measured from what was
 * paid, to the end of the games. Capital, and the peak it is compared
 * with, hold each position at what it could be sold for now. So a loss is
 * never taken from capital itself: `settledBaseUsd` is the capital with
 * every position put back at what was paid (cash plus cost), and the
 * equity once the games are over is that plus the P&L, which is cash plus
 * payouts. An addition moves its cost from cash to a position and leaves
 * the base alone; what is taken off is counted at its current value.
 *
 * A position in an account a reset archived is in neither base: its cash and
 * value are in no capital figure. The risk policy measures what it loses on
 * that account's own money, so while one is held no fall from the peak after
 * the games is given.
 */

/** The two things the analysis reads from the risk policy. */
type PolicyPart = Pick<Limits, "drawdownResponses" | "badWeekPercentile">;

/** What a caller may ask: a change to one account type's stored portfolio. */
export interface ChangeRequest {
  accountType: AccountType;
  change: {
    /** Contracts to buy, at what the costs module says they cost now. */
    add: readonly (ContractRef & { contracts: number })[];
    /** Contracts to take off a held position, named `<account id>:<contract id>`. */
    reduce: readonly { positionId: string; contracts: number }[];
  };
  /** The simulation seed only: the percentile is the policy's, and the number of paths and the fallback correlation are fixed. */
  seed?: number;
}

/** The analysis's inputs, as read from stored data. */
interface AnalysisInput {
  accountType: AccountType;
  capitalUsd: number;
  /** The equity high-water mark, for the drawdown figures; null: capital is taken as the peak. */
  peakEquityUsd?: number | null;
  current: readonly IntelPosition[];
  change: ProposedChange;
  events: readonly IntelEvent[];
  models?: Models;
  risk?: RiskOptions;
}

/** TEST KIT ONLY: the analysis with its inputs and the policy's part passed in rather than read. */
export interface InjectedAnalysisInput extends AnalysisInput {
  limits: PolicyPart;
}

export interface Stress {
  scenario: string;
  description: string;
  pnlUsd: number;
  pctOfCapital: number;
}

export interface PortfolioAnalysis {
  risk: RiskSummary;
  /** Cash plus what was paid for the open positions, in the accounts in use: what every loss below is a share of. */
  settledBaseUsd: number;
  /** Different contracts held: one contract bought twice, or in two accounts, is one. */
  contracts: number;
  tail: {
    percentile: number;
    /** Whether a pair of games was given a cautious correlation the stored model has no estimate for. */
    conservativeDiffers: boolean;
    badWeekLossUsd: number;
    badWeekLossPct: number;
    expectedShortfallUsd: number;
    worstCaseLossUsd: number;
    worstCaseLossPct: number;
  };
  stress: Stress[];
  drawdown: {
    /**
     * The drawdown from the peak now, after a bad week and after the worst case
     * (shares of the peak, zero or positive). The last two are null while an
     * archived account holds a position.
     */
    nowPct: number;
    afterBadWeekPct: number | null;
    afterWorstCasePct: number | null;
    /** The deepest policy response each would reach, or null. */
    responseAfterBadWeek: string | null;
    responseAfterWorstCase: string | null;
  };
  concentration: {
    events: number;
    largestEvent: string | null;
    largestShare: number;
    hhi: number;
    effectiveBets: number;
    byLeague: { name: string; share: number }[];
    byVenue: { name: string; share: number }[];
  };
  hedges: {
    eventId: string;
    costUsd: number;
    worstLossUsd: number;
    hedgedShare: number;
    lockedPnlUsd: number;
    sameRiskOnVenues: string[];
  }[];
  flags: string[];
}

export interface Tradeoff {
  topic:
    | "expected value"
    | "tail loss"
    | "worst case"
    | "concentration"
    | "hedging"
    | "drawdown"
    | "uncertainty";
  /** For the proposed change against the current portfolio. */
  direction: "better" | "worse" | "unchanged" | "not comparable";
  text: string;
}

const usd = (x: number): string => `$${String(r2(Math.abs(x)))}`;
const pct = (x: number): string => `${String(Math.round(x * 1000) / 10)}%`;
/** To the hundredth of a percent, which is how finely a drawdown is held against the policy's levels. */
const pct2 = (x: number): string => `${String(Math.round(x * 10000) / 100)}%`;

function stressOf(groups: readonly EventGroup[], capital: number): Stress[] {
  const pick = (
    scenario: string,
    description: string,
    f: (g: EventGroup) => number | null,
  ): Stress => {
    const pnl = groups.reduce((a, g) => {
      if (!g.priced) return a - g.worstLossUsd;
      const k = f(g);
      return a + (k === null ? (g.expectedPnlUsd ?? -g.worstLossUsd) : g.byOutcome[k].pnlUsd);
    }, 0);
    return { scenario, description, pnlUsd: r2(pnl), pctOfCapital: r4(pnl / capital) };
  };
  const arg = (g: EventGroup, better: (a: number, b: number) => boolean): number =>
    g.byOutcome.reduce(
      (best, x, k) => (better(x.probability ?? 0, g.byOutcome[best].probability ?? 0) ? k : best),
      0,
    );
  const worstOf = (g: EventGroup): number =>
    g.byOutcome.reduce((best, x, k) => (x.pnlUsd < g.byOutcome[best].pnlUsd ? k : best), 0);
  const largest = [...groups].sort(
    (a, b) => b.worstLossUsd - a.worstLossUsd || cmp(a.eventId, b.eventId),
  )[0] as EventGroup | undefined;
  return [
    pick("home sides win", "every event ends on the home side's best result", () => 0),
    pick(
      "away sides win",
      "every event ends on the away side's best result",
      (g) => g.byOutcome.length - 1,
    ),
    pick("favourites win", "every event ends on its most likely result", (g) =>
      arg(g, (a, b) => a > b),
    ),
    pick("upsets", "every event ends on its least likely result", (g) => arg(g, (a, b) => a < b)),
    pick(
      "draws",
      "every event that can be drawn or tied is; the others are at their expected P&L",
      (g) => {
        const k = g.byOutcome.findIndex((x) =>
          ["draw", "tie"].includes(x.outcome.trim().toLowerCase()),
        );
        return k >= 0 ? k : null;
      },
    ),
    pick(
      "largest event fails",
      "the event with the largest possible loss ends on its worst result; the others are at their expected P&L",
      (g) => (g.eventId === largest?.eventId ? worstOf(g) : null),
    ),
    pick("worst case", "every event ends on its worst result for this portfolio", worstOf),
  ];
}

function analysisOf(
  positions: readonly IntelPosition[],
  i: AnalysisInput,
  limits: PolicyPart,
): PortfolioAnalysis {
  // only the seed is the caller's: nothing on `risk` can replace the policy's percentile
  const risk = jointRisk(positions, i.events, i.models ?? new Map(), {
    percentile: limits.badWeekPercentile,
    ...(i.risk?.seed === undefined ? {} : { seed: i.risk.seed }),
  });
  const groups = eventGroups(positions, i.events);
  const peak = Math.max(i.peakEquityUsd ?? i.capitalUsd, i.capitalUsd);
  const badWeek = badWeekLossUsd(risk);
  const worst = Math.max(-risk.exact.worstCaseUsd, 0);
  const base =
    i.capitalUsd +
    positions.reduce(
      (a, p) => (p.archived === true ? a : a + p.costUsd - (p.valueUsd ?? p.costUsd)),
      0,
    );
  if (!(base > 0))
    throw new RangeError("cash plus what was paid for the positions is not positive");
  const below = (equity: number): number => r4(Math.max((peak - equity) / peak, 0));
  const archived = positions.some((p) => p.archived === true);
  const dd = (loss: number): number | null => (archived ? null : below(base - loss));
  const response = (level: number | null): string | null => {
    if (level === null) return null;
    const hit = [...limits.drawdownResponses]
      .filter((r) => level >= r.level - 1e-12)
      .sort((a, b) => b.level - a.level)
      .at(0);
    return hit ? `${hit.response} (at ${pct(hit.level)})` : null;
  };
  const weights = groups
    .map((g) => ({ g, w: g.worstLossUsd }))
    .filter((x) => x.w > 0)
    .sort((a, b) => b.w - a.w || cmp(a.g.eventId, b.g.eventId));
  const total = weights.reduce((a, x) => a + x.w, 0);
  const hhi = total > 0 ? weights.reduce((a, x) => a + (x.w / total) ** 2, 0) : 0;
  const cost = positions.reduce((a, p) => a + p.costUsd, 0);
  const shares = (key: (p: IntelPosition) => string) =>
    [...new Set(positions.map(key))]
      .map((name) => ({
        name,
        share:
          cost > 0
            ? r4(positions.filter((p) => key(p) === name).reduce((a, p) => a + p.costUsd, 0) / cost)
            : 0,
      }))
      .sort((a, b) => b.share - a.share || cmp(a.name, b.name));
  const leagueOf = new Map(groups.map((g) => [g.eventId, g.league]));
  return {
    risk: summaryOf(positions, risk),
    settledBaseUsd: r2(base),
    contracts: new Set(positions.map((p) => JSON.stringify([p.venue, p.contractId, p.side]))).size,
    tail: {
      percentile: risk.percentile,
      conservativeDiffers: risk.conservativeDiffers,
      badWeekLossUsd: r2(badWeek),
      badWeekLossPct: r4(badWeek / base),
      expectedShortfallUsd: r2(
        Math.max(
          -Math.min(risk.central.expectedShortfallUsd, risk.conservative.expectedShortfallUsd),
          0,
        ),
      ),
      worstCaseLossUsd: r2(worst),
      worstCaseLossPct: r4(worst / base),
    },
    stress: stressOf(groups, base),
    drawdown: {
      nowPct: below(i.capitalUsd),
      afterBadWeekPct: dd(badWeek),
      afterWorstCasePct: dd(worst),
      responseAfterBadWeek: response(dd(badWeek)),
      responseAfterWorstCase: response(dd(worst)),
    },
    concentration: {
      events: weights.length,
      largestEvent: weights.at(0)?.g.eventId ?? null,
      largestShare: total > 0 ? r4((weights.at(0)?.w ?? 0) / total) : 0,
      hhi: r4(hhi),
      effectiveBets: hhi > 0 ? r4(1 / hhi) : 0,
      byLeague: shares((p) => leagueOf.get(p.eventId) ?? "unknown"),
      byVenue: shares((p) => p.venue),
    },
    hedges: groups
      .filter((g) => g.hedgedShare > 0 || g.duplicatedAcrossVenues.length > 0)
      .map((g) => ({
        eventId: g.eventId,
        costUsd: r2(g.costUsd),
        worstLossUsd: r2(g.worstLossUsd),
        hedgedShare: g.hedgedShare,
        lockedPnlUsd: r2(g.lockedPnlUsd),
        sameRiskOnVenues: [...new Set(g.duplicatedAcrossVenues.flatMap((d) => d.venues))].sort(),
      }))
      .sort((a, b) => cmp(a.eventId, b.eventId)),
    flags: risk.flags,
  };
}

/** The positions after a change: reductions taken off (cost and value in proportion, not rounded), additions put on. */
export function applyChange(
  current: readonly IntelPosition[],
  change: ProposedChange,
): { positions: IntelPosition[]; problems: string[] } {
  const problems: string[] = [];
  const off = new Map<string, number>();
  for (const r of change.reduce) {
    const p = current.find((x) => x.id === r.positionId);
    if (!p) problems.push(`${r.positionId} is not a held position`);
    else if (p.archived === true)
      problems.push(
        `${r.positionId} is held by an account a reset archived, which takes no orders`,
      );
    else if (!(Number.isFinite(r.contracts) && r.contracts > 0) || r.contracts > p.contracts + 1e-9)
      problems.push(
        `${r.positionId}: cannot take ${String(r.contracts)} contracts off ${String(p.contracts)}`,
      );
    else off.set(p.id, (off.get(p.id) ?? 0) + r.contracts);
  }
  for (const [id, n] of off) {
    const p = current.find((x) => x.id === id);
    if (p && n > p.contracts + 1e-9) problems.push(`${id}: the reductions exceed what is held`);
  }
  const addIds = new Set<string>();
  for (const a of change.add) {
    if (current.some((p) => p.id === a.id)) problems.push(`${a.id} is already a held position`);
    if (addIds.has(a.id)) problems.push(`${a.id} is added more than once`);
    addIds.add(a.id);
    if (
      !(
        Number.isFinite(a.contracts) &&
        a.contracts > 0 &&
        Number.isFinite(a.costUsd) &&
        a.costUsd >= 0
      )
    )
      problems.push(`${a.id}: an addition needs a positive size and a cost`);
  }
  const kept = current.flatMap((p) => {
    const left = p.contracts - (off.get(p.id) ?? 0);
    return left > 1e-9
      ? [
          {
            ...p,
            contracts: left,
            costUsd: (p.costUsd * left) / p.contracts,
            ...(p.valueUsd === undefined ? {} : { valueUsd: (p.valueUsd * left) / p.contracts }),
          },
        ]
      : [];
  });
  return { positions: [...kept, ...change.add], problems };
}

function tradeoffs(cur: PortfolioAnalysis, pro: PortfolioAnalysis, reduces: boolean): Tradeoff[] {
  const dir = (before: number, after: number, tol: number): Tradeoff["direction"] =>
    Math.abs(after - before) <= tol ? "unchanged" : after < before ? "better" : "worse";
  const move = (before: number, after: number, f: (x: number) => string): string =>
    before === after ? `stays at ${f(after)}` : `goes from ${f(before)} to ${f(after)}`;
  const out: Tradeoff[] = [];
  const [e0, e1] = [cur.risk.expectedPnlAtMarketUsd, pro.risk.expectedPnlAtMarketUsd];
  out.push(
    e0 === null || e1 === null
      ? {
          topic: "expected value",
          direction: "not comparable",
          text: "Expected P&L cannot be stated: at least one event has no usable probabilities.",
        }
      : {
          topic: "expected value",
          direction: dir(-e0, -e1, 0.005),
          text: `At market prices the portfolio's expected P&L, against what was paid, ${move(e0, e1, (x) => `${x < 0 ? "−" : ""}${usd(x)}`)}. No edge is assumed: there is no approved signal, so a change is not expected to earn more than it costs.${reduces ? " What a reduction would sell for is not included." : ""}`,
        },
  );
  out.push({
    topic: "tail loss",
    direction: dir(cur.tail.badWeekLossUsd, pro.tail.badWeekLossUsd, 0.005),
    text: `The bad-week loss (the worst ${pct(pro.tail.percentile)} of weeks${pro.tail.conservativeDiffers || cur.tail.conservativeDiffers ? ", conservative correlation" : ""}) ${move(cur.tail.badWeekLossUsd, pro.tail.badWeekLossUsd, usd)}, ${pct(pro.tail.badWeekLossPct)} of capital; the average loss in those weeks ${move(cur.tail.expectedShortfallUsd, pro.tail.expectedShortfallUsd, usd)}.`,
  });
  out.push({
    topic: "worst case",
    direction: dir(cur.tail.worstCaseLossUsd, pro.tail.worstCaseLossUsd, 0.005),
    text: `If every event goes against the portfolio, the loss ${move(cur.tail.worstCaseLossUsd, pro.tail.worstCaseLossUsd, usd)} (${pct(pro.tail.worstCaseLossPct)} of capital).`,
  });
  out.push({
    topic: "concentration",
    direction: dir(cur.concentration.largestShare, pro.concentration.largestShare, 0.00005),
    text:
      pro.concentration.events === 0
        ? "No event can lose money after the change."
        : `The largest single event's share of what can be lost ${move(cur.concentration.largestShare, pro.concentration.largestShare, pct)} (${pro.concentration.largestEvent ?? ""}); the portfolio is worth ${String(pro.concentration.effectiveBets)} equal independent bets, ${cur.concentration.effectiveBets === pro.concentration.effectiveBets ? "as before" : `against ${String(cur.concentration.effectiveBets)} before`}.`,
  });
  const hedged = (a: PortfolioAnalysis) =>
    a.hedges.filter((h) => h.hedgedShare > 0).map((h) => h.eventId);
  const [h0, h1] = [hedged(cur), hedged(pro)];
  const dup = pro.hedges.filter((h) => h.sameRiskOnVenues.length > 0);
  out.push({
    topic: "hedging",
    direction: h1.length > h0.length ? "better" : h1.length < h0.length ? "worse" : "unchanged",
    text:
      `${String(h1.length)} event(s) hold offsetting positions after the change${h1.length > 0 ? ` (${h1.join(", ")})` : ""}, ${String(h0.length)} before. Offsetting positions lower the largest loss on an event but pay costs twice.` +
      (dup.length > 0
        ? ` ${String(dup.length)} event(s) hold the same outcome on more than one venue (${dup.map((d) => d.eventId).join(", ")}): that adds to one risk, it does not spread it.`
        : ""),
  });
  const [d0, d1] = [cur.drawdown.afterBadWeekPct, pro.drawdown.afterBadWeekPct];
  out.push({
    topic: "drawdown",
    direction: d0 === null || d1 === null ? "not comparable" : dir(d0, d1, 0.00005),
    text: drawdownText(cur.drawdown, pro.drawdown),
  });
  out.push({
    topic: "uncertainty",
    direction: dir(cur.flags.length, pro.flags.length, 0),
    text:
      pro.flags.length === 0
        ? "Every dependence used is either exact (inside one event) or a fitted estimate."
        : pro.flags.join(" "),
  });
  return out;
}

/**
 * "Could reach", never "reaches": the peak here counts what the portfolio is worth now, and the
 * policy's daily record holds a high only when a day ends on it.
 */
function drawdownText(
  cur: PortfolioAnalysis["drawdown"],
  pro: PortfolioAnalysis["drawdown"],
): string {
  const [now, then] = [cur.afterBadWeekPct, pro.afterBadWeekPct];
  if (now === null || then === null)
    return "How far a bad week would leave the portfolio below its peak is not given: a loss in an account a reset archived is measured on that account's own money.";
  const [week, worst] = [pro.responseAfterBadWeek, pro.responseAfterWorstCase];
  return [
    `A bad week would leave the portfolio ${pct2(then)} below its peak (${pct2(now)} as it is now).`,
    week === null
      ? "That reaches none of the risk policy's drawdown responses."
      : `That could reach the risk policy's response ${week}.`,
    ...(worst !== null && worst !== week ? [`The worst case could reach ${worst}.`] : []),
    ...(week === null && worst === null
      ? []
      : [
          "Whether it does depends on the peak: this one counts today's value, and the policy counts it only if the day ends on it.",
        ]),
  ].join(" ");
}

const changeOnce = (req: unknown): Read<ChangeRequest> =>
  accepted(() => {
    const r = once(req, ["accountType", "change", "seed"], "the request");
    const accountType = accountTypeOf(r["accountType"]);
    const c = once(r["change"], ["add", "reduce"], "the change");
    const add = listOnce(c["add"], MAX_LISTED, "the additions", (x) => {
      const a = once(x, ["contractId", "side", "contracts"], "an addition");
      const contracts = numberOf(
        a["contracts"],
        (n) => Number.isSafeInteger(n) && n > 0,
        "an addition's size is not a whole number of contracts above zero",
      );
      return Object.freeze({ ...refOf(a, "an addition"), contracts });
    });
    // a holding can be a fraction of a contract, so a reduction can be too
    const reduce = listOnce(c["reduce"], MAX_LISTED, "the reductions", (x) => {
      const a = once(x, ["positionId", "contracts"], "a reduction");
      return Object.freeze({
        positionId: idOf(a["positionId"], "a reduction names no position"),
        contracts: numberOf(
          a["contracts"],
          (n) => n > 0,
          "a reduction's size is not a number of contracts above zero",
        ),
      });
    });
    distinct(add.map(refId), "the additions");
    distinct(
      reduce.map((x) => x.positionId),
      "the reductions",
    );
    return Object.freeze({
      accountType,
      change: Object.freeze({ add, reduce }),
      ...seedOf(r["seed"]),
    });
  });

/**
 * @param db the Drizzle client
 * @param given the account type and the proposed change; only a checked copy, read once, is used (`request.ts`)
 * @returns the comparison and the risk state it was made under, or the reason there is none
 */
export async function analyzeChange(db: DB, given: ChangeRequest) {
  const asOf = Date.now();
  const copy = changeOnce(given);
  const refuse = (reason: string) => ({
    kind: "advisory" as const,
    executable: false as const,
    accountType: copy.ok ? copy.value.accountType : null,
    asOf,
    ok: false as const,
    reason,
  });
  if (!copy.ok) return refuse(copy.reason);
  const req = copy.value;
  try {
    const riskState = await riskStateAt(db, req.accountType, asOf);
    if (riskState.state === "unknown")
      return refuse(`the account's risk state is unknown: ${riskState.reason}`);
    const responses = responsesOf(riskState, asOf);
    if (riskState.drawdownPct >= 1)
      return refuse("the stored drawdown is total, so no peak can be read from it");
    const portfolio = await storedPortfolioAt(db, req.accountType, asOf);
    if (!portfolio.ok) return refuse(portfolio.reason);
    const { positions, capitalUsd } = portfolio.value;
    const add: IntelPosition[] = [];
    for (const c of req.change.add) {
      const x = await storedAdditionAt(db, req.accountType, c, asOf);
      if (!x.ok) return refuse(`${c.contractId}:${c.side} is unavailable: ${x.reason}`);
      add.push(x.value);
    }
    const ids = [...positions, ...add].map((p) => p.eventId);
    const a = analyze(
      {
        accountType: req.accountType,
        capitalUsd,
        // the peak the stored drawdown is measured from
        peakEquityUsd: capitalUsd / (1 - riskState.drawdownPct),
        current: positions,
        change: { add, reduce: req.change.reduce },
        events: await storedEventsAt(db, ids, asOf),
        models: storedModelsAt(asOf),
        ...(req.seed === undefined ? {} : { risk: { seed: req.seed } }),
      },
      limitsAt(asOf),
    );
    return a.ok
      ? { ...a, asOf, capitalUsd, riskState: { state: riskState.state, responses } }
      : refuse(a.reason);
  } catch (e) {
    return refuse(`the stored inputs could not be read: ${readError(e)}`);
  }
}

/**
 * TEST KIT ONLY. The analysis under limits passed in. Runs only on an
 * input the test kit registered (the registration function in `context.ts`): a
 * static control on the import graph, checked by a test.
 * @param i the portfolio, the proposed change and the policy's part
 * @throws when the test kit did not register the input
 */
export function analyzeChangeInjected(i: InjectedAnalysisInput) {
  if (!isTestKitObject(i))
    throw new Error(
      "analyzeChangeInjected takes its inputs and the policy's limits as arguments and runs only on an input the test kit registered: use analyzeChange",
    );
  return analyze(i, i.limits);
}

function analyze(i: AnalysisInput, limits: PolicyPart) {
  const head = {
    kind: "advisory" as const,
    executable: false as const,
    accountType: i.accountType,
  };
  const wrong = [...i.current, ...i.change.add].find((p) => p.accountType !== i.accountType);
  if (wrong)
    return {
      ...head,
      ok: false as const,
      reason: `${wrong.id} is a ${wrong.accountType} position: paper and live are never combined in one analysis`,
    };
  if (!(Number.isFinite(i.capitalUsd) && i.capitalUsd > 0))
    return { ...head, ok: false as const, reason: "capital is not a positive dollar amount" };
  const badPercentile = percentileProblem(limits.badWeekPercentile);
  if (badPercentile !== null) return { ...head, ok: false as const, reason: badPercentile };
  const dup = duplicateEventId(i.events);
  if (dup !== null)
    return {
      ...head,
      ok: false as const,
      reason: `the event list names ${dup} more than once: which entry is meant is not known`,
    };
  const applied = applyChange(i.current, i.change);
  if (applied.problems.length > 0)
    return { ...head, ok: false as const, reason: applied.problems.join("; ") };
  const malformed = [...i.current, ...i.change.add].map(positionProblem).find((x) => x !== null);
  if (malformed != null)
    return { ...head, ok: false as const, reason: `a position cannot be read (${malformed})` };
  let current: PortfolioAnalysis;
  let proposed: PortfolioAnalysis;
  try {
    current = analysisOf(i.current, i, limits);
    proposed = analysisOf(applied.positions, i, limits);
  } catch (e) {
    // a correlation that is not a number, a seed that is not whole: no figures rather than wrong ones
    return {
      ...head,
      ok: false as const,
      reason: `the risk could not be computed: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
  return {
    ...head,
    ok: true as const,
    proposed,
    current,
    /** Nothing is traded. In this one-period model that is the current portfolio held to settlement. */
    noAction: current,
    noActionIsCurrent: true as const,
    change: {
      added: i.change.add.length,
      reduced: i.change.reduce.length,
      addedCostUsd: r2(i.change.add.reduce((a, p) => a + p.costUsd, 0)),
      badWeekLossUsd: r2(proposed.tail.badWeekLossUsd - current.tail.badWeekLossUsd),
      worstCaseLossUsd: r2(proposed.tail.worstCaseLossUsd - current.tail.worstCaseLossUsd),
      expectedPnlAtMarketUsd:
        proposed.risk.expectedPnlAtMarketUsd === null ||
        current.risk.expectedPnlAtMarketUsd === null
          ? null
          : r2(proposed.risk.expectedPnlAtMarketUsd - current.risk.expectedPnlAtMarketUsd),
    },
    /** Proposed against current (and so against no action), one sentence per topic, each built from the numbers above. */
    tradeoffs: tradeoffs(current, proposed, i.change.reduce.length > 0),
    note: ADVISORY_NOTE,
  };
}
export type ChangeAnalysis = Awaited<ReturnType<typeof analyzeChange>>;

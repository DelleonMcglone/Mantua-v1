/**
 * PORT-01 — the dependency model: how positions depend on each other,
 * across venues and leagues.
 *
 * Inside one event the dependence is exact. Every position on the event,
 * on any venue, is combined into one P&L per outcome; because exactly one
 * outcome happens, that table is the whole joint distribution of those
 * positions. Home, Draw and Away cannot all win; a YES and a NO on the
 * same outcome offset; the same side held on two venues is one risk taken
 * twice.
 *
 * Between two events the dependence is the existing correlation model's
 * (`exposure/correlation-model.ts`): a fitted estimate per league. Where
 * that model has no evidence — the events are in different leagues, the
 * league has no fitted model, or the estimate rests on few pairs — the
 * central figure stays the model's (zero), the pair is flagged
 * `unsupported`, and the conservative risk run replaces it with
 * `fallbackRho`, signed so that the two exposures lose together. The
 * fallback is an assumption, not an estimate: it is never less than the
 * default of 0.10, nor than the widest estimate or interval bound of any
 * supplied model. The sign only helps where a position gains toward one
 * side: a draw loses on a home win and on an away win, so no adverse
 * assumption is applied to it, and the model says so in a flag.
 *
 * Only the stored models give an estimate (`models-read.ts`): a model
 * from anywhere else, or used for another league, is treated as no model,
 * so its pairs are unsupported and carry the fallback. Its figures can
 * still raise the fallback, never lower it. The stored NFL model estimates
 * zero and counts as supported, so NFL pairs get no conservative uplift.
 *
 * Pure. One account type at a time: paper and live are never combined.
 */

import {
  leagueHomeRho,
  type CorrelationModel,
  type GameMeta,
} from "../exposure/correlation-model.ts";
import { PAIR_KINDS, type PairKind } from "../exposure/pairs.ts";
import { isStoredModel } from "./models-read.ts";
import { cmp, r6, r4, type IntelEvent, type IntelPosition } from "./types.ts";

export const DEFAULT_FALLBACK_RHO = 0.1;
export type Models = ReadonlyMap<string, CorrelationModel | null>;

/** The models with every one that is not the stored model of its league taken out. */
export const storedOnly = (models: Models): Models =>
  new Map([...models].map(([league, m]) => [league, m && isStoredModel(m, league) ? m : null]));

/** What one contract of a position pays in an outcome of its event. */
export function payoutIn(p: IntelPosition, outcome: string): number {
  // own keys only: an outcome named `constructor` or `toString` must not read the prototype
  if (p.payoutBy && Object.hasOwn(p.payoutBy, outcome)) return p.payoutBy[outcome];
  return (p.outcome === outcome) === (p.side === "yes") ? 1 : 0;
}

/** Why an event's probabilities cannot be used, or null when they can. */
export function unpricedReason(e: IntelEvent | undefined): string | null {
  if (!e) return "the event is not in the event list";
  if (e.outcomes.length < 2 || new Set(e.outcomes).size !== e.outcomes.length)
    return "the event's outcomes are not a list of at least two distinct results";
  const p = e.probabilities;
  if (p === null) return `no outcome probabilities${e.unavailable ? `: ${e.unavailable}` : ""}`;
  if (p.length !== e.outcomes.length) return "one probability per outcome is required";
  if (p.some((x) => !Number.isFinite(x) || x < 0 || x > 1))
    return "an outcome probability is outside 0 to 1";
  if (Math.abs(p.reduce((a, x) => a + x, 0) - 1) > 1e-6)
    return "the outcome probabilities do not sum to one";
  return null;
}

/** The first event id that appears more than once, or null. Two entries for one event would be read differently in different places. */
export function duplicateEventId(events: readonly IntelEvent[]): string | null {
  const seen = new Set<string>();
  for (const e of events) {
    if (seen.has(e.eventId)) return e.eventId;
    seen.add(e.eventId);
  }
  return null;
}

/** Why a position cannot be analysed, or null when it can. A malformed size or cost would loosen a limit or poison a sum. */
export function positionProblem(p: IntelPosition): string | null {
  if (!(Number.isFinite(p.contracts) && p.contracts > 0))
    return `${p.id}: the number of contracts is not a positive number`;
  if (!(Number.isFinite(p.costUsd) && p.costUsd >= 0))
    return `${p.id}: the cost is not a dollar amount of zero or more`;
  if (!Number.isFinite(p.openedAt)) return `${p.id}: the opening time is not a time`;
  if (p.teamKey !== null && (typeof p.teamKey !== "string" || p.teamKey.trim() === ""))
    return `${p.id}: the team key is neither a name nor null`;
  if (p.payoutBy && Object.values(p.payoutBy).some((x) => !(Number.isFinite(x) && x >= 0)))
    return `${p.id}: a payout is not a number of zero or more`;
  return null;
}

export interface EventGroup {
  eventId: string;
  league: string;
  venues: string[];
  accounts: string[];
  positionIds: string[];
  costUsd: number;
  /** The combined P&L of every position on the event in each outcome (empty when the event is unknown). */
  byOutcome: { outcome: string; probability: number | null; pnlUsd: number }[];
  /** The loss in the worst outcome, as a positive number of dollars (zero when no outcome loses). */
  worstLossUsd: number;
  /** The P&L of the worst outcome: positive when every outcome pays more than was paid. */
  lockedPnlUsd: number;
  /** Expected P&L at the event's probabilities; null when it has none. */
  expectedPnlUsd: number | null;
  /** 1 − largest loss ÷ cost: zero for a one-sided position, one when no outcome loses. */
  hedgedShare: number;
  /** The same outcome and side held on more than one venue: one risk, taken more than once. */
  duplicatedAcrossVenues: { outcome: string; side: "yes" | "no"; venues: string[] }[];
  /** Positions on outcomes that exclude each other (two sides, or two of home / draw / away). */
  exclusiveOutcomesHeld: string[];
  /** +1 when the group gains on the home side's best result, −1 on the away side's. */
  direction: 1 | -1;
  /**
   * True when the P&L only rises or only falls along the line from the home side's best result to
   * the away side's, and is not flat. False for a draw, which loses at both ends: a signed
   * correlation between events cannot then make its loss coincide with another event's.
   */
  directional: boolean;
  /** False when the event cannot be simulated; `unpricedReason` says why. */
  priced: boolean;
  unpricedReason: string | null;
  /** Positions whose outcome is not one of the event's: carried at a total loss. */
  unresolvedPositionIds: string[];
}

/**
 * @param positions the positions of one account type
 * @throws when paper and live positions are given together
 */
export function assertOneAccountType(positions: readonly IntelPosition[]): void {
  const types = [...new Set(positions.map((p) => p.accountType))];
  if (types.length > 1)
    throw new Error(
      `paper and live positions are never combined: got ${types.sort().join(" and ")}`,
    );
}

/**
 * Every position grouped by event, across venues, with the exact P&L per outcome.
 * @param positions the positions of one account type
 * @param events the events they are on
 * @returns one group per event, largest loss first
 */
export function eventGroups(
  positions: readonly IntelPosition[],
  events: readonly IntelEvent[],
): EventGroup[] {
  assertOneAccountType(positions);
  const dup = duplicateEventId(events);
  if (dup !== null) throw new Error(`the event list names ${dup} more than once`);
  const byId = new Map(events.map((e) => [e.eventId, e]));
  return [...new Set(positions.map((p) => p.eventId))]
    .map((eventId): EventGroup => {
      const e = byId.get(eventId);
      const mine = positions.filter((p) => p.eventId === eventId);
      const why = unpricedReason(e);
      const outcomes = e && new Set(e.outcomes).size === e.outcomes.length ? e.outcomes : [];
      const resolved = mine.filter((p) => outcomes.includes(p.outcome));
      const unresolved = mine.filter((p) => !outcomes.includes(p.outcome));
      const cost = mine.reduce((a, p) => a + p.costUsd, 0);
      const lost = unresolved.reduce((a, p) => a + p.costUsd, 0);
      const pnl = outcomes.map(
        (o) => resolved.reduce((a, p) => a + p.contracts * payoutIn(p, o) - p.costUsd, 0) - lost,
      );
      const worst = pnl.length > 0 ? Math.min(...pnl) : -cost;
      const probs = why === null && e ? e.probabilities : null;
      const sides = [...new Set(resolved.map((p) => `${p.outcome}|${p.side}`))].sort();
      return {
        eventId,
        league: e?.league ?? "unknown",
        venues: [...new Set(mine.map((p) => p.venue))].sort(),
        accounts: [...new Set(mine.map((p) => p.accountId))].sort(),
        positionIds: mine.map((p) => p.id).sort(),
        costUsd: r6(cost),
        byOutcome: outcomes.map((o, k) => ({
          outcome: o,
          probability: probs ? probs[k] : null,
          pnlUsd: r6(pnl[k]),
        })),
        worstLossUsd: r6(Math.max(-worst, 0)),
        lockedPnlUsd: r6(worst),
        expectedPnlUsd: probs ? r6(pnl.reduce((a, x, k) => a + x * probs[k], 0)) : null,
        hedgedShare: cost > 0 ? r4(Math.min(Math.max(1 - Math.max(-worst, 0) / cost, 0), 1)) : 0,
        duplicatedAcrossVenues: sides.flatMap((key) => {
          const [outcome, side] = key.split("|") as [string, "yes" | "no"];
          const venues = [
            ...new Set(
              resolved.filter((p) => p.outcome === outcome && p.side === side).map((p) => p.venue),
            ),
          ].sort();
          return venues.length > 1 ? [{ outcome, side, venues }] : [];
        }),
        exclusiveOutcomesHeld:
          new Set(resolved.filter((p) => p.side === "yes").map((p) => p.outcome)).size > 1
            ? [...new Set(resolved.filter((p) => p.side === "yes").map((p) => p.outcome))].sort()
            : [],
        direction: pnl.length > 0 && (pnl.at(0) ?? 0) < (pnl.at(-1) ?? 0) ? -1 : 1,
        directional:
          (pnl.at(0) ?? 0) !== (pnl.at(-1) ?? 0) &&
          (pnl.every((x, k) => k === 0 || x >= pnl[k - 1]) ||
            pnl.every((x, k) => k === 0 || x <= pnl[k - 1])),
        priced: why === null && unresolved.length === 0,
        unpricedReason:
          why ??
          (unresolved.length > 0 ? "a position names an outcome the event does not have" : null),
        unresolvedPositionIds: unresolved.map((p) => p.id).sort(),
      };
    })
    .sort((a, b) => b.worstLossUsd - a.worstLossUsd || cmp(a.eventId, b.eventId));
}

const metaOf = (e: IntelEvent): GameMeta => ({
  gameId: e.eventId,
  home: e.home,
  away: e.away,
  week: e.week,
  league: e.league,
});

/** The kind of pair the correlation model would use for two events of one league. */
function kindOf(a: IntelEvent, b: IntelEvent): PairKind {
  if ([a.home, a.away].some((t) => t === b.home || t === b.away)) return "same_team";
  return a.week === b.week ? "same_week" : "other";
}

export interface PairDependence {
  a: string;
  b: string;
  /** The correlation between the two events' home results that the existing model gives. */
  rho: number;
  /** False when the model has no evidence for this pair: the central figure is then an assumption of independence. */
  supported: boolean;
  basis: string;
}

/**
 * The dependence between two different events.
 * @param a one event
 * @param b another event
 * @param given each league's stored correlation model (null, absent or not the stored one: none)
 */
export function pairDependence(a: IntelEvent, b: IntelEvent, given: Models): PairDependence {
  const models = storedOnly(given);
  const rho = leagueHomeRho(models, metaOf(a), metaOf(b));
  const head = { a: a.eventId, b: b.eventId, rho };
  if (a.league !== b.league)
    return {
      ...head,
      supported: false,
      basis: `different leagues (${a.league}, ${b.league}): no cross-league estimate exists`,
    };
  const m = models.get(a.league) ?? null;
  if (!m)
    return { ...head, supported: false, basis: `no stored correlation model for ${a.league}` };
  const kind = kindOf(a, b);
  if (m.estimates[kind].small)
    return {
      ...head,
      supported: false,
      basis: `${a.league} model version ${String(m.version)}: the ${kind} estimate rests on few pairs`,
    };
  return {
    ...head,
    supported: true,
    basis: `${a.league} model version ${String(m.version)}, ${kind} estimate`,
  };
}

/**
 * The correlation assumed for unsupported pairs in the conservative run.
 * @param models the supplied models
 * @param floor the least it may be
 */
export function fallbackRhoOf(models: Models, floor: number = DEFAULT_FALLBACK_RHO): number {
  if (!(Number.isFinite(floor) && floor >= 0 && floor <= 1))
    throw new RangeError("the fallback correlation is not a number between 0 and 1");
  const bounds = [...models.values()].flatMap((m) =>
    m
      ? PAIR_KINDS.flatMap((k) => [
          m.estimates[k].rho,
          m.estimates[k].ci?.lo ?? 0,
          m.estimates[k].ci?.hi ?? 0,
        ])
      : [],
  );
  if (bounds.some((x) => !(Number.isFinite(x) && Math.abs(x) <= 1)))
    throw new RangeError(
      "a supplied correlation model holds an estimate or an interval bound that is not a number between −1 and 1",
    );
  // never below the default, whatever the caller asks for: the option can only make the run more conservative
  return r4(
    Math.min(Math.max(DEFAULT_FALLBACK_RHO, floor, ...bounds.map((x) => Math.abs(x))), 0.99),
  );
}

export interface DependencyModel {
  groups: EventGroup[];
  /** Every pair of held events that can be simulated. */
  pairs: PairDependence[];
  fallbackRho: number;
  /** Each league's model version, or `none`. */
  modelVersions: Record<string, number | "none">;
  uncertainty: {
    unsupportedPairs: number;
    supportedPairs: number;
    unpricedEvents: string[];
    /** Plain statements of what is assumed rather than measured. */
    flags: string[];
  };
}

/**
 * @param positions the positions of one account type
 * @param events the events they are on
 * @param models each league's fitted correlation model
 * @param o the least the conservative fallback correlation may be (never taken below the default)
 * @throws when the event list names an event twice, or a correlation is not a number in −1 to 1
 */
export function dependencyModel(
  positions: readonly IntelPosition[],
  events: readonly IntelEvent[],
  models: Models = new Map(),
  o: { fallbackRho?: number | undefined } = {},
): DependencyModel {
  const groups = eventGroups(positions, events);
  const byId = new Map(events.map((e) => [e.eventId, e]));
  const priced = groups
    .filter((g) => g.priced)
    .map((g) => byId.get(g.eventId))
    .filter((e): e is IntelEvent => e !== undefined)
    .sort((a, b) => cmp(a.eventId, b.eventId));
  const pairs = priced.flatMap((a, i) =>
    priced.slice(i + 1).map((b) => pairDependence(a, b, models)),
  );
  const fallbackRho = fallbackRhoOf(models, o.fallbackRho);
  const unsupported = pairs.filter((p) => !p.supported);
  const unpriced = groups.filter((g) => !g.priced);
  const leagues = [...new Set(groups.map((g) => g.league))].sort();
  const duplicated = groups.filter((g) => g.duplicatedAcrossVenues.length > 0);
  const bad = pairs.find((p) => !(Number.isFinite(p.rho) && Math.abs(p.rho) <= 1));
  if (bad)
    throw new RangeError(
      `the correlation between ${bad.a} and ${bad.b} is not a number between −1 and 1`,
    );
  // positions that lose at both ends of the outcome line (a draw): no signed correlation is adverse to them
  const undirected = unsupported.length > 0 ? groups.filter((g) => g.priced && !g.directional) : [];
  const stored = storedOnly(models);
  const noModel = leagues.filter((l) => !stored.get(l));
  return {
    groups,
    pairs,
    fallbackRho,
    modelVersions: Object.fromEntries(
      leagues.map((l) => [l, stored.get(l)?.version ?? ("none" as const)]),
    ),
    uncertainty: {
      unsupportedPairs: unsupported.length,
      supportedPairs: pairs.length - unsupported.length,
      unpricedEvents: unpriced.map((g) => g.eventId).sort(),
      flags: [
        ...(unsupported.length > 0
          ? [
              `${String(unsupported.length)} of ${String(pairs.length)} event pairs have no fitted correlation estimate. The central figures treat them as independent; the conservative figures assume a correlation of ${String(fallbackRho)} in the direction that makes the positions lose together. That number is an assumption, not a measurement.`,
            ]
          : []),
        ...(undirected.length > 0
          ? [
              `${String(undirected.length)} event(s) hold positions that do not gain toward one side only (${undirected.map((g) => g.eventId).join(", ")}; for example a draw, which loses on a home win and on an away win). No adverse assumption is applied to them: the conservative correlation cannot make their losses coincide with other events', so for them the conservative figures are not a stressed bound.`,
            ]
          : []),
        ...(unpriced.length > 0
          ? [
              `${String(unpriced.length)} event(s) cannot be simulated (${unpriced.map((g) => `${g.eventId}: ${g.unpricedReason ?? ""}`).join("; ")}). Their positions are carried at their largest loss in every scenario.`,
            ]
          : []),
        ...(duplicated.length > 0
          ? [
              `${String(duplicated.length)} event(s) hold the same outcome on more than one venue: that is one risk, counted once per event, not a spread of risk.`,
            ]
          : []),
        ...(noModel.length > 0
          ? [
              `No stored correlation model exists for ${noModel.join(", ")}: pairs inside those leagues rely on the conservative assumption.`,
            ]
          : []),
      ],
    },
  };
}

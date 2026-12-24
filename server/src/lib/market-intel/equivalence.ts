/**
 * MKT-02 — are two venue contracts the same bet? One auditable verdict
 * with a reason list per dimension:
 *
 *  - market identity: league, game, market kind, leg (home, away, Draw) or line;
 *  - payout: every scenario of Task 013's `scenarioPayouts` that is about
 *    the result, overtime, the payout per contract, and the structure
 *    (two outcomes, or three with the Draw);
 *  - settlement source: result source, mechanism, score corrections, what
 *    happens when no outcome applies;
 *  - void policy: postponement, cancellation, abandonment, venue change, forfeit;
 *  - event time: the game's start as each venue states it. The schedule
 *    match allows days between them, so two different times leave the match
 *    not known;
 *  - expiry;
 *  - currency: the same one, or USD and USDC, which are treated as equal
 *    with a note the result carries (`USD_USDC_NOTE`). No other pair is.
 *
 * `equivalent` needs every dimension to match AND Task 013's
 * `equivalenceClasses` to put both contracts in one class. One dimension
 * that differs is `not_equivalent`. Otherwise anything unknown, unread or
 * unresolved is `ambiguous`: an unknown is never read as a match. Nothing
 * about the rules is decided here that Task 013 already decides: the
 * scenario payouts, the compared rules and completeness are its own.
 * Pure.
 */

import { completeness } from "../contract-spec/completeness.ts";
import { equivalenceClasses } from "../contract-spec/equivalence.ts";
import type { ContractSpec, Field } from "../contract-spec/model.ts";
import { comparedRules, scenarioPayouts, unusableRules } from "../contract-spec/scenarios.ts";
import { isTimeMs, legOf, registryLeague, type ContractTerms } from "./terms.ts";

export const DIMENSIONS = [
  "market_identity",
  "payout",
  "settlement_source",
  "void_policy",
  "event_time",
  "expiry",
  "currency",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];
export type DimensionStatus = "match" | "differs" | "unknown";
export type Verdict = "equivalent" | "not_equivalent" | "ambiguous";

export interface DimensionResult {
  dimension: Dimension;
  status: DimensionStatus;
  /** Why: every difference and every unknown, or what was found equal. */
  reasons: string[];
}

export interface ContractRef {
  venue: string;
  contractId: string;
}

export interface ContractEquivalence {
  verdict: Verdict;
  a: ContractRef;
  b: ContractRef;
  dimensions: DimensionResult[];
  summary: string;
  /** What a reader must be told beside the verdict; empty when there is nothing. */
  notes: string[];
}

/**
 * The founder's decision on currency (capability activation plan, decision
 * 8): USD and USDC contracts are equivalent for comparison, with this note.
 * The pair is fixed here; no caller can add another.
 */
export const USD_USDC_NOTE =
  "One contract settles in USD and the other in USDC. They are compared as if 1 USDC were 1 USD (founder's decision, capability activation plan, decision 8); a difference in value and the cost of converting are not in the prices.";

export interface EquivalenceOptions {
  /**
   * Expiries this far apart still match. Default 0: the same instant. One
   * that is not a finite number ≥ 0 leaves the expiry not known.
   */
  expiryToleranceMs?: number;
}

/** Which dimension each Task 013 scenario, compared rule and payout field belongs to. */
const VOID_KEYS = new Set([
  "not played by the deadline",
  "cancelled",
  "abandoned without a result",
  "edge.postponement",
  "edge.cancellation",
  "edge.abandonment",
  "edge.venueChange",
  "edge.forfeit",
]);
const SETTLEMENT_KEYS = new Set([
  "event.resultSource",
  "edge.scoreCorrection",
  "settlement.mechanism",
  "settlement.noOutcomeHandling",
]);
const dimensionOf = (key: string): Dimension =>
  VOID_KEYS.has(key) ? "void_policy" : SETTLEMENT_KEYS.has(key) ? "settlement_source" : "payout";

type Notes = Record<Dimension, { differs: string[]; unknown: string[]; same: string[] }>;

const published = <T>(f: Field<T>): string =>
  f.status === "known" ? JSON.stringify(f.value) : "unknown";

/** Task 013's compared values, plus overtime as published. */
function ruleValues(s: ContractSpec): Record<string, string> {
  return {
    ...scenarioPayouts(s),
    ...comparedRules(s),
    "event.overtimeIncluded": published(s.event.overtimeIncluded),
  };
}

/** The rule values, or none (so nothing matches) when a stored spec lacks a section or a value. */
function readable(t: ContractTerms, n: Notes): Record<string, string> {
  try {
    return ruleValues(t.spec);
  } catch {
    const { venue, contractId } = t.spec.identity;
    n.payout.unknown.push(`the rules could not be read for ${venue} ${contractId}`);
    return {};
  }
}

function rules(a: ContractTerms, b: ContractTerms, n: Notes): void {
  const va = readable(a, n);
  const vb = readable(b, n);
  for (const key of Object.keys({ ...va, ...vb })) {
    const x = va[key] ?? "unknown";
    const y = vb[key] ?? "unknown";
    const d = n[dimensionOf(key)];
    // "unknown" inside a value too: an overtime win pays the tie rule when overtime is excluded
    if (x.includes("unknown") || y.includes("unknown"))
      d.unknown.push(`${key}: ${x} on ${a.spec.identity.venue}, ${y} on ${b.spec.identity.venue}`);
    else if (x !== y)
      d.differs.push(`${key}: ${x} on ${a.spec.identity.venue}, ${y} on ${b.spec.identity.venue}`);
    else d.same.push(`${key}: ${x}`);
  }
  for (const t of [a, b]) {
    const c = completeness(t.spec);
    const who = `${t.spec.identity.venue} ${t.spec.identity.contractId}`;
    for (const m of c.missing) n[dimensionOf(m)].unknown.push(`${m} is not known for ${who}`);
    for (const m of unusableRules(t.spec))
      n[dimensionOf(m)].unknown.push(`${m} is recorded without a usable value for ${who}`);
    for (const u of c.unrecognized) n.payout.unknown.push(`unread rules sentence for ${who}: ${u}`);
  }
}

function identity(a: ContractTerms, b: ContractTerms, n: Notes): void {
  const d = n.market_identity;
  const ia = a.spec.identity;
  const ib = b.spec.identity;
  if (ia.venue === ib.venue && ia.contractId === ib.contractId)
    d.unknown.push("the same contract was given twice: nothing to compare across venues");
  if (a.league === null || b.league === null) d.unknown.push("league not known");
  else if (!registryLeague(a.league) || !registryLeague(b.league))
    d.unknown.push(`league not in the schedule registry: ${a.league}, ${b.league}`);
  else if (a.league !== b.league) d.differs.push(`league: ${a.league} against ${b.league}`);
  else d.same.push(`league: ${a.league}`);

  if (ia.canonicalGameId === null || ib.canonicalGameId === null)
    d.unknown.push("a contract is not mapped to a game");
  else if (ia.canonicalGameId !== ib.canonicalGameId)
    d.differs.push(`game: ${ia.canonicalGameId} against ${ib.canonicalGameId}`);
  else d.same.push(`game: ${ia.canonicalGameId}`);

  // The same game must list the same home and away team on both contracts:
  // a leg ("home") means nothing across two specs that disagree on who is at home.
  if (
    ia.homeTeamKey === null ||
    ia.awayTeamKey === null ||
    ib.homeTeamKey === null ||
    ib.awayTeamKey === null
  )
    d.unknown.push("a contract's home or away team is not known");
  else if (ia.homeTeamKey !== ib.homeTeamKey || ia.awayTeamKey !== ib.awayTeamKey)
    d.unknown.push(
      `the contracts do not list the same home and away team: ${ia.homeTeamKey} v ${ia.awayTeamKey} against ${ib.homeTeamKey} v ${ib.awayTeamKey}`,
    );
  else d.same.push(`teams: ${ia.homeTeamKey} (home), ${ia.awayTeamKey} (away)`);

  if (ia.marketKind !== ib.marketKind)
    d.differs.push(`market kind: ${ia.marketKind} against ${ib.marketKind}`);
  else if (ia.marketKind === "moneyline") {
    const la = legOf(a);
    const lb = legOf(b);
    if (la === null || lb === null)
      d.unknown.push("which outcome a contract's YES pays on is not known");
    else if (la !== lb) d.differs.push(`outcome: ${la} against ${lb}`);
    else d.same.push(`outcome: ${la}`);
  } else if (ia.outcome === null || ib.outcome === null)
    d.unknown.push("which outcome a contract's YES pays on is not known");
  else if (JSON.stringify(ia.outcome) !== JSON.stringify(ib.outcome))
    d.differs.push(`outcome: ${JSON.stringify(ia.outcome)} against ${JSON.stringify(ib.outcome)}`);
  else d.same.push(`outcome: ${JSON.stringify(ia.outcome)}`);
}

function structure(a: ContractTerms, b: ContractTerms, n: Notes): void {
  const d = n.payout;
  if (a.outcomes === null || b.outcomes === null)
    d.unknown.push("market structure (two outcomes, or three with the Draw) not known");
  else if (a.outcomes !== b.outcomes)
    d.differs.push(`market structure: ${a.outcomes} against ${b.outcomes}`);
  else d.same.push(`market structure: ${a.outcomes}`);
  for (const t of [a, b]) {
    if (legOf(t) !== "draw") continue;
    const who = `${t.spec.identity.venue} ${t.spec.identity.contractId}`;
    const tie = t.spec.edge.tie;
    if (t.outcomes === "two_way")
      d.unknown.push(`${who} is given as the Draw of a two-outcome market`);
    if (tie.status === "known" && !(tie.value.kind === "pays" && tie.value.yes === 1))
      d.unknown.push(
        `${who} is given as the Draw but its level-game rule does not pay YES in full`,
      );
  }
}

/** @returns the note to show when the two currencies are not the same one but are treated as equal */
function currency(a: ContractTerms, b: ContractTerms, n: Notes): string[] {
  const d = n.currency;
  const code = (t: ContractTerms): string => {
    const x: unknown = t.settlementCurrency;
    return typeof x === "string" ? x.trim().toUpperCase() : "";
  };
  const x = code(a);
  const y = code(b);
  if (x === "" || y === "") d.unknown.push("settlement currency not known");
  else if (x === y) d.same.push(`settlement currency: ${x}`);
  else if ([x, y].sort().join("|") === "USD|USDC") {
    d.same.push(`settlement currency: ${x} against ${y}, treated as equal. ${USD_USDC_NOTE}`);
    return [USD_USDC_NOTE];
  } else d.differs.push(`settlement currency: ${x} against ${y}`);
  return [];
}

const iso = (x: number): string => new Date(x).toISOString();

function eventTime(a: ContractTerms, b: ContractTerms, n: Notes): void {
  const d = n.event_time;
  if (!isTimeMs(a.startsAtMs) || !isTimeMs(b.startsAtMs))
    d.unknown.push("the game's start is not known for a contract");
  else if (a.startsAtMs !== b.startsAtMs)
    d.unknown.push(
      `the venues do not state the same start: ${iso(a.startsAtMs)} against ${iso(b.startsAtMs)}`,
    );
  else d.same.push(`start: ${iso(a.startsAtMs)}`);
}

function expiry(a: ContractTerms, b: ContractTerms, n: Notes, o: EquivalenceOptions): void {
  const d = n.expiry;
  if (!isTimeMs(a.expiryMs) || !isTimeMs(b.expiryMs)) {
    d.unknown.push("expiry not known");
    return;
  }
  const given: unknown = o.expiryToleranceMs ?? 0;
  if (typeof given !== "number" || !Number.isFinite(given) || given < 0) {
    d.unknown.push("expiry tolerance is not a finite number of ms ≥ 0: expiries were not compared");
    return;
  }
  if (Math.abs(a.expiryMs - b.expiryMs) > given)
    d.differs.push(`expiry: ${iso(a.expiryMs)} against ${iso(b.expiryMs)}`);
  else d.same.push(`expiry: ${iso(a.expiryMs)}`);
}

/**
 * Compare two contracts.
 * @param a one contract's spec and terms
 * @param b the other's
 * @param given the expiry tolerance (none by default)
 * @returns the verdict with every dimension's status and reasons
 */
export function compareContracts(
  a: ContractTerms,
  b: ContractTerms,
  given: EquivalenceOptions = {},
): ContractEquivalence {
  // A caller without types may pass null: that is no options.
  const raw: unknown = given;
  const options = (typeof raw === "object" && raw !== null ? raw : {}) as EquivalenceOptions;
  const n = Object.fromEntries(
    DIMENSIONS.map((d) => [d, { differs: [], unknown: [], same: [] }]),
  ) as unknown as Notes;
  identity(a, b, n);
  rules(a, b, n);
  structure(a, b, n);
  eventTime(a, b, n);
  expiry(a, b, n, options);
  const notes = currency(a, b, n);

  // Task 013's own answer is the floor: two contracts it does not class together are never equivalent here.
  const base = equivalenceClasses([a.spec, b.spec]);
  const classed =
    base.unresolved.length === 0 &&
    base.classes.length === 1 &&
    base.classes[0]?.members.length === 2;

  const dimensions: DimensionResult[] = DIMENSIONS.map((dimension) => {
    const d = n[dimension];
    const unknown = [...new Set(d.unknown)];
    const status: DimensionStatus =
      d.differs.length > 0 ? "differs" : unknown.length > 0 ? "unknown" : "match";
    return {
      dimension,
      status,
      reasons: status === "match" ? d.same : [...d.differs, ...unknown],
    };
  });
  const differing = dimensions.filter((d) => d.status === "differs").map((d) => d.dimension);
  const unknown = dimensions.filter((d) => d.status === "unknown").map((d) => d.dimension);
  const verdict: Verdict =
    differing.length > 0
      ? "not_equivalent"
      : unknown.length > 0 || !classed
        ? "ambiguous"
        : "equivalent";
  const summary =
    verdict === "equivalent"
      ? notes.length === 0
        ? "equivalent: every dimension matches as published"
        : "equivalent: every dimension matches as published, with USD and USDC treated as equal"
      : verdict === "not_equivalent"
        ? `not equivalent: differs on ${differing.join(", ")}`
        : unknown.length > 0
          ? `ambiguous: not known on ${unknown.join(", ")}`
          : "ambiguous: the contract-spec equivalence classes do not put the two contracts together";
  const ref = (s: ContractSpec): ContractRef => ({
    venue: s.identity.venue,
    contractId: s.identity.contractId,
  });
  return { verdict, a: ref(a.spec), b: ref(b.spec), dimensions, summary, notes };
}

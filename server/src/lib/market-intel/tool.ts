/**
 * MKT-04 — the comparison as a tool, declared the way the analytics
 * assistant's tools are (`assistant/registry.ts`): a name, a description,
 * a strict zod input and a read-only handler. It is NOT in the assistant's
 * allowlist (`assistant/tools.ts`); adding it there is a separate, small
 * change that is not made here.
 *
 * The handler:
 *  1. checks each venue's rights (`venue-rights.ts`) BEFORE any of its
 *     data is asked for: the loader is given only the usable venues, and
 *     a venue that is not usable comes back `restricted` with no prices.
 *     The check always covers where the result goes: `inferenceDestination`
 *     is required (a provider's name, or null for none), and the tool
 *     itself refuses to be built without a provider's name;
 *  2. runs the same check on every reference price's source: a reference
 *     without a registry id, or from a source that is not usable, comes
 *     back `restricted` with no price and no time;
 *  3. sets aside any loaded contract that is not for the game and outcome
 *     asked for, and any the loader found but could not vouch for
 *     (`ambiguous`, no prices);
 *  4. judges every other contract against one anchor, chosen by venue
 *     order and contract id, never by the order the loader returned (MKT-02);
 *  5. runs the comparison (MKT-03) and shapes it as plain JSON. A best net
 *     price is named only when every venue asked for has a usable row.
 *
 * A loader that fails, or an as_of that is not a time, gives a
 * not-comparable result with a fixed reason; the error's own text is not
 * repeated.
 *
 * `compare_venue_prices` has its sources in `inference-gate/provenance.ts`
 * `TOOL_SOURCES`: a venue or reference source added here is added there too.
 *
 * Where the contracts, books and fee schedules come from is the caller's:
 * `ComparisonLoader` is injected (`loader.ts` reads the stores), and
 * nothing in this file fetches or records venue data.
 */

import { z } from "zod";
import type { AssistantTool, ToolContext } from "../assistant/registry.ts";
import type { FeeVersion } from "../costs/schedule.ts";
import type { OrderBook } from "../venue-data/model.ts";
import {
  COMPARISON_NOTE,
  compareVenues,
  MIN_SIZE_CONTRACTS,
  SIZE_STEP_CONTRACTS,
  type BookQuoteInput,
  type ExecutableQuote,
  type ExecutableRow,
  type ReferenceInput,
  type ReferenceRow,
  type RowStatus,
  type VenueComparison,
} from "./compare.ts";
import { compareContracts, type EquivalenceOptions } from "./equivalence.ts";
import { isTimeMs, legOf, type ContractTerms } from "./terms.ts";
import {
  sourceRights,
  venueRights,
  type RightsOptions,
  CHECK_FAILED,
  type RightsReader,
  type VenueRights,
} from "./venue-rights.ts";

export const comparisonInput = z
  .object({
    gameId: z.string().min(1).max(128).describe("The game's id, as the schedule lists it"),
    outcome: z
      .enum(["home", "away", "draw"])
      .describe("Which outcome's YES contract to compare; draw only where the market has one"),
    side: z.enum(["buy", "sell"]).default("buy"),
    sizeContracts: z
      .number()
      .min(MIN_SIZE_CONTRACTS)
      .multipleOf(SIZE_STEP_CONTRACTS)
      .max(1_000_000)
      .describe("Order size in contracts, in hundredths of a contract"),
  })
  .strict();
export type ComparisonToolInput = z.infer<typeof comparisonInput>;

/** One venue's contract for the asked outcome, with its book at as_of. */
export interface LoadedContract {
  terms: ContractTerms;
  book: OrderBook | null;
  venueTs: number | null;
  receivedAt: number | null;
  staleMs: number;
  feedStaleReasons?: readonly string[];
  feeVersions: readonly FeeVersion[];
  feeType: string | null;
}

/** A contract the loader found for the asked outcome but cannot vouch for, with why. No price is given. */
export interface SetAsideContract {
  venue: string;
  contractId: string;
  reasons: readonly string[];
}

export interface LoadedComparison {
  contracts: readonly LoadedContract[];
  references: readonly ReferenceInput[];
  setAside?: readonly SetAsideContract[];
}

/**
 * Supplies the data. It is called with the usable venues only and must
 * not read any other venue. Null: the game is not known.
 */
export type ComparisonLoader = (
  input: ComparisonToolInput,
  venues: readonly string[],
  now: number,
) => Promise<LoadedComparison | null>;

export interface ComparisonToolDeps {
  /** Every venue the comparison may cover, before the rights check. */
  venues: readonly string[];
  load: ComparisonLoader;
  rights?: RightsReader;
  /**
   * The model provider the result goes to ("anthropic"), or null when it
   * goes to none. Required, so the provider check cannot be skipped by
   * leaving it out: without it every venue is restricted (review MI-2).
   */
  inferenceDestination: string | null;
  equivalence?: EquivalenceOptions;
}

/**
 * The tool's deps: an assistant tool's result always goes to a model
 * provider, and its rights are always the registries': no reader can be
 * injected (that is for `runComparison` in tests only).
 */
export type ComparisonToolWiring = Omit<ComparisonToolDeps, "rights" | "inferenceDestination"> & {
  inferenceDestination: string;
  rights?: never;
};

export const LABELS = {
  executable: "a venue's book walked for the asked size, fees included where known",
  reference: "a price that cannot be taken; context only, never ranked",
  restricted: "the venue's data may not be used here: no price is shown",
  missing: "no usable book, or nothing on the asked side",
  stale: "the book was not confirmed recently enough: no price is shown",
  partial: "the book fills only part of the asked size",
  not_equivalent: "the contract pays on different terms from the anchor contract",
  ambiguous:
    "the contract's terms are not fully known or it is not the contract asked for, so it cannot be matched",
  fees_unavailable: "a fee could not be computed, so there is no net price",
  fees_unconfirmed: "the fee schedule in force has not been reviewed",
} as const;

const iso = (ms: number | null): string | null =>
  isTimeMs(ms) ? new Date(ms).toISOString() : null;

/** An executable row as the tool returns it: times as ISO strings; no contract id when none was read. */
export interface ToolExecutableRow {
  label: "executable";
  venue: string;
  contractId: string | null;
  status: RowStatus;
  reasons: string[];
  rankable: boolean;
  equivalence: ExecutableRow["equivalence"];
  venueTs: string | null;
  receivedAt: string | null;
  ageMs: number | null;
  notes: string[];
  quote: ExecutableQuote | null;
}
export interface ToolReferenceRow extends Omit<ReferenceRow, "at"> {
  at: string | null;
}
type Compared = VenueComparison["comparison"];
export interface ComparisonToolResult extends ComparisonToolInput {
  asOf: string | null;
  labels: typeof LABELS;
  anchorContractId: string | null;
  rows: (ToolExecutableRow | ToolReferenceRow)[];
  comparison: Omit<Compared, "excluded"> & {
    excluded: { venue: string; contractId: string | null; status: RowStatus; reasons: string[] }[];
  };
  rights: VenueRights[];
}

const withoutData = (venue: string, status: RowStatus, reasons: string[]): ToolExecutableRow => ({
  label: "executable",
  venue,
  contractId: null,
  status,
  reasons,
  rankable: false,
  equivalence: "no_verdict",
  venueTs: null,
  receivedAt: null,
  ageMs: null,
  notes: [],
  quote: null,
});

const shape = (r: ExecutableRow | ReferenceRow): ToolExecutableRow | ToolReferenceRow =>
  r.label === "reference"
    ? { ...r, at: iso(r.at) }
    : { ...r, venueTs: iso(r.venueTs), receivedAt: iso(r.receivedAt) };
const excludedOf = (r: ToolExecutableRow) => ({
  venue: r.venue,
  contractId: r.contractId,
  status: r.status,
  reasons: r.reasons,
});

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Why a loaded contract is not the one asked for (review MI-5).
 * @returns the reasons; empty when it is for the asked game and outcome
 */
function mismatch(c: LoadedContract, input: ComparisonToolInput): string[] {
  const out: string[] = [];
  const id = c.terms.spec.identity;
  if (id.canonicalGameId !== input.gameId)
    out.push(
      id.canonicalGameId === null
        ? "the contract is not mapped to a game"
        : "the contract is for another game than the one asked for",
    );
  if (id.marketKind !== "moneyline") out.push("the contract is not a winner market");
  const leg = legOf(c.terms);
  if (leg !== input.outcome)
    out.push(
      leg === null
        ? "which outcome the contract's YES pays on is not known"
        : `the contract's YES pays on ${leg}, not on the outcome asked for (${input.outcome})`,
    );
  return out;
}

/**
 * Run the comparison.
 * @param input the game, outcome, side and size
 * @param deps the venues, the loader, the rights reader and where the result goes
 * @param now unix ms: the as_of of the comparison
 */
export async function runComparison(
  input: ComparisonToolInput,
  deps: ComparisonToolDeps,
  now: number,
): Promise<ComparisonToolResult> {
  try {
    return await compared(input, deps, now);
  } catch {
    // Whatever failed (the rights reader, a contract that cannot be read, the deps
    // themselves): no price, a fixed reason, and nothing of the error's own text.
    const reason = COULD_NOT_COMPUTE;
    let venues: string[] = [];
    try {
      const given: unknown = (deps as Partial<ComparisonToolDeps> | null)?.venues;
      if (Array.isArray(given))
        venues = [...new Set(given.filter((v): v is string => typeof v === "string"))];
    } catch {
      venues = [];
    }
    const rows = venues.map((v) => withoutData(v, "restricted", [CHECK_FAILED]));
    const text = (x: unknown): string => (typeof x === "string" ? x : "");
    const raw = (typeof input === "object" ? input : null) as Partial<ComparisonToolInput> | null;
    return {
      gameId: text(raw?.gameId),
      outcome: raw?.outcome === "away" || raw?.outcome === "draw" ? raw.outcome : "home",
      side: raw?.side === "sell" ? "sell" : "buy",
      sizeContracts: typeof raw?.sizeContracts === "number" ? raw.sizeContracts : 0,
      asOf: iso(now),
      labels: LABELS,
      rights: venues.map((venue) => ({
        venue,
        source: null,
        usable: false,
        label: "restricted",
        reasons: [CHECK_FAILED],
      })),
      anchorContractId: null,
      rows,
      comparison: {
        status: "not_comparable",
        reason,
        best: null,
        ranked: [],
        differenceToNext: null,
        complete: false,
        excluded: rows.map(excludedOf),
        note: COMPARISON_NOTE,
        notes: [],
      },
    };
  }
}

export const COULD_NOT_COMPUTE = "the comparison could not be computed from the data given";

/** Whether a loaded contract can be read at all: its venue, id and terms are there. */
function contractReadable(c: unknown): c is LoadedContract {
  const id = (c as LoadedContract | null)?.terms.spec.identity;
  return typeof id?.venue === "string" && typeof id.contractId === "string";
}

/** Whether a contract set aside can be read: its venue, id and reasons are text. */
function setAsideReadable(c: unknown): c is SetAsideContract {
  const x = (c ?? {}) as Partial<Record<keyof SetAsideContract, unknown>>;
  return (
    typeof x.venue === "string" &&
    typeof x.contractId === "string" &&
    Array.isArray(x.reasons) &&
    x.reasons.length > 0 &&
    x.reasons.every((r) => typeof r === "string")
  );
}

async function compared(
  input: ComparisonToolInput,
  deps: ComparisonToolDeps,
  now: number,
): Promise<ComparisonToolResult> {
  const rightsOptions: RightsOptions = {
    ...(deps.rights ? { reader: deps.rights } : {}),
    // Passed through as given: when it was left out, every check denies.
    inferenceDestination: deps.inferenceDestination,
  };
  const order = [...new Set(deps.venues)];
  const rights = order.map((v) => venueRights(v, rightsOptions));
  const usable = rights.filter((r) => r.usable);
  const restricted = rights
    .filter((r) => !r.usable)
    .map((r) => withoutData(r.venue, "restricted", r.reasons));
  const head = {
    ...input,
    asOf: iso(now),
    labels: LABELS,
    // A venue that may not be used shows why, and no source.
    rights: rights.map((r) => (r.usable ? r : { ...r, source: null })),
  };
  const nothing = (
    rows: ToolExecutableRow[],
    reason: string,
    more: ToolReferenceRow[] = [],
  ): ComparisonToolResult => ({
    ...head,
    anchorContractId: null,
    rows: [...rows, ...more],
    comparison: {
      status: "not_comparable",
      reason,
      best: null,
      ranked: [],
      differenceToNext: null,
      complete: false,
      excluded: rows.map(excludedOf),
      note: COMPARISON_NOTE,
      notes: [],
    },
  });
  const noData = (reason: string): ToolExecutableRow[] => [
    ...restricted,
    ...usable.map((r) => withoutData(r.venue, "missing", [reason])),
  ];
  if (!isTimeMs(now)) return nothing(noData("as_of is not a time"), "as_of is not a time");

  let loaded: LoadedComparison | null = null;
  if (usable.length > 0) {
    try {
      const got: unknown = await deps.load(
        input,
        usable.map((r) => r.venue),
        now,
      );
      const shaped = got as Partial<LoadedComparison> | null;
      if (shaped !== null && !(Array.isArray(shaped.contracts) && Array.isArray(shaped.references)))
        throw new Error("loader result is not a comparison");
      // Every element must be readable: a null, or a contract without terms, fails the load.
      if (shaped !== null) {
        const items = shaped as LoadedComparison;
        if (!items.contracts.every(contractReadable)) throw new Error("unreadable contract");
        if (!items.references.every((r: unknown) => typeof r === "object" && r !== null))
          throw new Error("unreadable reference");
        const aside: unknown = items.setAside ?? [];
        if (!Array.isArray(aside) || !aside.every(setAsideReadable))
          throw new Error("unreadable contract set aside");
      }
      loaded = shaped as LoadedComparison | null;
    } catch {
      // The error's own text may hold anything (a connection string, say): it is not repeated.
      const reason = "venue data could not be loaded";
      return nothing(noData(reason), reason);
    }
  }
  // A loader that hands back a venue it was not asked for is not trusted with it.
  const contracts = (loaded?.contracts ?? []).filter((c) =>
    usable.some((r) => r.venue === c.terms.spec.identity.venue),
  );
  const setAside = (loaded?.setAside ?? [])
    .filter((c) => usable.some((r) => r.venue === c.venue))
    .map((c) => ({
      ...withoutData(c.venue, "ambiguous", [...c.reasons]),
      contractId: c.contractId,
    }));
  const seen = new Set<string>([
    ...contracts.map((c) => c.terms.spec.identity.venue),
    ...setAside.map((c) => c.venue),
  ]);
  const absent = usable
    .filter((r) => !seen.has(r.venue))
    .map((r) =>
      withoutData(r.venue, "missing", [
        loaded === null ? "game not known" : "no contract for this outcome on the venue",
      ]),
    );
  const left = [...restricted, ...setAside, ...absent];
  // A reference price is checked as a venue is: by its registry source, default deny (review MI-1).
  const references: ReferenceInput[] = (loaded?.references ?? []).map((r) => {
    const id: unknown = r.sourceId;
    const checked = sourceRights(typeof id === "string" ? id : null, rightsOptions);
    return {
      kind: "reference",
      source: r.source,
      sourceId: checked.source,
      price: checked.usable ? r.price : null,
      at: checked.usable ? r.at : null,
      ...(r.maxAgeMs === undefined ? {} : { maxAgeMs: r.maxAgeMs }),
      ...(checked.usable ? {} : { restricted: { reason: checked.reasons.join("; ") } }),
    };
  });
  // Venue order as configured, then contract id: never the order the loader returned (review MI-11).
  const place = (c: LoadedContract): number => order.indexOf(c.terms.spec.identity.venue);
  const sorted = [...contracts].sort(
    (a, b) =>
      place(a) - place(b) ||
      compareText(a.terms.spec.identity.contractId, b.terms.spec.identity.contractId),
  );
  const judged = sorted.map((c) => ({ c, mismatch: mismatch(c, input) }));
  const anchor = judged.find((j) => j.mismatch.length === 0)?.c;
  const anchorId = anchor?.terms.spec.identity.contractId ?? null;
  const quotes: BookQuoteInput[] = judged.map(({ c, mismatch: why }) => ({
    kind: "book",
    venue: c.terms.spec.identity.venue,
    contractId: c.terms.spec.identity.contractId,
    book: why.length > 0 ? null : c.book,
    venueTs: c.venueTs,
    receivedAt: c.receivedAt,
    staleMs: c.staleMs,
    ...(c.feedStaleReasons ? { feedStaleReasons: c.feedStaleReasons } : {}),
    equivalence:
      why.length > 0 || anchor === undefined
        ? null
        : c === anchor
          ? "anchor"
          : compareContracts(anchor.terms, c.terms, deps.equivalence ?? {}),
    feeVersions: c.feeVersions,
    feeType: c.feeType,
    ...(why.length > 0 ? { unmatched: { reasons: why } } : {}),
  }));
  let result: VenueComparison;
  try {
    result = compareVenues({
      side: input.side,
      sizeContracts: input.sizeContracts,
      asOf: now,
      anchorContractId: anchorId ?? "",
      quotes: [...quotes, ...references],
    });
  } catch {
    return nothing(noData(COULD_NOT_COMPUTE), COULD_NOT_COMPUTE);
  }
  const rows = result.rows.map(shape);
  const shown = [...rows.filter((r) => r.label === "executable"), ...left];
  if (anchor === undefined)
    return nothing(
      shown,
      "no venue with usable data for this game and outcome",
      rows.filter((r) => r.label === "reference"),
    );
  // A venue asked for and left out (restricted, set aside, or no contract) makes the comparison incomplete: nothing is named (review MI-4).
  const partial = left.length > 0 && result.comparison.reason === null;
  return {
    ...head,
    anchorContractId: anchorId,
    rows: [...rows, ...left],
    comparison: {
      ...result.comparison,
      ...(partial
        ? {
            status: "not_comparable" as const,
            reason:
              "not every venue has usable data for this game and outcome: the comparison is incomplete and no venue is named",
            best: null,
            ranked: [],
            differenceToNext: null,
          }
        : {}),
      complete: result.comparison.complete && left.length === 0,
      excluded: [...result.comparison.excluded, ...left.map(excludedOf)],
    },
  };
}

export const COMPARISON_TOOL_NAME = "compare_venue_prices";

/**
 * The tool, for an assistant allowlist. An assistant tool's result is sent
 * to a model provider, so the provider must be named: there is no default
 * and no way to build the tool without the provider rights check.
 * The deps are read ONCE, here, into a frozen copy: changing the object
 * passed in afterwards (or a getter on it) cannot turn the provider check
 * off, and no rights reader is taken, so the registries always decide.
 * @param deps the venues, the loader and the model provider the result goes to
 * @throws when no model provider is named, or a rights reader is passed
 */
export function comparisonTool(deps: ComparisonToolWiring): AssistantTool<ComparisonToolInput> {
  const given = deps as Partial<ComparisonToolDeps>;
  const destination: unknown = given.inferenceDestination;
  if (typeof destination !== "string" || destination.trim() === "")
    throw new Error(
      "comparisonTool: inferenceDestination (the model provider the result is sent to) is required",
    );
  if (given.rights !== undefined)
    throw new Error("comparisonTool: a rights reader cannot be injected into the tool");
  const equivalence = given.equivalence;
  const fixed: ComparisonToolDeps = Object.freeze({
    venues: Object.freeze([...deps.venues]),
    load: deps.load,
    inferenceDestination: destination,
    ...(equivalence
      ? {
          equivalence: Object.freeze({
            ...(equivalence.expiryToleranceMs !== undefined
              ? { expiryToleranceMs: equivalence.expiryToleranceMs }
              : {}),
          }),
        }
      : {}),
  });
  return {
    name: COMPARISON_TOOL_NAME,
    description:
      "For one game outcome, side and size: what the order would cost on each venue's book (average fill, fees, slippage, spread, depth, quote age), each row labelled executable or reference, with missing, stale, partial and restricted data marked. Names a best net price only when every venue's contract is equivalent and every book is usable, fresh and fills the whole size; otherwise none is named.",
    kind: "read",
    external: true,
    input: comparisonInput,
    run: (input, ctx: ToolContext) => runComparison(input, fixed, ctx.now),
  };
}

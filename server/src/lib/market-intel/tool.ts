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
 *     a venue that is not usable comes back `restricted` with no prices;
 *  2. judges every loaded contract against the first one (MKT-02);
 *  3. runs the comparison (MKT-03) and shapes it as plain JSON.
 *
 * Where the contracts, books and fee schedules come from is the caller's:
 * `ComparisonLoader` is injected. No loader over the stores is written
 * here, and nothing in this file fetches or records venue data.
 */

import { z } from "zod";
import type { AssistantTool, ToolContext } from "../assistant/registry.ts";
import type { FeeVersion } from "../costs/schedule.ts";
import type { OrderBook } from "../venue-data/model.ts";
import {
  COMPARISON_NOTE,
  compareVenues,
  type BookQuoteInput,
  type ExecutableQuote,
  type ExecutableRow,
  type ReferenceInput,
  type ReferenceRow,
  type RowStatus,
  type VenueComparison,
} from "./compare.ts";
import { compareContracts, type EquivalenceOptions } from "./equivalence.ts";
import type { ContractTerms } from "./terms.ts";
import { venueRights, type RightsReader, type VenueRights } from "./venue-rights.ts";

export const comparisonInput = z
  .object({
    gameId: z.string().min(1).max(128).describe("The game's id, as the schedule lists it"),
    outcome: z
      .enum(["home", "away", "draw"])
      .describe("Which outcome's YES contract to compare; draw only where the market has one"),
    side: z.enum(["buy", "sell"]).default("buy"),
    sizeContracts: z.number().positive().max(1_000_000).describe("Order size in contracts"),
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

export interface LoadedComparison {
  contracts: readonly LoadedContract[];
  references: readonly ReferenceInput[];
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
  /** The model provider the result goes to, when the rights check should cover it. */
  inferenceDestination?: string;
  equivalence?: EquivalenceOptions;
}

export const LABELS = {
  executable: "a venue's book walked for the asked size, fees included where known",
  reference: "a price that cannot be taken; context only, never ranked",
  restricted: "the venue's data may not be used here: no price is shown",
  missing: "no book, or nothing on the asked side",
  stale: "the book was not confirmed recently enough: no price is shown",
  partial: "the book fills only part of the asked size",
  not_equivalent: "the contract pays on different terms from the anchor contract",
  ambiguous: "the contract's terms are not fully known, so it cannot be matched",
  fees_unavailable: "a fee could not be computed, so there is no net price",
  fees_unconfirmed: "the fee schedule in force has not been reviewed",
} as const;

const iso = (ms: number | null): string | null =>
  ms !== null && Number.isFinite(ms) ? new Date(ms).toISOString() : null;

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

/**
 * Run the comparison.
 * @param input the game, outcome, side and size
 * @param deps the venues, the loader and the rights reader
 * @param now unix ms: the as_of of the comparison
 */
export async function runComparison(
  input: ComparisonToolInput,
  deps: ComparisonToolDeps,
  now: number,
): Promise<ComparisonToolResult> {
  const rightsOptions = {
    ...(deps.rights ? { reader: deps.rights } : {}),
    ...(deps.inferenceDestination !== undefined
      ? { inferenceDestination: deps.inferenceDestination }
      : {}),
  };
  const rights = [...new Set(deps.venues)].map((v) => venueRights(v, rightsOptions));
  const usable = rights.filter((r) => r.usable);
  const restricted = rights
    .filter((r) => !r.usable)
    .map((r) => withoutData(r.venue, "restricted", r.reasons));
  const head = { ...input, asOf: iso(now), labels: LABELS, rights };
  const loaded =
    usable.length > 0
      ? await deps.load(
          input,
          usable.map((r) => r.venue),
          now,
        )
      : null;
  // A loader that hands back a venue it was not asked for is not trusted with it.
  const contracts = (loaded?.contracts ?? []).filter((c) =>
    usable.some((r) => r.venue === c.terms.spec.identity.venue),
  );
  const seen = new Set<string>(contracts.map((c) => c.terms.spec.identity.venue));
  const absent = usable
    .filter((r) => !seen.has(r.venue))
    .map((r) =>
      withoutData(r.venue, "missing", [
        loaded === null ? "game not known" : "no contract for this outcome on the venue",
      ]),
    );
  const left = [...restricted, ...absent];
  const anchor = contracts.at(0);
  if (anchor === undefined)
    return {
      ...head,
      anchorContractId: null,
      rows: left,
      comparison: {
        status: "not_comparable",
        reason: "no venue with usable data for this game and outcome",
        best: null,
        ranked: [],
        differenceToNext: null,
        complete: false,
        excluded: left.map(excludedOf),
        note: COMPARISON_NOTE,
      },
    };
  const anchorId = anchor.terms.spec.identity.contractId;
  const quotes: BookQuoteInput[] = contracts.map((c, n) => ({
    kind: "book",
    venue: c.terms.spec.identity.venue,
    contractId: c.terms.spec.identity.contractId,
    book: c.book,
    venueTs: c.venueTs,
    receivedAt: c.receivedAt,
    staleMs: c.staleMs,
    ...(c.feedStaleReasons ? { feedStaleReasons: c.feedStaleReasons } : {}),
    equivalence: n === 0 ? "anchor" : compareContracts(anchor.terms, c.terms, deps.equivalence),
    feeVersions: c.feeVersions,
    feeType: c.feeType,
  }));
  const result = compareVenues({
    side: input.side,
    sizeContracts: input.sizeContracts,
    asOf: now,
    anchorContractId: anchorId,
    quotes: [...quotes, ...(loaded?.references ?? [])],
  });
  return {
    ...head,
    anchorContractId: anchorId,
    rows: [...result.rows.map(shape), ...left],
    comparison: {
      ...result.comparison,
      complete: result.comparison.complete && left.length === 0,
      excluded: [...result.comparison.excluded, ...left.map(excludedOf)],
    },
  };
}

export const COMPARISON_TOOL_NAME = "compare_venue_prices";

/**
 * The tool, for an assistant allowlist.
 * @param deps the venues, the loader and the rights reader
 */
export function comparisonTool(deps: ComparisonToolDeps): AssistantTool<ComparisonToolInput> {
  return {
    name: COMPARISON_TOOL_NAME,
    description:
      "For one game outcome, side and size: what the order would cost on each venue's book (average fill, fees, slippage, spread, depth, quote age), each row labelled executable or reference, with missing, stale, partial and restricted data marked. Names a best net price only when the contracts are equivalent and every book is fresh and complete.",
    kind: "read",
    external: true,
    input: comparisonInput,
    run: (input, ctx: ToolContext) => runComparison(input, deps, ctx.now),
  };
}

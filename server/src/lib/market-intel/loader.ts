/**
 * MKT-03 — the comparison's loader over the stores (Phase A, pull request
 * A4): one stored contract per venue for the asked game and outcome, with
 * its spec, its last book and its fee schedules, as they were known at
 * `now`, except what the stores keep only as it is today: the start the
 * venue states (`venue_contracts.starts_at`), the match to the game and
 * whether a rules change has been reviewed. It reads and nothing else: no
 * venue is asked for anything, nothing is recorded, and every figure comes
 * from a stored reader:
 *
 *  - the game, its teams and the sportsbook consensus: `getCrossVenue`;
 *  - the contracts, their mapping and status: `getMarket`;
 *  - the rules in force: `getSpec` (Task 013);
 *  - whether the book can be called current: `getExecutablePrice`; the
 *    levels behind its answer: `latestBook`;
 *  - the fee schedules: Task 016's `versionsOf`.
 *
 * Only `LOADER_VENUES` are ever read, whatever the caller passes. Kalshi is
 * not one of them: whether its data may be used is undecided (plan,
 * decision 3).
 *
 * A contract is set aside, with its reasons and no price, when what it pays
 * on is not settled here: its mapping awaits review, it has no spec, its
 * rules changed and await review (whichever version changed them), or its
 * spec and its mapping disagree. The stored readers look a contract up by
 * its id alone, so one whose spec, view or book is another venue's is set
 * aside too.
 *
 * A book's age is counted from when that book was received, not from the
 * feed's last heartbeat, and never past `MAX_STALE_MS`; a feed that did not
 * confirm it, a top of book that has moved since, a market that is not
 * open and a level that cannot be read all make it stale. The venue's own
 * timestamp has no such limit: it is when the book last changed, which in a
 * quiet market is rightly long before it was received.
 *
 * Used by the ops assistant's `compare_game` behind the owner's
 * switch (`game-rows.ts`), which asks it only for venues cleared for the
 * model provider (D-204: Polymarket). No route or page uses it.
 */

import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueContracts } from "../../db/schema/venue-data-contracts.ts";
import { getSpec, hasUnreviewedChange } from "../contract-spec/store.ts";
import { versionsOf } from "../costs/store.ts";
import { makeBook } from "../venue-data/book.ts";
import type { ContractView } from "../venue-data/market-view.ts";
import type { BookLevel, OrderBook, VenueId } from "../venue-data/model.ts";
import { getMarket } from "../venue-data/read.ts";
import { getCrossVenue } from "../venue-data/read-cross-venue.ts";
import { getExecutablePrice } from "../venue-data/read-executable.ts";
import { latestBook } from "../venue-data/read-rows.ts";
import { level, roundP } from "../venue-data/units.ts";
import { MAX_STALE_MS, sizeAllowed, type ReferenceInput } from "./compare.ts";
import { expiryFromSpec, isTimeMs, type OutcomeStructure } from "./terms.ts";
import type {
  ComparisonLoader,
  ComparisonToolInput,
  LoadedContract,
  SetAsideContract,
} from "./tool.ts";

/** The venues the loader reads. Adding one needs its own rights decision. */
export const LOADER_VENUES = ["polymarket"] as const satisfies readonly VenueId[];
type LoaderVenue = (typeof LOADER_VENUES)[number];

/**
 * What each venue's contracts pay out in. Polymarket: "a winning token
 * redeems for 1 pUSD" (docs/venues/polymarket-account-api.md, sections 3
 * and 6). pUSD is not USDC, and the USD and USDC decision does not cover it.
 */
export const SETTLEMENT_CURRENCY: Readonly<Record<LoaderVenue, string>> = { polymarket: "pUSD" };

/** Registry id of the stored consensus's source (Task 001). */
const CONSENSUS_SOURCE = "the-odds-api";

/**
 * When each contract's venue says its game starts. Not as of `now`: the
 * table keeps one row per contract, overwritten when the venue moves the
 * game, so a comparison made for a past time sees the start as last stated.
 */
async function statedStarts(
  db: DB,
  venue: VenueId,
  ids: string[],
): Promise<Map<string, number | null>> {
  const c = venueContracts;
  const rows = await db
    .select({ id: c.contractId, startsAt: c.startsAt })
    .from(c)
    .where(and(eq(c.venue, venue), inArray(c.contractId, ids)));
  return new Map(rows.map((r) => [r.id, r.startsAt?.getTime() ?? null]));
}

/** The stored readers the loader uses; tests without a database replace them. */
export const STORED_READERS = {
  crossVenue: getCrossVenue,
  market: getMarket,
  spec: getSpec,
  unreviewedChange: hasUnreviewedChange,
  executable: getExecutablePrice,
  book: latestBook,
  feeVersions: versionsOf,
  starts: statedStarts,
};
export type StoredReaders = typeof STORED_READERS;

/** A stored side as levels; null when any of it cannot be read, since a dropped level changes the price. */
function levels(rows: unknown): BookLevel[] | null {
  if (!Array.isArray(rows)) return null;
  const out = rows.map((r: unknown) =>
    Array.isArray(r) && typeof r[0] === "string" && typeof r[1] === "string"
      ? level(r[0], r[1])
      : null,
  );
  return out.every((l) => l !== null) ? out : null;
}

function storedBook(row: { bids: unknown; asks: unknown }): OrderBook | null {
  const bids = levels(row.bids);
  const asks = levels(row.asks);
  return bids && asks ? makeBook(bids, asks) : null;
}

const winnerOf = (c: ContractView): string | null =>
  c.mapping.outcome?.kind === "winner" ? c.mapping.outcome.teamKey : null;

/** Two outcomes when the market's own contracts are one per team; anything else is not known. */
function structureOf(
  c: ContractView,
  all: readonly ContractView[],
  teams: readonly string[],
): OutcomeStructure | null {
  const legs = all.filter((x) => x.contract.marketId === c.contract.marketId).map(winnerOf);
  return legs.length === 2 && teams.every((t) => legs.includes(t)) ? "two_way" : null;
}

/** "nfl" from "nfl:BUF", when both teams carry the same league. */
function leagueOf(home: string, away: string): string | null {
  const [a, b] = [home, away].map((k) => (k.includes(":") ? k.split(":")[0] : undefined));
  return a !== undefined && a !== "" && a === b ? a : null;
}

/** The consensus as a reference price for the asked team; the tool checks its rights. */
function consensusReference(
  c: { pHome: number; asOf: number } | null,
  outcome: ComparisonToolInput["outcome"],
): ReferenceInput[] {
  if (c === null || outcome === "draw") return [];
  return [
    {
      kind: "reference",
      source: "sportsbook consensus, given a decided game",
      sourceId: CONSENSUS_SOURCE,
      price: outcome === "home" ? c.pHome : roundP(1 - c.pHome),
      at: c.asOf,
    },
  ];
}

/**
 * The loader over the stores.
 * @param db the Drizzle client
 * @param read the stored readers (injectable for tests)
 * @returns a loader that gives null for a game not on the schedule, and throws on malformed input or a failed read
 */
export function storedComparisonLoader(
  db: DB,
  read: StoredReaders = STORED_READERS,
): ComparisonLoader {
  return async (input, asked, now) => {
    if (!isTimeMs(now)) throw new Error("storedComparisonLoader: as_of must be a time");
    if (!sizeAllowed(input.sizeContracts))
      throw new Error("storedComparisonLoader: size is not one that can be compared");
    const venues = LOADER_VENUES.filter((v) => asked.includes(v));
    if (venues.length === 0) return { contracts: [], references: [] };
    const game = await read.crossVenue(db, input.gameId, now, undefined, venues);
    if (game === null) return null;
    const references = consensusReference(game.consensus, input.outcome);
    const teams = [game.homeTeamKey, game.awayTeamKey];
    const team =
      input.outcome === "home"
        ? game.homeTeamKey
        : input.outcome === "away"
          ? game.awayTeamKey
          : null;
    const winners = (await read.market(db, input.gameId, now, venues)).contracts.filter(
      (c) => c.contract.marketKind === "moneyline",
    );
    // A winner contract whose outcome was not read may be the one asked for: it is set aside below.
    const found = winners.flatMap((c) => {
      const venue = venues.find((v) => v === c.contract.venue);
      const winner = winnerOf(c);
      return venue !== undefined && (winner === null || winner === team) ? [{ c, venue }] : [];
    });
    if (found.length === 0) return { contracts: [], references };
    const contracts: LoadedContract[] = [];
    const setAside: SetAsideContract[] = [];
    for (const { c, venue } of found) {
      const id = c.contract.contractId;
      const spec = await read.spec(db, id, now);
      const reasons: string[] = [];
      if (c.mapping.status !== "mapped")
        reasons.push("the contract's match to the game awaits the owner's review");
      if (winnerOf(c) === null)
        reasons.push("which outcome the contract's YES pays on is not known");
      if (spec === null) reasons.push("no contract spec in force at as_of");
      else {
        const s = spec.spec.identity;
        if (await read.unreviewedChange(db, venue, id, now))
          reasons.push("the contract's rules changed and await the owner's review");
        if (s.venue !== venue) reasons.push("the stored spec is another venue's");
        if (
          s.contractId !== id ||
          s.canonicalGameId !== input.gameId ||
          s.homeTeamKey !== game.homeTeamKey ||
          s.awayTeamKey !== game.awayTeamKey ||
          s.outcome?.kind !== "winner" ||
          s.outcome.teamKey !== winnerOf(c)
        )
          reasons.push("the contract's spec and its match to the game disagree");
      }
      if (spec === null || reasons.length > 0) {
        setAside.push({ venue, contractId: id, reasons });
        continue;
      }
      const [view, row, feeVersions, starts] = await Promise.all([
        read.executable(db, id, input.side, input.sizeContracts, now),
        read.book(db, id, new Date(now)),
        read.feeVersions(db, venue),
        read.starts(db, venue, [id]),
      ]);
      if ((view !== null && view.venue !== venue) || (row !== null && row.venue !== venue)) {
        const reason = "the stored book is another venue's";
        setAside.push({ venue, contractId: id, reasons: [reason] });
        continue;
      }
      const book = row === null ? null : storedBook(row);
      const receivedAt = row?.receivedAt.getTime() ?? null;
      const stale = view === null ? ["the contract is not in the store"] : [...view.staleReasons];
      if (view?.flags.includes("book_older_than_top")) stale.push("book_older_than_top");
      if (view !== null && view.bookReceivedAt !== receivedAt)
        stale.push("the stored book changed while it was read");
      if (row !== null && book === null) stale.push("a stored level could not be read");
      if (c.status !== "open") stale.push(`market status is ${c.status ?? "not known"}, not open`);
      const fee = spec.spec.trading.feeScheduleRef;
      contracts.push({
        terms: {
          spec: spec.spec,
          league: leagueOf(game.homeTeamKey, game.awayTeamKey),
          outcomes: structureOf(c, winners, teams),
          leg: null,
          settlementCurrency: SETTLEMENT_CURRENCY[venue],
          expiryMs: expiryFromSpec(spec.spec),
          startsAtMs: starts.get(id) ?? null,
        },
        book,
        venueTs: row?.venueTs.getTime() ?? null,
        receivedAt,
        // The feed's own threshold is in the reasons; this is the age of the stored book itself.
        staleMs: MAX_STALE_MS,
        feedStaleReasons: stale,
        feeVersions,
        feeType: fee.status === "known" ? fee.value : null,
      });
    }
    return { contracts, references, setAside };
  };
}

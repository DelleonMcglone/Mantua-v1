/**
 * Price-gap test — the reads. Every settled Polymarket winner contract
 * mapped to a game, at each decision time, with only what was stored at
 * that time: the book and its freshness (Task 012), the consensus (Task
 * 001), and `expected_value` at the fixed size with Task 016's cost model
 * (Tasks 013 to 017). After the decision time it reads what happened: the
 * recorded settlement payout, the closing consensus's payout probability
 * and the venue's last fresh book at kickoff. Reads only.
 */

import { and, eq, isNotNull, isNull, lt } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { venueContractMappings, venueContracts } from "../../db/schema/venue-data-contracts.ts";
import { outcomeProbs, payoutProbability } from "../contract-spec/payout.ts";
import { getSpec } from "../contract-spec/store.ts";
import { charged } from "../ev/backtest-read.ts";
import type { CostModel } from "../ev/costs.ts";
import { bookAt } from "../ev/ev-read-parts.ts";
import { expectedValue } from "../ev/expected-value.ts";
import { getClosingConsensus, getConsensus } from "../odds/read.ts";
import { forgetTopSeries } from "../uncertainty/read.ts";
import { makeBook, topOfBook } from "../venue-data/book.ts";
import type { MappedOutcome } from "../venue-data/mapping.ts";
import type { BookLevel, VenueId } from "../venue-data/model.ts";
import { latestTops, n } from "../venue-data/read-rows.ts";
import { level } from "../venue-data/units.ts";
import { DECISIONS, SIZE_CONTRACTS } from "./plan.ts";
import type { PriceGapInput } from "./report.ts";
import { sideOf, type GameAtDecision, type Side, type SideEval, type Team } from "./rule.ts";

const VENUE: VenueId = "polymarket";

const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);

interface ContractRow {
  contractId: string;
  gameId: string;
  kickoffMs: number;
  seasonType: "REG" | "POST";
  team: Team;
  /** The recorded settlement payout, or null when not settled yet. */
  payout: number | null;
}

/** Mapped Polymarket winner contracts of games that have kicked off. */
async function winnerContracts(db: DB, now: number): Promise<ContractRow[]> {
  const [c, m, g, s] = [venueContracts, venueContractMappings, canonicalGames, contractSettlements];
  const rows = await db
    .select({
      contractId: c.contractId,
      gameId: g.gameId,
      kickoff: g.kickoffAt,
      seasonType: g.seasonType,
      home: g.homeTeamKey,
      away: g.awayTeamKey,
      outcome: m.outcome,
      payout: s.actualPayout,
    })
    .from(c)
    .innerJoin(m, and(eq(m.venue, c.venue), eq(m.contractId, c.contractId)))
    .innerJoin(g, eq(g.gameId, m.canonicalGameId))
    .leftJoin(s, and(eq(s.venue, c.venue), eq(s.contractId, c.contractId)))
    .where(
      and(
        eq(c.venue, VENUE),
        eq(c.marketKind, "moneyline"),
        eq(m.status, "mapped"),
        isNotNull(m.canonicalGameId),
        isNull(c.quarantinedAt),
        lt(g.kickoffAt, new Date(now)),
      ),
    );
  return rows.flatMap((r) => {
    const o = r.outcome as MappedOutcome | null;
    if (o?.kind !== "winner" || (o.teamKey !== r.home && o.teamKey !== r.away)) return [];
    return [
      {
        contractId: r.contractId,
        gameId: r.gameId,
        kickoffMs: r.kickoff.getTime(),
        seasonType: r.seasonType === "POST" ? ("POST" as const) : ("REG" as const),
        team: o.teamKey === r.home ? ("home" as const) : ("away" as const),
        payout: r.payout === null ? null : Number(r.payout),
      },
    ];
  });
}

/** The closing consensus's payout probability for a contract, under the spec in force at the decision time. */
async function closingPayout(db: DB, r: ContractRow, asOf: number): Promise<number | null> {
  const [close, spec] = await Promise.all([
    getClosingConsensus(db, r.gameId),
    getSpec(db, r.contractId, asOf),
  ]);
  if (!close || !spec) return null;
  const p = payoutProbability(spec.spec, outcomeProbs(Number(close.homeProb), r.seasonType));
  return p.supported ? p.expectedPayout : null;
}

/** The mid of the last stored book at kickoff, when it is fresh. */
async function venueCloseMid(db: DB, r: ContractRow): Promise<number | null> {
  const { book } = await bookAt(db, VENUE, r.contractId, r.kickoffMs);
  if (!book || book.stale) return null;
  return topOfBook(makeBook(levels(book.bids), levels(book.asks))).mid;
}

async function sideAt(
  db: DB,
  r: ContractRow & { payout: number },
  asOf: number,
  costs: CostModel,
): Promise<Side> {
  const { book } = await bookAt(db, VENUE, r.contractId, asOf);
  const state = book === null ? "none" : book.stale ? "stale" : "fresh";
  let evaluated: SideEval;
  let topMoved = false;
  if (book === null) evaluated = { evaluable: false, reason: "no order book at as_of" };
  else if (book.stale)
    evaluated = {
      evaluable: false,
      reason: `stale order book: ${book.staleReasons.join(", ")}`,
    };
  else {
    const ev = await expectedValue(db, r.contractId, "yes", SIZE_CONTRACTS, asOf, costs);
    evaluated = sideOf(ev, ev?.evaluable ? charged(ev.costs) : 0);
    const top = (await latestTops(db, [r.contractId], new Date(asOf))).at(0);
    const stored = book.asks.at(0)?.[0];
    topMoved =
      top !== undefined &&
      top.receivedAt.getTime() > book.receivedAt &&
      n(top.bestAsk) !== (stored === undefined ? null : Number(stored));
  }
  const traded = evaluated.evaluable;
  return {
    contractId: r.contractId,
    team: r.team,
    book: state,
    eval: evaluated,
    settlementPayout: r.payout,
    // what happened after the decision time is read only for sides the rule could consider
    closingPayoutProbability: traded ? await closingPayout(db, r, asOf) : null,
    venueCloseMid: traded ? await venueCloseMid(db, r) : null,
    topMoved,
  };
}

/**
 * @param db the Drizzle client (read-only in production)
 * @param costs Task 016's cost model
 * @param now unix ms: games that kicked off before it are counted
 */
export async function readPriceGap(db: DB, costs: CostModel, now: number): Promise<PriceGapInput> {
  const rows = await winnerContracts(db, now);
  const games = new Map<string, ContractRow[]>();
  for (const r of rows) games.set(r.gameId, [...(games.get(r.gameId) ?? []), r]);
  const byDecision: GameAtDecision[][] = [];
  for (const d of DECISIONS) {
    const out: GameAtDecision[] = [];
    for (const [gameId, all] of games) {
      const settled = all.filter((r): r is ContractRow & { payout: number } => r.payout !== null);
      const first = settled.at(0);
      if (!first) continue;
      const asOf = first.kickoffMs - d.offsetMs;
      const cons = await getConsensus(db, gameId, new Date(asOf));
      const sides: Side[] = [];
      for (const r of settled) sides.push(await sideAt(db, r, asOf, costs));
      // each as_of caches a week of the venue's top-of-book changes: keep one at a time
      forgetTopSeries();
      out.push({
        gameId,
        kickoffMs: first.kickoffMs,
        decision: d.label,
        asOf,
        consensusAsOf: cons ? cons.asOf.getTime() : null,
        sides,
      });
    }
    byDecision.push(out);
  }
  return { kickedOff: games.size, byDecision };
}

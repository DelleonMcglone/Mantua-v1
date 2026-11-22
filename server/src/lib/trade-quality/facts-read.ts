/**
 * Task 020 — the facts of one opportunity, gathered from the existing
 * modules' outputs and nothing recomputed: Task 019's scenario table
 * already ran Tasks 013–018 on the live inputs (its base row is the live
 * EV, the liquidity label and the recommended size) and gives the
 * robustness, the flips and the break-even; Task 012 gives staleness and
 * book flags; Task 017 the scheduled news times and the usual liquidity.
 */

import { evaluate } from "../ev/evaluate.ts";
import { bestWindow, gameType, newsTimes, type overTime } from "../liquidity/over-time.ts";
import { bookProfile } from "../liquidity/profile.ts";
import type { ScenarioContext } from "../scenarios/apply.ts";
import type { scenarioTable } from "../scenarios/table.ts";
import { opportunityOf } from "../sizing/size-read.ts";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { bookFlags } from "../venue-data/quality.ts";
import { level } from "../venue-data/units.ts";
import type { Facts } from "./types.ts";

export type History = ReturnType<typeof overTime>;
const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);

/**
 * @param ctx the scenario context at as_of (Task 019), holding the live inputs
 * @param table the standard scenario table for it
 * @param minPerDollar the owner's minimum net EV per dollar (Task 018 settings)
 * @param history the venue's liquidity-over-time rows (Task 017), when available
 */
export function factsOf(
  ctx: ScenarioContext,
  table: ReturnType<typeof scenarioTable>,
  minPerDollar: number,
  history: History = [],
): Facts {
  const i = ctx.inputs;
  const b = table.base;
  const pr = i.probability;
  const book = i.book ? makeBook(levels(i.book.bids), levels(i.book.asks)) : null;
  const profile = book ? bookProfile(book) : null;
  const live = evaluate({ ...i, size: Math.max(b.evaluatedAtContracts, 1) });
  const quote = opportunityOf(i).at(Math.max(b.evaluatedAtContracts, 1));
  const type = gameType(i.game.kickoffMs, pr?.pHome ?? null);
  const rows = history.filter(
    (h) => h.venue === (i.spec?.spec.identity.venue ?? "") && h.gameType === type,
  );
  const best = bestWindow(rows);
  const infoFlip = table.flips.some((f) => f.kind === "information");
  return {
    contractId: i.contractId,
    side: i.side,
    gameId: i.game.gameId,
    venue: i.spec?.spec.identity.venue ?? "unknown",
    asOf: i.asOf,
    kickoffMs: i.game.kickoffMs,
    signal:
      pr?.source === "signal"
        ? { approved: true, source: `${pr.signal}@${pr.version}`, evidence: pr.evidence }
        : { approved: false, source: "the market consensus", evidence: false },
    spec: {
      present: i.spec !== null,
      complete: i.spec?.complete ?? false,
      missing: i.spec?.missing ?? [],
      unreviewedChange: i.spec?.reviewStatus === "changed_review",
      version: i.spec?.version ?? null,
    },
    data: {
      stale: i.book?.stale ?? true,
      staleReasons: i.book ? i.book.staleReasons : ["no order book at as_of"],
      qualityFlags: profile
        ? bookFlags({
            bestBid: profile.bestBid,
            bestAsk: profile.bestAsk,
            receivedAt: i.book?.receivedAt ?? i.asOf,
          })
        : [],
    },
    liquidity: {
      label: b.liquidityLabel,
      reasons: live.evaluable ? live.liquidity.reasons : [],
      executableAtSize: live.evaluable && live.price.complete,
      depthNow: profile?.ask.bands.find((x) => x.band === 0.02)?.contracts ?? null,
      depthUsuallyLater: rows.find((r) => r.bucket === best)?.medianDepth2c ?? null,
      bestWindow: best,
    },
    ev: {
      label: b.label,
      netEvPerContract: b.netEvPerContract,
      interval: b.netEvInterval,
      perDollar:
        b.netEvPerContract !== null && quote
          ? Math.round((b.netEvPerContract / quote.price) * 10_000) / 10_000
          : null,
      minPerDollar,
      notEvaluable: b.notEvaluable,
      afterCosts: i.costs !== null,
    },
    size: {
      contracts: b.recommendedContracts,
      dollars: b.recommendedDollars,
      reason: b.sizeReason,
      bindingLimit: b.bindingLimit,
      minOrder: opportunityOf(i).minOrder,
    },
    robustness: {
      label: table.robustness.label,
      why: table.robustness.why,
      flips: table.flips.map((f) => ({ scenario: f.scenario, kind: f.kind })),
      waitNote: table.wait,
      breakEvenPriceMoveCents: table.breakEven.priceMoveCents,
    },
    // Task 009 classifies a model's disagreement with the market; the consensus has none
    disagreement: null,
    pending: newsTimes(i.game.kickoffMs)
      .filter((n) => n.t > i.asOf)
      .map((n) => ({
        what: n.kind,
        at: n.t,
        wouldFlip: infoFlip && n.kind.startsWith("inactives"),
      })),
    gap: { payoutProbability: b.payoutProbability, marketMid: profile?.mid ?? null },
    price: {
      average: live.evaluable ? live.price.averagePrice : null,
      effective: quote?.price ?? null,
    },
    sources: {
      ...b.sources,
      scenarioTable: "standard set v1",
      bookReceivedAt: i.book?.receivedAt ?? null,
    },
  };
}

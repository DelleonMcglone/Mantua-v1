/**
 * Task 017 — `liquidity_profile(contract_id, as_of)`: the profile (depth
 * bands, spread, concentration, recent activity), the label, capacity of
 * both kinds with the curve, the reliability measures, timing notes and
 * source ids, using only data at or before as_of. Stale and other
 * not-tradeable books get a label and no capacity. Prices, EV, intervals
 * and costs are Tasks 012, 014, 015 and 016's.
 */

import type { DB } from "../../db/client.ts";
import { costModelFromDb } from "../costs/store.ts";
import type { CostModel } from "../ev/costs.ts";
import { evaluate } from "../ev/evaluate.ts";
import { readEvInputs } from "../ev/ev-inputs-read.ts";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import { liquidityOf } from "./ev-liquidity.ts";
import { liquidityLabel } from "./label.ts";
import { bestWindow, gameType, newsTimes, type overTime } from "./over-time.ts";
import { bookProfile, combineProfiles } from "./profile.ts";
import { recentActivity, reliabilityFor, venueReliability } from "./reliability-read.ts";

const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);

/**
 * @param db the Drizzle client
 * @param contractId the contract (bought as YES)
 * @param asOf unix ms
 * @param costs Task 016's cost model (loaded from the database when omitted)
 * @param history the venue's liquidity-over-time rows (`liquidity:report`), for the timing note
 * @returns the profile, or null when the contract or its game is unknown
 */
export async function liquidityProfile(
  db: DB,
  contractId: string,
  asOf: number,
  costs?: CostModel,
  history: ReturnType<typeof overTime> = [],
) {
  const model = costs ?? (await costModelFromDb(db));
  const base = await readEvInputs(db, contractId, "yes", 1, asOf, model);
  if (!base) return null;
  const venue = base.spec?.spec.identity.venue ?? "polymarket";
  const min = base.spec?.spec.trading.minOrderSize;
  const minOrder = min?.status === "known" ? min.value : 1;
  const i = { ...base, size: minOrder };
  const [venueRel, recent] = await Promise.all([
    venueReliability(db, venue, asOf),
    recentActivity(db, venue, contractId, asOf),
  ]);
  const profile = i.book ? bookProfile(makeBook(levels(i.book.bids), levels(i.book.asks))) : null;
  // the book is judged by the reliability measured on books of its own liquidity level
  const reliability = reliabilityFor(venueRel, profile?.spread ?? null);
  const label = profile
    ? liquidityLabel(
        profile,
        { stale: i.book?.stale ?? false, reasons: i.book?.staleReasons ?? [] },
        minOrder,
        reliability,
      )
    : { label: "not tradeable" as const, reasons: ["no order book at as_of"] };
  const ev = evaluate(i);
  const liq = label.label === "not tradeable" ? null : liquidityOf(i, ev);
  const cons = i.probability?.pHome ?? null;
  const type = gameType(i.game.kickoffMs, cons);
  const best = bestWindow(history.filter((h) => h.venue === venue && h.gameType === type));
  const narrowing = ev.evaluable
    ? ((ev.netEv ?? ev.ev).interval.uncertainty.narrowing.at(0) ?? null)
    : null;
  return {
    contractId,
    asOf,
    venue,
    label: label.label,
    reasons: label.reasons,
    /** Task 014's label for the EV behind the capacity: the consensus is never an edge. */
    evLabel: ev.label,
    profile,
    recent,
    reliability: {
      ...venueRel.byLevel[reliability.level],
      level: reliability.level,
      venue: venueRel,
    },
    capacity: liq
      ? {
          ...liq.capacity,
          usableDepth: liq.usableDepth,
          displayedDepth: liq.displayedDepth,
          depthDiscount: liq.depthDiscount,
          basis: liq.basis,
        }
      : null,
    curve: liq?.curve ?? [],
    notEvaluable: ev.evaluable ? null : ev.reason,
    crossVenue: {
      combined: profile ? combineProfiles([{ venue, profile }]) : [],
      note: "one venue priced (D-164): the combined view and the split simulation have nothing to add",
    },
    timing: {
      gameType: type,
      liquidityUsuallyBest: best,
      uncertaintyNarrows: narrowing,
      scheduledNews: newsTimes(i.game.kickoffMs).map((n) => ({
        kind: n.kind,
        at: new Date(n.t).toISOString(),
      })),
      note: `${best ? `Liquidity for ${type} games on ${venue} is usually best in the ${best} window.` : "No liquidity history for this venue and game type yet."} ${narrowing ? `The interval would narrow most ${narrowing.ifResolved} (80% width ${String(narrowing.width80)}).` : ""} Trading earlier means less information; later, the price may have moved.`.trim(),
    },
    sources: {
      specVersion: i.spec?.version ?? null,
      bookReceivedAt: i.book?.receivedAt ?? null,
      costModel: model.id,
      feeScheduleVersion: ev.evaluable ? (ev.costs?.schedule.version ?? null) : null,
      probability: ev.evaluable ? ev.sources.probability : null,
    },
  };
}

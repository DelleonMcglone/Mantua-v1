/**
 * Task 027 — placing a paper order: the user's action (no agent places
 * one). The simulation settings in force are fixed on the order; the
 * pre-trade checks run on the stored data at the placement time; the
 * order is recorded as new and then accepted or rejected with every
 * reason. For a buy, Task 016's predicted costs at placement are kept so
 * each fill can be compared with them. The liquidity label (Task 017) is
 * kept for the optimism check. The checks and the records are one turn
 * (`turn.ts`): orders sent at the same moment are checked one after the
 * other, each seeing the ones before it. Nothing here can reach a venue: a paper
 * order is only ever filled by the engine, against stored data.
 */

import type { DB } from "../../db/client.ts";
import { estimateCostsAt } from "../costs/estimate-read.ts";
import { liquidityLabel } from "../liquidity/label.ts";
import { bookProfile } from "../liquidity/profile.ts";
import { makeBook } from "../venue-data/book.ts";
import { getExecutablePrice } from "../venue-data/read-executable.ts";
import { latestBook } from "../venue-data/read-rows.ts";
import { level } from "../venue-data/units.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { micro, num, text, type Micro } from "../pnl/dec.ts";
import { preTradeChecks } from "./checks.ts";
import { preTradeContext } from "./context-read.ts";
import { readSimSettings, simSettingsAt } from "./settings.ts";
import { appendTransitions, insertOrder } from "./store.ts";
import { latestPaperTime, paperTurn } from "./turn.ts";
import type { Mode, OrderRequest, Transition } from "./types.ts";

const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);

/**
 * @param db the Drizzle client
 * @param o the order
 * @param t the placement time
 * @param mode live paper or replay
 * @param venue the contract's venue
 * @returns the order id, its state and the reasons and warnings
 */
export async function placeOrder(
  db: DB,
  o: OrderRequest,
  t: number,
  mode: Mode,
  venue = "polymarket",
) {
  const v = simSettingsAt(readSimSettings().versions, t);
  if (!v) throw new Error("no simulation settings in force: no paper order can be placed");
  const extra = await placementFacts(db, o, t);
  return paperTurn(db, mode, async (tx) => {
    const asOf = await latestPaperTime(tx, mode, t);
    const checks = preTradeChecks(o, await preTradeContext(tx, venue, o, t, mode, asOf));
    const id = await insertOrder(
      tx,
      {
        ...o,
        // a preview backs one order: a second order naming it is recorded without the link
        previewId: checks.reasons.some((r) => r.startsWith("the trade preview was already used"))
          ? null
          : o.previewId,
        venue,
        mode,
        placedAt: t,
        settingsVersion: v.version,
      },
      {
        checks: {
          reasons: checks.reasons,
          warnings: checks.warnings,
          reserve: text(checks.reserve),
        },
        ...extra,
      },
    );
    const xs: Transition[] = [
      { orderId: id, at: t, state: "new", reason: "placed by the owner", filled: 0n },
      checks.ok
        ? {
            orderId: id,
            at: t,
            state: "accepted",
            reason: "every pre-trade check passed",
            filled: 0n,
          }
        : { orderId: id, at: t, state: "rejected", reason: checks.reasons.join("; "), filled: 0n },
    ];
    await appendTransitions(tx, xs);
    return {
      orderId: id,
      state: checks.ok ? "accepted" : "rejected",
      reasons: checks.reasons,
      warnings: checks.warnings,
      settingsVersion: v.version,
    };
  });
}

/** Predicted costs, the decision mid and the liquidity label at placement. */
async function placementFacts(db: DB, o: OrderRequest, t: number) {
  const row = await latestBook(db, o.contractId, new Date(t));
  const book = row
    ? makeBook(levels(row.bids as [string, string][]), levels(row.asks as [string, string][]))
    : null;
  const profile = book ? bookProfile(book) : null;
  const view =
    o.quantity > 0n ? await getExecutablePrice(db, o.contractId, o.side, num(o.quantity), t) : null;
  const label =
    profile && view
      ? liquidityLabel(profile, { stale: view.stale, reasons: view.staleReasons }, 0, {
          fragileShare: null,
          refillShare: null,
        }).label
      : null;
  const ask = profile?.bestAsk ?? null;
  const taker =
    o.kind === "market" || (o.limitPrice !== null && ask !== null && num(o.limitPrice) >= ask);
  const predicted =
    o.side === "buy"
      ? // nested, so an estimate that fails leaves the caller's transaction usable
        await db
          .transaction((tx) =>
            estimateCostsAt(
              tx as unknown as DB,
              o.contractId,
              "yes",
              num(o.quantity),
              t,
              taker ? "taker" : "maker",
            ),
          )
          .catch(() => null)
      : { available: false, reason: "Task 016 estimates buys only" };
  const mid: Micro | null = profile?.mid == null ? null : micro(profile.mid);
  return { predictedCosts: predicted, decisionMid: mid, label };
}

/**
 * Plan B3 — the paper account a simulated routing decision is made against:
 * the ledger's capital and positions now (Tasks 022 and 024), and beside them
 * what the ledger does not hold yet:
 *
 *   - paper orders still working, at the most they can cost;
 *   - what the simulated runs of other previews bought, as far as the paper
 *     order of the same preview does not already cover it. So two runs
 *     decided one after the other cannot both use the same room, although
 *     simulated fills are never posted to the ledger.
 *
 * The preview's own paper order is not counted while it works: the run stands
 * for the same purchase. If it has already filled it is in the ledger and is
 * counted, which can only refuse more. The orders are read before the ledger:
 * one that fills in between is counted twice, never missed.
 *
 * The loss limits and drawdown responses, which the simulator does not apply
 * itself, are applied here: an unknown risk state, a stop on new actionable
 * trades and a required investigation each refuse. Read-only.
 */

import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { tradePreviews } from "../../db/schema/trade-previews.ts";
import type { FeeParams } from "../costs/schedule.ts";
import type { GameMeta } from "../exposure/correlation-model.ts";
import { exposureInputs } from "../exposure/positions-read.ts";
import { payoutRulesAt } from "../exposure/rules-read.ts";
import type { ExposurePosition } from "../exposure/types.ts";
import { fold, type LocalOrder, type RouterExposure } from "../external-exec-sim/index.ts";
import { databaseRuns } from "../external-exec-sim/order-log-db.ts";
import { worstBuyMicro } from "../external-exec-sim/units.ts";
import { contractInfo } from "../ledger/read.ts";
import { logger } from "../logger.ts";
import { getConsensus } from "../odds/read.ts";
import { isWorking } from "../paper-trading/lifecycle.ts";
import { ordersOf } from "../paper-trading/orders-read.ts";
import { num } from "../pnl/dec.ts";
import { riskStateAt } from "../portfolio-intel/risk-state-read.ts";

export const RUN_PREFIX = "routing:";
/** A run counts until its contract settles, and at most this long: a moneyline settles within days. */
const COUNT_DAYS = 30;
/** With more runs than this to count, nothing is routed. */
const MOST_RUNS = 200;

export type RoutingAccount =
  | { ok: true; exposure: RouterExposure; cashMicro: bigint }
  | { ok: false; reason: string };

interface Extra {
  contractId: string;
  contracts: number;
  cost: number;
  openedAt: number;
}

/** The most a buy can cost, in dollars; a price that is not known counts as a dollar a contract. */
function mostUsd(fees: FeeParams, contracts: number, limitMicro: bigint | null): number {
  if (limitMicro === null || limitMicro <= 0n || limitMicro >= 1_000_000n) return contracts;
  return Number(worstBuyMicro(fees, BigInt(Math.ceil(contracts)), limitMicro)) / 1e6;
}

/** What one run's order bought, or may still buy. */
function boughtBy(o: LocalOrder, fees: FeeParams, now: number): Extra | null {
  const { contractId, qty, limitPriceMicro, validUntil } = o.intent;
  const neverSent = o.attempts === 0 && (o.abandoned !== null || validUntil <= now);
  const over =
    neverSent ||
    (["filled", "cancelled", "rejected"].includes(o.status) && o.filledQty === o.venueFilledQty);
  const contracts = Number(over ? o.filledQty : qty);
  if (contracts === 0) return null;
  const paid = o.fills.reduce((a, f) => a + f.priceMicro * f.qty + f.feeMicro, 0n);
  return {
    contractId,
    contracts,
    cost: over ? Number(paid) / 1e6 : mostUsd(fees, contracts, limitPriceMicro),
    openedAt: Math.min(now, o.fills.at(0)?.at ?? now),
  };
}

/** Paper orders still working and other runs' simulated buys, which the ledger does not hold. */
async function notInLedger(
  db: DB,
  previewId: string,
  fees: FeeParams,
  now: number,
): Promise<Extra[]> {
  const paper = (await ordersOf(db, "live_paper")).map((x) => x.order);
  const working = paper.filter(
    (o) => o.side === "buy" && isWorking(o.state) && o.previewId !== previewId,
  );
  const named = working.flatMap((o) => o.previewId ?? []);
  const worst = new Map(
    named.length === 0
      ? []
      : (
          await db
            .select({ id: tradePreviews.id, worst: tradePreviews.worstPrice })
            .from(tradePreviews)
            .where(inArray(tradePreviews.id, named))
        ).map((r) => [r.id, r.worst] as const),
  );
  const out: Extra[] = working.map((o) => {
    const contracts = num(o.quantity - o.filled);
    const w = o.previewId === null ? null : (worst.get(o.previewId) ?? null);
    const price = o.limitPrice ?? (w === null ? null : BigInt(Math.round(Number(w) * 1e6)));
    return {
      contractId: o.contractId,
      contracts,
      cost: mostUsd(fees, contracts, price),
      openedAt: now,
    };
  });
  for (const [runId, events] of await databaseRuns(RUN_PREFIX, COUNT_DAYS, MOST_RUNS, db.$client)) {
    const of = runId.slice(RUN_PREFIX.length);
    if (of === previewId) continue;
    const covered = paper
      .filter((o) => o.previewId === of)
      .reduce((a, o) => a + num(isWorking(o.state) ? o.quantity : o.filled), 0);
    for (const o of fold(events).orders.values()) {
      const b = boughtBy(o, fees, now);
      if (b === null || b.contracts <= covered) continue;
      const left = b.contracts - covered;
      out.push({ ...b, contracts: left, cost: (b.cost * left) / b.contracts });
    }
  }
  if (out.length === 0) return out;
  const ids = [...new Set(out.map((x) => x.contractId))];
  const settled = new Set(
    (
      await db
        .select({ id: contractSettlements.contractId })
        .from(contractSettlements)
        .where(
          and(
            eq(contractSettlements.venue, "polymarket"),
            inArray(contractSettlements.contractId, ids),
          ),
        )
    ).map((r) => r.id),
  );
  return out.filter((x) => !settled.has(x.contractId));
}

/**
 * @param db the Drizzle client
 * @param previewId the preview being routed
 * @param gameId the game of its contract
 * @param fees the venue's fee rules in force
 * @param now unix ms
 */
export async function routingAccount(
  db: DB,
  previewId: string,
  gameId: string,
  fees: FeeParams,
  now: number,
): Promise<RoutingAccount> {
  const no = (reason: string): RoutingAccount => ({ ok: false, reason });
  let extra: Extra[];
  try {
    extra = await notInLedger(db, previewId, fees, now);
  } catch (e) {
    logger.error({ err: e }, "simulated routing: open orders could not be counted");
    return no("the open paper orders and earlier simulated runs could not be counted");
  }
  const x = await exposureInputs(db, "paper", now);
  if (x.accounts === 0) return no("no paper account exists");
  if (x.unconverted.length > 0) return no(`no dollar rate for ${x.unconverted.join(", ")}`);
  const risk = await riskStateAt(db, "paper", now);
  if (risk.state === "unknown")
    return no(`the paper account's risk state is unknown: ${risk.reason}`);
  if (risk.state === "active") {
    const stop = risk.responses.find((r) => r.response !== "reduce_kelly");
    if (stop) return no(`the risk policy stops new trades: ${stop.because}`);
  }
  const info = await contractInfo(
    db,
    extra.map((e) => e.contractId),
  );
  const ids = [...new Set([gameId, ...[...info.values()].map((i) => i.gameId)])];
  const rows = await db.select().from(canonicalGames).where(inArray(canonicalGames.gameId, ids));
  const games = new Map<string, GameMeta>(x.games);
  const pHome = new Map(x.pHome);
  for (const g of rows) {
    games.set(g.gameId, {
      gameId: g.gameId,
      home: g.homeTeamKey,
      away: g.awayTeamKey,
      week: `${String(g.season)} week ${String(g.week)}`,
    });
    const c = await getConsensus(db, g.gameId, new Date(now));
    const p = c ? Number(c.homeProb) : NaN;
    if (p > 0 && p < 1) pHome.set(g.gameId, p);
  }
  const positions: ExposurePosition[] = [...x.positions];
  for (const e of extra) {
    const at = info.get(e.contractId);
    const g = at === undefined ? undefined : games.get(at.gameId);
    if (!at || !g || (at.teamKey !== g.home && at.teamKey !== g.away))
      return no(`an open order or simulated run is in ${e.contractId}, whose game is not known`);
    const home = at.teamKey === g.home;
    positions.push({
      accountId: "not in the ledger",
      venue: "polymarket",
      contractId: e.contractId,
      gameId: g.gameId,
      teamKey: at.teamKey,
      opponentKey: home ? g.away : g.home,
      paysOnHome: home,
      week: g.week,
      kickoffMs: null,
      contractType: "moneyline",
      callType: "none",
      signal: "none",
      thesis: "none",
      settlementSource: "unknown",
      factors: null,
      contracts: e.contracts,
      cost: e.cost,
      exitValue: e.cost,
      stale: false,
      pending: false,
      tiePayout: 0,
      voidRefund: 0,
      openedAt: e.openedAt,
    });
  }
  const spoken = extra.reduce((a, e) => a + e.cost, 0);
  const available = Math.max(0, Math.min(x.capital.available, x.capital.equity) - spoken);
  return {
    ok: true,
    // Rounded down: the simulated venue never starts with more than is free.
    cashMicro: BigInt(Math.floor(available * 1e6)),
    exposure: {
      capital: { ...x.capital, available },
      positions,
      games,
      pHome,
      rules: new Map([...x.rules, ...(await payoutRulesAt(db, rows, now))]),
    },
  };
}

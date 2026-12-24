/**
 * Plan B3 — the paper account a simulated routing decision is made against:
 * the ledger's capital and positions now (Tasks 022 and 024), and beside them
 * what the ledger does not hold yet:
 *
 *   - paper orders still working, at the most they can cost;
 *   - what paper orders have filled and the ledger does not show: the paper
 *     engine records an order's state before its ledger events, not in one
 *     transaction (`paper-trading/persist.ts`);
 *   - what the simulated runs of other previews bought, as far as the paper
 *     order of the same preview does not already cover it. So two runs
 *     decided one after the other cannot both use the same room, although
 *     simulated fills are never posted to the ledger.
 *
 * What the preview's own paper order may still buy is not counted: the run
 * stands for the same purchase. What it has filled is, wherever it is by
 * then, which can only refuse more; the refusal says so. The orders are read
 * before the ledger: one that fills in between is counted twice, never missed.
 *
 * Capital is read as the preview's own check reads it (`exposure/fit-read.ts`):
 * the limits are shares of the equity of all paper accounts together. What
 * may be spent is the free cash of all of them together, and no more than the
 * cash of the preview's own account (`paper-trading/checks.ts`).
 *
 * It counts one way only: the paper engine's own checks do not know of
 * simulated runs, so a paper order placed later may use the same room.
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
import { databaseRuns, RunsRefused } from "../external-exec-sim/order-log-db.ts";
import { worstBuyMicro } from "../external-exec-sim/units.ts";
import { asOf } from "../ledger/events.ts";
import { contractInfo, getBalances } from "../ledger/read.ts";
import { eventsOf } from "../ledger/store.ts";
import { logger } from "../logger.ts";
import { getConsensus } from "../odds/read.ts";
import { isWorking } from "../paper-trading/lifecycle.ts";
import { ordersOf } from "../paper-trading/orders-read.ts";
import { micro, num, ZERO, type Micro } from "../pnl/dec.ts";
import { riskStateAt } from "../portfolio-intel/risk-state-read.ts";

export const RUN_PREFIX = "routing:";
/** A run counts until its contract settles, and at most this long: a moneyline settles within days. */
const COUNT_DAYS = 30;
/** With more runs than this that still matter (sent, and not settled), nothing is routed. */
const MOST_RUNS = 200;

export type RoutingAccount =
  | {
      ok: true;
      exposure: RouterExposure;
      /** What the risk policy's limits are shares of. */
      equityMicro: bigint;
      /** What the order may spend. */
      freeMicro: bigint;
      /** Contracts the preview's own paper order has filled, which are counted. */
      ownFilled: number;
    }
  | { ok: false; reason: string };

interface Extra {
  /** What it is, for a message. */
  what: string;
  /** The paper account it spends from, when known. */
  accountId: string | null;
  contractId: string;
  contracts: number;
  cost: number;
  openedAt: number;
}

/** The most a buy can cost, in dollars; a price that is not known counts as a dollar a contract. */
export function mostUsd(fees: FeeParams, contracts: number, limitMicro: bigint | null): number {
  if (limitMicro === null || limitMicro <= 0n || limitMicro >= 1_000_000n) return contracts;
  return Number(worstBuyMicro(fees, BigInt(Math.ceil(contracts)), limitMicro)) / 1e6;
}

/** What one run's order bought, or may still buy. */
function boughtBy(
  o: LocalOrder,
  late: boolean,
  fees: FeeParams,
  now: number,
): Omit<Extra, "what" | "accountId"> | null {
  const { contractId, qty, limitPriceMicro, validUntil } = o.intent;
  const neverSent = late || (o.attempts === 0 && (o.abandoned !== null || validUntil <= now));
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

/** Which of some contracts have settled: what was bought in them is over. */
async function settledOf(db: DB, ids: readonly string[]): Promise<ReadonlySet<string>> {
  if (ids.length === 0) return new Set();
  const t = contractSettlements;
  const rows = await db
    .select({ id: t.contractId })
    .from(t)
    .where(and(eq(t.venue, "polymarket"), inArray(t.contractId, ids)));
  return new Set(rows.map((r) => r.id));
}

/** The contracts of each paper order that the ledger shows as filled at a time, by order id. */
async function postedFills(
  db: DB,
  accountIds: readonly string[],
  now: number,
): Promise<Map<string, Micro>> {
  const out = new Map<string, Micro>();
  for (const id of accountIds)
    for (const e of asOf(await eventsOf(db, id), now)) {
      // A correction copies the links of the event it takes back.
      const order = e.type === "fill" && e.reverses === null ? e.links?.paper?.orderId : undefined;
      if (order !== undefined) out.set(order, (out.get(order) ?? ZERO) + micro(e.quantity ?? 0));
    }
  return out;
}

type PaperOrder = Awaited<ReturnType<typeof ordersOf>>[number]["order"];

/** The worst price and the account of some previews, by id. */
async function previewsOf(db: DB, ids: readonly string[]) {
  if (ids.length === 0) return new Map<string, { worst: string | null; accountId: string }>();
  const t = tradePreviews;
  const rows = await db
    .select({ id: t.id, worst: t.worstPrice, accountId: t.accountId })
    .from(t)
    .where(inArray(t.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, r] as const));
}

/**
 * What the paper account's own state leaves out of its orders. This is the
 * one place that counts it, and only `notInLedger` calls it: once that state
 * counts unfilled buys itself, and an engine run is saved whole, this goes.
 * What the preview's own working order may still buy must then be taken off
 * the state instead, or a run is refused for the purchase it stands for.
 * @param buys the paper buys of every preview
 */
async function paperOrdersLeftOut(
  db: DB,
  buys: readonly PaperOrder[],
  previewId: string,
  fees: FeeParams,
  now: number,
): Promise<Extra[]> {
  const filled = buys.filter((o) => o.filled > ZERO);
  const posted = await postedFills(db, [...new Set(filled.map((o) => o.accountId))], now);
  const open = buys.flatMap((o) => {
    const seen = posted.get(o.id) ?? ZERO;
    /** Filled by the order's state and not in the ledger. */
    const missing = o.filled > seen ? o.filled - seen : ZERO;
    const coming = isWorking(o.state) && o.previewId !== previewId ? o.quantity - o.filled : ZERO;
    return missing + coming > ZERO ? [{ o, contracts: num(missing + coming) }] : [];
  });
  const previews = await previewsOf(
    db,
    open.flatMap((x) => x.o.previewId ?? []),
  );
  return open.map(({ o, contracts }) => {
    const w = o.previewId === null ? null : (previews.get(o.previewId)?.worst ?? null);
    const price = o.limitPrice ?? (w === null ? null : BigInt(Math.round(Number(w) * 1e6)));
    return {
      what: `paper order ${o.id}`,
      accountId: o.accountId,
      contractId: o.contractId,
      contracts,
      cost: mostUsd(fees, contracts, price),
      openedAt: now,
    };
  });
}

/** What the simulated runs of other previews bought beyond the paper orders of those previews. */
async function otherRuns(
  db: DB,
  buys: readonly PaperOrder[],
  previewId: string,
  fees: FeeParams,
  now: number,
): Promise<Extra[]> {
  const settled = (ids: readonly string[]) => settledOf(db, ids);
  const runs = [
    ...(await databaseRuns(RUN_PREFIX, COUNT_DAYS, MOST_RUNS, settled, db.$client)),
  ].map(([runId, r]) => ({ runId, of: runId.slice(RUN_PREFIX.length), ...r }));
  const previews = await previewsOf(
    db,
    runs.map((r) => r.of),
  );
  const out: Extra[] = [];
  for (const { runId, of, events, late } of runs) {
    if (of === previewId) continue;
    // All of it is counted already: in the ledger, or by `paperOrdersLeftOut`.
    const covered = buys
      .filter((o) => o.previewId === of)
      .reduce((a, o) => a + num(isWorking(o.state) ? o.quantity : o.filled), 0);
    let orders: LocalOrder[];
    try {
      orders = [...fold(events).orders.values()];
    } catch (e) {
      throw new RunsRefused(
        `the simulated run ${runId} cannot be read, and no new run is decided while it counts: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    for (const o of orders) {
      const b = boughtBy(o, late.has(o.key), fees, now);
      if (b === null || b.contracts <= covered) continue;
      const left = b.contracts - covered;
      out.push({
        ...b,
        what: `the simulated run of trade preview ${of}`,
        accountId: previews.get(of)?.accountId ?? null,
        contracts: left,
        cost: (b.cost * left) / b.contracts,
      });
    }
  }
  return out;
}

/** What the ledger does not show, and what the preview's own paper order has filled. */
async function notInLedger(
  db: DB,
  previewId: string,
  fees: FeeParams,
  now: number,
): Promise<{ extra: Extra[]; ownFilled: number }> {
  const buys = (await ordersOf(db, "live_paper"))
    .map((x) => x.order)
    .filter((o) => o.side === "buy");
  const extra = [
    ...(await paperOrdersLeftOut(db, buys, previewId, fees, now)),
    ...(await otherRuns(db, buys, previewId, fees, now)),
  ];
  const settled = await settledOf(db, [...new Set(extra.map((x) => x.contractId))]);
  return {
    extra: extra.filter((x) => !settled.has(x.contractId)),
    ownFilled: num(
      buys.filter((o) => o.previewId === previewId).reduce((a, o) => a + o.filled, ZERO),
    ),
  };
}

/**
 * @param db the Drizzle client
 * @param previewId the preview being routed
 * @param accountId its paper account
 * @param gameId the game of its contract
 * @param fees the venue's fee rules in force
 * @param now unix ms
 */
export async function routingAccount(
  db: DB,
  previewId: string,
  accountId: string,
  gameId: string,
  fees: FeeParams,
  now: number,
): Promise<RoutingAccount> {
  const no = (reason: string): RoutingAccount => ({ ok: false, reason });
  let extra: Extra[];
  let ownFilled: number;
  try {
    ({ extra, ownFilled } = await notInLedger(db, previewId, fees, now));
  } catch (e) {
    logger.error({ err: e }, "simulated routing: open orders could not be counted");
    if (e instanceof RunsRefused) return no(e.message);
    return no("the open paper orders and earlier simulated runs could not be counted");
  }
  const x = await exposureInputs(db, "paper", now);
  if (x.accounts === 0) return no("no paper account exists");
  if (x.unconverted.length > 0) return no(`no dollar rate for ${x.unconverted.join(", ")}`);
  const mine = (await getBalances(db, "paper", now)).accounts.find(
    (b) => b.accountId === accountId,
  );
  if (!mine) return no("the preview's paper account was not found");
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
      return no(`the game of ${e.what} is not known, so it cannot be counted`);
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
  const spoken = (es: readonly Extra[]): number => es.reduce((a, e) => a + e.cost, 0);
  const available = Math.max(0, Math.min(x.capital.available, x.capital.equity) - spoken(extra));
  // An order whose account is not known may be of this one.
  const ownCash =
    mine.cash * (mine.usdRate?.usd ?? 1) -
    spoken(extra.filter((e) => e.accountId === accountId || e.accountId === null));
  // Rounded down: never more than there is.
  const down = (usd: number): bigint => BigInt(Math.floor(Math.max(0, usd) * 1e6));
  return {
    ok: true,
    equityMicro: down(x.capital.equity),
    freeMicro: down(Math.min(available, ownCash)),
    ownFilled,
    exposure: {
      capital: { ...x.capital, available },
      positions,
      games,
      pHome,
      rules: new Map([...x.rules, ...(await payoutRulesAt(db, rows, now))]),
    },
  };
}

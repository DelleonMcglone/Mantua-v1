/**
 * Plan B3 — the paper account a simulated routing decision is made against:
 * the ledger's capital and positions now (Tasks 022 and 024), and beside them
 * what the ledger does not hold yet:
 *
 *   - paper buys that can still fill, and fills the ledger does not show, as
 *     every other check counts them (`paper-trading/outstanding.ts`). One
 *     that cannot be determined refuses the run;
 *   - what the simulated runs of other previews bought, as far as the paper
 *     order of the same preview does not already cover it. So two runs
 *     decided one after the other cannot both use the same room, although
 *     simulated fills are never posted to the ledger.
 *
 * What the preview's own paper order may still buy is not counted: the run
 * stands for the same purchase. What it has filled is, wherever it is by
 * then, which can only refuse more; the refusal says so. The orders, the
 * ledger and the balances are read from one snapshot, so a fill being saved
 * meanwhile is seen as an order or as a holding, never as both or neither.
 *
 * Capital is read as the preview's own check reads it (`exposure/fit-read.ts`):
 * the limits are shares of the equity of all paper accounts together, except
 * those a reset has archived, which give no capital (`ledger/archived.ts`).
 * What may be spent is the free cash of the same accounts together, and no
 * more than the cash of the preview's own account (`paper-trading/checks.ts`).
 * What an archived account holds, and what an order or a run of it bought or
 * may still buy, counts against the limits like any other. It is paid from
 * that account's own cash, so it takes nothing off what may be spent.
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
import { simAccounts } from "../../db/schema/paper-trading.ts";
import { tradePreviews } from "../../db/schema/trade-previews.ts";
import type { FeeParams } from "../costs/schedule.ts";
import type { GameMeta } from "../exposure/correlation-model.ts";
import { exposureInputs } from "../exposure/positions-read.ts";
import { payoutRulesAt } from "../exposure/rules-read.ts";
import type { ExposurePosition } from "../exposure/types.ts";
import { fold, type LocalOrder, type RouterExposure } from "../external-exec-sim/index.ts";
import { mayStillLand } from "../external-exec-sim/order-log.ts";
import { databaseRuns, RunsRefused } from "../external-exec-sim/order-log-db.ts";
import { worstBuyMicro } from "../external-exec-sim/units.ts";
import { contractInfo, getBalances } from "../ledger/read.ts";
import { logger } from "../logger.ts";
import { getConsensus } from "../odds/read.ts";
import { isWorking } from "../paper-trading/lifecycle.ts";
import { ordersOf } from "../paper-trading/orders-read.ts";
import { outstandingBuys } from "../paper-trading/outstanding.ts";
import { latestPaperTime } from "../paper-trading/turn.ts";
import { ARCHIVED } from "../paper-trading/types.ts";
import { num, ZERO } from "../pnl/dec.ts";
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

/**
 * What one run's order bought, or may still buy. One that did not reach the
 * venue, with nothing in doubt, is over once it is given up in the log. One
 * that only expired is left out by `databaseRuns`, by the database's clock.
 */
export function boughtBy(
  o: LocalOrder,
  fees: FeeParams,
  now: number,
): Omit<Extra, "what" | "accountId"> | null {
  const { contractId, qty, limitPriceMicro } = o.intent;
  const notSent = o.attempts === 0 || (o.status === "not_placed" && !mayStillLand(o));
  const neverSent = notSent && o.abandoned !== null;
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

type PaperOrder = Awaited<ReturnType<typeof ordersOf>>[number]["order"];

/** The paper account of some previews, by id. */
async function accountsOfPreviews(db: DB, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const t = tradePreviews;
  const rows = await db
    .select({ id: t.id, accountId: t.accountId })
    .from(t)
    .where(inArray(t.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, r.accountId] as const));
}

/** The simulated runs that still matter, each with the preview it is of and that one's account. */
async function earlierRuns(db: DB) {
  const settled = (ids: readonly string[]) => settledOf(db, ids);
  const runs = [
    ...(await databaseRuns(RUN_PREFIX, COUNT_DAYS, MOST_RUNS, settled, db.$client)),
  ].map(([runId, events]) => ({ runId, of: runId.slice(RUN_PREFIX.length), events }));
  const accounts = await accountsOfPreviews(
    db,
    runs.map((r) => r.of),
  );
  return runs.map((r) => ({ ...r, accountId: accounts.get(r.of) ?? null }));
}

/** What the simulated runs of other previews bought beyond the paper orders of those previews. */
function otherRuns(
  runs: Awaited<ReturnType<typeof earlierRuns>>,
  buys: readonly PaperOrder[],
  previewId: string,
  fees: FeeParams,
  now: number,
): Extra[] {
  const out: Extra[] = [];
  for (const { runId, of, accountId, events } of runs) {
    if (of === previewId) continue;
    // All of it is counted already: in the ledger, or as an outstanding order.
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
      const b = boughtBy(o, fees, now);
      if (b === null || b.contracts <= covered) continue;
      const left = b.contracts - covered;
      out.push({
        ...b,
        what: `the simulated run of trade preview ${of}`,
        accountId,
        contracts: left,
        cost: (b.cost * left) / b.contracts,
      });
    }
  }
  return out;
}

/**
 * The paper account from one snapshot: the ledger's inputs, the balances, and
 * every buy the ledger does not show yet.
 */
const paperSide = (db: DB, previewId: string, accountId: string, at: number) =>
  db.transaction(
    async (snapshot) => {
      const tx = snapshot as unknown as DB;
      // as of the latest order or engine run, as a placement is checked
      const t = await latestPaperTime(tx, "live_paper", at);
      const buys = (await ordersOf(tx, "live_paper"))
        .map((x) => x.order)
        .filter((o) => o.side === "buy");
      /** Still working for this preview: the run stands for what they may buy. */
      const own = new Set(
        buys.filter((o) => o.previewId === previewId && isWorking(o.state)).map((o) => o.id),
      );
      const waiting = await outstandingBuys(tx, t);
      const balances = (await getBalances(tx, "paper", t)).accounts;
      const usd = new Map(balances.map((b) => [b.accountId, b.usdRate?.usd ?? 1]));
      const replaced = await tx
        .select({ by: simAccounts.accountId })
        .from(simAccounts)
        .where(eq(simAccounts.replaces, accountId))
        .limit(1);
      return {
        buys,
        balances,
        archived: replaced.length > 0,
        inputs: await exposureInputs(tx, "paper", t),
        waiting: waiting.ok
          ? {
              ok: true as const,
              extra: waiting.orders
                .filter((o) => !own.has(o.orderId))
                .map(
                  (o): Extra => ({
                    what: `paper order ${o.orderId}`,
                    accountId: o.accountId,
                    contractId: o.contractId,
                    contracts: o.contracts,
                    cost: o.cost * (usd.get(o.accountId) ?? 1),
                    openedAt: at,
                  }),
                ),
            }
          : waiting,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );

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
  let paper: Awaited<ReturnType<typeof paperSide>>;
  let extra: Extra[];
  try {
    const runs = await earlierRuns(db);
    paper = await paperSide(db, previewId, accountId, now);
    if (!paper.waiting.ok) return no(paper.waiting.reason);
    extra = [...paper.waiting.extra, ...otherRuns(runs, paper.buys, previewId, fees, now)];
  } catch (e) {
    logger.error({ err: e }, "simulated routing: open orders could not be counted");
    if (e instanceof RunsRefused) return no(e.message);
    return no("the open paper orders and earlier simulated runs could not be counted");
  }
  const ownFilled = num(
    paper.buys.filter((o) => o.previewId === previewId).reduce((a, o) => a + o.filled, ZERO),
  );
  const x = paper.inputs;
  if (x.accounts === 0) return no("no paper account exists");
  if (x.unconverted.length > 0) return no(`no dollar rate for ${x.unconverted.join(", ")}`);
  const mine = paper.balances.find((b) => b.accountId === accountId);
  if (!mine) return no("the preview's paper account was not found");
  if (paper.archived) return no(ARCHIVED);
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
  // An archived account's cash is not in `available`, so what it pays for is not taken off.
  const shared = extra.filter((e) => e.accountId === null || !x.archived.has(e.accountId));
  const available = Math.max(0, Math.min(x.capital.available, x.capital.equity) - spoken(shared));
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

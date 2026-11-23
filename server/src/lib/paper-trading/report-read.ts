/**
 * Task 027 — the live paper report from stored data: each paper account
 * (strategy, archived or not, starting capital, cash, P&L from Task 023),
 * the orders by state, the fills by rule with their simulated fees, the
 * paper fills' predicted-vs-simulated costs (Task 016's `fillBias`, as
 * "paper"), the optimism check on live paper's own fills, and the
 * paper-vs-live gap when live fills are read. Everything is labelled
 * simulated with the settings version. Replays are never in it: they keep
 * nothing. Read-only.
 */

import { eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simFills } from "../../db/schema/paper-trading.ts";
import { fillBias, type compareFill } from "../costs/fills.ts";
import { balancesAt } from "../ledger/balances.ts";
import { accountsOf, eventsOf } from "../ledger/store.ts";
import { micro, num, ZERO } from "../pnl/dec.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { paperAccountsOf } from "./accounts.ts";
import { fillEvidence } from "./evidence-read.ts";
import { optimismCheck } from "./optimism.ts";
import { ordersOf } from "./orders-read.ts";
import { paperVsLive, type ComparableFill } from "./paper-vs-live.ts";
import { readSimSettings, simSettingsAt } from "./settings.ts";

/**
 * @param db the Drizzle client
 * @param now unix ms
 * @param readLive read live accounts' fills for the paper-vs-live gap (the caller audits that read)
 */
export async function paperReport(db: DB, now: number, readLive: boolean) {
  const v = simSettingsAt(readSimSettings().versions, now);
  if (!v) throw new Error("no simulation settings in force");
  const accounts = await paperAccountsOf(db, "live_paper");
  const pnl = accounts.length ? await getPnl(db, "paper", "season", null, now, "exit", now) : null;
  const rows = [];
  for (const a of accounts) {
    const b = balancesAt(a.account, await eventsOf(db, a.account.id), now);
    const p = pnl?.accounts.find((x) => x.accountId === a.account.id);
    rows.push({
      id: a.account.id,
      label: a.account.label,
      strategy: a.strategy,
      archived: a.replacedBy !== null,
      replacedBy: a.replacedBy,
      startingCapital: num(a.startingCapital),
      cash: b.cash,
      seasonPnl: p?.total ?? null,
    });
  }
  const orders = await ordersOf(db, "live_paper");
  const states: Record<string, number> = {};
  for (const o of orders) states[o.order.state] = (states[o.order.state] ?? 0) + 1;
  const fills = await db.select().from(simFills).where(eq(simFills.mode, "live_paper"));
  const rules: Record<string, number> = {};
  for (const f of fills) rules[f.rule] = (rules[f.rule] ?? 0) + 1;
  const checks = fills.flatMap((f) =>
    f.costCheck ? [f.costCheck as ReturnType<typeof compareFill>] : [],
  );
  const comparable: ComparableFill[] = fills.map((f) => ({
    contractId: f.contractId,
    side: f.side as "buy" | "sell",
    at: f.at.getTime(),
    quantity: micro(f.quantity),
    price: micro(f.price),
    fee: micro(f.fee),
    kind: f.liquidity,
  }));
  return {
    label: "SIMULATED — live paper",
    settingsVersion: v.version,
    asOf: now,
    accounts: rows,
    pnlFinal: pnl?.final ?? null,
    orders: { total: orders.length, states },
    fills: {
      total: fills.length,
      rules,
      fees: num(fills.reduce((a, f) => a + micro(f.fee), ZERO)),
    },
    costs: { source: "paper", ...fillBias(checks) },
    optimism: optimismCheck(
      await fillEvidence(db, "live_paper", v.settings.optimismHorizonMs),
      v.settings,
    ),
    paperVsLive: readLive
      ? paperVsLive(comparable, await liveFills(db))
      : { status: "live accounts not read in this run", matched: 0, rows: [] },
  };
}

/** Every fill in the live accounts' ledgers, as the venue reported it. */
async function liveFills(db: DB): Promise<ComparableFill[]> {
  const out: ComparableFill[] = [];
  for (const a of await accountsOf(db, "live")) {
    const es = await eventsOf(db, a.id);
    for (const e of es.filter(
      (x) => x.type === "fill" && x.source === "venue" && x.contractId && x.side && x.quantity,
    )) {
      const fee = es
        .filter(
          (x) => x.type === "fee" && x.contractId === e.contractId && x.venueTime === e.venueTime,
        )
        .reduce((s, x) => s - micro(x.amount), ZERO);
      out.push({
        contractId: e.contractId ?? "",
        side: e.side ?? "buy",
        at: e.venueTime,
        quantity: micro(e.quantity ?? 0),
        price: micro(e.price ?? 0),
        fee,
        kind: "live",
      });
    }
  }
  return out;
}

export type PaperReport = Awaited<ReturnType<typeof paperReport>>;

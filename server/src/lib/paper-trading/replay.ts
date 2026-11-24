/**
 * Task 027 — historical replay: the configured orders run through the
 * same placement checks and the same engine as live paper, against
 * recorded books, moment by moment (the engine runs up to each order's
 * time before it is placed, so nothing later is known). It runs in one
 * transaction with its own shadow ledger (`shadow.ts`) and its own
 * replay-labelled paper account, and the transaction is always rolled
 * back: nothing is kept, and live paper is never read or changed. The
 * result is the report: orders planned and skipped (by reason), fills,
 * the optimism check, and Tasks 023 and 026 read on the replay account,
 * as they read any paper account.
 */

import { randomBytes } from "node:crypto";
import type { DB } from "../../db/client.ts";
import { vaultFrom } from "../ledger/vault.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { micro } from "../pnl/dec.ts";
import { createPaperAccount } from "./accounts.ts";
import { fillEvidence } from "./evidence-read.ts";
import { optimismCheck } from "./optimism.ts";
import { ordersOf } from "./orders-read.ts";
import { placeOrder } from "./place.ts";
import { replayOrders, type ReplayConfig } from "./replay-orders.ts";
import { readSimSettings, simSettingsAt } from "./settings.ts";
import { isShadowed, shadowLedger } from "./shadow.ts";
import { runPaperEngine } from "./tick.ts";

class Done extends Error {
  readonly report: Awaited<ReturnType<typeof inside>>;
  constructor(report: Awaited<ReturnType<typeof inside>>) {
    super("replay finished; rolling back");
    this.report = report;
  }
}

/**
 * @param db the Drizzle client
 * @param c the replay configuration
 * @param to the period's end (the start is `lookbackDays` before)
 * @returns the replay report; nothing it wrote is kept
 */
export async function replay(db: DB, c: ReplayConfig, to: number) {
  try {
    // read write for this transaction only: the connection can stay read-only by default
    await db.transaction(
      async (tx) => {
        throw new Done(await inside(tx as unknown as DB, c, to));
      },
      { accessMode: "read write" },
    );
  } catch (e) {
    if (e instanceof Done) return e.report;
    throw e;
  }
  throw new Error("the replay transaction ended without a report");
}

async function inside(db: DB, c: ReplayConfig, to: number) {
  const shadowed = await shadowLedger(db);
  if (!(await isShadowed(db, "ledger_events")) || !(await isShadowed(db, "paper_sim_orders")))
    throw new Error("the replay's shadow ledger is not in place: refusing to run");
  const from = to - c.lookbackDays * 86_400_000;
  const vault = vaultFrom(randomBytes(32).toString("base64"));
  const id = `replay-${String(c.version)}-${String(c.seed)}`;
  await createPaperAccount(db, vault, {
    id,
    mode: "replay",
    strategy: c.strategy,
    capital: micro(c.startingCapital),
    venue: "polymarket",
    at: from,
  });
  // each order is checked against the spec in force at its own time, not the period's start
  const plan = await replayOrders(db, c, id, from, to);
  const placed = [];
  for (const p of plan.orders) {
    await runPaperEngine(db, vault, "replay", p.at);
    placed.push({
      kind: p.kind,
      at: p.at,
      contractId: p.order.contractId,
      ...(await placeOrder(db, p.order, p.at, "replay")),
    });
  }
  await runPaperEngine(db, vault, "replay", to);
  const settings = simSettingsAt(readSimSettings().versions, to);
  if (!settings) throw new Error("no simulation settings in force");
  const evidence = await fillEvidence(db, "replay", settings.settings.optimismHorizonMs);
  const orders = await ordersOf(db, "replay");
  const pnl = await getPnl(db, "paper", "season", null, to, "exit", to);
  const risk = await riskStatusAt(db, "paper", to, to);
  return {
    label: "SIMULATED — historical replay",
    settingsVersion: settings.version,
    config: c,
    from,
    to,
    shadowed,
    account: id,
    requested: c.orders,
    planned: plan.orders.length,
    skipped: plan.skipped,
    placed,
    states: orders.map((o) => ({ id: o.order.id, state: o.order.state, filled: o.order.filled })),
    fills: evidence.length,
    optimism: optimismCheck(evidence, settings.settings),
    pnl: pnl.accounts.map((a) => ({
      accountId: a.accountId,
      total: a.total,
      startEquity: a.startEquity,
    })),
    pnlFinal: pnl.final,
    risk: {
      accounts: risk.accounts,
      drawdown: risk.drawdown,
      responses: risk.responses,
      breaches: risk.breaches.length,
    },
  };
}

/**
 * Task 027 — one run of the paper engine for one mode, from where the
 * last run ended to `to`: the working orders, the stored market data in
 * between, the owner's cancels, own impact from the window's earlier
 * fills, and each account's cash and holdings. The fills and state
 * changes are saved, fills go to the ledger, and held positions whose
 * contract settled are paid. Live paper runs on live data as it is
 * stored; a replay runs the same function on recorded data in its own
 * accounts. A gap between runs is filled from the stored data, so
 * nothing is skipped. A run is saved whole or not at all, in one turn
 * (`turn.ts`): an order is never marked filled without its holding.
 */

import type { DB } from "../../db/client.ts";
import { getSpec } from "../contract-spec/store.ts";
import { versionsOf } from "../costs/store.ts";
import type { Vault } from "../ledger/vault.ts";
import { STALE_MS } from "../venue-data/read.ts";
import { micro, type Micro } from "../pnl/dec.ts";
import { holdingsAt } from "./account-read.ts";
import { runEngine } from "./engine.ts";
import { feeRulesAt, type FeeRules } from "./fees.ts";
import { marketEvents } from "./events-read.ts";
import { marketAt } from "./market-read.ts";
import { cancelsIn, impactAt, workingOrders } from "./orders-read.ts";
import { persistRun, settleHeld } from "./persist.ts";
import { readSimSettings, simSettingsAt } from "./settings.ts";
import type { EngineState } from "./state.ts";
import { lastRunEnd, recordRun } from "./runs-store.ts";
import { paperTurn } from "./turn.ts";
import type { Mode } from "./types.ts";

/**
 * @param db the Drizzle client
 * @param vault seals the ledger's record ids (Task 022)
 * @param mode live paper or replay
 * @param to run up to here, unix ms
 * @returns what the run did
 */
export async function runPaperEngine(db: DB, vault: Vault, mode: Mode, to: number) {
  const working = await workingOrders(db, mode);
  const last = await lastRunEnd(db, mode);
  const from = last ?? Math.min(to, ...working.map((w) => w.order.placedAt - 1));
  const all = readSimSettings().versions;
  const current = simSettingsAt(all, to);
  if (!current) throw new Error("no simulation settings in force");
  // paper ledger events after `from` are only the deposits of accounts opened since (no order of
  // theirs is older), so the balances at `to` are the cash and holdings the run starts with
  const { cash, held, accounts } = await holdingsAt(db, mode, to);
  const ids = [...new Set(working.map((w) => w.order.contractId))];
  const venue = "polymarket";
  const m = await marketAt(db, venue, ids, from);
  const versions = await versionsOf(db, venue);
  const fee = new Map<string, string | null>();
  const tick = new Map<string, Micro | null>();
  for (const id of ids) {
    const spec = (await getSpec(db, id, from))?.spec.trading;
    fee.set(id, spec?.feeScheduleRef.status === "known" ? spec.feeScheduleRef.value : null);
    tick.set(id, spec?.tickSize.status === "known" ? micro(spec.tickSize.value) : null);
  }
  const s: EngineState = {
    venue,
    settings: current.settings,
    versions: new Map(all.map((v) => [v.version, v.settings])),
    staleMs: STALE_MS[venue],
    impact: await impactAt(db, mode, current.settings.impactWindowMs, from),
    fees: (c: string, t: number): FeeRules => feeRulesAt(versions, fee.get(c) ?? null, t),
    tick: (c: string) => tick.get(c) ?? null,
    cash,
    held,
    markets: m.markets,
    heartbeat: m.heartbeat,
    fills: [],
    transitions: [],
    rests: [],
  };
  if (from < to)
    runEngine(s, {
      orders: working.map((w) => w.order),
      events: await marketEvents(db, venue, ids, from, to),
      cancels: await cancelsIn(
        db,
        working.map((w) => w.order.id),
        from,
        to,
      ),
      from,
      to,
    });
  return paperTurn(db, mode, async (tx) => {
    // another run saved while this one worked: its orders and window were this run's too
    if ((await lastRunEnd(tx, mode)) !== last)
      throw new Error("another paper engine run was saved meanwhile: this one was not, run again");
    const saved = await persistRun(tx, vault, mode, s, working, accounts);
    const settlements = await settleHeld(tx, vault, accounts, to);
    const summary = {
      settingsVersion: current.version,
      orders: working.length,
      changes: s.transitions.length,
      ...saved,
      settlements,
    };
    await recordRun(tx, mode, from, Math.max(from, to), summary);
    return { mode, from, to, ...summary };
  });
}

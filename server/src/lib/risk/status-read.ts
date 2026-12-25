/**
 * Task 026 — `risk_status(account_type, as_of)` from stored data: Task
 * 024's exposure and limit use, Task 023's P&L of the day, the NFL week
 * and the season, today's drawdown, and the policy in force. Read-only:
 * a breach is reported, never acted on.
 *
 * The P&L carries a position at its cost once its market has closed or
 * nobody buys it. The loss limits count its last value instead
 * (`uncounted`, Task 023), as the drawdown does, so a loss stays a loss. A
 * period starts from what the market showed, never from a result or payout
 * that may have been stored since: that loss is in the period it was learned in.
 */

import type { DB } from "../../db/client.ts";
import { sharesBy } from "../exposure/concentration.ts";
import { getExposure } from "../exposure/get-exposure.ts";
import { exposureInputs } from "../exposure/positions-read.ts";
import { keyOf } from "../exposure/types.ts";
import type { AccountType } from "../ledger/types.ts";
import { num } from "../pnl/dec.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { lossBase } from "./loss-base.ts";
import { limitsAt } from "./policy.ts";
import { drawdownsAt } from "./series-read.ts";
import { riskStatus } from "./status.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 */
export async function riskStatusAt(
  db: DB,
  type: AccountType,
  asOf: number,
  now: number = Date.now(),
) {
  const e = await getExposure(db, type, asOf);
  const positions = (await exposureInputs(db, type, asOf)).positions;
  const capitalBy = (key: "factor" | "signal" | "venue" | "settlementSource") =>
    sharesBy(positions, key).map((x) => ({
      name: x.name,
      capital: x.capital,
      contracts: positions
        .filter((p) =>
          key === "factor"
            ? (p.factors ?? []).some((f) => f.factor === x.name)
            : keyOf(p, key) === x.name,
        )
        .map((p) => p.contractId),
    }));
  const loss = async (k: "day" | "nfl_week" | "season") => {
    const p = await getPnl(db, type, k, null, asOf, "exit", now);
    const waiting = new Map(p.states.periods.map((x) => [x.accountId, x.uncounted]));
    const at = (id: string, end: "start" | "end") => num(waiting.get(id)?.[end] ?? 0n);
    return {
      pnl: p.accounts.reduce(
        (s, a) => s + a.total + at(a.accountId, "end") - at(a.accountId, "start"),
        0,
      ),
      startEquity: await lossBase(
        db,
        type,
        p.period,
        // an account a reset had archived by then gave no capital, so neither does what it held
        p.accounts.reduce(
          (s, a) =>
            s +
            a.startCapital +
            (p.states.archivedAtStart.has(a.accountId) ? 0 : at(a.accountId, "start")),
          0,
        ),
      ),
    };
  };
  const dd = await drawdownsAt(db, type, asOf, now);
  const status = riskStatus({
    accounts: e.accounts,
    equity: e.capital.equity,
    limits: limitsAt(asOf),
    positionLimits: e.limits.use,
    capitalBy: {
      factor: capitalBy("factor"),
      signal: capitalBy("signal"),
      venue: capitalBy("venue"),
      settlementSource: capitalBy("settlementSource"),
    },
    losses: { day: await loss("day"), week: await loss("nfl_week"), season: await loss("season") },
    drawdownPct: dd.current.pct,
  });
  return { accountType: type, asOf, ...status, drawdownHistory: dd };
}

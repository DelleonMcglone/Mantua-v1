/**
 * Task 026 — `risk_status(account_type, as_of)` from stored data: Task
 * 024's exposure and limit use, Task 023's P&L of the day, the NFL week
 * and the season, today's drawdown, and the policy in force. Read-only:
 * a breach is reported, never acted on.
 *
 * The loss limits count that P&L with the open positions as `recognized.ts`
 * recognizes them: no gain nobody can take, and each loss once.
 */

import type { DB } from "../../db/client.ts";
import { sharesBy } from "../exposure/concentration.ts";
import { getExposure } from "../exposure/get-exposure.ts";
import { exposureInputs } from "../exposure/positions-read.ts";
import { keyOf } from "../exposure/types.ts";
import type { AccountType } from "../ledger/types.ts";
import { num, sum, ZERO } from "../pnl/dec.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { pnlReads } from "../pnl/inputs-read.ts";
import { lossBase } from "./loss-base.ts";
import { limitsAt } from "./policy.ts";
import { beyondPnl, capitalBeyondPnl, recognizedAt, statesUntil } from "./recognized.ts";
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
  // the day, the week, the season and the drawdown share one read of the ledger and of each boundary
  const reads = pnlReads(db, type);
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
    const p = await getPnl(db, type, k, null, asOf, "exit", now, reads);
    const { states, archived } = await statesUntil(db, type, k, p.period.start, p.lotMethod, reads);
    const accounts = p.states.ends.map((end) => {
      const before = states.get(end.accountId) ?? [];
      const start = before.at(-1)?.account;
      const first = recognizedAt(before);
      return {
        // what the limits recognize at the end less at the start, beyond the P&L between them
        change:
          beyondPnl(end, recognizedAt([...before, { at: end.asOf, account: end }])) -
          (start ? beyondPnl(start, first) : ZERO),
        // an account a reset had archived by then gave no capital, so neither does what it held
        capital: start && !archived.has(end.accountId) ? capitalBeyondPnl(start, first) : ZERO,
      };
    });
    const total = (of: (a: (typeof p.accounts)[number]) => number) =>
      p.accounts.reduce((s, a) => s + of(a), 0);
    return {
      pnl: total((a) => a.total) + num(sum(accounts.map((a) => a.change))),
      startEquity: await lossBase(
        db,
        type,
        p.period,
        total((a) => a.startCapital) + num(sum(accounts.map((a) => a.capital))),
        reads,
      ),
    };
  };
  const dd = await drawdownsAt(db, type, asOf, now, reads);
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

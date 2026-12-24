/**
 * Task 033 — monitoring a decision after its paper order: the position and
 * its P&L (Task 023), the game's exposure (024) and the risk status (026),
 * events on the game or contract (031), the latest call and its wait
 * (020), the thesis checklist checked now (021 via 031's check) and, once
 * the contract settled, the thesis review (021) and the report card of
 * each closed trade (025). Every value is the module's own; nothing is
 * computed here.
 */

import type { DB } from "../../db/client.ts";
import { pick, pickList, plain } from "../assistant/tools-util.ts";
import { attributionSettingsAt } from "../attribution/settings.ts";
import { reportCard } from "../attribution/card.ts";
import { tradesIn } from "../attribution/trades-read.ts";
import { recentEvents } from "../events/log-read.ts";
import { getExposure } from "../exposure/get-exposure.ts";
import { checkThesis } from "../events/thesis-check.ts";
import { getPositionPnl } from "../pnl/get-pnl.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { latestThesis } from "../thesis/record.ts";
import { storedReviews } from "../thesis/review-read.ts";
import { assessDetailed } from "../trade-quality/assess-read.ts";
import { latestCall } from "../trade-quality/record.ts";
import { timed, windowStart } from "./timing.ts";
import { decisionView } from "./view.ts";

/** How far back events on the game are shown, hours. */
const EVENT_HOURS = 168;

async function thesisNow(db: DB, contractId: string, side: "yes" | "no", now: number) {
  const t = await latestThesis(db, contractId, side);
  if (!t) return null;
  const d = await assessDetailed(db, contractId, side, now);
  return {
    version: t.version,
    check: d ? checkThesis(t.thesis.monitoring, d.assessment, d.facts, now) : null,
  };
}

/** @param accounts the accounts the decision's orders were placed in; with none, every account's trades are listed */
async function afterSettlement(
  db: DB,
  contractId: string,
  accounts: ReadonlySet<unknown>,
  now: number,
) {
  const review = (await storedReviews(db)).reviews
    .filter((r) => r.contractId === contractId)
    .at(-1);
  const tolerance = attributionSettingsAt(now).executionTolerance;
  const cards = (await tradesIn(db, "paper", 0, now, now)).trades
    .filter(
      (t) => t.contractId === contractId && (accounts.size === 0 || accounts.has(t.accountId)),
    )
    .map((t) => ({ tradeId: t.id, card: reportCard(t, tolerance) }));
  return { review: review ?? null, reportCards: cards };
}

/**
 * The position a decision is monitored on. Several paper accounts may hold its
 * contract, so once the decision has orders only their accounts count: the one
 * of its latest order that filled, else of its latest order. With no position
 * in those accounts there is none, never another account's. Before any order
 * the first position on the contract is shown, with its account.
 * @param v the positions on the decision's contract and the orders made from its previews, oldest first
 */
export function positionOf<P extends Record<string, unknown>>(v: {
  positions: readonly P[];
  orders: readonly Record<string, unknown>[];
}): P | null {
  if (v.orders.length === 0) return v.positions.at(0) ?? null;
  const latest = [...v.orders].reverse();
  const filled = latest.filter((o) => Number(o["filled"]) > 0);
  return (
    [...filled, ...latest]
      .map((o) => v.positions.find((p) => p["accountId"] === o["accountId"]))
      .find((p) => p !== undefined) ?? null
  );
}

/**
 * @param db the Drizzle client
 * @param id the decision
 * @param now unix ms
 * @returns the decision's monitoring view and how long it took, or null without the decision
 */
export async function monitorView(db: DB, id: string, now: number) {
  const { value, ms } = await timed(async () => {
    const v = await decisionView(db, id, now);
    if (!v) return null;
    const { decision, contractId } = v;
    const side = decision.side ?? "yes";
    const position = positionOf(v);
    const account = position ? position["accountId"] : null;
    const pnl =
      typeof account === "string" && contractId
        ? ((await getPositionPnl(db, [account, contractId].join(":"), now, now))?.pnl ?? null)
        : null;
    const e = await getExposure(db, "paper", now);
    const events = (await recentEvents(db, windowStart(now, EVENT_HOURS)))
      .filter(
        (e) =>
          e.entities.gameIds.includes(decision.gameId) ||
          (contractId !== null && e.entities.contractIds.includes(contractId)),
      )
      .map((e) => ({
        ...pick(e, ["id", "type", "severity", "summary"]),
        at: new Date(e.eventMs).toISOString(),
      }));
    const call = contractId ? await latestCall(db, contractId, side) : null;
    return {
      decision: v,
      position,
      pnl: plain(pnl),
      exposure: {
        game: pickList(
          e.exposure.byGameOutcome.filter((g) => g.gameId === decision.gameId),
          ["gameId", "pnl"],
        ),
        alerts: plain(e.alerts),
        stale: e.stale,
      },
      risk: pick(await riskStatusAt(db, "paper", now), [
        "policyVersion",
        "warnings",
        "breaches",
        "responses",
      ]),
      events,
      call: call ? { call: call.assessment.call, wait: call.assessment.wait } : null,
      thesis: contractId ? await thesisNow(db, contractId, side, now) : null,
      settled:
        v.status === "settled" && contractId
          ? await afterSettlement(db, contractId, new Set(v.orders.map((o) => o["accountId"])), now)
          : null,
      account: "paper" as const,
    };
  });
  return value ? { ...value, loadMs: ms } : null;
}

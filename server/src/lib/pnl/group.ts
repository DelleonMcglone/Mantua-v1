/**
 * Task 023 — P&L by group. Each position is one row with its labels:
 * account type, venue, account, game, team, contract type, the Task 020
 * call type and signal version of the trade that opened it, and the Task
 * 021 review label of its thesis. A label that does not exist for a
 * position (no linked call, no reviewed thesis) is "none", so every
 * position is counted once in every grouping. Pure.
 */

import { addAll, NONE, shown, type Parts } from "./parts.ts";
import type { PositionPnl } from "./position-pnl.ts";

export const GROUP_KEYS = [
  "accountType",
  "venue",
  "account",
  "game",
  "team",
  "contractType",
  "callType",
  "signalVersion",
  "reviewLabel",
] as const;
export type GroupKey = (typeof GROUP_KEYS)[number];
export type Labels = Record<GroupKey, string>;
export interface Row {
  contractId: string;
  labels: Labels;
  pnl: PositionPnl;
}

/**
 * @param rows one row per position
 * @param key what to group by
 * @returns each group's realized, voided, unrealized (exit and mid) and pending P&L, largest total first
 */
export function groupBy(rows: readonly Row[], key: GroupKey) {
  const groups = [...new Set(rows.map((r) => r.labels[key]))].sort();
  return groups
    .map((g) => {
      const mine = rows.filter((r) => r.labels[key] === g).map((r) => r.pnl);
      const each = (f: (p: PositionPnl) => Parts | null) => addAll(mine.flatMap((p) => f(p) ?? []));
      const realized = each((p) => p.realized.all);
      const unrealized = each((p) => p.carried);
      return {
        group: g,
        positions: mine.length,
        realized: shown(realized),
        voids: shown(each((p) => p.realized.voids)),
        unrealized: shown(unrealized),
        unrealizedMid: shown(each((p) => (p.pending.is ? null : p.unrealized.mid))),
        pending: shown(each((p) => p.pending.parts)),
        total: shown(addAll([realized, unrealized, NONE])).total,
        stale: mine.some((p) => p.unrealized.stale),
      };
    })
    .sort((a, b) => b.total - a.total || a.group.localeCompare(b.group));
}

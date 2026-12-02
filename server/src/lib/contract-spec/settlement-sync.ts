/**
 * Task 013 — record and check settlements. For each followed contract
 * whose game has kicked off and that is not yet recorded: read the venue's
 * settlement, take the official game result and the spec in force at
 * settlement time (never a later one), and store the check with its flags.
 * A contract with no spec at settlement is recorded with `no_spec`.
 */

import { checkSettlement, type GameResult } from "./settlement.ts";
import type { SpecRow } from "./spec-sync.ts";

export interface PendingContract {
  contractId: string;
  marketId: string;
  canonicalGameId: string;
  kickoffMs: number;
}

export interface SettlementRow {
  contractId: string;
  canonicalGameId: string;
  settledAt: number;
  actualPayout: number;
  predictedPayout: number | "void" | null;
  predictedReason: string;
  delayHours: number;
  judgedForTime: boolean;
  flags: string[];
  statuses: string[];
  specVersion: number | null;
}

export interface SettlementSyncDeps {
  pending: () => Promise<PendingContract[]>;
  resolved: (
    marketIds: string[],
  ) => Promise<{ contractId: string; payout: number; settledAt: number; statuses: string[] }[]>;
  result: (gameId: string) => Promise<GameResult>;
  spec: (contractId: string, at: number) => Promise<SpecRow | null>;
  save: (row: SettlementRow) => Promise<void>;
}

/**
 * @param d the reads and the writer
 * @returns how many settlements were checked, and how many raised a flag
 */
export async function syncSettlements(d: SettlementSyncDeps) {
  const pending = await d.pending();
  if (pending.length === 0) return { checked: 0, flagged: 0 };
  const byId = new Map(pending.map((p) => [p.contractId, p]));
  const settled = (await d.resolved([...new Set(pending.map((p) => p.marketId))])).filter((s) =>
    byId.has(s.contractId),
  );
  let flagged = 0;
  for (const s of settled) {
    const p = byId.get(s.contractId);
    if (!p) continue;
    const spec = await d.spec(s.contractId, s.settledAt);
    const result = await d.result(p.canonicalGameId);
    const delayHours = Math.round(((s.settledAt - p.kickoffMs) / 3_600_000) * 100) / 100;
    const base = {
      contractId: s.contractId,
      canonicalGameId: p.canonicalGameId,
      settledAt: s.settledAt,
      actualPayout: s.payout,
      statuses: s.statuses,
      delayHours,
    };
    const row: SettlementRow = spec
      ? (() => {
          const c = checkSettlement(spec.spec, result, s, p.kickoffMs);
          return {
            ...base,
            predictedPayout: c.predicted.payout,
            predictedReason: c.predicted.reason,
            judgedForTime: c.judgedForTime,
            flags: c.flags,
            specVersion: spec.version,
          };
        })()
      : {
          ...base,
          predictedPayout: null,
          predictedReason: "no spec in force at settlement",
          judgedForTime: false,
          flags: ["no_spec"],
          specVersion: null,
        };
    if (row.flags.length > 0) flagged += 1;
    await d.save(row);
  }
  return { checked: settled.length, flagged };
}

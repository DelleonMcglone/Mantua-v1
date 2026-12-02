/**
 * Task 025 — what a trade links to, from stored data: the Task 020 call
 * of its buy (and the Wait it followed), the Task 021 thesis with its
 * review label and when it was invalidated, and the closing prices (the
 * venue's last stored mid before kickoff, Task 012, and the closing
 * consensus, Task 001, as the held contract's payout probability, Task
 * 013 — fix F4-3, 2026-11-23). Read-only.
 */

import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { thesisEvents, theses } from "../../db/schema/theses.ts";
import { tradeCalls } from "../../db/schema/trade-calls.ts";
import { getSpec } from "../contract-spec/store.ts";
import { getConsensus } from "../odds/read.ts";
import { consensusPayout, type PayoutRule } from "../scenarios/position-payout.ts";
import type { Facts } from "../trade-quality/types.ts";
import { getExecutablePrice } from "../venue-data/read-executable.ts";
import type { EntryCall } from "./types.ts";

type Row = typeof tradeCalls.$inferSelect;
const entryOf = (r: Row): EntryCall => {
  const f = r.facts as Facts;
  return {
    callId: r.id,
    call: r.call,
    kind: r.kind,
    asOf: r.asOf.getTime(),
    netEvPerContract: f.ev.netEvPerContract,
    netEvInterval: f.ev.interval,
    averagePrice: f.price.average,
    effectivePrice: f.price.effective,
    mid: f.gap.marketMid,
    payoutProbability: f.gap.payoutProbability,
    recommendedContracts: f.size.contracts,
    bindingLimit: f.size.bindingLimit,
    liquidity: f.liquidity.label,
    robustness: f.robustness.label,
    signal: f.signal.source,
    breachedLimits: (f.exposure?.breaches.length ?? 0) > 0 || (f.exposure?.overBudget ?? false),
  };
};

/** The calls of some buys, each with the Wait it followed when it was a reassessment of one. */
export async function entryCalls(db: DB, ids: readonly number[]) {
  const out = new Map<number, { entry: EntryCall; wait: EntryCall | null }>();
  if (ids.length === 0) return out;
  const rows = await db
    .select()
    .from(tradeCalls)
    .where(inArray(tradeCalls.id, [...new Set(ids)]));
  const prev = rows.flatMap((r) =>
    r.kind === "reassessment" && r.previousId !== null ? [r.previousId] : [],
  );
  const before = prev.length
    ? await db.select().from(tradeCalls).where(inArray(tradeCalls.id, prev))
    : [];
  for (const r of rows) {
    const w = before.find((b) => b.id === r.previousId && b.call === "Wait");
    out.set(r.id, { entry: entryOf(r), wait: w ? entryOf(w) : null });
  }
  return out;
}

/** Each thesis version's review label and the time its thesis was invalidated, if it was. */
export async function thesesOf(db: DB, ids: readonly number[]) {
  const out = new Map<
    number,
    { id: number; reviewLabel: string | null; invalidatedAt: number | null }
  >();
  if (ids.length === 0) return out;
  for (const t of await db
    .select()
    .from(theses)
    .where(inArray(theses.id, [...new Set(ids)]))) {
    const e = thesisEvents;
    const events = await db
      .select()
      .from(e)
      .where(and(eq(e.contractId, t.contractId), eq(e.side, t.side)));
    const reviewed = events.find((x) => x.state === "reviewed");
    const invalid = events.filter((x) => x.state === "invalidated").map((x) => x.at.getTime());
    out.set(t.id, {
      id: t.id,
      reviewLabel: reviewed ? ((reviewed.detail as { label?: string }).label ?? null) : null,
      invalidatedAt: invalid.length ? Math.min(...invalid) : null,
    });
  }
  return out;
}

/**
 * @param game the contract's game, or null when unmapped
 * @returns the last stored mid a minute before kickoff and the closing consensus as this contract's payout probability, each null when none
 */
export async function closingOf(
  db: DB,
  contractId: string,
  team: string,
  game: typeof canonicalGames.$inferSelect | null,
) {
  if (!game) return { price: null, consensus: null };
  const at = game.kickoffAt.getTime() - 60_000;
  const view = await getExecutablePrice(db, contractId, "sell", 1, at);
  const price = view?.result?.mid ?? view?.lastKnown?.mid ?? null;
  const c = await getConsensus(db, game.gameId, new Date(game.kickoffAt.getTime() - 1));
  const home = c ? Number(c.homeProb) : NaN;
  const spec = await getSpec(db, contractId, game.kickoffAt.getTime());
  const rule: PayoutRule | null = spec
    ? { spec: spec.spec, seasonType: game.seasonType === "POST" ? "POST" : "REG" }
    : null;
  const consensus = consensusPayout(rule, team, home > 0 && home < 1 ? home : null);
  return { price, consensus };
}

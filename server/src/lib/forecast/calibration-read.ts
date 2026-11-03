import { and, desc, eq, gte, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { forecastOutcomes, forecasts } from "../../db/schema/forecasts.ts";
import { events } from "../../db/schema/markets.ts";
import { marketObservations } from "../../db/schema/market-observations.ts";
import type { ScoredRecord } from "./scoring.ts";
import { applyFinals, type ClosingLine, type FinalScore } from "./settle-from-finals.ts";

/** The ledger joined to its outcomes, newest first, bounded. */
export const READ_LIMIT = 20_000;

export async function readScoredRecords(
  db: DB,
  opts: { since?: Date; limit?: number } = {},
): Promise<ScoredRecord[]> {
  const q = db
    .select({ f: forecasts, o: forecastOutcomes })
    .from(forecasts)
    .leftJoin(forecastOutcomes, eq(forecastOutcomes.marketId, forecasts.marketId))
    .orderBy(desc(forecasts.createdAt))
    .limit(opts.limit ?? READ_LIMIT);
  const rows = opts.since ? await q.where(gte(forecasts.createdAt, opts.since)) : await q;
  const mapped = rows.map(({ f, o }) => {
    const settled = o !== null && o.settledAt !== null;
    const voided = settled && o.voided;
    const outcome: 0 | 1 | null =
      settled && !voided && o.winningOutcomeIndex !== null
        ? o.winningOutcomeIndex === f.outcomeIndex
          ? 1
          : 0
        : null;
    return {
      id: f.id,
      sessionId: f.sessionId,
      marketId: f.marketId,
      providerEventId: f.providerEventId,
      league: f.league,
      eventStartsAt: f.eventStartsAt,
      createdAt: f.createdAt,
      outcomeIndex: f.outcomeIndex,
      agentBps: f.agentProbabilityBps,
      referenceBookBps: f.referenceBookBps,
      referencePoolBps: f.referencePoolBps,
      closingBps: o === null ? null : (o.closingBookBps ?? o.closingPoolBps),
      liquidityUsdc: f.liquidityUsdc === null ? null : Number(f.liquidityUsdc),
      confidence: f.confidence,
      source: f.source,
      action: f.action,
      modelVersion: f.modelVersion,
      afterKickoff: f.afterKickoff,
      checkpoint:
        typeof (f.inputsSnapshot as { checkpoint?: unknown }).checkpoint === "string"
          ? (f.inputsSnapshot as { checkpoint: string }).checkpoint
          : null,
      outcome,
      voided,
    };
  });
  return settleFromFinals(db, mapped);
}

/**
 * Task 081 — records the market never settled (no minted market) take
 * their outcome from the canonical final and their closing reference from
 * the last sportsbook observation before kickoff. Read-time only; the
 * ledger rows stay as written.
 */
export async function settleFromFinals(db: DB, records: ScoredRecord[]): Promise<ScoredRecord[]> {
  const open = records.filter((r) => r.outcome === null && !r.voided);
  const ids = [...new Set(open.map((r) => r.providerEventId))];
  if (ids.length === 0) return records;
  const [finalRows, obsRows] = await Promise.all([
    db
      .select({
        providerEventId: events.providerEventId,
        status: events.status,
        homeScore: events.homeScore,
        awayScore: events.awayScore,
      })
      .from(events)
      .where(and(inArray(events.providerEventId, ids), eq(events.status, "final"))),
    db
      .select({
        providerEventId: marketObservations.providerEventId,
        homeImpliedBps: marketObservations.homeImpliedBps,
        hoursToKickoff: marketObservations.hoursToKickoff,
        observedAt: marketObservations.observedAt,
      })
      .from(marketObservations)
      .where(inArray(marketObservations.providerEventId, ids))
      .orderBy(desc(marketObservations.observedAt)),
  ]);
  const finals = new Map<string, FinalScore>();
  for (const f of finalRows) finals.set(f.providerEventId, f);
  const closings = new Map<string, ClosingLine>();
  for (const o of obsRows) {
    // Newest first: the first pre-kickoff row per event is the closing one.
    if (!closings.has(o.providerEventId) && Number(o.hoursToKickoff) > 0)
      closings.set(o.providerEventId, { homeImpliedBps: o.homeImpliedBps });
  }
  return applyFinals(records, finals, closings);
}

const csvCell = (v: string | number | boolean | Date | null | undefined) => {
  if (v === null || v === undefined) return "";
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const CSV_COLUMNS = [
  "forecast_id",
  "created_at",
  "session_id",
  "market_id",
  "provider_event_id",
  "league",
  "event_starts_at",
  "outcome_index",
  "agent_probability_bps",
  "confidence",
  "reference_book_bps",
  "reference_pool_bps",
  "closing_bps",
  "liquidity_usdc",
  "source",
  "action",
  "model_version",
  "after_kickoff",
  "outcome",
  "voided",
] as const;

/** The ledger as CSV, oldest first, one line per record. */
export function forecastsCsv(records: readonly ScoredRecord[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const r of [...records].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    lines.push(
      [
        r.id,
        r.createdAt,
        r.sessionId,
        r.marketId,
        r.providerEventId,
        r.league,
        r.eventStartsAt,
        r.outcomeIndex,
        r.agentBps,
        r.confidence,
        r.referenceBookBps,
        r.referencePoolBps,
        r.closingBps,
        r.liquidityUsdc,
        r.source,
        r.action,
        r.modelVersion,
        r.afterKickoff,
        r.outcome,
        r.voided,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

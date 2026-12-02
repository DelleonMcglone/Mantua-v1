/**
 * Task 010 — one comparison row per game for a candidate at one decision
 * time: the candidate's and the production model's forecasts, the market
 * at the decision time and at the close, and the outcome. From the live
 * store (same recorder run, same input snapshot) or from the forecast
 * ledger for shadow Elo (its row and the production estimator's view
 * written at the same tick and checkpoint). A game whose kickoff moved
 * more than 15 minutes after the forecast gets no outcome (Task 006 rule).
 * Probabilities are home-win. Pure.
 */

import type { StoredForecast, StoredOutcome } from "../calibration/live.ts";
import type { ScoredRecord } from "../forecast/scoring.ts";
import type { ModelRef } from "./types.ts";

export interface AlignedRow {
  gameId: string;
  kickoffMs: number;
  y: 0 | 1 | null;
  cand: number | null;
  prod: number | null;
  market: number | null;
  close: number | null;
}

export const RESCHEDULE_MS = 15 * 60_000;

/** Live-store rows for one decision time. */
export function alignLive(
  forecasts: readonly StoredForecast[],
  outcomes: readonly StoredOutcome[],
  cand: ModelRef,
  prod: ModelRef | null,
  decision: string,
  market: ReadonlyMap<string, number>,
  close: ReadonlyMap<string, number>,
): AlignedRow[] {
  const at = (m: ModelRef | null) =>
    new Map(
      forecasts
        .filter(
          (f) =>
            m && f.model === m.model && f.modelVersion === m.version && f.decision === decision,
        )
        .map((f) => [f.gameId, f]),
    );
  const c = at(cand);
  const p = at(prod);
  const out = new Map(outcomes.map((o) => [o.gameId, o]));
  return [...new Set([...c.keys(), ...p.keys()])].map((id) => {
    const f = c.get(id) ?? p.get(id);
    const o = out.get(id);
    const moved = !f || !o || Math.abs(o.kickoffMs - f.kickoffMs) > RESCHEDULE_MS;
    return {
      gameId: id,
      kickoffMs: f?.kickoffMs ?? 0,
      y: moved ? null : (o.homeWon ?? null),
      cand: c.get(id)?.pHomeWin ?? null,
      prod: p.get(id)?.pHomeWin ?? null,
      market: market.get(id) ?? null,
      close: close.get(id) ?? null,
    };
  });
}

const home = (r: ScoredRecord, bps: number | null) =>
  bps === null ? null : (r.outcomeIndex === 0 ? bps : 10_000 - bps) / 10_000;

/** Ledger rows for shadow Elo at one checkpoint ("t24" or "t1"). */
export function alignLedger(
  records: readonly ScoredRecord[],
  version: string,
  checkpoint: string,
): AlignedRow[] {
  const latest = (source: string) => {
    const m = new Map<string, ScoredRecord>();
    for (const r of records)
      if (
        r.source === source &&
        r.checkpoint === checkpoint &&
        !r.afterKickoff &&
        (source !== "shadow_elo" || r.modelVersion === version)
      ) {
        const cur = m.get(r.providerEventId);
        if (!cur || r.createdAt > cur.createdAt) m.set(r.providerEventId, r);
      }
    return m;
  };
  const shadow = latest("shadow_elo");
  const legacy = latest("checkpoint");
  return [...shadow].map(([id, s]) => {
    const l = legacy.get(id);
    const won =
      s.outcome === null || s.voided
        ? null
        : s.outcomeIndex === 0
          ? s.outcome
          : s.outcome === 1
            ? 0
            : 1;
    return {
      gameId: id,
      kickoffMs: s.eventStartsAt.getTime(),
      y: won,
      cand: home(s, s.agentBps),
      prod: l ? home(l, l.agentBps) : null,
      market: home(s, s.referenceBookBps),
      close: home(s, s.closingBps),
    };
  });
}

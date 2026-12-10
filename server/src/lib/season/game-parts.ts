/**
 * Task 115 — the parts of one stored game a season analysis reads: the
 * closing line (the last recorded line before kickoff, Task 089's rule),
 * points per period from the scoring plays (kept only when they add up to
 * the final score), and the turnovers in the box score. Pure.
 */
import type { PeriodPoints } from "./types.ts";

export interface LineInput {
  observedAt: Date;
  homeImpliedBps: number;
  spread: string | null;
}

export interface ScoringPlayInput {
  sequence: number;
  period: number | null;
  homeScore: number | null;
  awayScore: number | null;
}

/**
 * @param lines every recorded line of the game
 * @param kickoffMs lines at or after this instant are ignored
 * @returns the last home probability and the last spread before kickoff
 */
export function closing(lines: readonly LineInput[], kickoffMs: number) {
  const before = lines
    .filter((l) => l.observedAt.getTime() < kickoffMs)
    .sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
  const spreads = before.map((l) => Number(l.spread ?? NaN)).filter((s) => Number.isFinite(s));
  return { bps: before.at(-1)?.homeImpliedBps ?? null, spread: spreads.at(-1) ?? null };
}

/**
 * @param plays the game's scoring plays, any order
 * @param final the final score
 * @returns points per period by side, or null when they do not add up
 */
export function periodPoints(
  plays: readonly ScoringPlayInput[],
  final: { home: number; away: number },
): PeriodPoints | null {
  const endOf = new Map<number, { home: number; away: number }>();
  for (const p of [...plays].sort((a, b) => a.sequence - b.sequence)) {
    if (p.period === null || p.period < 1 || p.homeScore === null || p.awayScore === null) continue;
    endOf.set(p.period, { home: p.homeScore, away: p.awayScore });
  }
  const periods = Math.max(4, ...endOf.keys());
  const out: PeriodPoints = { home: [], away: [] };
  let prev = { home: 0, away: 0 };
  for (let q = 1; q <= periods; q += 1) {
    const end = endOf.get(q) ?? prev;
    out.home.push(end.home - prev.home);
    out.away.push(end.away - prev.away);
    prev = end;
  }
  const adds = prev.home === final.home && prev.away === final.away;
  return adds && [...out.home, ...out.away].every((x) => x >= 0) ? out : null;
}

/**
 * @param totals the stored box score (`events.team_totals`)
 * @returns each side's turnovers, or null when either is not a count
 */
export function turnovers(totals: unknown): { home: number; away: number } | null {
  const count = (side: unknown): number | null => {
    const raw =
      typeof side === "object" && side !== null
        ? (side as Record<string, unknown>)["turnovers"]
        : null;
    return typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : null;
  };
  if (typeof totals !== "object" || totals === null) return null;
  const t = totals as Record<string, unknown>;
  const home = count(t["home"]);
  const away = count(t["away"]);
  return home === null || away === null ? null : { home, away };
}

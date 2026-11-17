/**
 * Task 004 (WS3) — the quarterback adjustment for one team, in points,
 * with the double-counting guard.
 *
 * Team strength (WS1) already reflects the quarterback who has been
 * playing. So the adjustment is never "how good is the starter" but "how
 * different is the expected starter from the quarterbacks behind the
 * rating": expected value minus the mean value of the team's last four
 * starters (each valued as of now), × dropbacks per game. Same starter →
 * exactly 0. Expected starter: at the report decision time, the incumbent
 * (the last game's starter) weighted by his probability of playing given
 * his report status, the rest on the most recent other starter (or a
 * replacement-level unknown); the actual starter is never read. At the
 * inactives decision time the announced starter plays with certainty.
 * Pure.
 */

import { GAME_DURATION_MS } from "../benchmark/model-adapters.ts";
import type { ReportStatus } from "./injuries.ts";
import { DROPBACKS_PER_GAME, QB_PRIOR } from "./qb-value.ts";

export interface TeamStart {
  gameId: string;
  season: number;
  kickoffMs: number;
  qb: string;
}

export type DecisionMode = "report" | "inactives";

export interface QbAdjustInput {
  season: number;
  asOfMs: number;
  mode: DecisionMode;
  /** The team's starts, any order. */
  starts: readonly TeamStart[];
  /** The announced starter; read only in "inactives" mode. */
  announcedStarter: string | null;
  /** The as_of-filtered report status of a player, or null when not listed. */
  statusOf: (playerId: string) => ReportStatus | null;
  /** EPA per dropback as of `asOfMs`; null id = replacement level. */
  qbValue: (playerId: string | null) => number;
  playProb: { Questionable: number; Doubtful: number };
}

export interface QbAdjustment {
  points: number;
  expected: { qb: string | null; p: number }[];
  baseline: number;
  /** The most likely starter differs from the incumbent. */
  change: boolean;
}

export function qbAdjustment(i: QbAdjustInput): QbAdjustment {
  const past = i.starts
    .filter((s) => s.kickoffMs + GAME_DURATION_MS <= i.asOfMs && s.season >= i.season - 1)
    .sort((a, b) => b.kickoffMs - a.kickoffMs);
  const incumbent = past.at(0)?.qb ?? null;
  let expected: { qb: string | null; p: number }[];
  if (i.mode === "inactives" && i.announcedStarter) expected = [{ qb: i.announcedStarter, p: 1 }];
  else if (!incumbent) expected = [{ qb: null, p: 1 }];
  else {
    const st = i.statusOf(incumbent);
    const p =
      st === "Out"
        ? 0
        : st === "Doubtful"
          ? i.playProb.Doubtful
          : st === "Questionable"
            ? i.playProb.Questionable
            : 1;
    const backup = past.find((s) => s.qb !== incumbent)?.qb ?? null;
    expected =
      p === 1
        ? [{ qb: incumbent, p: 1 }]
        : [
            { qb: incumbent, p },
            { qb: backup, p: 1 - p },
          ];
  }
  const value = expected.reduce((s, e) => s + e.p * i.qbValue(e.qb), 0);
  const recent = past.slice(0, 4);
  const baseline =
    recent.length > 0 ? recent.reduce((s, r) => s + i.qbValue(r.qb), 0) / recent.length : value;
  const likely = [...expected].sort((a, b) => b.p - a.p).at(0)?.qb ?? null;
  return {
    points: (value - baseline) * DROPBACKS_PER_GAME,
    expected,
    baseline,
    change: incumbent !== null && likely !== incumbent,
  };
}

export const REPLACEMENT_VALUE = QB_PRIOR.epaPerDropback;

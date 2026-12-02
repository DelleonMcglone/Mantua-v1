/**
 * Task 004 (WS4) — the non-quarterback injury load of one team for one
 * game, by position group, as expected starters missing.
 *
 * Only players on the report, known at the as_of, who are starter-level
 * (mean snap share ≥ 0.5 over their last four finished games) count;
 * quarterbacks are excluded (WS3). At the report decision time each counts
 * its status's miss probability (Out 1; Doubtful and Questionable as
 * estimated on training seasons); at the inactives decision time a listed
 * starter counts 1 if he did not take a snap in the game (the inactives
 * proxy), else 0. `olCluster` marks two or more expected offensive
 * linemen missing — the cumulative case. Pure.
 */

import type { InjuryRow } from "./injuries.ts";
import type { DecisionMode } from "./qb-adjust.ts";

export const GROUPS = ["OL", "SKILL", "DL", "LB", "DB"] as const;
export type Group = (typeof GROUPS)[number];

const BY_POSITION: Readonly<Record<string, Group>> = {
  T: "OL",
  G: "OL",
  C: "OL",
  OT: "OL",
  OG: "OL",
  OL: "OL",
  WR: "SKILL",
  TE: "SKILL",
  RB: "SKILL",
  FB: "SKILL",
  HB: "SKILL",
  DE: "DL",
  DT: "DL",
  NT: "DL",
  DL: "DL",
  LB: "LB",
  ILB: "LB",
  MLB: "LB",
  OLB: "LB",
  CB: "DB",
  S: "DB",
  SS: "DB",
  FS: "DB",
  DB: "DB",
};

export const groupOf = (position: string): Group | null => BY_POSITION[position] ?? null;

export const STARTER_SHARE = 0.5;

export interface InjuryLoadInput {
  mode: DecisionMode;
  /** The team's report rows for this game, already filtered to those known at the as_of. */
  rows: readonly InjuryRow[];
  shareOf: (playerId: string) => number;
  playedGame: (playerId: string) => boolean;
  missProb: { Questionable: number; Doubtful: number };
}

export type InjuryLoad = Record<Group, number> & { olCluster: number; starters: number };

export function injuryLoad(i: InjuryLoadInput): InjuryLoad {
  const load: InjuryLoad = { OL: 0, SKILL: 0, DL: 0, LB: 0, DB: 0, olCluster: 0, starters: 0 };
  for (const r of i.rows) {
    const g = groupOf(r.position);
    if (!g || i.shareOf(r.playerId) < STARTER_SHARE) continue;
    const miss =
      i.mode === "inactives"
        ? i.playedGame(r.playerId)
          ? 0
          : 1
        : r.status === "Out"
          ? 1
          : r.status === "Doubtful"
            ? i.missProb.Doubtful
            : i.missProb.Questionable;
    load[g] += miss;
    load.starters += miss;
  }
  load.olCluster = load.OL >= 1.5 ? 1 : 0;
  return load;
}

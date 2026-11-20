/**
 * Task 009 — inputs not yet settled at the decision time: at kickoff −
 * 24 h, a team's incumbent starting QB (its most recent start before the
 * game) listed Questionable or Doubtful on the injury report rows known by
 * then. Nothing else in the Task 004 inputs marks availability or
 * staleness (an empty report and a missing report look the same), so only
 * this rule exists. Pure.
 */

import type { AdjustContext } from "../adjust/context.ts";
import { teamWeekKey } from "../adjust/context.ts";
import { rowsKnownAt } from "../adjust/injuries.ts";
import type { BenchGame } from "../benchmark/forecaster.ts";
import type { Factor } from "./vocabulary.ts";

export interface Unconfirmed {
  factor: Factor;
  note: string;
}

/** @param asOf the decision time (only kickoff − 24 h is checked by the caller) */
export function unconfirmedInputs(ctx: AdjustContext, g: BenchGame, asOf: number): Unconfirmed[] {
  const out: Unconfirmed[] = [];
  for (const [side, team] of [
    ["home", g.home],
    ["away", g.away],
  ] as const) {
    const starts = (ctx.startsByTeam.get(team) ?? []).filter((s) => s.kickoffMs < g.kickoffMs);
    const incumbent = starts.reduce<(typeof starts)[number] | null>(
      (a, b) => (!a || b.kickoffMs > a.kickoffMs ? b : a),
      null,
    );
    if (!incumbent) continue;
    const rows = rowsKnownAt(
      ctx.injuries.get(teamWeekKey(g.season, g.week, team)) ?? [],
      g.kickoffMs,
      asOf,
    );
    const listed = rows.find((r) => r.playerId === incumbent.qb && r.status !== "Out");
    if (listed)
      out.push({ factor: "QB availability", note: `${side} starter listed ${listed.status}` });
  }
  return out;
}

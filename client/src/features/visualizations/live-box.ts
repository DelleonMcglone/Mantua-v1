/**
 * Task 118 — the parts of a live game the scoreboard draws: the box-score
 * lines the feed displays ("312", "3-9", "7:01"), printed as sent; the
 * rule that a turn draws one game's box score once, beside whichever read
 * of it arrived first; and the play log's points by period.
 */
import { arr, count, ok, rec, str, type Rec } from "./guards.ts";
import type { AdapterContext } from "./visualization-types.ts";
import type { BoxLine, PeriodScore } from "./visualization-types-p1.ts";

/** The box-score lines drawn, in order, by the name the tool gives them. */
const BOX: readonly (readonly [string, string])[] = [
  ["totalYards", "Total yards"],
  ["firstDowns", "First downs"],
  ["turnovers", "Turnovers"],
  ["thirdDowns", "Third downs"],
  ["timeOfPossession", "Time of possession"],
];

/** The names of the lines the scoreboard draws, for what is shown beside it. */
export const BOX_KEYS: ReadonlySet<string> = new Set(BOX.map(([key]) => key));

/** The box-score lines both sides carry at least one value for. */
export function boxOf(totals: Rec | null): BoxLine[] {
  const home = rec(totals?.["home"]);
  const away = rec(totals?.["away"]);
  return BOX.flatMap(([key, label]) => {
    const h = str(home?.[key]);
    const a = str(away?.[key]);
    return h === null && a === null ? [] : [{ key, label, home: h, away: a }];
  });
}

/** True when an earlier successful read of this game already drew its box score. */
export function boxAlreadyDrawn(ctx: AdapterContext, self: Rec, id: string, tool: string): boolean {
  return ctx.steps.some((s) => {
    const d = rec(s.data);
    if (!d || d === self || s.tool !== tool || !ok(d)) return false;
    const game = rec(d["game"]);
    // The same conditions under which that read's own adapter draws a card.
    const status = game?.["status"];
    const drawable =
      tool === "get_live_game_state"
        ? status === "in_progress"
        : (status === "in_progress" || status === "final") && contiguousPeriods(d) !== null;
    return (
      str(game?.["providerEventId"]) === id && drawable && boxOf(rec(d["teamTotals"])).length > 0
    );
  });
}

/**
 * A play-by-play result's points by period, or null when they cannot be
 * drawn: the log must start at the first quarter and miss none, or the
 * earlier points would sit in the wrong quarter.
 */
export function contiguousPeriods(data: Rec): PeriodScore[] | null {
  const periods = arr(data["quarters"]).flatMap((raw): PeriodScore[] => {
    const q = rec(raw);
    const period = count(q?.["period"]);
    if (!q || period === null || period < 1) return [];
    const points = rec(q["pointsInPeriod"]);
    return [
      {
        period,
        home: count(points?.["home"]),
        away: count(points?.["away"]),
        inProgress: q["inProgress"] === true,
      },
    ];
  });
  return periods.length === 0 || periods.some((p, i) => p.period !== i + 1) ? null : periods;
}

/**
 * Task 118 — a game's scoreboard from `get_live_game_state` (score,
 * period, clock, possession, box score) and `get_play_by_play` (points by
 * quarter).
 *
 * No probability is drawn here, so a live figure never sits beside a
 * pregame one. Two times are kept apart: the score's (`scoreAsOf`, the
 * last poll of the game) and the box score's own. A field the play log
 * does not carry is left out. Points by quarter are drawn only when the
 * log covers the game from the first quarter, since a log that starts
 * later would put the earlier points in the wrong quarter. The box score
 * is drawn once per game, by whichever read arrived first.
 */
import { count, iso, ok, rec, str, type Rec } from "./guards.ts";
import { boxAlreadyDrawn, boxOf, contiguousPeriods } from "./live-box.ts";
import type { Adapter } from "./visualization-types.ts";
import type { BoxLine, LiveGame } from "./visualization-types-p1.ts";

interface Frame {
  id: string;
  home: string;
  away: string;
  status: string | null;
  game: Rec;
}

function frameOf(data: Rec): Frame | null {
  const game = rec(data["game"]);
  const id = str(game?.["providerEventId"]);
  const home = str(game?.["homeTeam"]);
  const away = str(game?.["awayTeam"]);
  return game && id && home && away ? { id, home, away, status: str(game["status"]), game } : null;
}

const common = (f: Frame, data: Rec, box: BoxLine[]) => {
  const asOf = iso(data["scoreAsOf"]);
  return {
    kind: "live_game" as const,
    home: f.home,
    away: f.away,
    source: "Mantua's game feed and play log",
    asOf,
    box,
    boxAsOf: box.length > 0 ? iso(rec(data["teamTotals"])?.["asOf"]) : null,
    timeNote: asOf === null ? ["This read does not say when the score was taken."] : [],
  };
};

/** `get_live_game_state` → the scoreboard of a game in progress. */
export const liveStateAdapter: Adapter = (data, ctx) => {
  if (!ok(data)) return [];
  const f = frameOf(data);
  if (!f || f.status !== "in_progress") return [];
  const score = rec(data["score"]);
  const possession = str(data["possession"]);
  const homeScore = count(score?.["home"]);
  const awayScore = count(score?.["away"]);
  const period = count(data["period"]);
  const clock = str(data["clock"]);
  const box = boxAlreadyDrawn(ctx, data, f.id, "get_play_by_play")
    ? []
    : boxOf(rec(data["teamTotals"]));
  const { timeNote, ...shared } = common(f, data, box);
  const out: LiveGame = {
    ...shared,
    // The state is part of the id: a later read of the same game that has moved on is another card.
    id: `live_game:state:${f.id}:${String(period)}:${clock ?? ""}:${String(homeScore)}-${String(awayScore)}`,
    title: `${f.away} at ${f.home}: in play`,
    state: "in play",
    homeScore,
    awayScore,
    period,
    clock,
    possession: possession === null ? null : possession.replace(/^[a-z]+:/, ""),
    periods: [],
    notes: ["A game in play: the score is as of the time shown.", ...timeNote],
  };
  return [out];
};

/** `get_play_by_play` → points by quarter, for a game in play or finished. */
export const playByPlayAdapter: Adapter = (data, ctx) => {
  if (!ok(data)) return [];
  const f = frameOf(data);
  if (!f || (f.status !== "in_progress" && f.status !== "final")) return [];
  const periods = contiguousPeriods(data);
  if (periods === null) return [];
  const live = f.status === "in_progress";
  const homeScore = count(f.game["homeScore"]);
  const awayScore = count(f.game["awayScore"]);
  const box = boxAlreadyDrawn(ctx, data, f.id, "get_live_game_state")
    ? []
    : boxOf(rec(data["teamTotals"]));
  const { timeNote, ...shared } = common(f, data, box);
  const out: LiveGame = {
    ...shared,
    id: `live_game:quarters:${f.id}:${String(periods.length)}:${String(homeScore)}-${String(awayScore)}`,
    title: `${f.away} at ${f.home}: points by quarter${live ? "" : " (final)"}`,
    state: live ? "in play" : "final",
    homeScore,
    awayScore,
    period: null,
    clock: null,
    possession: null,
    periods,
    notes: live ? ["A game in play: the quarter marked “now” is not over.", ...timeNote] : [],
  };
  return [out];
};

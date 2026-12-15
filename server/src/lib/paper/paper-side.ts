/**
 * Which game and side a paper trade is for. The chat model either passes the
 * numeric event id with an outcome index, or just the team's name ("paper
 * trade the Bills with $25"): the team's live or next game is then looked up
 * and the side is that team's. A model that guesses an event id fails the
 * first call in front of the user, so the name is a first-class input.
 *
 * D-183: a name the NFL catalog does not know is looked up in every other
 * league's stored games ("paper trade Liverpool"), or in the one league the
 * model names. A name that fits several teams is refused with the teams it
 * fits, never guessed. With outcomeIndex 2 the trade is the Draw of the
 * team's game, which only a soccer game has.
 */
import type { ScheduleTeamGame } from "../schedule/team-game.ts";

export type PaperSideLookup = (team: string) => Promise<Record<string, unknown>>;

/** The schedule leagues' lookup (lib/schedule/team-game.ts). */
export type ScheduleSideLookup = (
  team: string,
  league: string | undefined,
) => Promise<ScheduleTeamGame>;

export type PaperSide =
  | { ok: true; providerEventId: string; outcomeIndex: 0 | 1 | 2 }
  | { ok: false; reason: string };

const NUMERIC_ID = /^\d{1,32}$/;

export async function resolvePaperSide(
  input: Record<string, unknown>,
  lookup: PaperSideLookup,
  schedule?: ScheduleSideLookup,
): Promise<PaperSide | null> {
  const { providerEventId, outcomeIndex, team } = input;
  if (typeof providerEventId === "string" && NUMERIC_ID.test(providerEventId)) {
    // The usual path; the caller validates the outcome index.
    return outcomeIndex === 0 || outcomeIndex === 1 || outcomeIndex === 2
      ? { ok: true, providerEventId, outcomeIndex }
      : null;
  }
  if (typeof team !== "string" || team.trim() === "") return null;
  const name = team.trim();
  const league =
    typeof input["league"] === "string" && input["league"].trim() !== ""
      ? input["league"].trim().toLowerCase()
      : undefined;
  const draw = outcomeIndex === 2;

  if (league !== undefined && league !== "nfl") {
    if (!schedule) return { ok: false, reason: `No game found for "${name}".` };
    return scheduleSide(name, await schedule(name, league), draw);
  }

  const found = await lookup(name);
  const game = found["game"] as { providerEventId?: unknown } | undefined;
  if (
    found["status"] === "ok" &&
    typeof game?.providerEventId === "string" &&
    NUMERIC_ID.test(game.providerEventId)
  ) {
    if (draw) return { ok: false, reason: "An NFL game has no draw to trade." };
    return {
      ok: true,
      providerEventId: game.providerEventId,
      outcomeIndex: found["teamSide"] === "away" ? 1 : 0,
    };
  }
  const note = typeof found["note"] === "string" ? ` ${found["note"]}` : "";
  const nflMiss: PaperSide = { ok: false, reason: `No game found for "${name}".${note}` };
  if (league === "nfl" || !schedule) return nflMiss;
  const other = await schedule(name, undefined);
  return other.status === "not_found" ? nflMiss : scheduleSide(name, other, draw);
}

function scheduleSide(name: string, r: ScheduleTeamGame, draw: boolean): PaperSide {
  if (r.status === "ambiguous") {
    const list = r.teams.map((t) => `${t.team} (${t.league})`).join(", ");
    return {
      ok: false,
      reason: `"${name}" fits more than one team: ${list}. Say which team or league.`,
    };
  }
  if (r.status === "not_found") {
    return { ok: false, reason: `No live or upcoming game found for "${name}".` };
  }
  if (draw && !r.threeWay) {
    return { ok: false, reason: `${r.team}'s game has no draw to trade.` };
  }
  return {
    ok: true,
    providerEventId: r.providerEventId,
    outcomeIndex: draw ? 2 : r.teamSide === "away" ? 1 : 0,
  };
}

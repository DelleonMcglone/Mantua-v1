import { useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import { teamGamesPath, type TeamGames } from "./team-games.ts";

export interface TeamGamesState {
  /** Null while loading, on an error, or when the team is not stored. */
  games: TeamGames | null;
  loading: boolean;
}

/** One team's stored results and next games (`GET /api/sports/team-games`),
 *  read when its row of the standings is opened. */
export function useTeamGames(leagueId: string, team: string, abbreviation: string): TeamGamesState {
  const path = teamGamesPath(leagueId, team, abbreviation);
  const [state, setState] = useState<{ games: TeamGames | null; loadedFor: string | null }>({
    games: null,
    loadedFor: null,
  });
  useEffect(() => {
    const live = { on: true };
    api.get<TeamGames>(path).then(
      (games) => {
        if (live.on) setState({ games, loadedFor: path });
      },
      () => {
        if (live.on) setState({ games: null, loadedFor: path });
      },
    );
    return () => {
      live.on = false;
    };
  }, [path]);
  return state.loadedFor === path
    ? { games: state.games, loading: false }
    : { games: null, loading: true };
}

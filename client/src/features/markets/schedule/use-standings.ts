import { useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import type { Standings } from "./standings.ts";

export interface StandingsState {
  /** Null while loading, on an error, or when none is stored yet. */
  standings: Standings | null;
  loading: boolean;
  error: boolean;
}

/** One league's stored standings (`GET /api/sports/standings?league=`).
 *  The table changes once a day, so it is read once per visit. */
export function useStandings(leagueId: string, enabled = true): StandingsState {
  const [state, setState] = useState<StandingsState & { loadedFor: string | null }>({
    standings: null,
    loading: true,
    error: false,
    loadedFor: null,
  });
  useEffect(() => {
    // A caller that has no use for the table (a league without
    // conferences to filter by) asks for nothing.
    if (!enabled) return;
    const live = { on: true };
    api
      .get<{
        standings: Standings | null;
      }>(`/api/sports/standings?league=${encodeURIComponent(leagueId)}`)
      .then(
        (res) => {
          if (live.on) {
            setState({
              standings: res.standings,
              loading: false,
              error: false,
              loadedFor: leagueId,
            });
          }
        },
        () => {
          if (live.on)
            setState({ standings: null, loading: false, error: true, loadedFor: leagueId });
        },
      );
    return () => {
      live.on = false;
    };
  }, [leagueId, enabled]);
  if (!enabled) return { standings: null, loading: false, error: false };
  return state.loadedFor === leagueId ? state : { standings: null, loading: true, error: false };
}

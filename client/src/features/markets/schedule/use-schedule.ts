import { useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import { subscribeLive, type LiveStreamState } from "@/lib/live-stream.ts";
import type { Slate } from "../use-slate.ts";
import type { LeagueInfo } from "./league-info.ts";

/** The server caches these reads for a minute; asking more often gains nothing. */
const INFO_REFRESH_MS = 5 * 60_000;
const SLATE_REFRESH_MS = 60_000;

export interface LeagueInfoState {
  info: LeagueInfo | null;
  loading: boolean;
  error: boolean;
}

/** One league's season state and calendar (`GET /api/sports/leagues?league=`). */
export function useLeagueInfo(leagueId: string): LeagueInfoState {
  const [state, setState] = useState<LeagueInfoState & { loadedFor: string | null }>({
    info: null,
    loading: true,
    error: false,
    loadedFor: null,
  });
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await api.get<{ leagues: LeagueInfo[] }>(
          `/api/sports/leagues?league=${encodeURIComponent(leagueId)}`,
        );
        if (cancelled) return;
        const info = res.leagues.find((l) => l.leagueId === leagueId) ?? null;
        setState({ info, loading: false, error: info === null, loadedFor: leagueId });
      } catch {
        if (cancelled) return;
        // A failed refresh keeps what is on screen; only a first load fails.
        setState((prev) =>
          prev.loadedFor === leagueId && prev.info
            ? prev
            : { info: null, loading: false, error: true, loadedFor: leagueId },
        );
      }
    };
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") void load();
    }, INFO_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [leagueId]);
  const switching = state.loadedFor !== leagueId;
  return switching
    ? { info: null, loading: true, error: false }
    : { info: state.info, loading: state.loading, error: state.error };
}

/** Every league's season state, for lists (`GET /api/sports/leagues`). */
export function useAllLeagueInfo(): Map<string, LeagueInfo> {
  const [leagues, setLeagues] = useState<Map<string, LeagueInfo>>(() => new Map());
  useEffect(() => {
    let cancelled = false;
    void api
      .get<{ leagues: LeagueInfo[] }>("/api/sports/leagues")
      .then((res) => {
        if (!cancelled) setLeagues(new Map(res.leagues.map((l) => [l.leagueId, l])));
      })
      .catch(() => {
        // The list still renders without the states.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return leagues;
}

export interface ScheduleSlateState {
  slate: Slate | undefined;
  loading: boolean;
  error: boolean;
}

/**
 * A schedule league's stored games in a window. Polled every minute; once
 * a game in view has Mantua markets (D-183: its prices move at game speed),
 * the page also opens the live stream for the league, as the NFL's does,
 * and polls only while the stream is not open. A league with no market
 * never opens a stream: its stored games change every few minutes at most.
 */
export function useScheduleSlate(leagueId: string, dates: string | null): ScheduleSlateState {
  const key = `${leagueId}|${dates ?? ""}`;
  const [state, setState] = useState<ScheduleSlateState & { loadedFor: string | null }>({
    slate: undefined,
    loading: true,
    error: false,
    loadedFor: null,
  });
  const withMarkets =
    state.loadedFor === key && (state.slate?.events.some((e) => e.liveOdds === true) ?? false);
  useEffect(() => {
    if (dates === null) return;
    let cancelled = false;
    const live = { state: "polling" as LiveStreamState };
    const markDelayed = () => {
      setState((prev) =>
        prev.loadedFor === key && prev.slate
          ? { ...prev, slate: { ...prev.slate, delayed: true } }
          : { slate: undefined, loading: false, error: true, loadedFor: key },
      );
    };
    const load = async () => {
      try {
        const res = await api.get<{ leagues: Partial<Record<string, Slate | { error: string }>> }>(
          `/api/sports/slate?league=${encodeURIComponent(leagueId)}&dates=${dates}`,
        );
        if (cancelled) return;
        const value = res.leagues[leagueId];
        const slate = value && !("error" in value) ? value : undefined;
        if (!slate) {
          markDelayed();
          return;
        }
        setState({ slate, loading: false, error: false, loadedFor: key });
      } catch {
        if (cancelled) return;
        markDelayed();
      }
    };
    const unsubscribe = withMarkets
      ? subscribeLive(
          { league: leagueId, dates },
          {
            onSnapshot: (snapshot) => {
              if (cancelled || !Object.hasOwn(snapshot.leagues, leagueId)) return;
              const value = snapshot.leagues[leagueId];
              if ("error" in value) {
                markDelayed();
                return;
              }
              setState({ slate: value, loading: false, error: false, loadedFor: key });
            },
            onSlate: (slateLeague, slate) => {
              if (cancelled || slateLeague !== leagueId) return;
              setState({ slate, loading: false, error: false, loadedFor: key });
            },
            onState: (s) => {
              live.state = s;
              if (s === "polling") void load();
            },
          },
        )
      : () => undefined;
    if (!withMarkets) void load();
    const timer = setInterval(() => {
      if (live.state !== "open" && document.visibilityState !== "hidden") void load();
    }, SLATE_REFRESH_MS);
    return () => {
      cancelled = true;
      unsubscribe();
      clearInterval(timer);
    };
  }, [leagueId, dates, key, withMarkets]);
  if (dates === null) return { slate: undefined, loading: false, error: false };
  return state.loadedFor !== key
    ? { slate: undefined, loading: true, error: false }
    : { slate: state.slate, loading: state.loading, error: state.error };
}

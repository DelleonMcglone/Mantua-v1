import { useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import { localDayWindow } from "../local-window.ts";
import type { TodayLeague } from "./today.ts";

/** The server caches the read for a minute. */
const REFRESH_MS = 2 * 60_000;

/**
 * The schedule leagues with a game on the reader's day
 * (`GET /api/sports/today`). Null until the first answer; a failed read
 * keeps what is on screen, and a first failure shows nothing.
 */
export function useToday(): TodayLeague[] | null {
  const [leagues, setLeagues] = useState<TodayLeague[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const from = localDayWindow().start.getTime();
        const res = await api.get<{ leagues: TodayLeague[] }>(
          `/api/sports/today?from=${String(from)}`,
        );
        if (!cancelled) setLeagues(res.leagues);
      } catch {
        // Keep what is shown.
      }
    };
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") void load();
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
  return leagues;
}

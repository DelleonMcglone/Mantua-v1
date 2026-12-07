import { useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import { scoresByEvent, type ScoresResponse } from "./mantua-score.ts";

const REFRESH_MS = 5 * 60_000;
const EMPTY: ReadonlyMap<string, number> = new Map();

/**
 * Beta iteration 5 — Mantua's home-win probability by game
 * (`GET /api/markets/scores`), for the markets page. Empty while the score
 * is off, loading or unreadable: a game then simply shows no score line.
 */
export function useMantuaScores(): ReadonlyMap<string, number> {
  const [scores, setScores] = useState<ReadonlyMap<string, number>>(EMPTY);
  useEffect(() => {
    let cancelled = false;
    const load = (): void => {
      api
        .get<ScoresResponse>("/api/markets/scores")
        .then((res) => {
          if (!cancelled) setScores(scoresByEvent(res));
        })
        .catch(() => {
          /* keep what is on screen */
        });
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
  return scores;
}

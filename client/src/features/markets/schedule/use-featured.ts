import { useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import { localDayWindow } from "../local-window.ts";
import type { FeaturedMatchup } from "./featured.ts";

/** The server caches the read for a minute. */
const REFRESH_MS = 2 * 60_000;

/**
 * The day's Featured Matchup (`GET /api/sports/featured`). `undefined`
 * until the first answer, null when there is no game to feature. A failed
 * read keeps what is on screen; a first failure shows nothing.
 */
export function useFeatured(): FeaturedMatchup | null | undefined {
  const [featured, setFeatured] = useState<FeaturedMatchup | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const from = localDayWindow().start.getTime();
        const res = await api.get<{ featured: FeaturedMatchup | null }>(
          `/api/sports/featured?from=${String(from)}`,
        );
        if (!cancelled) setFeatured(res.featured);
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
  return featured;
}

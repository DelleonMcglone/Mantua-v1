/**
 * Task 030 — fetching approved feeds. Every URL is checked against the
 * approved list before the request; the Sportradar key comes from the
 * environment only and goes in a header, never in a URL or a log. Each
 * feed is fetched at most once per run.
 */

import { assertApprovedUrl } from "./approved.ts";
import { espnInjuryRecords, espnNewsRecords } from "./records/espn.ts";
import { nflverseInjuryRecords } from "./records/nflverse.ts";
import { sportradarInjuryRecords, sportradarTransactionRecords } from "./records/sportradar.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import type { SourceRecord } from "./types.ts";

export const ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/";
export const NFLVERSE = "https://github.com/nflverse/nflverse-data/releases/download/";
const SPORTRADAR = "https://api.sportradar.com/nfl/official/";

export interface FetchEnv {
  sportradarKey: string | null;
  sportradarAccess: "trial" | "production";
  season: number;
}
type Get = (url: string, headers?: Record<string, string>) => Promise<string>;

/** @returns the body of an approved URL */
export const httpGet: Get = async (url, headers = {}) => {
  assertApprovedUrl(url);
  const res = await fetch(url, {
    headers: { accept: "application/json, text/csv", ...headers },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`${new URL(url).host}: HTTP ${String(res.status)}`);
  return res.text();
};

const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10).replaceAll("-", "/");

/**
 * @param env the Sportradar key and access level, and the season
 * @param games the canonical schedule (for nflverse report times)
 * @param now the run's clock
 * @param get the HTTP getter (injected in tests)
 * @returns a reader of approved feeds, caching each feed for the run
 */
export function feedReader(
  env: FetchEnv,
  games: readonly CanonicalGame[],
  now: number,
  get: Get = httpGet,
) {
  const cache = new Map<string, Promise<SourceRecord[]>>();
  const sr = (path: string) =>
    env.sportradarKey
      ? get(`${SPORTRADAR}${env.sportradarAccess}/v7/en/${path}`, {
          "x-api-key": env.sportradarKey,
        }).then((b) => JSON.parse(b) as unknown)
      : Promise.reject(new Error("SPORTRADAR_API_KEY is not set"));
  const load = async (sourceId: string, feed: string): Promise<SourceRecord[]> => {
    if (sourceId === "espn_site" && feed === "news")
      return espnNewsRecords(JSON.parse(await get(`${ESPN}news?limit=50`)) as unknown, now);
    if (sourceId === "espn_site" && feed === "injuries")
      return espnInjuryRecords(JSON.parse(await get(`${ESPN}injuries`)) as unknown, now);
    if (sourceId === "nflverse_injuries" && feed === "injury_reports")
      return nflverseInjuryRecords(
        await get(`${NFLVERSE}injuries/injuries_${String(env.season)}.csv`),
        games,
        now,
      );
    if (sourceId === "sportradar_nfl" && feed === "daily_transactions")
      return sportradarTransactionRecords(await sr(`league/${ymd(now)}/transactions.json`), now);
    if (sourceId === "sportradar_nfl" && feed === "weekly_injuries") {
      const s = (await sr("games/current_week/schedule.json")) as {
        year?: number;
        type?: string;
        week?: { sequence?: number };
      };
      if (!s.year || !s.type || !s.week?.sequence)
        throw new Error("Sportradar schedule names no season week");
      return sportradarInjuryRecords(
        await sr(`seasons/${String(s.year)}/${s.type}/${String(s.week.sequence)}/injuries.json`),
        now,
      );
    }
    return [];
  };
  return (sourceId: string, feed: string): Promise<SourceRecord[]> => {
    const k = `${sourceId}:${feed}`;
    const hit = cache.get(k) ?? load(sourceId, feed);
    cache.set(k, hit);
    return hit;
  };
}

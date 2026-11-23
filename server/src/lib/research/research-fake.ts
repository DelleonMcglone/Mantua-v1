/**
 * Task 030 — test helpers: the recorded fixtures (ESPN news and injuries
 * fetched 2026-11-23, nflverse week 11 slices, Sportradar payloads built
 * to the documented shape) and the schedule and crosswalk parsed from
 * them. Tests never call a live source.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCanonicalGames, type CanonicalGame } from "../odds/schedule.ts";
import { parseInjuries } from "../adjust/injuries.ts";
import type { ResearchReaders } from "./agent/executor.ts";
import { parseCrosswalk, type Crosswalk } from "./linking.ts";
import { espnInjuryRecords, espnNewsRecords } from "./records/espn.ts";
import { sportradarInjuryRecords } from "./records/sportradar.ts";

const dir = join(fileURLToPath(new URL(".", import.meta.url)), "fixtures");

/** @returns a fixture file's text */
export const fixtureText = (name: string): string => readFileSync(join(dir, name), "utf8");
/** @returns a fixture file parsed as JSON */
export const fixtureJson = (name: string): unknown => JSON.parse(fixtureText(name)) as unknown;

/** The 2026 week 11 and 12 games of the fixture teams. */
export const fixtureGames = (): CanonicalGame[] =>
  parseCanonicalGames(fixtureText("games.csv"), new Set([2026]));

/** The week 11 roster crosswalk of the fixture teams. */
export const fixtureCrosswalk = (): Crosswalk => parseCrosswalk(fixtureText("roster-weekly.csv"));

/** 2026-11-23T17:00Z, after the fixtures were recorded. */
export const NOW = Date.parse("2026-11-23T17:00:00Z");

/** Read-only readers over the fixtures, with ESPN news and injuries and Sportradar injuries. */
export function fakeReaders(extraNews: Record<string, unknown>[] = []): ResearchReaders {
  const games = fixtureGames();
  const news = fixtureJson("espn-news.json") as { articles: Record<string, unknown>[] };
  const rows = parseInjuries(fixtureText("injuries.csv"));
  return {
    records: (sourceId, feed) =>
      Promise.resolve(
        sourceId === "espn_site" && feed === "injuries"
          ? espnInjuryRecords(fixtureJson("espn-injuries.json"), NOW)
          : sourceId === "espn_site" && feed === "news"
            ? espnNewsRecords({ articles: [...news.articles, ...extraNews] }, NOW)
            : sourceId === "sportradar_nfl" && feed === "weekly_injuries"
              ? sportradarInjuryRecords(fixtureJson("sportradar-injuries.json"), NOW)
              : [],
      ),
    game: (id) => games.find((g) => g.gameId === id) ?? null,
    injuryInputs: (id) => {
      const g = games.find((x) => x.gameId === id);
      return g ? rows.filter((r) => r.season === g.season && r.week === g.week) : [];
    },
    market: () => ({ venue: "polymarket", series: [{ ms: NOW - 3_600_000, mid: 0.42 }] }),
    findings: () => [],
  };
}

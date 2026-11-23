/**
 * Task 031 — the event monitor replayed over past weeks, read-only: the
 * official injury report (nflverse, at its filing or report time) and,
 * with `market=db`, the recorded Task 001 consensus as the market stream
 * (a read-only database connection). Scores recall on quarterbacks ruled
 * out, the false alert rate and latency. Writes `events-replay.json`.
 *
 *   npm run events:replay -w @mantua/server -- season=2025 from=2025-11-01 to=2025-12-29 market=none
 *
 * In production it runs through `.github/workflows/events-replay.yml`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseInjuries } from "../lib/adjust/injuries.ts";
import { errorText } from "../lib/error-text.ts";
import type { ContractFeed } from "../lib/events/detect-market.ts";
import { replay, type KnownEvent } from "../lib/events/replay.ts";
import { scoreReplay } from "../lib/events/replay-score.ts";
import { monitorSettingsAt } from "../lib/events/settings.ts";
import { officialObservations } from "../lib/events/status-read.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import { httpGet, NFLVERSE } from "../lib/research/fetch.ts";
import { parseCrosswalk } from "../lib/research/linking.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function consensusFeeds(
  gameIds: string[],
  homes: Map<string, string>,
): Promise<ContractFeed[]> {
  const { db } = await import("../db/client.ts");
  const { consensusProbabilities } = await import("../db/schema/odds-snapshots.ts");
  const { inArray } = await import("drizzle-orm");
  const rows = await db
    .select()
    .from(consensusProbabilities)
    .where(inArray(consensusProbabilities.canonicalGameId, gameIds));
  return gameIds.map((g) => ({
    contractId: `consensus:${g}`,
    venue: "consensus",
    gameId: g,
    teamKey: homes.get(g) ?? "",
    home: true,
    books: rows
      .filter((r) => r.canonicalGameId === g)
      .map((r) => ({
        ms: r.asOf.getTime(),
        bid: Number(r.homeProb),
        ask: Number(r.homeProb),
        bidSize: null,
        askSize: null,
      })),
    trades: [],
  }));
}

async function main(): Promise<void> {
  const season = Number(arg("season", "2025"));
  const from = Date.parse(arg("from", `${String(season)}-11-01`));
  const to = Date.parse(arg("to", `${String(season)}-12-29`));
  const games = parseCanonicalGames(
    await httpGet(`${NFLVERSE}schedules/games.csv`),
    new Set([season]),
  );
  const cw = parseCrosswalk(
    await httpGet(`${NFLVERSE}weekly_rosters/roster_weekly_${String(season)}.csv`),
  );
  const rows = parseInjuries(await httpGet(`${NFLVERSE}injuries/injuries_${String(season)}.csv`));
  const inRange = games.filter((g) => g.kickoffMs > from && g.kickoffMs <= to + 7 * 86_400_000);
  const observations = officialObservations(rows, inRange, cw, from - 1, to);
  const known: KnownEvent[] = observations
    .filter((o) => o.position === "QB" && o.statusClass === "out")
    .map((o) => ({
      gameId: o.gameId,
      playerId: o.playerId,
      publishedMs: o.publishedMs,
      kickoffMs: inRange.find((g) => g.gameId === o.gameId)?.kickoffMs ?? 0,
      label: `${o.playerName} (${o.teamKey.replace("nfl:", "")}) out, ${o.gameId}`,
    }));
  const feeds =
    arg("market", "none") === "db"
      ? await consensusFeeds(
          inRange.map((g) => g.gameId),
          new Map(inRange.map((g) => [g.gameId, g.homeTeamKey])),
        )
      : [];
  const s = monitorSettingsAt(to).settings;
  const kickoffs = new Map(inRange.map((g) => [g.gameId, g.kickoffMs]));
  const positions = new Map([...cw.byGsis].map(([id, p]) => [id, p.position]));
  const versions = replay(from, to, observations, feeds, kickoffs, positions, s);
  const score = scoreReplay(versions, known, feeds, s);
  const out = arg("out", "../events-replay");
  mkdirSync(out, { recursive: true });
  const report = {
    season,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    market: feeds.length ? "consensus (Task 001)" : "none",
    games: inRange.length,
    observations: observations.length,
    ...score,
  };
  writeFileSync(join(out, "events-replay.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, missed: report.missed.slice(0, 10) }, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });

/**
 * Task 030 — the research evaluation, read-only: faithfulness re-checked
 * on every stored finding and summary, the 30-finding hand-check sheet
 * (claim, excerpts, links, the linked players and games, with blank
 * columns for the checker), and timeliness of quarterback "out" events
 * against the official report's release time. Writes
 * `research-eval.md` and `.json`.
 *
 *   npm run research:eval -w @mantua/server -- out=../research-eval season=2026
 *
 * In production it runs through `.github/workflows/research-eval.yml` on
 * a read-only connection.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { parseInjuries, rowAsOf } from "../lib/adjust/injuries.ts";
import { errorText } from "../lib/error-text.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import {
  faithfulness,
  handCheckSample,
  timeliness,
  type KnownEvent,
} from "../lib/research/eval.ts";
import { httpGet, NFLVERSE } from "../lib/research/fetch.ts";
import { parseCrosswalk } from "../lib/research/linking.ts";
import { renderEval } from "../lib/research/render-eval.ts";
import { allSummaries, allVersions, type Stored } from "../lib/research/store-read.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function main(): Promise<void> {
  const season = Number(arg("season", "2026"));
  const versions = await allVersions(db);
  const latest = new Map<string, Stored>();
  for (const v of versions) latest.set(v.key, v);
  const current = [...latest.values()];
  const faith = faithfulness(current, await allSummaries(db));
  const games = parseCanonicalGames(
    await httpGet(`${NFLVERSE}schedules/games.csv`),
    new Set([season]),
  );
  const cw = parseCrosswalk(
    await httpGet(`${NFLVERSE}weekly_rosters/roster_weekly_${String(season)}.csv`),
  );
  const rows = parseInjuries(await httpGet(`${NFLVERSE}injuries/injuries_${String(season)}.csv`));
  const firstRun =
    versions.map((v) => v.recordedMs).sort((a, b) => a - b)[0] ?? Number.MAX_SAFE_INTEGER;
  const events: KnownEvent[] = rows
    .filter((r) => r.position === "QB" && r.status === "Out")
    .flatMap((r) => {
      const g = games.find(
        (x) =>
          x.season === r.season &&
          x.week === r.week &&
          [x.homeTeamKey, x.awayTeamKey].includes(`nfl:${r.team}`),
      );
      if (!g || g.kickoffMs < firstRun) return [];
      const name = cw.byGsis.get(r.playerId)?.name ?? r.playerId;
      return [
        {
          gameId: g.gameId,
          playerId: r.playerId,
          officialMs: rowAsOf(r, g.kickoffMs),
          label: `${name} (${r.team}) out, week ${String(r.week)}`,
        },
      ];
    });
  const time = timeliness(events, versions);
  const sample = handCheckSample(current);
  const out = arg("out", "../research-eval");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "research-eval.json"), JSON.stringify({ faith, time, sample }, null, 2));
  writeFileSync(
    join(out, "research-eval.md"),
    renderEval(faith, time, sample, cw, versions.length).join("\n"),
  );
  console.log(
    `findings ${String(faith.findings.passed)}/${String(faith.findings.n)} faithful; ${String(faith.sentences.failed)} summary sentences failed; ${String(time.surfaced)}/${String(events.length)} events surfaced`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });

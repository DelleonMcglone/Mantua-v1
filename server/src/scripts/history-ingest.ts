/**
 * Historical ingestion: SportsDataverse team box scores into
 * `team_game_stats` (multisport data strategy, P0; migration 0077).
 *
 *   npm run history:ingest -w @mantua/server -- --league nba --seasons 2024,2025 --dry-run
 *   npm run history:ingest -w @mantua/server -- --league ncaam --seasons 2025
 *   npm run history:ingest -w @mantua/server -- --league nba --seasons 2025 --file ./team_box_2025.csv --dry-run
 *
 * Leagues: nba, ncaam, wnba, ncaaw, nhl, mlb (Retrosheet), ncaaf, and soccer from
 * openfootball: epl, laliga, bundesliga, seriea, ligue1, ligamx, ucl, uel, mls; nfl
 * (nflverse team stats joined to its schedule). Storing needs the data-source
 * registry to allow `ingest_store` for the league's source; a dry run needs
 * only a read licence that does not forbid commercial use (assertProfile),
 * or nothing is fetched. `--dry-run` fetches, parses and checks
 * completeness, prints the report and writes nothing
 * (no database needed). Without it, new rows are inserted, stored rows are
 * never changed, and every season leaves a `data_ingestion_logs` row.
 * A season with blocking faults (duplicates, disagreeing rows, over 1%
 * rejected) is logged and not stored.
 */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";

import { assertProfile, assertUse } from "../lib/data-sources/registry.ts";
import {
  downloadAsset,
  downloadUrl,
  findAsset,
  type FetchedFile,
} from "../lib/historical/fetch.ts";
import {
  TEAM_BOX_DATASETS,
  blockingFaults,
  checkCompleteness,
  parseDatasetCsv,
  planInsert,
} from "../lib/historical/team-box.ts";
import { createHash } from "node:crypto";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string): boolean => process.argv.includes(`--${name}`);

async function main(): Promise<void> {
  const league = arg("league");
  if (!(league !== undefined && league in TEAM_BOX_DATASETS)) {
    throw new Error(`--league must be one of ${Object.keys(TEAM_BOX_DATASETS).join(", ")}`);
  }
  const seasons = (arg("seasons") ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 1871 && n <= 2100);
  if (seasons.length === 0)
    throw new Error(
      "--seasons needs one or more seasons (ending years; MLB calendar years), e.g. 2024,2025",
    );
  const file = arg("file");
  if (file && seasons.length !== 1) throw new Error("--file takes exactly one season");
  const dryRun = flag("dry-run");
  const dataset = TEAM_BOX_DATASETS[league as keyof typeof TEAM_BOX_DATASETS];
  // A dry run stores nothing: it needs the licence read, not approval to store.
  const source = dryRun
    ? assertProfile(dataset.sourceId)
    : assertUse(dataset.sourceId, "ingest_store");
  console.log(`${source.name} (${source.licence}). ${source.attribution ?? ""}`);

  const store = dryRun ? null : await import("../lib/historical/store.ts");
  let failures = 0;
  const scheduleCache = new Map<string, FetchedFile>();
  for (const season of seasons) {
    const name = dataset.fileName(season);
    const startedAt = new Date();
    let fetched: FetchedFile | null = null;
    const base = {
      sourceId: dataset.sourceId,
      dataset: dataset.releaseTag,
      leagueSlug: dataset.leagueSlug,
      season,
      fileName: name,
      fileUrl:
        dataset.fileUrl?.(season) ??
        `https://github.com/${dataset.repo ?? "sportsdataverse/sportsdataverse-data"}/releases/download/${dataset.releaseTag}/${name}`,
      startedAt,
    };
    try {
      if (file) {
        if (!dryRun)
          throw new Error(
            "--file is for --dry-run only; stored rows come from the published release",
          );
        const buf = await readFile(file);
        fetched = {
          asset: { name: basename(file), size: buf.length, updatedAt: new Date(0), url: file },
          text: buf.toString("utf8"),
          sha256: createHash("sha256").update(buf).digest("hex"),
          bytes: buf.length,
        };
      } else if (dataset.fileUrl) {
        fetched = await downloadUrl(dataset.fileUrl(season), name);
      } else {
        const asset = await findAsset(dataset.releaseTag, name, fetch, dataset.repo);
        if (!asset) throw new Error(`${name} is not in release ${dataset.releaseTag}`);
        fetched = await downloadAsset(asset);
      }
      let scheduleText: string | undefined;
      if (dataset.scheduleFile) {
        if (file) throw new Error("--file does not take a league that joins a schedule file");
        const sname = dataset.scheduleFile.fileName(season);
        const sasset = await findAsset(
          dataset.scheduleFile.releaseTag,
          sname,
          fetch,
          dataset.scheduleFile.repo,
        );
        if (!sasset)
          throw new Error(`${sname} is not in release ${dataset.scheduleFile.releaseTag}`);
        // One schedule file can serve every season (nflverse games.csv).
        const sfile = scheduleCache.get(sasset.url) ?? (await downloadAsset(sasset));
        scheduleCache.set(sasset.url, sfile);
        scheduleText = sfile.text;
        // The pair is one input: hash both, available once both existed.
        fetched = {
          ...fetched,
          asset: {
            ...fetched.asset,
            updatedAt: new Date(
              Math.max(fetched.asset.updatedAt.getTime(), sfile.asset.updatedAt.getTime()),
            ),
          },
          sha256: createHash("sha256").update(fetched.sha256).update(sfile.sha256).digest("hex"),
          bytes: fetched.bytes + sfile.bytes,
        };
      }
      const parsed = parseDatasetCsv(dataset, fetched.text, season, scheduleText);
      const completeness = checkCompleteness(
        parsed.rows,
        parsed.rejected.length,
        dataset,
        season,
        new Date(),
        dataset.format.startsWith("openfootball") ? (parsed.skipped ?? 0) : 0,
      );
      const faults = blockingFaults(completeness, parsed.rowsRead);
      const stored = store
        ? await store.storedHashes(dataset.sourceId, season)
        : new Map<string, string>();
      const plan = planInsert(parsed.rows, stored);
      const status = faults.length > 0 ? "failed" : completeness.status;
      console.log(
        `${league} ${String(season)}: ${String(parsed.rowsRead)} rows read, ${String(parsed.rows.length)} valid, ${String(parsed.rejected.length)} rejected; ${String(completeness.games)} games (${String(completeness.pairedGames)} paired); ${String(plan.insert.length)} new, ${String(plan.unchanged)} unchanged, ${String(plan.revised.length)} revised; ${status}`,
      );
      for (const f of completeness.findings) console.log(`   - ${f}`);
      if (parsed.skipped)
        console.log(`   skipped ${String(parsed.skipped)} (unplayed, cancelled or postponed)`);
      const range = completeness.regularGamesPerTeam;
      if (range && dataset.regularSeasonGames(season) === null && !dataset.doubleRoundRobin) {
        console.log(
          `   regular-season games per team ${String(range.min)} to ${String(range.max)} (${String(range.teams)} teams; no fixed count checked)`,
        );
      }
      for (const r of parsed.rejected.slice(0, 5))
        console.log(`   rejected line ${String(r.line)}: ${r.reason}`);
      if (faults.length > 0) {
        failures += 1;
        console.log(`   not stored: ${faults.join("; ")}`);
      }
      if (!store) continue;
      const log = {
        ...base,
        fileSha256: fetched.sha256,
        fileBytes: fetched.bytes,
        filePublishedAt: fetched.asset.updatedAt,
        rowsRead: parsed.rowsRead,
        rowsValid: parsed.rows.length,
        rowsRejected: parsed.rejected.length,
        rowsUnchanged: plan.unchanged,
        rowsRevised: plan.revised.length,
        status,
        completeness,
      };
      if (faults.length > 0) {
        await store.writeLog({ ...log, rowsInserted: 0, error: faults.join("; ").slice(0, 512) });
        continue;
      }
      const { inserted, revisionsStored } = await store.recordSeason(
        log,
        fetched.asset.updatedAt,
        plan.insert,
        plan.revised,
      );
      console.log(`   stored ${String(inserted)} rows, ${String(revisionsStored)} corrections`);
    } catch (err) {
      failures += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.log(`${league} ${String(season)}: FAILED ${message}`);
      if (store) {
        await store.writeLog({
          ...base,
          fileSha256: fetched?.sha256 ?? null,
          fileBytes: fetched?.bytes ?? null,
          filePublishedAt: fetched?.asset.updatedAt ?? null,
          status: "failed",
          error: message.slice(0, 512),
        });
      }
    }
  }
  process.exitCode = failures > 0 ? 1 : 0;
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

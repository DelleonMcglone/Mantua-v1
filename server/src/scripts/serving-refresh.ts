/**
 * Refreshes the stored current forecast of the slot's production model,
 * when that model is one the batch job computes (lifecycle/serving-forecast.ts:
 * today `v_adjustments`), or of the Mantua score model while the owner's
 * switch is on (`MANTUA_SCORE=1`, lifecycle/score-model.ts). Runs after the
 * hourly recorder.
 *
 *   npm run serving:refresh -w @mantua/server -- [data=<nflverse cache dir>] [season=<year>] [force=1]
 *   npm run serving:refresh -w @mantua/server -- dry=1 model=v_adjustments [data=…]     (preview, writes nothing)
 *
 * Does nothing, in seconds, unless the lifecycle log names a store-served
 * model as the slot's production model (or the score switch is on and the
 * log has the score model in shadow or production), an unplayed game kicks off within
 * eight days and a stored forecast is missing or out of date
 * (`refreshReason`). The model is built by the same frozen code that
 * records its scored forecasts, and the write is refused when that code's
 * version is not the registered one. `dry=1 model=<name>` previews a model
 * that is not production: it prints what would be written beside the
 * forecasts already recorded for the same games, and writes nothing.
 */

import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/client.ts";
import { liveModelForecasts } from "../db/schema/live-calibration.ts";
import type { LiveDecision } from "../lib/calibration/live.ts";
import { errorText } from "../lib/error-text.ts";
import { replay } from "../lib/lifecycle/events.ts";
import { scoreModelOf } from "../lib/lifecycle/score-model.ts";
import {
  modeAt,
  planServing,
  refreshReason,
  STORE_SERVED,
  upcoming,
} from "../lib/lifecycle/serving-forecast.ts";
import { listServingForecasts, writeServingForecasts } from "../lib/lifecycle/serving-store.ts";
import { SLOT } from "../lib/lifecycle/slot-read.ts";
import { readEvents } from "../lib/lifecycle/store.ts";
import { buildModelSeries, FIRST } from "../lib/models/model-series.ts";
import { REGISTRY } from "../lib/models/registry.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import { familyHash, frozenVersion } from "../lib/vault/freeze.ts";
import { clearSeason, freshSchedule, seasonOf } from "./calibration-live-shared.ts";
import { dirSnapshot } from "./input-snapshot.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";

const SRC = resolve(import.meta.dirname, "..");
/** Season files downloaded this recently (by the recorder, in the same job) are not downloaded again. */
const FRESH_MS = 30 * 60_000;

/** The frozen version this checkout's code records and serves a model under (as calibration-record-live.ts). */
const versionOf = (name: string): string =>
  frozenVersion(
    REGISTRY.find((e) => e.name === name)?.version ??
      (name === "v_adjustments" ? "task-004" : "task-004-elo"),
    familyHash("task-004-005", SRC),
  );

function recentlyLoaded(dir: string, season: number): boolean {
  const p = join(dir, `stats_player_week_${String(season)}.csv`);
  return existsSync(p) && Date.now() - statSync(p).mtimeMs < FRESH_MS;
}

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const season = Number(arg("season", String(seasonOf(new Date()))));
  const dry = arg("dry", "0") === "1";
  const preview = arg("model", "");
  if (preview && !dry)
    throw new Error(
      "model= is only allowed with dry=1: only the slot's production model is written",
    );
  const log = replay(await readEvents(db, SLOT));
  const production = log.slots.get(SLOT)?.production ?? null;
  // The model this run writes for, with the version the log registers it
  // under: the slot's production model when the job computes it, else the
  // Mantua score model while the owner's switch is on.
  const registered =
    production && STORE_SERVED.has(production.model)
      ? production
      : process.env["MANTUA_SCORE"] === "1"
        ? scoreModelOf(log)
        : null;
  const name = preview || (registered?.model ?? "");
  if (!name) {
    console.log(
      `nothing to do: the slot's production model (${production?.model ?? "none"}) is not computed by this job and the Mantua score is off or not registered`,
    );
    return;
  }
  if (!STORE_SERVED.has(name)) throw new Error(`${name} is not a store-served model`);
  const ref = { model: name, version: versionOf(name) };
  if (!preview && registered && registered.version !== ref.version)
    throw new Error(
      `refusing to write: this code builds ${name}@${ref.version}, the registered version is ${registered.version}`,
    );

  const nowMs = Date.now();
  const schedule = parseCanonicalGames(await freshSchedule(dir), new Set([season]));
  const games = upcoming(
    schedule.filter((g) => g.homeScore === null),
    nowMs,
  );
  if (games.length === 0) {
    console.log(`nothing to do: no unplayed ${String(season)} game kicks off within eight days`);
    return;
  }
  const why =
    arg("force", "0") === "1" || preview
      ? "asked for"
      : refreshReason(games, await listServingForecasts(db, ref), nowMs);
  if (why === null) {
    console.log(
      `current: ${String(games.length)} upcoming games, every stored forecast is up to date`,
    );
    return;
  }
  console.log(`refreshing ${ref.model}@${ref.version}: ${why}`);

  if (!recentlyLoaded(dir, season)) clearSeason(dir, season);
  const { ctx, linesBySeason, teamStats, closing } = await loadModelData(dir, season);
  const predictions = new Map<LiveDecision, ReadonlyMap<string, number>>();
  for (const mode of new Set(games.map((g) => modeAt(g.kickoffMs, nowMs)))) {
    const built = await buildModelSeries(
      ctx,
      { eff: { linesBySeason, kickoffOf: ctx.kickoffOf }, teamStats, closing },
      mode,
      [season],
    );
    predictions.set(mode, built.series.find((s) => s.name === name)?.predictions ?? new Map());
  }
  const plan = planServing(ref, games, predictions, Date.now());
  for (const s of plan.skipped) console.log(`skipped ${s.gameId}: ${s.reason}`);

  if (dry) {
    const recorded = plan.rows.length
      ? await db
          .select({
            gameId: liveModelForecasts.gameId,
            decision: liveModelForecasts.decision,
            pHomeWin: liveModelForecasts.pHomeWin,
          })
          .from(liveModelForecasts)
          .where(
            and(
              eq(liveModelForecasts.model, ref.model),
              eq(liveModelForecasts.modelVersion, ref.version),
              inArray(
                liveModelForecasts.gameId,
                plan.rows.map((r) => r.gameId),
              ),
            ),
          )
      : [];
    for (const r of plan.rows) {
      const same = recorded.filter((x) => x.gameId === r.gameId);
      const beside = same.length
        ? same
            .map(
              (x) =>
                `recorded ${x.decision} ${x.pHomeWin.toFixed(4)} (${(r.pHomeWin - x.pHomeWin >= 0 ? "+" : "") + (r.pHomeWin - x.pHomeWin).toFixed(4)})`,
            )
            .join(", ")
        : "nothing recorded yet";
      console.log(
        `${r.gameId} event ${r.providerEventId} ${r.decision} home ${r.pHomeWin.toFixed(4)}; ${beside}`,
      );
    }
    console.log(`dry run: ${String(plan.rows.length)} forecasts, nothing written`);
    return;
  }
  const snapshot = dirSnapshot(dir);
  const res = await writeServingForecasts(
    db,
    plan.rows.map((r) => ({
      ...r,
      inputs: {
        gitSha: process.env.GITHUB_SHA ?? null,
        runId: process.env.GITHUB_RUN_ID ?? null,
        snapshotId: snapshot,
        trainSeasons: [FIRST, season - 1],
        reason: why,
      },
    })),
  );
  console.log(
    `wrote ${String(res.written)} forecasts; ${String(res.refused)} refused by the database (kickoff passed)`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e, { stack: true }));
    process.exit(1);
  });

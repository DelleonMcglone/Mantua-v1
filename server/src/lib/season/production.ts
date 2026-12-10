/**
 * Task 115 — the production bindings of the season read: the drizzle
 * client behind `cachedSeasonRows`, and the tool's dependencies. Imported
 * by the chat surfaces only; tests use fakes.
 */
import { db } from "../../db/client.ts";
import { makeSportsToolsDb } from "../sports/agent-sports-tools.ts";
import type { SeasonRows } from "./season-analysis.ts";
import { cachedSeasonRows } from "./season-read.ts";
import type { SeasonToolDeps } from "./season-tool.ts";

/** A season's stored rows, reused for ten minutes per instance. */
export const productionSeasonRows: (season: number) => Promise<SeasonRows> = cachedSeasonRows(db);

/** What `mantua_season_analysis` reads in production. */
export const productionSeasonToolDeps = (): SeasonToolDeps => ({
  catalog: makeSportsToolsDb(db),
  rows: productionSeasonRows,
});

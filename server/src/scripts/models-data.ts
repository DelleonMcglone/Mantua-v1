/**
 * Task 005 — the inputs of the independent models on top of Task 004's:
 * nflverse play-by-play (team-game efficiency lines, canonical team codes)
 * and weekly team stats for 2015–2025, cached in the data directory and
 * fetched into it when missing, plus the closing-line market proxy from
 * the cached schedule. Free and public; no key.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { AdjustContext } from "../lib/adjust/context.ts";
import { teamCode } from "../lib/adjust/teams.ts";
import { parsePbp, type TeamGameLine } from "../lib/forecast/team-strength/pbp.ts";
import { closingMarket } from "../lib/models/closing-market.ts";
import { parseTeamStats, type TeamStatGame } from "../lib/models/team-stats.ts";
import { loadAdjustData, type LoadOptions } from "./adjust-data.ts";
import { requireSeasons } from "../lib/vault/seasons.ts";

const BASE = "https://github.com/nflverse/nflverse-data/releases/download";

async function file(dir: string, name: string, url: string): Promise<Buffer> {
  const path = join(dir, name);
  if (existsSync(path)) return readFileSync(path);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${name}: HTTP ${String(res.status)}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(path, buf);
  return buf;
}

export interface ModelData {
  ctx: AdjustContext;
  linesBySeason: Map<number, TeamGameLine[]>;
  teamStats: TeamStatGame[];
  closing: Map<string, number>;
}

export interface ModelLoadOptions extends LoadOptions {
  /** First season of games (default 2010). */
  first?: number;
  /** First season of play-by-play and weekly team stats (default 2015). */
  pbpFrom?: number;
}

/**
 * @param last the newest season to load (default 2025; the live recorder passes the current one)
 * @param opts the vault evaluation passes 1999–2009 with vault access; everything else uses the defaults
 */
export async function loadModelData(
  dir: string,
  last = 2025,
  opts: ModelLoadOptions = {},
): Promise<ModelData> {
  const first = opts.first ?? 2010;
  const pbpFrom = opts.pbpFrom ?? 2015;
  requireSeasons(
    Array.from(
      { length: last - Math.min(first, pbpFrom) + 1 },
      (_, i) => Math.min(first, pbpFrom) + i,
    ),
    opts.access,
  );
  const { ctx } = await loadAdjustData(
    dir,
    Array.from({ length: last - first + 1 }, (_, i) => first + i),
    last,
    opts,
  );
  const linesBySeason = new Map<number, TeamGameLine[]>();
  const teamStats: TeamStatGame[] = [];
  for (let y = pbpFrom; y <= last; y += 1) {
    const gz = await file(
      dir,
      `play_by_play_${String(y)}.csv.gz`,
      `${BASE}/pbp/play_by_play_${String(y)}.csv.gz`,
    );
    const lines = parsePbp(gunzipSync(gz).toString("utf8"));
    linesBySeason.set(
      y,
      lines.map((l) => ({ ...l, team: teamCode(l.team), opponent: teamCode(l.opponent) })),
    );
    const stats = await file(
      dir,
      `stats_team_week_${String(y)}.csv`,
      `${BASE}/stats_team/stats_team_week_${String(y)}.csv`,
    );
    parseTeamStats(stats.toString("utf8"), teamStats);
  }
  return {
    ctx,
    linesBySeason,
    teamStats,
    closing: closingMarket(readFileSync(join(dir, "games.csv"), "utf8"), opts.access),
  };
}

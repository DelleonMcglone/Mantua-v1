/**
 * Task 004 — the nflverse files the adjustments read, from a local cache
 * directory, fetched into it when missing: the schedule (games.csv),
 * injury reports 2015–2025, weekly player stats 2013–2025, snap counts
 * 2015–2025 and the player id crosswalk. Free and public; no key.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fromCanonical, type BenchGame } from "../lib/benchmark/forecaster.ts";
import { buildContext, type AdjustContext } from "../lib/adjust/context.ts";
import { parseInjuries, type InjuryRow } from "../lib/adjust/injuries.ts";
import { parseQbGames, type QbGame } from "../lib/adjust/qb-value.ts";
import { parseGameExtras } from "../lib/adjust/schedule-extras.ts";
import { parseCrosswalk, parseSnaps, type SnapIndex } from "../lib/adjust/snaps.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import { requireSeasons, type VaultAccess } from "../lib/vault/seasons.ts";

const BASE = "https://github.com/nflverse/nflverse-data/releases/download";
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

async function load(dir: string, name: string, url: string): Promise<string> {
  const path = join(dir, name);
  if (existsSync(path)) return readFileSync(path, "utf8");
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${name}: HTTP ${String(res.status)}`);
  const text = await res.text();
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, text);
  return text;
}

export interface Loaded {
  ctx: AdjustContext;
  coverage: {
    season: number;
    injuryRows: number;
    timestamped: number;
    qbGames: number;
    snapPlayers: number;
  }[];
}

/** Which per-season files to read (defaults: the 2010–2025 development data). */
export interface LoadOptions {
  /** First season of weekly player stats (QB history). */
  statsFrom?: number;
  /** First season of injury reports and snap counts (both from 2015 by default). */
  injuriesFrom?: number;
  /** First season of snap counts, when it differs (snap counts start in 2012). */
  snapsFrom?: number;
  /** Vault access (Task 007); without it, vault seasons are refused before anything is read. */
  access?: VaultAccess;
}

/**
 * @param seasons the seasons whose games are loaded
 * @param last the newest season to load (Task 006's live recorder passes the current one)
 */
export async function loadAdjustData(
  dir: string,
  seasons = range(2010, 2025),
  last = 2025,
  opts: LoadOptions = {},
): Promise<Loaded> {
  const statsFrom = opts.statsFrom ?? 2013;
  const injuriesFrom = opts.injuriesFrom ?? 2015;
  const snapsFrom = opts.snapsFrom ?? injuriesFrom;
  requireSeasons([...seasons, ...range(statsFrom, last)], opts.access);
  const gamesCsv = await load(dir, "games.csv", `${BASE}/schedules/games.csv`);
  const games: BenchGame[] = parseCanonicalGames(gamesCsv, new Set(seasons), opts.access).map(
    fromCanonical,
  );
  const extras = parseGameExtras(gamesCsv, opts.access);
  const injuries: InjuryRow[] = [];
  const qb = new Map<string, QbGame[]>();
  const crosswalk = parseCrosswalk(await load(dir, "players.csv", `${BASE}/players/players.csv`));
  const snaps: SnapIndex = { byPlayer: new Map(), played: new Set() };
  const coverage: Loaded["coverage"] = [];
  for (const y of range(statsFrom, last)) {
    parseQbGames(
      await load(
        dir,
        `stats_player_week_${String(y)}.csv`,
        `${BASE}/stats_player/stats_player_week_${String(y)}.csv`,
      ),
      qb,
    );
    if (y < injuriesFrom) continue;
    const rows = parseInjuries(
      await load(dir, `injuries_${String(y)}.csv`, `${BASE}/injuries/injuries_${String(y)}.csv`),
    );
    injuries.push(...rows);
    if (y >= snapsFrom)
      parseSnaps(
        await load(
          dir,
          `snap_counts_${String(y)}.csv`,
          `${BASE}/snap_counts/snap_counts_${String(y)}.csv`,
        ),
        crosswalk,
        snaps,
      );
    coverage.push({
      season: y,
      injuryRows: rows.length,
      timestamped: rows.filter((r) => r.filedMs !== null).length,
      qbGames: [...qb.values()].flat().filter((g) => g.season === y).length,
      snapPlayers: [...snaps.byPlayer.values()].filter((gs) => gs.some((g) => g.season === y))
        .length,
    });
  }
  return { ctx: buildContext(games, extras, injuries, qb, snaps), coverage };
}

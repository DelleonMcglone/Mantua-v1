/**
 * Task 030 — a new finding version made complete before it is stored:
 * the "already in Mantua" check against Task 004's injury input, the
 * "already priced" check against the game's market, and the importance
 * the decision rules use. All as of the run's as_of.
 */

import type { InjuryRow } from "../adjust/injuries.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import type { ResearchReaders } from "./agent/executor.ts";
import { inMantua, priced } from "./checks.ts";
import type { Crosswalk } from "./linking.ts";
import { importanceOf } from "./rules.ts";
import type { Stored } from "./store-read.ts";
import type { Versioned } from "./versioning.ts";

interface Refs {
  readers: ResearchReaders;
  crosswalk: Crosswalk;
  games: readonly CanonicalGame[];
  injuryRows: readonly InjuryRow[];
}

/**
 * @param v a new version
 * @param refs readers and reference data
 * @param at the run's as_of
 * @param recordedMs when it is recorded
 */
export function finalize(v: Versioned, refs: Refs, at: number, recordedMs: number): Stored {
  const positions = v.entities.playerIds.map((id) => refs.crosswalk.byGsis.get(id)?.position ?? "");
  const gameId = v.entities.gameIds.at(0);
  const market = gameId ? refs.readers.market(gameId, at) : null;
  return {
    ...v,
    inMantua: inMantua(v, refs.injuryRows, refs.games, at),
    priced: priced(v.publishedMs, market?.series ?? [], market?.venue ?? null, at),
    importance: importanceOf(v, positions),
    recordedMs,
  };
}

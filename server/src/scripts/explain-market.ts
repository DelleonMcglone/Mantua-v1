/**
 * Task 009 — the decision-time market for 2025 from the Task 001 consensus
 * snapshots in the database the script is pointed at: per game, every
 * snapshot (for market moves), the consensus as of kickoff − 24 h and − 1 h,
 * and the closing consensus (last pre-kickoff snapshot, same source). The
 * database client loads only here; without it the caller gets null and the
 * reason. Reads only.
 */

import type { BenchGame } from "../lib/benchmark/forecaster.ts";
import { loadConsensus } from "../lib/benchmark/consensus-read.ts";
import type { ConsensusPoint } from "../lib/benchmark/market-forecaster.ts";
import { closingConsensus, consensusAsOf } from "../lib/odds/as-of.ts";
import { errorText } from "../lib/error-text.ts";

export interface Snapshots {
  points: Map<string, readonly ConsensusPoint[]>;
  at24: Map<string, number>;
  at1: Map<string, number>;
  close: Map<string, number>;
  note: string;
}

const H = 3_600_000;

export async function snapshots(
  games: readonly BenchGame[],
): Promise<Snapshots | { note: string }> {
  try {
    const { db } = await import("../db/client.ts");
    const { loader, data } = await loadConsensus(
      db,
      games.map((g) => g.gameId),
    );
    const s: Snapshots = {
      points: new Map(),
      at24: new Map(),
      at1: new Map(),
      close: new Map(),
      note: "",
    };
    for (const g of games) {
      const pts = await loader(g.gameId);
      if (!pts.length) continue;
      s.points.set(g.gameId, pts);
      const a = consensusAsOf(pts, g.kickoffMs - 24 * H);
      const b = consensusAsOf(pts, g.kickoffMs - H);
      const c = closingConsensus(pts);
      if (a) s.at24.set(g.gameId, a.homeProb);
      if (b) s.at1.set(g.gameId, b.homeProb);
      if (c) s.close.set(g.gameId, c.homeProb);
    }
    s.note = `Odds API consensus (median, proportional no-vig): ${String(s.points.size)} of ${String(games.length)} games, ${String(data.consensusRows)} snapshots`;
    return s;
  } catch (e) {
    return { note: `unavailable (${errorText(e).split("\n")[0]})` };
  }
}

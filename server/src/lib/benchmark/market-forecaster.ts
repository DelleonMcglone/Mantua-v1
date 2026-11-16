/**
 * Task 002 (D-153) — the market consensus as a forecaster.
 *
 * Three variants over the Task 001 consensus rows: `offset` (the consensus
 * available `hoursBefore` kickoff, or earlier when the caller asks earlier
 * — the matched-time benchmark), `closing` (the last pre-kickoff row,
 * flagged `closingLine` so the harness admits it only on request) and
 * `opening` (the first row). The loader is injected so the same class runs
 * over the database or over fixtures. Never guesses: no rows → null.
 */

import { closingConsensus, consensusAsOf, openingConsensus } from "../odds/as-of.ts";
import type { Forecast, Forecaster } from "./forecaster.ts";

export interface ConsensusPoint {
  asOfMs: number;
  kickoffMs: number;
  homeProb: number;
  bookCount: number;
}

export type MarketVariant =
  | { kind: "closing" }
  | { kind: "opening" }
  | { kind: "offset"; hoursBefore: number };

export type ConsensusLoader = (gameId: string) => Promise<readonly ConsensusPoint[]>;

export class MarketConsensusForecaster implements Forecaster {
  readonly source: string;
  readonly closingLine: boolean;
  /** Which consensus the rows are (aggregate and no-vig method), for the artifact. */
  readonly version: string;
  private readonly load: ConsensusLoader;
  private readonly variant: MarketVariant;

  constructor(
    load: ConsensusLoader,
    variant: MarketVariant,
    version = "task-001:median:proportional",
  ) {
    this.load = load;
    this.variant = variant;
    this.version = version;
    this.source = `market-consensus:${variant.kind === "offset" ? `offset-${String(variant.hoursBefore)}h` : variant.kind}`;
    this.closingLine = variant.kind === "closing";
  }

  async predict(gameId: string, asOf: number): Promise<Forecast | null> {
    const rows = await this.load(gameId);
    if (rows.length === 0) return null;
    const kickoffMs = rows[0]?.kickoffMs ?? 0;
    let row: ConsensusPoint | null;
    let at: number;
    if (this.variant.kind === "closing") {
      row = closingConsensus(rows);
      at = row?.asOfMs ?? asOf;
    } else if (this.variant.kind === "opening") {
      row = openingConsensus(rows);
      at = row?.asOfMs ?? asOf;
    } else {
      at = Math.min(asOf, kickoffMs - this.variant.hoursBefore * 3_600_000);
      row = consensusAsOf(rows, at);
    }
    if (!row) return null;
    return {
      pHomeWin: row.homeProb,
      asOf: at,
      source: this.source,
      metadata: { snapshotAt: row.asOfMs, kickoffMs, bookCount: row.bookCount },
    };
  }
}

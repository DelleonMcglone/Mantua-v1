/**
 * Task 001 (D-152) — the odds-provider interface the feed is written to.
 *
 * One shape for a snapshot of the board, whether it was taken in the past
 * (`historical`, at or before a requested time) or now (`live`). The first
 * implementation is The Odds API (`the-odds-api.ts`); SportsDataIO is the
 * documented alternative behind the same interface. Prices are American
 * integers as the provider posted them; probabilities are derived later.
 * NFL only in Stage 1.
 */

export interface OddsOutcome {
  /** The side as the provider names it (a team name, "Over", "Under"). */
  name: string;
  /** American price, integer. */
  price: number;
  /** Spread or total line when the market has one. */
  point?: number;
}

export interface OddsMarket {
  /** h2h | spreads | totals. */
  key: string;
  lastUpdateMs: number | null;
  outcomes: OddsOutcome[];
}

export interface OddsBookmaker {
  key: string;
  title: string;
  lastUpdateMs: number | null;
  markets: OddsMarket[];
}

export interface OddsEvent {
  providerEventId: string;
  commenceMs: number;
  homeTeamName: string;
  awayTeamName: string;
  bookmakers: OddsBookmaker[];
}

export interface OddsSnapshot {
  provider: string;
  mode: "historical" | "live";
  /** What was asked for (historical) or the fetch time (live), unix ms. */
  requestedAt: number;
  /** The provider's own snapshot time, unix ms — the feed's `as_of`. */
  snapshotAt: number;
  previousSnapshotAt: number | null;
  nextSnapshotAt: number | null;
  events: OddsEvent[];
  /** Nodes in the response that did not parse and were counted, not kept. */
  rejected: number;
  creditsRemaining: number | null;
  creditsUsed: number | null;
}

export interface HistoricalOddsProvider {
  readonly name: string;
  /** The board as it stood at or before `at`. */
  historicalSnapshot(at: Date): Promise<OddsSnapshot>;
  /** The board now. */
  currentOdds(): Promise<OddsSnapshot>;
}

/** The provider answered, but not with something usable. */
export class OddsProviderError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "OddsProviderError";
    this.status = status;
  }
}

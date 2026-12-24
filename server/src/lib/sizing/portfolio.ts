/**
 * Task 018 — `PortfolioState`: what sizing needs to know about the
 * portfolio at as_of. Sizing depends on this interface only. Until the
 * portfolio tasks exist it is implemented from paper capital and a plain
 * list of positions (`paperPortfolio`); those tasks replace the
 * implementation, not the sizing code. Exposure is dollars at risk: what
 * was paid for open positions, fees included. Nothing here places or
 * tracks an order.
 */

export interface Position {
  contractId: string;
  gameId: string;
  /** The team the position pays on (the outcome token's team). */
  teamKey: string;
  contracts: number;
  /** Dollars paid, fees included: the most the position can lose. */
  costUsd: number;
  openedAt: number;
}

export interface PortfolioState {
  /** Total capital the percentage limits are measured against. */
  capitalUsd(): number;
  /** Capital not committed to open positions or outstanding buy orders (never negative). */
  availableUsd(): number;
  positions(): readonly Position[];
  /** Dollars at risk in open positions matching the filter. */
  exposureUsd(filter?: (p: Position) => boolean): number;
  /** Dollars committed to positions opened at or after `sinceMs`. */
  committedSince(sinceMs: number): number;
}

/**
 * The paper implementation.
 * @param capitalUsd paper capital
 * @param positions open positions
 */
export function paperPortfolio(
  capitalUsd: number,
  positions: readonly Position[] = [],
): PortfolioState {
  const sum = (ps: readonly Position[]) => ps.reduce((a, p) => a + p.costUsd, 0);
  return {
    capitalUsd: () => capitalUsd,
    availableUsd: () => Math.max(capitalUsd - sum(positions), 0),
    positions: () => positions,
    exposureUsd: (filter) => sum(filter ? positions.filter(filter) : positions),
    committedSince: (sinceMs) => sum(positions.filter((p) => p.openedAt >= sinceMs)),
  };
}

/**
 * The portfolio with more positions added (slate sizing adds each sized
 * position before sizing the next).
 */
export const withPositions = (p: PortfolioState, extra: readonly Position[]): PortfolioState =>
  paperPortfolio(p.capitalUsd(), [...p.positions(), ...extra]);

/** A game, or one market of it, as the server names it beside a result. */
export interface NamedGame {
  providerEventId: string;
  marketId?: string;
  outcomeIndex?: number;
  homeTeam: string;
  awayTeam: string;
  league: string;
  /** ISO time. */
  startsAt: string;
}

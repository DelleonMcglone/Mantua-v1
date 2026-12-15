/**
 * What a moneyline market is called (D-183). Outcome 0 is the home side,
 * 1 the away side, and 2 the Draw of a soccer game. Every list that names
 * a market (positions, claims, the portfolio, metrics) reads it here, so
 * a Draw position is never shown under a team's name.
 */
export const DRAW_OUTCOME = 2;

/** The side a market's YES pays on: the team, or "Draw". */
export function outcomeName(outcomeIndex: number, homeTeam: string, awayTeam: string): string {
  if (outcomeIndex === DRAW_OUTCOME) return "Draw";
  return outcomeIndex === 0 ? homeTeam : awayTeam;
}

/** "Chiefs to beat Raiders"; for a Draw market, "Draw, Liverpool v Everton". */
export function marketLabel(outcomeIndex: number, homeTeam: string, awayTeam: string): string {
  if (outcomeIndex === DRAW_OUTCOME) return `Draw, ${homeTeam} v ${awayTeam}`;
  return outcomeIndex === 0 ? `${homeTeam} to beat ${awayTeam}` : `${awayTeam} to beat ${homeTeam}`;
}

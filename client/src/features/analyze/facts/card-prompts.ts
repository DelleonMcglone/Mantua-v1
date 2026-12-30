/**
 * The follow-up questions the result cards offer in the home chat. They are
 * the Sports Agent's, without its trades: this chat only reads. A game goes
 * into a question only as "the Bears game", for a team the reader named
 * themself: the question is text an AI model reads, and which teams meet is
 * a feed's. A question already asked in the thread is not offered. Pure.
 */
import {
  analyzePrompt,
  isResearchAssessment,
  predictionMarketsPrompt,
  researchFurtherPrompt,
  type MatchupBrief,
  type PredictionMarketResult,
  type ResearchDossier,
  type SlateResult,
} from "../../agent/slate-card-core.ts";
import { gameInOwnWords, type FollowUp } from "../../visualizations/follow-ups.ts";

const INJURIES = "Which injuries could materially change these forecasts?";

/** "the Bears game" when both sides are team names and the reader named the Bears, else null. */
export function askedGame(matchup: string, asked: readonly string[]): string | null {
  const sides = matchup.split(/ @ | at /);
  return sides.length === 2 ? gameInOwnWords(sides, asked) : null;
}

export function analyzePrompts(matchup: string, asked: readonly string[]): FollowUp[] {
  const game = askedGame(matchup, asked);
  return game === null ? [] : [{ label: "Analyze this matchup", text: analyzePrompt(game) }];
}

export function researchPrompts(matchup: string, asked: readonly string[]): FollowUp[] {
  const game = askedGame(matchup, asked);
  return game === null
    ? []
    : [{ label: "Research this further", text: researchFurtherPrompt(game) }];
}

/** Under one game's analysis. */
export function briefPrompts(
  matchup: string,
  brief: MatchupBrief,
  asked: readonly string[],
): FollowUp[] {
  const game = askedGame(matchup, asked);
  if (game === null) return [];
  return [
    ...(isResearchAssessment(brief.decision.assessment) ? researchPrompts(matchup, asked) : []),
    { label: "What would change this read?", text: `What would change the read on ${game}?` },
  ];
}

/** Under the slate: only the question of the server's own list that is not about trading. */
export const slatePrompts = (slate: SlateResult): FollowUp[] =>
  slate.followUps.includes(INJURIES) ? [{ label: INJURIES, text: INJURIES }] : [];

/** Under the Polymarket and Kalshi prices. */
export function pricePrompts(result: PredictionMarketResult, asked: readonly string[]): FollowUp[] {
  const first =
    result.games.find((g) => g.polymarket?.comparison === "pregame") ?? result.games.at(0);
  const game = first === undefined ? null : askedGame(first.matchup, asked);
  return [
    ...(result.league === "nfl"
      ? [
          {
            label: "Compare the slate with Mantua",
            text: "Analyze today's slate and compare it against Polymarket and Kalshi.",
          },
        ]
      : []),
    ...(game === null ? [] : [{ label: `Venues on ${game}`, text: predictionMarketsPrompt(game) }]),
  ];
}

/** Under the research on one game. */
export function dossierPrompts(dossier: ResearchDossier, asked: readonly string[]): FollowUp[] {
  const game = askedGame(dossier.matchup, asked);
  return game === null ? [] : [{ label: "Run the analysis again", text: analyzePrompt(game) }];
}

/** The prompts not asked in the thread yet. */
export const notAsked = (prompts: readonly FollowUp[], asked: readonly string[]): FollowUp[] =>
  prompts.filter((p) => !asked.includes(p.text));

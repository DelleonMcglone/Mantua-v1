/**
 * Task 120 — which charts a question is about (specification §7:
 * prompt-aware selection, deterministic).
 *
 * A fixed list of words and phrases per visualization kind, matched as
 * whole words in the reader's own question. The model has no part in it,
 * and nothing here reads a tool result. A question that names no subject
 * prefers nothing, and the turn is drawn exactly as before. Only the
 * first part of a long question is read. Pure.
 */
import type { VisualizationKind } from "./visualization-types.ts";

/** How much of a question is read. */
export const QUESTION_READ_CHARS = 500;

/** Kind → the words that ask for it. A phrase matches as consecutive whole words. */
const WORDS: Readonly<Record<VisualizationKind, readonly string[]>> = {
  matchup_probability: [
    "chance",
    "chances",
    "odds",
    "probability",
    "who wins",
    "who will win",
    "favorite",
    "favourite",
  ],
  team_comparison: [
    "stats",
    "record",
    "records",
    "head to head",
    "standings",
    "team comparison",
    "points per game",
  ],
  divergence: ["gap", "gaps", "divergence", "disagree", "disagrees", "mispriced"],
  venue_comparison: [
    "polymarket",
    "kalshi",
    "venue",
    "venues",
    "prediction markets",
    "cheapest",
    "fees",
  ],
  probability_history: [
    "moved",
    "movement",
    "trend",
    "over time",
    "line movement",
    "price history",
  ],
  live_game: [
    "the score",
    "live score",
    "live game",
    "quarter",
    "halftime",
    "right now",
    "in play",
    "play by play",
  ],
  ev_simulator: ["ev", "expected value", "expected return", "payout", "calculator", "break even"],
  portfolio_exposure: ["portfolio", "my positions", "exposure", "holdings", "my bets"],
  calibration: ["accurate", "accuracy", "calibrated", "calibration", "brier"],
};

/** Words that make "track record" Mantua's own. */
const OWN_RECORD = ["mantua", "your", "forecast", "forecasts"];
/** Team-record words other than "record" itself. */
const TEAM_WORDS = WORDS.team_comparison.filter((w) => w !== "record" && w !== "records");

/** Lower-case words of the question, padded so a phrase matches whole words. */
function normalized(question: string): string {
  const words = question
    .slice(0, QUESTION_READ_CHARS)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return ` ${words} `;
}

/**
 * @param question what the reader asked this turn
 * @returns the kinds the question asks for; empty when it names none
 */
export function preferredKinds(question: string | undefined): ReadonlySet<VisualizationKind> {
  const out = new Set<VisualizationKind>();
  if (!question) return out;
  const text = normalized(question);
  for (const kind of Object.keys(WORDS) as VisualizationKind[]) {
    if (WORDS[kind].some((w) => text.includes(` ${w} `))) out.add(kind);
  }
  // "Track record" is Mantua's forecast record when the question is about
  // Mantua or its forecasts; otherwise it is a team's record.
  if (text.includes(" track record ")) {
    const own = OWN_RECORD.some((w) => text.includes(` ${w} `));
    out.add(own ? "calibration" : "team_comparison");
    if (own && !TEAM_WORDS.some((w) => text.includes(` ${w} `))) out.delete("team_comparison");
  }
  return out;
}

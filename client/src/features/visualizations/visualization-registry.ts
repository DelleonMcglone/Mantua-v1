/**
 * Task 116 — which visualizations a turn shows, and beside which read.
 *
 * Deterministic: each successful step's result goes through its tool's
 * adapters; the `get_team_stats` results of exactly two teams of one
 * season become one comparison; a dataset read twice is drawn once (the
 * first read keeps it, so a chart never moves while text streams); and a
 * turn is capped, so an answer carries a few useful charts, not a dashboard. An adapter that
 * throws is a result that draws nothing. The model chooses none of this.
 *
 * Task 120 — the reader's own question may prefer some kinds
 * (prompt-intent.ts). A preferred chart is drawn first within its read,
 * the calculator opens when the question asks for it, and charts the
 * question did not ask for leave room in the turn for the ones it did.
 * Each choice depends only on the question and the reads so far, so a
 * chart still never moves when a later read lands.
 */
import { analysisAdapter } from "./adapter-analysis.ts";
import { calibrationAdapter } from "./adapter-calibration.ts";
import { gapsAdapter, slateAdapter } from "./adapter-divergence.ts";
import { evAdapter } from "./adapter-ev.ts";
import { marketHistoryAdapter, platformHistoryAdapter } from "./adapter-history.ts";
import { headToHeadAdapter, seasonAdapter, teamStatsLine } from "./adapter-teams.ts";
import { liveStateAdapter, playByPlayAdapter } from "./adapter-live.ts";
import { comparePlatformsAdapter } from "./adapter-platforms.ts";
import { paperPortfolioAdapter, portfolioAdapter } from "./adapter-portfolio.ts";
import { preferredKinds } from "./prompt-intent.ts";
import { predictionMarketsAdapter } from "./adapter-venues.ts";
import { recordComparison, type TeamLine } from "./team-metrics.ts";
import type { Adapter, StepLike, Visualization } from "./visualization-types.ts";

/** Most visualizations one turn shows. */
export const MAX_PER_TURN = 6;
/**
 * Most charts a turn shows that its question did not ask for, when it asked
 * for some: one place is held, since a later read cannot take a place back.
 */
export const MAX_OFF_TOPIC = MAX_PER_TURN - 1;
/** Most visualizations one tool result shows. */
export const MAX_PER_STEP = 4;

/** Tool name → the adapters that read its result, in display order. */
export const ADAPTERS: Readonly<Record<string, readonly Adapter[]>> = {
  mantua_analyze_market: [analysisAdapter, evAdapter],
  get_head_to_head: [headToHeadAdapter],
  mantua_season_analysis: [seasonAdapter],
  mantua_probability_gaps: [gapsAdapter],
  mantua_slate_intelligence: [slateAdapter],
  mantua_prediction_market_prices: [predictionMarketsAdapter],
  mantua_compare_platforms: [comparePlatformsAdapter, platformHistoryAdapter],
  get_market_history: [marketHistoryAdapter],
  // Task 118 — P1.
  get_live_game_state: [liveStateAdapter],
  get_play_by_play: [playByPlayAdapter],
  mantua_get_portfolio: [portfolioAdapter],
  mantua_get_paper_portfolio: [paperPortfolioAdapter],
  // Task 119 — P1, part 2.
  mantua_forecast_calibration: [calibrationAdapter],
};

const TEAM_STATS = "get_team_stats";

/** True when a tool's results can become a visualization. */
export const isVisualTool = (tool: string): boolean => tool in ADAPTERS || tool === TEAM_STATS;

function safely(adapter: Adapter, step: StepLike, steps: readonly StepLike[]): Visualization[] {
  try {
    return adapter(step.data, { steps });
  } catch {
    return [];
  }
}

/**
 * Two `get_team_stats` reads become one comparison only when the turn read
 * exactly two teams and every read was usable: with three or more, or with
 * a read that names no record, there is no saying which two are a matchup,
 * and arrival order is not one. Drawn beside the second read. This is the
 * one chart a later read can remove: a third team arriving withdraws the
 * pair, because a wrong matchup is worse than a missing chart.
 */
function teamStatsPair(done: readonly StepLike[]): { stepId: string; viz: Visualization } | null {
  const lines = new Map<string, { line: TeamLine; stepId: string }>();
  for (const step of done) {
    if (step.tool !== TEAM_STATS) continue;
    const line = teamStatsLine(step.data);
    if (!line) return null;
    if (!lines.has(line.name)) lines.set(line.name, { line, stepId: step.id });
  }
  const teams = [...lines.values()];
  if (teams.length !== 2) return null;
  const [first, second] = teams;
  const viz = recordComparison(first.line, second.line);
  return viz ? { stepId: second.stepId, viz } : null;
}

/**
 * @param steps a turn's tool steps, in arrival order
 * @param question what the reader asked this turn; omitted, nothing is preferred
 * @returns step id → the visualizations to draw beside that step
 */
export function visualizationsForSteps(
  steps: readonly StepLike[],
  question?: string,
): ReadonlyMap<string, Visualization[]> {
  const preferred = preferredKinds(question);
  const done = steps.filter((s) => s.status === "ok");
  const out = new Map<string, Visualization[]>();
  const seen = new Set<string>();
  const pair = teamStatsPair(done);
  let total = 0;
  let offTopic = 0;
  for (const [index, step] of done.entries()) {
    // An adapter sees only the reads that arrived up to its own, so a chart
    // never changes when a later read lands.
    const soFar = done.slice(0, index + 1);
    const found =
      step.tool === TEAM_STATS
        ? pair?.stepId === step.id
          ? [pair.viz]
          : []
        : (ADAPTERS[step.tool] ?? []).flatMap((a) => safely(a, step, soFar));
    const kept: Visualization[] = [];
    // What the question asked for comes first; the rest keep their order.
    const ordered = [
      ...found.filter((v) => preferred.has(v.kind)),
      ...found.filter((v) => !preferred.has(v.kind)),
    ];
    for (const v of ordered) {
      // The calculator opens collapsed, so it does not take a chart's place in the turn.
      const light = v.kind === "ev_simulator";
      const asked = preferred.has(v.kind);
      if (seen.has(v.id) || kept.length >= MAX_PER_STEP) continue;
      if (!light && total >= MAX_PER_TURN) continue;
      // Room is held for what the question asked for.
      if (!light && !asked && preferred.size > 0 && offTopic >= MAX_OFF_TOPIC) continue;
      seen.add(v.id);
      kept.push(asked ? { ...v, asked: true } : v);
      if (!light) total += 1;
      if (!light && !asked) offTopic += 1;
    }
    if (kept.length > 0) out.set(step.id, kept);
  }
  return out;
}

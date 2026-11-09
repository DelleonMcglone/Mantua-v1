/**
 * Task 114 (PT-010) — the unprompted agent paper-trading loop, the pure
 * half. Given the slate's briefs and one user's paper state, decide which
 * simulated buys the agent places this tick, in what order, and why.
 *
 * Rules carried here: the loop only acts for a user who opted in
 * (`paper.autoLoop`) and already has an active paper portfolio; it only
 * takes matchups whose brief says **Paper trade** (a material, explainable
 * disagreement on complete data — never a bare gap); one position per
 * game; the stake is the user's `autoLoopStakeUsd` capped by their
 * per-trade limit; the daily paper budget and a per-run cap bound the
 * total. Every fill carries a thesis built from the brief, so the ledger
 * can be judged later. No real funds are ever involved.
 */
import type { MatchupBrief } from "../sports/matchup-brief.ts";
import { checkAgentPaperTrade, type PaperPolicyRead } from "./paper-core.ts";

export const MAX_LOOP_TRADES_PER_RUN = 5;

export interface LoopCandidate {
  providerEventId: string;
  matchup: string;
  /** The side the brief would paper trade. */
  outcomeIndex: 0 | 1;
  team: string;
  /** Mantua − reference for the brief's team, points. */
  gapPoints: number | null;
  /** Mantua's probability for `team`, bps. */
  probabilityBps: number;
  confidence: "low" | "medium" | "high";
  story: string;
  drivers: { factor: string; effectPoints: number; detail: string }[];
  kickoffEastern: string;
}

/** The brief → a candidate, or null when the decision is not Paper trade. */
export function candidateFromBrief(
  providerEventId: string,
  matchup: string,
  teamSide: "home" | "away",
  probabilityBps: number,
  confidence: "low" | "medium" | "high",
  brief: MatchupBrief,
): LoopCandidate | null {
  const pt = brief.decision.paperTrade;
  if (brief.decision.assessment !== "Paper trade" || !pt) return null;
  // The brief's team is the analysed side; the paper side may be the
  // opponent when Mantua is below the reference. Quote the paper team's
  // probability, not the analysed side's.
  const paperIsAnalysedSide =
    (teamSide === "home" && pt.outcomeIndex === 0) ||
    (teamSide === "away" && pt.outcomeIndex === 1);
  return {
    providerEventId,
    matchup,
    outcomeIndex: pt.outcomeIndex,
    team: pt.team,
    gapPoints: brief.snapshot.gapPoints,
    probabilityBps: paperIsAnalysedSide ? probabilityBps : 10_000 - probabilityBps,
    confidence,
    story: brief.story,
    drivers: brief.whyDisagree.drivers,
    kickoffEastern: brief.kickoffEastern,
  };
}

/** The thesis recorded with the fill — one to three sentences, from the brief. */
export function loopThesis(c: LoopCandidate): string {
  const gap =
    c.gapPoints === null
      ? ""
      : ` Mantua is ${Math.abs(c.gapPoints).toFixed(1)} points ${c.gapPoints > 0 ? "above" : "below"} the reference on the analysed side.`;
  const drivers = c.drivers
    .slice(0, 2)
    .map((d) => `${d.factor} (${d.effectPoints > 0 ? "+" : ""}${d.effectPoints.toFixed(1)})`)
    .join(", ");
  return `Unprompted paper trade on ${c.team} to win (${c.matchup}, ${c.kickoffEastern}): the brief rated this Paper trade on complete data with ${c.confidence} confidence.${gap}${
    drivers ? ` Drivers: ${drivers}.` : ""
  } Simulated; no USDC.`;
}

export interface LoopUserState {
  policy: PaperPolicyRead & { autoLoop: boolean; autoLoopStakeUsd: number };
  /** Games this user already holds a paper position in. */
  openEventIds: ReadonlySet<string>;
  spentTodayUsd: number;
}

export interface LoopDecision {
  candidate: LoopCandidate;
  stakeUsd: number;
  thesis: string;
}

export interface LoopSkip {
  providerEventId: string;
  matchup: string;
  reason: string;
}

/** The stake the loop uses: the opt-in stake, never above the per-trade limit. */
export function loopStake(policy: LoopUserState["policy"]): number {
  return Math.min(policy.autoLoopStakeUsd, policy.maxStakePerTradeUsd);
}

/**
 * Which candidates this user takes this tick, strongest disagreement first,
 * one per game, inside the daily budget and the per-run cap. Pure.
 */
export function planLoopTrades(
  candidates: readonly LoopCandidate[],
  state: LoopUserState,
): { trades: LoopDecision[]; skipped: LoopSkip[] } {
  const trades: LoopDecision[] = [];
  const skipped: LoopSkip[] = [];
  if (!state.policy.autoLoop) {
    return { trades, skipped: [{ providerEventId: "*", matchup: "*", reason: "auto loop off" }] };
  }
  const stake = loopStake(state.policy);
  let spent = state.spentTodayUsd;
  const ordered = [...candidates].sort(
    (a, b) => Math.abs(b.gapPoints ?? 0) - Math.abs(a.gapPoints ?? 0),
  );
  const seen = new Set<string>();
  for (const c of ordered) {
    if (seen.has(c.providerEventId)) continue;
    seen.add(c.providerEventId);
    if (state.openEventIds.has(c.providerEventId)) {
      skipped.push({ ...c, reason: "already holds a paper position in this game" });
      continue;
    }
    if (trades.length >= MAX_LOOP_TRADES_PER_RUN) {
      skipped.push({ ...c, reason: `per-run cap of ${String(MAX_LOOP_TRADES_PER_RUN)} reached` });
      continue;
    }
    const thesis = loopThesis(c);
    const refusal = checkAgentPaperTrade(state.policy, {
      direction: "buy",
      usdc: stake,
      spentTodayUsd: spent,
      thesis,
    });
    if (refusal) {
      skipped.push({ ...c, reason: refusal });
      continue;
    }
    trades.push({ candidate: c, stakeUsd: stake, thesis });
    spent += stake;
  }
  return {
    trades,
    skipped: skipped.map((s) => ({
      providerEventId: s.providerEventId,
      matchup: s.matchup,
      reason: s.reason,
    })),
  };
}

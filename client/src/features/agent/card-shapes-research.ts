/**
 * Task 117 — what the research cards need from their tool results: the
 * matchup brief, the estimator's own card, the slate, the prediction
 * markets, the social posts and the research dossier. The trading and
 * wallet cards are in card-shapes.ts, which merges these in.
 */
import type { ShapeSpec } from "./shape-check.ts";

/** The `brief` block (MatchupBriefCard), shared by the analysis and the dossier. */
export const BRIEF: ShapeSpec = {
  snapshot: "object",
  "snapshot.gapPoints": "number??",
  "snapshot.venueGaps": "object",
  "snapshot.venueGaps.polymarket": "number??",
  "snapshot.venueGaps.kalshi": "number??",
  keyFactors: "object",
  "keyFactors.quarterbacks": "object",
  "keyFactors.teamStrength": "object",
  "keyFactors.injuries": "object",
  "keyFactors.venueSchedule": "object",
  "keyFactors.marketMovement": "object",
  "keyFactors.weather": "object??",
  "keyFactors.headToHead": "object??",
  "keyFactors.marketReaction": "object??",
  "keyFactors.season": "object??",
  whyDisagree: "object",
  "whyDisagree.drivers": "array",
  "whyDisagree.drivers[].effectPoints": "number??",
  "whyDisagree.hypotheses": "array",
  invalidators: "array",
  confidence: "object",
  "confidence.dataQualityReasons": "array",
  "confidence.unresolved": "array",
  decision: "object",
  // Read only for a Research further or Audit forecast brief.
  "decision.researchPlan": "array??",
  "decision.researchPlan[].free": "array",
  "decision.researchPlan[].free[].label": "string??",
  "decision.paperSides": "array??",
  "decision.paperSides[].team": "string??",
};

/** The estimator's own card, drawn when an analysis carries no brief. */
export const ANALYSIS: ShapeSpec = {
  market: "object??",
  analysis: "object",
  "analysis.probabilityBps": "number",
  "analysis.discrepancyBps": "number?",
  "analysis.evidence": "array",
  "analysis.evidence[].effectBps": "number",
  "analysis.riskFactors": "array",
  "analysis.suggestedAction": "object",
};

const VENUE = (v: string): ShapeSpec => ({
  [`games[].${v}`]: "object??",
  [`games[].${v}.comparison`]: "string",
  [`games[].${v}.gapVsBookPoints`]: "number??",
});

/** Tool name → the parts its research card cannot draw without. */
export const RESEARCH_SHAPES: Readonly<Record<string, ShapeSpec>> = {
  mantua_slate_intelligence: {
    header: "object",
    "header.counts": "object",
    overview: "array",
    "overview[].gapPoints": "number??",
    topMatchups: "array",
    "topMatchups[].whyDisagree": "array",
    "topMatchups[].researchPlan": "array??",
    "topMatchups[].researchPlan[].question": "string??",
    otherGames: "array",
    live: "array",
    completed: "array",
    takeaway: "object",
    followUps: "array",
    notes: "array",
  },
  mantua_prediction_market_prices: {
    league: "string",
    venues: "array",
    venueNotes: "object",
    games: "array",
    "games[].venueGapPoints": "number??",
    ...VENUE("polymarket"),
    ...VENUE("kalshi"),
    unmatched: "array",
    notes: "array",
  },
  mantua_social_posts: {
    x: "object??",
    "x.posts": "array??",
    "x.posts[].text": "string",
    "x.posts[].url": "string",
    reddit: "object??",
    "reddit.posts": "array??",
    "reddit.posts[].text": "string",
    "reddit.posts[].url": "string",
  },
  mantua_research_further: {
    gapPoints: "number??",
    questions: "array",
    "questions[].findings": "array",
    "questions[].findings[].label": "string??",
    notes: "array",
    // The dossier card reads only the brief's decision (its chips).
    brief: "object",
    "brief.decision": "object",
    "brief.decision.paperSides": "array??",
    "brief.decision.paperSides[].team": "string??",
  },
};

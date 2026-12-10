/**
 * Task 110 — the expanded matchup response, the pure half.
 *
 * Derives the owner's spec §3 structure from what `mantua_analyze_market`
 * already computed: a market snapshot that marks every unverified figure
 * as unavailable, the matchup story, key factors with their verification
 * state, why Mantua disagrees (observed inputs apart from hypotheses), what
 * would invalidate the read, confidence and data quality as separate
 * things, and a decision line whose options are research, monitor, paper
 * trade or pass — never "bet". A real trade needs an open market and the
 * user's confirmation, which this module cannot grant.
 */

import {
  pricedInText,
  type HeadToHeadHistory,
  type LineHistory,
  type QuarterbackRead,
} from "./known-facts.ts";
import { differentialText, type GameFacts } from "./game-snapshot.ts";
import type { CalibrationStatus } from "./edge-qualification.ts";
import { MIN_SETTLED_FOR_EDGE } from "./edge-qualification.ts";
import { phaseOf, type GamePhase } from "./kickoff-context.ts";
import {
  spreadLine,
  synchronized,
  totalLine,
  VENUE_LABEL,
  type VenueGame,
  type VenueMatches,
} from "./prediction-markets.ts";
import { researchPlan, type ResearchStep } from "./research-plan.ts";

/** One vocabulary with the slate card (Task 111): ≥ 20 points is an audit there and here. */
export type BriefAssessment =
  | "Audit forecast"
  | "Research further"
  | "Monitor"
  | "Paper trade"
  | "Pass";

export interface BriefFactor {
  text: string;
  /** confirmed = read from the canonical data; interpreted = the model's
   *  weighting of it; unverified = missing or not carried by the feed. */
  state: "confirmed" | "interpreted" | "unverified";
}

export interface MatchupBrief {
  status: GamePhase;
  kickoffEastern: string;
  dataFreshness: string;
  /** The structured facts of the game snapshot this brief was written from
   *  (game-snapshot.ts). Another output for the same game must carry the
   *  same ones, or neither is published. */
  facts?: GameFacts;
  snapshot: {
    moneyline: string;
    spread: string;
    total: string;
    bookProbability: string;
    mantuaProbability: string;
    gapPoints: number | null;
    /** Beta iteration 5 — "edge" when the probability is the Mantua score
     *  model's (the gap is then shown as the edge), else "gap". */
    gapName: "edge" | "gap";
    lineMovement: string;
    mantuaPool: "open" | "not open";
    /** Task 113 — Mantua − venue for the same team, like with like: pregame
     *  against pregame, in play against in play; null across states. */
    venueGaps: { polymarket: number | null; kalshi: number | null };
    venueComparison: "pregame" | "live vs live" | "not synchronized" | "none";
  };
  story: string;
  keyFactors: {
    quarterbacks: BriefFactor;
    teamStrength: BriefFactor;
    injuries: BriefFactor;
    venueSchedule: BriefFactor;
    /** The forecast for the game's hours, or that the game is indoors.
     *  Context only: it never moves the probability. */
    weather: BriefFactor;
    marketMovement: BriefFactor;
    /** Every meeting on record between the two franchises, relocations
     *  included. Context only: the estimator keeps its own short window. */
    headToHead: BriefFactor;
    /** What the sportsbook line has done since each injury was reported. */
    marketReaction: BriefFactor;
    /** Task 115 — what this season's stored games say about both teams:
     *  record against the market, form, turnovers, seeds. Context only:
     *  it never moves the probability. Absent when the season was not asked for. */
    season?: BriefFactor;
  };
  whyDisagree: {
    drivers: { factor: string; effectPoints: number; detail: string }[];
    hypotheses: string[];
    calibrationNote: string;
  };
  invalidators: string[];
  confidence: {
    forecastCalibration: string;
    dataQuality: "complete" | "partial" | "stale" | "unverified";
    dataQualityReasons: string[];
    marketComparison: "synchronized" | "not synchronized" | "reference only";
    unresolved: string[];
  };
  decision: {
    assessment: BriefAssessment;
    reason: string;
    nextStep: string;
    /** The simulated next step, when the assessment is Paper trade: the side
     *  the gap points to. The automatic paper loop reads this one. */
    paperTrade: { providerEventId: string; outcomeIndex: 0 | 1; team: string } | null;
    /** Both sides of a pregame game, the side the gap points to first. The
     *  user chooses which to paper trade (owner, 2026-11-26); empty once the
     *  game is live, final or postponed. */
    paperSides: PaperSide[];
    realTradeAvailable: boolean;
    /** Task 112 — the free and paid reads that would settle the open questions. */
    researchPlan: ResearchStep[];
  };
}

export interface PaperSide {
  providerEventId: string;
  outcomeIndex: 0 | 1;
  team: string;
  mantuaBps: number;
  /** The pool price, else the sportsbook line; null when neither exists. */
  referenceBps: number | null;
}

/** One side as the game snapshot states it (game-snapshot.ts, SnapshotTeam). */
export interface BriefSide {
  record: { wins: number; losses: number; ties: number } | null;
  /** From the official standings row: the same games as the record. */
  differential?: { total: number; perGame: number; games: number } | null;
  /** withheld: the roster could not be read, so no name was shown. */
  injuryReport?: "validated" | "withheld";
  injuries: {
    status: string;
    player: string | null;
    position: string | null;
    isStarter?: boolean | null;
    reportedAt?: string | null;
  }[];
}

export interface BriefInput {
  providerEventId: string;
  team: string;
  opponent: string;
  side: "home" | "away";
  gameStatus: string;
  startsAt: Date;
  nowMs: number;
  kickoffEastern: string;
  probabilityBps: number;
  confidence: "low" | "medium" | "high";
  bookBps: number | null;
  poolBps: number | null;
  poolAgeSeconds: number | null;
  poolOpen: boolean;
  liquidityUsdc: number | null;
  /** 24 h move of the pool price, points; null when no pool or no history. */
  moveTodayPoints: number | null;
  evidence: { factor: string; detail: string; effectBps: number }[];
  riskFactors: string[];
  teamFacts: BriefSide;
  opponentFacts: BriefSide;
  calibration: CalibrationStatus | null;
  /** Task 112 — the prediction markets' view of the game, when read. */
  venues?: VenueMatches | null;
  marketId?: string | null;
  /** The slot serves the market consensus (D-178, kill switch, demotion):
   *  `probabilityBps` is the market's, there is no Mantua model view, so no
   *  model gap, no calibration and no thesis to test. */
  consensus?: boolean;
  /** `probabilityBps` is a stored model's forecast (the Mantua score model,
   *  or a store-served production model), not the in-request estimator's:
   *  the estimator's known biases and omissions do not describe it. */
  storeServed?: boolean;
  league?: string;
  /** The weather read for this game; null or absent when it was not read. */
  weather?: { text: string; status: "forecast" | "indoors" | "not_available" } | null;
  /** Who starts at quarterback for each side (known-facts.ts); absent when not read. */
  quarterbackReads?: { team: QuarterbackRead; opponent: QuarterbackRead } | null;
  /** The two franchises' meetings on record; absent when not read. */
  history?: HeadToHeadHistory | null;
  /** The recorded sportsbook line over time; null or absent when none is on record. */
  lineHistory?: LineHistory | null;
  /** The structured facts of the snapshot the sides above were read from. */
  facts?: GameFacts;
  /** Task 115 — the season paragraph; text null when the read failed. Absent: not asked for. */
  season?: { text: string | null };
}

/** Latest price minus the oldest capture inside the window, in points
 *  (the market-summary rule, kept here so this module has no import cycle). */
export function priceMoveOverWindow(
  prices: readonly { impliedProbability: string; capturedAt: Date }[],
  now: Date,
  windowHours = 24,
): number | null {
  const since = now.getTime() - windowHours * 3_600_000;
  const inWindow = prices
    .filter((p) => p.capturedAt.getTime() >= since)
    .sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime());
  const first = inWindow.at(0);
  const last = inWindow.at(-1);
  if (!first || !last || first === last) return null;
  const delta = (Number(last.impliedProbability) - Number(first.impliedProbability)) * 100;
  return Math.round(delta * 10) / 10;
}

const pct = (bps: number): string => `${(bps / 100).toFixed(1)}%`;
const pts = (p: number): string => `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(1)}`;
const UNAVAILABLE_LINES = "unavailable — not carried by the feed or listed on Polymarket or Kalshi";
const STALE_S = 15 * 60;

function injuryLine(name: string, side: BriefSide): string {
  if (side.injuryReport === "withheld") {
    return `${name}: injury report withheld (the roster could not be read to check the names)`;
  }
  if (side.injuries.length === 0) return `${name}: none on the open report`;
  const items = side.injuries.slice(0, 4).map((i) => {
    const who = i.player ?? "unnamed";
    const pos = i.position ? ` (${i.position})` : "";
    const starter = i.isStarter === true ? ", starter" : i.isStarter === false ? ", reserve" : "";
    return `${who}${pos} ${i.status}${starter}`;
  });
  const more = side.injuries.length > 4 ? ` and ${String(side.injuries.length - 4)} more` : "";
  return `${name}: ${items.join("; ")}${more}`;
}

function recordLine(name: string, side: BriefSide): string | null {
  if (!side.record) return null;
  const r = side.record;
  const rec = `${String(r.wins)}-${String(r.losses)}${r.ties ? `-${String(r.ties)}` : ""}`;
  // Total first, then per game, in the snapshot's one wording.
  const d = side.differential;
  return `${name} ${rec}${d ? `, ${differentialText(d.total, d.perGame, d.games)}` : ""}`;
}

export function matchupBrief(i: BriefInput): MatchupBrief {
  const hours = (i.startsAt.getTime() - i.nowMs) / 3_600_000;
  const status = phaseOf(i.gameStatus, hours);
  const reference = i.poolBps ?? i.bookBps;
  const referenceSource: "pool" | "book" | null =
    i.poolBps !== null ? "pool" : i.bookBps !== null ? "book" : null;
  const consensus = i.consensus === true;
  // Under the market consensus there is no Mantua view to set against the
  // reference: a book-against-pool difference is not Mantua's gap.
  const gapPoints =
    consensus || reference === null ? null : Math.round((i.probabilityBps - reference) / 10) / 10;
  const allInjuries = [...i.teamFacts.injuries, ...i.opponentFacts.injuries];
  const qbs = allInjuries.filter((x) => (x.position ?? "").toUpperCase() === "QB");
  // With the depth chart read, the starter is in doubt only when he is on
  // the report or could not be read; without it, any listed quarterback is.
  const qbDoubt = i.quarterbackReads
    ? i.quarterbackReads.team.doubt || i.quarterbackReads.opponent.doubt
    : qbs.length > 0;
  const poolStale = i.poolBps !== null && i.poolAgeSeconds !== null && i.poolAgeSeconds > STALE_S;

  // Snapshot: only verified figures; everything else says unavailable.
  // Task 112 — the prediction markets fill moneyline, spread and total,
  // named by venue: real market lines, not a sportsbook's.
  const venueGames: VenueGame[] = [i.venues?.polymarket, i.venues?.kalshi].filter(
    (g): g is VenueGame => g !== null && g !== undefined,
  );
  const sideBps = (g: VenueGame): number => (i.side === "home" ? g.homeBps : g.awayBps);
  const venueGap = (g: VenueGame): number | null =>
    synchronized(g, status) === null ? null : Math.round((i.probabilityBps - sideBps(g)) / 10) / 10;
  const line = i.lineHistory ?? null;
  // The direction is computed from the sign, never left to the reader.
  const poolMove = (points: number): string =>
    `${pts(points)} pts for ${i.team} over 24 h${
      points === 0 ? "" : `, toward ${points > 0 ? i.team : i.opponent}`
    }`;
  const venueMoneyline =
    venueGames.length === 0
      ? null
      : `${venueGames
          .map((g) => {
            const gap = venueGap(g);
            return `${VENUE_LABEL[g.venue]}: ${i.team} ${pct(sideBps(g))}${
              synchronized(g, status) === "live"
                ? " (in play, vs Mantua's live estimate"
                : g.live
                  ? " (in play — Mantua's feed still pregame; not synchronized"
                  : " (pregame"
            }${gap === null ? "" : `, Mantua ${pts(gap)}`})`;
          })
          .join(" · ")} — prediction-market prices for the same team, not a sportsbook moneyline`;
  const moneyline =
    [line?.moneyline ?? null, venueMoneyline].filter((x): x is string => x !== null).join(" · ") ||
    UNAVAILABLE_LINES;
  const venueGaps = {
    polymarket: i.venues?.polymarket ? venueGap(i.venues.polymarket) : null,
    kalshi: i.venues?.kalshi ? venueGap(i.venues.kalshi) : null,
  };
  const venueStates = venueGames.map((g) => synchronized(g, status));
  const venueComparison: MatchupBrief["snapshot"]["venueComparison"] =
    venueGames.length === 0
      ? "none"
      : venueStates.some((s) => s === "live")
        ? "live vs live"
        : venueStates.some((s) => s === "pregame")
          ? "pregame"
          : "not synchronized";
  const spreadLines = venueGames.map(spreadLine).filter((x): x is string => x !== null);
  const totalLines = venueGames.map(totalLine).filter((x): x is string => x !== null);
  const snapshot: MatchupBrief["snapshot"] = {
    moneyline,
    spread:
      [line?.spread ?? null, ...spreadLines].filter((x): x is string => x !== null).join(" · ") ||
      UNAVAILABLE_LINES,
    total: totalLines.length > 0 ? totalLines.join(" · ") : UNAVAILABLE_LINES,
    bookProbability:
      i.bookBps === null
        ? "unavailable — no sportsbook line in the feed"
        : `${pct(i.bookBps)} for ${i.team} (vig removed, proportional)`,
    mantuaProbability: `${pct(i.probabilityBps)} for ${i.team}${consensus ? " (the market consensus)" : ""}`,
    gapPoints,
    gapName: i.storeServed === true && !consensus ? "edge" : "gap",
    lineMovement:
      line !== null
        ? `${line.text}${
            i.moveTodayPoints === null ? "" : ` Mantua pool: ${poolMove(i.moveTodayPoints)}.`
          }`
        : i.moveTodayPoints === null
          ? i.poolBps === null
            ? "unavailable — no Mantua pool and no sportsbook line recorded yet"
            : "unavailable — no price history in the last 24 h"
          : `${poolMove(i.moveTodayPoints)} (Mantua pool)`,
    mantuaPool: i.poolOpen ? "open" : "not open",
    venueGaps,
    venueComparison,
  };

  // Story.
  const favoured = reference === null ? null : reference >= 5000 ? i.team : i.opponent;
  const agree = gapPoints !== null && Math.abs(gapPoints) < 4;
  const story = [
    reference === null
      ? `No reference price is available for ${i.team} against ${i.opponent}, so there is nothing to compare Mantua's ${pct(i.probabilityBps)} with yet.`
      : `The ${referenceSource === "pool" ? "Mantua pool" : "sportsbook"} makes ${favoured ?? i.team} the favourite${
          favoured === i.team ? ` at ${pct(reference)}` : ` (${i.team} ${pct(reference)})`
        }.`,
    consensus
      ? `Mantua shows the market consensus, ${pct(i.probabilityBps)} for ${i.team}. No Mantua model is active, so there is no model gap to explain.`
      : gapPoints === null
        ? ""
        : agree
          ? `Mantua broadly agrees at ${pct(i.probabilityBps)}.`
          : `Mantua puts ${i.team} at ${pct(i.probabilityBps)}, ${pts(gapPoints)} points ${
              gapPoints > 0 ? "above" : "below"
            } the reference — a disagreement to explain, not a mispricing to assume.`,
    status === "live"
      ? "The game is in progress; the estimate reflects the live score and should only be compared with live prices."
      : status === "final"
        ? "The game is final; this is a record, not a decision."
        : "",
  ]
    .filter(Boolean)
    .join(" ");

  // Key factors, each with its verification state.
  const teamRec = recordLine(i.team, i.teamFacts);
  const oppRec = recordLine(i.opponent, i.opponentFacts);
  const venueItem = i.evidence.find((e) => e.factor === "venue");
  const keyFactors: MatchupBrief["keyFactors"] = {
    quarterbacks: i.quarterbackReads
      ? {
          text: `${i.quarterbackReads.team.text} ${i.quarterbackReads.opponent.text}`,
          state:
            i.quarterbackReads.team.starter !== null && i.quarterbackReads.opponent.starter !== null
              ? "confirmed"
              : "unverified",
        }
      : qbs.length === 0
        ? {
            text: "No quarterback on either open injury report; starter status is not otherwise carried by the feed.",
            state: "unverified",
          }
        : {
            text: qbs
              .map(
                (q) => `${q.player ?? "QB"} ${q.status}${q.isStarter === true ? " (starter)" : ""}`,
              )
              .join("; "),
            state: "confirmed",
          },
    teamStrength:
      teamRec && oppRec
        ? {
            text: `${teamRec} vs ${oppRec}. Record and point differential are from the official standings (regular season, the same games for both figures) and are not opponent-adjusted.`,
            state: "interpreted",
          }
        : { text: "Standings for at least one side are not ingested yet.", state: "unverified" },
    injuries: {
      text: `${injuryLine(i.team, i.teamFacts)}. ${injuryLine(i.opponent, i.opponentFacts)}.`,
      state: allInjuries.length > 0 ? "confirmed" : "unverified",
    },
    venueSchedule: venueItem
      ? {
          text: `${venueItem.detail} (${pts(venueItem.effectBps / 100)} pts in the model).`,
          state: "interpreted",
        }
      : {
          text: "Venue not weighted; rest and travel are not carried by the feed.",
          state: "unverified",
        },
    weather: i.weather
      ? {
          text: i.weather.text,
          state: i.weather.status === "not_available" ? "unverified" : "confirmed",
        }
      : { text: "Weather was not read for this view.", state: "unverified" },
    marketMovement: {
      text: snapshot.lineMovement,
      state: line === null && i.moveTodayPoints === null ? "unverified" : "confirmed",
    },
    headToHead: i.history
      ? { text: i.history.text, state: "confirmed" }
      : { text: "Head-to-head history was not read for this view.", state: "unverified" },
    marketReaction: {
      text:
        pricedInText(line) ??
        "No sportsbook line has been recorded for this game yet, so there is no movement to set against the injury reports.",
      state: line === null ? "unverified" : "confirmed",
    },
    ...(i.season
      ? {
          season:
            i.season.text === null
              ? {
                  text: "This season's games could not be read for this view.",
                  state: "unverified" as const,
                }
              : { text: i.season.text, state: "confirmed" as const },
        }
      : {}),
  };

  // Why Mantua disagrees: observed inputs first, hypotheses second.
  const drivers = [...i.evidence]
    .sort((a, b) => Math.abs(b.effectBps) - Math.abs(a.effectBps))
    .slice(0, 4)
    .map((e) => ({
      factor: e.factor,
      effectPoints: Math.round(e.effectBps / 10) / 10,
      detail: e.detail,
    }));
  const injuryDriven = drivers.some((d) => d.factor === "injuries");
  const hypotheses: string[] = [];
  if (gapPoints !== null && Math.abs(gapPoints) >= 10) {
    hypotheses.push(
      i.storeServed === true
        ? "Mantua's model sees results, home field and the starting quarterbacks. The sportsbook also prices other injuries, scheme, weather and market flow; a large edge can be the model's omission rather than the market's error."
        : "The sportsbook prices quarterback quality, scheme and market flow that the estimator does not model; a large gap can be the model's omission rather than the market's error.",
    );
  }
  if (injuryDriven) {
    hypotheses.push(
      "The book may already have priced the absences the model deducts for; the deduction then double-counts.",
    );
  }
  const calibrated = i.calibration !== null && i.calibration.settled >= MIN_SETTLED_FOR_EDGE;
  const calibrationNote = consensus
    ? "Mantua shows the market consensus for NFL win probability. No Mantua model is active, so there is no forecast calibration to report."
    : i.storeServed === true
      ? "Mantua's model is scored against the sportsbook line on every game in the public calibration record. On past seasons it has not beaten the closing line, so read the edge as a difference to explain, not as value."
      : calibrated && i.calibration
        ? `Model ${i.calibration.modelVersion}: ${String(i.calibration.settled)} settled views, Brier ${
            i.calibration.agentBrier === null ? "—" : i.calibration.agentBrier.toFixed(3)
          } vs reference ${i.calibration.referenceBrier === null ? "—" : i.calibration.referenceBrier.toFixed(3)}.`
        : `Calibration evidence is thin (${String(i.calibration?.settled ?? 0)} settled views, ${String(MIN_SETTLED_FOR_EDGE)} needed); the public report has shown the model shading favourites down and underdogs up, so a gap against a heavy favourite deserves extra doubt.`;

  // What would invalidate the read.
  const invalidators = [
    ...(injuryDriven
      ? [
          "An injury classified as out that is in fact probable, or a long-standing absence already in the team's results.",
        ]
      : []),
    ...(qbs.length > 0 ? ["A different starting quarterback than the report implies."] : []),
    ...(referenceSource === "book"
      ? ["A stale sportsbook line in the feed; the comparison is only as fresh as the last ingest."]
      : []),
    ...(poolStale ? ["The pool price is more than fifteen minutes old."] : []),
    ...(consensus
      ? []
      : i.storeServed === true
        ? [
            "News Mantua's model does not carry (injuries beyond the quarterback, weather, rest): the price already reflects it.",
          ]
        : ["Known model bias: the calibration read (D-144) shows favourites shaded down."]),
    ...i.riskFactors.slice(0, 3),
  ];

  // Confidence and data quality, kept apart.
  const reasons: string[] = [];
  if (!i.teamFacts.record || !i.opponentFacts.record) reasons.push("standings missing for a side");
  if (i.teamFacts.injuryReport === "withheld" || i.opponentFacts.injuryReport === "withheld") {
    reasons.push("injury report withheld for a side (roster not readable)");
  } else if (allInjuries.length === 0) {
    reasons.push("no open injury report ingested for either side");
  }
  if (poolStale) reasons.push("pool price older than 15 minutes");
  if (i.bookBps === null && i.poolBps === null) reasons.push("no reference price");
  const dataQuality: MatchupBrief["confidence"]["dataQuality"] =
    reasons.length === 0
      ? "complete"
      : poolStale
        ? "stale"
        : reasons.length >= 2
          ? "unverified"
          : "partial";
  // Task 113 — a live venue price beside a live estimate is a synchronized
  // comparison even without a Mantua pool.
  const marketComparison: MatchupBrief["confidence"]["marketComparison"] =
    referenceSource === "pool"
      ? poolStale
        ? "not synchronized"
        : "synchronized"
      : venueComparison === "live vs live"
        ? "synchronized"
        : "reference only";
  const unresolved = [
    ...(qbDoubt ? ["Starting quarterback confirmation"] : []),
    ...(injuryDriven && line === null ? ["Whether the book has priced the listed absences"] : []),
    ...(snapshot.lineMovement.startsWith("unavailable") ? ["Line movement since open"] : []),
  ];

  // Decision support.
  let assessment: BriefAssessment;
  let reason: string;
  if (status === "final" || status === "postponed") {
    assessment = "Pass";
    reason = "The game is over or will not be played; nothing to decide.";
  } else if (status === "live") {
    assessment = "Monitor";
    reason = "In play: only a live, synchronized price is a fair comparison.";
  } else if (consensus) {
    assessment = "Pass";
    reason = "Mantua shows the market consensus, so there is no model gap to test.";
  } else if (gapPoints === null) {
    assessment = "Monitor";
    reason = "No reference price yet; wait for a line or a pool.";
  } else if (Math.abs(gapPoints) >= 20) {
    assessment = "Audit forecast";
    reason =
      i.storeServed === true
        ? "An edge this wide against the market is most often a model input to audit, not a mispricing."
        : "A gap this wide against the market is most often a model input to audit, not an edge.";
  } else if (Math.abs(gapPoints) >= 8 && i.confidence !== "low" && dataQuality === "complete") {
    assessment = "Paper trade";
    reason =
      "A material, explainable disagreement on complete data: test the thesis with virtual capital first.";
  } else if (Math.abs(gapPoints) >= 8) {
    // Material gap, but the estimate is low-confidence or the data is not
    // complete: not a thesis to test yet — resolve the inputs first.
    assessment = "Research further";
    reason =
      i.confidence === "low"
        ? "A material gap on a low-confidence estimate: firm up the inputs before testing a thesis."
        : `A material gap on ${dataQuality} data: resolve that before testing a thesis.`;
  } else if (Math.abs(gapPoints) >= 4) {
    assessment = "Monitor";
    reason = "A modest gap: watch for movement rather than act.";
  } else {
    assessment = "Pass";
    reason = "Mantua and the market broadly agree; no thesis to test.";
  }
  const mantuaFavoursTeam = gapPoints !== null && gapPoints > 0;
  const teamIndex: 0 | 1 = i.side === "home" ? 0 : 1;
  const paperSide: 0 | 1 = mantuaFavoursTeam ? teamIndex : teamIndex === 0 ? 1 : 0;
  const paperTeam = mantuaFavoursTeam ? i.team : i.opponent;
  const paperTrade =
    assessment === "Paper trade"
      ? { providerEventId: i.providerEventId, outcomeIndex: paperSide, team: paperTeam }
      : null;
  const otherIndex: 0 | 1 = teamIndex === 0 ? 1 : 0;
  const bothSides: PaperSide[] = [
    {
      providerEventId: i.providerEventId,
      outcomeIndex: teamIndex,
      team: i.team,
      mantuaBps: i.probabilityBps,
      referenceBps: reference,
    },
    {
      providerEventId: i.providerEventId,
      outcomeIndex: otherIndex,
      team: i.opponent,
      mantuaBps: 10_000 - i.probabilityBps,
      referenceBps: reference === null ? null : 10_000 - reference,
    },
  ];
  const paperSides: PaperSide[] =
    status !== "pregame"
      ? []
      : gapPoints !== null && gapPoints < 0
        ? [bothSides[1], bothSides[0]]
        : bothSides;
  // The gap side is the one Mantua rates above the reference. That is a
  // statement about the price, not about who wins: say which team is the
  // favourite when it is the other one.
  const gapSide = paperSides.find((x) => x.team === paperTeam);
  const favourite =
    reference === null || reference === 5_000 ? null : reference > 5_000 ? i.team : i.opponent;
  const nextStep =
    assessment === "Paper trade"
      ? `Paper trade either side (simulated, no USDC). The gap points to ${paperTeam}${
          gapSide && gapSide.referenceBps !== null
            ? `: Mantua ${pct(gapSide.mantuaBps)} against the reference's ${pct(gapSide.referenceBps)}`
            : ""
        }.${
          favourite !== null && favourite !== paperTeam
            ? ` ${favourite} is still the favourite to win.`
            : ""
        } ${
          i.poolOpen
            ? "A real position needs your explicit confirmation on the ticket."
            : "No Mantua market is open for a real trade."
        }`
      : assessment === "Audit forecast"
        ? `Audit the model's inputs — ${unresolved[0]?.toLowerCase() ?? "the drivers above"} first — before reading anything into the gap.`
        : assessment === "Research further"
          ? `Verify ${unresolved[0]?.toLowerCase() ?? "the model's inputs"} and re-run the analysis before any position.`
          : assessment === "Monitor"
            ? "Re-check closer to kickoff for line movement, inactives and quarterback confirmation."
            : consensus && status === "pregame"
              ? "No model gap to act on. You can still paper trade either side (simulated, no USDC)."
              : "No action; move to the next matchup.";

  // Task 112 — Research further is a workflow: the plan names the free
  // Mantua reads and the x402 keywords that would settle each question.
  const plan = researchPlan({
    team: i.team,
    opponent: i.opponent,
    ...(i.league ? { league: i.league } : {}),
    unresolved,
    drivers: [...i.evidence]
      .sort((x, y) => Math.abs(y.effectBps) - Math.abs(x.effectBps))
      .map((e) => e.factor),
    dataQualityReasons: reasons,
    poolOpen: i.poolOpen,
    marketId: i.marketId ?? null,
  });

  return {
    status,
    kickoffEastern: i.kickoffEastern,
    ...(i.facts ? { facts: i.facts } : {}),
    dataFreshness:
      i.poolBps !== null && i.poolAgeSeconds !== null
        ? `pool price ${String(Math.round(i.poolAgeSeconds / 60))} min old; canonical data as of this read`
        : "canonical data as of this read; sportsbook line as last ingested",
    snapshot,
    story,
    keyFactors,
    whyDisagree: { drivers, hypotheses, calibrationNote },
    invalidators,
    confidence: {
      forecastCalibration: consensus
        ? "not applicable (market consensus)"
        : calibrated
          ? "available evidence"
          : "insufficient evidence",
      dataQuality,
      dataQualityReasons: reasons,
      marketComparison,
      unresolved,
    },
    decision: {
      assessment,
      reason,
      nextStep,
      paperTrade,
      paperSides,
      realTradeAvailable: i.poolOpen && status === "pregame",
      researchPlan: plan,
    },
  };
}

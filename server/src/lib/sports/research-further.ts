/**
 * Task 112 — `mantua_research_further`: the research dossier.
 *
 * "Research further" used to end in a sentence ("verify the quarterback
 * and re-run"). Now it is a call: run the analysis, take its research plan,
 * execute every free Mantua read the plan names (injury reports, team
 * stats, recent form, head-to-head, standings, pool history, Polymarket
 * and Kalshi), and say which questions that data cannot settle. Nothing
 * here pays, forecasts or trades.
 *
 * One source of truth (owner's report, 2026-12-07): the dossier used to
 * make each of those reads for itself, and so could state a record, a
 * margin or a meeting the brief did not. The facts about the game now come
 * from the analysis's own game snapshot (game-snapshot.ts): the same
 * record, point differential, head-to-head, form, injuries and line the
 * brief was written from. Before anything is returned the dossier and its
 * brief are checked against each other; on a difference both are rebuilt
 * once, and if they still differ nothing is published.
 */
import { analyzeMarket, type AnalyzeDeps, type SportsToolsDb } from "./agent-sports-tools.ts";
import {
  briefTextMismatches,
  compareFacts,
  factsOf,
  publishChecked,
  type FactMismatch,
  type GameFacts,
  type GameSnapshot,
  type SnapshotTeam,
} from "./game-snapshot.ts";
import { movementDirection } from "./known-facts.ts";
import { logger } from "../logger.ts";
import type { ForecastSink } from "../forecast/forecast-sink.ts";
import type { MatchupBrief } from "./matchup-brief.ts";
import { predictionMarketPrices } from "./prediction-market-tool.ts";
import type { PredictionMarketRow } from "./prediction-markets.ts";
import { freeReads, type FreeSource, type ResearchStep } from "./research-plan.ts";
import { readProductionVenues, type VenueReader } from "./venue-fetchers.ts";

export interface Finding {
  source: "Mantua" | "Polymarket" | "Kalshi" | "Mantua pool";
  label: string;
  /** One or two sentences a reader can act on. */
  summary: string;
  ok: boolean;
  /** The read's result, bounded, for the model to cite. */
  data: unknown;
}

export interface ResearchedQuestion {
  question: string;
  why: string;
  /** answered: every read returned; partial: Mantua's data cannot settle
   *  it (news, line history); open: a read failed. */
  status: "answered" | "partial" | "open";
  findings: Finding[];
}

export interface ResearchDossier {
  status: "ok";
  providerEventId: string;
  matchup: string;
  team: string;
  opponent: string;
  assessment: MatchupBrief["decision"]["assessment"];
  gapPoints: number | null;
  /** The structured facts of the game snapshot every finding was read from.
   *  They equal the brief's, or the dossier is not published. */
  facts: GameFacts;
  /** Each team's record and point differential, in the snapshot's wording. */
  factLines: string[];
  questions: ResearchedQuestion[];
  /** The brief the plan came from, so the card can show the decision. */
  brief: MatchupBrief;
  notes: string[];
  next: string;
}

export interface ResearchDeps extends AnalyzeDeps {
  sink?: ForecastSink;
  readVenues?: VenueReader;
  /** The analysis the dossier is built on. Tests replace it to hand the
   *  dossier a brief that does not match its snapshot. */
  analyze?: typeof analyzeMarket;
}

type R = Record<string, unknown>;
const MAX_ITEMS = 8;

/** Keep the model's context small: cap arrays, drop nothing else. */
function bound(v: unknown, depth = 0): unknown {
  if (depth > 4) return undefined;
  if (Array.isArray(v)) return v.slice(0, MAX_ITEMS).map((x) => bound(x, depth + 1));
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v as R).map(([k, x]) => [k, bound(x, depth + 1)]));
  }
  return v;
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const sideOfSnapshot = (s: GameSnapshot, team: string): SnapshotTeam | null =>
  s.home.name === team ? s.home : s.away.name === team ? s.away : null;

function summarizeInjuries(t: SnapshotTeam): string {
  if (t.injuryReport === "withheld") {
    return `${t.name}: injury report withheld. The team's roster could not be read, so no listed name could be checked against it.`;
  }
  if (t.injuries.length === 0) return `${t.name}: no open injury reports.`;
  const items = t.injuries.slice(0, 5).map((r) => {
    const starter = r.isStarter === true ? ", starter" : "";
    return `${r.player}${r.position ? ` (${r.position})` : ""} ${r.status}${starter}`;
  });
  const more = t.injuries.length > 5 ? ` and ${String(t.injuries.length - 5)} more` : "";
  const qb = t.injuries.some((r) => (r.position ?? "").toUpperCase() === "QB");
  return `${t.name}: ${items.join("; ")}${more}.${qb ? " A quarterback is on the report — confirm the starter." : ""}`;
}

function summarizeStanding(t: SnapshotTeam): string {
  if (!t.record) return `${t.name}: no standings row for this season in the canonical tables.`;
  return `${t.line} (${t.record.source}, regular season, as of ${t.record.asOf.slice(0, 10)}).`;
}

function summarizeRecent(t: SnapshotTeam): string {
  if (t.form.length === 0) {
    return `${t.name}: no finished regular-season or postseason games this season on file.`;
  }
  const marks = t.form.map(
    (g) =>
      `${g.result} ${String(g.teamScore)}-${String(g.opponentScore)} ${g.teamAtHome ? "v" : "at"} ${g.opponent}${
        g.seasonKind === "postseason" ? " (postseason)" : ""
      }`,
  );
  return `${t.name} last ${String(marks.length)}, newest first (preseason not counted): ${marks.join(", ")}.`;
}

function summarizeH2H(s: GameSnapshot): string {
  const h = s.headToHead;
  if (!h) return "Head-to-head history is not on record for these teams.";
  const left =
    h.preseasonExcluded > 0
      ? ` ${String(h.preseasonExcluded)} preseason ${h.preseasonExcluded === 1 ? "game is" : "games are"} on file and not counted.`
      : "";
  return `${h.text}${left}`;
}

function summarizeVenues(out: R): string {
  const games = Array.isArray(out["games"]) ? (out["games"] as PredictionMarketRow[]) : [];
  const g = games.at(0);
  if (out["status"] !== "ok" || !g) {
    return str(out["note"]) ?? "Neither Polymarket nor Kalshi lists this game yet.";
  }
  const parts: string[] = [];
  for (const v of ["polymarket", "kalshi"] as const) {
    const q = g[v];
    if (!q) continue;
    const name = v === "polymarket" ? "Polymarket" : "Kalshi";
    parts.push(
      `${name} ${g.favorite} ${(q.bps / 100).toFixed(1)}%${q.live ? " (in play)" : ""}${
        q.gapVsBookPoints !== null
          ? ` (${q.gapVsBookPoints > 0 ? "+" : ""}${q.gapVsBookPoints.toFixed(1)} vs book)`
          : ""
      }${q.spreadLine ? `; ${q.spreadLine}` : ""}${q.totalLine ? `; ${q.totalLine}` : ""}`,
    );
  }
  return parts.length > 0 ? `${parts.join(" · ")}.` : "No venue price for this game.";
}

async function runFree(
  dbx: SportsToolsDb,
  f: FreeSource,
  now: Date,
  readVenues: VenueReader,
  snapshot: GameSnapshot,
  sides: { team: string; opponent: string },
): Promise<Finding> {
  const team = str(f.args["team"]) ?? "";
  // The facts about the game come from its snapshot: one read, one set of
  // rules, the same figures the brief states.
  const fromSnapshot = (
    summary: (t: SnapshotTeam) => string,
    pick: (t: SnapshotTeam) => unknown,
  ) => {
    const t = sideOfSnapshot(snapshot, team);
    return t
      ? finding("Mantua", f.label, summary(t), { source: "game snapshot", ...(pick(t) as R) })
      : finding("Mantua", f.label, `${team} is not a side of this game.`, null, false);
  };
  try {
    switch (f.tool) {
      case "get_player_injury_status":
        return fromSnapshot(summarizeInjuries, (t) => ({
          team: t.name,
          injuryReport: t.injuryReport,
          rosterSource: t.rosterSource,
          openInjuries: t.injuries,
        }));
      case "get_team_stats":
        return fromSnapshot(summarizeStanding, (t) => ({
          team: t.name,
          record: t.record,
          pointDifferential: t.differential,
        }));
      case "get_recent_games":
        return fromSnapshot(summarizeRecent, (t) => ({ team: t.name, games: t.form }));
      case "get_head_to_head":
        return finding("Mantua", f.label, summarizeH2H(snapshot), {
          source: "game snapshot",
          headToHead: snapshot.headToHead,
        });
      case "get_standings":
        return finding(
          "Mantua",
          f.label,
          `${summarizeStanding(snapshot.home)} ${summarizeStanding(snapshot.away)}`,
          {
            source: "game snapshot",
            standings: [snapshot.home, snapshot.away].map((t) => ({
              team: t.name,
              record: t.record,
              pointDifferential: t.differential,
            })),
          },
        );
      case "get_market_history": {
        const marketId = str(f.args["marketId"]);
        const prices = marketId ? await dbx.listMarketPrices(marketId, 50) : [];
        const first = prices.at(-1);
        const last = prices.at(0);
        // The direction comes from the sign of the change, never from a reading of it.
        const move =
          first && last && first !== last
            ? movementDirection(
                Math.round(Number(first.impliedProbability) * 10_000),
                Math.round(Number(last.impliedProbability) * 10_000),
                { home: sides.team, away: sides.opponent },
              )
            : null;
        const summary =
          first && last && move
            ? `Pool price for ${sides.team} went from ${(Number(first.impliedProbability) * 100).toFixed(1)}% to ${(Number(last.impliedProbability) * 100).toFixed(1)}% over ${String(prices.length)} captures: it has ${move.label}.`
            : "Not enough pool price history to read a move.";
        return finding("Mantua pool", f.label, summary, {
          points: prices.slice(0, MAX_ITEMS).map((p) => ({
            impliedProbability: p.impliedProbability,
            capturedAt: p.capturedAt.toISOString(),
          })),
        });
      }
      case "mantua_prediction_market_prices": {
        const out = await predictionMarketPrices(dbx, { team }, now, readVenues);
        const ok = out["status"] === "ok";
        const games = Array.isArray(out["games"]) ? (out["games"] as PredictionMarketRow[]) : [];
        const source: Finding["source"] = games.at(0)?.polymarket ? "Polymarket" : "Kalshi";
        return { source, label: f.label, summary: summarizeVenues(out), ok, data: bound(out) };
      }
      default:
        return finding("Mantua", f.label, `No runner for ${f.tool}.`, null, false);
    }
  } catch (err) {
    return finding(
      "Mantua",
      f.label,
      `Read failed: ${err instanceof Error ? err.message : String(err)}.`,
      null,
      false,
    );
  }
}

function finding(
  source: Finding["source"],
  label: string,
  summary: string,
  data: unknown,
  ok?: boolean,
): Finding {
  const d = data as R | null;
  const okFlag = ok ?? (d === null ? false : d["status"] === undefined || d["status"] === "ok");
  return { source, label, summary, ok: okFlag, data: bound(data) };
}

export interface ResearchFurtherInput {
  providerEventId?: unknown;
  team?: unknown;
  outcomeIndex?: unknown;
  marketId?: unknown;
}

export async function researchFurther(
  dbx: SportsToolsDb,
  input: ResearchFurtherInput,
  now: Date = new Date(),
  deps: ResearchDeps = {},
): Promise<Record<string, unknown>> {
  const readVenues = deps.readVenues ?? readProductionVenues;
  const analyze = deps.analyze ?? analyzeMarket;

  type Built =
    | { kind: "passthrough"; out: Record<string, unknown> }
    | { kind: "dossier"; dossier: ResearchDossier; snapshot: GameSnapshot | null };

  const build = async (): Promise<Built> => {
    const analysis = await analyze(dbx, input, now, deps.sink, {
      venues: deps.venues ?? ((league) => readVenues(league)),
      ...(deps.weather ? { weather: deps.weather } : {}),
      ...(deps.depthChart ? { depthChart: deps.depthChart } : {}),
      ...(deps.roster ? { roster: deps.roster } : {}),
      ...(deps.onValidationWarning ? { onValidationWarning: deps.onValidationWarning } : {}),
    });
    if (analysis["status"] !== "ok") return { kind: "passthrough", out: analysis };
    const brief = analysis["brief"] as MatchupBrief;
    const snapshot = (analysis["snapshot"] as GameSnapshot | undefined) ?? null;
    const team = String(analysis["team"]);
    const opponent = String(analysis["opponent"]);
    const side = analysis["side"] === "away" ? "away" : "home";
    const game = analysis["game"] as R;
    const plan: ResearchStep[] = brief.decision.researchPlan;

    // Every distinct free read once, then attached to each question it serves.
    const reads = snapshot ? freeReads(plan) : [];
    const results = new Map<string, Finding>();
    for (const f of reads) {
      if (!snapshot) break;
      results.set(
        `${f.tool}:${JSON.stringify(f.args)}`,
        await runFree(dbx, f, now, readVenues, snapshot, { team, opponent }),
      );
    }

    const questions: ResearchedQuestion[] = plan.map((step) => {
      const findings = step.free
        .map((f) => results.get(`${f.tool}:${JSON.stringify(f.args)}`))
        .filter((x): x is Finding => x !== undefined);
      const failed = findings.some((f) => !f.ok);
      const status: ResearchedQuestion["status"] = failed
        ? "open"
        : step.paid.length > 0
          ? "partial"
          : "answered";
      return { question: step.question, why: step.why, status, findings };
    });

    const dossier: ResearchDossier = {
      status: "ok",
      providerEventId: String(game["providerEventId"]),
      matchup: `${side === "home" ? opponent : team} @ ${side === "home" ? team : opponent}`,
      team,
      opponent,
      assessment: brief.decision.assessment,
      gapPoints: brief.snapshot.gapPoints,
      // Without a snapshot there are no facts to state: the check below
      // then finds the dossier and the brief apart and nothing is published.
      facts: (snapshot ? factsOf(snapshot) : null) as GameFacts,
      factLines: snapshot ? [snapshot.home.line, snapshot.away.line] : [],
      questions,
      brief,
      notes: [
        "Every fact about the game (record, point differential, head-to-head, form, injuries, line) is read from the one game snapshot the brief was written from. Record and point differential are the official standings row: regular season, the same games for both.",
        "Preseason games are never counted or listed. Every named player was checked against the team's roster; one who is not on it is not shown.",
        "A partial question is one this data cannot settle (breaking news, line history): say what stays unknown.",
        "Nothing here is a forecast change or a trade; the gap stays a research priority until the inputs are confirmed.",
      ],
      next: "The UI renders this as the research dossier. In prose: what each read showed and which questions stay partial or open. State records, point differential, meetings, injuries, quarterbacks and the line's direction exactly as the findings and the brief give them. Re-run mantua_analyze_market only after an input actually changed. Never move from research to a real trade without the confirmation protocol.",
    };
    return { kind: "dossier", dossier, snapshot };
  };

  // The gate before output: the dossier and its brief state the same
  // structured facts, and the brief's wording carries them.
  const check = (b: Built): FactMismatch[] =>
    b.kind !== "dossier"
      ? []
      : [
          ...compareFacts(b.dossier.facts, b.dossier.brief.facts),
          ...(b.snapshot ? briefTextMismatches(b.dossier.brief, b.snapshot) : []),
        ];
  const published = await publishChecked({
    first: await build(),
    check,
    regenerate: build,
    onMismatch: (mismatches, attempt) => {
      logger.error(
        { tool: "mantua_research_further", input, attempt, mismatches },
        attempt === 1
          ? "research dossier and brief disagree; rebuilding both from the snapshot"
          : "research dossier and brief still disagree after a rebuild; output blocked",
      );
    },
  });
  if (published.status === "blocked") {
    return {
      status: "unavailable",
      code: "inconsistent_outputs",
      reason:
        "The research dossier and the matchup brief for this game did not state the same facts, also after both were rebuilt. Neither is shown. Say the research is unavailable for this game right now; do not state the figures.",
      mismatches: published.mismatches,
    };
  }
  const built = published.value;
  return built.kind === "dossier"
    ? (built.dossier as unknown as Record<string, unknown>)
    : built.out;
}

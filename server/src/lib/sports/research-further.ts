/**
 * Task 112 — `mantua_research_further`: the research dossier.
 *
 * "Research further" used to end in a sentence ("verify the quarterback
 * and re-run"). Now it is a call: run the analysis, take its research plan,
 * execute every free Mantua read the plan names (injury reports, team
 * stats, recent form, head-to-head, standings, pool history, Polymarket
 * and Kalshi), and list the payable x402 services for what the free data
 * cannot settle. Paid calls stay with the model, so the cost is stated and
 * audited; nothing here pays, forecasts or trades.
 */
import {
  analyzeMarket,
  getHeadToHead,
  getPlayerInjuryStatus,
  getRecentGames,
  getStandings,
  getTeamStats,
  type AnalyzeDeps,
  type SportsToolsDb,
} from "./agent-sports-tools.ts";
import type { ForecastSink } from "../forecast/forecast-sink.ts";
import type { MatchupBrief } from "./matchup-brief.ts";
import { predictionMarketPrices } from "./prediction-market-tool.ts";
import type { PredictionMarketRow } from "./prediction-markets.ts";
import { freeReads, paidKeywords, type FreeSource, type ResearchStep } from "./research-plan.ts";
import { readProductionVenues, type VenueReader } from "./venue-fetchers.ts";

export interface PaidOption {
  name: string;
  description: string;
  price: string;
  url: string;
  chains: string[];
  payable: boolean;
  /** The plan's keyword that found it. */
  keyword: string;
}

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
  /** answered: every free read returned; partial: the free data cannot
   *  settle it (news, line history) and a paid source is listed; open: a
   *  free read failed. */
  status: "answered" | "partial" | "open";
  findings: Finding[];
  paidOptions: PaidOption[];
}

export interface ResearchDossier {
  status: "ok";
  providerEventId: string;
  matchup: string;
  team: string;
  opponent: string;
  assessment: MatchupBrief["decision"]["assessment"];
  gapPoints: number | null;
  questions: ResearchedQuestion[];
  /** The brief the plan came from, so the card can show the decision. */
  brief: MatchupBrief;
  paidServicesAvailable: boolean;
  notes: string[];
  next: string;
}

export interface X402Lookup {
  available: () => Promise<boolean>;
  search: (keyword: string) => Promise<
    {
      name: string;
      description: string;
      price: string;
      url: string;
      chains: string[];
      payable: boolean;
    }[]
  >;
}

export interface ResearchDeps extends AnalyzeDeps {
  sink?: ForecastSink;
  readVenues?: VenueReader;
  x402?: X402Lookup;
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
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function summarizeInjuries(out: R, team: string): string {
  const reports = Array.isArray(out["injuries"])
    ? (out["injuries"] as R[])
    : Array.isArray(out["reports"])
      ? (out["reports"] as R[])
      : [];
  if (reports.length === 0) {
    return `${team}: ${str(out["note"]) ?? "no open injury reports"}.`;
  }
  const items = reports.slice(0, 5).map((r) => {
    const who = str(r["player"]) ?? str(r["playerName"]) ?? "unnamed";
    const pos = str(r["position"]);
    const status = str(r["status"]) ?? "listed";
    const starter = r["isStarter"] === true ? ", starter" : "";
    return `${who}${pos ? ` (${pos})` : ""} ${status}${starter}`;
  });
  const more = reports.length > 5 ? ` and ${String(reports.length - 5)} more` : "";
  const qb = reports.some((r) => (str(r["position"]) ?? "").toUpperCase() === "QB");
  return `${team}: ${items.join("; ")}${more}.${qb ? " A quarterback is on the report — confirm the starter." : ""}`;
}

function summarizeTeamStats(out: R, team: string): string {
  const rec = out["record"] as R | null | undefined;
  if (!rec) return `${team}: no record in the canonical tables.`;
  const w = num(rec["wins"]);
  const l = num(rec["losses"]);
  const t = num(rec["ties"]) ?? 0;
  const pf = num(rec["pointsFor"]);
  const pa = num(rec["pointsAgainst"]);
  const games = num(rec["gamesCounted"]) ?? (w !== null && l !== null ? w + l + t : null);
  const margin =
    pf !== null && pa !== null && games && games > 0
      ? `, ${((pf - pa) / games).toFixed(1)} pts/game margin`
      : "";
  const src = str(out["recordSource"]) ? ` (${String(out["recordSource"])})` : "";
  return `${team}: ${String(w ?? "?")}-${String(l ?? "?")}${t ? `-${String(t)}` : ""}${margin}${src}.`;
}

function summarizeRecent(out: R, team: string): string {
  const games = Array.isArray(out["games"]) ? (out["games"] as R[]) : [];
  if (games.length === 0) return `${team}: ${str(out["note"]) ?? "no finished games recorded"}.`;
  const marks = games.slice(0, 5).map((g) => {
    const result = str(g["result"]) ?? (g["won"] === true ? "W" : g["won"] === false ? "L" : "?");
    const ts = num(g["teamScore"]);
    const os = num(g["opponentScore"]);
    const opp = str(g["opponent"]) ?? "";
    return `${result.charAt(0).toUpperCase()}${ts !== null && os !== null ? ` ${String(ts)}-${String(os)}` : ""}${opp ? ` v ${opp}` : ""}`;
  });
  return `${team} last ${String(marks.length)}: ${marks.join(", ")}.`;
}

function summarizeH2H(out: R): string {
  const meetings = Array.isArray(out["meetings"])
    ? (out["meetings"] as R[])
    : Array.isArray(out["games"])
      ? (out["games"] as R[])
      : [];
  if (meetings.length === 0) return str(out["note"]) ?? "No recent meetings recorded.";
  return `${String(meetings.length)} recent meeting${meetings.length === 1 ? "" : "s"} on record; the latest ${
    str(meetings[0]["startsAt"]) ?? "date unavailable"
  }.`;
}

function summarizeStandings(out: R): string {
  const rows = Array.isArray(out["standings"])
    ? (out["standings"] as R[])
    : Array.isArray(out["teams"])
      ? (out["teams"] as R[])
      : [];
  return rows.length > 0
    ? `Standings for ${String(rows.length)} teams read from the canonical tables.`
    : (str(out["note"]) ?? "Standings unavailable.");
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
): Promise<Finding> {
  const team = str(f.args["team"]) ?? "";
  try {
    switch (f.tool) {
      case "get_player_injury_status": {
        const out = await getPlayerInjuryStatus(dbx, f.args);
        return finding("Mantua", f.label, summarizeInjuries(out, team), out);
      }
      case "get_team_stats": {
        const out = await getTeamStats(dbx, f.args);
        return finding("Mantua", f.label, summarizeTeamStats(out, team), out);
      }
      case "get_recent_games": {
        const out = await getRecentGames(dbx, f.args);
        return finding("Mantua", f.label, summarizeRecent(out, team), out);
      }
      case "get_head_to_head": {
        const out = await getHeadToHead(dbx, f.args);
        return finding("Mantua", f.label, summarizeH2H(out), out);
      }
      case "get_standings": {
        const out = await getStandings(dbx, f.args);
        return finding("Mantua", f.label, summarizeStandings(out), out);
      }
      case "get_market_history": {
        const marketId = str(f.args["marketId"]);
        const prices = marketId ? await dbx.listMarketPrices(marketId, 50) : [];
        const first = prices.at(-1);
        const last = prices.at(0);
        const summary =
          first && last && first !== last
            ? `Pool moved from ${(Number(first.impliedProbability) * 100).toFixed(1)}% to ${(Number(last.impliedProbability) * 100).toFixed(1)}% over ${String(prices.length)} captures.`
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
  const analysis = await analyzeMarket(dbx, input, now, deps.sink, {
    venues: deps.venues ?? ((league) => readVenues(league)),
    ...(deps.weather ? { weather: deps.weather } : {}),
    ...(deps.depthChart ? { depthChart: deps.depthChart } : {}),
  });
  if (analysis["status"] !== "ok") return analysis;
  const brief = analysis["brief"] as MatchupBrief;
  const team = String(analysis["team"]);
  const opponent = String(analysis["opponent"]);
  const side = analysis["side"] === "away" ? "away" : "home";
  const game = analysis["game"] as R;
  const plan: ResearchStep[] = brief.decision.researchPlan;

  // Every distinct free read once, then attached to each question it serves.
  const reads = freeReads(plan);
  const results = new Map<string, Finding>();
  for (const f of reads) {
    results.set(`${f.tool}:${JSON.stringify(f.args)}`, await runFree(dbx, f, now, readVenues));
  }

  // Payable services for the questions the free data cannot settle.
  const paidAvailable = deps.x402 ? await deps.x402.available() : false;
  const paidByKeyword = new Map<string, PaidOption[]>();
  if (deps.x402 && paidAvailable) {
    for (const k of paidKeywords(plan)) {
      try {
        const services = await deps.x402.search(k.keyword);
        paidByKeyword.set(
          k.keyword,
          services
            .filter((s) => s.payable)
            .slice(0, 3)
            .map((s) => ({ ...s, keyword: k.keyword })),
        );
      } catch {
        paidByKeyword.set(k.keyword, []);
      }
    }
  }

  const questions: ResearchedQuestion[] = plan.map((step) => {
    const findings = step.free
      .map((f) => results.get(`${f.tool}:${JSON.stringify(f.args)}`))
      .filter((x): x is Finding => x !== undefined);
    const paidOptions = step.paid.flatMap((p) => paidByKeyword.get(p.keyword) ?? []);
    const failed = findings.some((f) => !f.ok);
    const status: ResearchedQuestion["status"] = failed
      ? "open"
      : step.paid.length > 0
        ? "partial"
        : "answered";
    return { question: step.question, why: step.why, status, findings, paidOptions };
  });

  const dossier: ResearchDossier = {
    status: "ok",
    providerEventId: String(game["providerEventId"]),
    matchup: `${side === "home" ? opponent : team} @ ${side === "home" ? team : opponent}`,
    team,
    opponent,
    assessment: brief.decision.assessment,
    gapPoints: brief.snapshot.gapPoints,
    questions,
    brief,
    paidServicesAvailable: paidAvailable,
    notes: [
      "Free findings come from Mantua's canonical tables and the public Polymarket and Kalshi APIs; nothing was paid for.",
      "A partial question is one the free data cannot settle (breaking news, line history): the payable x402 services listed can, and each call's cost is stated before it is made.",
      "Nothing here is a forecast change or a trade; the gap stays a research priority until the inputs are confirmed.",
    ],
    next: paidAvailable
      ? "The UI renders this as the research dossier. In prose: what each free read showed, which questions stay partial or open, and — for those — name the payable service and its price and offer to call it (call_paid_service, stating the cost). Re-run mantua_analyze_market only after an input actually changed. Never move from research to a real trade without the confirmation protocol."
      : "The UI renders this as the research dossier. In prose: what each free read showed and which questions stay open. Paid services are unavailable in this environment, so say what a payable source would add rather than promising it.",
  };
  return dossier as unknown as Record<string, unknown>;
}

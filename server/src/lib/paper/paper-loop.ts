/**
 * Task 114 (PT-010) — the unprompted agent paper-trading loop, the DB walk.
 *
 * On a schedule (`/api/cron/paper-loop`, hourly from Actions), for every
 * user who opted in (`paper.autoLoop`) and already has an active paper
 * portfolio: analyse the pregame slate once, keep the matchups whose brief
 * says Paper trade, and place simulated buys under the user's paper limits
 * with the brief's thesis recorded on each fill. Analyses go to the
 * forecast ledger like any scan. Nothing here touches USDC, the agent
 * wallet, or the real execution path.
 */
import { and, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { agentPolicies } from "../../db/schema/agent.ts";
import { viewFromRow, type AgentPolicyView } from "../agent/policy.ts";
import { logAudit } from "../audit.ts";
import type { ForecastSink } from "../forecast/forecast-sink.ts";
import { logger } from "../logger.ts";
import {
  analyzeMarket,
  type AnalyzeDeps,
  type EventRow,
  type SportsToolsDb,
} from "../sports/agent-sports-tools.ts";
import type { MatchupBrief } from "../sports/matchup-brief.ts";
import { selectSlateEvents } from "../sports/slate-intelligence-scan.ts";
import {
  candidateFromBrief,
  planLoopTrades,
  type LoopCandidate,
  type LoopDecision,
  type LoopSkip,
} from "./paper-loop-core.ts";
import { quotePaperTrade, type PaperQuoteDeps } from "./paper-quote.ts";
import {
  agentPaperSpentToday,
  getActivePortfolio,
  placePaperTrade,
  productionQuoteDeps,
  readPaperPortfolio,
} from "./paper-store.ts";

const WINDOW_HOURS = 36;

export interface PaperLoopDeps extends AnalyzeDeps {
  quoteDeps?: PaperQuoteDeps;
  sink?: ForecastSink;
  /** Tests inject the user list; production reads every active policy. */
  listOptedInUsers?: () => Promise<{ userId: string; policy: AgentPolicyView }[]>;
}

export interface PaperLoopUserResult {
  userId: string;
  portfolioId: string | null;
  placed: {
    providerEventId: string;
    matchup: string;
    team: string;
    stakeUsd: number;
    fillPriceBps: number | null;
    fillSource: string | null;
  }[];
  skipped: LoopSkip[];
  note: string | null;
}

export interface PaperLoopResult {
  ok: boolean;
  scannedGames: number;
  candidates: {
    providerEventId: string;
    matchup: string;
    team: string;
    gapPoints: number | null;
  }[];
  users: PaperLoopUserResult[];
  durationMs: number;
}

/** Every active policy whose paper block opted into the loop. */
export async function listOptedInUsers(
  db: DB,
): Promise<{ userId: string; policy: AgentPolicyView }[]> {
  const rows = await db
    .select()
    .from(agentPolicies)
    .where(and(eq(agentPolicies.status, "active")));
  return rows
    .map((row) => ({ userId: row.userId, policy: viewFromRow(row) }))
    .filter(({ policy }) => policy.paper.enabled && policy.paper.autoLoop);
}

/** Analyse the pregame slate once; keep the briefs that say Paper trade. */
export async function loopCandidates(
  dbx: SportsToolsDb,
  now: Date,
  deps: AnalyzeDeps & { sink?: ForecastSink },
): Promise<{ scanned: number; candidates: LoopCandidate[] }> {
  const league = (await dbx.listLeagues()).find((l) => l.slug === "nfl");
  if (!league) return { scanned: 0, candidates: [] };
  const all = await dbx.listEventsForLeague(league.id, 500);
  const pregame: EventRow[] = selectSlateEvents(all, now.getTime(), WINDOW_HOURS).events.filter(
    (e) => e.status === "scheduled" && e.startsAt.getTime() > now.getTime(),
  );
  const candidates: LoopCandidate[] = [];
  for (const event of pregame) {
    try {
      const a = await analyzeMarket(
        dbx,
        { providerEventId: event.providerEventId, outcomeIndex: 0 },
        now,
        deps.sink,
        deps.venues ? { venues: deps.venues } : {},
      );
      if (a["status"] !== "ok") continue;
      const brief = a["brief"] as MatchupBrief | undefined;
      const analysis = a["analysis"] as
        | { probabilityBps: number; confidence: "low" | "medium" | "high" }
        | undefined;
      if (!brief || !analysis) continue;
      const c = candidateFromBrief(
        event.providerEventId,
        `${event.awayTeam} @ ${event.homeTeam}`,
        a["side"] === "away" ? "away" : "home",
        analysis.probabilityBps,
        analysis.confidence,
        brief,
      );
      if (c) candidates.push(c);
    } catch (err) {
      logger.warn({ err, providerEventId: event.providerEventId }, "paper-loop: analysis failed");
    }
  }
  return { scanned: pregame.length, candidates };
}

export async function runPaperLoop(
  db: DB,
  dbx: SportsToolsDb,
  now: Date = new Date(),
  deps: PaperLoopDeps = {},
): Promise<PaperLoopResult> {
  const started = Date.now();
  const users = await (deps.listOptedInUsers ?? (() => listOptedInUsers(db)))();
  const results: PaperLoopUserResult[] = [];
  let scanned = 0;
  let candidates: LoopCandidate[] = [];
  if (users.length > 0) {
    ({ scanned, candidates } = await loopCandidates(dbx, now, deps));
  }
  const quoteDeps = deps.quoteDeps ?? productionQuoteDeps(db);

  for (const { userId, policy } of users) {
    const portfolio = await getActivePortfolio(db, userId);
    if (!portfolio) {
      results.push({
        userId,
        portfolioId: null,
        placed: [],
        skipped: [],
        note: "no active paper portfolio — start one on the profile page to let the agent paper trade",
      });
      continue;
    }
    const view = await readPaperPortfolio(db, userId, { settle: true });
    const openEventIds = new Set(
      (view?.positions ?? []).filter((p) => p.status === "open").map((p) => p.providerEventId),
    );
    const spentTodayUsd = await agentPaperSpentToday(db, portfolio.id);
    const plan = planLoopTrades(candidates, {
      policy: policy.paper,
      openEventIds,
      spentTodayUsd,
    });
    const placed: PaperLoopUserResult["placed"] = [];
    const skipped: LoopSkip[] = [...plan.skipped];
    for (const t of plan.trades) {
      const outcome = await placeOne(db, quoteDeps, portfolio.id, t, now);
      if (outcome.ok) placed.push(outcome.placed);
      else skipped.push({ ...t.candidate, reason: outcome.reason });
      await logAudit({
        walletAddress: portfolio.snapshotWalletAddress ?? undefined,
        action: "agent_paper_trade",
        outcome: outcome.ok ? "success" : "rejected_other",
        params: {
          loop: true,
          userId,
          providerEventId: t.candidate.providerEventId,
          outcomeIndex: t.candidate.outcomeIndex,
          team: t.candidate.team,
          stakeUsd: t.stakeUsd,
          simulated: true,
        },
        ...(outcome.ok ? {} : { reason: outcome.reason }),
      });
    }
    results.push({ userId, portfolioId: portfolio.id, placed, skipped, note: null });
  }
  return {
    ok: true,
    scannedGames: scanned,
    candidates: candidates.map((c) => ({
      providerEventId: c.providerEventId,
      matchup: c.matchup,
      team: c.team,
      gapPoints: c.gapPoints,
    })),
    users: results,
    durationMs: Date.now() - started,
  };
}

async function placeOne(
  db: DB,
  quoteDeps: PaperQuoteDeps,
  portfolioId: string,
  t: LoopDecision,
  now: Date,
): Promise<
  { ok: true; placed: PaperLoopUserResult["placed"][number] } | { ok: false; reason: string }
> {
  try {
    const quote = await quotePaperTrade(
      { ...quoteDeps, now: () => now.getTime() },
      {
        providerEventId: t.candidate.providerEventId,
        outcomeIndex: t.candidate.outcomeIndex,
        direction: "buy",
        amount: t.stakeUsd,
      },
    );
    if (!quote.tradable.ok) return { ok: false, reason: quote.tradable.reason };
    const placed = await placePaperTrade(db, {
      portfolioId,
      quote,
      actor: "agent",
      sessionId: null,
      thesis: t.thesis,
      agentProbabilityBps: t.candidate.probabilityBps,
    });
    return {
      ok: true,
      placed: {
        providerEventId: t.candidate.providerEventId,
        matchup: t.candidate.matchup,
        team: t.candidate.team,
        stakeUsd: t.stakeUsd,
        fillPriceBps: placed.fill.fillPriceBps,
        fillSource: placed.fill.fillSource,
      },
    };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

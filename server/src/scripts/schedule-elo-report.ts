/**
 * The schedule leagues' shadow Elo report (read-only):
 *   npm run schedule-elo:report -w @mantua/server -- [out=<dir>] [league=<id>]
 *
 * For each league:
 *   - prospective: the recorded `shadow_league` forecasts at the 24 h
 *     checkpoint, scored against the final and against the sportsbook line
 *     stored at the same moment, judged by the predeclared rule
 *     (lib/forecast/schedule-elo/report.ts). This is the promotion test.
 *   - backtest: a walk-forward over every stored final, each game forecast
 *     from earlier games only, with the stored line where there is one.
 *     Evidence about the settings, never the promotion test.
 * Writes report.md and report.json. Reads only; promotes nothing.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { and, asc, countDistinct, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { forecasts } from "../db/schema/forecasts.ts";
import { events, leagues } from "../db/schema/markets.ts";
import { scheduleEloVersion } from "../lib/forecast/schedule-elo/model.ts";
import {
  type BacktestFinal,
  type LeagueScore,
  type Probs,
  RULE_VERSION,
  type ScoredGame,
  backtestLeague,
  resultOf,
  scoreLeague,
} from "../lib/forecast/schedule-elo/report.ts";
import { SCHEDULE_SHADOW_SOURCE, shadowLeagues } from "../lib/forecast/schedule-elo/shadow.ts";
import { PROVIDER } from "../lib/schedule/store.ts";
import { arg } from "./odds-shared.ts";

async function storedFinals(leagueId: string): Promise<(BacktestFinal & { id: string })[]> {
  const rows = await db
    .select({
      id: events.providerEventId,
      startsAt: events.startsAt,
      home: events.homeTeamKey,
      away: events.awayTeamKey,
      homeScore: events.homeScore,
      awayScore: events.awayScore,
      neutral: events.neutralSite,
      lineHomeBps: events.lineHomeBps,
      lineDrawBps: events.lineDrawBps,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        eq(leagues.slug, leagueId),
        eq(events.provider, PROVIDER),
        eq(events.status, "final"),
        isNotNull(events.homeScore),
        isNotNull(events.awayScore),
        isNotNull(events.homeTeamKey),
        isNotNull(events.awayTeamKey),
        or(isNull(events.seasonType), ne(events.seasonType, "preseason")),
      ),
    )
    .orderBy(asc(events.startsAt));
  return rows.map((r) => ({
    id: r.id,
    startsAt: Math.floor(r.startsAt.getTime() / 1000),
    home: r.home as string,
    away: r.away as string,
    homeScore: r.homeScore as number,
    awayScore: r.awayScore as number,
    neutral: r.neutral === true,
    lineHomeBps: r.lineHomeBps ?? null,
    lineDrawBps: r.lineDrawBps ?? null,
  }));
}

/** The recorded 24 h forecasts of one model version, scored against the finals. */
async function prospective(
  version: string,
  finals: ReadonlyMap<string, BacktestFinal>,
): Promise<ScoredGame[]> {
  const ids = [...finals.keys()];
  if (ids.length === 0) return [];
  const rows = [];
  // Chunked: a league's history can hold tens of thousands of finals.
  for (let i = 0; i < ids.length; i += 1_000) {
    rows.push(
      ...(await db
        .select({
          id: forecasts.providerEventId,
          outcome: forecasts.outcomeIndex,
          bps: forecasts.agentProbabilityBps,
          ref: forecasts.referenceBookBps,
          snapshot: forecasts.inputsSnapshot,
        })
        .from(forecasts)
        .where(
          and(
            eq(forecasts.source, SCHEDULE_SHADOW_SOURCE),
            eq(forecasts.modelVersion, version),
            inArray(forecasts.providerEventId, ids.slice(i, i + 1_000)),
          ),
        )),
    );
  }
  const byGame = new Map<
    string,
    { model: Partial<Record<0 | 1 | 2, number>>; line: Partial<Record<0 | 1 | 2, number | null>> }
  >();
  for (const r of rows) {
    if ((r.snapshot as { checkpoint?: unknown }).checkpoint !== "t24") continue;
    if (r.outcome !== 0 && r.outcome !== 1 && r.outcome !== 2) continue;
    const g = byGame.get(r.id) ?? { model: {}, line: {} };
    g.model[r.outcome] = r.bps / 10_000;
    g.line[r.outcome] = r.ref === null ? null : r.ref / 10_000;
    byGame.set(r.id, g);
  }
  const out: ScoredGame[] = [];
  for (const [id, g] of byGame) {
    const f = finals.get(id);
    const home = g.model[0];
    const away = g.model[1];
    if (!f || home === undefined || away === undefined) continue;
    const draw = g.model[2];
    const model: Probs = { home, away, ...(draw !== undefined ? { draw } : {}) };
    const lh = g.line[0];
    const la = g.line[1];
    const ld = g.line[2];
    const line: Probs | null =
      lh == null || la == null || (draw !== undefined && ld == null)
        ? null
        : { home: lh, away: la, ...(draw !== undefined ? { draw: ld as number } : {}) };
    out.push({ model, line, result: resultOf(f.homeScore, f.awayScore) });
  }
  return out;
}

/** Every game this version has recorded, finished or not, and the latest row. */
async function recorded(
  version: string,
): Promise<{ games: number; t1: number; latest: string | null }> {
  const [r] = await db
    .select({
      games: countDistinct(forecasts.providerEventId),
      t1: sql<string>`count(distinct ${forecasts.providerEventId}) filter (where ${forecasts.inputsSnapshot}->>'checkpoint' = 't1')`,
      latest: sql<string | null>`max(${forecasts.createdAt})::text`,
    })
    .from(forecasts)
    .where(and(eq(forecasts.source, SCHEDULE_SHADOW_SOURCE), eq(forecasts.modelVersion, version)));
  // An aggregate always returns one row; Postgres sends a count as text.
  return { games: r.games, t1: Number(r.t1), latest: r.latest };
}

const n3 = (x: number | null): string => (x === null ? "–" : x.toFixed(4));

function row(id: string, kind: string, s: LeagueScore): string {
  const diff = s.diff
    ? `${s.diff.mean.toFixed(4)} [${s.diff.lo.toFixed(4)}, ${s.diff.hi.toFixed(4)}]`
    : "–";
  return `| ${id} | ${kind} | ${String(s.games)} | ${n3(s.modelBrier)} | ${String(s.paired)} | ${n3(s.pairedModelBrier)} | ${n3(s.pairedLineBrier)} | ${diff} | ${n3(s.ece)} | ${kind === "prospective" ? s.verdict : "(evidence only)"} |`;
}

async function main(): Promise<void> {
  const only = arg("league", "");
  const out = resolve(arg("out", "../schedule-elo-report"));
  mkdirSync(out, { recursive: true });
  const asOf = new Date().toISOString();
  const json: Record<string, unknown> = {};
  const lines = [
    `# Schedule leagues: shadow Elo report`,
    ``,
    `As of ${asOf}. Rule ${RULE_VERSION}: prospective 24 h forecasts only; at least 300 paired games, model minus line Brier interval entirely below zero, calibration error at most 0.03. Nothing is promoted by this report.`,
    ``,
    `| League | Kind | Games | Model Brier | Paired | Model Brier (paired) | Line Brier (paired) | Model − line [95%] | ECE | Verdict |`,
    `|---|---|---:|---:|---:|---:|---:|---|---:|---|`,
  ];
  for (const { league, params } of shadowLeagues()) {
    if (only && league.leagueId !== only) continue;
    const version = scheduleEloVersion(league.leagueId, params);
    const finals = await storedFinals(league.leagueId);
    const back = backtestLeague(finals, params);
    const backScore = scoreLeague(back.scored);
    const pros = scoreLeague(await prospective(version, new Map(finals.map((f) => [f.id, f]))));
    const rec = await recorded(version);
    lines.push(
      row(league.leagueId, "prospective", pros),
      row(league.leagueId, "backtest", backScore),
    );
    json[league.leagueId] = {
      version,
      storedFinals: finals.length,
      firstFinal: finals[0] ? new Date(finals[0].startsAt * 1000).toISOString() : null,
      backtest: { ...backScore, skipped: back.skipped },
      prospective: pros,
      recorded: rec,
    };
    console.log(
      `${league.leagueId}: ${String(rec.games)} games recorded (${String(rec.t1)} at 1 h, latest ${rec.latest ?? "none"}); ${String(finals.length)} finals; backtest ${String(backScore.games)} games (${String(backScore.paired)} with a line); prospective ${String(pros.games)} → ${pros.verdict}`,
    );
  }
  writeFileSync(join(out, "report.md"), `${lines.join("\n")}\n`);
  writeFileSync(
    join(out, "report.json"),
    `${JSON.stringify({ asOf, rule: RULE_VERSION, leagues: json }, null, 2)}\n`,
  );
  console.log(`written: ${out}`);
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });

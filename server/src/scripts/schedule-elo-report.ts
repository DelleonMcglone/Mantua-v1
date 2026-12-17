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
import {
  and,
  asc,
  countDistinct,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { db } from "../db/client.ts";
import { forecasts } from "../db/schema/forecasts.ts";
import { events, leagues } from "../db/schema/markets.ts";
import { scheduleEloVersion } from "../lib/forecast/schedule-elo/model.ts";
import {
  type BacktestFinal,
  type LeagueScore,
  type Probs,
  RULE_VERSION,
  backtestLeague,
  resultOf,
  scoreLeague,
} from "../lib/forecast/schedule-elo/report.ts";
import { SCHEDULE_SHADOW_SOURCE, shadowLeagues } from "../lib/forecast/schedule-elo/shadow.ts";
import { scheduleEloV2Version } from "../lib/forecast/schedule-elo/history.ts";
import { regulationResultUnknown } from "../lib/forecast/schedule-elo/regulation.ts";
import { eventLineHistory } from "../db/schema/event-lines.ts";
import { lineCoverage } from "../lib/schedule/line-history.ts";
import {
  type DatedGame,
  RULE_V2_VERSION,
  scoreLeaguesV2,
} from "../lib/forecast/schedule-elo/rule-v2.ts";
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
      finalDetail: events.finalDetail,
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
  // Audit A-4: a soccer game decided after 90 minutes has no stored
  // settling result; it is left out of every score.
  return rows
    .filter((r) => !regulationResultUnknown(leagueId, r.finalDetail))
    .map((r) => ({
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
): Promise<DatedGame[]> {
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
  const out: DatedGame[] = [];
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
    out.push({
      model,
      line,
      result: resultOf(f.homeScore, f.awayScore),
      day: new Date(f.startsAt * 1000).toISOString().slice(0, 10),
    });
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
  const ruleV2Input = new Map<string, DatedGame[]>();
  for (const { league, params } of shadowLeagues()) {
    if (only && league.leagueId !== only) continue;
    const version = scheduleEloVersion(league.leagueId, params);
    const versionV2 = scheduleEloV2Version(league.leagueId, params);
    const finals = await storedFinals(league.leagueId);
    const back = backtestLeague(finals, params);
    const backScore = scoreLeague(back.scored);
    const byId = new Map(finals.map((f) => [f.id, f]));
    const prosGames = await prospective(version, byId);
    const pros = scoreLeague(prosGames);
    const rec = await recorded(version);
    const prosV2Games = await prospective(versionV2, byId);
    const prosV2 = scoreLeague(prosV2Games);
    const recV2 = await recorded(versionV2);
    // Rule v2 judges each model version as its own claim.
    ruleV2Input.set(`${league.leagueId} v1`, prosGames);
    ruleV2Input.set(`${league.leagueId} v2`, prosV2Games);
    lines.push(
      row(league.leagueId, "prospective", pros),
      row(league.leagueId, "prospective v2", prosV2),
      row(league.leagueId, "backtest", backScore),
    );
    json[league.leagueId] = {
      version,
      storedFinals: finals.length,
      firstFinal: finals[0] ? new Date(finals[0].startsAt * 1000).toISOString() : null,
      backtest: { ...backScore, skipped: back.skipped },
      prospective: pros,
      recorded: rec,
      v2: { version: versionV2, prospective: prosV2, recorded: recV2 },
    };
    console.log(
      `${league.leagueId}: ${String(rec.games)} games recorded (${String(rec.t1)} at 1 h, latest ${rec.latest ?? "none"}); ${String(finals.length)} finals; backtest ${String(backScore.games)} games (${String(backScore.paired)} with a line); prospective ${String(pros.games)} → ${pros.verdict}`,
    );
  }
  // Audit A-3: how early and how widely each league's lines were read.
  lines.push(
    ``,
    `## Line coverage (stored line history)`,
    ``,
    `| League | Games | With opening line | Books per game | Last line read before start, hours (median, min, max) |`,
    `|---|---:|---:|---:|---|`,
  );
  const coverage: Record<string, unknown> = {};
  for (const { league } of shadowLeagues()) {
    if (only && league.leagueId !== only) continue;
    const hist = await db
      .select({
        providerEventId: eventLineHistory.providerEventId,
        book: eventLineHistory.book,
        kind: eventLineHistory.kind,
        readAt: eventLineHistory.readAt,
        startsAt: eventLineHistory.startsAt,
      })
      .from(eventLineHistory)
      .where(
        and(
          eq(eventLineHistory.leagueSlug, league.leagueId),
          lte(eventLineHistory.startsAt, new Date()),
        ),
      );
    const c = lineCoverage(hist);
    coverage[league.leagueId] = c;
    const h = (x: number | null) => (x === null ? "–" : x.toFixed(1));
    lines.push(
      `| ${league.leagueId} | ${String(c.games)} | ${String(c.withOpen)} | ${c.booksPerGame === null ? "–" : c.booksPerGame.toFixed(2)} | ${h(c.medianLeadHours)} (${h(c.minLeadHours)}, ${h(c.maxLeadHours)}) |`,
    );
  }
  json["lineCoverage"] = coverage;

  // Audit A-5: rule v2, decided 2026-12-17 before any league had a
  // paired game under it. Holm runs over every (league, version) claim.
  const v2 = scoreLeaguesV2(ruleV2Input);
  lines.push(
    ``,
    `## Rule ${RULE_V2_VERSION}`,
    ``,
    `At least 300 paired games; model minus line Brier better than the line with a day-resampled one-sided p, Holm-adjusted across every league and version at 0.05; calibration slope interval containing 1 and intercept interval containing 0 (day-resampled). ECE is shown without a threshold.`,
    ``,
    `| League, version | Paired | Model − line [95%, by day] | p | p (Holm) | Slope [95%] | Intercept [95%] | ECE | Verdict |`,
    `|---|---:|---|---:|---:|---|---|---:|---|`,
    ...v2.map((s) => {
      const ci = (v: { value?: number; mean?: number; lo: number; hi: number } | null) =>
        v === null
          ? "–"
          : `${(v.value ?? v.mean ?? 0).toFixed(3)} [${v.lo.toFixed(3)}, ${v.hi.toFixed(3)}]`;
      const p = (x: number | null) => (x === null ? "–" : x.toFixed(3));
      return `| ${s.league} | ${String(s.paired)} | ${ci(s.diff)} | ${p(s.p)} | ${p(s.pHolm)} | ${ci(s.slope)} | ${ci(s.intercept)} | ${n3(s.ece)} | ${s.verdict} |`;
    }),
  );
  json["ruleV2"] = { version: RULE_V2_VERSION, leagues: v2 };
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

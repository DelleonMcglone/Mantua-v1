/**
 * Per-league adversarial audit (read-only), as pre-registered in
 * docs/audits/2026-12-16-per-league-adversarial-audit-protocol.md.
 *   npm run audit:adversarial -w @mantua/server -- [out=<dir>]
 * Reads `events`, `forecasts` (source shadow_league) and `schedule_changes`;
 * writes audit.json and audit.md. Never writes to the database.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { forecasts } from "../db/schema/forecasts.ts";
import { events, leagues } from "../db/schema/markets.ts";
import { scheduleChanges } from "../db/schema/schedule-changes.ts";
import { seededRandom } from "../lib/calibration/random.ts";
import {
  type EloFinal,
  applyFinal,
  forecastGame,
  rateLeague,
  scheduleEloVersion,
} from "../lib/forecast/schedule-elo/model.ts";
import {
  type Probs,
  type Result,
  backtestLeague,
  brier,
  homeEce,
  resultOf,
} from "../lib/forecast/schedule-elo/report.ts";
import { SCHEDULE_SHADOW_SOURCE, shadowLeagues } from "../lib/forecast/schedule-elo/shadow.ts";
import { bootstrapMeanCi } from "../lib/calibration/bootstrap.ts";
import { PROVIDER } from "../lib/schedule/store.ts";
import { arg } from "./odds-shared.ts";

const SEED = 20261216;
const RESAMPLES = 2000;
const MIN_PAIRED = 300;

interface Game {
  id: string;
  /** Unix seconds. */
  startsAt: number;
  day: string;
  model: Probs;
  line: Probs | null;
  result: Result;
  /** Rolling league base rate from earlier games only. */
  base: Probs;
}

const threeWay = (p: Probs) => p.draw !== undefined;
const uniform = (soccer: boolean): Probs =>
  soccer ? { home: 1 / 3, away: 1 / 3, draw: 1 / 3 } : { home: 0.5, away: 0.5 };

function logLoss(p: Probs, r: Result): number | null {
  if (!threeWay(p) && r === 2) return null;
  const q = r === 0 ? p.home : r === 1 ? p.away : (p.draw as number);
  return -Math.log(Math.max(1e-6, q));
}

const mean = (xs: readonly number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;

/** Logistic fit y ~ a + b·logit(p) by Newton's method. */
function calibrationFit(
  rows: readonly { p: number; y: number }[],
): { a: number; b: number } | null {
  if (rows.length < 20) return null;
  const xs = rows.map((r) => {
    const p = Math.min(1 - 1e-6, Math.max(1e-6, r.p));
    return Math.log(p / (1 - p));
  });
  let a = 0;
  let b = 1;
  for (let it = 0; it < 50; it += 1) {
    let g0 = 0,
      g1 = 0,
      h00 = 0,
      h01 = 0,
      h11 = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const z = a + b * xs[i];
      const m = 1 / (1 + Math.exp(-z));
      const w = m * (1 - m);
      g0 += rows[i].y - m;
      g1 += (rows[i].y - m) * xs[i];
      h00 += w;
      h01 += w * xs[i];
      h11 += w * xs[i] * xs[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (!(Math.abs(det) > 1e-12)) return null;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (-h01 * g0 + h00 * g1) / det;
    a += da;
    b += db;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return { a, b };
}

/** Day-clustered bootstrap of any statistic over a set of games. */
function clusterBoot<T>(
  games: readonly Game[],
  stat: (gs: Game[]) => T | null,
  num: (t: T) => number,
): { lo: number; hi: number; draws: number[] } | null {
  const byDay = new Map<string, Game[]>();
  for (const g of games) byDay.set(g.day, [...(byDay.get(g.day) ?? []), g]);
  const days = [...byDay.values()];
  if (days.length < 2) return null;
  const rnd = seededRandom(SEED);
  const draws: number[] = [];
  for (let r = 0; r < RESAMPLES; r += 1) {
    const sample: Game[] = [];
    for (let i = 0; i < days.length; i += 1) sample.push(...days[Math.floor(rnd() * days.length)]);
    const s = stat(sample);
    if (s !== null) draws.push(num(s));
  }
  if (draws.length < RESAMPLES / 2) return null;
  draws.sort((x, y) => x - y);
  const q = (f: number) => draws[Math.min(draws.length - 1, Math.floor(f * draws.length))];
  return { lo: q(0.025), hi: q(0.975), draws };
}

function binaryRows(gs: readonly Game[], pick: (g: Game) => number) {
  return gs
    .filter((g) => threeWay(g.model) || g.result !== 2)
    .map((g) => ({ p: pick(g), y: g.result === 0 ? 1 : 0 }));
}

function favBias(gs: readonly Game[], pick: (g: Game) => Probs | null) {
  const rows = gs.flatMap((g) => {
    const p = pick(g);
    if (!p) return [];
    const favHome = p.home >= p.away;
    const pf = favHome ? p.home : p.away;
    const won = favHome ? g.result === 0 : g.result === 1;
    return [{ pf, won: won ? 1 : 0 }];
  });
  if (rows.length === 0) return null;
  const mp = mean(rows.map((r) => r.pf)) as number;
  const wr = mean(rows.map((r) => r.won)) as number;
  return { n: rows.length, meanFavProb: mp, favWinShare: wr, bias: mp - wr };
}

function reliability(rows: readonly { p: number; y: number }[]) {
  const bins = Array.from({ length: 10 }, (_, i) => ({
    bin: `${String(i * 10)}-${String(i * 10 + 10)}%`,
    n: 0,
    p: 0,
    y: 0,
  }));
  for (const r of rows) {
    const b = bins[Math.max(0, Math.min(9, Math.floor(r.p * 10)))];
    b.n += 1;
    b.p += r.p;
    b.y += r.y;
  }
  return bins
    .filter((b) => b.n > 0)
    .map((b) => ({ bin: b.bin, n: b.n, meanP: b.p / b.n, observed: b.y / b.n }));
}

function evaluate(gs: readonly Game[]) {
  const soccer = gs.some((g) => threeWay(g.model));
  const paired = gs.filter((g) => g.line !== null);
  const bm = (g: Game) => brier(g.model, g.result);
  const bl = (g: Game) => brier(g.line as Probs, g.result);
  const homeRows = binaryRows(gs, (g) => g.model.home);
  const fit = calibrationFit(homeRows);
  const fitCi = clusterBoot(
    gs,
    (s) => calibrationFit(binaryRows(s, (g) => g.model.home)),
    (f) => f.b,
  );
  const diffs = paired.map((g) => bm(g) - bl(g));
  const diffCi = clusterBoot(
    paired,
    (s) => mean(s.map((g) => bm(g) - bl(g))),
    (x) => x,
  );
  const pOneSided =
    diffCi === null
      ? null
      : (diffCi.draws.filter((d) => d >= 0).length + 1) / (diffCi.draws.length + 1);
  const ll = (pick: (g: Game) => Probs) =>
    mean(
      gs.flatMap((g) => {
        const v = logLoss(pick(g), g.result);
        return v === null ? [] : [v];
      }),
    );
  const pairedLl = (pick: (g: Game) => Probs) =>
    mean(
      paired.flatMap((g) => {
        const v = logLoss(pick(g), g.result);
        return v === null ? [] : [v];
      }),
    );
  const mb = mean(paired.map(bm));
  const lb = mean(paired.map(bl));
  return {
    games: gs.length,
    days: new Set(gs.map((g) => g.day)).size,
    brier: {
      model: mean(gs.map(bm)),
      uniform: mean(gs.map((g) => brier(uniform(soccer), g.result))),
      baseRate: mean(gs.map((g) => brier(g.base, g.result))),
    },
    logLoss: {
      model: ll((g) => g.model),
      uniform: ll(() => uniform(soccer)),
      baseRate: ll((g) => g.base),
    },
    paired: {
      games: paired.length,
      days: new Set(paired.map((g) => g.day)).size,
      modelBrier: mb,
      lineBrier: lb,
      brierSkillVsLine: mb !== null && lb !== null && lb > 0 ? 1 - mb / lb : null,
      modelLogLoss: pairedLl((g) => g.model),
      lineLogLoss: pairedLl((g) => g.line as Probs),
      diffMean: mean(diffs),
      diffCiClustered: diffCi ? { lo: diffCi.lo, hi: diffCi.hi } : null,
      diffCiGameLevel: (() => {
        const c = bootstrapMeanCi(diffs);
        return c ? { lo: c.lo, hi: c.hi } : null;
      })(),
      pOneSided,
      lineEce: homeEce(
        binaryRows(paired, (g) => (g.line as Probs).home).map((r) => ({ p: r.p, won: r.y === 1 })),
      ),
      lineFavourite: favBias(paired, (g) => g.line),
    },
    calibration: {
      ece: homeEce(homeRows.map((r) => ({ p: r.p, won: r.y === 1 }))),
      intercept: fit?.a ?? null,
      slope: fit?.b ?? null,
      slopeCiClustered: fitCi ? { lo: fitCi.lo, hi: fitCi.hi } : null,
      reliability: reliability(homeRows),
    },
    favourite: favBias(gs, (g) => g.model),
  };
}

/** Attach the rolling base rate (earlier games only) to games in start order. */
function withBase<T extends { startsAt: number; result: Result }>(
  sorted: readonly T[],
  soccer: boolean,
  all: readonly { startsAt: number; result: Result }[],
): (T & { base: Probs })[] {
  const hist = [...all].sort((a, b) => a.startsAt - b.startsAt);
  let j = 0;
  const c = [1, 1, 1];
  return sorted.map((g) => {
    while (j < hist.length && hist[j].startsAt < g.startsAt) {
      c[hist[j].result] += 1;
      j += 1;
    }
    if (soccer) {
      const t = c[0] + c[1] + c[2];
      return { ...g, base: { home: c[0] / t, away: c[1] / t, draw: c[2] / t } };
    }
    const t = c[0] + c[1];
    return { ...g, base: { home: c[0] / t, away: c[1] / t } };
  });
}

type Evaluation = ReturnType<typeof evaluate>;
interface LeagueOut {
  classification: string;
  data: { settledT24: number };
  prospectiveT24: Evaluation;
  backtestNearClose: Evaluation;
}

const day = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);

async function main(): Promise<void> {
  const out = resolve(arg("out", "../adversarial-audit"));
  mkdirSync(out, { recursive: true });
  const asOf = new Date().toISOString();
  const report: Record<string, unknown> = {};
  const pvals: { league: string; p: number }[] = [];

  for (const { league, params } of shadowLeagues()) {
    const id = league.leagueId;
    const soccer = params.drawRate !== undefined;
    const version = scheduleEloVersion(id, params);
    const rows = await db
      .select({
        id: events.providerEventId,
        startsAt: events.startsAt,
        status: events.status,
        home: events.homeTeamKey,
        away: events.awayTeamKey,
        homeScore: events.homeScore,
        awayScore: events.awayScore,
        neutral: events.neutralSite,
        seasonType: events.seasonType,
        lineHomeBps: events.lineHomeBps,
        lineDrawBps: events.lineDrawBps,
        lineAt: events.lineAt,
        lineBook: events.lineBook,
        finalDetail: events.finalDetail,
      })
      .from(events)
      .innerJoin(leagues, eq(events.leagueId, leagues.id))
      .where(and(eq(leagues.slug, id), eq(events.provider, PROVIDER)))
      .orderBy(asc(events.startsAt));
    const finals = rows.filter(
      (r) =>
        r.status === "final" &&
        r.homeScore !== null &&
        r.awayScore !== null &&
        r.home !== null &&
        r.away !== null &&
        r.seasonType !== "preseason",
    );
    const finalById = new Map(finals.map((r) => [r.id, r]));
    const eloFinals: (EloFinal & { id: string })[] = finals.map((r) => ({
      id: r.id,
      startsAt: Math.floor(r.startsAt.getTime() / 1000),
      home: r.home as string,
      away: r.away as string,
      homeScore: r.homeScore as number,
      awayScore: r.awayScore as number,
      neutral: r.neutral === true,
    }));
    const resultsAll = eloFinals.map((f) => ({
      startsAt: f.startsAt,
      result: resultOf(f.homeScore, f.awayScore),
    }));

    // --- integrity: backtest lines (L4), soccer extra time (L6), books
    const withLine = finals.filter((r) => r.lineHomeBps !== null);
    const l4 = withLine.filter(
      (r) => r.lineAt !== null && r.lineAt.getTime() >= r.startsAt.getTime(),
    ).length;
    const lineLeadMin = withLine
      .filter((r) => r.lineAt !== null)
      .map((r) => (r.startsAt.getTime() - (r.lineAt as Date).getTime()) / 60_000)
      .sort((a, b) => a - b);
    const books = [...new Set(withLine.map((r) => r.lineBook ?? "(none)"))];
    const extraTime = soccer
      ? finals.filter((r) => r.finalDetail !== null && /AET|Pen|ET/i.test(r.finalDetail)).length
      : 0;
    const extraTimeOutcomeChanged = soccer
      ? finals.filter(
          (r) =>
            r.finalDetail !== null && /AET/i.test(r.finalDetail) && r.homeScore !== r.awayScore,
        ).length
      : 0;

    // --- backtest (evidence only; line is near-close)
    const back = backtestLeague(
      eloFinals.map((f) => ({
        ...f,
        lineHomeBps: finalById.get(f.id)?.lineHomeBps ?? null,
        lineDrawBps: finalById.get(f.id)?.lineDrawBps ?? null,
      })),
      params,
    );
    // backtestLeague drops games without a forecast; re-attach ids by replaying the same order.
    const forecastable: { id: string; startsAt: number }[] = [];
    {
      const sorted = [...eloFinals].sort((a, b) => a.startsAt - b.startsAt);
      const ratings = rateLeague([], params);
      let i = 0;
      while (i < sorted.length) {
        const at = sorted[i].startsAt;
        const batch = [] as typeof sorted;
        while (i < sorted.length && sorted[i].startsAt === at) batch.push(sorted[i++]);
        for (const g of batch)
          if (forecastGame(ratings, g.home, g.away, g.neutral, g.startsAt, params))
            forecastable.push({ id: g.id, startsAt: g.startsAt });
        // fold exactly as the backtest does
        for (const g of batch) applyFinal(ratings, g, params);
      }
    }
    const backGames: Game[] = withBase(
      back.scored.map((s, k) => ({
        ...s,
        id: forecastable[k].id,
        startsAt: forecastable[k].startsAt,
        day: day(forecastable[k].startsAt),
      })),
      soccer,
      resultsAll,
    );

    // --- prospective rows
    const frows = await db
      .select({
        id: forecasts.providerEventId,
        outcome: forecasts.outcomeIndex,
        bps: forecasts.agentProbabilityBps,
        ref: forecasts.referenceBookBps,
        snapshot: forecasts.inputsSnapshot,
        createdAt: forecasts.createdAt,
        eventStartsAt: forecasts.eventStartsAt,
      })
      .from(forecasts)
      .where(
        and(eq(forecasts.source, SCHEDULE_SHADOW_SOURCE), eq(forecasts.modelVersion, version)),
      );
    const startById = new Map(rows.map((r) => [r.id, r.startsAt]));
    let l1 = 0,
      l2 = 0,
      l7 = 0;
    const seen = new Set<string>();
    const perCp = new Map<
      string,
      {
        cp: string;
        createdAt: Date;
        model: Partial<Record<number, number>>;
        line: Partial<Record<number, number | null>>;
        snap: Record<string, unknown>;
      }
    >();
    for (const r of frows) {
      const snap = r.snapshot as Record<string, unknown>;
      const cp = String(snap.checkpoint);
      const key = `${r.id}|${cp}|${String(r.outcome)}`;
      if (seen.has(key)) l7 += 1;
      seen.add(key);
      const cur = startById.get(r.id);
      if (r.createdAt >= r.eventStartsAt || (cur && r.createdAt >= cur)) l1 += 1;
      const lf = typeof snap.latestFinalAt === "string" ? new Date(snap.latestFinalAt) : null;
      if (lf && lf >= r.createdAt) l2 += 1;
      const g = perCp.get(`${r.id}|${cp}`) ?? {
        cp,
        createdAt: r.createdAt,
        model: {},
        line: {},
        snap,
      };
      g.model[r.outcome] = r.bps / 10_000;
      g.line[r.outcome] = r.ref === null ? null : r.ref / 10_000;
      perCp.set(`${r.id}|${cp}`, g);
    }
    // L3 replay on every recorded game/checkpoint
    let l3Match = 0,
      l3Lag = 0,
      l3Defect = 0;
    const l3Examples: unknown[] = [];
    for (const [key, g] of perCp) {
      const [gid] = key.split("|");
      const ev = rows.find((r) => r.id === gid);
      if (!ev || !ev.home || !ev.away) continue;
      const created = g.createdAt.getTime() / 1000;
      const prior = eloFinals.filter((f) => f.startsAt <= created);
      const ratings = rateLeague(prior, params);
      const f = forecastGame(
        ratings,
        ev.home,
        ev.away,
        ev.neutral === true,
        Math.floor(ev.startsAt.getTime() / 1000),
        params,
      );
      const recHome = Math.round((g.model[0] ?? NaN) * 10_000);
      const used = Number(g.snap.finalsUsed);
      if (f && f.homeBps === recHome) l3Match += 1;
      else if (prior.length !== used)
        l3Lag += 1; // finals stored after the forecast, or start moved
      else {
        l3Defect += 1;
        if (l3Examples.length < 5)
          l3Examples.push({
            gid,
            cp: g.cp,
            recorded: recHome,
            replay: f?.homeBps ?? null,
            finalsUsed: used,
            prior: prior.length,
          });
      }
    }
    // L5 schedule changes after the row
    const changes = await db
      .select()
      .from(scheduleChanges)
      .where(eq(scheduleChanges.leagueSlug, id));
    const firstRow = new Map<string, Date>();
    for (const r of frows) {
      const d = firstRow.get(r.id);
      if (!d || r.createdAt < d) firstRow.set(r.id, r.createdAt);
    }
    const l5 = new Set(
      changes
        .filter((c) => {
          const d = firstRow.get(c.providerEventId);
          return d !== undefined && c.detectedAt > d;
        })
        .map((c) => c.providerEventId),
    ).size;

    const prospectiveFor = (cp: string): Game[] => {
      const gs: {
        id: string;
        startsAt: number;
        day: string;
        model: Probs;
        line: Probs | null;
        result: Result;
      }[] = [];
      for (const [key, g] of perCp) {
        if (g.cp !== cp) continue;
        const gid = key.split("|")[0];
        const f = finalById.get(gid);
        if (!f || g.model[0] === undefined || g.model[1] === undefined) continue;
        const draw = g.model[2];
        const model: Probs = {
          home: g.model[0],
          away: g.model[1],
          ...(draw !== undefined ? { draw } : {}),
        };
        const lh = g.line[0],
          la = g.line[1],
          ld = g.line[2];
        const line: Probs | null =
          lh == null || la == null || (draw !== undefined && ld == null)
            ? null
            : { home: lh, away: la, ...(draw !== undefined ? { draw: ld as number } : {}) };
        const s = Math.floor(f.startsAt.getTime() / 1000);
        gs.push({
          id: gid,
          startsAt: s,
          day: day(s),
          model,
          line,
          result: resultOf(f.homeScore as number, f.awayScore as number),
        });
      }
      gs.sort((a, b) => a.startsAt - b.startsAt);
      return withBase(gs, soccer, resultsAll);
    };
    const p24 = prospectiveFor("t24");
    const p1 = prospectiveFor("t1");
    const e24 = evaluate(p24);

    const integrity = {
      l1,
      l2,
      l3: { match: l3Match, lagExplained: l3Lag, defect: l3Defect, examples: l3Examples },
      l4,
      l5,
      l7,
      extraTime,
      extraTimeOutcomeChanged,
    };
    const defect = l1 + l2 + l3Defect + l7 > 0;
    let cls: string;
    if (defect) cls = "Not eligible for evaluation";
    else if (e24.paired.games < MIN_PAIRED) cls = "Inconclusive";
    else cls = "pending-holm";
    if (cls === "pending-holm" && e24.paired.pOneSided !== null)
      pvals.push({ league: id, p: e24.paired.pOneSided });

    report[id] = {
      version,
      data: {
        storedFinals: finals.length,
        firstFinal: finals[0]?.startsAt.toISOString() ?? null,
        finalsWithLine: withLine.length,
        firstLineGame: withLine[0]?.startsAt.toISOString() ?? null,
        lineBooks: books,
        lineLeadMinutes: lineLeadMin.length
          ? {
              min: lineLeadMin[0],
              median: lineLeadMin[Math.floor(lineLeadMin.length / 2)],
              max: lineLeadMin[lineLeadMin.length - 1],
            }
          : null,
        recordedRows: frows.length,
        recordedGames: new Set(frows.map((r) => r.id)).size,
        settledT24: p24.length,
        settledT1: p1.length,
        backtestSkippedMinGames: back.skipped,
      },
      integrity,
      prospectiveT24: e24,
      prospectiveT1: evaluate(p1),
      backtestNearClose: evaluate(backGames),
      classification: cls,
    };
    console.log(
      `${id}: finals ${String(finals.length)}, recorded ${String(frows.length)} rows, settled t24 ${String(p24.length)} (paired ${String(e24.paired.games)}), integrity ${JSON.stringify(integrity)}, ${cls}`,
    );
  }

  // Holm across leagues that reached the minimum (family: 16 leagues).
  const m = 16;
  const sorted = [...pvals].sort((a, b) => a.p - b.p);
  let stop = false;
  sorted.forEach((x, k) => {
    const adj = Math.min(1, x.p * (m - k));
    const L = report[x.league] as Record<string, unknown> & {
      prospectiveT24: ReturnType<typeof evaluate>;
    };
    const e = L.prospectiveT24;
    const sig = !stop && adj < 0.05;
    if (!sig) stop = true;
    const ok =
      sig &&
      e.paired.diffCiClustered !== null &&
      e.paired.diffCiClustered.hi < 0 &&
      e.calibration.ece !== null &&
      e.calibration.ece <= 0.03 &&
      e.calibration.slopeCiClustered !== null &&
      e.calibration.slopeCiClustered.lo <= 1 &&
      e.calibration.slopeCiClustered.hi >= 1;
    L.holmAdjustedP = adj;
    L.classification = ok ? "Validated" : "Failed";
  });

  writeFileSync(
    join(out, "audit.json"),
    `${JSON.stringify({ asOf, protocol: "docs/audits/2026-12-16-per-league-adversarial-audit-protocol.md", leagues: report }, null, 2)}\n`,
  );
  const f4 = (x: number | null | undefined) => (x === null || x === undefined ? "–" : x.toFixed(4));
  const md = [
    `# Adversarial audit data, ${asOf}`,
    "",
    "| League | Class | t24 settled | paired | model−line [clustered 95%] | BSS vs line | back n | back Brier model/base/uniform | back paired | back ECE | back slope |",
    "|---|---|---:|---:|---|---:|---:|---|---:|---:|---:|",
  ];
  for (const [id, raw] of Object.entries(report)) {
    const v = raw as LeagueOut;
    const p = v.prospectiveT24.paired;
    const b = v.backtestNearClose;
    const ci = p.diffCiClustered
      ? ` [${f4(p.diffCiClustered.lo)}, ${f4(p.diffCiClustered.hi)}]`
      : "";
    md.push(
      `| ${id} | ${v.classification} | ${String(v.data.settledT24)} | ${String(p.games)} | ${f4(p.diffMean)}${ci} | ${f4(p.brierSkillVsLine)} | ${String(b.games)} | ${f4(b.brier.model)} / ${f4(b.brier.baseRate)} / ${f4(b.brier.uniform)} | ${String(b.paired.games)} | ${f4(b.calibration.ece)} | ${f4(b.calibration.slope)} |`,
    );
  }
  writeFileSync(join(out, "audit.md"), `${md.join("\n")}\n`);
  console.log(`written: ${out}`);
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });

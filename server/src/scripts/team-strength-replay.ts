/**
 * Task 085 — the team-strength replay: Candidate 1 (Elo) and Candidate 2
 * (opponent-adjusted efficiency) against the unchanged legacy independent
 * model and the closing no-vig line, chronologically.
 *
 *   npm run team-strength:replay -- [pbpDir=/path/with/pbpYYYY.csv] [holdoutWeeks=1-8]
 *
 * Train 2024 → select hyperparameters on 2025 → evaluate ONCE on 2026
 * (weeks 1–8 played as of this run). Every feature of a game comes from
 * games dated before it (snapshot.ts); prior-season ratings come from the
 * previous season's Elo, regressed. Inputs: nflverse schedules (scores,
 * closing moneylines) and nflverse play-by-play (EPA). No market input
 * reaches any candidate; the market appears only as the benchmark and in
 * the separate market-anchored calibration path. Offline only.
 */

import { gunzipSync } from "node:zlib";
import { readFileSync, existsSync } from "node:fs";
import { candidateGrid, type BlendPair } from "../lib/forecast/calibration-blend.ts";
import { DEFAULT_ELO, regressToMean, runElo, type EloParams } from "../lib/forecast/elo.ts";
import {
  NFLVERSE_GAMES_URL,
  nflverseToGameRow,
  parseNflverseGames,
  type NflverseGame,
} from "../lib/forecast/nflverse.ts";
import { reconstructSeason } from "../lib/forecast/reconstruct.ts";
import {
  fitEfficiency,
  matchupFeatures,
  predictHomeBps,
  type EfficiencyFit,
  type TrainingGame,
} from "../lib/forecast/team-strength/efficiency-model.ts";
import { parsePbp, type TeamGameLine } from "../lib/forecast/team-strength/pbp.ts";
import { buildSnapshot, type AdjustmentParams } from "../lib/forecast/team-strength/snapshot.ts";

const arg = (k: string, d: string): string =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const fmt = (n: number | null, d = 4) => (n === null ? "—" : n.toFixed(d));
const INGESTED_AT = new Date().toISOString();

type Row = ReturnType<typeof nflverseToGameRow> & {
  gameDate: string;
  closingHomeBps: number | null;
};
interface Forecast {
  id: string;
  week: number;
  p: number;
  y: 0 | 1;
  closing: number | null;
  home: string;
  away: string;
}

async function loadText(url: string, local?: string): Promise<string> {
  if (local && existsSync(local)) return readFileSync(local, "utf8");
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${url}: ${String(res.status)}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return url.endsWith(".gz") ? gunzipSync(buf).toString("utf8") : buf.toString("utf8");
}

const toDate = (ms: number) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));

function seasonRows(all: NflverseGame[], season: number): Row[] {
  return all
    .filter((g) => g.season === season && g.homeScore !== null)
    .map((g) => ({
      ...nflverseToGameRow(g),
      gameDate: toDate(g.kickoffMs),
      closingHomeBps: g.closingHomeBps,
    }))
    .sort((a, b) => a.startsAt - b.startsAt);
}

// ─── scoring ────────────────────────────────────────────────────────────────
const brier = (f: readonly Forecast[]) =>
  f.length ? f.reduce((s, x) => s + (x.p - x.y) ** 2, 0) / f.length : null;
const logLoss = (f: readonly Forecast[]) =>
  f.length
    ? f.reduce(
        (s, x) =>
          s - (x.y === 1 ? Math.log(Math.max(1e-6, x.p)) : Math.log(Math.max(1e-6, 1 - x.p))),
        0,
      ) / f.length
    : null;
const accuracy = (f: readonly Forecast[]) => {
  const picks = f.filter((x) => x.p !== 0.5);
  return picks.length ? picks.filter((x) => x.p > 0.5 === (x.y === 1)).length / picks.length : null;
};
const homeResidual = (f: readonly Forecast[]) =>
  f.length ? f.reduce((s, x) => s + (x.p - x.y), 0) / f.length : null;
function bins(f: readonly Forecast[]): string {
  const b = [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1.01];
  return b
    .slice(0, -1)
    .map((lo, i) => {
      const hi = b[i + 1];
      const xs = f.filter((x) => x.p >= lo && x.p < hi);
      return xs.length
        ? `${(lo * 100).toFixed(0)}–${(Math.min(1, hi) * 100).toFixed(0)}%: n ${String(xs.length)}, pred ${(100 * (xs.reduce((s, x) => s + x.p, 0) / xs.length)).toFixed(0)}%, won ${(100 * (xs.filter((x) => x.y === 1).length / xs.length)).toFixed(0)}%`
        : null;
    })
    .filter((s): s is string => s !== null)
    .join("; ");
}
/** Seeded bootstrap on the paired per-game Brier difference a − b. */
function bootstrapDiff(
  a: readonly Forecast[],
  b: readonly Forecast[],
  n = 2000,
): { mean: number; lo: number; hi: number } | null {
  const bm = new Map(b.map((x) => [x.id, x]));
  const d = a
    .filter((x) => bm.has(x.id))
    .map((x) => (x.p - x.y) ** 2 - ((bm.get(x.id) as Forecast).p - x.y) ** 2);
  if (d.length < 2) return null;
  let seed = 20261103;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const means: number[] = [];
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    for (let j = 0; j < d.length; j += 1) s += d[Math.floor(rnd() * d.length)];
    means.push(s / d.length);
  }
  means.sort((x, y) => x - y);
  return {
    mean: d.reduce((s, x) => s + x, 0) / d.length,
    lo: means[Math.floor(0.025 * n)],
    hi: means[Math.floor(0.975 * n)],
  };
}
function line(
  label: string,
  f: readonly Forecast[],
  vs?: readonly Forecast[],
  mkt?: readonly Forecast[],
): string {
  const fav = f.filter((x) => x.closing !== null && x.closing > 5000);
  const ci = vs ? bootstrapDiff(f, vs) : null;
  const cm = mkt ? bootstrapDiff(f, mkt) : null;
  return `| ${label} | ${String(f.length)} | ${fmt(brier(f))} | ${fmt(logLoss(f))} | ${fmt(accuracy(f), 3)} | ${fmt(homeResidual(f), 3)} | ${fmt(brier(fav))} (${String(fav.length)}) | ${ci ? `${fmt(ci.mean)} [${fmt(ci.lo)}, ${fmt(ci.hi)}]` : "—"} | ${cm ? `${fmt(cm.mean)} [${fmt(cm.lo)}, ${fmt(cm.hi)}]` : "—"} |`;
}
const HEADER =
  "| Model | n | Brier | Log loss | Accuracy | Home residual | Brier, home favourites (n) | Δ Brier vs legacy [95%] | Δ Brier vs closing [95%] |\n|---|---|---|---|---|---|---|---|---|";

// ─── candidates ─────────────────────────────────────────────────────────────
const outcome = (r: Row): 0 | 1 | null =>
  r.final && r.homeScore !== r.awayScore ? (r.homeScore > r.awayScore ? 1 : 0) : null;
function asForecasts(rows: Row[], p: (r: Row) => number | null): Forecast[] {
  const out: Forecast[] = [];
  for (const r of rows) {
    const y = outcome(r);
    const x = p(r);
    if (y === null || x === null) continue;
    out.push({
      id: r.id,
      week: r.week,
      p: x,
      y,
      closing: r.closingHomeBps,
      home: r.home,
      away: r.away,
    });
  }
  return out;
}
function eloSeason(rows: Row[], seed: Map<string, number>, p: EloParams) {
  const { forecasts, ratings } = runElo(rows, seed, p);
  const byId = new Map(forecasts.map((f) => [f.id, f.homeProbabilityBps / 10_000]));
  return { forecasts: asForecasts(rows, (r) => byId.get(r.id) ?? null), ratings };
}
function efficiencyFeatures(
  rows: Row[],
  lines: TeamGameLine[],
  priors: Map<string, number>,
  season: number,
  adj: AdjustmentParams,
  ablate = {},
) {
  return rows.map((r) => {
    const mk = (team: string, opp: string) =>
      buildSnapshot({
        team,
        opponent: opp,
        season,
        week: r.week,
        seasonType: "REG",
        asOfDate: r.gameDate,
        lines,
        priorRatings: priors,
        ingestedAt: INGESTED_AT,
        params: adj,
      });
    return {
      row: r,
      x: matchupFeatures(mk(r.home, r.away), mk(r.away, r.home), r.neutral, ablate),
    };
  });
}
const trainingGames = (feats: { row: Row; x: TrainingGame["x"] }[]): TrainingGame[] =>
  feats
    .filter((f) => f.row.final)
    .map((f) => ({
      x: f.x,
      margin: f.row.homeScore - f.row.awayScore,
      homeWon: f.row.homeScore > f.row.awayScore ? 1 : 0,
    }));
const predict = (fit: EfficiencyFit, feats: { row: Row; x: TrainingGame["x"] }[]) =>
  asForecasts(
    feats.map((f) => f.row),
    (r) => {
      const f = feats.find((z) => z.row.id === r.id);
      return f ? predictHomeBps(fit, f.x) / 10_000 : null;
    },
  );

async function main(): Promise<void> {
  const pbpDir = arg("pbpDir", "");
  const csv = await loadText(NFLVERSE_GAMES_URL);
  const seasons = [2023, 2024, 2025, 2026];
  const rowsBy = new Map(seasons.map((s) => [s, seasonRows(parseNflverseGames(csv, s), s)]));
  const pbp = new Map<number, TeamGameLine[]>();
  for (const s of [2024, 2025, 2026]) {
    const local = pbpDir ? `${pbpDir}/pbp${String(s)}.csv` : undefined;
    pbp.set(
      s,
      parsePbp(
        await loadText(
          `https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_${String(s)}.csv.gz`,
          local,
        ),
      ),
    );
  }
  const [hw0, hw1] = arg("holdoutWeeks", "1-8").split("-").map(Number) as [number, number];
  const holdoutRows = (rowsBy.get(2026) as Row[]).filter((r) => r.week >= hw0 && r.week <= hw1);
  const R = (s: number) => rowsBy.get(s) as Row[];

  console.log(
    "# Team-strength candidates — train 2024, select 2025, holdout 2026 weeks " +
      `${String(hw0)}–${String(hw1)}` +
      "\n",
  );
  console.log(
    `Games: 2024 ${String(R(2024).length)}, 2025 ${String(R(2025).length)}, 2026 holdout ${String(holdoutRows.length)}. Play-by-play lines: ${[2024, 2025, 2026].map((s) => `${String(s)} ${String(pbp.get(s)?.length ?? 0)}`).join(", ")}. Inputs dated before each game only; priors = previous season's Elo, regressed.\n`,
  );

  // Candidate 1 — Elo: grid on 2025, seeded through 2023 → 2024 → 2025.
  const eloGrid: EloParams[] = [];
  for (const k of [12, 20, 28])
    for (const home of [35, 55, 75])
      for (const carry of [0.5, 2 / 3, 0.8])
        eloGrid.push({ k, home, carry, base: 1500, mov: true });
  let bestElo = { p: DEFAULT_ELO, brier: Number.POSITIVE_INFINITY };
  for (const p of eloGrid) {
    const s23 = eloSeason(R(2023), new Map(), p).ratings;
    const s24 = eloSeason(R(2024), regressToMean(s23, p), p).ratings;
    const v = eloSeason(R(2025), regressToMean(s24, p), p).forecasts;
    const b = brier(v) ?? 1;
    if (b < bestElo.brier) bestElo = { p, brier: b };
  }
  const seed24 = regressToMean(eloSeason(R(2023), new Map(), bestElo.p).ratings, bestElo.p);
  const e24 = eloSeason(R(2024), seed24, bestElo.p);
  const seed25 = regressToMean(e24.ratings, bestElo.p);
  const e25 = eloSeason(R(2025), seed25, bestElo.p);
  const seed26 = regressToMean(e25.ratings, bestElo.p);
  const e26 = eloSeason(holdoutRows, seed26, bestElo.p).forecasts;
  console.log(
    `Candidate 1 (Elo) selected on 2025: K ${String(bestElo.p.k)}, home ${String(bestElo.p.home)}, carry ${bestElo.p.carry.toFixed(2)}, MOV on (validation Brier ${fmt(bestElo.brier)}).`,
  );

  // Candidate 2 — efficiency: fit 2024, select λ and prior plays on 2025, refit 2024+2025, evaluate 2026.
  let bestEff = { lambda: 1, priorPlays: 300, brier: Number.POSITIVE_INFINITY };
  for (const lambda of [0.1, 1, 10])
    for (const priorPlays of [150, 300, 600]) {
      const adj = { priorPlays, iterations: 5 };
      const f24 = efficiencyFeatures(R(2024), pbp.get(2024) as TeamGameLine[], seed24, 2024, adj);
      const fit = fitEfficiency(trainingGames(f24), lambda);
      const f25 = efficiencyFeatures(R(2025), pbp.get(2025) as TeamGameLine[], seed25, 2025, adj);
      const b = brier(predict(fit, f25)) ?? 1;
      if (b < bestEff.brier) bestEff = { lambda, priorPlays, brier: b };
    }
  const adj = { priorPlays: bestEff.priorPlays, iterations: 5 };
  const f24 = efficiencyFeatures(R(2024), pbp.get(2024) as TeamGameLine[], seed24, 2024, adj);
  const f25 = efficiencyFeatures(R(2025), pbp.get(2025) as TeamGameLine[], seed25, 2025, adj);
  const fit = fitEfficiency(trainingGames(f24).concat(trainingGames(f25)), bestEff.lambda);
  const f26 = efficiencyFeatures(holdoutRows, pbp.get(2026) as TeamGameLine[], seed26, 2026, adj);
  const c2 = predict(fit, f26);
  console.log(
    `Candidate 2 (efficiency) selected on 2025: λ ${String(bestEff.lambda)}, prior plays ${String(bestEff.priorPlays)} (validation Brier ${fmt(bestEff.brier)}); refit on 2024+2025: β off ${fit.beta.off.toFixed(2)}, def ${fit.beta.def.toFixed(2)}, prior ${fit.beta.prior.toFixed(3)}, home ${fit.beta.home.toFixed(2)} points; σ ${String(fit.sigma)}.\n`,
  );

  // Legacy, market, combination.
  const legacyById = new Map(
    reconstructSeason(holdoutRows).map((r) => [r.id, r.homeProbabilityBps / 10_000]),
  );
  const legacy = asForecasts(holdoutRows, (r) => legacyById.get(r.id) ?? null);
  const market = asForecasts(holdoutRows, (r) =>
    r.closingHomeBps === null ? null : r.closingHomeBps / 10_000,
  );
  const eloById = new Map(e26.map((f) => [f.id, f.p]));
  const c2ById = new Map(c2.map((f) => [f.id, f.p]));
  const combo = asForecasts(holdoutRows, (r) => {
    const a = eloById.get(r.id);
    const b = c2ById.get(r.id);
    return a !== undefined && b !== undefined ? (a + b) / 2 : null;
  });

  console.log("## Holdout 2026 — forecast evaluation (no market input in any candidate)\n");
  console.log(HEADER);
  console.log(
    line(
      "Legacy independent (venue, record, form; no injuries in replay)",
      legacy,
      undefined,
      market,
    ),
  );
  console.log(line("Candidate 1 — Elo (seeded, regressed)", e26, legacy, market));
  console.log(line("Candidate 2 — opponent-adjusted efficiency", c2, legacy, market));
  console.log(line("Predeclared combination — mean of 1 and 2", combo, legacy, market));
  console.log(line("Closing no-vig line (benchmark)", market, legacy));
  console.log(`\nCalibration, Candidate 2: ${bins(c2)}\nCalibration, legacy: ${bins(legacy)}\n`);

  console.log("## Validation 2025 (selection set) — same models, for the record\n");
  console.log(HEADER);
  const leg25 = new Map(
    reconstructSeason(R(2025)).map((r) => [r.id, r.homeProbabilityBps / 10_000]),
  );
  const legacy25 = asForecasts(R(2025), (r) => leg25.get(r.id) ?? null);
  const market25 = asForecasts(R(2025), (r) =>
    r.closingHomeBps === null ? null : r.closingHomeBps / 10_000,
  );
  const fit24 = fitEfficiency(trainingGames(f24), bestEff.lambda);
  console.log(line("Legacy independent", legacy25, undefined, market25));
  console.log(line("Candidate 1 — Elo", e25.forecasts, legacy25, market25));
  console.log(
    line("Candidate 2 — efficiency (fit on 2024 only)", predict(fit24, f25), legacy25, market25),
  );
  console.log(line("Closing line", market25, legacy25));

  console.log("\n## Ablations on the 2026 holdout (one term removed at a time)\n");
  console.log(HEADER);
  const ab = (label: string, a: Parameters<typeof matchupFeatures>[3]) => {
    const tr = trainingGames(
      efficiencyFeatures(R(2024), pbp.get(2024) as TeamGameLine[], seed24, 2024, adj, a),
    ).concat(
      trainingGames(
        efficiencyFeatures(R(2025), pbp.get(2025) as TeamGameLine[], seed25, 2025, adj, a),
      ),
    );
    const ft = fitEfficiency(tr, bestEff.lambda);
    console.log(
      line(
        `Candidate 2 ${label}`,
        predict(
          ft,
          efficiencyFeatures(holdoutRows, pbp.get(2026) as TeamGameLine[], seed26, 2026, adj, a),
        ),
        c2,
        market,
      ),
    );
  };
  ab("without preseason prior", { prior: true });
  ab("without home term", { home: true });
  ab("without opponent adjustment (raw EPA)", { opponentAdjust: true });
  ab("without efficiency (prior + home only)", { efficiency: true });
  console.log(
    line(
      "Candidate 1 without seed (1500 for all)",
      eloSeason(holdoutRows, new Map(), bestElo.p).forecasts,
      e26,
      market,
    ),
  );
  console.log(
    line(
      "Candidate 1 without home term",
      eloSeason(holdoutRows, seed26, { ...bestElo.p, home: 0 }).forecasts,
      e26,
      market,
    ),
  );
  console.log(
    line(
      "Candidate 1 without MOV multiplier",
      eloSeason(holdoutRows, seed26, { ...bestElo.p, mov: false }).forecasts,
      e26,
      market,
    ),
  );
  console.log(
    "Not applicable to these candidates: point differential, record/form, injury-term ablations (those live in the legacy model; see Tasks 079/083).",
  );

  console.log("\n## Market-anchored calibration path (separate from the candidates)\n");
  const pairs = (f: readonly Forecast[]): BlendPair[] =>
    f
      .filter((x) => x.closing !== null)
      .map((x) => ({
        at: x.week,
        pIndependent: x.p,
        pMarket: (x.closing as number) / 10_000,
        y: x.y,
      }));
  for (const [label, f] of [
    ["legacy", legacy],
    ["Candidate 2", c2],
    ["combination", combo],
  ] as const) {
    const g = candidateGrid(pairs(f), 0.5);
    console.log(
      `${label} added to book-only, chronological half split (${String(g.nTrain)}/${String(g.nTest)}): ` +
        g.rows.map((r) => `w ${String(r.w)} → test ${fmt(r.test.brier)}`).join(", ") +
        `. Recommendation: ${g.recommendationNote}.`,
    );
  }
  console.log(
    "\nCLV and trade simulation: not run here — no timestamped pregame market observations exist for these seasons (closing lines only), and no executable pool quotes.",
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

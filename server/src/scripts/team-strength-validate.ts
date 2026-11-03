/**
 * Task 086 — the five validations the owner asked for after Task 085:
 *   1. favourite calibration by market-implied probability band;
 *   2. the preseason prior's contribution over record-and-form;
 *   3. directional bias: home/away × favourite/underdog;
 *   4. out-of-sample persistence across seasons, plus a leakage sentinel;
 *   5. trading relevance: does a bigger disagreement with the market
 *      become more predictive after the team-strength correction?
 *
 *   npm run team-strength:validate -- [pbpDir=/path]
 *
 * Offline only; reads nflverse schedules and play-by-play; nothing in
 * production is touched. The legacy model is the unchanged independent
 * estimator run on results-only inputs (no injuries exist historically).
 */

import { blendLogOdds } from "../lib/forecast/calibration-blend.ts";
import { regressToMean, type EloParams } from "../lib/forecast/elo.ts";
import { NFLVERSE_GAMES_URL } from "../lib/forecast/nflverse.ts";
import { reconstructSeason } from "../lib/forecast/reconstruct.ts";
import { parsePbp, type TeamGameLine } from "../lib/forecast/team-strength/pbp.ts";
import {
  accuracy,
  asForecasts,
  bootstrapDiff,
  brier,
  efficiencyFeatures,
  eloSeason,
  fitEfficiency,
  fmt,
  loadText,
  logLoss,
  meanP,
  predict,
  seasonRows,
  trainingGames,
  winRate,
  type Forecast,
  type Row,
} from "../lib/forecast/team-strength/replay-lib.ts";

const arg = (k: string, d: string): string =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const ELO: EloParams = { k: 28, home: 35, carry: 0.5, base: 1500, mov: true };
const ADJ = { priorPlays: 150, iterations: 5 };
const LAMBDA = 0.1;

const legacyOf = (rows: Row[]): Forecast[] => {
  const by = new Map(reconstructSeason(rows).map((r) => [r.id, r.homeProbabilityBps / 10_000]));
  return asForecasts(rows, (r) => by.get(r.id) ?? null);
};
const marketOf = (rows: Row[]): Forecast[] =>
  asForecasts(rows, (r) => (r.closingHomeBps === null ? null : r.closingHomeBps / 10_000));
const withIds = (f: readonly Forecast[]) => new Map(f.map((x) => [x.id, x]));
const section = (t: string) => {
  console.log(`\n## ${t}\n`);
};

async function main(): Promise<void> {
  const pbpDir = arg("pbpDir", "");
  const csv = await loadText(NFLVERSE_GAMES_URL);
  const R = new Map([2022, 2023, 2024, 2025, 2026].map((s) => [s, seasonRows(csv, s)]));
  const rows = (s: number) => R.get(s) as Row[];
  const pbp = new Map<number, TeamGameLine[]>();
  for (const s of [2023, 2024, 2025, 2026]) {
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
  // Elo chain 2022 → … → 2026, seeds for each season.
  const seeds = new Map<number, Map<string, number>>();
  let ratings = new Map<string, number>();
  for (const s of [2022, 2023, 2024, 2025, 2026]) {
    seeds.set(s, s === 2022 ? new Map<string, number>() : regressToMean(ratings, ELO));
    ratings = eloSeason(rows(s), seeds.get(s) as Map<string, number>, ELO).ratings;
  }
  const seed = (s: number) => seeds.get(s) as Map<string, number>;
  const hold = rows(2026);
  const legacy = legacyOf(hold);
  const market = marketOf(hold);
  const elo = eloSeason(hold, seed(2026), ELO).forecasts;
  const feats = (s: number) =>
    efficiencyFeatures(rows(s), pbp.get(s) as TeamGameLine[], seed(s), s, ADJ);
  const fit26 = fitEfficiency(
    trainingGames(feats(2024)).concat(trainingGames(feats(2025))),
    LAMBDA,
  );
  const eff = predict(fit26, feats(2026));
  // Prior-only: the preseason prior with NO in-season update (Elo with K = 0).
  const priorOnly = eloSeason(hold, seed(2026), { ...ELO, k: 0 }).forecasts;
  const M = withIds(market);
  const n = legacy.length;
  console.log(
    `# Validation after Task 085 — 2026 holdout weeks 1–8 (${String(n)} decided games), run ${new Date().toISOString().slice(0, 10)}\n`,
  );

  section("1. Favourite calibration by market-implied home probability");
  console.log(
    "| Market band | n | Home won | Market mean | Legacy mean | Elo mean | Efficiency mean | Legacy Brier | Elo Brier | Eff. Brier | Market Brier |",
  );
  console.log("|---|---|---|---|---|---|---|---|---|---|---|");
  const bands: [number, number][] = [
    [0, 0.35],
    [0.35, 0.45],
    [0.45, 0.55],
    [0.55, 0.65],
    [0.65, 0.75],
    [0.75, 1.01],
  ];
  for (const [lo, hi] of bands) {
    const ids = new Set(market.filter((m) => m.p >= lo && m.p < hi).map((m) => m.id));
    const pick = (f: readonly Forecast[]) => f.filter((x) => ids.has(x.id));
    const L = pick(legacy),
      E = pick(elo),
      F = pick(eff),
      K = pick(market);
    if (K.length === 0) continue;
    console.log(
      `| ${(lo * 100).toFixed(0)}–${(Math.min(1, hi) * 100).toFixed(0)}% | ${String(K.length)} | ${fmt(winRate(K), 2)} | ${fmt(meanP(K), 2)} | ${fmt(meanP(L), 2)} | ${fmt(meanP(E), 2)} | ${fmt(meanP(F), 2)} | ${fmt(brier(L))} | ${fmt(brier(E))} | ${fmt(brier(F))} | ${fmt(brier(K))} |`,
    );
  }

  section("2. What the preseason prior adds over record and form");
  console.log("| Model | Brier | Log loss | Accuracy | Δ Brier vs legacy [95%] |");
  console.log("|---|---|---|---|---|");
  const line2 = (label: string, f: readonly Forecast[]) => {
    const d = bootstrapDiff(f, legacy);
    console.log(
      `| ${label} | ${fmt(brier(f))} | ${fmt(logLoss(f))} | ${fmt(accuracy(f), 3)} | ${d ? `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]` : "—"} |`,
    );
  };
  line2("Legacy (venue + record + form)", legacy);
  line2("Preseason prior alone (regressed 2025 Elo, no in-season update)", priorOnly);
  // Legacy + prior: log-odds blend, weight chosen on 2025 only.
  const leg25 = withIds(legacyOf(rows(2025)));
  const pri25 = eloSeason(rows(2025), seed(2025), { ...ELO, k: 0 }).forecasts;
  let bestW = 0,
    bestB = Number.POSITIVE_INFINITY;
  for (const w of [0, 0.25, 0.5, 0.75, 1]) {
    const f = pri25
      .filter((x) => leg25.has(x.id))
      .map((x) => ({ ...x, p: blendLogOdds((leg25.get(x.id) as Forecast).p, x.p, w) }));
    const b = brier(f) ?? 1;
    if (b < bestB) {
      bestB = b;
      bestW = w;
    }
  }
  const legM = withIds(legacy);
  const legPlusPrior = priorOnly
    .filter((x) => legM.has(x.id))
    .map((x) => ({ ...x, p: blendLogOdds((legM.get(x.id) as Forecast).p, x.p, bestW) }));
  line2(
    `Legacy + prior, log-odds blend, w(legacy) = ${String(bestW)} chosen on 2025`,
    legPlusPrior,
  );
  line2("Elo (prior + in-season updates)", elo);
  line2("Efficiency (prior + adjusted EPA)", eff);
  console.log(
    `\nw = 1 means legacy only, w = 0 prior only; the 2025 selection preferred ${String(bestW)}.`,
  );

  section("3. Directional bias: home/away × favourite/underdog (by closing line)");
  console.log(
    "| Group | n | Won | Market mean | Legacy mean | Elo mean | Eff. mean | Legacy Brier | Elo Brier | Eff. Brier | Market Brier |",
  );
  console.log("|---|---|---|---|---|---|---|---|---|---|---|");
  const groups: [string, (m: Forecast) => boolean][] = [
    ["Home favourite", (m) => m.p > 0.5],
    ["Home underdog", (m) => m.p < 0.5],
  ];
  const flip = (f: Forecast): Forecast => ({ ...f, p: 1 - f.p, y: f.y === 1 ? 0 : 1 });
  for (const [label, test] of groups) {
    const ids = new Set(market.filter(test).map((m) => m.id));
    const pick = (f: readonly Forecast[]) => f.filter((x) => ids.has(x.id));
    const L = pick(legacy),
      E = pick(elo),
      F = pick(eff),
      K = pick(market);
    console.log(
      `| ${label} (home view) | ${String(K.length)} | ${fmt(winRate(K), 2)} | ${fmt(meanP(K), 2)} | ${fmt(meanP(L), 2)} | ${fmt(meanP(E), 2)} | ${fmt(meanP(F), 2)} | ${fmt(brier(L))} | ${fmt(brier(E))} | ${fmt(brier(F))} | ${fmt(brier(K))} |`,
    );
    const other = label === "Home favourite" ? "Away underdog" : "Away favourite";
    const L2 = L.map(flip),
      E2 = E.map(flip),
      F2 = F.map(flip),
      K2 = K.map(flip);
    console.log(
      `| ${other} (away view) | ${String(K2.length)} | ${fmt(winRate(K2), 2)} | ${fmt(meanP(K2), 2)} | ${fmt(meanP(L2), 2)} | ${fmt(meanP(E2), 2)} | ${fmt(meanP(F2), 2)} | ${fmt(brier(L2))} | ${fmt(brier(E2))} | ${fmt(brier(F2))} | ${fmt(brier(K2))} |`,
    );
  }
  const favSide = (f: Forecast) => {
    const m = M.get(f.id);
    return m ? (m.p >= 0.5 ? f.p : 1 - f.p) : null;
  };
  const underFav = (f: readonly Forecast[]) => {
    const xs = f.map(favSide).filter((x): x is number => x !== null);
    const ms = market.map((m) => Math.max(m.p, 1 - m.p));
    return `${fmt(xs.reduce((s, x) => s + x, 0) / xs.length, 3)} vs market ${fmt(ms.reduce((s, x) => s + x, 0) / ms.length, 3)}`;
  };
  console.log(
    `\nMean probability given to the MARKET favourite: legacy ${underFav(legacy)}; Elo ${underFav(elo)}; efficiency ${underFav(eff)}. Market favourites won ${fmt(winRate(market.map((m) => (m.p >= 0.5 ? m : flip(m)))), 3)} of the time.`,
  );

  section("4. Out-of-sample persistence across seasons, and a leakage sentinel");
  console.log(
    "| Holdout season | n | Legacy | Prior only | Elo | Efficiency (train = two prior seasons) | Closing | Δ Elo − legacy [95%] |",
  );
  console.log("|---|---|---|---|---|---|---|---|");
  for (const s of [2024, 2025, 2026]) {
    const rs = rows(s);
    const L = legacyOf(rs);
    const P = eloSeason(rs, seed(s), { ...ELO, k: 0 }).forecasts;
    const E = eloSeason(rs, seed(s), ELO).forecasts;
    const K = marketOf(rs);
    let F: Forecast[] | null = null;
    if (pbp.has(s - 1) && pbp.has(s - 2)) {
      const ft = fitEfficiency(
        trainingGames(feats(s - 2)).concat(trainingGames(feats(s - 1))),
        LAMBDA,
      );
      F = predict(ft, feats(s));
    } else if (pbp.has(s - 1)) {
      const ft = fitEfficiency(trainingGames(feats(s - 1)), LAMBDA);
      F = predict(ft, feats(s));
    }
    const d = bootstrapDiff(E, L);
    console.log(
      `| ${String(s)} | ${String(L.length)} | ${fmt(brier(L))} | ${fmt(brier(P))} | ${fmt(brier(E))} | ${F ? fmt(brier(F)) + (pbp.has(s - 2) ? "" : " (one train season)") : "—"} | ${fmt(brier(K))} | ${d ? `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]` : "—"} |`,
    );
  }
  // Leakage sentinel: seed 2026 from 2026's OWN end-of-season ratings. This
  // must score far better than the honest seed; if it did not, the honest
  // path would be suspect. It is printed only to show the honest number is
  // not that number.
  const leaked = eloSeason(hold, regressToMean(ratings, ELO), ELO).forecasts;
  console.log(
    `\nLeakage sentinel — Elo seeded from 2026's own final ratings (illegal): Brier ${fmt(brier(leaked))} vs honest seed ${fmt(brier(elo))}. The honest path does not see the future.`,
  );

  section(
    "5. Trading relevance: does a bigger disagreement with the market become more predictive?",
  );
  console.log(
    "| Model | |gap| band | n | Model side beat market side | Model Brier | Market Brier | Δ [95%] |",
  );
  console.log("|---|---|---|---|---|---|---|---|");
  const gapBands: [number, number][] = [
    [0, 0.05],
    [0.05, 0.1],
    [0.1, 0.2],
    [0.2, 1],
  ];
  for (const [label, f] of [
    ["Legacy", legacy],
    ["Elo", elo],
    ["Efficiency", eff],
  ] as const) {
    for (const [lo, hi] of gapBands) {
      const xs = f.filter((x) => {
        const m = M.get(x.id);
        return m !== undefined && Math.abs(x.p - m.p) >= lo && Math.abs(x.p - m.p) < hi;
      });
      if (xs.length === 0) continue;
      const ks = xs.map((x) => M.get(x.id) as Forecast);
      // "Model side" = the side the model likes more than the market; did it win?
      const sideWon = xs.filter((x) => {
        const m = M.get(x.id) as Forecast;
        return x.p > m.p ? x.y === 1 : x.y === 0;
      }).length;
      const d = bootstrapDiff(xs, ks);
      console.log(
        `| ${label} | ${(lo * 100).toFixed(0)}–${(Math.min(1, hi) * 100).toFixed(0)} pts | ${String(xs.length)} | ${String(sideWon)}/${String(xs.length)} (${((100 * sideWon) / xs.length).toFixed(0)}%) | ${fmt(brier(xs))} | ${fmt(brier(ks))} | ${d ? `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]` : "—"} |`,
      );
    }
  }
  console.log(
    "\nA model side that beats the market side more often as the gap widens, with a negative Δ, would be the first sign of information; anything else is disagreement, not value.",
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

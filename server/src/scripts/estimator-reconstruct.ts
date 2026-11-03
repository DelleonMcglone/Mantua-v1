/**
 * Tasks 079 / 081 — the results-only replay of the estimator for a season,
 * scored against outcomes and against the market's CLOSING line.
 *
 *   npm run estimator:reconstruct -- [season=2026] [weeks=1-9]
 *   npm run estimator:reconstruct -- grid=1 train=1-4 test=5-7
 *
 * Inputs: ESPN's public scoreboard for schedule and scores; nflverse's
 * public `games.csv` for closing moneylines (no timestamps, no opening
 * prices — a closing benchmark only; see docs/tasks/081 for coverage and
 * licence notes). Every estimator input is built from finals that ended
 * BEFORE each kickoff. Partial inputs — no injuries, no book line — so the
 * estimator numbers here are a lower bound, never its score.
 */

import {
  reconstructSeason,
  scoreReconstruction,
  type GameRow,
  type ReconstructedForecast,
} from "../lib/forecast/reconstruct.ts";
import {
  NFLVERSE_GAMES_URL,
  parseNflverseGames,
  type NflverseGame,
} from "../lib/forecast/nflverse.ts";
import {
  CALIBRATION_WEIGHTS,
  candidateGrid,
  scoreBlend,
  type BlendPair,
} from "../lib/forecast/calibration-blend.ts";

const arg = (k: string, d: string): string =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const range = (s: string): [number, number] => s.split("-").map(Number) as [number, number];

async function fetchWeek(season: string, week: number): Promise<GameRow[]> {
  const url = `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?seasontype=2&week=${String(week)}&dates=${season}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ESPN ${String(res.status)} for week ${String(week)}`);
  const body = (await res.json()) as { events?: unknown[] };
  const rows: GameRow[] = [];
  for (const ev of body.events ?? []) {
    const e = ev as Record<string, unknown>;
    const comp = (e["competitions"] as Record<string, unknown>[] | undefined)?.[0];
    if (!comp) continue;
    const sides = (comp["competitors"] as Record<string, unknown>[]).map((c) => ({
      homeAway: c["homeAway"] as string,
      abbr: (c["team"] as Record<string, unknown>)["abbreviation"] as string,
      score: Number(c["score"] ?? 0),
    }));
    const home = sides.find((s) => s.homeAway === "home");
    const away = sides.find((s) => s.homeAway === "away");
    if (!home || !away) continue;
    const status = (comp["status"] as { type: { name: string } }).type.name;
    rows.push({
      id: String(e["id"]),
      startsAt: Date.parse(String(e["date"])),
      home: home.abbr,
      away: away.abbr,
      homeScore: home.score,
      awayScore: away.score,
      final: status === "STATUS_FINAL",
      week,
    });
  }
  return rows;
}

async function fetchNflverse(season: number): Promise<Map<string, NflverseGame>> {
  const res = await fetch(NFLVERSE_GAMES_URL, { redirect: "follow" });
  if (!res.ok) throw new Error(`nflverse ${String(res.status)}`);
  const games = parseNflverseGames(await res.text(), season);
  return new Map(games.filter((g) => g.espnId !== null).map((g) => [g.espnId as string, g]));
}

const fmt = (n: number | null, d = 4): string => (n === null ? "—" : n.toFixed(d));

function reportLine(label: string, rows: readonly ReconstructedForecast[]): string {
  const s = scoreReconstruction(rows);
  return `| ${label} | ${String(s.n)} | ${fmt(s.brier)} | ${fmt(s.logLoss)} | ${fmt(s.favouriteHitRate, 3)} |`;
}

interface Paired {
  id: string;
  week: number | null;
  agentBps: number;
  closingBps: number;
  homeWon: 0 | 1;
}

function pairWithMarket(
  rows: readonly ReconstructedForecast[],
  nv: Map<string, NflverseGame>,
): Paired[] {
  const out: Paired[] = [];
  for (const r of rows) {
    const g = nv.get(r.id);
    if (r.outcome === null || !g || g.closingHomeBps === null) continue;
    out.push({
      id: r.id,
      week: r.week,
      agentBps: r.homeProbabilityBps,
      closingBps: g.closingHomeBps,
      homeWon: r.outcome,
    });
  }
  return out;
}

function marketSection(pairs: readonly Paired[]): void {
  const b = (p: number, y: number) => (p / 10_000 - y) ** 2;
  const n = pairs.length;
  if (n === 0) {
    console.log("\nNo games with a closing line could be paired.");
    return;
  }
  const agent = pairs.reduce((s, p) => s + b(p.agentBps, p.homeWon), 0) / n;
  const market = pairs.reduce((s, p) => s + b(p.closingBps, p.homeWon), 0) / n;
  const diffs = pairs.map((p) => b(p.agentBps, p.homeWon) - b(p.closingBps, p.homeWon));
  const d = diffs.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(diffs.reduce((s, x) => s + (x - d) ** 2, 0) / Math.max(1, n - 1));
  const half = (1.96 * sd) / Math.sqrt(n);
  const gaps = pairs.map((p) => p.agentBps - p.closingBps);
  const meanGap = gaps.reduce((s, x) => s + x, 0) / n;
  const below = gaps.filter((g) => g < 0).length;
  const mktPicks = pairs.filter((p) => p.closingBps !== 5000);
  const mktHits = mktPicks.filter((p) => p.closingBps > 5000 === (p.homeWon === 1)).length;
  console.log(
    `\n## Against the closing line (nflverse, proportional no-vig) — ${String(n)} paired games\n`,
  );
  console.log("| Forecast | Brier | Favourite hit rate |");
  console.log("|---|---|---|");
  const agPicks = pairs.filter((p) => p.agentBps !== 5000);
  const agHits = agPicks.filter((p) => p.agentBps > 5000 === (p.homeWon === 1)).length;
  console.log(
    `| Results-only estimator | ${fmt(agent)} | ${fmt(agPicks.length ? agHits / agPicks.length : null, 3)} (${String(agHits)}/${String(agPicks.length)}) |`,
  );
  console.log(
    `| Closing line | ${fmt(market)} | ${fmt(mktPicks.length ? mktHits / mktPicks.length : null, 3)} (${String(mktHits)}/${String(mktPicks.length)}) |`,
  );
  console.log(
    `\nPaired Brier difference (estimator − market): ${fmt(d)} [95% ≈ ${fmt(d - half)}, ${fmt(d + half)}]. Positive means the market was better.`,
  );
  console.log(
    `Home gap (estimator − closing, home perspective): mean ${String(Math.round(meanGap))} bps; below the market in ${String(below)} of ${String(n)} games (${((100 * below) / n).toFixed(0)}%).`,
  );
  const weeks = [...new Set(pairs.map((p) => p.week))]
    .filter((w): w is number => w !== null)
    .sort((a, b) => a - b);
  console.log("\n| Week | n | Estimator Brier | Market Brier | Mean gap bps |");
  console.log("|---|---|---|---|---|");
  for (const w of weeks) {
    const ps = pairs.filter((p) => p.week === w);
    const a = ps.reduce((s, p) => s + b(p.agentBps, p.homeWon), 0) / ps.length;
    const m = ps.reduce((s, p) => s + b(p.closingBps, p.homeWon), 0) / ps.length;
    const g = ps.reduce((s, p) => s + p.agentBps - p.closingBps, 0) / ps.length;
    console.log(
      `| ${String(w)} | ${String(ps.length)} | ${fmt(a)} | ${fmt(m)} | ${String(Math.round(g))} |`,
    );
  }
}

function report(
  season: string,
  from: number,
  to: number,
  games: GameRow[],
  nv: Map<string, NflverseGame>,
): void {
  const rows = reconstructSeason(games);
  const finals = rows.filter((r) => r.outcome !== null);
  console.log(
    `# Results-only reconstruction — ${season} regular season, weeks ${String(from)}–${String(to)}\n`,
  );
  console.log(
    `Games fetched: ${String(games.length)}; scored (final, not tied): ${String(finals.length)}. ` +
      "Inputs per game: venue, season record, point differential and last-5 form from finals that ended BEFORE kickoff. " +
      "No injuries, no book line, no prior-season head-to-head. Coin-flip Brier is 0.2500.\n",
  );
  console.log("| Slice | n | Brier | Log loss | Favourite hit rate |");
  console.log("|---|---|---|---|---|");
  console.log(reportLine("All", rows));
  const weeks = [...new Set(rows.map((r) => r.week))].filter((w): w is number => w !== null);
  for (const w of weeks)
    console.log(
      reportLine(
        `Week ${String(w)}`,
        rows.filter((r) => r.week === w),
      ),
    );
  marketSection(pairWithMarket(rows, nv));
}

function grid(games: GameRow[], train: [number, number], test: [number, number]): void {
  const inWeeks = (r: ReconstructedForecast, [a, b]: [number, number]) =>
    r.week !== null && r.week >= a && r.week <= b;
  console.log(
    `# Weight grid — train weeks ${String(train[0])}–${String(train[1])}, test weeks ${String(test[0])}–${String(test[1])}\n`,
  );
  console.log(
    "| margin bps/pt | record gap bps | n train | Brier train | n test | Brier test | Brier all |",
  );
  console.log("|---|---|---|---|---|---|---|");
  for (const recordGapBps of [5000, 2500, 0]) {
    for (const marginBpsPerPoint of [0, 100, 150, 200, 250, 300, 400]) {
      const rows = reconstructSeason(games, { marginBpsPerPoint, recordGapBps });
      const tr = scoreReconstruction(rows.filter((r) => inWeeks(r, train)));
      const te = scoreReconstruction(rows.filter((r) => inWeeks(r, test)));
      const all = scoreReconstruction(rows);
      console.log(
        `| ${String(marginBpsPerPoint)} | ${String(recordGapBps)} | ${String(tr.n)} | ${fmt(tr.brier)} | ${String(te.n)} | ${fmt(te.brier)} | ${fmt(all.brier)} |`,
      );
    }
  }
}

/**
 * Task 082 — the shrinkage candidates on the replay, with the CLOSING line
 * as the market input (the only historical market available; closing ≠
 * forecast-time, so this flatters the market side). Weights are chosen on
 * the train weeks and judged on the test weeks; favourite/underdog
 * segments of the test weeks are reported separately.
 */
function calibration(
  games: GameRow[],
  nv: Map<string, NflverseGame>,
  train: [number, number],
  test: [number, number],
): void {
  const pairs = pairWithMarket(reconstructSeason(games), nv);
  const toBlend = (ps: readonly Paired[]): BlendPair[] =>
    ps.map((p) => ({
      at: p.week ?? 0,
      pIndependent: p.agentBps / 10_000,
      pMarket: p.closingBps / 10_000,
      y: p.homeWon,
    }));
  const inW = (p: Paired, [a, b]: [number, number]) =>
    p.week !== null && p.week >= a && p.week <= b;
  const tr = toBlend(pairs.filter((p) => inW(p, train)));
  const te = pairs.filter((p) => inW(p, test));
  console.log(
    `# Shrinkage candidates — train weeks ${String(train[0])}–${String(train[1])} (${String(tr.length)}), test weeks ${String(test[0])}–${String(test[1])} (${String(te.length)}); market input = nflverse CLOSING line\n`,
  );
  console.log(
    "| w | Brier train | Brier test | Log loss test | test: home favourites | test: home underdogs |",
  );
  console.log("|---|---|---|---|---|---|");
  const fav = toBlend(te.filter((p) => p.closingBps > 5000));
  const dog = toBlend(te.filter((p) => p.closingBps < 5000));
  for (const w of CALIBRATION_WEIGHTS) {
    const a = scoreBlend(tr, w);
    const b = scoreBlend(toBlend(te), w);
    console.log(
      `| ${String(w)} | ${fmt(a.brier)} | ${fmt(b.brier)} | ${fmt(b.logLoss)} | ${fmt(scoreBlend(fav, w).brier)} (n ${String(fav.length)}) | ${fmt(scoreBlend(dog, w).brier)} (n ${String(dog.length)}) |`,
    );
  }
  const g = candidateGrid(toBlend(pairs), 0.5);
  console.log(
    `\nChronological half split (${String(g.nTrain)} / ${String(g.nTest)}): recommendation ${g.recommendationNote}.`,
  );
}

async function main(): Promise<void> {
  const season = arg("season", "2026");
  const [from, to] = range(arg("weeks", "1-9"));
  const games: GameRow[] = [];
  for (let w = from; w <= to; w += 1) games.push(...(await fetchWeek(season, w)));
  if (arg("grid", "0") === "1") grid(games, range(arg("train", "1-4")), range(arg("test", "5-7")));
  else if (arg("calib", "0") === "1")
    calibration(
      games,
      await fetchNflverse(Number(season)),
      range(arg("train", "1-4")),
      range(arg("test", "5-8")),
    );
  else report(season, from, to, games, await fetchNflverse(Number(season)));
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

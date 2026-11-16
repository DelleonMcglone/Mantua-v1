/**
 * Task 002 (D-153) — the benchmark report in Markdown: the comparison
 * rules stated first, then the overall table, skill with intervals, the
 * verdict, calibration, the favourite bands, the other segments and the
 * disagreement decile. Charts are linked by file name. Pure.
 */

import type { ModelEvaluation } from "./run.ts";
import type { SegmentStat } from "./segments.ts";

const f = (n: number | null | undefined, d = 4): string =>
  n === null || n === undefined ? "—" : n.toFixed(d);
const pct = (n: number | null): string => (n === null ? "—" : `${(n * 100).toFixed(1)}%`);
const ci = (c: { lo: number; hi: number } | null): string => (c ? `[${f(c.lo)}, ${f(c.hi)}]` : "—");

function segmentTable(title: string, rows: readonly SegmentStat[]): string {
  const out = [
    `### ${title}`,
    "",
    "| Segment | n | Model Brier | Market Brier | Δ (model − market) | Market fav. prob | Model on fav. | Fav. won |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const r of rows)
    out.push(
      `| ${r.name}${r.small ? " ⚠ small" : ""} | ${String(r.n)} | ${f(r.modelBrier)} | ${f(r.marketBrier)} | ${f(r.diff)} | ${f(r.meanMarketFavProb, 3)} | ${f(r.meanModelFavProb, 3)} | ${pct(r.favouriteWinRate)} |`,
    );
  return out.join("\n");
}

function calibrationTable(e: ModelEvaluation): string {
  const out = [
    "| Bin | n model | mean p | hit rate | n market | mean p | hit rate |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  e.calibration.model.table.forEach((b, i) => {
    const k = e.calibration.market.table[i];
    out.push(
      `| ${f(b.fromP, 1)}–${f(b.toP, 1)} | ${String(b.n)} | ${f(b.meanP, 3)} | ${f(b.hitRate, 3)} | ${String(k.n)} | ${f(k.meanP, 3)} | ${f(k.hitRate, 3)} |`,
    );
  });
  return out.join("\n");
}

export function renderEvaluation(
  e: ModelEvaluation,
  charts: { reliability: string; sharpness: string },
): string {
  const d = e.config.decision;
  const when =
    d.kind === "closing"
      ? "the closing line (decision time = kickoff)"
      : `kickoff − ${String(d.hoursBefore)} h`;
  const s = e.significance;
  const out: string[] = [];
  out.push(`## ${e.model.source} (\`${e.model.version}\`) vs ${e.market.source}`);
  out.push("");
  out.push(
    `Decision time: **${when}**. Games: **${String(e.n)}** (intersection where both forecasters priced the game and the result was not a tie). Dropped: ties ${String(e.dropped.ties)}, no outcome ${String(e.dropped.noOutcome)}, no model forecast ${String(e.dropped.missingModel)}, no market forecast ${String(e.dropped.missingMarket)}, duplicates ${String(e.dropped.duplicates)}, training-season games refused ${String(e.dropped.trainingSeason)}. Train seasons ${e.config.split.trainSeasons.join(", ") || "none declared"}; test seasons ${e.config.split.testSeasons.join(", ")}.`,
  );
  out.push(
    "",
    "| Forecaster | Brier | Log loss | Accuracy | ECE | Calib. slope | Calib. intercept | Mean |p − ½| |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const [name, sc, c] of [
    ["model", e.overall.model, e.calibration.model],
    ["market", e.overall.market, e.calibration.market],
  ] as const) {
    out.push(
      `| ${name === "model" ? e.model.source : e.market.source} | ${f(sc.brier)} | ${f(sc.logLoss)} | ${pct(sc.accuracy)} | ${f(c.ece)} | ${f(c.fit?.slope, 3)} | ${f(c.fit?.intercept, 3)} | ${f(c.sharpness.meanDistanceFromHalf, 3)} |`,
    );
  }
  out.push(
    "",
    `**Brier skill score** vs market: ${f(e.overall.brierSkill)}. **Log-loss difference** (model − market): ${f(e.overall.logLossDiff)}.`,
  );
  out.push(
    "",
    "| Paired difference (model − market) | mean | bootstrap 95% | DM statistic | p (two-sided) |",
    "| --- | --- | --- | --- | --- |",
  );
  out.push(
    `| Brier | ${f(s.brier.mean)} | ${ci(s.brier.ci95)} | ${f(s.brier.dm?.statistic, 3)} | ${f(s.brier.dm?.pValue, 4)} |`,
  );
  out.push(
    `| Log loss | ${f(s.logLoss.mean)} | ${ci(s.logLoss.ci95)} | ${f(s.logLoss.dm?.statistic, 3)} | ${f(s.logLoss.dm?.pValue, 4)} |`,
  );
  out.push(
    "",
    `### Verdict: **${s.verdict}**`,
    "",
    `Read from the bootstrap interval on the Brier difference (${String(s.resamples)} resamples, seed ${String(s.seed)}); negative means the model is better. The Diebold–Mariano statistic is at lag 0, the paired t-test on independent games.`,
  );
  out.push(
    "",
    "### Calibration",
    "",
    `![reliability](${charts.reliability}) ![sharpness](${charts.sharpness})`,
    "",
    calibrationTable(e),
  );
  out.push(
    "",
    segmentTable(
      "Market favourite bands (does the model under-rate favourites?)",
      e.segments.favourite,
    ),
  );
  out.push("", segmentTable("Season stage", e.segments.weekRange));
  out.push("", segmentTable("Favourite side", e.segments.favouriteSide));
  out.push("", segmentTable("Season", e.segments.season));
  const dg = e.segments.disagreement;
  out.push("", "### Where model and market disagree most (top decile of |model − market|)", "");
  out.push(
    `${String(dg.n)} games with a gap ≥ ${f(dg.threshold, 3)}: model Brier ${f(dg.modelBrier)}, market Brier ${f(dg.marketBrier)}; the model's side won ${String(dg.modelSideWon)}, the market's side won ${String(dg.marketSideWon)}.`,
  );
  out.push("", "| Game | Model p(home) | Market p(home) | Home won |", "| --- | --- | --- | --- |");
  for (const g of dg.games.slice(0, 15))
    out.push(
      `| ${g.gameId} | ${f(g.pModel, 3)} | ${f(g.pMarket, 3)} | ${g.y === 1 ? "yes" : "no"} |`,
    );
  return out.join("\n");
}

export function renderReport(title: string, intro: string, sections: readonly string[]): string {
  return `# ${title}\n\n${intro}\n\n${sections.join("\n\n")}\n`;
}

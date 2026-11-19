/**
 * Task 006 — one scorecard as a Markdown section: the verdict first, then
 * the scores with intervals, the Murphy decomposition, skill against the
 * market and the base rate, both reliability tables, the segments and the
 * rolling drift check, with links to the two charts. Pure.
 */

import { binTable, ci, f, mci, pct, segmentTable, table } from "./md-kit.ts";
import type { Scorecard, Skill } from "./scorecard-types.ts";

const skillRow = (name: string, s: Skill) => [
  name,
  String(s.n),
  f(s.brierSkill, 3),
  f(s.logLossSkill, 3),
  mci(s.deltaBrier),
  mci(s.deltaLogLoss),
];

/**
 * @param charts file names of the two reliability charts and the rolling chart
 * @returns the scorecard's Markdown section
 */
export function scorecardMd(
  sc: Scorecard,
  charts: { fixed: string; quantile: string; rolling: string },
): string {
  const v = sc.verdict;
  const d = sc.decomposition;
  const sp = sc.spiegelhalter;
  const decomp = (name: string, x: typeof d.exact) =>
    x
      ? [
          name,
          f(x.reliability),
          f(x.resolution),
          f(x.uncertainty),
          f(x.withinBinVariance),
          f(x.withinBinCovariance),
        ]
      : [name, "—", "—", "—", "—", "—"];
  return [
    `### ${sc.meta.forecaster} — ${sc.meta.decision} (${sc.meta.source})`,
    ``,
    `Version \`${sc.meta.version}\`, ${sc.meta.kind}. Seasons ${sc.meta.seasons.join(", ")}; ${String(sc.n)} games. **Verdict: ${v.verdict}**${v.homeBias ? `; ${v.homeBias}` : ""} (${v.reason}).`,
    ``,
    table(
      ["Metric", "Value", "95% interval"],
      [
        ["Brier score", f(sc.brier.value), ci(sc.brier.ci)],
        [
          `Log loss (${String(sc.logLoss.clipped)} forecasts clipped)`,
          f(sc.logLoss.value),
          ci(sc.logLoss.ci),
        ],
        ["Accuracy (secondary)", pct(sc.accuracy), ""],
        ["AUC", f(sc.auc.value, 3), ci(sc.auc.ci, 3)],
        ...(["fixed", "quantile"] as const).flatMap((m) => {
          const r = sc.reliability[m];
          const name = m === "fixed" ? "10 fixed bins" : "10 equal-count bins";
          return [
            [`ECE, ${name}`, f(r.ece.value), ci(r.ece.ci)],
            [
              `MCE, ${name} of 10+ games (${String(r.smallBins)} smaller bins left out)`,
              f(r.mce),
              "",
            ],
          ];
        }),
        [
          "Calibration slope (bootstrap; Fisher)",
          f(sc.slope.value, 3),
          `${ci(sc.slope.ci, 3)}; ${ci(sc.slope.fisherCi, 3)}`,
        ],
        [
          "Calibration intercept (bootstrap; Fisher)",
          f(sc.intercept.value, 3),
          `${ci(sc.intercept.ci, 3)}; ${ci(sc.intercept.fisherCi, 3)}`,
        ],
        ["Spiegelhalter z (p)", sp ? `${f(sp.z, 2)} (p ${f(sp.p, 3)})` : "—", ""],
        ["Mean distance from ½ (sharpness)", f(sc.sharpness.meanDistanceFromHalf, 3), ""],
      ],
    ),
    ``,
    `Murphy decomposition (Brier = reliability − resolution + uncertainty, plus the two within-bin terms when bins hold more than one value):`,
    ``,
    table(
      [
        "Grouping",
        "Reliability",
        "Resolution",
        "Uncertainty",
        "Within-bin variance",
        "Within-bin covariance",
      ],
      [
        decomp(
          d.exact && d.exact.bins > sc.n / 2
            ? `distinct forecasts (exact; ${String(d.exact.bins)} of ${String(sc.n)} values unique, so it degenerates to reliability ≈ Brier and resolution ≈ uncertainty — read the binned row)`
            : "distinct forecasts (exact)",
          d.exact,
        ),
        decomp("10 fixed bins", d.fixedBins),
      ],
    ),
    ``,
    `Skill on the same games (negative Δ: this forecaster better):`,
    ``,
    table(
      ["Reference", "Games", "Brier skill", "Log-loss skill", "Δ Brier [95%]", "Δ log loss [95%]"],
      [
        skillRow(sc.meta.market, sc.skill.market),
        skillRow("base rate (prior seasons)", sc.skill.baseRate),
      ],
    ),
    ``,
    `![reliability, fixed bins](${charts.fixed}) ![reliability, equal-count bins](${charts.quantile}) ![rolling](${charts.rolling})`,
    ``,
    `Reliability, 10 fixed bins:`,
    ``,
    binTable(sc.reliability.fixed.bins),
    ``,
    `Reliability, 10 equal-count bins:`,
    ``,
    binTable(sc.reliability.quantile.bins),
    ``,
    ...Object.entries(sc.segments).flatMap(([name, lines]) => [
      `By ${name}:`,
      ``,
      segmentTable(lines),
      ``,
    ]),
    `Rolling check: ${String(sc.rolling.windows.length)} windows of 100 games; ${sc.rolling.drift.alert ? `**drift alert** from window ${String((sc.rolling.drift.firstAlertWindow ?? 0) + 1)}` : "no drift alert"} (${String(sc.rolling.drift.breaches.filter(Boolean).length)} windows breached).`,
    ``,
  ].join("\n");
}

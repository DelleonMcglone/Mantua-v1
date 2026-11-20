/**
 * Task 008 — Markdown for one held-out set (each forecaster's scorecard
 * numbers with intervals, the paired differences to the market and to the
 * best single model, favourite bands, the evidence-flag record) and for
 * the shadow-mode rule's results. Pure.
 */

import { ci, f, mci, pct, table } from "../calibration/md-kit.ts";
import type { HeldOut } from "./held-out.ts";
import type { ModeRun } from "./report-types.ts";

const est = (e: { value: number | null; ci: [number, number] | null }) =>
  `${f(e.value)} ${ci(e.ci)}`;

export function setMd(s: HeldOut): string {
  const rows = s.cards.map((c) => [
    c.meta.forecaster,
    String(c.n),
    est(c.brier),
    est(c.logLoss),
    `${f(c.slope.value, 2)} ${ci(c.slope.ci, 2)}`,
    est(c.reliability.fixed.ece),
    mci(s.vsMarket[c.meta.forecaster]?.logLoss ?? null),
    c.meta.forecaster === s.best ? "—" : mci(s.vsBest[c.meta.forecaster]?.logLoss ?? null),
  ]);
  const bands = ["50–60", "60–70", "70–80", "80+"];
  const bandRows = s.cards.map((c) => {
    const lines = c.segments["favourite band (market)"] ?? [];
    return [
      c.meta.forecaster,
      ...bands.map((b) => {
        const l = lines.find((x) => x.name === b);
        return l ? `${f(l.logLoss)} (${String(l.n)})` : "—";
      }),
    ];
  });
  const fr = s.flags;
  const best = s.cards.find((c) => c.meta.forecaster === s.best)?.meta.version ?? "";
  return [
    `#### ${s.label}`,
    `Market: ${s.marketName}. Best single model (chosen on each fold's training seasons): ${best}.`,
    table(
      [
        "Forecaster",
        "Games",
        "Brier [95% CI]",
        "Log loss [95% CI]",
        "Slope [95% CI]",
        "ECE [95% CI]",
        "Δ log loss vs market",
        "Δ log loss vs best single",
      ],
      rows,
    ),
    "Log loss by market favourite band (games):",
    table(["Forecaster", ...bands], bandRows),
    `Evidence flag (shrunk stacking, nine admitted, gate off): ${String(fr.flagged)} of ${String(fr.total)} games flagged (${pct(fr.total ? fr.flagged / fr.total : null)}). ${
      fr.flagged
        ? `Hit rate ${mci(fr.hitRate, 3)}; log loss vs market on flagged games ${mci(fr.lossDiff)} (negative: the synthesis was better).`
        : "Nothing flagged, so there is no record to score."
    }`,
  ].join("\n\n");
}

export function promotionMd(m: ModeRun): string {
  return table(
    ["Set", "Forecaster", "Calibrated", "Not worse than market", "Shadow mode", "Reasons"],
    m.promotion.map((p) => [
      p.set,
      p.forecaster,
      p.result.calibrated ? "yes" : "no",
      p.result.notWorse ? "yes" : "no",
      p.result.recommend ? "**recommended**" : "not recommended",
      p.result.reasons.join("; "),
    ]),
  );
}

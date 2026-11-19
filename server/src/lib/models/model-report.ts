/**
 * Task 005 — the report: the ranking with a verdict per model, the 2025
 * comparison with the consensus, the two correlation matrices with the
 * redundant pairs, and the choices each fold made. Pure.
 */

import { ci, f } from "../adjust/adj-report.ts";
import { redundantPairs, type Matrix } from "./diversity.ts";
import type { ModelsResult } from "./model-run.ts";

export function rankingTable(r: ModelsResult): string {
  const sorted = [...r.results].sort(
    (a, b) => (a.info.deltaLogLoss?.mean ?? 1) - (b.info.deltaLogLoss?.mean ?? 1),
  );
  const out = [
    "| Model | Kind | Games (2021–25) | Brier | Log loss | Slope [95%] | ECE | Δ Brier vs closing [95%] | Coefficient beyond market [95%] | Δ log loss, model + market vs market [95%] | Verdict | 2025 vs consensus: Δ log loss [95%], verdict |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const s of sorted) {
    const c = s.infoConsensus2025;
    out.push(
      `| ${s.name} | ${s.kind} | ${String(s.speakingN)}${s.info.small ? " ⚠ small" : ""} | ${f(s.pooled.brier)} | ${f(s.pooled.logLoss)} | ${ci(s.pooled.slope, 2)} | ${f(s.ece)} | ${ci(s.vsClosing.brier)} | ${ci(s.info.coefficient, 3)} | ${ci(s.info.deltaLogLoss)} | **${s.info.verdict}** | ${c ? `${ci(c.deltaLogLoss)}, ${c.verdict}` : "—"} |`,
    );
  }
  return out.join("\n");
}

export function marketTable(r: ModelsResult): string {
  const out = [
    "| Model | n | Brier | Log loss | Slope [95%] | ECE | Δ Brier vs consensus [95%] | 80+ model − actual [95%] |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const m of r.market2025) {
    const e = m.evaluation;
    const b = m.bias.at(-1);
    out.push(
      `| ${m.name} | ${String(e.n)} | ${f(e.overall.model.brier)} | ${f(e.overall.model.logLoss)} | ${ci(m.slope, 2)} | ${f(e.calibration.model.ece)} | ${f(e.significance.brier.mean)} [${f(e.significance.brier.ci95?.lo)}, ${f(e.significance.brier.ci95?.hi)}] | ${b ? `${f(b.modelMinusActual.mean, 3)} [${f(b.modelMinusActual.ci95?.lo, 3)}, ${f(b.modelMinusActual.ci95?.hi, 3)}]` : "—"} |`,
    );
  }
  const m0 = r.market2025.at(0)?.evaluation;
  if (m0)
    out.push(
      `| consensus | ${String(m0.n)} | ${f(m0.overall.market.brier)} | ${f(m0.overall.market.logLoss)} | ${f(m0.calibration.market.fit?.slope, 2)} | ${f(m0.calibration.market.ece)} | — | — |`,
    );
  return out.join("\n");
}

export function matrixTable(m: Matrix): string {
  const out = [
    `| (n ${String(m.n)}) | ${m.names.join(" | ")} |`,
    `| --- | ${m.names.map(() => "---").join(" | ")} |`,
  ];
  m.names.forEach((name, i) => out.push(`| ${name} | ${m.r[i].map((v) => f(v, 2)).join(" | ")} |`));
  return out.join("\n");
}

export function redundantLine(m: Matrix): string {
  const pairs = redundantPairs(m);
  return pairs.length ? pairs.map(([a, b, r]) => `${a} ~ ${b} (${f(r, 2)})`).join("; ") : "none";
}

export function choicesTable(r: ModelsResult): string {
  const out = [
    "| Test season | margin-rating | efficiency | team-stats-logistic | Elo (K / home / carry / margin) |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const fold of r.specialists) {
    const pick = (name: string) => {
      const x = new Map(Object.entries(r.indepFolds))
        .get(name)
        ?.find((y) => y.test === fold.test)?.fitted;
      return x ? `${x.key.split(":").slice(1).join(" ")}, λ ${String(x.lambda)}` : "—";
    };
    const e = fold.elo;
    out.push(
      `| ${String(fold.test)} | ${pick("margin-rating")} | ${pick("efficiency")} | ${pick("team-stats-logistic")} | ${String(e.k)} / ${String(e.home)} / ${String(e.carry)} / ${e.mov ? "on" : "off"} |`,
    );
  }
  return out.join("\n");
}

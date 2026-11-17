/**
 * Task 004 — the report, part 1: versions walk-forward, versions against
 * the market on 2025, and the ablation with the keep decisions. Every
 * difference carries its seeded bootstrap interval. Pure.
 */

import { pairedDelta, scoreLine, type Pooled } from "./adj-eval.ts";
import type { ModeResult } from "./adj-run.ts";
import type { MeanCi } from "../benchmark/significance.ts";

export const f = (n: number | null | undefined, d = 4): string =>
  n === null || n === undefined ? "—" : n.toFixed(d);
export const ci = (c: MeanCi | null | undefined, d = 4): string =>
  c ? `${f(c.mean, d)} [${f(c.lo, d)}, ${f(c.hi, d)}]` : "—";
export const ORDER = ["v_fix", "v_a1", "v_a2", "v_a3", "v_a4", "v_adjustments"];

export function versionsTable(r: ModeResult, seed: number): string {
  const out = [
    "| Version | n | Brier | Log loss | Slope [95%] | Δ Brier vs previous [95%] | Δ log loss vs previous [95%] | Per season Brier (2021–2025) |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  let prev: Pooled[] | null = null;
  for (const name of ORDER) {
    const p = r.pooled.get(name) ?? [];
    const s = scoreLine(p, seed);
    const base: Pooled[] | null = name === "v_adjustments" ? (r.pooled.get("v_fix") ?? null) : prev;
    const d = base ? pairedDelta(p, base, seed) : null;
    const seasons = [2021, 2022, 2023, 2024, 2025]
      .map((y) =>
        f(
          scoreLine(
            p.filter((x) => x.season === y),
            seed,
          ).brier,
        ),
      )
      .join(" / ");
    out.push(
      `| ${name}${name === "v_adjustments" ? " (vs v_fix)" : ""} | ${String(s.n)} | ${f(s.brier)} | ${f(s.logLoss)} | ${ci(s.slope, 3)} | ${d ? ci(d.brier) : "reference"} | ${d ? ci(d.logLoss) : "reference"} | ${seasons} |`,
    );
    if (name !== "v_adjustments") prev = p;
  }
  return out.join("\n");
}

export function marketTable(r: ModeResult): string {
  const out = [
    "| Version | n | Brier | Log loss | Slope [95%] | ECE | BSS vs market | Δ Brier vs market [95%] | Δ Brier vs previous [95%] |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const m of r.market) {
    const e = m.evaluation;
    const s = e.significance.brier;
    out.push(
      `| ${m.name} | ${String(e.n)} | ${f(e.overall.model.brier)} | ${f(e.overall.model.logLoss)} | ${ci(m.slope, 3)} | ${f(e.calibration.model.ece)} | ${f(e.overall.brierSkill, 3)} | ${f(s.mean)} [${f(s.ci95?.lo)}, ${f(s.ci95?.hi)}] | ${m.vsPrevious ? ci(m.vsPrevious.brier) : "reference"} |`,
    );
  }
  const m0 = r.market.at(0)?.evaluation;
  if (m0)
    out.push(
      `| market consensus | ${String(m0.n)} | ${f(m0.overall.market.brier)} | ${f(m0.overall.market.logLoss)} | ${f(m0.calibration.market.fit?.slope, 3)} | ${f(m0.calibration.market.ece)} | — | — | — |`,
    );
  return out.join("\n");
}

export function bandsTable(r: ModeResult): string {
  const out = [
    "| Version | 50–60 model − actual | 60–70 | 70–80 | 80+ |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const m of r.market)
    out.push(
      `| ${m.name} | ${m.bias.map((b) => ci({ mean: b.modelMinusActual.mean, lo: b.modelMinusActual.ci95?.lo ?? Number.NaN, hi: b.modelMinusActual.ci95?.hi ?? Number.NaN }, 3)).join(" | ")} |`,
    );
  return out.join("\n");
}

export function keepTable(r: ModeResult): string {
  const out = [
    "| Component | Without − full, Brier [95%] (n) | Log loss [95%] | Kept | Why |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const k of r.keep)
    out.push(
      `| ${k.component} | ${ci(k.delta.brier)} (${String(k.delta.n)}) | ${ci(k.delta.logLoss)} | ${k.keep ? "yes" : "no"} | ${k.reason} |`,
    );
  return out.join("\n");
}

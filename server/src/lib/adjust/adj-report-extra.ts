/**
 * Task 004 — the report, part 2: the inputs (coverage, play
 * probabilities, Elo and penalty choices), the team-specific home-field
 * experiment, the targeted segments, and team strength's calibration by
 * season stage (are in-season updates too slow or too fast?). Pure.
 */

import { pairedDelta, scoreLine, type Pooled } from "./adj-eval.ts";
import type { ModeResult } from "./adj-run.ts";
import { ci, f } from "./adj-report.ts";

export function choicesTable(r: ModeResult): string {
  const out = [
    "| Test season | Elo K / home / carry / margin | v_a2 home-field mode, λ | v_a3 λ | v_a4 λ |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const fr of r.folds.filter((x) => x.fits.has("v_a4"))) {
    const e = fr.elo;
    const a2 = fr.fits.get("v_a2");
    out.push(
      `| ${String(fr.fold.test)} | ${String(e.k)} / ${String(e.home)} / ${String(e.carry)} / ${e.mov ? "on" : "off"} | ${a2?.hfa ?? "—"}, ${String(a2?.lambda ?? "—")} | ${String(fr.fits.get("v_a3")?.lambda ?? "—")} | ${String(fr.fits.get("v_a4")?.lambda ?? "—")} |`,
    );
  }
  return out.join("\n");
}

export function coefficientsLine(r: ModeResult): string {
  const fit = r.folds.find((x) => x.fold.test === 2025 && x.fits.has("v_a4"))?.fits.get("v_a4");
  return fit ? fit.columns.map((c, i) => `${c} ${f(fit.beta[i], 3)}`).join(", ") : "—";
}

const SEGMENTS: [string, string, string, (p: Pooled) => boolean][] = [
  ["v_a1", "v_fix", "early season (wk 1–6)", (p) => p.seg.stage.startsWith("early")],
  ["v_a1", "v_fix", "late season (wk 13+)", (p) => p.seg.stage.startsWith("late")],
  ["v_a1", "v_fix", "playoffs", (p) => p.seg.stage === "playoffs"],
  ["v_a2", "v_a1", "short rest (either team ≤ 4 days)", (p) => p.seg.shortRest],
  ["v_a2", "v_a1", "neutral / international", (p) => p.seg.neutral],
  ["v_a3", "v_a2", "QB change expected", (p) => p.seg.qbChange],
  ["v_a3", "v_a2", "no QB change", (p) => !p.seg.qbChange],
  ["v_a4", "v_a3", "heavy injuries (a team ≥ 3 starters out)", (p) => p.seg.heavyInjury],
];

export function segmentsTable(r: ModeResult, seed: number): string {
  const out = [
    "| Comparison | Segment | n | Δ Brier [95%] | Note |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const [a, b, label, keep] of SEGMENTS) {
    const d = pairedDelta(r.pooled.get(a) ?? [], r.pooled.get(b) ?? [], seed, keep);
    out.push(
      `| ${a} − ${b} | ${label} | ${String(d.n)} | ${ci(d.brier)} | ${d.n < 30 ? "small (< 30)" : ""} |`,
    );
  }
  const t = pairedDelta(r.pooled.get("v_a2_team_hfa") ?? [], r.pooled.get("v_a2") ?? [], seed);
  out.push(
    `| team-specific home field − shared | all games | ${String(t.n)} | ${ci(t.brier)} | ${(t.brier?.lo ?? 0) > 0 || (t.brier?.mean ?? 0) >= 0 ? "rejected" : "candidate"} |`,
  );
  return out.join("\n");
}

export function stageSlopes(r: ModeResult, seed: number): string {
  const out = [
    "| Version | early (wk 1–6) slope | mid (wk 7–12) | late (wk 13+) |",
    "| --- | --- | --- | --- |",
  ];
  for (const name of ["v_fix", "v_a1", "v_adjustments"]) {
    const p = r.pooled.get(name) ?? [];
    const by = (prefix: string) =>
      ci(
        scoreLine(
          p.filter((x) => x.seg.stage.startsWith(prefix)),
          seed,
        ).slope,
        2,
      );
    out.push(`| ${name} | ${by("early")} | ${by("mid")} | ${by("late")} |`);
  }
  return out.join("\n");
}

export function probsLine(r: ModeResult): string {
  const p = r.probs;
  return `QB plays when Questionable ${f(p.qbPlay.Questionable, 3)} (n ${String(p.n.qbQ)}), Doubtful ${f(p.qbPlay.Doubtful, 3)} (n ${String(p.n.qbD)}); starter misses when Questionable ${f(p.miss.Questionable, 3)} (n ${String(p.n.q)}), Doubtful ${f(p.miss.Doubtful, 3)} (n ${String(p.n.d)}). Estimated on 2016–2020.`;
}

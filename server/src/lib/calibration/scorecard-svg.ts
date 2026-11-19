/**
 * Task 006 — a scorecard's two charts as static SVG (they sit in Markdown
 * reports, so there is no hover layer). Reliability: mean forecast against
 * observed home-win rate per fixed bin, Wilson 95% whiskers, the diagonal
 * as the reference, bins under MIN_BIN_N games drawn hollow, and the
 * forecast histogram (sharpness) in its own panel underneath. Rolling:
 * slope and ECE per window in two stacked panels (never two y-scales on
 * one), with the drift band and breached windows marked. One series, the
 * Task 002 blue; text in ink tokens; status red only for breaches. Pure.
 */

import type { Binning } from "./reliability.ts";
import type { Scorecard } from "./scorecard-types.ts";
import { BAND, BLUE, INK2, L, ln, n2, open, panel, PW, RED, SURFACE, t } from "./svg-kit.ts";

/** @param method which of the scorecard's two binnings to draw */
export function reliabilitySvg(sc: Scorecard, method: Binning): string {
  const x = (p: number) => L + p * PW;
  const top = panel(60, 300, 0, 1, [0, 0.2, 0.4, 0.6, 0.8, 1], "Observed home-win rate");
  const maxN = Math.max(1, ...sc.sharpness.histogram);
  const bottom = panel(400, 90, 0, maxN, [0, maxN], "Games", 0);
  const marks = sc.reliability[method].bins
    .filter((b) => b.n > 0)
    .map((b) => {
      const cx = x(b.meanP as number);
      const cy = top.y(b.hitRate as number);
      const whisker = b.ci ? ln(cx, top.y(b.ci.lo), cx, top.y(b.ci.hi), BLUE, 2) : "";
      const dot = `<circle cx="${n2(cx)}" cy="${n2(cy)}" r="4.5" fill="${b.small ? SURFACE : BLUE}" stroke="${BLUE}" stroke-width="2"/>`;
      return whisker + dot;
    })
    .join("");
  const bars = sc.sharpness.histogram
    .map((c, i) => {
      const y0 = bottom.y(c);
      return `<rect x="${n2(x(i / 10) + 1)}" y="${n2(y0)}" width="${n2(PW / 10 - 2)}" height="${n2(bottom.y(0) - y0)}" rx="2" fill="${BLUE}"/>`;
    })
    .join("");
  const xTicks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((p) => t(x(p), 508, n2(p), "middle")).join("");
  return (
    open(
      536,
      `${sc.meta.forecaster} — reliability, ${method === "fixed" ? "10 fixed bins" : "10 equal-count bins"} (${sc.meta.decision}, n ${String(sc.n)})`,
    ) +
    t(
      L,
      44,
      "● bin of 10+ games   ○ bin under 10 games   whiskers: Wilson 95% interval   dashed: perfect calibration",
    ) +
    top.svg +
    ln(x(0), top.y(0), x(1), top.y(1), INK2, 1, "4 4") +
    marks +
    bottom.svg +
    bars +
    xTicks +
    t(L + PW / 2, 528, "Forecast home-win probability", "middle") +
    "</svg>"
  );
}

/** Slope and ECE per rolling window, drift band and breaches marked. */
export function rollingSvg(sc: Scorecard): string {
  const ws = sc.rolling.windows;
  const { drift } = sc.rolling;
  const x = (i: number) => L + (ws.length > 1 ? i / (ws.length - 1) : 0.5) * PW;
  const slopes = ws.flatMap((w) => (w.slope === null ? [] : [w.slope]));
  const base = drift.baseline.slope ?? 1;
  const lo = Math.min(0, base - 0.6, ...slopes);
  const hi = Math.max(2, base + 0.6, ...slopes);
  const sp = panel(60, 170, lo, hi, [lo, base, hi], "Slope");
  const eces = ws.flatMap((w) => (w.ece === null ? [] : [w.ece]));
  const eHi = Math.max(0.15, (drift.baseline.ece ?? 0) + 0.07, ...eces);
  const ep = panel(270, 130, 0, eHi, [0, eHi / 2, eHi], "ECE");
  const path = (vals: (number | null)[], y: (v: number) => number) =>
    vals
      .map((v, i) =>
        v === null
          ? ""
          : `<circle cx="${n2(x(i))}" cy="${n2(y(v))}" r="4" fill="${drift.breaches[i] ? RED : BLUE}"/>`,
      )
      .join("") +
    `<polyline fill="none" stroke="${BLUE}" stroke-width="2" points="${vals.flatMap((v, i) => (v === null ? [] : [`${n2(x(i))},${n2(y(v))}`])).join(" ")}"/>`;
  const band = `<rect x="${String(L)}" y="${n2(sp.y(base + drift.rule.slopeBand))}" width="${String(PW)}" height="${n2(sp.y(base - drift.rule.slopeBand) - sp.y(base + drift.rule.slopeBand))}" fill="${BAND}"/>`;
  const eLine =
    drift.baseline.ece === null
      ? ""
      : ln(
          L,
          ep.y(drift.baseline.ece + drift.rule.eceMargin),
          L + PW,
          ep.y(drift.baseline.ece + drift.rule.eceMargin),
          INK2,
          1,
          "4 4",
        );
  const seasons = ws
    .map((w, i) =>
      i === 0 || ws[i - 1].season !== w.season ? t(x(i), 420, String(w.season), "middle") : "",
    )
    .join("");
  const status = drift.alert
    ? `drift alert from window ${String((drift.firstAlertWindow ?? 0) + 1)}`
    : "no drift alert";
  return (
    open(
      448,
      `${sc.meta.forecaster} — calibration by ${String(ws.length)} windows of 100 games (${sc.meta.decision})`,
    ) +
    t(
      L,
      44,
      `Shaded: baseline slope ± ${String(drift.rule.slopeBand)}. Dashed: baseline ECE + ${String(drift.rule.eceMargin)}. Red: breach. ${status}.`,
    ) +
    band +
    sp.svg +
    path(
      ws.map((w) => w.slope),
      sp.y,
    ) +
    ep.svg +
    eLine +
    path(
      ws.map((w) => w.ece),
      ep.y,
    ) +
    seasons +
    t(L + PW / 2, 440, "Window (labelled by the season of its last game)", "middle") +
    "</svg>"
  );
}

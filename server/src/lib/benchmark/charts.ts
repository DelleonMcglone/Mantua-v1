/**
 * Task 002 (D-153) — the two charts of the benchmark report as static SVG:
 * the reliability diagram (mean forecast vs observed frequency per bin, the
 * diagonal as the reference) and the sharpness histogram. Two series, model
 * and market, in the validated two-hue palette (blue, orange; CVD ΔE 24.7);
 * thin marks, a legend plus direct labels, text in ink tokens. Pure.
 */

import { type ReliabilityBin } from "../calibration/reliability.ts";

export const SERIES = { model: "#2a78d6", market: "#eb6834" } as const;
const INK = "#0b0b0b";
const INK2 = "#52514e";
const GRID = "#e4e3df";
const SURFACE = "#fcfcfb";
const W = 640;
const H = 420;
const PAD = { l: 56, r: 24, t: 52, b: 48 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;
const x = (v: number): number => PAD.l + v * PW;
const y = (v: number): number => PAD.t + (1 - v) * PH;
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const f2 = (n: number): string => n.toFixed(2);

function frame(title: string, xLabel: string, yLabel: string, yMax: number): string {
  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1];
  const grid = ticks
    .map(
      (t) =>
        `<line x1="${String(x(0))}" y1="${String(y(t))}" x2="${String(x(1))}" y2="${String(y(t))}" stroke="${GRID}" stroke-width="1"/>` +
        `<text x="${String(PAD.l - 8)}" y="${String(y(t) + 4)}" text-anchor="end" fill="${INK2}" font-size="11">${f2(t * yMax)}</text>` +
        `<text x="${String(x(t))}" y="${String(H - PAD.b + 18)}" text-anchor="middle" fill="${INK2}" font-size="11">${f2(t)}</text>`,
    )
    .join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(W)} ${String(H)}" width="${String(W)}" height="${String(H)}" font-family="system-ui, sans-serif">` +
    `<rect width="${String(W)}" height="${String(H)}" fill="${SURFACE}"/>` +
    `<text x="${String(PAD.l)}" y="22" fill="${INK}" font-size="14" font-weight="600">${esc(title)}</text>${grid}` +
    `<text x="${String(x(0.5))}" y="${String(H - 10)}" text-anchor="middle" fill="${INK2}" font-size="11">${esc(xLabel)}</text>` +
    `<text transform="translate(14 ${String(y(0.5))}) rotate(-90)" text-anchor="middle" fill="${INK2}" font-size="11">${esc(yLabel)}</text>`
  );
}

function legend(labels: { model: string; market: string }): string {
  // One row under the title, left-aligned; the second item starts after the first's text.
  const width = (t: string): number => 14 + t.length * 6.5 + 18;
  const item = (cx: number, color: string, text: string) =>
    `<circle cx="${String(cx)}" cy="${String(PAD.t - 8)}" r="4" fill="${color}"/><text x="${String(cx + 8)}" y="${String(PAD.t - 4)}" fill="${INK}" font-size="11">${esc(text)}</text>`;
  return (
    item(PAD.l, SERIES.model, labels.model) +
    item(PAD.l + width(labels.model), SERIES.market, labels.market)
  );
}

function series(
  bins: readonly ReliabilityBin[],
  color: string,
  label: string,
  /** Direct label above (−1) or below (+1) the last point, so two labels never collide. */
  side: -1 | 1,
): string {
  const pts = bins
    .filter((b) => b.n > 0)
    .map((b) => [x(b.meanP as number), y(b.hitRate as number)] as const);
  if (pts.length === 0) return "";
  const path = pts.map(([px, py], i) => `${i === 0 ? "M" : "L"}${f2(px)} ${f2(py)}`).join(" ");
  const dots = pts
    .map(
      ([px, py]) =>
        `<circle cx="${f2(px)}" cy="${f2(py)}" r="4" fill="${color}" stroke="${SURFACE}" stroke-width="2"/>`,
    )
    .join("");
  const [lx, ly] = pts[pts.length - 1];
  const tx = Math.min(lx + 8, W - PAD.r - label.length * 6.5);
  const ty = side < 0 ? Math.max(PAD.t + 12, ly - 10) : ly + 16;
  return `<path d="${path}" fill="none" stroke="${color}" stroke-width="2"/>${dots}<text x="${f2(tx)}" y="${f2(ty)}" fill="${INK}" font-size="11">${esc(label)}</text>`;
}

/** Reliability diagram for two forecasters. */
export function reliabilitySvg(
  model: readonly ReliabilityBin[],
  market: readonly ReliabilityBin[],
  labels: { model: string; market: string },
  title = "Reliability: forecast vs observed home-win frequency",
): string {
  return (
    frame(title, "mean forecast probability (bin)", "observed home-win frequency", 1) +
    `<line x1="${String(x(0))}" y1="${String(y(0))}" x2="${String(x(1))}" y2="${String(y(1))}" stroke="${INK2}" stroke-width="1" stroke-dasharray="4 4"/>` +
    legend(labels) +
    series(model, SERIES.model, labels.model, -1) +
    series(market, SERIES.market, labels.market, 1) +
    "</svg>"
  );
}

/** Sharpness: side-by-side bars per bin for two forecasters. */
export function sharpnessSvg(
  model: readonly number[],
  market: readonly number[],
  labels: { model: string; market: string },
  title = "Sharpness: how often each forecaster says each probability",
): string {
  const max = Math.max(1, ...model, ...market);
  const n = Math.max(model.length, market.length);
  const bw = PW / n;
  const bar = (i: number, v: number, offset: number, color: string) => {
    const h = (v / max) * PH;
    return `<rect x="${f2(PAD.l + i * bw + offset)}" y="${f2(PAD.t + PH - h)}" width="${f2(bw / 2 - 3)}" height="${f2(h)}" rx="4" fill="${color}"/>`;
  };
  const bars = Array.from(
    { length: n },
    (_, i) =>
      bar(i, model[i] ?? 0, 2, SERIES.model) + bar(i, market[i] ?? 0, bw / 2 + 1, SERIES.market),
  ).join("");
  return frame(title, "forecast probability bin", "games", max) + legend(labels) + bars + "</svg>";
}

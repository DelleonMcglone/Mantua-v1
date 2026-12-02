/**
 * Task 090 (roadmap P0.4) — formatting helpers for the scorecard: numbers
 * rendered the same way everywhere, Markdown tables, and the sample-size
 * arithmetic the limitations section needs. Pure.
 */

/** Per-game standard deviation of the paired Brier difference, back-solved
 *  from the bootstrap intervals in Tasks 085/086 (four replays, mean). */
export const PAIRED_BRIER_SD_PER_GAME = 0.093;

export const dash = "—";

export function num(x: number | null | undefined, digits = 4): string {
  return x === null || x === undefined || !Number.isFinite(x) ? dash : x.toFixed(digits);
}

export function int(x: number | null | undefined): string {
  return x === null || x === undefined || !Number.isFinite(x) ? dash : String(Math.round(x));
}

/** A 0–1 share as a percentage. */
export function pct(x: number | null | undefined, digits = 1): string {
  return x === null || x === undefined || !Number.isFinite(x)
    ? dash
    : `${(x * 100).toFixed(digits)}%`;
}

/** Basis points as "6,130 bps (61.3%)". */
export function bps(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return dash;
  const r = Math.round(x);
  return `${r.toLocaleString("en-US")} bps (${(r / 100).toFixed(1)}%)`;
}

/** Signed bps, for gaps and moves. */
export function sbps(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return dash;
  const r = Math.round(x);
  return `${r > 0 ? "+" : ""}${r.toLocaleString("en-US")} bps`;
}

export function ci(x: readonly [number, number] | null | undefined, digits = 4): string {
  return x ? `[${x[0].toFixed(digits)}, ${x[1].toFixed(digits)}]` : dash;
}

export function usd(x: number | null | undefined): string {
  return x === null || x === undefined || !Number.isFinite(x) ? dash : `$${x.toFixed(2)}`;
}

export function yesNo(x: boolean | null | undefined): string {
  return x === null || x === undefined ? dash : x ? "yes" : "no";
}

/** A Markdown table; cells are rendered as given. */
/** A Markdown table. A literal pipe inside a cell (as in `|p − 50%|`) is escaped so it cannot split the column. */
export function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  if (rows.length === 0) return "_none_\n";
  const line = (cells: readonly string[]) =>
    `| ${cells.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`;
  return [line(headers), line(headers.map(() => "---")), ...rows.map(line)].join("\n") + "\n";
}

/** The smallest paired Brier difference whose 95% interval clears zero at n games. */
export function minDetectableBrierDiff(n: number, sd = PAIRED_BRIER_SD_PER_GAME): number | null {
  return n > 1 ? (1.96 * sd) / Math.sqrt(n) : null;
}

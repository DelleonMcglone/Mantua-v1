/**
 * Task 121 — multi-chart layouts (specification §7): which charts of one
 * read may share a row.
 *
 * Two neighbouring charts of a compact kind share a row; every other chart
 * has a row to itself. The order is never changed, so the page reads in
 * the registry's order, and a read's charts are grouped only with each
 * other, so a later read never regroups an earlier one. Whether a shared
 * row is drawn as two columns is the renderer's choice, by the width of
 * the chat. The model has no part in it. Pure.
 */
import type { Visualization, VisualizationKind } from "./visualization-types.ts";

/**
 * Kinds that read well at half the chat's width: the two an analysis
 * draws together. Every other kind keeps the full width (a time axis, a
 * wide table, form inputs), and so does the live scoreboard, which is
 * always the only chart of its read.
 */
export const COMPACT_KINDS: ReadonlySet<VisualizationKind> = new Set<VisualizationKind>([
  "matchup_probability",
  "team_comparison",
]);

/** One row of a read's charts: one chart, or two that share the row. */
export interface LayoutRow {
  /** Stable for the row: its first chart's id. */
  key: string;
  /** The row's first chart. */
  first: Visualization;
  items: readonly Visualization[];
}

/**
 * @param items the charts of one read, in the registry's order
 * @returns the same charts in the same order, grouped into rows of one or two
 */
export function layoutRows(items: readonly Visualization[]): LayoutRow[] {
  const rows: LayoutRow[] = [];
  for (const v of items) {
    const last = rows.at(-1);
    const open = last?.items.length === 1 ? last.items[0] : undefined;
    // A row is open while it holds one compact chart that has not been paired.
    if (last && open && COMPACT_KINDS.has(open.kind) && COMPACT_KINDS.has(v.kind)) {
      rows[rows.length - 1] = { ...last, items: [open, v] };
    } else {
      rows.push({ key: v.id, first: v, items: [v] });
    }
  }
  return rows;
}

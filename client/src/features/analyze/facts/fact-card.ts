/**
 * What the home chat draws for a tool result it must show in full
 * (`display: "card"`): a title, label and value rows, facts in words,
 * tables and notes. The adapters beside this file build one from a checked
 * result; FactCardView draws it. Every value is text. Pure.
 */
import { rec, type Rec } from "../../visualizations/guards.ts";
import type { KnownNames } from "./known-names.ts";

/** Stands for a value the data does not carry. */
export const DASH = "–";
/** Most rows one table shows. */
export const MAX_FACT_ROWS = 40;

export interface FactColumn {
  label: string;
  /** Right-aligned figures. */
  numeric?: boolean;
}
export interface FactTable {
  heading: string;
  columns: readonly FactColumn[];
  rows: readonly (readonly string[])[];
  /** Rows left out by the cap. */
  more: number;
  /** Closed until the reader opens it. */
  collapsed: boolean;
}
export interface FactPair {
  label: string;
  value: string;
}
export interface FactCard {
  title: string;
  pairs: readonly FactPair[];
  /** Plain sentences, each one a stored fact. */
  facts: readonly string[];
  tables: readonly FactTable[];
  notes: readonly string[];
  /** The Sports Agent only: the preview the reader may confirm from this card. */
  confirm?: { label: string; previewId: string };
  /** The Sports Agent only: the transaction this result was sent in. */
  tx?: { hash: string; explorerUrl: string | null };
}

export interface FactContext {
  /** Whether this step's own chart is drawn above the card. */
  charted: boolean;
  /** Games and markets that earlier results of the conversation named. */
  names?: KnownNames;
  /** What the tool was asked for. */
  args?: Rec;
}

/**
 * One tool's reader: its card; "covered" when the chart above already shows
 * every figure; null when the result cannot be read.
 */
export type FactAdapter = (data: Rec, ctx: FactContext) => FactCard | "covered" | null;

/** A column and how it reads its cell; null is a value the row does not have. */
export interface ColumnSpec<T> extends FactColumn {
  cell: (row: T) => string | null;
  /** Kept even when no row has a value. */
  always?: boolean;
}

interface TableOptions {
  collapsed?: boolean;
  /** Rows the source had beyond those passed in. */
  more?: number;
}

/**
 * @param heading what the table lists, also its accessible name
 * @param columns its columns; one no row fills is left out, except the first
 * @param rows checked rows
 * @returns the table capped at MAX_FACT_ROWS, as a list of one; empty with no rows
 */
export function table<T>(
  heading: string,
  columns: readonly ColumnSpec<T>[],
  rows: readonly T[],
  options: TableOptions = {},
): FactTable[] {
  if (rows.length === 0) return [];
  const shown = rows.slice(0, MAX_FACT_ROWS);
  const cells = columns.map((c) => shown.map((r) => c.cell(r)));
  const kept = columns.flatMap((c, i) =>
    i === 0 || c.always === true || cells[i].some((v) => v !== null) ? [i] : [],
  );
  return [
    {
      heading,
      columns: kept.map((i) => ({
        label: columns[i].label,
        ...(columns[i].numeric ? { numeric: true } : {}),
      })),
      rows: shown.map((_, r) => kept.map((i) => cells[i][r] ?? DASH)),
      more: rows.length - shown.length + (options.more ?? 0),
      collapsed: options.collapsed === true,
    },
  ];
}

/** Label and value rows; one without a value is left out. */
export const pairs = (rows: readonly (readonly [string, string | null])[]): FactPair[] =>
  rows.flatMap(([label, value]) => (value === null ? [] : [{ label, value }]));

/** A card from its parts; an empty note is left out and none repeats. */
export const card = (
  title: string,
  parts: {
    pairs?: readonly FactPair[];
    facts?: readonly string[];
    tables?: readonly FactTable[];
    notes?: readonly (string | null)[];
  },
): FactCard => ({
  title,
  pairs: parts.pairs ?? [],
  facts: parts.facts ?? [],
  tables: parts.tables ?? [],
  notes: [...new Set((parts.notes ?? []).filter((n): n is string => n !== null && n !== ""))],
});

/**
 * Reads a list of objects. A row that cannot be read is left out.
 * @returns the rows, or null when the value is not a list or none of its rows can be read
 */
export function rowsOf<T>(value: unknown, read: (row: Rec) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const out = value.flatMap((raw: unknown): T[] => {
    const r = rec(raw);
    const row = r === null ? null : read(r);
    return row === null ? [] : [row];
  });
  return out.length === 0 && value.length > 0 ? null : out;
}

/**
 * Task 032 — shaping tool results for the model: plain JSON (money in
 * millionths becomes dollars), only the fields an answer needs, lists
 * capped, times as ISO strings. Nothing is computed: every value is the
 * source module's own. Pure.
 */

import { z } from "zod";
import { num } from "../pnl/dec.ts";

export const MAX_LIST = 10;

/** @returns the value as plain JSON: bigint money (millionths) as dollars, dates as ISO strings */
export function plain(v: unknown): unknown {
  if (typeof v === "bigint") return num(v);
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/** @returns only the named fields that are present, made plain */
export function pick(o: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!o || typeof o !== "object") return {};
  const r = o as Record<string, unknown>;
  return Object.fromEntries(keys.filter((k) => k in r).map((k) => [k, plain(r[k])]));
}

/** @returns the first MAX_LIST items, each picked */
export const pickList = (xs: unknown, keys: readonly string[], n = MAX_LIST) =>
  Array.isArray(xs) ? xs.slice(0, n).map((x) => pick(x, keys)) : [];

export const iso = (ms: number | null | undefined): string | null =>
  typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : null;

/** Labels every portfolio result: there is no live trading. */
export const PAPER = {
  account: "paper",
  note: "Paper trading: simulated, no real money.",
} as const;

/** A contract and the side to buy (YES by default). */
export const contractInput = {
  contractId: z.string().min(1).max(128),
  side: z.enum(["yes", "no"]).default("yes"),
};
/** @returns the answer for a contract Mantua has no data on */
export const unknownContract = (id: string) => ({ error: `Mantua has no data for contract ${id}` });
/** A P&L or attribution period. */
export const periodInput = z.enum(["day", "nfl_week", "season", "all"]).default("nfl_week");

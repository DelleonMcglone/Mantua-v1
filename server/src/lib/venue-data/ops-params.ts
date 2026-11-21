/**
 * Task 012 (D-164) — query parameters of the operator routes, validated
 * before any read. Times are ISO-8601 or unix milliseconds; `as_of`
 * defaults to now. Pure.
 */

import type { TakeSide } from "./executable.ts";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;
const ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * @param v the `asOf` query value
 * @param now the default, unix ms
 */
export function parseAsOf(v: unknown, now: number): Parsed<number> {
  const s = str(v);
  if (s === null) return { ok: true, value: now };
  const t = /^\d{10,16}$/.test(s) ? Number(s) : Date.parse(s);
  return Number.isFinite(t)
    ? { ok: true, value: t }
    : { ok: false, error: "asOf must be ISO-8601 or unix milliseconds" };
}

/** @param v a game id or contract id */
export function parseId(v: unknown, name: string): Parsed<string> {
  const s = str(v);
  return s !== null && ID.test(s)
    ? { ok: true, value: s }
    : { ok: false, error: `${name} is required (letters, digits, _ or -)` };
}

/** @param q side and size of an executable-price query */
export function parseTake(q: {
  side?: unknown;
  size?: unknown;
}): Parsed<{ side: TakeSide; size: number }> {
  const side = str(q.side);
  const size = Number(str(q.size) ?? NaN);
  if (side !== "buy" && side !== "sell") return { ok: false, error: "side must be buy or sell" };
  if (!Number.isFinite(size) || size <= 0 || size > 10_000_000)
    return { ok: false, error: "size must be a positive number of contracts" };
  return { ok: true, value: { side, size } };
}

/** @param v a UTC date, YYYY-MM-DD; defaults to today */
export function parseDay(v: unknown, now: number): Parsed<number> {
  const s = str(v);
  if (s === null)
    return {
      ok: true,
      value: Date.UTC(
        new Date(now).getUTCFullYear(),
        new Date(now).getUTCMonth(),
        new Date(now).getUTCDate(),
      ),
    };
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T00:00:00Z`) : NaN;
  return Number.isFinite(t)
    ? { ok: true, value: t }
    : { ok: false, error: "date must be YYYY-MM-DD" };
}

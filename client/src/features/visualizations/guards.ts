/**
 * Task 116 — runtime checks for tool results before anything is drawn.
 *
 * A tool result reaches the client as `unknown`. Every adapter reads it
 * through these guards, so a missing, mistyped or out-of-range value is a
 * `null` the chart leaves out, never a number it invents. The client has no
 * schema library; these are the whole validation layer. Pure.
 */

export type Rec = Record<string, unknown>;

/** A plain object, or null. */
export const rec = (v: unknown): Rec | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : null;

/** An array (empty when the value is not one). */
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A non-empty string, trimmed, or null. */
export const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/** A finite number, or null. Numeric strings are not numbers here. */
export const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/** A probability in basis points, 0 to 10 000, or null. */
export const bps = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n >= 0 && n <= 10_000 ? Math.round(n) : null;
};

/** A probability as a fraction, 0 to 1, or null. */
export const fraction = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n >= 0 && n <= 1 ? n : null;
};

/** A count: a whole number of zero or more, or null. */
export const count = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n >= 0 && Number.isInteger(n) ? n : null;
};

/** A timestamp that parses, as given, or null. */
export const iso = (v: unknown): string | null => {
  const s = str(v);
  return s !== null && Number.isFinite(Date.parse(s)) ? s : null;
};

/** True only for a result whose `status` is "ok". */
export const ok = (v: unknown): v is Rec => rec(v)?.["status"] === "ok";

/** The other side's probability, in basis points. */
export const flip = (homeBps: number): number => 10_000 - homeBps;

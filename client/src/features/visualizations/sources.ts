/**
 * Task 116 — the sources a probability can come from, and the theme color
 * each is drawn in. A source is also always named in words and, where
 * quotes share an axis, given its own shape: color is never the only cue.
 */

export type SourceKind =
  | "sportsbook"
  | "mantua_model"
  | "mantua_blend"
  | "mantua_market"
  | "polymarket"
  | "kalshi";

/** One color per source, from the theme tokens; never the only distinction. */
export const SOURCE_COLOR: Record<SourceKind, string> = {
  sportsbook: "var(--text-dim)",
  mantua_model: "var(--accent-2)",
  mantua_blend: "var(--text-mute)",
  mantua_market: "var(--accent)",
  polymarket: "var(--agent)",
  kalshi: "var(--amber)",
};

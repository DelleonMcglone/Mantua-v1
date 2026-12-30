/**
 * The evidence of what a model was not given (D-191): by tool, the sources
 * that are not cleared, how many results and how many characters. Never the
 * content, never a user. It is logged for every turn on the shared loop,
 * and the ops assistant keeps it with the stored turn.
 */

import { founderOverridesOn } from "../data-sources/rights-registry.ts";
import { logger } from "../logger.ts";
import type { ViewedResult } from "./tool-loop.ts";
import type { UsageSurface } from "./usage-record.ts";

export interface WithheldTool {
  tool: string;
  sources: string[];
  results: number;
  chars: number;
}

/** @returns one entry per tool, in the order first read */
export function withheldSummary(viewed: readonly ViewedResult[]): WithheldTool[] {
  const by = new Map<string, WithheldTool>();
  for (const v of viewed) {
    const e = by.get(v.tool) ?? { tool: v.tool, sources: [], results: 0, chars: 0 };
    e.sources = [...new Set([...e.sources, ...v.sources])].sort();
    e.results += 1;
    e.chars += v.size;
    by.set(v.tool, e);
  }
  return [...by.values()];
}

/** One log line a turn, whether or not anything was withheld: a turn with none is evidence too. */
export function logWithheld(surface: UsageSurface, withheld: readonly WithheldTool[]): void {
  logger.info(
    {
      gate: "inference",
      surface,
      destination: "anthropic",
      mode: "enforce",
      // D-205: with the overrides on, ESPN, Kalshi and Sportradar results were sent whole.
      founderOverrides: founderOverridesOn(),
      withheld: withheld.length > 0,
      results: withheld.reduce((n, w) => n + w.results, 0),
      chars: withheld.reduce((n, w) => n + w.chars, 0),
      tools: withheld.map((w) => w.tool),
      sources: [...new Set(withheld.flatMap((w) => w.sources))].sort(),
    },
    "inference gate: what this turn's model was not given",
  );
}

/**
 * D-204 — the NFL reads every assistant shares (`lib/cleared/nfl-read.ts`):
 * records, results, averages, the consensus, Polymarket and the weather,
 * from sources whose data the model may be given whole.
 */
import { CLEARED_NFL_TOOLS } from "../cleared/nfl-read.ts";
import type { AssistantTool } from "./registry.ts";

export const RESEARCH_TOOLS: readonly AssistantTool[] = CLEARED_NFL_TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  kind: "read",
  external: true,
  input: t.input,
  run: (input, { db, now }) => t.run(db, input, now),
}));

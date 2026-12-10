/**
 * Task 117 — whether an Agent-chat card can draw a tool result.
 *
 * `cardVerdict` runs the tool's spec (card-shapes.ts) and answers one of
 * three things: draw it; draw nothing, because the result says it is not
 * "ok" (not found, unavailable: the reply's own words cover that); or say
 * it could not be displayed, because a result that claims to be fine is
 * missing a part its card needs. A tool without a spec is drawn as before.
 * Pure.
 */
import { rec, str } from "../visualizations/guards.ts";
import { ANALYSIS, BRIEF, CARD_SHAPES } from "./card-shapes.ts";
import { firstProblem } from "./shape-check.ts";

export type CardVerdict =
  | { draw: true }
  | { draw: false; show: "nothing" }
  | { draw: false; show: "unreadable"; path: string };

/** The first missing part of a brief, as a path under `brief`. */
const briefProblem = (brief: unknown): string | null => {
  const p = firstProblem(brief, BRIEF);
  return p === null ? null : `brief.${p}`;
};

function problemOf(tool: string, data: unknown): string | null {
  const d = rec(data);
  if (tool === "mantua_analyze_market") {
    // The card is the brief when there is one, else the estimator's own.
    if (d === null) return "(result)";
    return d["brief"] === undefined || d["brief"] === null
      ? firstProblem(d, ANALYSIS)
      : briefProblem(d["brief"]);
  }
  const spec = CARD_SHAPES[tool];
  return spec ? firstProblem(data, spec) : null;
}

/**
 * @param tool the tool that produced the result
 * @param data the result, as received
 */
export function cardVerdict(tool: string, data: unknown): CardVerdict {
  const path = problemOf(tool, data);
  if (path === null) return { draw: true };
  const status = str(rec(data)?.["status"]);
  return status !== null && status !== "ok"
    ? { draw: false, show: "nothing" }
    : { draw: false, show: "unreadable", path };
}

/**
 * What a tool step of the Sports Agent chat draws. A step marked
 * `display: "card"` was not read by the model, so the reply only points at
 * it: whatever its result says, found or not, must be on the page. A step
 * without the mark draws what it always did. Pure.
 */
import type { NamedGame } from "../../lib/named-game.ts";
import { arr, rec, str } from "../visualizations/guards.ts";
import { cardVerdict } from "./card-check.ts";
import { shownPosts, type SocialPostsResult } from "./social-posts-core.ts";
import { isSourceTool } from "./source-pills.ts";

export interface ToolStep {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: "running" | "ok" | "error";
  data?: unknown;
  error?: string;
  /** The page shows this result in full: the model did not read it. */
  display?: "card";
  /** The games and markets the result is about. */
  named?: NamedGame[];
  /** It was sent, and whether it went through is not known. */
  outcomeUnknown?: true;
}

/** Tools that change something: asked again, one of these could happen twice. */
const ACTION_TOOLS: ReadonlySet<string> = new Set([
  "mantua_execute_trade",
  "mantua_sell_position",
  "mantua_paper_trade",
  "mantua_execute_basket",
  "mantua_execute_combo",
  "mantua_arm_exit",
  "manage_wallet",
  "send",
  "create_job",
  "fund_job",
  "settle_job",
]);

/**
 * Whether a failed turn may be asked again with one click: not when an
 * action of it was done, is still running, or ended without an answer.
 */
export const mayRetry = (steps: readonly ToolStep[]): boolean =>
  !steps.some(
    (s) =>
      s.outcomeUnknown === true ||
      // "confirm" asked again would confirm the newer preview, not the one it was about.
      (s.display === "card" && str(rec(s.data)?.["previewId"]) !== null) ||
      (s.display === "card" && ACTION_TOOLS.has(s.tool) && s.status !== "error") ||
      // A step still running has no result yet, so nothing says which chat it is of:
      // the button is left out in both, also with the flag off, unlike before.
      (ACTION_TOOLS.has(s.tool) && s.status === "running"),
  );

/** Source tools whose result is a card, not a pill. */
const CARD_TOOLS: ReadonlySet<string> = new Set([
  "mantua_compare_markets",
  "mantua_slate_intelligence",
  "mantua_analyze_market",
  "mantua_prediction_market_prices",
  "mantua_research_further",
  "mantua_social_posts",
]);

/** Every tool CircleAgentChat has a card of its own for. */
const RICH_CARDS: ReadonlySet<string> = new Set([
  ...CARD_TOOLS,
  "mantua_simulate_trade",
  "mantua_paper_trade",
  "mantua_get_paper_portfolio",
  "mantua_preview_action",
  "mantua_execute_trade",
  "mantua_sell_position",
  "mantua_simulate_basket",
  "mantua_execute_basket",
  "mantua_daily_brief",
  "mantua_get_performance",
  "mantua_get_portfolio",
  "send",
  "get_portfolio",
  "manage_wallet",
  "get_user_wallet",
]);

export type StepView =
  /** The source pill; `facts` adds the result under it. */
  | { kind: "pill"; facts: boolean }
  | { kind: "running" }
  | { kind: "error" }
  /** The result as facts: the tool has no card, or not for this result. */
  | { kind: "facts" }
  /** The tool's own card. */
  | { kind: "card" }
  | { kind: "unreadable" }
  | { kind: "nothing" };

/** A result its own card would leave out: not a finding, or an empty one. */
function cardIsSilent({ tool, data }: ToolStep): boolean {
  const d = rec(data);
  const status = str(d?.["status"]);
  if (tool === "mantua_social_posts")
    return d !== null && shownPosts(d as unknown as SocialPostsResult).length === 0;
  if (tool === "mantua_compare_markets")
    return (status !== null && status !== "ok") || arr(d?.["rows"]).length === 0;
  return (
    CARD_TOOLS.has(tool) && ((status !== null && status !== "ok") || d?.["kind"] === "schedule")
  );
}

export function stepView(step: ToolStep): StepView {
  const flagged = step.display === "card" && step.status === "ok";
  if (isSourceTool(step.tool) && !CARD_TOOLS.has(step.tool))
    return { kind: "pill", facts: flagged };
  if (step.status !== "ok") return { kind: step.status };
  if (flagged && (!RICH_CARDS.has(step.tool) || cardIsSilent(step))) return { kind: "facts" };
  const verdict = cardVerdict(step.tool, step.data);
  if (verdict.draw) return { kind: "card" };
  if (verdict.show === "unreadable") return { kind: "unreadable" };
  return { kind: flagged ? "facts" : "nothing" };
}

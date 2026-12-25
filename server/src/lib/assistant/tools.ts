/**
 * Task 032 — every tool the assistant has: one per analytics area (Tasks
 * 009, 012, 014–031) and two actions (create a trade preview; start a
 * paper order from one, confirmed in the preview screen), and the
 * connected flow's decisions (Task 033: read, open or resume, run a step,
 * recorded on the same timeline as the flow page). There is no
 * live-trading, settings, risk-policy, permission or credential tool.
 */

import { capabilityOn, type CapabilitySettings } from "../capabilities.ts";
import type { AssistantTool } from "./registry.ts";
import { INFO_ACTION_TOOLS } from "./tools-actions.ts";
import { CONTRACT_TOOLS } from "./tools-contract.ts";
import { DECISION_TOOLS } from "./tools-decisions.ts";
import { PAPER_TOOLS } from "./tools-paper.ts";
import { PLAN_TOOLS } from "./tools-plan.ts";
import { PORTFOLIO_INTEL_TOOLS, PORTFOLIO_TOOLS_LIST } from "./tools-portfolio.ts";
import { SLATE_TOOLS } from "./tools-slate.ts";

/** The allowlist. */
export const TOOLS: readonly AssistantTool[] = [
  ...SLATE_TOOLS,
  ...CONTRACT_TOOLS,
  ...PLAN_TOOLS,
  ...PORTFOLIO_TOOLS_LIST,
  ...PAPER_TOOLS,
  ...INFO_ACTION_TOOLS,
  ...DECISION_TOOLS,
];

/**
 * The tools offered this turn: the allowlist, and the portfolio analysis
 * when the owner's switch is on (plan B2). Off, it is the allowlist itself.
 * @param settings the switches; the server's own unless a test gives some
 */
export const offeredTools = (settings?: CapabilitySettings): readonly AssistantTool[] =>
  capabilityOn("PORTFOLIO_INTEL", "operator", settings)
    ? [...TOOLS, ...PORTFOLIO_INTEL_TOOLS]
    : TOOLS;

export const ACTION_TOOL_NAMES = [
  "create_preview",
  "start_paper_order",
  "open_decision",
  "decision_step",
] as const;

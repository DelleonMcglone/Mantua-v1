/**
 * How a step that failed is worded. A flagged step's result reaches the
 * reader only here, so it never shows a tool's own name, and one that was
 * sent without an answer is never called failed: asking again could place
 * it twice. Pure.
 */
import { NOT_CONFIRMED } from "./card-details.ts";
import type { ToolStep } from "./step-view.ts";

export interface Failure {
  tone: "error" | "warn";
  title: string;
  text: string;
}

/** What was being done, for the tools without a line of their own while they run. */
const DOING: Readonly<Partial<Record<string, string>>> = {
  mantua_build_combo: "Building the combo",
  mantua_execute_combo: "Placing the combo",
  mantua_simulate_basket: "Preparing the orders",
  mantua_execute_basket: "Placing the orders",
  mantua_size_position: "Working out the size",
  mantua_arm_exit: "Arming the exit",
  mantua_list_exits: "Reading your exits",
  mantua_compare_markets: "Comparing the markets",
  mantua_paper_trade: "Recording the paper trade",
  mantua_get_paper_portfolio: "Reading the paper portfolio",
  get_user_wallet: "Reading your wallet",
  create_job: "Creating the job",
  fund_job: "Funding the job",
  settle_job: "Settling the job",
  get_job_status: "Reading the job",
};

/** @param verb what the chat says while the tool runs, when it says anything */
export function stepFailure(step: ToolStep, verb: string | undefined): Failure {
  const text = step.error ?? "Unknown error";
  if (step.outcomeUnknown)
    return {
      tone: "warn",
      title: "Not confirmed yet",
      text: step.error === undefined || /try again|failed/i.test(text) ? NOT_CONFIRMED : text,
    };
  const doing =
    step.display === "card" ? (verb ?? DOING[step.tool] ?? "This step") : (verb ?? step.tool);
  return { tone: "error", title: `${doing} failed`, text };
}

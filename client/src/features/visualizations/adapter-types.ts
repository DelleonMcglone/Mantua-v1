/**
 * Task 116 — what an adapter is: a function from one tool result (and the
 * turn's other successful steps, for naming things the result does not)
 * to the visualizations it supports.
 */
import type { Visualization } from "./visualization-types.ts";

/** A tool step as both chats hold it. */
export interface StepLike {
  id: string;
  tool: string;
  status: "running" | "ok" | "error";
  data?: unknown;
}

/** What an adapter may read besides its own result. */
export interface AdapterContext {
  /** Every successful step of the turn, in arrival order. */
  steps: readonly StepLike[];
}

export type Adapter = (data: unknown, ctx: AdapterContext) => Visualization[];

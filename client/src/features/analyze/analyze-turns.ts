/**
 * The turns of an Analyze & Research thread, and the two small rules the
 * thread's follow-up prompts follow (Task 120). Pure.
 */
import type { MessagePart } from "@/features/agent/message-parts.ts";

export interface UserTurn {
  id: string;
  role: "user";
  text: string;
}
export interface ChatStep {
  id: string;
  tool: string;
  status: "running" | "ok" | "error";
  data?: unknown;
  /** The page shows this result in full: the model did not read it. */
  display?: "card";
  /** The result was too large to keep with the stored thread. */
  dropped?: true;
}
/** An AI-streamed free-form research answer. */
export interface ChatTurn {
  id: string;
  role: "chat";
  /** The question this turn answers: it orders the turn's charts (Task 120). */
  question: string;
  text: string;
  /** Text and data reads in arrival order; reads render as source pills. */
  parts: MessagePart[];
  steps: ChatStep[];
  streaming: boolean;
  failed?: string;
  /** The visitor's questions ran out before this one: it is asked again after sign-in. */
  needsLogin?: boolean;
}
export type Turn = UserTurn | ChatTurn;

/**
 * @param turn a reply
 * @param latest whether it is the last turn of the thread
 * @returns whether it offers follow-up prompts: only the latest reply, once
 *          it has finished and only if it did not fail
 */
export function offersPrompts(turn: ChatTurn, latest: boolean): boolean {
  return latest && !turn.streaming && !turn.failed;
}

/**
 * @param turns the thread
 * @returns every question the reader has asked in it, oldest first
 */
export function questionsAsked(turns: readonly Turn[]): string[] {
  return turns.filter((t) => t.role === "user").map((t) => t.text);
}

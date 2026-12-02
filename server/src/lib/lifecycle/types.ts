/**
 * Task 010 — the lifecycle's shapes: model states, event kinds, one
 * lifecycle event (the unit of the append-only log), a model's replayed
 * entry and a slot's replayed view. Types only.
 */

export type ModelState = "development" | "shadow" | "production" | "retired";
export type EventKind =
  | "register"
  | "enter-shadow"
  | "promote"
  | "rollback"
  | "kill"
  | "restore"
  | "demote"
  | "retire";
export const MARKET_CONSENSUS = "market consensus";

export interface Approval {
  by: string;
  statement: string;
}

export interface LifecycleEvent {
  slot: string;
  kind: EventKind;
  model: string | null;
  version: string | null;
  actor: string;
  /** ISO time; the database stamps it. */
  at: string;
  reason: string;
  evidence: string | null;
  approval: Approval | null;
  frozenHash: string | null;
}

export interface ModelEntry {
  slot: string;
  model: string;
  version: string;
  state: ModelState;
  frozenHash: string | null;
  since: string;
}

export interface ModelRef {
  model: string;
  version: string;
}

export interface SlotView {
  slot: string;
  production: ModelRef | null;
  /** The production model before the last promotion, for rollback. */
  previous: ModelRef | null;
  killed: boolean;
}

export interface Replayed {
  models: ModelEntry[];
  slots: Map<string, SlotView>;
}

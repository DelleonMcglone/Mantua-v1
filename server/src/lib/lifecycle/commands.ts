/**
 * Task 010 — building the next lifecycle event. Each command becomes one
 * event, checked by replaying the log with it appended, so an invalid
 * transition is refused before anything is written. A promotion is also
 * refused for a model the serving path has no implementation for: it
 * could never actually be served.
 */

import { replay, type Approval, type EventKind, type LifecycleEvent } from "./events.ts";

export interface CommandInput {
  slot: string;
  kind: EventKind;
  actor: string;
  reason: string;
  model?: string;
  version?: string;
  evidence?: string;
  approval?: Approval;
  frozenHash?: string;
  /** Defaults to now; the database stamps the stored time. */
  at?: string;
}

/**
 * @param events the log so far
 * @param servable models the serving path can run
 * @returns the event to append; throws when the transition is invalid
 */
export function command(
  events: readonly LifecycleEvent[],
  i: CommandInput,
  servable: ReadonlySet<string>,
): LifecycleEvent {
  const e: LifecycleEvent = {
    slot: i.slot,
    kind: i.kind,
    model: i.model ?? null,
    version: i.version ?? null,
    actor: i.actor,
    at: i.at ?? new Date().toISOString(),
    reason: i.reason,
    evidence: i.evidence ?? null,
    approval: i.approval ?? null,
    frozenHash: i.frozenHash ?? null,
  };
  replay([...events, e]);
  if (i.kind === "promote" && i.model && !servable.has(i.model))
    throw new Error(
      `lifecycle promote ${i.model}: the serving path has no serving implementation for it`,
    );
  return e;
}

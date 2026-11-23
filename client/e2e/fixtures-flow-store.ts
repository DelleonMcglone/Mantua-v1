import type { DecisionView, TimelineStep } from "../src/features/flow/flow-core.ts";
import { PREVIEW } from "./fixtures-preview.ts";

/**
 * Task 033 — the decision store behind the e2e stand-in: appending a step
 * the way the server does (timeline, latest, next step) and what each
 * step's module "returns" in words.
 */
/** What the journeys check: every request's key, confirmations, the decisions held. */
export interface FlowServer {
  auth: (string | null)[];
  confirms: number;
  views: DecisionView[];
}

const SUMMARY: Record<string, string> = {
  findings: "2 findings read",
  comparison: "market consensus 0.41 (home)",
  call: "Mantua's call: Wait",
  thesis: "thesis version 1, call Wait",
  scenarios: "6 scenarios run",
  size: "recommended size 10 contracts (quarter Kelly)",
  preview: `preview ${PREVIEW.id}: 10 contracts, maximum loss $4.20, call Pass`,
};
const FLOW = ["findings", "comparison", "call", "thesis", "scenarios", "preview", "paper_order"];
export const AT = new Date(Date.parse("2026-11-29T17:00:00Z")).toISOString();

/** Appends a step and moves the next step on. */
export function addStep(
  v: DecisionView,
  kind: string,
  actor: TimelineStep["actor"],
  summary: string,
  ref: Record<string, unknown> = {},
) {
  v.timeline.push({ at: AT, kind, actor, source: "Task 0xx", ref, summary, durationMs: 120 });
  const done = new Set(v.timeline.map((t) => t.kind));
  v.next = FLOW.find((k) => !done.has(k)) ?? null;
  v.latest[kind] = summary;
}

/** Runs a step: its summary, and a preview when the step is the preview. */
export function runStep(
  v: DecisionView,
  kind: string,
  actor: TimelineStep["actor"],
  call: string | undefined,
) {
  addStep(
    v,
    kind,
    actor,
    kind === "call" && call ? `Mantua's call: ${call}` : (SUMMARY[kind] ?? kind),
  );
  if (kind === "preview")
    v.previews.push({
      id: PREVIEW.id,
      expiresAt: "2099-01-01T00:01:00Z",
      expired: false,
      decision: null,
      call: "Pass",
    });
}

/** This week's slate as the server returns it (Task 020's calls). */
export const SLATE = {
  note: null,
  rows: [
    {
      gameId: "2026_13_NYJ_MIA",
      contractId: "tok-mia",
      side: "yes",
      call: "Wait",
      summary: "wait",
    },
    { gameId: "2026_13_BUF_KC", contractId: "tok-kc", side: "no", call: "Pass", summary: "pass" },
  ],
};

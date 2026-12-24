/**
 * Task 033 — a decision as the UI and chat both see it, read fresh each
 * time (a decision resumed days later shows today's data, and its old
 * previews stay expired): the timeline, the latest step of each kind, the
 * next step to offer, the contract, its previews with their state (Task
 * 028), the paper orders made from them (027), and the position (022).
 * Nothing is computed here.
 */

import type { DB } from "../../db/client.ts";
import { getPositions } from "../ledger/read.ts";
import { ordersOf } from "../paper-trading/orders-read.ts";
import { decisionsOf, getPreview } from "../preview/store.ts";
import { pick } from "../assistant/tools-util.ts";
import { latestByKind, nextStep, statusOf } from "./state.ts";
import { getDecision, stepsOf } from "./store.ts";

/** @returns the contract a decision is on: its own, or the latest one a step chose on its game */
export const contractOf = (
  d: { contractId: string | null },
  steps: readonly { ref: Record<string, unknown> }[],
): string | null =>
  d.contractId ??
  [...steps]
    .reverse()
    .map((s) => (s.ref["input"] as { contractId?: string } | undefined)?.contractId)
    .find((c) => typeof c === "string") ??
  null;

/**
 * @param db the Drizzle client
 * @param id the decision
 * @param now unix ms
 * @returns the decision's view, or null when there is no such decision
 */
export async function decisionView(db: DB, id: string, now: number) {
  const d = await getDecision(db, id);
  if (!d) return null;
  const steps = await stepsOf(db, id);
  const contractId = contractOf(d, steps);
  const previewIds = [
    ...new Set(
      steps.flatMap((s) => (typeof s.ref["previewId"] === "string" ? [s.ref["previewId"]] : [])),
    ),
  ];
  const previews = [];
  for (const pid of previewIds) {
    const p = await getPreview(db, pid);
    if (!p) continue;
    const decided = (await decisionsOf(db, pid)).at(-1);
    previews.push({
      id: pid,
      expiresAt: new Date(p.frozen.expiresAt).toISOString(),
      expired: now > p.frozen.expiresAt,
      decision: decided ? decided.decision : null,
      confirm: p.preview.confirm,
      call: p.preview.call,
    });
  }
  const orders = previewIds.length
    ? (await ordersOf(db, "live_paper"))
        .filter(
          (o) => typeof o.order.previewId === "string" && previewIds.includes(o.order.previewId),
        )
        .map((o) =>
          pick(o.order, [
            "id",
            "accountId",
            "contractId",
            "state",
            "quantity",
            "filled",
            "limitPrice",
            "previewId",
          ]),
        )
    : [];
  const positions = contractId
    ? (await getPositions(db, "paper", now)).positions
        .filter((p) => p.contractId === contractId)
        .map((p) =>
          pick(p, [
            "accountId",
            "contractId",
            "quantity",
            "averageCost",
            "costBasis",
            "lotMethod",
            "status",
          ]),
        )
    : [];
  return {
    decision: d,
    status: statusOf(steps),
    contractId,
    timeline: steps.map((s) => ({ ...s, at: new Date(s.at).toISOString() })),
    latest: Object.fromEntries(Object.entries(latestByKind(steps)).map(([k, s]) => [k, s.summary])),
    next: nextStep(steps),
    previews,
    orders,
    positions,
    account: "paper",
  };
}

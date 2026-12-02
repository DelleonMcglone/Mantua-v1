/**
 * Task 013 — the contract-spec alerts, alongside the platform's
 * (`/api/ops/alerts`, logged on every read): a contract whose rules text
 * changed and awaits review (warn), and a flagged settlement — a payout
 * that disagrees with the spec (critical), a dispute, an equal split or a
 * late settlement (warn). Pure.
 */

import type { Alert } from "../alerts.ts";

const RUNBOOK = "docs/tasks/013-contract-specifications.md";

export interface SpecAlertInput {
  changedForReview: { contractId: string; version: number }[];
  settlementFlags: { contractId: string; gameId: string | null; flags: string[] }[];
}

/**
 * @param i the open review items and flagged settlements
 * @returns zero or more alerts
 */
export function contractSpecAlerts(i: SpecAlertInput): Alert[] {
  const out: Alert[] = [];
  if (i.changedForReview.length > 0) {
    const ids = i.changedForReview
      .slice(0, 5)
      .map((c) => `${c.contractId.slice(0, 12)}… v${String(c.version)}`);
    out.push({
      id: "contract-spec-changed",
      severity: "warn",
      title: "Contract rules changed: review",
      detail: `${String(i.changedForReview.length)} contract spec version(s) with new rules text: ${ids.join(", ")}`,
      runbook: RUNBOOK,
    });
  }
  const by = (f: string) => i.settlementFlags.filter((s) => s.flags.includes(f));
  const mismatch = by("mismatch");
  if (mismatch.length > 0) {
    out.push({
      id: "contract-settlement-mismatch",
      severity: "critical",
      title: "Settlement disagrees with the contract spec",
      detail: `${String(mismatch.length)} contract(s) paid other than the spec predicts from the official result: ${mismatch
        .slice(0, 5)
        .map((s) => s.gameId ?? s.contractId)
        .join(", ")}`,
      runbook: RUNBOOK,
    });
  }
  for (const [flag, title] of [
    ["disputed", "Settlement disputed"],
    ["equal_split", "Settlement paid an equal split"],
    ["late", "Settlement late"],
    ["no_spec", "Settlement with no spec in force"],
  ] as const) {
    const hit = by(flag);
    if (hit.length > 0)
      out.push({
        id: `contract-settlement-${flag}`,
        severity: "warn",
        title,
        detail: `${String(hit.length)} contract(s): ${hit
          .slice(0, 5)
          .map((s) => s.gameId ?? s.contractId)
          .join(", ")}`,
        runbook: RUNBOOK,
      });
  }
  return out;
}

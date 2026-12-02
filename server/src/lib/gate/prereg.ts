/**
 * Task 011 — pre-registration timing: a plan passes only if it was
 * committed before every run it governs was created. Pure.
 */

export interface Plan {
  name: string;
  /** Commit time of the plan, unix ms. */
  commitMs: number;
}

export function preregistered(plan: Plan, runs: readonly { runId: string; createdMs: number }[]) {
  const late = runs.filter((r) => r.createdMs <= plan.commitMs).map((r) => r.runId);
  return {
    plan: plan.name,
    commitMs: plan.commitMs,
    runs: runs.length,
    late,
    pass: late.length === 0,
  };
}

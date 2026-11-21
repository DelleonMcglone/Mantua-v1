/**
 * Task 011 — the vault access log check: exactly one opening for
 * "evaluation" (or more only with a logged rerun reason), every opening
 * followed by its completion, and nothing else but logged
 * "reproduction" openings. Pure.
 */

export interface LogEntry {
  at: string;
  event: string;
  planId: string;
  purpose: string;
  rerunReason?: string;
}

export function checkVaultLog(log: readonly LogEntry[]) {
  const problems: string[] = [];
  const opened = log.filter((e) => e.event === "opened");
  const evals = opened.filter((e) => e.purpose === "evaluation");
  if (evals.length === 0) problems.push("no evaluation opening");
  if (evals.slice(1).some((e) => !e.rerunReason))
    problems.push("a second evaluation without a documented rerun reason");
  for (const e of opened)
    if (e.purpose !== "evaluation" && e.purpose !== "reproduction")
      problems.push(`opening for an unknown purpose: ${e.purpose}`);
  const open = new Map<string, number>();
  for (const e of log) {
    const k = `${e.planId}|${e.purpose}`;
    if (e.event === "opened") open.set(k, (open.get(k) ?? 0) + 1);
    if (e.event === "completed") open.set(k, (open.get(k) ?? 0) - 1);
  }
  for (const [k, n] of open) if (n !== 0) problems.push(`${k}: an opening without its completion`);
  return {
    openings: opened.length,
    evaluations: evals.length,
    reproductions: opened.length - evals.length,
    problems,
    pass: problems.length === 0,
  };
}

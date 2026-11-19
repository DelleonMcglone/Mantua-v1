/**
 * Task 007 — the one door into the vault.
 *
 * `openVault` refuses unless: the plan id is the pre-registered plan's;
 * the plan file is committed and unchanged since its commit; and, for an
 * evaluation, the vault has not been evaluated before under this plan — a
 * second evaluation needs a `rerunReason` naming a documented bug in the
 * evaluation code, and that reason is logged. Every opening and every
 * completion is appended to the access log with the plan's commit and
 * hash and the code's git head. File and git access are injected
 * (`VaultDeps`), so the rules are tested without touching either.
 */

import { issueAccess, type VaultAccess } from "./seasons.ts";

export const PLAN_ID = "evaluation-plan-007";
export const PLAN_PATH = "docs/evaluation-plan-007.md";
export const LOG_PATH = "docs/vault/access-log.jsonl";

export interface VaultLogEntry {
  at: string;
  event: "opened" | "completed";
  planId: string;
  purpose: string;
  planCommit: string;
  planSha256: string;
  gitHead: string;
  rerunReason?: string;
  note?: string;
}

export interface PlanStatus {
  exists: boolean;
  /** Tracked by git. */
  tracked: boolean;
  /** No uncommitted change. */
  clean: boolean;
  commit: string;
  sha256: string;
}

export interface VaultDeps {
  planStatus(): PlanStatus;
  readLog(): VaultLogEntry[];
  appendLog(e: VaultLogEntry): void;
  now(): Date;
  gitHead(): string;
}

export interface VaultRequest {
  planId: string;
  purpose: "evaluation";
  /** Required for any evaluation after the first: the documented evaluation-code bug being fixed. */
  rerunReason?: string;
}

/**
 * @returns vault access, after every check passed and the opening was logged
 * @throws when a check fails; nothing is logged then
 */
export function openVault(req: VaultRequest, deps: VaultDeps): VaultAccess {
  if (req.planId !== PLAN_ID)
    throw new Error(`unknown plan id ${req.planId}; the vault opens only under ${PLAN_ID}`);
  const plan = deps.planStatus();
  if (!plan.exists || !plan.tracked || !plan.clean)
    throw new Error(`${PLAN_PATH} must be committed and unchanged before the vault opens`);
  const before = deps
    .readLog()
    .filter((e) => e.planId === req.planId && e.purpose === req.purpose && e.event === "opened");
  const reason = req.rerunReason?.trim();
  if (before.length && !reason)
    throw new Error(
      `the vault is evaluated once under ${PLAN_ID}; a re-run needs a documented evaluation-code bug as rerunReason`,
    );
  const base = {
    planId: req.planId,
    purpose: req.purpose,
    planCommit: plan.commit,
    planSha256: plan.sha256,
    gitHead: deps.gitHead(),
    ...(reason ? { rerunReason: reason } : {}),
  };
  const openedAt = deps.now().toISOString();
  deps.appendLog({ at: openedAt, event: "opened", ...base });
  return issueAccess({
    planId: req.planId,
    openedAt,
    complete: (note: string) => {
      deps.appendLog({ at: deps.now().toISOString(), event: "completed", ...base, note });
    },
  });
}

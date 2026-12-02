/**
 * Task 010 — the human-approval guard on promotion and restore. The
 * command must run at an interactive terminal and the person must type
 * the exact statement naming the model, version and slot. An agent's
 * shell is not interactive, so an agent can prepare the evidence report
 * but cannot approve. Pure.
 */

export interface ApprovalCheck {
  isTTY: boolean;
  typed: string;
  expected: string;
}

/** The statement the owner types to promote `model@version` in `slot`. */
export const promotionStatement = (model: string, version: string, slot: string): string =>
  `I approve promoting ${model}@${version} to production for ${slot}`;

/** The statement the owner types to lift the kill switch on `slot`. */
export const restoreStatement = (slot: string): string =>
  `I approve restoring production for ${slot}`;

/** Throws unless a human at a terminal typed the exact statement. */
export function requireHumanApproval(c: ApprovalCheck): void {
  if (!c.isTTY)
    throw new Error("approval needs an interactive terminal: run this command yourself");
  if (c.typed.trim() !== c.expected)
    throw new Error(`approval refused: type the exact statement "${c.expected}"`);
}

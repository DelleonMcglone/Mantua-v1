/**
 * The home page's Sports Agent card: what it says for each account state.
 * Pure. The card never claims there is no agent, an active agent or a zero
 * balance unless the account's own data says so.
 */
export interface AgentCardInput {
  authReady: boolean;
  authenticated: boolean;
  /** From the agent portfolio read (`useAgentPortfolio`). */
  agentAddress: string | null;
  notProvisioned: boolean;
  error: string | null;
  /** USD value of the agent wallet; null until the read has answered. */
  balanceUsd: number | null;
  /** From the agent policy read; undefined while loading, null if it failed. */
  status: "active" | "paused" | null | undefined;
}

export type AgentCardAction = "login" | "create" | "manage" | "retry" | "none";

export interface AgentCardView {
  title: string;
  description: string;
  cta: string;
  action: AgentCardAction;
  /** Shown only for an agent that exists, and only when known. */
  status?: "Active" | "Paused";
  balanceUsd?: number;
}

const CREATE_TITLE = "Create Your Sports Agent";
const CREATE_TEXT = "Configure a personalized agent to support your research and trading strategy.";
const OWN_TITLE = "Your Sports Agent";

export function agentCardView(input: AgentCardInput): AgentCardView {
  if (!input.authReady) {
    return { title: OWN_TITLE, description: "Loading…", cta: "Manage Agent", action: "none" };
  }
  if (!input.authenticated) {
    return { title: CREATE_TITLE, description: CREATE_TEXT, cta: "Create Agent", action: "login" };
  }
  if (input.agentAddress) {
    return {
      title: OWN_TITLE,
      description: "Configure and manage your agent.",
      cta: "Manage Agent",
      action: "manage",
      ...(input.status ? { status: input.status === "paused" ? "Paused" : "Active" } : {}),
      ...(input.balanceUsd !== null ? { balanceUsd: input.balanceUsd } : {}),
    };
  }
  if (input.notProvisioned) {
    return { title: CREATE_TITLE, description: CREATE_TEXT, cta: "Create Agent", action: "create" };
  }
  if (input.error) {
    return {
      title: OWN_TITLE,
      description: "Your agent's status is unavailable right now.",
      cta: "Retry",
      action: "retry",
    };
  }
  return {
    title: OWN_TITLE,
    description: "Checking your agent…",
    cta: "Manage Agent",
    action: "none",
  };
}

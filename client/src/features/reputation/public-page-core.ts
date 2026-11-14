/**
 * Task 070 / AE-005, D-151 — the pure half of the public-page settings
 * panel: the wire shapes of `/api/agent/profile` and the handle rule the
 * server enforces, so the form can say no before the request.
 */

export interface AgentProfile {
  handle: string;
  displayName: string;
  bio: string;
  walletAddress: string;
  isPublic: boolean;
  updatedAt: string;
}

export interface ProfileResponse {
  profile: AgentProfile | null;
  pageUrl: string | null;
}

export const HANDLE_RULE = /^[a-z0-9_]{3,24}$/;

/** The same rule the server applies. */
export function handleProblem(handle: string): string | null {
  if (handle.length < 3) return "At least 3 characters.";
  if (handle.length > 24) return "At most 24 characters.";
  if (!HANDLE_RULE.test(handle)) return "Lower-case letters, digits and underscores only.";
  return null;
}

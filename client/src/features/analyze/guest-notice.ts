/** What the research chat tells a signed-out visitor about their questions. Pure. */
import type { Turn } from "./analyze-turns.ts";

export const GUEST_LIMIT = 3;
export const GUEST_WELCOME =
  "Research matchups, analyze market odds and ask up to 3 questions without creating an account.";
export const GUEST_SIGN_IN =
  "Sign in to continue your conversation, access personalized insights and manage your portfolio.";

/**
 * @param turns the thread
 * @param remaining the questions left as the server last said, or null when unknown
 * @returns the message and whether it offers the sign-in; null when there is
 *          nothing to say, or a reply is still arriving
 */
export function guestNotice(
  turns: readonly Turn[],
  remaining: number | null,
): { text: string; signIn: boolean } | null {
  const last = turns.at(-1);
  if (last?.role === "chat") {
    if (last.streaming) return null;
    // The server's own reason: a network's limit is not this visitor's.
    if (last.needsLogin) return { text: last.failed ?? GUEST_SIGN_IN, signIn: true };
  }
  if (remaining === null) return null;
  if (remaining <= 0) return { text: GUEST_SIGN_IN, signIn: true };
  if (remaining >= GUEST_LIMIT)
    return turns.length === 0 ? { text: GUEST_WELCOME, signIn: false } : null;
  return {
    text: `You have ${String(remaining)} guest ${remaining === 1 ? "question" : "questions"} remaining.`,
    signIn: false,
  };
}

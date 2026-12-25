/**
 * The signed-out visitor's question allowance: the rules, with no database.
 * Three answered questions per browser, then sign-in. The two ceilings
 * exist because a browser can clear its cookie: they bound what one network,
 * and all visitors together, can spend on the model.
 */

export const GUEST_QUESTION_LIMIT = 3;
/** The allowance looks back this far, so it renews a month after it was used. */
export const GUEST_WINDOW_DAYS = 30;
/** Questions per network in 24 hours. */
export const NETWORK_DAILY_LIMIT = 12;
/** Questions per network in 24 hours counting failed ones too: far above
 *  what an outage makes a person retry, and an end to a loop of failures. */
export const NETWORK_DAILY_ATTEMPTS = 40;
/** Questions from all signed-out visitors in 24 hours. */
export const GLOBAL_DAILY_LIMIT = 300;
/** Longer than the longest answer (the function's 300 s limit): a hold older
 *  than this belongs to a request that died, and no longer counts. */
export const HOLD_MINUTES = 6;
/** Prior turns a signed-out question may carry: the two exchanges before it
 *  and one spare, so a made-up history cannot inflate a request. */
export const GUEST_HISTORY_TURNS = 6;

export const SIGN_IN_MESSAGE =
  "Sign in to continue your conversation, access personalized insights and manage your portfolio.";

export interface GuestCounts {
  /** This browser's answered questions in the window. */
  answered: number;
  /** This browser's questions still being answered. */
  held: number;
  /** This network's questions in 24 hours: answered, held and abandoned. */
  network: number;
  /** The same with the failed ones. */
  attempts: number;
  /** `network`, for every signed-out visitor. */
  global: number;
}

export type GuestRefusal = "used_up" | "busy" | "network_limit" | "global_limit" | "unavailable";

/** @returns why another question may not start now, or null when it may */
export function refusalFor(c: GuestCounts): GuestRefusal | null {
  if (c.answered >= GUEST_QUESTION_LIMIT) return "used_up";
  if (c.answered + c.held >= GUEST_QUESTION_LIMIT) return "busy";
  if (c.network >= NETWORK_DAILY_LIMIT || c.attempts >= NETWORK_DAILY_ATTEMPTS)
    return "network_limit";
  if (c.global >= GLOBAL_DAILY_LIMIT) return "global_limit";
  return null;
}

/** What the visitor is told. Every refusal but "busy" is answered by signing in. */
export const REFUSALS: Record<GuestRefusal, { status: number; code: string; error: string }> = {
  used_up: { status: 401, code: "LOGIN_REQUIRED", error: SIGN_IN_MESSAGE },
  busy: {
    status: 429,
    code: "GUEST_BUSY",
    error: "Your last question is still being answered. Try again in a moment.",
  },
  network_limit: {
    status: 401,
    code: "LOGIN_REQUIRED",
    error: "Guest questions from your network are used up for today. Sign in to continue.",
  },
  global_limit: {
    status: 401,
    code: "LOGIN_REQUIRED",
    error: "Guest questions are unavailable right now. Sign in to continue.",
  },
  unavailable: {
    status: 401,
    code: "LOGIN_REQUIRED",
    error: "Guest questions are unavailable right now. Sign in to continue.",
  },
};

/**
 * How a question ended. Only "answered" uses up one of the three.
 * "abandoned" is free to the browser and counted by the ceilings, because
 * the model was paid for; "failed" is a fault on our side.
 */
export type GuestOutcome = "answered" | "abandoned" | "failed";

/**
 * An answer the visitor walked away from still counts once any of it was
 * sent, or leaving early would make every question free. A fault on our
 * side never counts, even after some text. A turn that ran to its end with
 * no answer is the visitor's to retry, but not a way around the ceilings: a
 * question can be worded to cause one, and it is the dearest kind.
 */
export function outcomeOf(turn: { failed: boolean; answerSent: boolean }): GuestOutcome {
  if (turn.failed) return "failed";
  return turn.answerSent ? "answered" : "abandoned";
}

/** The prior turns a signed-out question may carry; they must open with the visitor's. */
export function guestHistory<T extends { role: string }>(history: readonly T[]): T[] {
  const recent = history.slice(-GUEST_HISTORY_TURNS);
  const first = recent.findIndex((t) => t.role === "user");
  return first < 0 ? [] : recent.slice(first);
}

/**
 * Keeps the Analyze & Research thread for the life of the browser tab
 * (owner, 2026-12-13): a visitor who uses their three questions and then
 * signs in must come back to the same conversation, not an empty panel.
 * Signing in can reload the page or remount the panel, and the thread used
 * to live only in the panel's state.
 *
 * The stored thread names its owner: an account, or null for a visitor who
 * has not signed in. A visitor's thread goes to the account they sign in
 * with; an account's is shown to that account only (D-201).
 *
 * Session storage, so a new tab or a new visit starts fresh, as before.
 * Pure apart from the storage it is handed.
 */
import type { ChatStep, ChatTurn, Turn } from "./analyze-turns.ts";

export const THREAD_STORAGE_KEY = "mantua:analyze-thread";

/** The part of `Storage` this module uses; a test passes a plain object. */
export interface ThreadStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const INTERRUPTED = "This answer was interrupted. Ask again to get it.";

function isTurn(value: unknown): value is Turn {
  if (typeof value !== "object" || value === null) return false;
  const t = value as Record<string, unknown>;
  if (typeof t["id"] !== "string" || typeof t["text"] !== "string") return false;
  if (t["role"] === "user") return true;
  return (
    t["role"] === "chat" &&
    typeof t["question"] === "string" &&
    Array.isArray(t["parts"]) &&
    Array.isArray(t["steps"])
  );
}

/** A reply that was still arriving when the page went away cannot resume. */
function settle(turn: Turn): Turn {
  if (turn.role !== "chat" || !turn.streaming) return turn;
  const settled: ChatTurn = {
    ...turn,
    streaming: false,
    steps: turn.steps.map((s) => (s.status === "running" ? { ...s, status: "error" } : s)),
  };
  return turn.needsLogin || turn.failed ? settled : { ...settled, failed: INTERRUPTED };
}

/** The account a thread belongs to; null for a visitor who has not signed in. */
export type ThreadOwner = string | null;

/** @returns whether a thread kept for `from` may be shown to `to` */
export function mayContinue(from: ThreadOwner, to: ThreadOwner): boolean {
  return from === null || from === to;
}

/**
 * @param storage where the thread is kept
 * @param owner who is reading it
 * @returns the stored thread, oldest turn first; empty when there is none or it cannot be read
 */
export function loadThread(storage: ThreadStorage, owner: ThreadOwner): Turn[] {
  try {
    const raw = storage.getItem(THREAD_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return [];
    const { owner: from, turns } = parsed as { owner?: unknown; turns?: unknown };
    if (from !== null && typeof from !== "string") return [];
    if (!mayContinue(from, owner)) return [];
    if (!Array.isArray(turns) || !turns.every(isTurn)) return [];
    return turns.map(settle);
  } catch {
    return [];
  }
}

/** A step without its result; one shown in full says that its figures are gone. */
function withoutData({ data: _data, ...rest }: ChatStep): ChatStep {
  return rest.display === "card" ? { ...rest, dropped: true } : rest;
}

/**
 * Stores the thread, or clears it when it is empty. If the data the replies
 * read is too large to store, the text is stored without it.
 *
 * @param storage where the thread is kept
 * @param owner whose thread it is
 * @param turns the thread
 */
export function saveThread(
  storage: ThreadStorage,
  owner: ThreadOwner,
  turns: readonly Turn[],
): void {
  try {
    if (turns.length === 0) {
      storage.removeItem(THREAD_STORAGE_KEY);
      return;
    }
    try {
      storage.setItem(THREAD_STORAGE_KEY, JSON.stringify({ owner, turns }));
    } catch {
      const light = turns.map((t) =>
        t.role === "chat" ? { ...t, steps: t.steps.map(withoutData) } : t,
      );
      storage.setItem(THREAD_STORAGE_KEY, JSON.stringify({ owner, turns: light }));
    }
  } catch {
    // Storage unavailable or still too large: the thread lives in memory only.
  }
}

/**
 * @param turns the thread
 * @returns the question whose reply was refused for want of a sign-in, when
 *          it is the last thing in the thread; otherwise null
 */
export function questionAwaitingLogin(turns: readonly Turn[]): string | null {
  const last = turns.at(-1);
  return last?.role === "chat" && last.needsLogin === true ? last.question : null;
}

/**
 * @param turns the thread
 * @returns the thread without its last question and reply, for asking that question again
 */
export function withoutLastExchange(turns: readonly Turn[]): Turn[] {
  const last = turns.at(-1);
  if (last?.role !== "chat") return [...turns];
  const before = turns.at(-2);
  return turns.slice(0, before?.role === "user" && before.text === last.question ? -2 : -1);
}

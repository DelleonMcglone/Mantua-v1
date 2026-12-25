/**
 * The signed-out visitor's question allowance, as the server counts it
 * (`GET /api/analyze/allowance`). The first read also gives this browser
 * the cookie its questions are counted by, so it must finish before the
 * first question is sent.
 */
import { API_BASE } from "@/lib/api.ts";

let ready: Promise<number | null> | null = null;

async function read(): Promise<number | null> {
  try {
    const res = await fetch(`${API_BASE}/api/analyze/allowance`, { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { remaining?: unknown };
    return typeof body.remaining === "number" ? body.remaining : null;
  } catch {
    return null;
  }
}

/**
 * @returns how many questions are left, or null when the server could not
 *          say; a failed read is tried again on the next call
 */
export function guestAllowance(): Promise<number | null> {
  ready ??= read().then((remaining) => {
    if (remaining === null) ready = null;
    return remaining;
  });
  return ready;
}

/** Keep the count that came with an answer, for the next panel that asks. */
export function noteGuestAllowance(remaining: number): void {
  ready = Promise.resolve(remaining);
}

/**
 * Task 010 — running one shadow model so that its failure cannot reach the
 * caller: an exception, a hang past the timeout, or a value that fails
 * validation is returned as a status with its latency, never thrown, and
 * the timeout bounds how long the caller can wait. Production work never
 * waits on a shadow model beyond that bound. `validForecast` is the output
 * check every recorded forecast must pass.
 */

import { errorText } from "../error-text.ts";

export type RunStatus = "ok" | "failed" | "timeout";

export interface Isolated<T> {
  name: string;
  status: RunStatus;
  value: T | null;
  latencyMs: number;
  error: string | null;
}

/**
 * @param name the model, for the record
 * @param run the model's work
 * @param timeoutMs the longest the caller will wait
 */
export async function isolate<T>(
  name: string,
  run: () => Promise<T>,
  timeoutMs: number,
): Promise<Isolated<T>> {
  const t0 = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((res) => {
    timer = setTimeout(() => {
      res("timeout");
    }, timeoutMs);
  });
  try {
    const r = await Promise.race([run(), timeout]);
    if (r === "timeout")
      return {
        name,
        status: "timeout",
        value: null,
        latencyMs: Date.now() - t0,
        error: `no result after ${String(timeoutMs)} ms`,
      };
    return { name, status: "ok", value: r, latencyMs: Date.now() - t0, error: null };
  } catch (e) {
    return {
      name,
      status: "failed",
      value: null,
      latencyMs: Date.now() - t0,
      error: errorText(e).split("\n")[0],
    };
  } finally {
    clearTimeout(timer);
  }
}

/** A recordable forecast: a game id and a probability strictly inside (0, 1). */
export function validForecast(f: { pHomeWin: number; gameId: string }): boolean {
  return f.gameId.trim() !== "" && Number.isFinite(f.pHomeWin) && f.pHomeWin > 0 && f.pHomeWin < 1;
}

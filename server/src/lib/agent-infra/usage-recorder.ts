/**
 * Records model calls for one request. Handed to `createGatedModel`; with
 * none, nothing is recorded. No live surface uses it yet.
 *
 * Recording never changes the request it records. Nothing here throws into
 * it; a write is tried twice under one call id, so a retry cannot become a
 * second row; and across the whole request at most `maxWaitMs` is spent
 * waiting, after which writes are started but not waited for. A write that
 * fails or is not confirmed in time is logged by the shape of its error,
 * never its text (a database error quotes the values), and raises one alert
 * per recorder; the store keeps it to one an hour across all of them.
 *
 * One recorder serves one request. It makes that request's id itself, at
 * random, and takes none: a stored row cannot be removed, so nothing that
 * leads back to a user, session, wallet or chat may be put in it. The clock,
 * log and store are handed in.
 */

import { randomUUID } from "node:crypto";
import { diagnosticOf, type FailureDiagnostic, type ProviderFailureKind } from "./provider.ts";
import type { PriceBook } from "./model-prices.ts";
import { type CallEnd, type UsageRow, usageRow, type UsageSurface } from "./usage-record.ts";

/** One call to a provider, from just before it is sent. Its end is reported once. */
export interface CallInProgress {
  answered(response: unknown): Promise<void>;
  failed(failure: ProviderFailureKind, error: unknown): Promise<void>;
}
export interface UsageRecorder {
  begin(provider: string, destination: string): CallInProgress;
}

export interface UsageLogLine {
  event: "model_usage_write_failed" | "model_usage_alert_failed";
  reason: "error" | "timeout";
  diagnostic: FailureDiagnostic | null;
}

export interface UsageRecorderOptions {
  surface: UsageSurface;
  /** Stores a row; the same call id twice stores one. */
  write(row: UsageRow): Promise<void>;
  /** Tells the operator that records are being lost. */
  alert(): Promise<void>;
  log(line: UsageLogLine): void;
  now(): number;
  maxWaitMs?: number;
  prices?: PriceBook;
}

export const DEFAULT_MAX_WAIT_MS = 2_000;

export function createUsageRecorder(opts: UsageRecorderOptions): UsageRecorder {
  const requestId = randomUUID();
  const maxWaitMs = opts.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
  let waitedMs = 0;
  let alerted = false;

  const log = (
    event: UsageLogLine["event"],
    reason: UsageLogLine["reason"],
    error: unknown = null,
  ): void => {
    try {
      opts.log({ event, reason, diagnostic: error === null ? null : diagnosticOf(error) });
    } catch {
      // Nothing is left to tell.
    }
  };
  const lost = async (reason: "error" | "timeout", error: unknown = null): Promise<void> => {
    log("model_usage_write_failed", reason, error);
    if (alerted) return;
    alerted = true;
    try {
      await opts.alert();
    } catch (e) {
      log("model_usage_alert_failed", "error", e);
    }
  };

  /** Never rejects. */
  const store = async (row: () => UsageRow): Promise<void> => {
    try {
      const made = row();
      try {
        await opts.write(made);
      } catch {
        await opts.write(made);
      }
    } catch (e) {
      await lost("error", e);
    }
  };

  /** Waits for the work, but never past what is left of the request's waiting time. */
  const bounded = async (work: Promise<void>): Promise<void> => {
    const left = maxWaitMs - waitedMs;
    // Written so that a limit that is not a number does not wait.
    if (!(left > 0)) return;
    const started = performance.now();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => {
        resolve("late");
      }, left);
    });
    const first = await Promise.race([work, late]);
    clearTimeout(timer);
    waitedMs += performance.now() - started;
    if (first === "late") {
      waitedMs = maxWaitMs;
      // Not waited for: the alert goes to the store that is not answering.
      void lost("timeout");
    }
  };

  return {
    begin(provider, destination) {
      // Fixed before the request is sent: the price is the one in force then.
      const context = {
        callId: randomUUID(),
        requestId,
        surface: opts.surface,
        provider,
        destination,
        calledAtMs: opts.now(),
      };
      const end = (e: CallEnd): Promise<void> =>
        bounded(store(() => usageRow(context, e, opts.prices)));
      return {
        answered: (response) => end({ kind: "answered", response }),
        failed: (failure, error) => end({ kind: "failed", failure, error }),
      };
    },
  };
}

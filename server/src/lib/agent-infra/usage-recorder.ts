/**
 * Records model calls for one request. Handed to `createGatedModel`; with
 * none, nothing is recorded. Used by the ops assistant's new loop only.
 *
 * Recording never changes the request it records. Nothing here throws into
 * it or leaves a rejected promise unhandled, and a write is tried twice under
 * one call id, so a retry cannot become a second row. The whole request
 * spends at most `maxWaitMs` waiting, calls that overlap included: it is one
 * allowance of wall time, used while anything is waited for. After it, writes
 * are started but not waited for.
 *
 * A record that is not known to be stored leaves one log line: its write
 * failed ("error"), did not finish in the time left ("timeout"), or was
 * started when no time was left ("not_waited"). The last two may still land.
 * The line holds the shape of the error, never its text (a database error
 * quotes the values).
 *
 * Each recorder also raises one alert, and the store keeps it to one an hour
 * across all of them. A write that failed asks for it, whenever it fails. So
 * does one still unfinished after at least half of the allowance. One that
 * had less than that, or was not waited for, does not: a store that is only
 * slow uses up the allowance too, and its records land.
 *
 * Two losses leave log lines and no alert. The alert is a row in the same
 * database, so there is none while the database is down. It is also dated by
 * the same clock, so there is none while the clock throws or gives no time.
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
  reason: "error" | "timeout" | "not_waited";
  diagnostic: FailureDiagnostic | null;
}

export interface UsageRecorderOptions {
  surface: UsageSurface;
  /** Stores a row; the same call id twice stores one. */
  write(row: UsageRow): Promise<void>;
  /**
   * Tells the operator that records are being lost. False: not told, and not
   * known to have been, so the next lost record tries again.
   */
  alert(): Promise<boolean>;
  /** What it returns is ignored; if that is a promise, so is its rejection. */
  log(line: UsageLogLine): unknown;
  now(): number;
  /** At most `MAX_WAIT_LIMIT_MS`. Not a finite number, or negative: the default. */
  maxWaitMs?: number;
  prices?: PriceBook;
}

export const DEFAULT_MAX_WAIT_MS = 2_000;
/** No request is held longer than this, whatever the caller asks for. */
export const MAX_WAIT_LIMIT_MS = 10_000;

const waitLimit = (asked: number | undefined): number =>
  asked === undefined || !Number.isFinite(asked) || asked < 0
    ? DEFAULT_MAX_WAIT_MS
    : Math.min(asked, MAX_WAIT_LIMIT_MS);

/** Runs a caller's function that should not return a promise. If it does, a rejection is dropped. */
function call<T>(f: () => T): T {
  const result = f();
  void Promise.resolve(result).catch(() => undefined);
  return result;
}

export function createUsageRecorder(opts: UsageRecorderOptions): UsageRecorder {
  const requestId = randomUUID();
  const maxWaitMs = waitLimit(opts.maxWaitMs);
  /** Wall time used up by earlier waits; the one going on now began at `since`. */
  let usedMs = 0;
  let waiting = 0;
  let since = 0;
  let alerted = false;

  const log = (
    event: UsageLogLine["event"],
    reason: UsageLogLine["reason"],
    error: unknown = null,
  ): void => {
    const diagnostic = error === null ? null : diagnosticOf(error);
    try {
      call(() => opts.log({ event, reason, diagnostic }));
    } catch {
      // Nothing is left to tell.
    }
  };
  /** Never rejects. */
  const alertOnce = async (): Promise<void> => {
    if (alerted) return;
    alerted = true;
    try {
      if (!(await opts.alert())) alerted = false;
    } catch (e) {
      log("model_usage_alert_failed", "error", e);
    }
  };

  /** Writes the row, and waits for it no longer than the request has left. Never rejects. */
  const store = async (row: () => UsageRow): Promise<void> => {
    let reported = false;
    /** Logs the record once, by the first reason found. */
    const report = (reason: UsageLogLine["reason"], error: unknown = null): void => {
      if (reported) return;
      reported = true;
      log("model_usage_write_failed", reason, error);
    };
    const write = async (): Promise<void> => {
      try {
        const made = row();
        try {
          await opts.write(made);
        } catch {
          await opts.write(made);
        }
      } catch (e) {
        report("error", e);
        await alertOnce();
      }
    };
    const work = write();
    const started = performance.now();
    if (waiting === 0) since = started;
    const left = maxWaitMs - usedMs - (started - since);
    if (left <= 0) {
      report("not_waited");
      return;
    }
    waiting += 1;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => {
        resolve("late");
      }, left);
    });
    const first = await Promise.race([work, late]);
    clearTimeout(timer);
    waiting -= 1;
    if (waiting === 0) usedMs += performance.now() - since;
    if (first === "late") {
      // A timer may fire a moment early; the time is used up all the same.
      usedMs = maxWaitMs;
      report("timeout");
      // Not waited for: the alert goes to the store that is not answering.
      if (left >= maxWaitMs / 2) void alertOnce();
    }
  };

  return {
    begin(provider, destination) {
      // Read before the request is sent: the price is the one in force then.
      let calledAtMs = NaN;
      let clockError: { error: unknown } | null = null;
      try {
        calledAtMs = call(() => opts.now());
      } catch (error) {
        clockError = { error };
      }
      const context = {
        callId: randomUUID(),
        requestId,
        surface: opts.surface,
        provider,
        destination,
        calledAtMs,
      };
      const end = (e: CallEnd): Promise<void> =>
        store(() => {
          if (clockError !== null) throw clockError.error;
          return usageRow(context, e, opts.prices);
        });
      return {
        answered: (response) => end({ kind: "answered", response }),
        failed: (failure, error) => end({ kind: "failed", failure, error }),
      };
    },
  };
}

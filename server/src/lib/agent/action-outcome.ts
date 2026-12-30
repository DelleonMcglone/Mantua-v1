/**
 * What is known of an action that raised an error. An error alone does not
 * say that nothing happened: a connection lost while a transaction is made
 * or polled, or a record that fails after the trade, leaves money that may
 * have moved. So an action is called failed only when the error proves it,
 * and otherwise its outcome is unknown (the same rule as `spend-progress.ts`).
 */

/** Raised before anything is sent, or for a transaction that ended without effect. */
const NOTHING_DONE: ReadonlySet<string> = new Set([
  "ExecutionRefusedError",
  "CircleTransactionFailedError",
  "TargetNotAllowedError",
  "SponsorshipNotConfiguredError",
  "CircleUnavailableError",
  "NoMarketError",
  "MarketsNotDeployedError",
  "MarketClosedError",
  "MarketUnfundedError",
  "MarketDataOutageError",
  "PriceUnavailableError",
  "MarketHookRevertError",
  "PaperTradeError",
  "InvalidDailyCapError",
  "AgentWalletNotFoundError",
  "UserNotFoundError",
  "SafetyError",
  "ComboLegMismatchError",
  "ComboDeadError",
  "ZodError",
]);

/** `circle/execute.ts`: the transaction ended, and did nothing. */
const ENDED = /^Circle transaction \S+ (?:FAILED|CANCELLED|DENIED)\b/;
/** Words of a lost connection, a time limit or a database, not of a rule of Mantua's. */
const LOST =
  /outcome pending|terminal state|returned no id|without a txHash|status code|failed query|fetch failed|network|socket|time[d ]?-?\s?out|timeout|aborted|terminated|ECONN|ENOTFOUND|EPIPE|\bHTTP\b|\bRPC\b|receipt/i;

const mayHaveGoneThrough = (message: string): boolean => !ENDED.test(message) && LOST.test(message);

/** @returns whether an action that raised this may have been done all the same */
export function outcomeUnknown(err: unknown): boolean {
  if (!(err instanceof Error)) return true;
  if (NOTHING_DONE.has(err.name)) return false;
  const { status, code } = err as { status?: unknown; code?: unknown };
  // Mantua's own refusals are plain errors with a sentence. Anything else came from outside.
  const own =
    err.name === "Error" && err.cause === undefined && status === undefined && code === undefined;
  return !own || mayHaveGoneThrough(err.message);
}

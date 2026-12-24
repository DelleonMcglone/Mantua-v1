/**
 * SC-10 — what is known about an agent spend that failed.
 *
 * A reservation may only be handed back when nothing was spent. An error alone
 * does not say so: a dropped connection while creating the transaction, or
 * while polling it, leaves a transaction that may still confirm. So the code
 * that sends the spending transaction reports how far it got, and the
 * reservation is kept unless the failure is certain (`spending-cap.ts`).
 */
export interface SpendProgress {
  /** UTC date of the ledger row holding the reservation: a refund names it (SC-4). */
  readonly spendDate: string;
  /** The spending transaction is about to be sent to Circle. */
  sending: () => void;
  /** Circle refused to create it, so it does not exist. */
  refused: () => void;
  /** Its pending execution is stored: the webhook finalizer settles it. */
  submitted: () => void;
}

/**
 * HTTP statuses with which Circle rejects a request outright. Left out on
 * purpose: 408 and 5xx (it may have been processed) and 409 (a transaction may
 * already exist).
 */
const REFUSED_STATUSES: ReadonlySet<unknown> = new Set([400, 401, 403, 404, 422, 429]);

/**
 * Circle's "use a new idempotency key" codes, sent as HTTP 403 and 400: an
 * earlier copy of the request may have created the transaction. We send a new
 * key each time, so only a replayed request could cause one.
 */
const DUPLICATE_KEY_CODES: ReadonlySet<number> = new Set([156020, 177607]);

/** Errors our own code raises before the request leaves the server. */
const NEVER_SENT: ReadonlySet<string> = new Set([
  "TargetNotAllowedError",
  "SponsorshipNotConfiguredError",
  "CircleUnavailableError",
]);

/**
 * Does this error, thrown by the CREATE call, prove the transaction was never
 * created? Only valid there: the same status from a poll says nothing.
 */
export function isCreateRefusal(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (NEVER_SENT.has(err.name)) return true;
  const { status, code } = err as { status?: unknown; code?: unknown };
  return REFUSED_STATUSES.has(status) && !DUPLICATE_KEY_CODES.has(Number(code));
}

/** Create the spending transaction, reporting how it went. */
export async function createSpend<T>(
  progress: SpendProgress | undefined,
  create: () => Promise<T>,
): Promise<T> {
  progress?.sending();
  try {
    return await create();
  } catch (err) {
    if (isCreateRefusal(err)) progress?.refused();
    throw err;
  }
}

/**
 * Task 022 — what a venue reports about an account, and the reader that
 * fetches it. A reader only reads: account history, the current cash and
 * positions, and the permissions of the credential it was given.
 *
 * No live reader exists. Each venue's account access is documented in
 * `docs/venues/` and integrated only after the owner approves it; until
 * then `readerFor` returns none, and tests use recorded, anonymized
 * fixtures through `fixtureReader`.
 */

export type RecordKind =
  | "deposit"
  | "withdrawal"
  | "buy"
  | "sell"
  | "fee"
  | "settlement"
  | "refund"
  | "transfer";
/** One row of a venue's account history. */
export interface VenueRecord {
  /** The venue's own id for the row. */
  recordId: string;
  kind: RecordKind;
  contractId: string | null;
  quantity: number | null;
  price: number | null;
  /** The cash moved, unsigned; the kind gives the direction. */
  amount: number;
  /** For a fee: the fill it belongs to. */
  forRecordId: string | null;
  /** For a fee: the side of that fill. */
  side: "buy" | "sell" | null;
  time: number;
}
/** What the venue says the account holds now. */
export interface VenueReport {
  fetchedAt: number;
  cash: number;
  /** Collateral behind resting orders, when the venue reports it. */
  lockedInOrders: number | null;
  positions: { contractId: string; quantity: number; averagePrice: number | null }[];
}
export interface VenueAccountReader {
  venue: string;
  /** The permissions of the credential in use, or null when the venue gives no way to check them. */
  permissions(): Promise<string[] | null>;
  history(sinceMs: number): Promise<VenueRecord[]>;
  report(): Promise<VenueReport>;
}

export const NO_APPROVED_READER =
  "no venue account reader is approved yet (see docs/venues/polymarket-account-api.md)";

/**
 * The approved live reader for a venue. None is approved, so none exists.
 * @param venue the venue
 */
export function readerFor(venue: string): VenueAccountReader | null {
  void venue;
  return null;
}

/** A reader over recorded data, for tests. `fail` makes every call throw, as an outage would. */
export function fixtureReader(data: {
  venue?: string;
  permissions?: string[] | null;
  records?: VenueRecord[];
  report: VenueReport;
  fail?: string;
}): VenueAccountReader {
  const or = <T>(v: T): Promise<T> =>
    data.fail ? Promise.reject(new Error(data.fail)) : Promise.resolve(v);
  return {
    venue: data.venue ?? "polymarket",
    permissions: () => or(data.permissions ?? ["read"]),
    history: (sinceMs) => or((data.records ?? []).filter((r) => r.time >= sinceMs)),
    report: () => or(data.report),
  };
}

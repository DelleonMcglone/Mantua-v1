/**
 * Plan B3 — a simulated routing run as the operator sees it, read from its
 * log. SIMULATION ONLY: every figure here is of a simulated order at a
 * simulated venue; none is in the paper ledger, and none is recomputed: what
 * the log does not hold is not shown. Pure.
 */

import {
  fold,
  fromMicro,
  type ExecEvent,
  type ExecState,
  type LocalOrder,
} from "../external-exec-sim/index.ts";
import type { SourceSnapshot } from "./sources.ts";
import type { Preview } from "./types.ts";

/** The key of the logged decision that nothing is routed. */
export const NOT_ROUTED = "router";

export type RoutingStatus = "filled" | "partly_filled" | "not_filled" | "not_routed" | "unfinished";

export interface RoutingRun {
  /** Said beside every figure. */
  label: "Simulation";
  previewId: string;
  status: RoutingStatus;
  /** Why nothing was routed or filled, or why the run is not finished; null otherwise. */
  reason: string | null;
  /** When the run's result was first logged, unix ms. */
  at: number;
  /** The recorded book the simulated venue was made from. */
  book: { snapshotId: number | null; receivedAt: number | null };
  venue: string;
  /** Contracts of the preview, of the simulated order, and filled. */
  requested: number;
  routed: number;
  filled: number;
  limitPrice: number | null;
  /** Null when nothing filled. */
  averagePrice: number | null;
  feesUsd: number | null;
  totalUsd: number | null;
  fills: { price: number; contracts: number; feeUsd: number }[];
  notes: string[];
}

/** Whether an order has ended and everything the venue says it filled is recorded. */
const ended = (o: LocalOrder): boolean =>
  ["filled", "cancelled", "rejected"].includes(o.status)
    ? (o.confirmed || !o.cancelRequested) && o.filledQty === o.venueFilledQty
    : (o.status === "pending" || o.status === "not_placed") &&
      o.abandoned !== null &&
      !o.inDoubt &&
      !o.attemptOpen;

/** Whether nothing is left to do for a run: every order ended, or the decision was not to route. */
export const finished = (s: ExecState): boolean =>
  s.orders.size > 0 ? [...s.orders.values()].every(ended) : s.blocked.length > 0;

/** A refusal by the simulator's own checks, in words. */
const inWords = (reason: string): string =>
  reason.startsWith("limit:policy")
    ? `the order is over a limit of the risk policy (${reason})`
    : reason === "expired"
      ? "the preview expired before the simulated order was sent"
      : reason;

/** A reason with the previewed team's name where the modules that gave it have the contract's id. */
export const inPlainWords = (p: Preview, src: SourceSnapshot, reason: string): string =>
  reason.replaceAll(p.input.contractId, src.contract.outcomeLabel);

const NOTES = [
  "Simulation only: no order reached a venue, no money moved, and nothing was added to the paper portfolio or its results. The paper order is separate.",
  "Only one venue's prices are recorded, so there was one venue to route to. This is not a comparison between venues.",
  "The simulated order fills at once or not at all: what is left unfilled does not wait on the book, while a paper limit order does.",
  "It fills against the prices recorded with the preview, as if nobody else traded and with no delay. A real order could do worse.",
];

/**
 * @param p the recorded preview
 * @param src its source snapshot
 * @param events the run's whole log
 * @returns the run, or null when none was decided
 */
export function runView(
  p: Preview,
  src: SourceSnapshot,
  events: readonly ExecEvent[],
): RoutingRun | null {
  const s = fold(events);
  const orders = [...s.orders.values()];
  if (orders.length === 0 && s.blocked.length === 0) return null;
  const sum = (f: (o: LocalOrder) => bigint): bigint => orders.reduce((a, o) => a + f(o), 0n);
  const fills = orders.flatMap((o) => o.fills);
  const filled = sum((o) => o.filledQty);
  const routed = sum((o) => o.intent.qty);
  const notional = fills.reduce((a, f) => a + f.priceMicro * f.qty, 0n);
  const fees = fills.reduce((a, f) => a + f.feeMicro, 0n);
  const done = finished(s);
  const status: RoutingStatus =
    orders.length === 0
      ? "not_routed"
      : !done
        ? "unfinished"
        : filled === 0n
          ? "not_filled"
          : filled < BigInt(Math.round(p.input.size))
            ? "partly_filled"
            : "filled";
  const why: Record<RoutingStatus, string | null> = {
    filled: null,
    partly_filled:
      "the recorded book did not hold the whole size within the limit, or the free paper capital did not cover it",
    not_filled: inWords(
      orders.map((o) => o.rejectReason ?? o.abandoned).find((r) => r !== null) ??
        "nothing on the recorded book was within the limit",
    ),
    not_routed: inWords(s.blocked.at(0)?.reason ?? "no reason was recorded"),
    unfinished: "the run was interrupted; run it again to finish the same simulated order",
  };
  const limit = orders.at(0)?.intent.limitPriceMicro;
  const first = events.find((e) => e.type === "intent" || e.type === "blocked");
  const some = filled > 0n;
  return {
    label: "Simulation",
    previewId: p.id,
    status,
    reason: why[status] === null ? null : inPlainWords(p, src, why[status]),
    at: first?.at ?? 0,
    book: { snapshotId: src.ids.bookSnapshotId, receivedAt: src.ids.bookReceivedAt },
    venue: src.contract.venue,
    requested: p.input.size,
    routed: Number(routed),
    filled: Number(filled),
    limitPrice: limit === undefined ? null : fromMicro(limit),
    averagePrice: some ? Number(notional) / Number(filled) / 1e6 : null,
    feesUsd: some ? fromMicro(fees) : null,
    totalUsd: some ? fromMicro(notional + fees) : null,
    fills: fills.map((f) => ({
      price: fromMicro(f.priceMicro),
      contracts: Number(f.qty),
      feeUsd: fromMicro(f.feeMicro),
    })),
    notes: NOTES,
  };
}

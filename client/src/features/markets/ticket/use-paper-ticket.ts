import { useEffect, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { ApiError, api } from "@/lib/api.ts";
import { refreshPaperPortfolio } from "@/features/portfolio/use-paper-portfolio.ts";
import {
  initialTicket,
  tapTicket,
  type Side,
  type TicketState,
  type TicketTap,
} from "../trade-ticket-core.ts";
import type { SlateEvent } from "../use-slate.ts";
import {
  paperBlockerCopy,
  paperReadiness,
  paperReviewLines,
  paperTradeBody,
  type PaperQuoteResponse,
  type PaperQuoteWire,
  type PaperTradeResponse,
} from "./paper-ticket-core.ts";

/**
 * Task 109 (D-145) — the paper ticket's brain. The same tap machine as the
 * real ticket drives the step; the quote comes from `/api/paper/quote`
 * (debounced, writes nothing) and Place from `/api/paper/trade`, which
 * records the fill in the paper portfolio — opening it from a wallet
 * snapshot on the first trade. No wallet prompt, no signature, no chain.
 */
export type PaperPhase =
  | { kind: "idle" }
  | { kind: "quoting"; previous: PaperQuoteResponse | null }
  | { kind: "quoted"; quote: PaperQuoteResponse }
  | { kind: "placing"; quote: PaperQuoteResponse }
  | { kind: "placed"; result: PaperTradeResponse }
  | { kind: "error"; message: string; code: string };

export function usePaperTicket({
  event,
  outcomeIndex,
  initialDirection,
  initialAmount,
}: {
  event: SlateEvent;
  outcomeIndex: Side;
  initialDirection?: "buy" | "sell" | undefined;
  initialAmount?: string | undefined;
}) {
  const { authenticated } = usePrivy();
  const [ticket, setTicket] = useState<TicketState>(() => ({
    ...initialTicket(),
    step: "amount",
    side: outcomeIndex,
    direction: initialDirection ?? "buy",
    amount: initialAmount ?? "0",
  }));
  const [phase, setPhase] = useState<PaperPhase>({ kind: "idle" });
  const settled = phase.kind === "placed" || phase.kind === "placing";

  // Debounced re-quote on any input change; the previous numbers stay on
  // screen while the new ones load (the real ticket's R-003 rule). Paused
  // once a fill is recorded, until the user resets the ticket.
  useEffect(() => {
    if (!authenticated || settled) return;
    const body = paperTradeBody({
      providerEventId: event.providerEventId,
      outcomeIndex,
      direction: ticket.direction,
      amount: ticket.amount,
    });
    const timer = setTimeout(() => {
      if (!body) {
        setPhase({ kind: "idle" });
        return;
      }
      setPhase((prev) => ({
        kind: "quoting",
        previous:
          prev.kind === "quoted" ? prev.quote : prev.kind === "quoting" ? prev.previous : null,
      }));
      api
        .post<PaperQuoteResponse>("/api/paper/quote", body)
        .then((quote) => {
          setPhase({ kind: "quoted", quote });
        })
        .catch((err: unknown) => {
          setPhase({
            kind: "error",
            message: err instanceof Error ? err.message : "Paper quote failed",
            code: err instanceof ApiError ? err.code : "UNKNOWN",
          });
        });
    }, 400);
    return () => {
      clearTimeout(timer);
    };
  }, [
    authenticated,
    settled,
    event.providerEventId,
    outcomeIndex,
    ticket.direction,
    ticket.amount,
  ]);

  const view: PaperQuoteResponse | null =
    phase.kind === "quoted" || phase.kind === "placing"
      ? phase.quote
      : phase.kind === "quoting"
        ? phase.previous
        : null;
  const quote: PaperQuoteWire | null = view?.quote ?? null;
  const cashUsdc = view?.cashUsdc ?? null;
  const heldContracts = view?.position?.contracts ?? null;
  const readiness = paperReadiness({ authenticated, quote, cashUsdc, heldContracts });
  const lines = quote ? paperReviewLines(quote) : [];
  const blocker = paperBlockerCopy(readiness, quote, cashUsdc, heldContracts);
  const placed = phase.kind === "placed" ? phase.result : null;
  const step: TicketState["step"] = placed
    ? "executed"
    : phase.kind === "error"
      ? "error"
      : ticket.step;

  const tap = (t: TicketTap) => {
    setTicket((s) => tapTicket(s, t));
    if (t.kind === "reset") setPhase({ kind: "idle" });
  };

  const place = async () => {
    if (readiness !== "ready" || phase.kind !== "quoted") return;
    const current = phase.quote;
    const body = paperTradeBody({
      providerEventId: event.providerEventId,
      outcomeIndex,
      direction: ticket.direction,
      amount: ticket.amount,
    });
    if (!body) return;
    setPhase({ kind: "placing", quote: current });
    try {
      const result = await api.post<PaperTradeResponse>("/api/paper/trade", body);
      setPhase({ kind: "placed", result });
      refreshPaperPortfolio();
    } catch (err) {
      setPhase({
        kind: "error",
        message: err instanceof Error ? err.message : "Paper trade failed",
        code: err instanceof ApiError ? err.code : "UNKNOWN",
      });
    }
  };

  return {
    ticket: { ...ticket, step },
    tap,
    place,
    phase,
    quote,
    lines,
    readiness,
    blocker,
    cashUsdc,
    startingUsdc: view?.startingUsdc ?? null,
    heldContracts,
    placed,
    busy: phase.kind === "placing",
    quoting: phase.kind === "quoting",
    authenticated,
  };
}

export type PaperTicketModel = ReturnType<typeof usePaperTicket>;

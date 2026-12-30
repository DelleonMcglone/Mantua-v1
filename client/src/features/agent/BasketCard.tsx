import { Check } from "lucide-react";
import { Banner } from "@/components/ui/banner.tsx";
import { exactDollars } from "@/features/analyze/facts/fact-words.ts";
import { usd } from "@/lib/format.ts";

/** A leg of the preview (mantua_simulate_basket). */
export interface BasketPreviewLeg {
  label: string | null;
  providerEventId: string;
  outcomeIndex: 0 | 1 | 2;
  amountUsdc: number;
  executable: boolean;
  blockers: string[];
  contracts: number | null;
  effectivePriceBps: number | null;
}

/** A leg after execution (mantua_execute_basket). */
export interface BasketFillLeg {
  label: string | null;
  providerEventId: string;
  outcomeIndex: 0 | 1 | 2;
  amountUsdc: number;
  status: "filled" | "failed";
  received: string | null;
  effectivePriceBps: number | null;
  error: string | null;
  /** Sent without an answer: the money may be spent. */
  unknown?: true;
}

/** What is confirmed from the card alone is not rounded, and no name is cut short. */
const money = (exact: boolean) => (n: number) => (exact ? exactDollars(n) : null) ?? usd(n);
const nameClass = (exact: boolean): string =>
  `basis-full font-medium sm:min-w-0 sm:flex-1 sm:basis-auto ${exact ? "break-words" : "sm:truncate"}`;

const cents = (bps: number | null) => (bps === null ? "—" : `@ ${(bps / 100).toFixed(0)}¢`);
const legName = (l: { label: string | null; providerEventId: string; outcomeIndex: 0 | 1 | 2 }) =>
  l.label ??
  `Game ${l.providerEventId} · ${l.outcomeIndex === 2 ? "Draw" : l.outcomeIndex === 0 ? "home" : "away"} YES`;

/**
 * "Order preview · $X basket": one row per leg with contracts, cost and
 * price. `approve` renders the Approve row (the preview is executable and
 * not yet acted on).
 */
export function BasketPreviewCard({
  legs,
  totalUsdc,
  budgetUsdc,
  detail,
  approve,
  exact = false,
}: {
  legs: BasketPreviewLeg[];
  totalUsdc: number;
  budgetUsdc: number | null;
  /** More on the legs, read before approving. */
  detail?: React.ReactNode;
  approve: React.ReactNode;
  exact?: boolean;
}) {
  const dollars = money(exact);
  const blocked = legs.filter((l) => !l.executable);
  return (
    <div data-testid="basket-preview" className="flex flex-col gap-2">
      <div className="text-[13px] font-semibold">
        Order preview · {dollars(budgetUsdc ?? totalUsdc)} basket
      </div>
      <div className="flex flex-col gap-1.5">
        {legs.map((l) => (
          <div
            key={`${l.providerEventId}-${String(l.outcomeIndex)}`}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px]"
          >
            <span className={nameClass(exact)}>{legName(l)}</span>
            <span className="font-mono text-text-dim">
              {l.contracts === null
                ? "—"
                : `${exact ? String(l.contracts) : l.contracts.toFixed(2)} ct`}
            </span>
            <span className="font-mono">{dollars(l.amountUsdc)}</span>
            <span className="font-mono text-[12px] text-text-dim">
              {cents(l.effectivePriceBps)}
            </span>
          </div>
        ))}
      </div>
      {blocked.length > 0 && (
        <Banner tone="error" icon="⊘" title="Not executable">
          {blocked.map((l) => `${legName(l)}: ${l.blockers.join(" ")}`).join(" · ")}
        </Banner>
      )}
      {detail}
      {blocked.length === 0 && approve}
    </div>
  );
}

/** The same card after execution: every row marked, a banner, the totals line. */
export function BasketFillsCard({
  legs,
  placedUsdc,
  requestedUsdc,
  leftoverUsdc,
  budgetUsdc,
  exact = false,
}: {
  legs: BasketFillLeg[];
  placedUsdc: number;
  requestedUsdc: number;
  leftoverUsdc: number;
  budgetUsdc: number | null;
  exact?: boolean;
}) {
  const dollars = money(exact);
  const allFilled = legs.every((l) => l.status === "filled");
  const unknown = legs.filter((l) => l.unknown);
  const unknownUsdc = unknown.reduce((s, l) => s + l.amountUsdc, 0);
  const leftUsdc = Math.max(0, Math.round((leftoverUsdc - unknownUsdc) * 1e6) / 1e6);
  return (
    <div data-testid="basket-fills" className="flex flex-col gap-2">
      <div className="text-[13px] font-semibold">
        Order preview · {dollars(budgetUsdc ?? requestedUsdc)} basket
      </div>
      <div className="flex flex-col gap-1.5">
        {legs.map((l) => (
          <div
            key={`${l.providerEventId}-${String(l.outcomeIndex)}`}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px]"
          >
            <span className={nameClass(exact)}>{legName(l)}</span>
            <span className="font-mono text-text-dim">{l.received ?? "—"}</span>
            <span className="font-mono">{dollars(l.amountUsdc)}</span>
            <span className="font-mono text-[12px] text-text-dim">
              {cents(l.effectivePriceBps)}
            </span>
            {l.status === "filled" ? (
              <span className="inline-flex items-center gap-1 text-[12px] font-medium text-green">
                <Check className="h-3 w-3" aria-hidden /> Filled
              </span>
            ) : l.unknown ? (
              <span className="text-[12px] font-medium text-yellow">Not confirmed</span>
            ) : (
              <span className="text-[12px] font-medium text-red" title={l.error ?? undefined}>
                Failed
              </span>
            )}
          </div>
        ))}
      </div>
      <div
        className={`rounded-md border px-3 py-2 text-center text-[12.5px] font-medium ${
          allFilled
            ? "border-green/35 bg-green/10 text-green"
            : "border-yellow/40 bg-yellow/10 text-yellow"
        }`}
      >
        {allFilled
          ? "Orders filled"
          : `${String(legs.filter((l) => l.status === "filled").length)} of ${String(legs.length)} legs filled${unknown.length > 0 ? `, ${String(unknown.length)} not confirmed yet` : ""}`}
      </div>
      <div className="text-center text-[12px] text-text-dim">
        <span className="font-mono text-text">{dollars(placedUsdc)}</span> of{" "}
        <span className="font-mono text-text">{dollars(budgetUsdc ?? requestedUsdc)}</span> placed;{" "}
        <span className="font-mono text-text">{dollars(leftUsdc)}</span> stays in your agent wallet.
        {unknown.length > 0 && (
          <>
            {" "}
            <span className="font-mono text-text">{dollars(unknownUsdc)}</span> is not confirmed
            yet.
          </>
        )}
      </div>
      {legs
        .filter((l) => l.status === "failed")
        .map((l) => (
          <div
            key={`err-${l.providerEventId}`}
            className={`text-[12px] ${l.unknown ? "text-yellow" : "text-red"}`}
          >
            {legName(l)}: {l.error ?? "failed"}
          </div>
        ))}
    </div>
  );
}

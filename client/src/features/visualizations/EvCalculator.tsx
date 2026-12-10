import { useId, useState } from "react";
import { usd } from "@/lib/format.ts";
import { expectedValue, parseField } from "./ev-math.ts";
import { VizFrame, Marker } from "./VizFrame.tsx";
import type { EvSimulator } from "./visualization-types-p1.ts";

const seedText = (bps: number | null): string => (bps === null ? "" : String(bps / 100));
const signedUsd = (n: number): string => `${n > 0 ? "+" : n < 0 ? "−" : ""}${usd(Math.abs(n))}`;
/** A return as a signed percentage; a value that rounds to zero has no sign. */
function signedPct(x: number): string {
  const pct = Math.round(x * 1000) / 10;
  return `${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct).toFixed(1)}%`;
}

function Field({
  label,
  unit,
  value,
  onChange,
  hint,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  hint: string;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[11.5px] text-text">
        {label} <span className="text-text-mute">({unit})</span>
      </label>
      <input
        id={id}
        inputMode="decimal"
        value={value}
        aria-describedby={`${id}-hint`}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        className="min-h-9 w-full min-w-0 rounded-sm border border-border-soft bg-chip px-2 py-1 font-mono text-[13px] text-text"
      />
      <span id={`${id}-hint`} className="text-[10.5px] leading-snug text-text-mute">
        {hint}
      </span>
    </div>
  );
}

/**
 * Task 118 — the expected-value calculator (specification §6.4): price,
 * probability and contracts in; cost, payout, gross expected profit and
 * expected return out. It opens collapsed unless the question asked for it, starts from the analysis's own
 * numbers and says what each is; a changed field is the reader's input. It
 * has no order button: it computes, it does not trade.
 */
export function EvCalculator({ viz }: { viz: EvSimulator }) {
  const [price, setPrice] = useState(seedText(viz.price.bps));
  const [probability, setProbability] = useState(seedText(viz.probability.bps));
  const [contracts, setContracts] = useState("100");
  // Task 120 — open from the start when the reader asked about expected value.
  const [open, setOpen] = useState(viz.asked === true);
  const out = expectedValue({
    priceCents: parseField(price),
    probabilityPct: parseField(probability),
    contracts: parseField(contracts),
  });
  const own = (text: string, bps: number | null): boolean => text !== seedText(bps);
  const row = (label: string, value: string) => (
    <div className="flex items-baseline justify-between gap-3 text-[12px]">
      <dt className="text-text-dim">{label}</dt>
      <dd className="m-0 font-mono font-semibold text-text">{value}</dd>
    </div>
  );
  return (
    <VizFrame viz={viz}>
      <details
        data-testid="ev-calculator"
        open={open}
        onToggle={(e) => {
          setOpen(e.currentTarget.open);
        }}
      >
        <summary className="cursor-pointer text-[12px] text-accent">
          Open or close the calculator
        </summary>
        <div className="mt-2.5 flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <Field
              label="Price"
              unit="¢ per contract"
              value={price}
              onChange={setPrice}
              hint={own(price, viz.price.bps) ? "Your input" : viz.price.label}
            />
            <Field
              label="Probability"
              unit="%"
              value={probability}
              onChange={setProbability}
              hint={own(probability, viz.probability.bps) ? "Your input" : viz.probability.label}
            />
            <Field
              label="Contracts"
              unit="each pays $1"
              value={contracts}
              onChange={setContracts}
              hint="Your input"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {own(price, viz.price.bps) ? (
              <Marker>price: your input</Marker>
            ) : viz.priceExecutable ? (
              <Marker tone="accent">price: executable on Mantua</Marker>
            ) : (
              <Marker>price: reference</Marker>
            )}
            <Marker>
              {own(probability, viz.probability.bps) || viz.probability.bps === null
                ? "probability: your input"
                : "probability: model estimate"}
            </Marker>
          </div>
          {/* One live region that stays mounted, so a changed result is announced. */}
          <div aria-live="polite">
            {out.ok ? (
              <dl className="m-0 flex flex-col gap-1.5" data-testid="ev-result">
                {row("Cost", usd(out.result.costUsd))}
                {row("Pays if it wins", usd(out.result.payoutIfWinUsd))}
                {row("Lost if it loses", usd(out.result.lossIfLoseUsd))}
                {row("Gross expected profit", signedUsd(out.result.grossExpectedProfitUsd))}
                {row("Expected return", signedPct(out.result.expectedReturn))}
                {row("Breaks even at", `${String(out.result.breakevenPct)}% probability`)}
              </dl>
            ) : (
              <p data-testid="ev-needs-input" className="m-0 text-[12px] text-text-dim">
                {out.why}
              </p>
            )}
          </div>
        </div>
      </details>
    </VizFrame>
  );
}

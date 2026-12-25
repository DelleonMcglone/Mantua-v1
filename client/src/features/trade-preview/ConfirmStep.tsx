import { useState, type ReactNode } from "react";
import { restatement, type Preview } from "./preview-core.ts";

/**
 * Task 028 — the explicit confirmation step for a paper order. It restates
 * side, size, price limit, total cost and maximum loss; a Pass needs the
 * box acknowledging the Pass and its reasons; a blocked preview shows why
 * and offers no confirmation. Editing the size or limit refreshes the
 * preview. Plain buttons: nothing is styled to push towards buying. What
 * follows a confirmation (plan B3's simulated routing) is given as children.
 */
export function ConfirmStep({
  p,
  busy,
  onConfirm,
  onEdit,
  onAbandon,
  children,
}: {
  p: Preview;
  busy: boolean;
  onConfirm: (acknowledgePass: boolean) => void;
  onEdit: (edits: { size?: number; limitPrice?: number | null }) => void;
  onAbandon: () => void;
  children?: ReactNode;
}) {
  const [ack, setAck] = useState(false);
  const [size, setSize] = useState(String(p.input.size));
  const [limit, setLimit] = useState(p.input.limitPrice === null ? "" : String(p.input.limitPrice));
  const button =
    "min-h-11 rounded-md border border-border-soft bg-bg-elev px-3 py-2 text-sm hover:border-accent disabled:opacity-50";
  return (
    <section
      aria-labelledby="pv-confirm"
      className="rounded-md border border-border-soft px-3 py-3"
    >
      <h2 id="pv-confirm" className="text-[15px] font-semibold">
        Confirm a paper order
      </h2>
      <p className="mt-1 text-sm text-text-dim">
        Paper trading only: no order reaches a venue and no money moves.
      </p>
      <ul aria-label="The order you are confirming" className="mt-2 space-y-0.5 text-sm">
        {restatement(p.confirm).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          onEdit({
            size: Number(size),
            ...(p.input.kind === "limit"
              ? { limitPrice: limit === "" ? null : Number(limit) }
              : {}),
          });
        }}
      >
        <label className="text-sm">
          Size (contracts)
          <input
            value={size}
            onChange={(e) => {
              setSize(e.target.value);
            }}
            inputMode="decimal"
            className="ml-2 w-24 min-h-11 rounded-md border border-border-soft bg-bg-elev px-2 py-1"
          />
        </label>
        {p.input.kind === "limit" && (
          <label className="text-sm">
            Limit price
            <input
              value={limit}
              onChange={(e) => {
                setLimit(e.target.value);
              }}
              inputMode="decimal"
              className="ml-2 w-24 min-h-11 rounded-md border border-border-soft bg-bg-elev px-2 py-1"
            />
          </label>
        )}
        <button type="submit" className={button} disabled={busy}>
          Update the preview
        </button>
      </form>
      {p.blocked.length > 0 ? (
        <div role="alert" className="mt-3 border-l-4 border-border-soft pl-2 text-sm">
          <strong>Blocked:</strong> this order cannot be placed.
          <ul className="list-disc pl-5">
            {p.blocked.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {p.needsPassAcknowledgement && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={ack}
                onChange={(e) => {
                  setAck(e.target.checked);
                }}
                className="mt-1 h-5 w-5"
              />
              I have read Mantua's Pass and its reasons, and I am paper trading against the call.
              This is recorded.
            </label>
          )}
          <button
            type="button"
            className={button}
            disabled={busy || (p.needsPassAcknowledgement && !ack)}
            onClick={() => {
              onConfirm(ack);
            }}
          >
            Confirm paper order
          </button>
        </div>
      )}
      <button type="button" className={`${button} mt-3`} disabled={busy} onClick={onAbandon}>
        Leave without ordering
      </button>
      {children}
    </section>
  );
}

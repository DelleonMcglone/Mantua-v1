import { useState } from "react";
import { ConfirmStep } from "../trade-preview/ConfirmStep.tsx";
import { previewApi, type ConfirmResult } from "../trade-preview/preview-api.ts";
import { expiryLine, withoutChange, type Preview } from "../trade-preview/preview-core.ts";
import { PreviewSections } from "../trade-preview/PreviewSections.tsx";
import { SimulatedRouting } from "../trade-preview/SimulatedRouting.tsx";
import { usePortfolioChange } from "../trade-preview/use-portfolio-change.ts";

/**
 * Task 033 — a decision's trade preview opened in place, with Task 028's
 * own sections and confirmation step and the key already given to the
 * page: nothing is typed again. Editing refreshes it (the decision follows
 * the new preview); confirming places the paper order, which joins the
 * decision's timeline.
 */
export function FlowPreview({
  opKey,
  initial,
  onShown,
  onChanged,
  onClose,
}: {
  opKey: string;
  initial: Preview;
  /** Told the preview on screen after an edit, and null once it was decided: its what-if is then history. */
  onShown: (p: Preview | null) => void;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [p, setP] = useState<Preview>(initial);
  const [now, setNow] = useState(() => Date.now());
  const [result, setResult] = useState<ConfirmResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  usePortfolioChange(opKey, p, (next) => {
    setP(next);
    onShown(next);
  });
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
      setNow(Date.now());
    }
  };
  return (
    <section
      aria-label="Trade preview"
      className="space-y-3 rounded-md border border-border-soft p-3"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Trade preview {p.id}</h3>
        <button type="button" className="min-h-11 text-xs underline" onClick={onClose}>
          Close
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm">
          <strong>Error:</strong> {error}
        </p>
      )}
      {result && (
        <p role="status" className="text-sm">
          <strong>
            {result.status === "placed" ? "Paper order placed" : `Not placed (${result.status})`}
          </strong>
          {result.orderId ? ` — order ${result.orderId}` : ""}
          {result.reasons.length > 0 ? `: ${result.reasons.join("; ")}` : ""}
        </p>
      )}
      <p className="text-sm text-text-dim">
        {expiryLine(p, now)} Settings v{p.settingsVersion}.
      </p>
      <PreviewSections p={p} />
      {result?.simulatedRouting && <SimulatedRouting opKey={opKey} previewId={p.id} />}
      {!result && (
        <ConfirmStep
          key={p.id}
          p={p}
          busy={busy}
          onEdit={(edits) => {
            void run(async () => {
              const next = await previewApi.refresh(opKey, p.id, edits);
              setP(next);
              onShown(next);
              onChanged();
            });
          }}
          onAbandon={() => {
            void run(async () => {
              await previewApi.abandon(opKey, p.id);
              onChanged();
              onClose();
            });
          }}
          onConfirm={(acknowledgePass) => {
            void run(async () => {
              const r = await previewApi.confirm(opKey, p.id, {
                ...p.confirm,
                ...(p.needsPassAcknowledgement ? { acknowledgePass } : {}),
              });
              setResult(r);
              if (r.status !== "refused" && r.status !== "invalid") {
                setP(withoutChange);
                onShown(null);
              }
              onChanged();
            });
          }}
        />
      )}
    </section>
  );
}

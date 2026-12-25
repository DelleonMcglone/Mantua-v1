import { useEffect, useState } from "react";
import { ConfirmStep } from "./ConfirmStep.tsx";
import { previewApi, type ConfirmResult } from "./preview-api.ts";
import { OpenPreview } from "./OpenPreview.tsx";
import { PreviewForm } from "./PreviewForm.tsx";
import { expiryLine, withoutChange, type Preview } from "./preview-core.ts";
import { PreviewSections } from "./PreviewSections.tsx";
import { SimulatedRouting } from "./SimulatedRouting.tsx";
import { usePortfolioChange } from "./use-portfolio-change.ts";

/**
 * Task 028 — `/ops/preview`: the operator's trade preview before a paper
 * order. The owner enters the operator key (kept in memory only), the
 * contract, the paper account, the order type and optionally a size and
 * limit price; the server assembles the preview from the source modules;
 * the screen shows it in order and the confirmation step places a paper
 * order from it. There is no live option.
 */
export function TradePreviewPage({ onBack }: { onBack: () => void }) {
  const [key, setKey] = useState("");
  const [p, setP] = useState<Preview | null>(null);
  const [result, setResult] = useState<ConfirmResult | null>(null);
  // Plan B3: the confirmed preview whose simulated routing the server offers
  const [routable, setRoutable] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  usePortfolioChange(key, p, setP);
  // Task 032: a link from the assistant names a stored preview to open and confirm
  const linked = new URLSearchParams(window.location.search).get("id");
  useEffect(() => {
    if (!p) return;
    // one re-render when the preview expires, so the screen says so: no ticking countdown
    const t = setTimeout(
      () => {
        setNow(Date.now());
      },
      Math.max(p.expiresAt - Date.now() + 50, 0),
    );
    return () => {
      clearTimeout(t);
    };
  }, [p]);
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
    <main className="mx-auto max-w-3xl px-4 py-6">
      <button
        type="button"
        className="mb-4 min-h-11 text-xs text-text-mute hover:text-text"
        onClick={onBack}
      >
        ← Mantua
      </button>
      <h1 className="text-xl font-semibold">Trade preview</h1>
      <p className="mb-4 text-sm text-text-dim">
        Review price, size, expected value, costs, risks and portfolio impact before a paper order.
        Paper trading only.
      </p>
      {linked && !p ? (
        <OpenPreview
          id={linked}
          busy={busy}
          onOpen={(k) => {
            setKey(k);
            void run(async () => {
              const r = await previewApi.get(k, linked);
              setP(r.preview);
              setRoutable(r.simulatedRouting ? r.preview.id : null);
            });
          }}
        />
      ) : (
        <PreviewForm
          busy={busy}
          onSubmit={(key, form) => {
            setKey(key);
            void run(async () => {
              setResult(null);
              setP(await previewApi.create(key, form));
            });
          }}
        />
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm">
          <strong>Error:</strong> {error}
        </p>
      )}
      {result && (
        <p role="status" className="mt-4 rounded-md border border-border-soft px-3 py-2 text-sm">
          <strong>
            {result.status === "placed" ? "Paper order placed" : `Not placed (${result.status})`}
          </strong>
          {result.orderId ? ` — order ${result.orderId}` : ""}
          {result.reasons.length > 0 ? `: ${result.reasons.join("; ")}` : ""}
        </p>
      )}
      {p && (
        <div className="mt-6 space-y-4">
          <p className="text-sm text-text-dim">
            {expiryLine(p, now)} Preview {p.id}, settings v{p.settingsVersion}.
          </p>
          <PreviewSections p={p} />
          <ConfirmStep
            key={p.id}
            p={p}
            busy={busy}
            onEdit={(edits) => {
              void run(async () => {
                setP(await previewApi.refresh(key, p.id, edits));
              });
            }}
            onAbandon={() => {
              void run(async () => {
                await previewApi.abandon(key, p.id);
                setP(null);
              });
            }}
            onConfirm={(acknowledgePass) => {
              void run(async () => {
                const r = await previewApi.confirm(key, p.id, {
                  ...p.confirm,
                  ...(p.needsPassAcknowledgement ? { acknowledgePass } : {}),
                });
                setResult(r);
                // A second press is refused; the preview it was offered for stays confirmed.
                if (r.simulatedRouting) setRoutable(p.id);
                // decided: what the trade would do to the portfolio is then history
                if (r.status !== "refused" && r.status !== "invalid")
                  setP((x) => (x?.id === p.id ? withoutChange(x) : x));
              });
            }}
          >
            {routable === p.id && <SimulatedRouting opKey={key} previewId={p.id} />}
          </ConfirmStep>
        </div>
      )}
    </main>
  );
}

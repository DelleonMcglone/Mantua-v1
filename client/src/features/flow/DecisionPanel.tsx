import { useState } from "react";
import { readAt, rowLine, type Preview } from "../trade-preview/preview-core.ts";
import { RUNNABLE, STEP_LABEL, actorLabel, type DecisionView, type Runnable } from "./flow-core.ts";

/** Plan B2: the main figures of the open preview's portfolio change, repeated beside the decision. */
const MAIN_FIGURES: readonly string[] = ["worst_case", "bad_week", "largest_game"];

function ChangeSummary({ p }: { p: Preview }) {
  const c = p.portfolioChange;
  if (!c) return null;
  return (
    <section
      aria-label="Portfolio change for this decision"
      className="rounded-md border border-border-soft p-2 text-sm"
    >
      <h3 className="font-semibold">Portfolio change</h3>
      <p className="text-xs text-text-dim">
        Preview {p.id} · paper portfolio
        {c.status === "pending" ? "" : ` · read at ${readAt(c.asOf)}`}
      </p>
      {c.status === "pending" ? (
        <p>Being read.</p>
      ) : c.status === "unavailable" ? (
        <p className="wrap-anywhere">Unavailable: {c.reason}</p>
      ) : (
        <ul className="list-disc pl-5">
          {c.rows
            .filter((r) => MAIN_FIGURES.includes(r.key))
            .map((r) => (
              <li key={r.key}>{rowLine(r)}</li>
            ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Task 033 — one decision: the next step to take (and every other step,
 * in any order), the contract to choose when the decision is on a game,
 * the timeline of everything done — in the UI or in chat — with where each
 * step came from, its previews to open in place, and its paper orders and
 * position. Values are the modules' own; the page computes nothing.
 */
export function DecisionPanel({
  v,
  preview,
  busy,
  onStep,
  onOpenPreview,
  onMonitor,
}: {
  v: DecisionView;
  /** The preview open on the page, when there is one. */
  preview: Preview | null;
  busy: boolean;
  onStep: (kind: Runnable, contractId: string | null) => void;
  onOpenPreview: (id: string) => void;
  onMonitor: () => void;
}) {
  const [contract, setContract] = useState(v.contractId ?? "");
  const needsContract = v.contractId === null;
  const button =
    "min-h-11 rounded-md border border-border-soft bg-bg-elev px-3 py-2 text-sm hover:border-accent disabled:opacity-50";
  return (
    <section aria-label="Decision" className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold">
          {v.decision.gameId}
          {v.contractId ? ` · ${v.contractId}` : ""}
          {v.decision.side ? ` · ${v.decision.side}` : ""}
        </h2>
        <p className="text-xs text-text-dim">
          Decision {v.decision.id} · {v.status} · paper account · opened from {v.decision.origin}
        </p>
      </header>
      {needsContract && (
        <label className="block text-sm">
          Contract on this game (for the call, thesis, scenarios, size and preview)
          <input
            className="mt-1 block min-h-11 w-full rounded-md border border-border-soft bg-bg-elev px-2"
            value={contract}
            onChange={(e) => {
              setContract(e.target.value);
            }}
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Steps">
        {RUNNABLE.map((k) => (
          <button
            key={k}
            type="button"
            disabled={busy}
            aria-current={v.next === k ? "step" : undefined}
            className={`${button} ${v.next === k ? "border-accent" : ""}`}
            onClick={() => {
              onStep(k, contract.trim() || null);
            }}
          >
            {v.next === k ? `Next: ${STEP_LABEL[k] ?? k}` : (STEP_LABEL[k] ?? k)}
          </button>
        ))}
        <button type="button" disabled={busy} className={button} onClick={onMonitor}>
          Monitor
        </button>
      </div>
      <ol aria-label="Timeline" className="space-y-2">
        {v.timeline.map((s, i) => (
          <li
            key={`${String(i)}-${s.at}`}
            data-kind={s.kind}
            className="rounded-md border border-border-soft p-2 text-sm"
          >
            <p>
              <strong>{STEP_LABEL[s.kind] ?? s.kind}</strong> {actorLabel(s.actor)} ·{" "}
              <span className="text-text-dim">
                {new Date(s.at).toLocaleString()} · {s.source}
                {s.durationMs === null ? "" : ` · ${String(s.durationMs)} ms`}
              </span>
            </p>
            <p>{s.summary}</p>
          </li>
        ))}
      </ol>
      {v.previews.length > 0 && (
        <ul aria-label="Previews" className="space-y-1 text-sm">
          {v.previews.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2">
              <span>
                Preview {p.id} · call {p.call} · {p.decision ?? (p.expired ? "expired" : "open")}
              </span>
              {!p.expired && p.decision === null && (
                <button
                  type="button"
                  className={button}
                  onClick={() => {
                    onOpenPreview(p.id);
                  }}
                >
                  Review and confirm
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {preview && v.previews.some((x) => x.id === preview.id) && <ChangeSummary p={preview} />}
      {v.orders.length > 0 && (
        <p className="text-sm">
          Paper orders:{" "}
          {v.orders.map((o) => `${String(o["id"])} (${String(o["state"])})`).join(", ")}
        </p>
      )}
      {v.positions.length > 0 && (
        <p className="text-sm">
          Position:{" "}
          {v.positions
            .map(
              (p) =>
                `${String(p["quantity"])} at ${String(p["averageCost"])}${typeof p["lotMethod"] === "string" ? ` (${p["lotMethod"]} lots)` : ""}`,
            )
            .join(", ")}
        </p>
      )}
    </section>
  );
}

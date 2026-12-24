import { useEffect, useRef, useState } from "react";
import { previewApi } from "./preview-api.ts";
import { exactUsd, readAt, type RoutingRun } from "./preview-core.ts";

const STATUS: Record<RoutingRun["status"], string> = {
  filled: "filled",
  partly_filled: "partly filled",
  not_filled: "not filled",
  not_routed: "not routed",
  unfinished: "not finished",
};

/**
 * Plan B3 — the simulated routing of a confirmed preview, shown only when the
 * server says it can be asked for. It opens with the stored run, if there is
 * one; the button asks for the one run a preview has. Every figure carries
 * the word "Simulation"; the screen computes none. What happened is said in a
 * status region, which takes the focus when the button that was pressed goes.
 */
export function SimulatedRouting({ opKey, previewId }: { opKey: string; previewId: string }) {
  const [run, setRun] = useState<RoutingRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [asking, setAsking] = useState(false);
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let gone = false;
    previewApi
      .routing(opKey, previewId)
      .then((r) => {
        if (!gone) setRun(r.run);
      })
      .catch((e: unknown) => {
        if (!gone) setError(e instanceof Error ? e.message : "The stored run could not be read");
      })
      .finally(() => {
        if (!gone) setBusy(false);
      });
    return () => {
      gone = true;
    };
  }, [opKey, previewId]);
  const start = async () => {
    // The button keeps the focus while it waits, so it is not disabled: a second press does nothing.
    if (busy) return;
    setBusy(true);
    setAsking(true);
    setError(null);
    try {
      setRun((await previewApi.runRouting(opKey, previewId)).run);
      said.current?.focus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  return (
    <section
      aria-labelledby="pv-routing"
      data-simulated-routing={run?.status ?? "none"}
      className="mt-3 rounded-md border border-border-soft px-3 py-3"
    >
      <h2 id="pv-routing" className="text-[15px] font-semibold">
        Simulated routing
      </h2>
      <p className="mt-1 text-sm text-text-dim">
        Simulation only: it shows how an order like this one would fill against the prices recorded
        with the preview. No order is sent and your paper portfolio does not change.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm wrap-anywhere">
          <strong>Unavailable:</strong> {error}
        </p>
      )}
      <div ref={said} role="status" tabIndex={-1} className="text-sm wrap-anywhere">
        {asking && <p className="mt-2">Running the simulation.</p>}
        {!asking && run && (
          <p className="mt-2">
            <strong>Simulation: {STATUS[run.status]}.</strong>
            {run.reason ? ` Reason: ${run.reason}.` : ""}
          </p>
        )}
      </div>
      {run && <Run run={run} />}
      {(!run || run.status === "unfinished") && (
        <button
          type="button"
          className="mt-3 min-h-11 rounded-md border border-border-soft bg-bg-elev px-3 py-2 text-sm hover:border-accent aria-disabled:opacity-50"
          aria-disabled={busy}
          onClick={() => {
            void start();
          }}
        >
          {run ? "Finish the simulated routing" : "Run simulated routing"}
        </button>
      )}
    </section>
  );
}

function Run({ run }: { run: RoutingRun }) {
  const usd = (v: number | null): string => (v === null ? "not available" : exactUsd(v));
  const rows: [string, string][] = [
    ["Contracts asked for", String(run.requested)],
    ["Contracts sent", String(run.routed)],
    ["Contracts filled", String(run.filled)],
    ["Limit price", usd(run.limitPrice)],
    ["Average price", usd(run.averagePrice)],
    ["Fees", usd(run.feesUsd)],
    ["Total cost with fees", usd(run.totalUsd)],
    ...run.fills.map((f, i): [string, string] => [
      `Fill ${String(i + 1)}`,
      `${String(f.contracts)} at ${exactUsd(f.price)}, fee ${exactUsd(f.feeUsd)}`,
    ]),
  ];
  return (
    <>
      <dl aria-label="Simulated routing figures" className="mt-1 text-sm">
        {rows.map(([name, value]) => (
          <div key={name} data-sim-row className="flex justify-between gap-3 py-0.5">
            <dt className="text-text-dim">Simulation: {name}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-text-dim wrap-anywhere">
        <li>
          Simulation run at {readAt(run.at)}, on the {run.venue} book
          {run.book.receivedAt === null ? "" : ` received at ${readAt(run.book.receivedAt)}`}.
        </li>
        {run.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </>
  );
}

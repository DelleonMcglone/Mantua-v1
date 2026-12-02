import { useState } from "react";
import { loadEvents } from "./events-api.ts";
import type { EventsView } from "./events-core.ts";
import { Alerts, Events, Health } from "./EventLists.tsx";

/**
 * Task 031 — `/ops/events`: the operator's in-app view of the event
 * monitor. The owner enters the operator key (kept in memory only) and
 * the period; the page lists the monitor's health, the alerts and the
 * events with everything each one triggered. Read-only: nothing here
 * changes a model input or touches an order.
 */
export function EventsPage({ onBack }: { onBack: () => void }) {
  const [key, setKey] = useState("");
  const [hours, setHours] = useState(48);
  const [view, setView] = useState<EventsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setView(await loadEvents(key, hours));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-6">
      <button
        type="button"
        className="min-h-11 text-xs text-text-mute hover:text-text"
        onClick={onBack}
      >
        ← Mantua
      </button>
      <h1 className="text-xl font-semibold">Events and alerts</h1>
      <p className="text-sm text-text-dim">
        News, official status changes and market moves, what each one affects and what Mantua did.
        Events never change Mantua's numbers or touch an order.
      </p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label className="flex flex-col text-sm">
          Operator key
          <input
            type="password"
            autoComplete="off"
            className="min-h-11 rounded-md border border-border-soft bg-transparent px-2"
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
            }}
          />
        </label>
        <label className="flex flex-col text-sm">
          Period
          <select
            className="min-h-11 rounded-md border border-border-soft bg-transparent px-2"
            value={hours}
            onChange={(e) => {
              setHours(Number(e.target.value));
            }}
          >
            <option value={24}>Last 24 hours</option>
            <option value={48}>Last 48 hours</option>
            <option value={168}>Last 7 days</option>
          </select>
        </label>
        <button
          type="submit"
          disabled={busy || key === ""}
          className="min-h-11 rounded-md border border-border-soft px-4 text-sm"
        >
          {busy ? "Loading…" : "Show events"}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-sm">
          <strong>Error:</strong> {error}
        </p>
      )}
      {view && (
        <div className="space-y-6">
          <Health runs={view.runs} />
          <Alerts alerts={view.alerts} />
          <Events events={view.events} />
        </div>
      )}
    </main>
  );
}

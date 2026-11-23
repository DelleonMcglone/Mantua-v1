import {
  latencyLine,
  typeLabel,
  when,
  type AlertRow,
  type EventRow,
  type RunRow,
} from "./events-core.ts";

/**
 * Task 031 — the events page's three lists: the monitor's health (last
 * run and latency against targets), the alerts (what happened, what it
 * affects, what Mantua did, how it was delivered) and the events (sources,
 * severity rule, the market's reaction and every action taken).
 */

const PRIORITY: Record<string, string> = {
  high: "High priority",
  medium: "Medium priority",
  low: "Low",
};

export function Health({ runs }: { runs: RunRow[] }) {
  const last = runs.at(0);
  return (
    <section aria-labelledby="health-h" className="rounded-md border border-border-soft p-3">
      <h2 id="health-h" className="text-base font-semibold">
        Monitor health
      </h2>
      {last ? (
        <p className="text-sm">
          Last run {when(last.at)}:{" "}
          {last.status === "ok" ? "within targets" : `behind — ${last.detail}`}. Latency:{" "}
          {latencyLine(last)}.
        </p>
      ) : (
        <p className="text-sm text-text-dim">No monitor run yet.</p>
      )}
    </section>
  );
}

function Lines({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <h4 className="text-xs font-semibold text-text-dim">{label}</h4>
      <ul className="list-disc pl-5 text-sm">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

export function Alerts({ alerts }: { alerts: AlertRow[] }) {
  return (
    <section aria-labelledby="alerts-h" className="space-y-3">
      <h2 id="alerts-h" className="text-base font-semibold">
        Alerts
      </h2>
      {alerts.length === 0 && <p className="text-sm text-text-dim">No alerts in this period.</p>}
      <ul className="space-y-3" aria-label="Alerts">
        {alerts.map((a) => (
          <li
            key={a.id}
            data-alert={a.id}
            className="space-y-2 rounded-md border border-border-soft p-3"
          >
            <h3 className="text-sm font-semibold">
              <span className="mr-2 rounded border border-border-soft px-1 text-xs">
                {PRIORITY[a.priority] ?? a.priority}
              </span>
              {a.title.replace(/^(High|Medium) priority: /, "")}
            </h3>
            <p className="text-xs text-text-dim">
              {when(a.createdAt)}
              {a.mode === "bundled" ? " · bundled with an earlier alert on this game" : ""}
              {a.deliverAfter !== a.createdAt ? ` · held until ${when(a.deliverAfter)}` : ""}
            </p>
            <Lines label="What happened" items={a.happened} />
            <Lines label="What it affects" items={a.affects} />
            <Lines label="What Mantua did" items={a.mantuaDid} />
            <p className="text-xs text-text-dim">
              Delivered:{" "}
              {a.deliveries.map((d) => `${d.channel.replace("_", "-")} ${d.outcome}`).join(", ") ||
                "pending"}
              .{" "}
              <a className="underline" href={`#${a.link.split("event=")[1] ?? "events-h"}`}>
                Details
              </a>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Events({ events }: { events: EventRow[] }) {
  return (
    <section aria-labelledby="events-h" className="space-y-3">
      <h2 id="events-h" className="text-base font-semibold">
        Events
      </h2>
      {events.length === 0 && <p className="text-sm text-text-dim">No events in this period.</p>}
      <ul className="space-y-3" aria-label="Events">
        {events.map((e) => (
          <li
            key={e.id}
            id={e.id}
            className="space-y-1 rounded-md border border-border-soft p-3 text-sm"
          >
            <h3 className="font-semibold">
              {typeLabel(e.type)}: {e.summary}
            </h3>
            <p className="text-xs text-text-dim">
              {e.severity} severity ({e.rule}) · {e.gameIds.join(", ")} · happened {when(e.at)},
              detected {when(e.detectedAt)} · version {e.version}
            </p>
            <p className="text-xs">Sources: {e.sources.join("; ")}.</p>
            <p className="text-xs">
              Market since:{" "}
              {e.reaction.movePoints === null
                ? "no market data"
                : `${(e.reaction.movePoints * 100).toFixed(1)} points (${e.reaction.judgement.replace("_", " ")})`}
              .
            </p>
            {e.actions.length > 0 && (
              <Lines label="What Mantua did" items={e.actions.map((a) => a.said)} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

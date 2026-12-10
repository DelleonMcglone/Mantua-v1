import type { ReactNode } from "react";
import { asOfLabel } from "./viz-format.ts";
import type { Visualization } from "./visualization-types.ts";

/**
 * Task 116 — the frame every visualization sits in: its title, the chart,
 * then where the numbers came from, when, and what must be said beside
 * them. The figure is labelled for a screen reader, and each chart also
 * states its values as text, so nothing is carried by colour alone.
 */
export function VizFrame({ viz, children }: { viz: Visualization; children: ReactNode }) {
  const when = asOfLabel(viz.asOf);
  return (
    <figure
      data-testid={`viz-${viz.kind}`}
      data-viz-id={viz.id}
      aria-label={viz.title}
      className="m-0 flex min-w-0 flex-col gap-2.5 rounded-md border border-border-soft bg-bg-elev p-3.5"
    >
      <figcaption className="text-[12.5px] font-semibold leading-snug text-text">
        {viz.title}
      </figcaption>
      {children}
      <div className="flex flex-col gap-0.5 text-[11px] leading-snug text-text-mute">
        <span data-testid="viz-source">
          Source: {viz.source}
          {when ? ` · as of ${when}` : ""}
        </span>
        {viz.notes.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
    </figure>
  );
}

/** A small label that says what a number is: reference, executable, in play. */
export function Marker({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "accent" | "live";
  children: ReactNode;
}) {
  const cls =
    tone === "accent"
      ? "bg-accent/15 text-accent"
      : tone === "live"
        ? "bg-green/15 text-green"
        : "bg-chip text-text-mute";
  return (
    <span
      className={`whitespace-nowrap rounded-[3px] px-1.5 py-0.5 font-mono text-[10px] uppercase ${cls}`}
    >
      {children}
    </span>
  );
}

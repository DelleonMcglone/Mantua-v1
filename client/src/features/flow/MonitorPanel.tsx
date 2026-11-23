/**
 * Task 033 — monitoring a decision after its paper order, as the server
 * returned it: position and P&L, the game's exposure, risk warnings and
 * responses, events on the game, the latest call and its wait, the thesis
 * checklist checked now and, once settled, the review and report cards.
 * Each section shows the module's own values; nothing is computed here.
 */

const SECTIONS: readonly [string, string][] = [
  ["position", "Position"],
  ["pnl", "P&L"],
  ["exposure", "Exposure"],
  ["risk", "Risk"],
  ["events", "Events on this game"],
  ["call", "Mantua's call and wait"],
  ["thesis", "Thesis checklist"],
  ["settled", "Review and report card"],
];

const shown = (v: unknown): string =>
  v === null || v === undefined
    ? "none yet"
    : typeof v === "string"
      ? v
      : JSON.stringify(v, null, 2);

export function MonitorPanel({ m }: { m: Record<string, unknown> }) {
  return (
    <section aria-label="Monitoring" className="space-y-3">
      <h3 className="font-semibold">Monitoring (paper account)</h3>
      {SECTIONS.map(([k, label]) => (
        <details key={k} open={k !== "settled" || m[k] !== null} className="text-sm">
          <summary className="min-h-11 cursor-pointer py-3 font-medium">{label}</summary>
          <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-bg-elev p-2 text-xs">
            {shown(m[k])}
          </pre>
        </details>
      ))}
      {typeof m["loadMs"] === "number" && (
        <p className="text-xs text-text-dim">Read in {String(m["loadMs"])} ms.</p>
      )}
    </section>
  );
}

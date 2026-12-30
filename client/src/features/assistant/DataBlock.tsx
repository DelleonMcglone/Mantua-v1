import { FactTableView } from "@/features/analyze/facts/FactTableView.tsx";
import { dataParts } from "./data-block.ts";

/** The figures an answer rests on, drawn by the page and not read by the model. */
export function DataBlock({ data }: { data: string }) {
  return (
    <section
      aria-label="Figures behind this answer"
      className="min-w-0 space-y-2 rounded-md border border-border-soft bg-bg-elev p-3"
    >
      <h2 className="text-sm font-semibold">Figures behind this answer</h2>
      <p className="text-xs text-text-dim">Shown by Mantua. The AI model did not read these.</p>
      {dataParts(data).map((p, i) =>
        p.kind === "table" ? (
          <FactTableView key={i} table={p.table} />
        ) : (
          <p key={i} className="break-words text-xs">
            {p.text}
          </p>
        ),
      )}
    </section>
  );
}

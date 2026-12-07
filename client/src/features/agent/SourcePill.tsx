import { Check } from "lucide-react";
import { Spinner } from "./agent-primitives.tsx";
import { pillFor } from "./source-pills.ts";

/**
 * One data read as an inline pill: provider · category, a spinner while it
 * runs, then a tick.
 */
export function SourcePill({ tool, status }: { tool: string; status: "running" | "ok" | "error" }) {
  const pill = pillFor(tool);
  if (!pill) return null;
  return (
    <span
      data-testid="source-pill"
      className="inline-flex items-center gap-1.5 rounded-md border border-border-soft bg-bg-elev px-2.5 py-1 text-[12px]"
    >
      {status === "running" ? (
        <Spinner />
      ) : status === "error" ? (
        <span className="text-red" aria-label="failed">
          ⊘
        </span>
      ) : (
        <Check className="h-3 w-3 text-green" aria-hidden />
      )}
      <span className="font-medium text-text">{pill.provider}</span>
      <span className="text-text-dim">{pill.category}</span>
    </span>
  );
}

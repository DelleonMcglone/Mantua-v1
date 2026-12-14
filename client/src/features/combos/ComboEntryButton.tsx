import { Layers } from "lucide-react";

/**
 * The Combo Builder's door on a league's market page: a compact, full-width
 * button directly above the Buy/Sell ticket (owner, 2026-12-14; it replaced
 * the Combos card on the home page). It opens the builder the same way every
 * other surface does, through `mantua:open-combos`.
 */
export function ComboEntryButton({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      data-testid="combo-entry"
      onClick={() => {
        window.dispatchEvent(new Event("mantua:open-combos"));
      }}
      className={`flex min-h-11 w-full items-center gap-2.5 rounded-md border border-border-soft bg-bg-elev px-3 py-2 text-left text-[13px] text-text transition-colors hover:border-accent hover:bg-row-hover cursor-pointer md:min-h-10 ${className}`}
    >
      <Layers className="h-4 w-4 shrink-0 text-text-dim" />
      <span className="min-w-0 flex-1 truncate">Build a combo across today&apos;s games</span>
    </button>
  );
}

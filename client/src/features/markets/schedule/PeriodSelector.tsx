import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import type { Period } from "./periods.ts";

const STEP_CLASS =
  "inline-flex h-11 w-11 items-center justify-center rounded-full bg-chip text-text transition-colors hover:bg-accent/20 cursor-pointer disabled:cursor-default disabled:opacity-40 disabled:hover:bg-chip md:h-9 md:w-9";

/**
 * Steps through a schedule league's days, weeks, matchdays or rounds: one
 * back, one forward, or any of them from the list. `unit` names the step
 * for screen readers ("day", "week", "matchday", "round"). Away from the
 * step the page opens on, a button leads back to it.
 */
export function PeriodSelector({
  periods,
  active,
  unit,
  onSelect,
  home,
  homeLabel,
}: {
  periods: readonly Period[];
  active: Period;
  unit: string;
  onSelect: (period: Period) => void;
  /** The step the page opens on. When another one is shown, a button
   *  labelled `homeLabel` leads back to it. */
  home?: Period | null;
  homeLabel?: string | undefined;
}) {
  const index = periods.findIndex((p) => p.key === active.key);
  const previous = index > 0 ? periods[index - 1] : undefined;
  const next = index >= 0 && index < periods.length - 1 ? periods[index + 1] : undefined;
  return (
    <div className="flex flex-wrap items-center gap-1.5 md:shrink-0 md:justify-end">
      {home && homeLabel && home.key !== active.key && (
        <button
          type="button"
          data-testid="period-home"
          onClick={() => {
            onSelect(home);
          }}
          className="inline-flex min-h-11 items-center rounded-full px-3 text-[13px] font-medium text-accent hover:underline cursor-pointer md:min-h-0"
        >
          {homeLabel}
        </button>
      )}
      <button
        type="button"
        aria-label={`Previous ${unit}`}
        disabled={!previous}
        onClick={() => {
          if (previous) onSelect(previous);
        }}
        className={STEP_CLASS}
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-testid="period-current"
            aria-label={`${unit.charAt(0).toUpperCase()}${unit.slice(1)}: ${active.label}. Choose another.`}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-chip px-4 py-2 text-[13px] font-medium text-text transition-colors hover:bg-accent/20 cursor-pointer md:min-h-0"
          >
            {active.label}
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-80 w-56 overflow-y-auto">
          {periods.map((period) => (
            <DropdownMenuItem
              key={period.key}
              onSelect={() => {
                onSelect(period);
              }}
              className={`justify-between px-3.5 ${
                period.key === active.key ? "font-semibold text-text" : "text-text-dim"
              }`}
            >
              {period.label}
              {period.key === active.key && (
                <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        aria-label={`Next ${unit}`}
        disabled={!next}
        onClick={() => {
          if (next) onSelect(next);
        }}
        className={STEP_CLASS}
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

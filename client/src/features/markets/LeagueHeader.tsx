import { ArrowLeft, Scale } from "lucide-react";
import { LeagueLogo } from "@/components/shell/LeagueLogo.tsx";
import { Freshness } from "./Freshness.tsx";
import type { GameOrder } from "./game-order.ts";
import { SportChips } from "./SportChips.tsx";
import type { Sport, SportId } from "./sports.ts";
import type { Slate } from "./use-slate.ts";
import { WeekSelector } from "./WeekSelector.tsx";
import type { WeekOption } from "./week-options.ts";

/**
 * The league page's header: back, title and blurb, the freshness stamp, the
 * week selector. On phones the blurb gives way to the sport chips (task
 * 071, MX-001) so switching leagues is one tap without opening the menu.
 */
export function LeagueHeader({
  sport,
  slate,
  weekOptions,
  week,
  onBack,
  onSelectWeek,
  onSelectSport,
  onCompare,
  order,
  onToggleOrder,
}: {
  sport: Sport;
  slate: Slate | undefined;
  weekOptions: WeekOption[];
  week: WeekOption;
  onBack: () => void;
  onSelectWeek: (option: WeekOption) => void;
  onSelectSport: (id: SportId) => void;
  onCompare: () => void;
  order: GameOrder;
  onToggleOrder: () => void;
}) {
  return (
    <div>
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-4">
        <div className="flex min-w-0 items-start gap-2 md:gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to home"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border-soft bg-transparent text-text-dim transition-colors hover:text-text cursor-pointer md:mt-1.5 md:h-8 md:w-8"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-[22px] font-bold tracking-tight md:text-[28px]">
              <LeagueLogo league={sport} className="h-7 w-7 md:h-8 md:w-8" />
              {sport.label}
            </h1>
            <p className="mt-1 hidden text-[13px] text-text-dim md:block">{sport.blurb}</p>
            {slate && <Freshness source={slate} className="mt-1" />}
            <button
              type="button"
              data-testid="league-compare"
              onClick={onCompare}
              className="mt-1.5 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent hover:underline cursor-pointer"
            >
              <Scale className="h-3.5 w-3.5" aria-hidden />
              Compare prices and fees on Polymarket and Kalshi
            </button>
          </div>
        </div>
        <WeekSelector
          options={weekOptions}
          active={week}
          onSelect={onSelectWeek}
          order={order}
          onToggleOrder={onToggleOrder}
        />
      </div>
      <SportChips active={sport.id} onSelect={onSelectSport} className="mt-3 md:hidden" />
    </div>
  );
}

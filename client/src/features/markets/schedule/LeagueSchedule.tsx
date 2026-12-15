import { useState } from "react";
import { SportChips } from "../SportChips.tsx";
import { getSport, type SportId } from "../sports.ts";
import { SchedulePage, type TicketLink } from "./SchedulePage.tsx";

/** College basketball is two leagues with separate schedules and seasons. */
const COLLEGE_BASKETBALL = [
  { id: "ncaam", label: "Men" },
  { id: "ncaaw", label: "Women" },
] as const;

/**
 * The page of a listed sport that has a schedule and no market: one league
 * per sport, except college basketball, which asks men's or women's.
 * Soccer has its own page (`SoccerLeagues`), since it is many competitions.
 */
export function LeagueSchedule({
  sport,
  onBack,
  onSelectSport,
  initialLeague,
  focus,
  onViewPositions,
  onBrowseHistory,
  onAgent,
  onCompare,
  link,
}: {
  /** A deep link onto a game's ticket (a Close from a positions list). */
  link?: TicketLink | undefined;
  onViewPositions?: (() => void) | undefined;
  /** "Past markets" on a game's market page: the browser for this league. */
  onBrowseHistory?: ((league: string) => void) | undefined;
  /** Hand a game to the Sports Agent (the market page's Agent tab). */
  onAgent?: ((message: string) => void) | undefined;
  /** D-183 — open the comparison page on a game of this league. */
  onCompare?: ((query: string, league: string) => void) | undefined;
  sport: Exclude<SportId, "nfl" | "soccer">;
  onBack: () => void;
  onSelectSport: (id: SportId) => void;
  /** College basketball: the league to open on (`ncaam` or `ncaaw`). */
  initialLeague?: string | undefined;
  /** A game to open on, in view with its details. */
  focus?: string | undefined;
}) {
  const active = getSport(sport);
  const [division, setDivision] = useState<(typeof COLLEGE_BASKETBALL)[number]["id"]>(
    initialLeague === "ncaaw" ? "ncaaw" : "ncaam",
  );
  const chips = <SportChips active={sport} onSelect={onSelectSport} className="mt-3 md:hidden" />;
  if (sport !== "ncaab") {
    return (
      <SchedulePage
        key={sport}
        leagueId={sport}
        mark={active}
        onBack={onBack}
        footer={chips}
        initialFocus={focus}
        onViewPositions={onViewPositions}
        onBrowseHistory={onBrowseHistory}
        onAgent={onAgent}
        onCompare={onCompare}
        link={link}
      />
    );
  }
  return (
    <SchedulePage
      key={division}
      leagueId={division}
      mark={active}
      onBack={onBack}
      footer={chips}
      initialFocus={division === initialLeague ? focus : undefined}
      onViewPositions={onViewPositions}
      onBrowseHistory={onBrowseHistory}
      onAgent={onAgent}
      onCompare={onCompare}
      link={division === initialLeague ? link : undefined}
      selector={
        <div
          role="group"
          aria-label="Men's or women's basketball"
          className="inline-flex rounded-full bg-chip p-1"
        >
          {COLLEGE_BASKETBALL.map((d) => (
            <button
              key={d.id}
              type="button"
              data-division={d.id}
              aria-pressed={division === d.id}
              onClick={() => {
                setDivision(d.id);
              }}
              className={`min-h-11 rounded-full px-5 text-[13px] font-medium transition-colors cursor-pointer md:min-h-9 ${
                division === d.id ? "bg-accent text-white" : "text-text-dim hover:text-text"
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      }
    />
  );
}

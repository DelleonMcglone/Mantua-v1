import { useState } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { LeagueLogo } from "@/components/shell/LeagueLogo.tsx";
import { SoccerIcon } from "@/components/shell/sport-icons.tsx";
import { statusLabel } from "./schedule/league-info.ts";
import { SchedulePage, type TicketLink } from "./schedule/SchedulePage.tsx";
import { useAllLeagueInfo } from "./schedule/use-schedule.ts";
import { SOCCER_LEAGUES, getSport, type SoccerLeague } from "./sports.ts";

const backButton =
  "inline-flex items-center gap-1.5 rounded-full border border-border-soft bg-transparent px-4 py-2 text-[13px] font-medium text-text-dim transition-colors hover:text-text cursor-pointer";

/**
 * The Soccer page. Soccer is one header entry for the whole sport, so the
 * page lists its competitions first, each with where its season stands,
 * and each opens its own schedule. No soccer league has a market yet.
 */
export function SoccerLeagues({
  onBack,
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
  onBack: () => void;
  /** A competition to open on (the home page's Featured Matchup). */
  initialLeague?: string | undefined;
  /** A game in it to open on, in view with its details. */
  focus?: string | undefined;
}) {
  const soccer = getSport("soccer");
  const [league, setLeague] = useState<SoccerLeague | null>(
    () => SOCCER_LEAGUES.find((l) => l.id === initialLeague) ?? null,
  );
  const states = useAllLeagueInfo();

  if (league) {
    return (
      <SchedulePage
        key={league.id}
        leagueId={league.id}
        mark={{ ...league, icon: SoccerIcon }}
        backLabel="Soccer leagues"
        onBack={() => {
          setLeague(null);
        }}
        initialFocus={league.id === initialLeague ? focus : undefined}
        onViewPositions={onViewPositions}
        onBrowseHistory={onBrowseHistory}
        onAgent={onAgent}
        onCompare={onCompare}
        link={league.id === initialLeague ? link : undefined}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <div className="flex items-center gap-3">
        <LeagueLogo league={soccer} className="h-9 w-9" />
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">Soccer</h1>
          <p className="text-[13px] text-text-dim">Pick a league.</p>
        </div>
      </div>
      <ul aria-label="Soccer leagues" className="mt-6 flex flex-col gap-2">
        {SOCCER_LEAGUES.map((l) => (
          <li key={l.id}>
            <button
              type="button"
              data-soccer-league={l.id}
              onClick={() => {
                setLeague(l);
              }}
              className="flex min-h-14 w-full items-center gap-3 rounded-lg border border-border-soft bg-chip px-4 py-3 text-left transition-colors hover:bg-row-hover cursor-pointer"
            >
              <LeagueLogo league={{ ...l, icon: SoccerIcon }} className="h-7 w-7" />
              <span className="flex flex-col">
                <span className="text-[15px] font-semibold text-text">{l.label}</span>
                <span className="text-[12px] text-text-dim">{l.region}</span>
              </span>
              {states.get(l.id) && (
                <span data-league-status className="ml-auto text-[11px] text-text-mute">
                  {statusLabel(states.get(l.id)?.seasonStatus ?? "DATA_UNAVAILABLE")}
                </span>
              )}
              <ChevronRight
                className={`h-4 w-4 text-text-mute ${states.get(l.id) ? "" : "ml-auto"}`}
              />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-6">
        <button type="button" onClick={onBack} className={backButton}>
          <ArrowLeft className="h-4 w-4" /> Home
        </button>
      </div>
    </div>
  );
}

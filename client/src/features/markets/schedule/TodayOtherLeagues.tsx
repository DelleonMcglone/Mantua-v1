import { ChevronRight } from "lucide-react";
import { Card } from "@/components/shell/Card.tsx";
import { LeagueLogo } from "@/components/shell/LeagueLogo.tsx";
import { SOCCER_LEAGUES, SPORTS, type Sport } from "../sports.ts";
import { gamesLine, leaguesLine, statusLine, todayRows } from "./today.ts";
import { useToday } from "./use-today.ts";

const CATALOG = { sports: SPORTS, soccer: SOCCER_LEAGUES };

/**
 * "Today's League Matches": every league playing today, the NFL included,
 * at the top of the home page. Each row opens that league's page (the
 * NFL's markets, or another league's schedule). Renders nothing until
 * there is something to show: an empty day, a failed read or a first load
 * leave the page as it was. Counts and times only.
 */
export function TodayOtherLeagues({ onOpenLeague }: { onOpenLeague: (sport: Sport) => void }) {
  const leagues = useToday();
  const rows = leagues ? todayRows(leagues, CATALOG) : [];
  if (rows.length === 0) return null;
  return (
    <Card data-testid="today-league-matches" className="p-4">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-2">
        <h2 className="text-[14px] font-semibold">Today&apos;s League Matches</h2>
        {rows.some((r) => r.sport.coverage === "soon") && (
          <p className="text-[11px] text-text-mute">
            {rows.some((r) => r.sport.coverage === "launch")
              ? "Markets on NFL games. Other leagues are schedules only."
              : "Schedules only. No markets yet."}
          </p>
        )}
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {rows.map((row) => {
          const status = statusLine(row);
          return (
            <li key={row.sport.id} className="min-w-0">
              <button
                type="button"
                data-testid="today-league"
                data-sport={row.sport.id}
                onClick={() => {
                  onOpenLeague(row.sport);
                }}
                className="group flex min-h-11 w-full items-center gap-3 rounded-md border border-border-soft bg-transparent px-3 py-2 text-left transition-colors hover:border-accent/50 cursor-pointer"
              >
                <LeagueLogo league={row.sport} className="h-6 w-6 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">
                    {row.sport.label}
                    <span className="ml-2 font-normal text-text-dim">{gamesLine(row.games)}</span>
                  </span>
                  {(status || row.leagues.length > 0) && (
                    <span className="block truncate text-[11px] text-text-mute">
                      {status && (
                        <span
                          data-testid="today-status"
                          className={row.live > 0 ? "text-green" : ""}
                        >
                          {status}
                        </span>
                      )}
                      {status && row.leagues.length > 0 && " · "}
                      {leaguesLine(row.leagues)}
                    </span>
                  )}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-text-mute transition-colors group-hover:text-accent" />
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

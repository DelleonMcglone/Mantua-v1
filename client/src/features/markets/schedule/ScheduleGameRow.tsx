import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { TeamMark } from "../GameRow.tsx";
import { SOCCER_LEAGUES } from "../sports.ts";
import type { SlateEvent } from "../use-slate.ts";
import { GameFactsPanel } from "./GameFactsPanel.tsx";
import { finalLabel, gameStateLabel, liveWords, scheduleChangeLine } from "./league-info.ts";

/**
 * Whether a league's games are written home side first. Soccer is
 * ("Fulham v Brentford" is at Fulham); the North American sports write
 * the visitors first.
 */
function homeListedFirst(leagueId: string): boolean {
  return SOCCER_LEAGUES.some((l) => l.id === leagueId);
}

/**
 * One game of a schedule league: when it starts, who plays, the score once
 * there is one, and on request what is known about it (recent results,
 * the venue). It has no price and no prediction: the league has no market
 * yet, and the card says so.
 */
export function ScheduleGameRow({
  event,
  league,
  focused = false,
}: {
  event: SlateEvent;
  league: string;
  /** The game the reader came for (from a team's list in the standings):
   *  it is brought into view, outlined, and its details start open. */
  focused?: boolean;
}) {
  const [open, setOpen] = useState(focused);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) card.current?.scrollIntoView({ block: "center" });
  }, [focused]);
  const live = event.status === "in_progress";
  const state =
    event.status === "final" ? finalLabel(event.finalDetail) : gameStateLabel(event.status);
  const showScore = live || event.status === "final";
  const time = new Date(event.startsAt * 1000).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  // Soccer lists the home side first; the other sports list the visitors
  // first ("away at home").
  const away = {
    team: event.away,
    score: event.awayScore,
    shootout: event.awayShootout,
    key: "away",
  };
  const home = {
    team: event.home,
    score: event.homeScore,
    shootout: event.homeShootout,
    key: "home",
  };
  const rows = homeListedFirst(league) ? [home, away] : [away, home];
  return (
    <div
      ref={card}
      data-testid="schedule-game"
      data-focused={focused ? "true" : undefined}
      className={`rounded-md border bg-panel-solid px-3 py-3 md:px-4 ${
        focused ? "border-accent" : "border-border-soft"
      }`}
    >
      <div className="mb-2 flex items-center gap-2 text-[11px] text-text-dim">
        {live ? (
          // Kept on one line: the network listing beside it shortens first.
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-medium text-green">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-green" /> Live
            {event.liveDetail && (
              <span data-testid="game-live-detail" className="font-normal text-text-dim">
                {liveWords(event.liveDetail)}
              </span>
            )}
          </span>
        ) : state ? (
          <span className="font-medium">{state}</span>
        ) : event.timeTbd ? (
          // The stored start is a placeholder: show no clock time.
          <span data-testid="time-tbd">Time to be announced</span>
        ) : (
          <span>{time}</span>
        )}
        {event.broadcast && event.status !== "final" && (
          <span data-testid="game-broadcast" className="min-w-0 truncate">
            <span className="sr-only">Shown on </span>
            {event.broadcast}
          </span>
        )}
        {event.neutralSite && (
          <span data-testid="game-neutral" className="shrink-0">
            Neutral site
          </span>
        )}
        {event.scheduleChange && (
          <span data-testid="schedule-change" className="font-medium text-amber">
            {scheduleChangeLine(event.scheduleChange)}
          </span>
        )}
        {/* A finished game will never have a market, so it is not "pending". */}
        {event.status !== "final" && (
          <span
            data-testid="market-pending"
            className="ml-auto rounded-[3px] bg-chip px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-text-mute"
          >
            Market pending
          </span>
        )}
      </div>
      {event.note && (
        <p data-testid="game-note" className="mb-1 truncate text-[12px] font-medium text-text-dim">
          {event.note}
        </p>
      )}
      {rows.map(({ team, score, shootout, key }) => {
        // A finished game with a winner: the losing side is dimmed. A level
        // score is settled by the penalty shootout when there was one;
        // otherwise (a draw) neither side is marked.
        const otherRow = rows.find((r) => r.key !== key);
        const other = otherRow?.score;
        const otherShootout = otherRow?.shootout;
        const decided =
          typeof score === "number" && typeof other === "number" && score !== other
            ? score > other
            : typeof shootout === "number" &&
                typeof otherShootout === "number" &&
                shootout !== otherShootout
              ? shootout > otherShootout
              : undefined;
        const outcome =
          event.status === "final" && decided !== undefined
            ? decided
              ? "won"
              : "lost"
            : undefined;
        return (
          <div
            key={key}
            data-outcome={outcome}
            className={`flex items-center gap-2.5 py-1 ${outcome === "lost" ? "text-text-mute" : ""}`}
          >
            {/* The losing side's logo is dimmed with its name and score. */}
            <span
              data-testid="team-mark"
              className={`inline-flex shrink-0 ${outcome === "lost" ? "opacity-50" : ""}`}
            >
              <TeamMark team={team} />
            </span>
            <span className="min-w-0 flex-1 truncate text-[14px] font-medium">
              {team.rank !== undefined && (
                <span
                  data-testid="team-rank"
                  title={`Ranked ${String(team.rank)} in the country for this game`}
                  className="mr-1.5 font-mono text-[12px] font-normal text-text-mute"
                >
                  <span className="sr-only">Ranked </span>
                  {team.rank}
                </span>
              )}
              {team.name}
              {outcome === "won" && <span className="sr-only">, won</span>}
            </span>
            {showScore && typeof score === "number" && (
              <span className="min-w-8 text-right font-mono text-[14px]">
                {score}
                {typeof shootout === "number" && (
                  <span data-testid="game-shootout" className="ml-1 text-[12px] text-text-mute">
                    <span className="sr-only">, penalties </span>({shootout})
                  </span>
                )}
              </span>
            )}
          </div>
        );
      })}
      <button
        type="button"
        data-testid="game-details"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
        }}
        className="mt-1 inline-flex min-h-11 items-center gap-1 text-[12.5px] font-medium text-accent hover:underline cursor-pointer md:min-h-0 md:py-1"
      >
        {open ? "Hide details" : "Details"}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <GameFactsPanel league={league} event={event} />}
    </div>
  );
}

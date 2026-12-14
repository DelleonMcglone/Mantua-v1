import { TeamMark } from "../GameRow.tsx";
import type { SlateEvent } from "../use-slate.ts";
import { gameStateLabel } from "./league-info.ts";

/**
 * One game of a schedule league: when it starts, who plays, the score once
 * there is one. It has no price and nothing to tap: the league has no
 * market yet, and the card says so.
 */
export function ScheduleGameRow({ event }: { event: SlateEvent }) {
  const live = event.status === "in_progress";
  const state = gameStateLabel(event.status);
  const showScore = live || event.status === "final";
  const time = new Date(event.startsAt * 1000).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const rows = [
    { team: event.away, score: event.awayScore, key: "away" },
    { team: event.home, score: event.homeScore, key: "home" },
  ];
  return (
    <div
      data-testid="schedule-game"
      className="rounded-md border border-border-soft bg-panel-solid px-3 py-3 md:px-4"
    >
      <div className="mb-2 flex items-center gap-2 text-[11px] text-text-dim">
        {live ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-green">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-green" /> Live
          </span>
        ) : state ? (
          <span className="font-medium">{state}</span>
        ) : (
          <span>{time}</span>
        )}
        <span
          data-testid="market-pending"
          className="ml-auto rounded-[3px] bg-chip px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-text-mute"
        >
          Market pending
        </span>
      </div>
      {rows.map(({ team, score, key }) => (
        <div key={key} className="flex items-center gap-2.5 py-1">
          <TeamMark team={team} />
          <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{team.name}</span>
          {showScore && typeof score === "number" && (
            <span className="w-8 text-right font-mono text-[14px]">{score}</span>
          )}
        </div>
      ))}
    </div>
  );
}

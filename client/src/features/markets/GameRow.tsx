import { dispatchAddLeg } from "@/features/combos/combo-draft.ts";
import { EDGE_TOOLTIP, scoreLine } from "./mantua-score.ts";
import { isTradableStatus } from "./market-trade-core.ts";
import { formatProbability } from "./probability-source.ts";
import { ProbabilityTag } from "./ProbabilityTag.tsx";
import type { SlateEvent, SlateTeam } from "./use-slate.ts";

/** Team mark: logo when the feed carries one, else the abbreviation. */
export function TeamMark({ team }: { team: SlateTeam }) {
  return team.logo ? (
    <img src={team.logo} alt="" className="h-6 w-6 shrink-0 object-contain" loading="lazy" />
  ) : (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-chip font-mono text-[9px] text-text-mute">
      {team.abbreviation.slice(0, 3)}
    </span>
  );
}

/**
 * One matchup on the league page. Clicking anywhere on it opens the market
 * page; the price buttons are tap ONE of the trade budget — they select
 * that side into the ticket without leaving the list. Every price carries
 * its source chip (T-021). Browsing is public; only executing needs login.
 */
export function GameRow({
  event,
  league,
  scoreHomeBps,
  selected,
  selectedOutcome,
  onPick,
  onOpen,
}: {
  event: SlateEvent;
  /** Task 072 — the league slug a `+ Combo` leg carries. */
  league: string;
  /** Beta iteration 5 — Mantua's home-win probability for this game, when
   *  the score is on and the model has a current forecast. */
  scoreHomeBps?: number | undefined;
  selected: boolean;
  selectedOutcome: 0 | 1 | null;
  onPick: (outcome: 0 | 1) => void;
  onOpen: () => void;
}) {
  const live = event.status === "in_progress";
  const final = event.status === "final";
  // D-103 in-play: prices stay clickable through the game; the window
  // closes on final (or void), not at kickoff.
  const tradeable = Boolean(event.liveOdds) && isTradableStatus(event.status);
  // A combo takes games not yet started (owner, 2026-12-14); the server
  // refuses any other leg too.
  const comboable = tradeable && event.status === "scheduled";
  const time = new Date(event.startsAt * 1000).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  // The score is a pregame forecast: it is not set against an in-play price.
  const score =
    typeof scoreHomeBps === "number" && event.status === "scheduled"
      ? scoreLine(scoreHomeBps, event.homeWinProbabilityBps)
      : null;
  const scoreTeam = score ? (score.side === 0 ? event.home : event.away) : null;
  const rows = [
    { team: event.away, side: 1 as const, score: event.awayScore },
    { team: event.home, side: 0 as const, score: event.homeScore },
  ];

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="game-row"
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen();
      }}
      className={`cursor-pointer rounded-md border bg-panel-solid px-3 py-3 transition-colors hover:border-accent/30 md:px-4 ${selected ? "border-accent/40" : "border-border-soft"}`}
    >
      <div className="mb-2 flex items-center gap-2 text-[11px] text-text-dim">
        {live ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-green">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-green" /> Live
          </span>
        ) : final ? (
          <span className="font-medium">Final</span>
        ) : (
          <span>{time}</span>
        )}
        {typeof event.homeWinProbabilityBps === "number" && (
          <ProbabilityTag liveOdds={event.liveOdds} />
        )}
        {/* As on every other league's card: a game with no market of its
            own says so. A finished game will never have one. */}
        {!event.liveOdds && !final && (
          <span
            data-testid="market-pending"
            className="ml-auto rounded-[3px] bg-chip px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-text-mute"
          >
            Market pending
          </span>
        )}
      </div>
      {rows.map(({ team, side, score }) => (
        <div key={side} className="flex items-center gap-2.5 py-1">
          <TeamMark team={team} />
          <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{team.name}</span>
          {(live || final) && typeof score === "number" && (
            <span className="w-8 text-right font-mono text-[14px]">{score}</span>
          )}
          <button
            type="button"
            data-price-side={side}
            disabled={!tradeable}
            aria-label={`${tradeable ? "Trade" : "Price for"} ${team.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onPick(side);
            }}
            className={`min-h-11 w-[104px] rounded-md px-3 py-2 text-center font-mono text-[13px] font-semibold transition-colors md:min-h-0 ${
              selected && selectedOutcome === side
                ? "bg-accent text-white"
                : tradeable
                  ? "bg-chip text-text hover:bg-accent/25 active:bg-accent/40 cursor-pointer"
                  : "bg-chip/50 text-text-mute"
            }`}
          >
            {team.abbreviation} {formatProbability(event.homeWinProbabilityBps, side).cents}
          </button>
          <button
            type="button"
            data-combo-side={side}
            disabled={!comboable}
            aria-label={`Add ${team.name} to a combo`}
            title={comboable ? "Add to combo" : "Only games not yet started go in a combo"}
            onClick={(e) => {
              e.stopPropagation();
              dispatchAddLeg({
                providerEventId: event.providerEventId,
                outcomeIndex: side,
                teamName: team.name,
                opponentName: side === 0 ? event.away.name : event.home.name,
                league,
                kickoffAt: event.startsAt,
              });
            }}
            className={`min-h-11 rounded-md border px-2 py-2 font-mono text-[11px] md:min-h-0 md:py-1 ${
              comboable
                ? "border-border-soft text-text-dim hover:border-accent/40 hover:text-text cursor-pointer"
                : "border-border-soft/50 text-text-mute"
            }`}
          >
            + Combo
          </button>
        </div>
      ))}
      {score && scoreTeam && (
        <div
          data-testid="mantua-score"
          title={EDGE_TOOLTIP}
          className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border-soft pt-2 text-[11.5px] text-text-dim"
        >
          <span className="rounded-[3px] bg-amber/15 px-1 py-px font-mono text-[9px] uppercase tracking-wider text-amber">
            Mantua score
          </span>
          <span>
            {scoreTeam.abbreviation}{" "}
            <span className="font-mono font-semibold text-text">{score.probability}</span>
          </span>
          {score.edge !== null && (
            <span data-testid="mantua-edge">
              Model disagreement{" "}
              <span className="font-mono font-semibold text-text">{score.edge} pts</span> vs the
              price
            </span>
          )}
        </div>
      )}
    </div>
  );
}

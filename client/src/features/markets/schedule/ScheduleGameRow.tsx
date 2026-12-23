import { dispatchAddLeg } from "@/features/combos/combo-draft.ts";
import { drawLegName } from "@/features/combos/combo-core.ts";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { TeamMark } from "../GameRow.tsx";
import { scheduleMarket } from "../ticket-selection.ts";
import { ProbabilityTag } from "../ProbabilityTag.tsx";
import { DRAW_SIDE, formatSidePrice, hasDrawMarket, sideName } from "../side-price.ts";
import type { Side } from "../trade-ticket-core.ts";
import { SOCCER_LEAGUES } from "../sports.ts";
import type { SlateEvent } from "../use-slate.ts";
import { bookLineView } from "./book-line.ts";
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
 * the venue).
 *
 * A game with open markets (D-183) carries a price for each side, shown on
 * the same buttons as the NFL row; a tap puts that side in the ticket. A
 * soccer game has a third side, the Draw. A game with no market shows the
 * sportsbook's line when one is stored, labelled by its book and not
 * tradable, never a prediction; the card says a market is pending.
 */
export function ScheduleGameRow({
  event,
  league,
  delayed,
  focused = false,
  selectedSide = null,
  onPick,
  onOpenMarket,
}: {
  event: SlateEvent;
  league: string;
  /** Open this game's market page. Offered only on a game with a market. */
  onOpenMarket?: (() => void) | undefined;
  /** The side of this game in the ticket, if it is this game's. */
  selectedSide?: Side | null;
  /** Put a side in the ticket. Absent where the list is not tradable
   *  (last season's results). */
  onPick?: ((side: Side) => void) | undefined;
  /** The game the reader came for (from a team's list in the standings):
   *  it is brought into view, outlined, and its details start open. */
  delayed?: boolean | undefined;
  focused?: boolean;
}) {
  const [open, setOpen] = useState(focused);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) card.current?.scrollIntoView({ block: "center" });
  }, [focused]);
  const live = event.status === "in_progress";
  // A price is shown only when it is the market's own (never a guess), and
  // it can be tapped until the game is final (D-103), as on the NFL row.
  const priced = scheduleMarket(event);
  const tradeable = priced && onPick !== undefined;
  // As on the NFL row: a combo takes games not yet started.
  const comboable = tradeable && event.status === "scheduled";
  const comboButton = (side: Side, spoken: string) => (
    <button
      type="button"
      data-combo-side={side}
      disabled={!comboable}
      aria-label={`Add ${spoken} to a combo`}
      title={comboable ? "Add to combo" : "Only games not yet started go in a combo"}
      onClick={() => {
        dispatchAddLeg({
          providerEventId: event.providerEventId,
          outcomeIndex: side,
          teamName:
            side === DRAW_SIDE
              ? drawLegName(event.home.name, event.away.name)
              : sideName(event, side),
          opponentName: side === DRAW_SIDE ? "" : sideName(event, side === 0 ? 1 : 0),
          league,
          kickoffAt: event.startsAt,
        });
      }}
      className={`min-h-11 shrink-0 rounded-md border px-2 py-2 font-mono text-[11px] md:min-h-0 md:py-1 ${
        comboable
          ? "border-border-soft text-text-dim hover:border-accent/40 hover:text-text cursor-pointer"
          : "border-border-soft/50 text-text-mute"
      }`}
    >
      + Combo
    </button>
  );
  const priceClass = (side: Side) =>
    `min-h-11 w-[104px] shrink-0 rounded-md px-3 py-2 text-center font-mono text-[13px] font-semibold transition-colors md:min-h-0 ${
      selectedSide === side
        ? "bg-accent text-white"
        : tradeable
          ? "bg-chip text-text hover:bg-accent/25 active:bg-accent/40 cursor-pointer"
          : "bg-chip/50 text-text-mute"
    }`;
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
    side: 1 as const,
  };
  const home = {
    team: event.home,
    score: event.homeScore,
    shootout: event.homeShootout,
    key: "home",
    side: 0 as const,
  };
  const rows = homeListedFirst(league) ? [home, away] : [away, home];
  const bookLine = bookLineView(event, homeListedFirst(league));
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
        {live && delayed ? (
          <span className="text-yellow">Delayed</span>
        ) : live ? (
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
        {priced && <ProbabilityTag liveOdds className="ml-auto" />}
        {!priced && event.status !== "final" && (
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
      {rows.map(({ team, score, shootout, key, side }) => {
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
            {priced && (
              <button
                type="button"
                data-price-side={side}
                disabled={!tradeable}
                aria-label={`${tradeable ? "Trade" : "Price for"} ${team.name}`}
                onClick={() => {
                  onPick?.(side);
                }}
                className={priceClass(side)}
              >
                {team.abbreviation} {formatSidePrice(event, side).cents}
              </button>
            )}
            {tradeable && comboButton(side, team.name)}
          </div>
        );
      })}
      {priced && hasDrawMarket(event) && (
        <div data-testid="draw-row" className="flex items-center gap-2.5 py-1">
          <span className="inline-flex h-6 w-6 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-[14px] font-medium">Draw</span>
          <button
            type="button"
            data-price-side={DRAW_SIDE}
            disabled={!tradeable}
            aria-label={`${tradeable ? "Trade" : "Price for"} the draw`}
            onClick={() => {
              onPick?.(DRAW_SIDE);
            }}
            className={priceClass(DRAW_SIDE)}
          >
            Draw {formatSidePrice(event, DRAW_SIDE).cents}
          </button>
          {tradeable && comboButton(DRAW_SIDE, "the draw")}
        </div>
      )}
      {bookLine && (
        <p
          data-testid="book-line"
          className="mt-1 flex flex-wrap items-baseline gap-x-3 text-[12px] text-text-dim"
        >
          <span className="text-[10px] font-medium uppercase tracking-wider text-text-mute">
            {bookLine.title}
          </span>
          {bookLine.parts.map((p) => (
            <span key={p.label} className="font-mono">
              {p.label} {p.percent}%
            </span>
          ))}
        </p>
      )}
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
      {tradeable && onOpenMarket && (
        <button
          type="button"
          data-testid="open-market"
          onClick={onOpenMarket}
          className="ml-4 mt-1 inline-flex min-h-11 items-center text-[12.5px] font-medium text-accent hover:underline cursor-pointer md:min-h-0 md:py-1"
        >
          Market page →
        </button>
      )}
      {open && <GameFactsPanel league={league} event={event} />}
    </div>
  );
}

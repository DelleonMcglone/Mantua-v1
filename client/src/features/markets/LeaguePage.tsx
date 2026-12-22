import { useEffect, useMemo, useState } from "react";
import { useTicketInSheet } from "@/hooks/use-media-query.ts";
import { ticketPrefill } from "./ticket-selection.ts";
import { defaultSelection, type Selection } from "./default-selection.ts";
import { GAME_ORDER_KEY, orderEvents, parseGameOrder, type GameOrder } from "./game-order.ts";
import { GamesList } from "./GamesList.tsx";
import { LeagueHeader } from "./LeagueHeader.tsx";
import { LeagueSchedule } from "./schedule/LeagueSchedule.tsx";
import { LiveGlance } from "./live/LiveGlance.tsx";
import { MarketDetail } from "./detail/MarketDetail.tsx";
import { isWithinLocalWindow } from "./local-window.ts";
import { SoccerLeagues } from "./SoccerLeagues.tsx";
import { getSport, type SportId } from "./sports.ts";
import { ComboEntryButton } from "@/features/combos/ComboEntryButton.tsx";
import { TradeSheet } from "./ticket/TradeSheet.tsx";
import { TradeTicket } from "./ticket/TradeTicket.tsx";
import { buildWeekOptions, type WeekOption } from "./week-options.ts";
import { useSlate } from "./use-slate.ts";

function readStoredOrder(): GameOrder {
  try {
    return parseGameOrder(window.localStorage.getItem(GAME_ORDER_KEY));
  } catch {
    return "earliest";
  }
}

interface Props {
  sport: SportId;
  onSelectSport: (id: SportId) => void;
  onBack: () => void;
  /** Hand a matchup to the autonomous agent (detail view's Agent tab). */
  onAgent: (message: string) => void;
  /** "View position" from the executed card. */
  onViewPositions: () => void;
  /** Phase 11 — the historical market browser for this league. */
  /** Past markets; a schedule league names itself. */
  onBrowseHistory: (league?: string) => void;
  /** Beta iteration 1 — the same game on Mantua, Polymarket and Kalshi; no query opens the empty search. */
  onCompare: (query?: string, league?: string) => void;
  /** The game in view, for the dock's contextual quick actions (T-016). */
  onFocusGame?: ((game: { away: string; home: string } | null) => void) | undefined;
  /** Deep-links: preselect this game / this team's side, open the ticket
   *  on this direction, pre-fill the amount (one-click Close). */
  initialEventId?: string | undefined;
  initialSide?: 0 | 1 | 2 | undefined;
  /** When the linked game starts (unix seconds), for a page that steps by day. */
  initialStartsAt?: number | undefined;
  initialTeam?: string | undefined;
  initialDirection?: "buy" | "sell" | undefined;
  initialAmount?: string | undefined;
  /** A league without markets: the competition to open on (a soccer league,
   *  or men's or women's college basketball). With `initialEventId`, that
   *  game opens in view on its schedule. */
  initialScheduleLeague?: string | undefined;
}

/**
 * Full-screen league page: date-grouped game rows with contract prices, the
 * market page in place, and the ticket alongside — or, below `lg`, in a
 * bottom sheet that a price tap opens (task 071, MX-002). Phones also get
 * the live glance above the list (MX-003).
 */
export function LeaguePage({
  sport,
  onSelectSport,
  onBack,
  onAgent,
  onViewPositions,
  onFocusGame,
  initialEventId,
  initialSide,
  initialStartsAt,
  initialTeam,
  initialDirection,
  initialAmount,
  initialScheduleLeague,
  onBrowseHistory,
  onCompare,
}: Props) {
  const active = getSport(sport);
  const inSheet = useTicketInSheet();
  const weekOptions = useMemo(() => buildWeekOptions(), []);
  const [week, setWeek] = useState<WeekOption>(() => weekOptions[1]);
  const { slates, loading } = useSlate(week.dates);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  // A deep link (a Discover price tap, a Close, a notification) opens the
  // sheet; the list's default selection never does.
  const [sheetOpen, setSheetOpen] = useState(() => Boolean(initialEventId ?? initialTeam));

  const slate = slates[active.id];
  // week.dates over-fetches (a UTC-day-padded superset — local-window.ts);
  // filter back down to the real local week the picker shows.
  const [order, setOrder] = useState<GameOrder>(readStoredOrder);
  const events = useMemo(
    () =>
      orderEvents(
        (slate?.events ?? []).filter((e) =>
          isWithinLocalWindow(e.startsAt, week.start, week.endExclusive),
        ),
        order,
      ),
    [slate, week, order],
  );

  const effective = useMemo<Selection | null>(
    () =>
      selection ??
      defaultSelection(events, {
        initialEventId,
        // The NFL has no Draw market.
        initialSide: initialSide === 2 ? undefined : initialSide,
        initialTeam,
      }),
    [selection, events, initialEventId, initialSide, initialTeam],
  );

  useEffect(() => {
    onFocusGame?.(
      effective ? { away: effective.event.away.name, home: effective.event.home.name } : null,
    );
    return () => {
      onFocusGame?.(null);
    };
  }, [effective, onFocusGame]);

  const detailEvent = detailId
    ? (events.find((e) => e.providerEventId === detailId) ?? null)
    : null;
  // A deep link that carries a side or a direction is for the ticket (a
  // Close); one that carries only the game is for its details.
  const link =
    initialEventId && (initialSide !== undefined || initialDirection !== undefined)
      ? {
          eventId: initialEventId,
          side: initialSide,
          direction: initialDirection,
          amount: initialAmount,
          startsAt: initialStartsAt,
        }
      : undefined;
  if (sport === "soccer") {
    return (
      <SoccerLeagues
        onBack={onBack}
        initialLeague={initialScheduleLeague}
        focus={initialEventId}
        onViewPositions={onViewPositions}
        onBrowseHistory={onBrowseHistory}
        onAgent={onAgent}
        onCompare={onCompare}
        link={link}
      />
    );
  }
  // A listed league with no market shows its schedule; it has nothing to trade.
  if (sport !== "nfl" && active.coverage === "soon") {
    return (
      <LeagueSchedule
        sport={sport}
        onBack={onBack}
        onSelectSport={onSelectSport}
        initialLeague={initialScheduleLeague}
        focus={initialEventId}
        onViewPositions={onViewPositions}
        onBrowseHistory={onBrowseHistory}
        onAgent={onAgent}
        onCompare={onCompare}
        link={link}
      />
    );
  }

  const pick = (event: Selection["event"], outcomeIndex: 0 | 1) => {
    setSelection({ event, outcomeIndex });
    setSheetOpen(true);
  };
  const open = (eventId: string) => {
    const event = events.find((e) => e.providerEventId === eventId);
    if (event) setSelection({ event, outcomeIndex: 0 });
    setDetailId(eventId);
  };
  const ticket = effective ? (
    <TradeTicket
      key={`${effective.event.providerEventId}-${String(effective.outcomeIndex)}`}
      event={effective.event}
      outcomeIndex={effective.outcomeIndex}
      {...ticketPrefill(link, effective.event.providerEventId, effective.outcomeIndex)}
      onPick={(outcomeIndex) => {
        // The NFL has no Draw market, so its ticket never offers side 2.
        if (outcomeIndex !== 2) setSelection({ event: effective.event, outcomeIndex });
      }}
      onViewPositions={onViewPositions}
    />
  ) : (
    <div className="rounded-md border border-border-soft px-4 py-6 text-center text-[12.5px] text-text-dim">
      Pick a price on any upcoming game to trade it here.
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-3 py-4 md:px-6 md:py-6">
      <LeagueHeader
        sport={active}
        slate={slate}
        weekOptions={weekOptions}
        week={week}
        onBack={onBack}
        onSelectSport={onSelectSport}
        onCompare={() => {
          onCompare();
        }}
        order={order}
        onToggleOrder={() => {
          const next: GameOrder = order === "earliest" ? "latest" : "earliest";
          setOrder(next);
          try {
            window.localStorage.setItem(GAME_ORDER_KEY, next);
          } catch {
            // storage unavailable — the choice lasts for this visit only
          }
        }}
        onSelectWeek={(option) => {
          setWeek(option);
          setSelection(null);
          setDetailId(null);
        }}
      />

      <div className="mt-4 flex flex-col gap-8 md:mt-6 lg:flex-row">
        <div className="min-w-0 flex-1">
          {/* Phones keep the ticket in a sheet, so the combo button sits at
              the top of the page instead. */}
          {inSheet && <ComboEntryButton className="mb-4" />}
          {!detailEvent && <LiveGlance events={events} onOpen={open} className="mb-4 md:hidden" />}
          {detailEvent && slate && (
            <MarketDetail
              event={detailEvent}
              slate={slate}
              league={sport}
              onBack={() => {
                setDetailId(null);
              }}
              onAgent={onAgent}
              onBrowseHistory={() => {
                onBrowseHistory();
              }}
              onCompare={onCompare}
            />
          )}
          {!detailEvent && (
            <GamesList
              label={active.label}
              weekLabel={week.label}
              slate={slate}
              loading={loading}
              events={events}
              selected={effective}
              onPick={pick}
              onOpen={(event) => {
                open(event.providerEventId);
              }}
            />
          )}
        </div>

        {!inSheet && (
          <div className="w-full shrink-0 lg:w-[320px]">
            <ComboEntryButton className="mb-3" />
            {ticket}
          </div>
        )}
      </div>
      {inSheet && (
        <TradeSheet open={sheetOpen && effective !== null} onOpenChange={setSheetOpen}>
          {ticket}
        </TradeSheet>
      )}
    </div>
  );
}

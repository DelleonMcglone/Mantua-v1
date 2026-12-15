import { LiveGlance } from "../live/LiveGlance.tsx";
import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { useTicketInSheet } from "@/hooks/use-media-query.ts";
import { LeagueLogo } from "@/components/shell/LeagueLogo.tsx";
import { Freshness } from "../Freshness.tsx";
import { ComboEntryButton } from "@/features/combos/ComboEntryButton.tsx";
import { MarketDetail } from "../detail/MarketDetail.tsx";
import { TradeSheet } from "../ticket/TradeSheet.tsx";
import { TradeTicket } from "../ticket/TradeTicket.tsx";
import type { Side } from "../trade-ticket-core.ts";
import {
  openingLine,
  showsSchedule,
  statusLabel,
  type LeagueInfo,
  type SeasonStatus,
} from "./league-info.ts";
import {
  buildPeriods,
  defaultPeriod,
  homeLabel,
  FEED_ZONE,
  pastPeriods,
  periodAt,
  periodDates,
  type Period,
} from "./periods.ts";
import { PeriodSelector } from "./PeriodSelector.tsx";
import {
  conferencesOf,
  conferencesPlaying,
  FILTER_MIN_GAMES,
  hasRankedTeam,
  inConference,
  matchesTeam,
} from "./team-filter.ts";
import { useStandings } from "./use-standings.ts";
import { ScheduleGameRow } from "./ScheduleGameRow.tsx";
import { StandingsPanel } from "./StandingsPanel.tsx";
import { useLeagueInfo, useScheduleSlate } from "./use-schedule.ts";

export interface ScheduleMark {
  label: string;
  logo?: string | undefined;
  logoDark?: string | undefined;
  icon: ComponentType<{ className?: string }>;
}

const BACK_CLASS =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border-soft bg-transparent text-text-dim transition-colors hover:text-text cursor-pointer md:mt-1.5 md:h-8 md:w-8";

function unitFor(info: LeagueInfo): string {
  if (info.calendar?.kind === "sections") return info.navigationType === "round" ? "round" : "week";
  if (info.calendar?.kind === "days") return info.sportId === "soccer" ? "matchday" : "day";
  return "week";
}

function StatusChip({ status }: { status: SeasonStatus }) {
  const playing = status === "ACTIVE" || status === "POSTSEASON" || status === "PRESEASON";
  return (
    <span
      data-testid="season-status"
      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
        playing ? "bg-green/15 text-green" : "bg-chip text-text-dim"
      }`}
    >
      {statusLabel(status)}
    </span>
  );
}

/** A deep link onto one side of one game's ticket: a Close from a
 *  positions list opens on Sell with the held amount filled in. */
export interface TicketLink {
  eventId: string;
  side?: Side | undefined;
  direction?: "buy" | "sell" | undefined;
  amount?: string | undefined;
  /** When the game starts (unix seconds): the page opens on its day. */
  startsAt?: number | undefined;
}

/** The whole-page state when there is no schedule to step through. */
function QuietState({
  mark,
  info,
  action,
}: {
  mark: ScheduleMark;
  info: LeagueInfo | null;
  /** A control under the message, e.g. the way to last season's results. */
  action?: ReactNode;
}) {
  const status = info?.seasonStatus ?? "DATA_UNAVAILABLE";
  const between = status === "OFFSEASON" || status === "SCHEDULE_PENDING";
  const title = between
    ? `${mark.label} is between seasons`
    : `${mark.label} schedule is not available right now`;
  return (
    <div
      data-testid="schedule-quiet"
      className="mt-8 rounded-md border border-border-soft px-5 py-12 text-center"
    >
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent/15 text-accent">
        <LeagueLogo league={mark} className="h-8 w-8" />
      </div>
      <h2 className="mt-4 text-[18px] font-semibold">{title}</h2>
      {between && info ? (
        <>
          <p data-testid="opening-line" className="mt-2 text-[13.5px] text-text">
            {info.nextSeason ? `${info.nextSeason} season. ` : ""}
            {openingLine(info)}
          </p>
          <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] text-text-dim">
            {status === "SCHEDULE_PENDING"
              ? "The new schedule has not been published yet. Games appear here as soon as it is."
              : "Games appear here as soon as the new schedule is published."}
          </p>
        </>
      ) : (
        <p className="mx-auto mt-2 max-w-sm text-[12.5px] text-text-dim">
          We could not read this schedule. Please check back shortly.
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

function Games({
  info,
  mark,
  periods,
  period,
  focus = null,
  onMarkets,
  onViewPositions,
  onBrowseHistory,
  onAgent,
  onCompare,
  link,
}: {
  /** The side, direction and amount the ticket opens on, for one game. */
  link?: TicketLink | undefined;
  /** Told whether any game in view has an open market, so the page can
   *  make room for the ticket. Absent on last season's results, which are
   *  never tradable. */
  onMarkets?: ((open: boolean) => void) | undefined;
  onViewPositions?: (() => void) | undefined;
  /** "Past markets" on a game's market page: the browser for this league. */
  onBrowseHistory?: ((league: string) => void) | undefined;
  /** Hand a game to the Sports Agent (the market page's Agent tab). */
  onAgent?: ((message: string) => void) | undefined;
  /** D-183 — open the comparison page on a game of this league. */
  onCompare?: ((query: string, league: string) => void) | undefined;
  info: LeagueInfo;
  mark: ScheduleMark;
  periods: readonly Period[];
  period: Period;
  /** The game to bring into view with its details open, if it is here. */
  focus?: string | null;
}) {
  const { slate, loading, error } = useScheduleSlate(info.leagueId, periodDates(period));
  const events = useMemo(
    () =>
      (slate?.events ?? [])
        .filter((e) => e.startsAt * 1000 >= period.start && e.startsAt * 1000 < period.endExclusive)
        .sort((a, b) => a.startsAt - b.startsAt),
    [slate, period],
  );
  // D-183 — games with an open market carry a price; a tap on one puts
  // that side in the same ticket the NFL page uses. Beside the list on a
  // wide screen, in the bottom sheet below that.
  const inSheet = useTicketInSheet();
  const tradable = onMarkets !== undefined;
  const hasMarkets = tradable && events.some((e) => e.liveOdds === true);
  useEffect(() => {
    onMarkets?.(hasMarkets);
  }, [hasMarkets, onMarkets]);
  const [selection, setSelection] = useState<{ eventId: string; side: Side } | null>(() =>
    link ? { eventId: link.eventId, side: link.side ?? 0 } : null,
  );
  // A deep link opens the sheet; nothing else does until a price is tapped.
  const [sheetOpen, setSheetOpen] = useState(link !== undefined);
  // The game whose market page is open in place of the list.
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = detailId
    ? (events.find((e) => e.providerEventId === detailId && e.liveOdds === true) ?? null)
    : null;
  const selected = selection
    ? (events.find((e) => e.providerEventId === selection.eventId && e.liveOdds === true) ?? null)
    : null;
  const ticket =
    selected && selection ? (
      <TradeTicket
        key={`${selected.providerEventId}-${String(selection.side)}`}
        event={selected}
        outcomeIndex={selection.side}
        initialDirection={selected.providerEventId === link?.eventId ? link.direction : undefined}
        initialAmount={selected.providerEventId === link?.eventId ? link.amount : undefined}
        onPick={(side) => {
          setSelection({ eventId: selected.providerEventId, side });
        }}
        onViewPositions={() => {
          onViewPositions?.();
        }}
      />
    ) : (
      <div className="rounded-md border border-border-soft px-4 py-6 text-center text-[12.5px] text-text-dim">
        Pick a price on any game with a market to trade it here.
      </div>
    );
  const [query, setQuery] = useState("");
  // College: only the games with a ranked side.
  const [rankedOnly, setRankedOnly] = useState(false);
  const rankedGames = useMemo(() => events.filter(hasRankedTeam).length, [events]);
  // Offered on a long list that has ranked games and unranked ones.
  const canRank =
    events.length >= FILTER_MIN_GAMES && rankedGames > 0 && rankedGames < events.length;
  const ranked = rankedOnly && canRank;
  // College: only one conference's games. The conferences come from the
  // league's stored standings, read only for a college league.
  const { standings } = useStandings(info.leagueId, info.leagueId.startsWith("ncaa"));
  const conferences = useMemo(() => conferencesOf(standings?.groups ?? []), [standings]);
  const playing = useMemo(() => conferencesPlaying(events, conferences), [events, conferences]);
  const [picked, setPicked] = useState("");
  // Offered on a long list with games from more than one conference.
  const canPick = events.length >= FILTER_MIN_GAMES && playing.length > 1;
  const conference = canPick && playing.includes(picked) ? picked : "";
  const members = conference === "" ? undefined : conferences.get(conference);
  const shown = useMemo(
    () =>
      events.filter(
        (e) =>
          matchesTeam(e, query) &&
          (!ranked || hasRankedTeam(e)) &&
          (!members || inConference(e, members)),
      ),
    [events, query, ranked, members],
  );
  // The box stays while a search is typed, even if the list it leaves is short.
  const searchable = events.length >= FILTER_MIN_GAMES || query !== "";
  const groups = new Map<string, typeof events>();
  for (const event of shown) {
    const day = new Date(event.startsAt * 1000).toLocaleDateString(undefined, {
      weekday: "short",
      month: "long",
      day: "numeric",
      // A game with no time set is stamped at midnight on the feed's
      // clock: read its day there, or it lands on the day before.
      ...(event.timeTbd ? { timeZone: FEED_ZONE } : {}),
    });
    groups.set(day, [...(groups.get(day) ?? []), event]);
  }
  const resumes =
    info.seasonStatus === "SEASON_BREAK" && info.nextGameAt
      ? new Date(info.nextGameAt).toLocaleDateString(undefined, {
          weekday: "long",
          month: "long",
          day: "numeric",
        })
      : null;
  return (
    <div className={`mt-5 ${hasMarkets ? "lg:flex lg:items-start lg:gap-8" : ""}`}>
      {hasMarkets && inSheet && !detail && <ComboEntryButton className="mb-4" />}
      {detail && slate && (
        <div className="min-w-0 flex-1" data-testid="schedule-market-page">
          <MarketDetail
            event={detail}
            slate={slate}
            league={info.leagueId}
            onBack={() => {
              setDetailId(null);
            }}
            onAgent={onAgent}
            onCompare={onCompare}
            onCompare={
              onCompare
                ? (query: string) => {
                    onCompare(query, info.leagueId);
                  }
                : undefined
            }
            onBrowseHistory={
              onBrowseHistory
                ? () => {
                    onBrowseHistory(info.leagueId);
                  }
                : undefined
            }
          />
        </div>
      )}
      <div className={`min-w-0 flex-1 ${detail ? "hidden" : ""}`}>
        {/* As on the NFL page: on a phone, the games in play with a
            market, your position in each and its exit, above the list. */}
        {hasMarkets && (
          <LiveGlance
            events={events}
            onOpen={(id) => {
              setDetailId(id);
            }}
            className="mb-4 md:hidden"
          />
        )}
        {resumes && (
          <p
            data-testid="season-break"
            className="mb-3 rounded-sm border border-border-soft px-3 py-2 text-[12.5px] text-text-dim"
          >
            {mark.label} is on a break. Play resumes {resumes}.
          </p>
        )}
        {slate?.delayed && events.length > 0 && (
          <div className="mb-3 rounded-sm border border-yellow/40 bg-yellow/10 px-3 py-1.5 text-[11px] text-yellow">
            Scores may be behind the game.
          </div>
        )}
        {loading && (
          <p role="status" className="text-[13px] text-text-dim">
            Loading games…
          </p>
        )}
        {!loading && error && (
          <div className="rounded-md border border-border-soft px-5 py-10 text-center">
            <p className="text-[14px] font-medium">We could not load these games</p>
            <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] text-text-dim">
              Please check back shortly.
            </p>
          </div>
        )}
        {!loading && !error && events.length === 0 && (
          <div
            data-testid="schedule-empty"
            className="rounded-md border border-border-soft px-5 py-10 text-center"
          >
            <p className="text-[14px] font-medium">
              No {mark.label} games for {period.label}
            </p>
            {periods.length > 1 && (
              <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] text-text-dim">
                Use the arrows to see other dates.
              </p>
            )}
          </div>
        )}
        {!loading && !error && searchable && events.length > 0 && (
          <div className="mb-4">
            <div className="flex flex-col gap-2 md:flex-row md:items-center">
              <input
                type="search"
                data-testid="team-filter"
                aria-label={`Find a team in these ${mark.label} games`}
                placeholder="Find a team"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                }}
                className="h-11 w-full rounded-md border border-border-soft bg-panel-solid px-3 text-[14px] text-text placeholder:text-text-mute focus:border-accent focus:outline-none md:h-9 md:max-w-xs md:text-[13px]"
              />
              {canRank && (
                <button
                  type="button"
                  data-testid="ranked-filter"
                  aria-pressed={ranked}
                  onClick={() => {
                    setRankedOnly((was) => !was);
                  }}
                  className={`h-11 shrink-0 self-start rounded-full px-4 text-[13px] font-medium transition-colors cursor-pointer md:h-9 ${
                    ranked ? "bg-accent text-white" : "bg-chip text-text-dim hover:text-text"
                  }`}
                >
                  Ranked teams
                </button>
              )}
              {canPick && (
                <label className="self-start">
                  <span className="sr-only">Conference</span>
                  <select
                    data-testid="conference-filter"
                    value={conference}
                    onChange={(e) => {
                      setPicked(e.target.value);
                    }}
                    className="h-11 max-w-full rounded-md border border-border-soft bg-panel-solid px-3 text-[13px] text-text focus:border-accent focus:outline-none md:h-9"
                  >
                    <option value="">All conferences</option>
                    {playing.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {(query.trim() !== "" || ranked || conference !== "") && (
              <p
                role="status"
                data-testid="team-filter-count"
                className="mt-1.5 text-[12px] text-text-dim"
              >
                {shown.length === 0
                  ? "No team in these games matches that."
                  : `${String(shown.length)} of ${String(events.length)} games`}
              </p>
            )}
          </div>
        )}
        {[...groups.entries()].map(([day, dayEvents]) => (
          <section key={day} className="mb-6">
            <h2 className="mb-2 text-[16px] font-semibold">{day}</h2>
            <div className="flex flex-col gap-2.5">
              {dayEvents.map((event) => (
                <ScheduleGameRow
                  key={event.providerEventId}
                  event={event}
                  league={info.leagueId}
                  focused={event.providerEventId === focus}
                  selectedSide={
                    selection?.eventId === event.providerEventId ? selection.side : null
                  }
                  onPick={
                    tradable
                      ? (side) => {
                          setSelection({ eventId: event.providerEventId, side });
                          setSheetOpen(true);
                        }
                      : undefined
                  }
                  onOpenMarket={
                    tradable
                      ? () => {
                          // As on the NFL page: the game opened is the game in the ticket.
                          if (selection?.eventId !== event.providerEventId)
                            setSelection({ eventId: event.providerEventId, side: 0 });
                          setDetailId(event.providerEventId);
                        }
                      : undefined
                  }
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      {hasMarkets && !inSheet && (
        <div
          data-testid="schedule-ticket"
          className="w-full shrink-0 lg:sticky lg:top-4 lg:w-[320px]"
        >
          <ComboEntryButton className="mb-3" />
          {ticket}
        </div>
      )}
      {hasMarkets && inSheet && (
        <TradeSheet open={sheetOpen && selected !== null} onOpenChange={setSheetOpen}>
          {ticket}
        </TradeSheet>
      )}
    </div>
  );
}

/**
 * A league that has a schedule and no market yet: its games by day, week,
 * matchday or round, with each card marked "Market pending". Between
 * seasons it shows when the league is back instead, and says plainly
 * whether that date is confirmed. Nothing on this page can be traded.
 */
export function SchedulePage({
  leagueId,
  mark,
  onBack,
  backLabel = "Back to home",
  selector,
  footer,
  initialFocus,
  onViewPositions,
  onBrowseHistory,
  onAgent,
  onCompare,
  link,
}: {
  /** A deep link onto a game's ticket (a Close from a positions list). */
  link?: TicketLink | undefined;
  /** "View position" from the ticket's executed card. */
  onViewPositions?: (() => void) | undefined;
  /** "Past markets" on a game's market page: the browser for this league. */
  onBrowseHistory?: ((league: string) => void) | undefined;
  /** Hand a game to the Sports Agent (the market page's Agent tab). */
  onAgent?: ((message: string) => void) | undefined;
  /** D-183 — open the comparison page on a game of this league. */
  onCompare?: ((query: string, league: string) => void) | undefined;
  leagueId: string;
  mark: ScheduleMark;
  onBack: () => void;
  backLabel?: string;
  /** A game to open on, in view with its details (the home page's
   *  Featured Matchup). */
  initialFocus?: string | undefined;
  /** A control above the schedule, e.g. men's or women's. */
  selector?: ReactNode;
  /** Shown under the header on phones: the sport chips. */
  footer?: ReactNode;
}) {
  const { info, loading, error } = useLeagueInfo(leagueId);
  // The clock is read once per league so the steps do not shift under a tap.
  const [now] = useState(() => Date.now());
  const periods = useMemo(() => (info ? buildPeriods(info, now) : []), [info, now]);
  const [chosen, setChosen] = useState<string | null>(null);
  const opening = info ? defaultPeriod(periods, info, now) : null;
  // A deep-linked game opens on its own day, until a step is chosen.
  const linked =
    chosen === null && link?.startsAt !== undefined ? periodAt(periods, link.startsAt) : null;
  const period = periods.find((p) => p.key === chosen) ?? linked ?? opening;
  const schedule = info !== null && showsSchedule(info.seasonStatus) && period !== null;
  const [view, setView] = useState<"games" | "standings">("games");
  const games = view === "games";
  // A game picked from a team's list in the standings.
  const [focus, setFocus] = useState<string | null>(initialFocus ?? null);
  // Between seasons: the season just played, where its games are stored.
  const past = useMemo(
    () => (info && !error && !showsSchedule(info.seasonStatus) ? pastPeriods(info, now) : []),
    [info, error, now],
  );
  const [showPast, setShowPast] = useState(false);
  const pastPeriod = showPast ? (past.find((p) => p.key === chosen) ?? past.at(-1) ?? null) : null;
  const pastTitle = "Last season's results";
  // True while a game in view has an open market: the page widens for the
  // ticket and stops saying the league is schedule only.
  const [markets, setMarkets] = useState(false);

  return (
    <div
      data-testid="schedule-page"
      className={`mx-auto w-full px-3 py-4 md:px-6 md:py-6 ${markets && games && schedule ? "max-w-6xl" : "max-w-3xl"}`}
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-4">
        <div className="flex min-w-0 items-start gap-2 md:gap-3">
          <button type="button" onClick={onBack} aria-label={backLabel} className={BACK_CLASS}>
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2 text-[22px] font-bold tracking-tight md:text-[28px]">
              <LeagueLogo league={mark} className="h-7 w-7 md:h-8 md:w-8" />
              {mark.label}
              {info && <StatusChip status={info.seasonStatus} />}
            </h1>
            <p data-testid="league-market-line" className="mt-1 text-[13px] text-text-dim">
              {markets && games && schedule
                ? "Games showing a price have an open market. The others are schedule only."
                : "Schedule only. Markets are not open for this league yet."}
            </p>
            {info?.lastUpdated && (
              <Freshness
                source={{ dataAsOf: Date.parse(info.lastUpdated), delayed: false }}
                className="mt-1"
              />
            )}
          </div>
        </div>
        {games && !schedule && info && pastPeriod && (
          <PeriodSelector
            periods={past}
            active={pastPeriod}
            unit={info.sportId === "soccer" ? "matchday" : "day"}
            onSelect={(p) => {
              setChosen(p.key);
            }}
          />
        )}
        {games && schedule && (
          <PeriodSelector
            periods={periods}
            active={period}
            unit={unitFor(info)}
            onSelect={(p) => {
              setChosen(p.key);
              setFocus(null);
            }}
            home={opening}
            homeLabel={opening ? homeLabel(unitFor(info), opening, now) : undefined}
          />
        )}
      </div>
      {footer}
      {selector && <div className="mt-4">{selector}</div>}
      {info && !error && (
        <div className="mt-4">
          <div
            role="group"
            aria-label="Games or standings"
            className="inline-flex rounded-full bg-chip p-1"
          >
            {(["games", "standings"] as const).map((v) => (
              <button
                key={v}
                type="button"
                data-view={v}
                aria-pressed={view === v}
                onClick={() => {
                  setView(v);
                }}
                className={`min-h-11 rounded-full px-5 text-[13px] font-medium transition-colors cursor-pointer md:min-h-9 ${
                  view === v ? "bg-accent text-white" : "text-text-dim hover:text-text"
                }`}
              >
                {v === "games" ? "Games" : "Standings"}
              </button>
            ))}
          </div>
        </div>
      )}
      {!games && info && (
        <StandingsPanel
          leagueId={info.leagueId}
          sportId={info.sportId}
          label={mark.label}
          // Only in season, and only for a game on a step the page has.
          gameOpens={(startsAt) => schedule && periodAt(periods, startsAt) !== null}
          onOpenGame={(providerEventId, startsAt) => {
            const target = periodAt(periods, startsAt);
            if (!target) return;
            setChosen(target.key);
            setFocus(providerEventId);
            setView("games");
          }}
        />
      )}
      {loading && (
        <p role="status" className="mt-6 text-[13px] text-text-dim">
          Loading schedule…
        </p>
      )}
      {games && !loading && schedule && (
        <Games
          info={info}
          mark={mark}
          periods={periods}
          period={period}
          focus={focus}
          onMarkets={setMarkets}
          onViewPositions={onViewPositions}
          onBrowseHistory={onBrowseHistory}
          onAgent={onAgent}
          onCompare={onCompare}
          link={link}
        />
      )}
      {games && !loading && !schedule && (
        <QuietState
          mark={mark}
          info={error ? null : info}
          action={
            past.length > 0 && (
              <button
                type="button"
                data-testid="past-results-toggle"
                aria-expanded={showPast}
                onClick={() => {
                  setShowPast((on) => !on);
                  setChosen(null);
                }}
                className="inline-flex min-h-11 items-center rounded-full bg-chip px-5 text-[13px] font-medium text-text transition-colors hover:bg-accent/20 cursor-pointer"
              >
                {showPast ? "Hide results" : "See last season's results"}
              </button>
            )
          }
        />
      )}
      {games && !loading && !schedule && info && pastPeriod && (
        <section data-testid="past-results" aria-label={pastTitle}>
          <h2 className="mt-6 text-[13px] font-medium text-text-dim">{pastTitle}</h2>
          <Games info={info} mark={mark} periods={past} period={pastPeriod} />
        </section>
      )}
    </div>
  );
}

/**
 * The league registry as the server sends it (`GET /api/sports/leagues`,
 * server/src/lib/schedule/leagues-read.ts). Types only, plus the plain
 * words for each season state.
 */
export type SeasonStatus =
  | "ACTIVE"
  | "PRESEASON"
  | "POSTSEASON"
  | "OFFSEASON"
  | "SEASON_BREAK"
  | "SCHEDULE_PENDING"
  | "DATA_UNAVAILABLE";

export interface CalendarEntry {
  label: string;
  detail?: string;
  value?: string;
  startsAt: number;
  endsAt: number;
}

export interface CalendarSection {
  label: string;
  phase: "preseason" | "regular" | "postseason" | "offseason" | null;
  value?: string;
  startsAt: number;
  endsAt: number;
  entries: CalendarEntry[];
}

/** All times are ms epoch UTC. */
export type SeasonCalendar =
  | { kind: "days"; days: number[] }
  | { kind: "sections"; sections: CalendarSection[] }
  | { kind: "none" };

export interface LeagueInfo {
  leagueId: string;
  sportId: string;
  group: string | null;
  displayName: string;
  navigationType: "week" | "date" | "round";
  marketsEnabled: boolean;
  seasonStatus: SeasonStatus;
  currentSeason: string | null;
  seasonStartDate: string | null;
  seasonEndDate: string | null;
  nextGameAt: string | null;
  nextSeason: string | null;
  nextSeasonStartDate: string | null;
  dateConfirmed: boolean;
  dateSource: string | null;
  lastUpdated: string | null;
  /** Only on a single-league read. */
  calendar?: SeasonCalendar;
  /** The first and last start among the stored games, ISO UTC. */
  gamesFrom?: string;
  gamesTo?: string;
}

/** A short label for a league's state, for lists and headers. */
export function statusLabel(status: SeasonStatus): string {
  switch (status) {
    case "ACTIVE":
      return "In season";
    case "PRESEASON":
      return "Preseason";
    case "POSTSEASON":
      return "Postseason";
    case "SEASON_BREAK":
      return "Season break";
    case "OFFSEASON":
      return "Offseason";
    case "SCHEDULE_PENDING":
      return "Schedule pending";
    case "DATA_UNAVAILABLE":
      return "Schedule unavailable";
  }
}

/** States whose page is the schedule itself. */
export function showsSchedule(status: SeasonStatus): boolean {
  return (
    status === "ACTIVE" ||
    status === "PRESEASON" ||
    status === "POSTSEASON" ||
    status === "SEASON_BREAK"
  );
}

/**
 * The opening line of the offseason state: the date when one is known,
 * and whether it is confirmed. A date read from the schedule feed alone is
 * shown as expected, never as confirmed.
 */
export function openingLine(
  info: Pick<LeagueInfo, "nextSeasonStartDate" | "dateConfirmed">,
  locale?: string,
): string {
  if (!info.nextSeasonStartDate) return "Opening date not announced yet.";
  const date = new Date(info.nextSeasonStartDate).toLocaleDateString(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  return info.dateConfirmed ? `Opens ${date}.` : `Expected to open ${date}. Date not confirmed.`;
}

/** What a game's state reads as on the card. */
export function gameStateLabel(status: string): string | null {
  switch (status) {
    case "in_progress":
      return "Live";
    case "final":
      return "Final";
    case "postponed":
      return "Postponed";
    case "cancelled":
      return "Cancelled";
    default:
      return null;
  }
}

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
  /** Between seasons: the days of the season just played that have a
   *  finished game stored, ms epoch. */
  pastGameDays?: number[];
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
/**
 * A finished game's label in plain words, from the feed's short words for
 * how it ended: "Final/OT" is "Final, overtime", "Final/2OT" "Final, 2
 * overtimes", "Final/SO" "Final, shootout", "Final/10" "Final, 10
 * innings", "AET" "Final, extra time", anything with "pen" "Final,
 * penalties". Anything else, or nothing, is plain "Final".
 */
export function finalLabel(detail: string | undefined): string {
  const ending = endingWords(detail);
  return ending === null ? "Final" : `Final, ${ending}`;
}

/**
 * How a game ended past regular time, in plain words ("overtime", "2
 * overtimes", "shootout", "10 innings", "extra time", "penalties"), from
 * the feed's short words; null for anything else.
 */
export function endingWords(detail: string | undefined): string | null {
  const d = (detail ?? "").trim();
  const ot = /^final\s*\/\s*(\d*)\s*ot$/i.exec(d);
  if (ot) {
    const n = Number(ot[1] || "1");
    return n > 1 ? `${String(n)} overtimes` : "overtime";
  }
  if (/^final\s*\/\s*so$/i.test(d)) return "shootout";
  const innings = /^final\s*\/\s*(\d{2})$/i.exec(d);
  if (innings) return `${innings[1]} innings`;
  if (/pen/i.test(d)) return "penalties";
  if (/^(aet|final\s*\/\s*aet)$/i.test(d)) return "extra time";
  return null;
}

/**
 * Where a live game stands, with the feed's short codes in plain words:
 * "HT" is "Half time", baseball's "Top 7th", "Bot 7th", "Mid 7th" and
 * "End 7th" are "Top of the 7th", "Bottom of the 7th", "Middle of the
 * 7th" and "End of the 7th". Everything else ("End of 2nd", "5:12 - 3rd",
 * "69'") already reads plainly and is kept as the feed says it.
 */
export function liveWords(detail: string): string {
  const d = detail.trim();
  if (/^ht$/i.test(d)) return "Half time";
  const inning = /^(top|bot|mid|end)\s+(\d+(?:st|nd|rd|th))$/i.exec(d);
  if (inning) {
    const part = inning[1].toLowerCase();
    const word =
      part === "top" ? "Top" : part === "bot" ? "Bottom" : part === "mid" ? "Middle" : "End";
    return `${word} of the ${inning[2]}`;
  }
  return d;
}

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

/**
 * What a card says about a game whose schedule changed: "Time changed.
 * Was Sat, Dec 19, 10:00 AM." or "Back on." for a postponed game that is
 * to be played at its first time after all.
 */
export function scheduleChangeLine(
  change: { kind: "rescheduled" | "resumed"; previousStartsAt?: number },
  locale?: string,
  timeZone?: string,
): string {
  if (change.previousStartsAt === undefined) return "Back on.";
  const was = new Date(change.previousStartsAt * 1000).toLocaleString(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
  return `Time changed. Was ${was}.`;
}

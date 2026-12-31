import type { ComponentType } from "react";
import {
  BasketballIcon,
  BaseballIcon,
  FootballIcon,
  HockeyIcon,
  SoccerIcon,
} from "@/components/shell/sport-icons.tsx";

/**
 * The sports Mantua lists. One catalog feeds the header's league bar, the
 * sport chips, the board and the per-sport market pages, so a sport added
 * here shows up everywhere with the same label and mark.
 *
 * NFL is the only covered league (owner decision, 2026-09-20). The others
 * are listed and selectable, and open their schedule — never a live
 * market. Promoting one is flipping its `coverage` to `launch`, plus the
 * server's covered-league lists.
 */
export type SportId = "nfl" | "nba" | "wnba" | "mlb" | "nhl" | "soccer" | "ncaaf" | "ncaab";

export interface Sport {
  id: SportId;
  /** Nav label and page title. */
  label: string;
  /** One-line description of what trades on this sport's markets. */
  blurb: string;
  /** The real league logo (ESPN CDN, the same host the team logos come
   *  from), when one exists; otherwise the sport's glyph (`icon`) is the
   *  mark. `icon` is also the fallback if the image fails to load. */
  logo?: string;
  /** Variant for the dark theme, for marks that are mostly black and would
   *  otherwise disappear against it. Omitted when `logo` reads on both
   *  surfaces. */
  logoDark?: string;
  icon: ComponentType<{ className?: string }>;
  /** `launch` leagues are the covered set — their slates are ingested and
   *  their markets open. `soon` sports are listed and selectable, and
   *  open their schedule (features/markets/schedule): no market yet. */
  coverage: "launch" | "soon";
}

const LEAGUE_LOGOS = "https://a.espncdn.com/i/teamlogos/leagues/500";
/** Marks kept in the app (client/public/assets/leagues): the owner's
 *  college balls and the soccer ball drawn for Soccer. */
const OWN_LOGOS = "/assets/leagues";

export const SPORTS: Sport[] = [
  {
    id: "nfl",
    label: "NFL",
    blurb: "NFL games, each with a moneyline market once it opens.",
    logo: `${LEAGUE_LOGOS}/nfl.png`,
    icon: FootballIcon,
    coverage: "launch",
  },
  {
    id: "nba",
    label: "NBA",
    blurb: "Schedule.",
    logo: `${LEAGUE_LOGOS}/nba.png`,
    icon: BasketballIcon,
    coverage: "soon",
  },
  {
    id: "wnba",
    label: "WNBA",
    blurb: "Schedule.",
    logo: `${LEAGUE_LOGOS}/wnba.png`,
    icon: BasketballIcon,
    coverage: "soon",
  },
  {
    id: "mlb",
    label: "MLB",
    blurb: "Schedule.",
    logo: `${LEAGUE_LOGOS}/mlb.png`,
    icon: BaseballIcon,
    coverage: "soon",
  },
  {
    id: "nhl",
    label: "NHL",
    blurb: "Schedule.",
    logo: `${LEAGUE_LOGOS}/nhl.png`,
    icon: HockeyIcon,
    coverage: "soon",
  },
  // Soccer is one entry for the whole sport: its page lists the leagues
  // (`SOCCER_LEAGUES`) and each league opens from there.
  {
    id: "soccer",
    label: "Soccer",
    blurb: "Schedule.",
    logo: `${OWN_LOGOS}/soccer.svg`,
    icon: SoccerIcon,
    coverage: "soon",
  },
  // College: the owner supplied a football and a basketball as the marks.
  {
    id: "ncaaf",
    label: "NCAAF",
    blurb: "Schedule.",
    logo: `${OWN_LOGOS}/ncaaf.png`,
    icon: FootballIcon,
    coverage: "soon",
  },
  {
    id: "ncaab",
    label: "NCAAB",
    blurb: "Schedule.",
    logo: `${OWN_LOGOS}/ncaab.png`,
    icon: BasketballIcon,
    coverage: "soon",
  },
];

/** A soccer competition listed on the Soccer page. `id` is its league id
 *  in the server's registry. None is covered yet. */
export interface SoccerLeague {
  id: string;
  label: string;
  /** Where it is played, shown under the name. */
  region: string;
  logo: string;
  /** The variant for the dark theme: several of these marks are dark. */
  logoDark: string;
}

const SOCCER_LOGOS = "https://a.espncdn.com/i/leaguelogos/soccer";
const soccerLogo = (id: number, dark = false): string =>
  `${SOCCER_LOGOS}/${dark ? "500-dark" : "500"}/${String(id)}.png`;

export const SOCCER_LEAGUES: SoccerLeague[] = [
  {
    id: "mls",
    label: "MLS",
    region: "United States and Canada",
    logo: soccerLogo(19),
    logoDark: soccerLogo(19, true),
  },
  {
    id: "epl",
    label: "Premier League",
    region: "England",
    logo: soccerLogo(23),
    logoDark: soccerLogo(23, true),
  },
  {
    id: "laliga",
    label: "La Liga",
    region: "Spain",
    logo: soccerLogo(15),
    logoDark: soccerLogo(15, true),
  },
  {
    id: "bundesliga",
    label: "Bundesliga",
    region: "Germany",
    logo: soccerLogo(10),
    logoDark: soccerLogo(10, true),
  },
  {
    id: "seriea",
    label: "Serie A",
    region: "Italy",
    logo: soccerLogo(12),
    logoDark: soccerLogo(12, true),
  },
  {
    id: "ligue1",
    label: "Ligue 1",
    region: "France",
    logo: soccerLogo(9),
    logoDark: soccerLogo(9, true),
  },
  {
    id: "ligamx",
    label: "Liga MX",
    region: "Mexico",
    logo: soccerLogo(22),
    logoDark: soccerLogo(22, true),
  },
  {
    id: "ucl",
    label: "Champions League",
    region: "Europe",
    logo: soccerLogo(2),
    logoDark: soccerLogo(2, true),
  },
  {
    id: "uel",
    label: "Europa League",
    region: "Europe",
    logo: soccerLogo(2310),
    logoDark: soccerLogo(2310, true),
  },
];

export function getSport(id: SportId): Sport {
  // The union keeps the fallback unreachable; prefer it to throwing so a
  // stale persisted route can't blank the app.
  return SPORTS.find((s) => s.id === id) ?? SPORTS[0];
}

export function isSportId(value: unknown): value is SportId {
  return typeof value === "string" && SPORTS.some((s) => s.id === value);
}

const COLLEGE_BASKETBALL_NAMES: Record<string, string> = {
  ncaam: "NCAA Men's Basketball",
  ncaaw: "NCAA Women's Basketball",
};

/** A league's name for a list that mixes leagues (Discover, Past markets):
 *  a sport's label, a soccer competition's name, or the id as a last resort. */
export function leagueLabel(id: string): string {
  if (isSportId(id)) return getSport(id).label;
  const soccer = SOCCER_LEAGUES.find((l) => l.id === id);
  if (soccer) return soccer.label;
  return COLLEGE_BASKETBALL_NAMES[id] ?? id.toUpperCase();
}

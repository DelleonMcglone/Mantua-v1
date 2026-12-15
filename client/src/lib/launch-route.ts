/**
 * Task 071 (Phase 15, MX-004 / MX-007) — where a launch lands.
 *
 * The app keeps its route in memory, so a notification tap, a home-screen
 * shortcut, or a shared link needs a way in from the URL. This is the
 * whole vocabulary: `?open=<surface>` plus a few qualifiers. Anything
 * unknown is ignored (the app opens where it would have anyway), and the
 * query is stripped from the address bar once read so a refresh does not
 * replay it. Pure; App.tsx maps the target onto its Route.
 */
/**
 * Every league with markets (D-183): the NFL and the schedule registry's
 * leagues (server/src/lib/schedule/registry.ts). Kept here as a plain list
 * because `sports.ts` carries icon components and this module runs under
 * node:test; App.tsx maps a league onto its page.
 */
export const LAUNCH_LEAGUES = [
  "nfl",
  "nba",
  "wnba",
  "mlb",
  "nhl",
  "ncaaf",
  "ncaam",
  "ncaaw",
  "mls",
  "epl",
  "laliga",
  "bundesliga",
  "seriea",
  "ligue1",
  "ligamx",
  "ucl",
  "uel",
] as const;
export type LaunchLeague = (typeof LAUNCH_LEAGUES)[number];
const isLaunchLeague = (v: string | null): v is LaunchLeague =>
  v !== null && (LAUNCH_LEAGUES as readonly string[]).includes(v);

export type LaunchTarget =
  | {
      kind: "market";
      league: LaunchLeague;
      eventId?: string;
      /** 0 home, 1 away, 2 a soccer game's Draw. */
      side?: 0 | 1 | 2;
      /** The game's start, unix seconds: a schedule league opens on its day. */
      startsAt?: number;
    }
  | { kind: "profile" }
  | { kind: "agent" }
  | { kind: "discover" }
  /** The market aggregator, optionally with a search to run. */
  | { kind: "compare"; query?: string }
  | { kind: "home" };

const LAUNCH_KEYS = ["open", "league", "event", "side", "starts", "source", "q"] as const;

export function parseLaunchParams(search: string): LaunchTarget | null {
  const params = new URLSearchParams(search);
  const open = params.get("open");
  switch (open) {
    case "market": {
      const league = params.get("league");
      if (!isLaunchLeague(league)) return null;
      const eventId = params.get("event")?.trim();
      const side = params.get("side");
      const starts = params.get("starts") ?? "";
      return {
        kind: "market",
        league,
        ...(eventId && /^[\w:-]{1,64}$/.test(eventId) ? { eventId } : {}),
        ...(side === "0" || side === "1" || side === "2"
          ? { side: Number(side) as 0 | 1 | 2 }
          : {}),
        ...(/^\d{9,11}$/.test(starts) ? { startsAt: Number(starts) } : {}),
      };
    }
    case "compare": {
      const query = params.get("q")?.trim().slice(0, 80);
      return { kind: "compare", ...(query ? { query } : {}) };
    }
    case "profile":
    case "agent":
    case "discover":
    case "home":
      return { kind: open };
    default:
      return null;
  }
}

/** The same URL with every launch key removed (for `history.replaceState`). */
export function stripLaunchParams(href: string): string {
  const url = new URL(href);
  for (const key of LAUNCH_KEYS) url.searchParams.delete(key);
  return url.pathname + (url.search ? url.search : "") + url.hash;
}

/** True when the page was opened from the installed app (manifest start_url). */
export function launchedFromInstalledApp(search: string): boolean {
  return new URLSearchParams(search).get("source") === "pwa";
}

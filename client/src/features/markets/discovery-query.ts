/**
 * T-019 — natural-language discovery and the page title for a filter set.
 * Split from discovery.ts (the filter/sort engine) so each stays small;
 * both produce and consume the same `DiscoverFilters`. Pure.
 */
import type { DiscoverFilters, DiscoverSort, DiscoverStatus, DiscoverWindow } from "./discovery.ts";

/**
 * D-183 — every league a user can name, by the words they would type,
 * most specific first ("women's college basketball" before "college
 * basketball", "wnba" before "nba"). The value is the league's id, the
 * one Discover rows carry.
 */
const LEAGUE_NAMES: readonly (readonly [RegExp, string])[] = [
  [/\bnfl\b/, "nfl"],
  [/\bwnba\b/, "wnba"],
  [/\bnba\b/, "nba"],
  [/\bmlb\b/, "mlb"],
  [/\bnhl\b/, "nhl"],
  [/\b(ncaaf|college football)\b/, "ncaaf"],
  [/\b(ncaaw|women'?s college basketball)\b/, "ncaaw"],
  [/\b(ncaam|ncaab|college basketball)\b/, "ncaam"],
  [/\bmls\b/, "mls"],
  [/\b(epl|premier league)\b/, "epl"],
  [/\bla ?liga\b/, "laliga"],
  [/\bbundesliga\b/, "bundesliga"],
  [/\bserie a\b/, "seriea"],
  [/\bligue ?1\b/, "ligue1"],
  [/\bliga ?mx\b/, "ligamx"],
  [/\b(ucl|champions league)\b/, "ucl"],
  [/\b(uel|europa league)\b/, "uel"],
];

/** Page-title names for the leagues that are not written in capitals. */
const LEAGUE_TITLE: Readonly<Record<string, string>> = {
  ncaaf: "College football",
  ncaam: "Men's college basketball",
  ncaaw: "Women's college basketball",
  epl: "Premier League",
  laliga: "La Liga",
  bundesliga: "Bundesliga",
  seriea: "Serie A",
  ligue1: "Ligue 1",
  ligamx: "Liga MX",
  ucl: "Champions League",
  uel: "Europa League",
};

/**
 * @param text what the user typed
 * @returns the id of the first league it names, or null
 */
export function leagueNamed(text: string): string | null {
  const t = text.toLowerCase();
  for (const [re, id] of LEAGUE_NAMES) if (re.test(t)) return id;
  return null;
}

/**
 * Natural-language discovery → filters. Recognises league names, "today" /
 * "this week" / "right now" / "live", "most liquid" / "popular", and a
 * team name after "find"/"show". Returns null when the text carries no
 * discovery cue at all (the caller keeps its other intents).
 */
export function parseDiscoverQuery(text: string): DiscoverFilters | null {
  const t = text.toLowerCase();
  const f: DiscoverFilters = {};
  const league = leagueNamed(t);
  if (league) f.league = league;
  if (/\b(most|top)\s+liquid|\bliquidity\b|\bdeepest\b/.test(t)) f.sort = "liquidity";
  else if (/\bpopular\b|\bbusiest\b|\btrending\b/.test(t)) f.sort = "popularity";
  if (/\bright now\b|\blive\b|\bin[- ]play\b/.test(t)) {
    f.startsWithin = "now";
    if (/\blive\b|\bin[- ]play\b/.test(t)) f.status = "live";
  } else if (/\btoday'?s?\b|\btonight\b/.test(t)) f.startsWithin = "today";
  else if (/\bthis week\b|\bweek'?s?\b/.test(t)) f.startsWithin = "week";
  if (/\bwhat can i trade\b|\btradeable\b|\bopen markets?\b/.test(t)) f.status = f.status ?? "open";
  const team =
    /\b(?:find|show(?: me)?)\s+(?:the\s+)?([a-z][a-z .'-]*?)\s+(?:markets?|games?|odds)\b/.exec(t);
  if (team) {
    const candidate = team[1].trim();
    // A team name never contains a league, a time window, or a sort cue.
    const cueWord = /\b(today'?s?|tonight|week'?s?|live|liquid|popular|most|top|open)\b/;
    if (candidate.length > 0 && !cueWord.test(candidate) && leagueNamed(candidate) === null) {
      f.team = candidate;
    }
  }
  const cue = /\bmarkets?\b|\bwhat can i trade\b|\btrade right now\b|\bgames?\b/.test(t);
  return cue || Object.keys(f).length > 0 ? f : null;
}

const WINDOW_LABEL: Record<DiscoverWindow, string> = {
  now: "tradeable now",
  today: "today",
  week: "this week",
  all: "",
};
const STATUS_LABEL: Record<DiscoverStatus, string> = {
  open: "Open now",
  live: "Live",
  upcoming: "Upcoming",
  final: "Finished",
  all: "",
};
const SORT_LABEL: Record<DiscoverSort, string> = {
  liquidity: "most liquid",
  popularity: "most popular",
  start: "by start time",
  relevance: "",
};

/** Page title for a filter set: "NFL · today", "All markets". */
export function describeDiscoverFilters(f: DiscoverFilters): string {
  const parts: string[] = [];
  if (f.status && STATUS_LABEL[f.status]) parts.push(STATUS_LABEL[f.status]);
  if (f.league) parts.push(LEAGUE_TITLE[f.league] ?? f.league.toUpperCase());
  if (f.team) parts.push(f.team);
  if (f.game) parts.push(f.game);
  if (f.startsWithin && WINDOW_LABEL[f.startsWithin]) parts.push(WINDOW_LABEL[f.startsWithin]);
  if (f.sort && SORT_LABEL[f.sort]) parts.push(SORT_LABEL[f.sort]);
  return parts.length > 0 ? parts.join(" · ") : "All markets";
}

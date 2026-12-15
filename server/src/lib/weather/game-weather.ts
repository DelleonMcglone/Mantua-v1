/**
 * Weather in the analysis (owner, 2026-11-29) — what the forecast says for
 * the hours a game is played, in words the brief and the analyst can use.
 *
 * Context, never an input to the probability: the number Mantua shows is
 * the market consensus (D-178), and a public forecast is already in that
 * price. Whether weather adds anything beyond the price is a question for
 * the benchmark, not for this module. The labels below are fixed
 * thresholds on the forecast, not a model.
 */

import { fetchHourly, fetchHourlyUrl, type HourlyPeriod } from "./nws.ts";
import { isScheduleLeagueId, registryLeague } from "../schedule/registry.ts";
import { isUsVenue, usPlace } from "./places.ts";
import { homeStadium, type Roof } from "./stadiums.ts";

/** A game's forecast window: kickoff to three and a half hours later. */
export const GAME_HOURS = 3.5;
/** The hourly forecast reaches about six and a half days ahead. */
export const HORIZON_HOURS = 156;
export const STRONG_WIND_MPH = 20;
export const WINDY_MPH = 15;
export const WET_PCT = 50;
export const VERY_COLD_F = 20;
export const HOT_F = 90;
export const WEATHER_SOURCE = "US National Weather Service";
export const WEATHER_USER_AGENT = "mantua.ai (https://www.mantua.ai)";

export interface WeatherForecast {
  /** At kickoff. */
  temperatureF: number;
  /** The strongest sustained wind forecast during the game. */
  windMph: number;
  windDirection: string | null;
  /** The highest chance of precipitation during the game; null when not forecast. */
  precipitationPct: number | null;
  /** The service's own words for the kickoff hour. */
  summary: string;
}

export interface GameWeather {
  status: "forecast" | "indoors" | "not_available";
  roof: Roof | null;
  venue: string | null;
  /** One sentence, ready to show. */
  text: string;
  forecast: WeatherForecast | null;
  /** Fixed-threshold labels (strong wind, rain likely, very cold…); empty when none apply. */
  flags: string[];
  /** True when a flag applies: conditions worth a line in the analysis. */
  material: boolean;
  source: string | null;
  note: string;
}

export interface WeatherGame {
  league: string | null;
  homeTeamKey: string | null;
  startsAt: Date;
  status: string;
  venueName?: string | null;
  venueIndoor?: boolean | null;
  neutralSite?: boolean | null;
  /** Schedule leagues (migration 0076): the venue's address as the feed gives it. */
  venueCity?: string | null;
  venueState?: string | null;
  venueCountry?: string | null;
}

/** How long a game's forecast window runs, by sport, hours. */
const SPORT_HOURS: Readonly<Record<string, number>> = {
  soccer: 2,
  baseball: 3.5,
  football: 3.5,
};

/** Sports played in arenas: weather is never a factor. */
const ARENA_SPORTS: ReadonlySet<string> = new Set(["basketball", "hockey"]);

export interface WeatherDeps {
  hourlyUrl: (lat: number, lon: number) => Promise<string>;
  hourly: (url: string) => Promise<HourlyPeriod[]>;
}

const NOTE =
  "Context only. The probability shown already reflects public forecasts through the market price; do not put a number on the weather's effect.";

/**
 * @param periods hourly forecast periods
 * @param kickoffMs the game's start
 * @param fromMs where the window opens: kickoff, or now once the game is under way
 *   (the service's hourly forecast starts at the current hour)
 * @returns the forecast over the game's remaining hours, or null when no period covers its start
 */
export function gameForecast(
  periods: readonly HourlyPeriod[],
  kickoffMs: number,
  fromMs: number = kickoffMs,
  hours: number = GAME_HOURS,
): WeatherForecast | null {
  const endMs = kickoffMs + hours * 3_600_000;
  const during = periods
    .filter((p) => p.endMs > fromMs && p.startMs < endMs)
    .sort((a, b) => a.startMs - b.startMs);
  if (during.length === 0) return null;
  const first = during[0];
  if (first.startMs > fromMs) return null;
  const windiest = during.reduce((a, b) => (b.windMph > a.windMph ? b : a));
  const chances = during.map((p) => p.precipitationPct).filter((v): v is number => v !== null);
  return {
    temperatureF: first.temperatureF,
    windMph: windiest.windMph,
    windDirection: windiest.windDirection,
    precipitationPct: chances.length === 0 ? null : Math.max(...chances),
    summary: first.summary,
  };
}

/**
 * @param f the forecast over the game's hours
 * @returns the fixed-threshold labels that apply
 */
export function weatherFlags(f: WeatherForecast): string[] {
  const flags: string[] = [];
  if (f.windMph >= STRONG_WIND_MPH) flags.push(`strong wind (${String(STRONG_WIND_MPH)}+ mph)`);
  else if (f.windMph >= WINDY_MPH) flags.push(`windy (${String(WINDY_MPH)}+ mph)`);
  if (f.precipitationPct !== null && f.precipitationPct >= WET_PCT)
    flags.push(/snow|sleet|ice|flurr|wintry/i.test(f.summary) ? "snow likely" : "rain likely");
  if (f.temperatureF <= VERY_COLD_F) flags.push(`very cold (${String(VERY_COLD_F)}°F or below)`);
  else if (f.temperatureF >= HOT_F) flags.push(`hot (${String(HOT_F)}°F or above)`);
  return flags;
}

function forecastText(f: WeatherForecast, flags: readonly string[], underWay: boolean): string {
  const wind =
    f.windMph === 0
      ? "calm"
      : `wind up to ${String(f.windMph)} mph${f.windDirection ? ` from the ${f.windDirection}` : ""}`;
  const wet =
    f.precipitationPct === null ? "" : `, ${String(f.precipitationPct)}% chance of precipitation`;
  const words = f.summary === "" ? "" : `${f.summary}, `;
  const call = flags.length === 0 ? "Nothing unusual" : `Worth noting: ${flags.join(", ")}`;
  const when = underWay ? "now" : "at kickoff";
  return `${words}${String(f.temperatureF)}°F ${when}, ${wind}${wet}. ${call}.`;
}

const none = (text: string, roof: Roof | null, venue: string | null): GameWeather => ({
  status: "not_available",
  roof,
  venue,
  text,
  forecast: null,
  flags: [],
  material: false,
  source: null,
  note: NOTE,
});

const indoors = (text: string, roof: Roof | null, venue: string | null): GameWeather => ({
  status: "indoors",
  roof,
  venue,
  text,
  forecast: null,
  flags: [],
  material: false,
  source: null,
  note: NOTE,
});

/** The season a kickoff belongs to: January and February games close the year before. */
const seasonOf = (d: Date): number =>
  d.getUTCMonth() < 2 ? d.getUTCFullYear() - 1 : d.getUTCFullYear();

/**
 * The weather for one game: indoors, a forecast, or the plain reason there
 * is none. Never throws: a failed read is "not available".
 * @param game the game's teams, kickoff, status and venue
 * @param now the time of the read
 * @param deps the forecast reads
 * @returns the weather block, or null for a game that is over, off, or in no league read here
 */
export async function gameWeather(
  game: WeatherGame,
  now: Date,
  deps: WeatherDeps,
): Promise<GameWeather | null> {
  if (game.status !== "scheduled" && game.status !== "in_progress") return null;
  if (isScheduleLeagueId(game.league)) return scheduleGameWeather(game, now, deps);
  if (game.league !== "nfl") return null;
  const venue = game.venueName ?? null;
  if (game.neutralSite === true) {
    return game.venueIndoor === true
      ? indoors(
          `Neutral site${venue ? ` (${venue})` : ""}, indoors: weather is not a factor.`,
          null,
          venue,
        )
      : none(
          `Neutral site${venue ? ` (${venue})` : ""}: Mantua's forecast source covers home stadiums in the United States only.`,
          null,
          venue,
        );
  }
  const stadium = homeStadium(game.homeTeamKey, seasonOf(game.startsAt));
  if (!stadium) return none("No stadium on file for the home team.", null, venue);
  if (stadium.roof === "fixed")
    return indoors("Indoors (fixed roof): weather is not a factor.", "fixed", venue);
  const kickoffMs = game.startsAt.getTime();
  const underWay = now.getTime() > kickoffMs;
  const hoursOut = (kickoffMs - now.getTime()) / 3_600_000;
  if (hoursOut > HORIZON_HOURS)
    return none(
      "No forecast yet: the hourly forecast opens about six days before kickoff.",
      stadium.roof,
      venue,
    );
  let forecast: WeatherForecast | null;
  try {
    const url = await deps.hourlyUrl(stadium.place.lat, stadium.place.lon);
    forecast = gameForecast(await deps.hourly(url), kickoffMs, Math.max(kickoffMs, now.getTime()));
  } catch {
    return none(
      "The weather service did not answer; no forecast for this read.",
      stadium.roof,
      venue,
    );
  }
  if (!forecast)
    return none(
      underWay
        ? "The forecast no longer covers this game's remaining time."
        : "The forecast does not cover this kickoff.",
      stadium.roof,
      venue,
    );
  const flags = weatherFlags(forecast);
  const lead =
    stadium.roof === "retractable"
      ? "Retractable roof, the home team decides on game day. Outside: "
      : "Outdoors. ";
  return {
    status: "forecast",
    roof: stadium.roof,
    venue,
    text: `${lead}${forecastText(forecast, flags, underWay)}`,
    forecast,
    flags,
    // A roof that can close takes the weather out of the game.
    material: flags.length > 0 && stadium.roof === "outdoor",
    source: WEATHER_SOURCE,
    note: NOTE,
  };
}

/**
 * A schedule league's game (D-183, owner 2026-12-15): arenas are indoors;
 * a venue the feed marks indoors is indoors; otherwise a US venue's city is
 * found in the Census Gazetteer and its forecast read like the NFL's. The
 * forecast source covers the United States only, so a game elsewhere says
 * so. The feed gives no roof type beyond its indoor flag, so an open-air
 * venue is described as the feed lists it, never as a known roof.
 */
async function scheduleGameWeather(
  game: WeatherGame,
  now: Date,
  deps: WeatherDeps,
): Promise<GameWeather> {
  const sport = registryLeague(game.league ?? "")?.sportId ?? "";
  const venue = game.venueName ?? null;
  const at = venue ? ` (${venue})` : "";
  if (ARENA_SPORTS.has(sport) || game.venueIndoor === true) {
    return indoors(`Indoors${at}: weather is not a factor.`, null, venue);
  }
  const city = game.venueCity ?? null;
  if (!city) return none("No venue city on file for this game.", null, venue);
  const where = `${city}${game.venueState ? `, ${game.venueState}` : ""}`;
  if (!isUsVenue({ state: game.venueState ?? null, country: game.venueCountry ?? null })) {
    return none(
      `Played in ${where}${game.venueCountry ? `, ${game.venueCountry}` : ""}: Mantua's forecast source covers games in the United States only.`,
      null,
      venue,
    );
  }
  const point = usPlace(city, game.venueState);
  if (!point) return none(`No location on file for ${where}.`, null, venue);
  const kickoffMs = game.startsAt.getTime();
  const underWay = now.getTime() > kickoffMs;
  if ((kickoffMs - now.getTime()) / 3_600_000 > HORIZON_HOURS) {
    return none(
      "No forecast yet: the hourly forecast opens about six days before the game.",
      null,
      venue,
    );
  }
  let forecast: WeatherForecast | null;
  try {
    const url = await deps.hourlyUrl(point.lat, point.lon);
    forecast = gameForecast(
      await deps.hourly(url),
      kickoffMs,
      Math.max(kickoffMs, now.getTime()),
      SPORT_HOURS[sport] ?? GAME_HOURS,
    );
  } catch {
    return none("The weather service did not answer; no forecast for this read.", null, venue);
  }
  if (!forecast) {
    return none(
      underWay
        ? "The forecast no longer covers this game's remaining time."
        : "The forecast does not cover this start.",
      null,
      venue,
    );
  }
  const flags = weatherFlags(forecast);
  const text = forecastText(forecast, flags, underWay).replace(" at kickoff,", " at the start,");
  return {
    status: "forecast",
    roof: null,
    venue,
    text: `${venue ?? "The venue"} in ${where} is not listed as indoors. ${text}`,
    forecast,
    flags,
    material: flags.length > 0,
    source: WEATHER_SOURCE,
    note: NOTE,
  };
}

const URL_TTL_MS = 24 * 3_600_000;
const FORECAST_TTL_MS = 30 * 60_000;

/**
 * The production reads, cached in the process: a stadium's grid for a day,
 * its forecast for thirty minutes. Concurrent reads share one request.
 * @returns the reads `gameWeather` takes
 */
export function productionWeatherDeps(fetchImpl: typeof fetch = fetch): WeatherDeps {
  const urls = new Map<string, { at: number; value: Promise<string> }>();
  const forecasts = new Map<string, { at: number; value: Promise<HourlyPeriod[]> }>();
  const cached = <T>(
    store: Map<string, { at: number; value: Promise<T> }>,
    key: string,
    ttl: number,
    read: () => Promise<T>,
  ): Promise<T> => {
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = read();
    store.set(key, { at: Date.now(), value });
    value.catch(() => store.delete(key));
    return value;
  };
  return {
    hourlyUrl: (lat, lon) =>
      cached(urls, `${String(lat)},${String(lon)}`, URL_TTL_MS, () =>
        fetchHourlyUrl(lat, lon, WEATHER_USER_AGENT, fetchImpl),
      ),
    hourly: (url) =>
      cached(forecasts, url, FORECAST_TTL_MS, () =>
        fetchHourly(url, WEATHER_USER_AGENT, fetchImpl),
      ),
  };
}

/** One cache for the process. */
const production = productionWeatherDeps();

/**
 * @param game the game to read the weather for
 * @param now the time of the read
 * @returns the weather block from the live service
 */
export const readProductionWeather = (game: WeatherGame, now: Date): Promise<GameWeather | null> =>
  gameWeather(game, now, production);

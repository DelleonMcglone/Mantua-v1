/**
 * The weather at an NFL team's home stadium on a day, for the home chat.
 * It rests on Mantua's own list of names and stadiums and the National
 * Weather Service alone: no schedule is read, so the day is the reader's,
 * and nothing says whether a game is played there.
 */

import { nflTeamsNamed } from "../sports/nfl-team-words.ts";
import {
  gameForecast,
  HORIZON_HOURS,
  productionWeatherDeps,
  WEATHER_SOURCE,
  type WeatherDeps,
  weatherFlags,
} from "../weather/game-weather.ts";
import { homeStadium } from "../weather/stadiums.ts";

/** The hours games are played in: noon to eight in the evening at the stadium. */
const FROM_HOUR = 12;
const HOURS = 8;
const HOUR_MS = 3_600_000;

export interface StadiumWeather {
  status: "forecast" | "indoors" | "not_available";
  team: string;
  venue: string | null;
  date: string;
  text: string;
  source: string | null;
}

/** By hours from US Eastern. Arizona keeps standard time all year, so it is named. */
const ZONES: Readonly<Record<number, string>> = {
  0: "America/New_York",
  [-1]: "America/Chicago",
  [-2]: "America/Denver",
  [-3]: "America/Los_Angeles",
};
const zoneOf = (team: string, tz: number): string | undefined =>
  team === "ARI" ? "America/Phoenix" : ZONES[tz];
const hourIn = (zone: string, ms: number): number =>
  Number(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(
      ms,
    ),
  );
/** @returns noon on that day in a US time zone, unix ms */
function noonAt(date: string, zone: string): number {
  const guess = Date.parse(`${date}T17:00:00Z`);
  return guess + (FROM_HOUR - hourIn(zone, guess)) * HOUR_MS;
}
/** "8 pm" */
const clockWord = (hour: number): string =>
  `${String(hour % 12 === 0 ? 12 : hour % 12)} ${hour < 12 ? "am" : "pm"}`;

const production = productionWeatherDeps();

/** @param date YYYY-MM-DD, the day at the stadium */
export async function stadiumWeather(
  team: string,
  date: string,
  now: number,
  deps: WeatherDeps = production,
): Promise<StadiumWeather> {
  const say = (status: StadiumWeather["status"], text: string): StadiumWeather => ({
    status,
    team,
    venue: null,
    date,
    text,
    source: status === "forecast" ? WEATHER_SOURCE : null,
  });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)))
    return say("not_available", "The date is not one Mantua can read.");
  const teams = nflTeamsNamed(team);
  if (teams.length !== 1)
    return say(
      "not_available",
      teams.length === 0
        ? "Mantua has no NFL stadium on file for that name."
        : "That name fits more than one NFL team.",
    );
  const day = new Date(date);
  const season = day.getUTCMonth() < 2 ? day.getUTCFullYear() - 1 : day.getUTCFullYear();
  const stadium = homeStadium(teams[0], season);
  if (!stadium) return say("not_available", "Mantua has no stadium on file for that team.");
  if (stadium.roof === "fixed")
    return say("indoors", "The home stadium has a fixed roof, so weather is not a factor.");
  const zone = zoneOf(teams[0], stadium.place.tz);
  if (zone === undefined) return say("not_available", "Mantua has no local time for that stadium.");
  const start = noonAt(date, zone);
  if (now >= start + HOURS * HOUR_MS) return say("not_available", "That day is over.");
  if (start - now > HORIZON_HOURS * HOUR_MS)
    return say("not_available", "No forecast yet: it opens about six days ahead.");
  let forecast: ReturnType<typeof gameForecast>;
  let until = start + HOURS * HOUR_MS;
  try {
    const url = await deps.hourlyUrl(stadium.place.lat, stadium.place.lon);
    const periods = await deps.hourly(url);
    // Near the end of the forecast the last hours may not be in it.
    until = Math.min(until, Math.max(...periods.map((p) => p.endMs)));
    forecast = gameForecast(periods, start, Math.max(start, now), HOURS);
  } catch {
    return say("not_available", "The weather service did not answer.");
  }
  if (!forecast) return say("not_available", "The forecast does not cover those hours.");
  const flags = weatherFlags(forecast);
  const wind =
    forecast.windMph === 0
      ? "calm"
      : `wind up to ${String(forecast.windMph)} mph${forecast.windDirection ? ` from the ${forecast.windDirection}` : ""}`;
  const wet =
    forecast.precipitationPct === null
      ? ""
      : `, ${String(forecast.precipitationPct)}% chance of precipitation at most`;
  const when = now > start ? "Now" : "At noon local time";
  return say(
    "forecast",
    `${stadium.roof === "retractable" ? "The roof can close, and the home team decides. Outside: " : ""}${when}: ${forecast.summary ? `${forecast.summary}, ` : ""}${String(forecast.temperatureF)}°F. Until ${clockWord(hourIn(zone, until))}: ${wind}${wet}. ${flags.length === 0 ? "Nothing unusual" : `Worth noting: ${flags.join(", ")}`}.`,
  );
}

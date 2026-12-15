/**
 * Game weather outside the NFL (D-183, owner 2026-12-15): the venue's
 * city from the schedule feed, its point from the Census Gazetteer, the
 * US National Weather Service forecast. US games only; arenas are indoors.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { gameWeather, type WeatherDeps, type WeatherGame } from "./game-weather.ts";
import type { HourlyPeriod } from "./nws.ts";
import { isUsVenue, stateCode, usPlace } from "./places.ts";
import { parseVenuePlace } from "../schedule/espn-schedule.ts";

const KICK = Date.parse("2027-03-28T20:00:00Z");
const HOUR = 3_600_000;
const NOW = new Date(KICK - 24 * HOUR);

const hour = (i: number, over: Partial<HourlyPeriod> = {}): HourlyPeriod => ({
  startMs: KICK + i * HOUR,
  endMs: KICK + (i + 1) * HOUR,
  temperatureF: 72,
  windMph: 6,
  windDirection: "SW",
  precipitationPct: 5,
  summary: "Sunny",
  ...over,
});

const deps = (periods: HourlyPeriod[], calls: string[] = []): WeatherDeps => ({
  hourlyUrl: (lat, lon) => {
    calls.push(`point ${String(lat)},${String(lon)}`);
    return Promise.resolve("https://api.weather.gov/gridpoints/PSR/1,2/forecast/hourly");
  },
  hourly: () => Promise.resolve(periods),
});

const mlb = (over: Partial<WeatherGame> = {}): WeatherGame => ({
  league: "mlb",
  homeTeamKey: null,
  startsAt: new Date(KICK),
  status: "scheduled",
  venueName: "Goodyear Ballpark",
  venueIndoor: false,
  venueCity: "Goodyear",
  venueState: "Arizona",
  venueCountry: null,
  ...over,
});

async function read(g: WeatherGame, d: WeatherDeps, now: Date = NOW) {
  const w = await gameWeather(g, now, d);
  if (!w) throw new Error("expected a weather block");
  return w;
}

test("places: state names and codes, US venues, Census points", () => {
  assert.equal(stateCode("Arizona"), "AZ");
  assert.equal(stateCode("al"), "AL");
  assert.equal(stateCode("England"), null);
  assert.equal(isUsVenue({ state: "TX", country: "USA" }), true);
  assert.equal(isUsVenue({ state: "Arizona", country: null }), true);
  assert.equal(isUsVenue({ state: null, country: "England" }), false);
  assert.equal(isUsVenue({ state: "British Columbia", country: "Canada" }), false);
  assert.deepEqual(usPlace("Goodyear", "Arizona"), { lat: 33.25, lon: -112.37 });
  assert.deepEqual(usPlace("Montgomery", "AL"), { lat: 32.35, lon: -86.27 });
  // "Saint" and "St." are the same place; a New York borough is New York.
  assert.deepEqual(usPlace("Saint Louis", "Missouri"), usPlace("St. Louis", "MO"));
  assert.ok(usPlace("St. Louis", "MO"));
  assert.deepEqual(usPlace("Bronx", "NY"), usPlace("New York", "NY"));
  assert.equal(usPlace("Nowhere Special", "AZ"), null);
  assert.equal(usPlace("London", null), null);
});

test("the feed's venue address is parsed and trimmed", () => {
  assert.deepEqual(
    parseVenuePlace({
      venue: {
        fullName: "Cramton Bowl",
        address: { city: " Montgomery ", state: "AL", country: "USA" },
      },
    }),
    { city: "Montgomery", state: "AL", country: "USA" },
  );
  assert.deepEqual(parseVenuePlace({ venue: { address: { city: "Hull", country: "England" } } }), {
    city: "Hull",
    state: null,
    country: "England",
  });
  assert.equal(parseVenuePlace({ venue: { address: {} } }), undefined);
  assert.equal(parseVenuePlace({}), undefined);
});

test("an outdoor US game reads its city's forecast", async () => {
  const calls: string[] = [];
  const w = await read(mlb(), deps([hour(0), hour(1), hour(2), hour(3)], calls));
  assert.equal(w.status, "forecast");
  assert.deepEqual(calls, ["point 33.25,-112.37"]);
  assert.equal(w.roof, null, "the feed gives no roof type");
  assert.equal(w.material, false);
  assert.equal(w.source, "US National Weather Service");
  assert.equal(
    w.text,
    "Goodyear Ballpark in Goodyear, Arizona is not listed as indoors. Sunny, 72°F at the start, wind up to 6 mph from the SW, 5% chance of precipitation. Nothing unusual.",
  );
});

test("flags make it material, and a soccer game's window is two hours", async () => {
  const windy = [hour(0), hour(1, { windMph: 24 })];
  const w = await read(mlb(), deps(windy));
  assert.deepEqual(w.flags, ["strong wind (20+ mph)"]);
  assert.equal(w.material, true);
  const mls = mlb({
    league: "mls",
    venueName: "Q2 Stadium",
    venueCity: "Austin",
    venueState: "TX",
    venueCountry: "USA",
  });
  const late = [hour(0), hour(1), hour(2, { windMph: 30 })];
  assert.deepEqual((await read(mls, deps(late))).flags, [], "the third hour is past a soccer game");
});

test("arenas and venues the feed marks indoors are indoors", async () => {
  const nba = await read(
    mlb({ league: "nba", venueName: "TD Garden", venueIndoor: null }),
    deps([]),
  );
  assert.equal(nba.status, "indoors");
  assert.equal(nba.text, "Indoors (TD Garden): weather is not a factor.");
  const dome = await read(
    mlb({ league: "ncaaf", venueIndoor: true, venueName: "Ford Center At The Star" }),
    deps([]),
  );
  assert.equal(dome.status, "indoors");
});

test("no forecast outside the US, without a city, or for a city not on file", async () => {
  const epl = await read(
    mlb({
      league: "epl",
      venueName: "The MKM Stadium",
      venueIndoor: null,
      venueCity: "Hull",
      venueState: null,
      venueCountry: "England",
    }),
    deps([hour(0)]),
  );
  assert.equal(epl.status, "not_available");
  assert.equal(
    epl.text,
    "Played in Hull, England: Mantua's forecast source covers games in the United States only.",
  );
  const noCity = await read(mlb({ venueCity: null }), deps([hour(0)]));
  assert.equal(noCity.text, "No venue city on file for this game.");
  const unknown = await read(mlb({ venueCity: "Nowhere Special" }), deps([hour(0)]));
  assert.equal(unknown.text, "No location on file for Nowhere Special, Arizona.");
});

test("too far ahead, a failed read, and a finished game", async () => {
  const far = await read(mlb(), deps([hour(0)]), new Date(KICK - 8 * 24 * HOUR));
  assert.match(far.text, /six days before the game/);
  const failed = await read(mlb(), {
    hourlyUrl: () => Promise.reject(new Error("503")),
    hourly: () => Promise.resolve([]),
  });
  assert.equal(failed.status, "not_available");
  assert.equal(await gameWeather(mlb({ status: "final" }), NOW, deps([hour(0)])), null);
});

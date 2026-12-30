/** The stadium forecast of the home chat: no schedule, no network, made-up periods. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { WeatherDeps } from "../weather/game-weather.ts";
import { stadiumWeather } from "./stadium-weather.ts";

const NOW = Date.parse("2026-12-29T15:00:00Z");
const HOUR = 3_600_000;
const asked: [number, number][] = [];
const deps = (windMph = 24): WeatherDeps => ({
  hourlyUrl: (lat, lon) => {
    asked.push([lat, lon]);
    return Promise.resolve("https://api.weather.gov/gridpoints/x");
  },
  hourly: () =>
    Promise.resolve(
      Array.from({ length: 150 }, (_, i) => ({
        startMs: NOW + i * HOUR,
        endMs: NOW + (i + 1) * HOUR,
        temperatureF: i,
        windMph,
        windDirection: "NW",
        precipitationPct: 70,
        summary: "Light Snow",
      })),
    ),
});

void test("noon at the stadium, in its own time zone", async () => {
  // 2 January: noon in Chicago is 18:00 UTC, in Seattle 20:00 UTC; the made-up temperature is the hour.
  const chi = await stadiumWeather("Bears", "2027-01-02", NOW, deps());
  assert.equal(chi.status, "forecast");
  assert.equal(chi.source, "US National Weather Service");
  assert.match(chi.text, /99°F.*wind up to 24 mph from the NW, 70% chance/);
  assert.match(chi.text, /strong wind.*snow likely/);
  assert.match((await stadiumWeather("Seahawks", "2027-01-02", NOW, deps())).text, /101°F/);
  assert.equal(asked.length, 2);
});

void test("a roof, a day out of reach, a name that is not one: said plainly, and nothing is fetched", async () => {
  const before = asked.length;
  const cases: [string, string, string, RegExp][] = [
    ["Lions", "2027-01-02", "indoors", /fixed roof/],
    ["Bears", "2027-01-20", "not_available", /about six days ahead/],
    ["Bears", "2026-12-20", "not_available", /over/],
    ["Lakers", "2027-01-02", "not_available", /no NFL stadium/],
    ["New York", "2027-01-02", "not_available", /more than one/],
    ["Bears", "2027-13-45", "not_available", /date/],
  ];
  for (const [team, date, status, text] of cases) {
    const w = await stadiumWeather(team, date, NOW, deps());
    assert.equal(w.status, status, team + date);
    assert.match(w.text, text);
    assert.equal(w.source, null);
  }
  assert.equal(asked.length, before);
});

void test("the service does not answer: not available, never a guess", async () => {
  const down = { ...deps(), hourlyUrl: () => Promise.reject(new Error("503")) };
  const w = await stadiumWeather("Bears", "2027-01-02", NOW, down);
  assert.equal(w.status, "not_available");
});

void test("Arizona keeps standard time, and the hours covered are the hours said", async () => {
  // 13 September: noon in Phoenix is 19:00 UTC, though Denver's is 18:00.
  const from = Date.parse("2026-09-13T00:00:00Z");
  const periods = (hours: number): WeatherDeps => ({
    ...deps(),
    hourly: () =>
      Promise.resolve(
        Array.from({ length: hours }, (_, i) => ({
          startMs: from + i * HOUR,
          endMs: from + (i + 1) * HOUR,
          temperatureF: i,
          windMph: 5,
          windDirection: "W",
          precipitationPct: 0,
          summary: "Sunny",
        })),
      ),
  });
  const at = (team: string, hours = 48) =>
    stadiumWeather(team, "2026-09-13", from, periods(hours)).then((w) => w.text);
  assert.match(await at("Cardinals"), /19°F\. Until 8 pm/);
  assert.match(await at("Broncos"), /18°F\. Until 8 pm/);
  assert.match(await at("Broncos", 24), /Until 6 pm/);
});

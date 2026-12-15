import { test } from "node:test";
import assert from "node:assert/strict";
import {
  gameForecast,
  gameWeather,
  productionWeatherDeps,
  weatherFlags,
  type WeatherDeps,
  type WeatherGame,
} from "./game-weather.ts";
import { fetchHourlyUrl, hourlyUrl, parseHourly, windMph, type HourlyPeriod } from "./nws.ts";
import { homeStadium } from "./stadiums.ts";

const KICK = Date.parse("2026-12-06T18:00:00Z");
const HOUR = 3_600_000;

const hour = (i: number, over: Partial<HourlyPeriod> = {}): HourlyPeriod => ({
  startMs: KICK + i * HOUR,
  endMs: KICK + (i + 1) * HOUR,
  temperatureF: 40,
  windMph: 5,
  windDirection: "NW",
  precipitationPct: 10,
  summary: "Partly Cloudy",
  ...over,
});

const game = (over: Partial<WeatherGame> = {}): WeatherGame => ({
  league: "nfl",
  homeTeamKey: "nfl:BUF",
  startsAt: new Date(KICK),
  status: "scheduled",
  ...over,
});

const deps = (periods: HourlyPeriod[], calls: string[] = []): WeatherDeps => ({
  hourlyUrl: (lat, lon) => {
    calls.push(`point ${String(lat)},${String(lon)}`);
    return Promise.resolve("https://api.weather.gov/gridpoints/BUF/1,2/forecast/hourly");
  },
  hourly: (url) => {
    calls.push(url);
    return Promise.resolve(periods);
  },
});

const NOW = new Date(KICK - 24 * HOUR);

/** The weather block for a game that must have one. */
async function read(g: WeatherGame, now: Date, d: WeatherDeps) {
  const w = await gameWeather(g, now, d);
  if (!w) throw new Error("expected a weather block");
  return w;
}

test("the stadium table: roofs and unknown teams", () => {
  assert.equal(homeStadium("nfl:BUF", 2026)?.roof, "outdoor");
  assert.equal(homeStadium("nfl:DAL", 2026)?.roof, "retractable");
  assert.equal(homeStadium("nfl:MIN", 2026)?.roof, "fixed");
  assert.equal(homeStadium("LA", 2026)?.roof, "fixed");
  assert.equal(homeStadium("nba:LAL", 2026), null);
  assert.equal(homeStadium(null, 2026), null);
});

test("wind strings: the top of a range, calm, kilometres", () => {
  assert.equal(windMph("10 mph"), 10);
  assert.equal(windMph("10 to 20 mph"), 20);
  assert.equal(windMph("Calm"), 0);
  assert.equal(windMph("32 km/h"), 20);
  assert.equal(windMph(undefined), 0);
});

test("parsing the service's hourly payload", () => {
  const periods = parseHourly({
    properties: {
      periods: [
        {
          startTime: "2026-12-06T13:00:00-05:00",
          endTime: "2026-12-06T14:00:00-05:00",
          temperature: 28,
          temperatureUnit: "F",
          probabilityOfPrecipitation: { unitCode: "wmoUnit:percent", value: 70 },
          windSpeed: "15 to 25 mph",
          windDirection: "W",
          shortForecast: "Snow Showers",
        },
        { startTime: "nonsense", temperature: 1 },
      ],
    },
  });
  assert.equal(periods.length, 1);
  assert.deepEqual(periods[0], {
    startMs: KICK,
    endMs: KICK + HOUR,
    temperatureF: 28,
    windMph: 25,
    windDirection: "W",
    precipitationPct: 70,
    summary: "Snow Showers",
  });
  assert.deepEqual(parseHourly({}), []);
});

test("only the service's own grid URL is followed", () => {
  const ok = "https://api.weather.gov/gridpoints/BUF/1,2/forecast/hourly";
  assert.equal(hourlyUrl({ properties: { forecastHourly: ok } }), ok);
  assert.equal(hourlyUrl({ properties: { forecastHourly: "https://elsewhere.example/x" } }), null);
  assert.equal(hourlyUrl({}), null);
});

test("the point read names the client and trims the coordinates", async () => {
  const seen: { url: string; agent: string }[] = [];
  const fake = ((url: string, init?: RequestInit) => {
    seen.push({ url, agent: (init?.headers as Record<string, string>)["User-Agent"] ?? "" });
    return Promise.resolve(
      new Response(
        JSON.stringify({
          properties: {
            forecastHourly: "https://api.weather.gov/gridpoints/BUF/1,2/forecast/hourly",
          },
        }),
      ),
    );
  }) as typeof fetch;
  await fetchHourlyUrl(42.774, -78.787, "test-client", fake);
  assert.deepEqual(seen, [
    { url: "https://api.weather.gov/points/42.7740,-78.7870", agent: "test-client" },
  ]);
});

test("the game window: kickoff temperature, the strongest wind, the highest chance", () => {
  const f = gameForecast(
    [
      hour(-1, { windMph: 40 }),
      hour(0, { temperatureF: 31 }),
      hour(1, { windMph: 22, windDirection: "W" }),
      hour(2, { precipitationPct: 65 }),
      hour(3),
      hour(4, { windMph: 50 }),
    ],
    KICK,
  );
  assert.deepEqual(f, {
    temperatureF: 31,
    windMph: 22,
    windDirection: "W",
    precipitationPct: 65,
    summary: "Partly Cloudy",
  });
  assert.equal(gameForecast([hour(2)], KICK), null, "no period covers kickoff");
  assert.equal(gameForecast([], KICK), null);
});

test("the labels are fixed thresholds", () => {
  const base = {
    temperatureF: 50,
    windMph: 5,
    windDirection: null,
    precipitationPct: 0,
    summary: "",
  };
  assert.deepEqual(weatherFlags(base), []);
  assert.deepEqual(weatherFlags({ ...base, windMph: 15 }), ["windy (15+ mph)"]);
  assert.deepEqual(weatherFlags({ ...base, windMph: 20 }), ["strong wind (20+ mph)"]);
  assert.deepEqual(weatherFlags({ ...base, precipitationPct: 50, summary: "Rain" }), [
    "rain likely",
  ]);
  assert.deepEqual(
    weatherFlags({ ...base, precipitationPct: 80, summary: "Snow Showers", temperatureF: 18 }),
    ["snow likely", "very cold (20°F or below)"],
  );
  assert.deepEqual(weatherFlags({ ...base, temperatureF: 92 }), ["hot (90°F or above)"]);
});

test("an outdoor game: the forecast in one sentence, material when a label applies", async () => {
  const calm = await read(game(), NOW, deps([hour(0), hour(1), hour(2), hour(3)]));
  assert.equal(calm.status, "forecast");
  assert.equal(calm.material, false);
  assert.equal(
    calm.text,
    "Outdoors. Partly Cloudy, 40°F at kickoff, wind up to 5 mph from the NW, 10% chance of precipitation. Nothing unusual.",
  );
  const rough = await read(
    game(),
    NOW,
    deps([hour(0, { windMph: 24, precipitationPct: 70, summary: "Snow" }), hour(1)]),
  );
  assert.equal(rough.material, true);
  assert.deepEqual(rough.flags, ["strong wind (20+ mph)", "snow likely"]);
  assert.match(rough.text, /Worth noting: strong wind \(20\+ mph\), snow likely\.$/);
  assert.equal(rough.source, "US National Weather Service");
});

test("a fixed roof needs no read; a retractable one shows the forecast but is not material", async () => {
  const calls: string[] = [];
  const dome = await read(game({ homeTeamKey: "nfl:DET" }), NOW, deps([], calls));
  assert.equal(dome.status, "indoors");
  assert.equal(dome.text, "Indoors (fixed roof): weather is not a factor.");
  assert.deepEqual(calls, []);
  const roof = await read(
    game({ homeTeamKey: "nfl:DAL" }),
    NOW,
    deps([hour(0, { windMph: 30 }), hour(1)]),
  );
  assert.equal(roof.status, "forecast");
  assert.equal(roof.material, false);
  assert.match(roof.text, /^Retractable roof, the home team decides on game day\. Outside: /);
});

test("no forecast, said plainly: neutral site, too early, the service down, kickoff not covered", async () => {
  const neutral = await read(
    game({ neutralSite: true, venueName: "Tottenham Hotspur Stadium" }),
    NOW,
    deps([hour(0)]),
  );
  assert.equal(neutral.status, "not_available");
  assert.match(neutral.text, /^Neutral site \(Tottenham Hotspur Stadium\)/);
  const neutralIndoor = await read(game({ neutralSite: true, venueIndoor: true }), NOW, deps([]));
  assert.equal(neutralIndoor.status, "indoors");
  const early = await read(game(), new Date(KICK - 200 * HOUR), deps([hour(0)]));
  assert.match(early.text, /opens about six days before kickoff/);
  const down = await read(game(), NOW, {
    hourlyUrl: () => Promise.reject(new Error("503")),
    hourly: () => Promise.resolve([]),
  });
  assert.equal(down.status, "not_available");
  assert.match(down.text, /did not answer/);
  const gap = await read(game(), NOW, deps([hour(5)]));
  assert.equal(gap.text, "The forecast does not cover this kickoff.");
});

test("a game under way reads the hours that are left, from now", async () => {
  const now = new Date(KICK + 1.5 * HOUR);
  // The service's hourly forecast starts at the current hour: nothing covers kickoff.
  const periods = [
    hour(1, { temperatureF: 30, windMph: 22 }),
    hour(2),
    hour(3),
    hour(4, { windMph: 60 }),
  ];
  const live = await read(game({ status: "in_progress" }), now, deps(periods));
  assert.equal(live.status, "forecast");
  assert.equal(live.forecast?.windMph, 22, "hours after the game are not read");
  assert.match(live.text, /30°F now, /);
  const over = await read(
    game({ status: "in_progress" }),
    new Date(KICK + 5 * HOUR),
    deps(periods),
  );
  assert.equal(over.text, "The forecast no longer covers this game's remaining time.");
  assert.deepEqual(
    gameForecast(periods, KICK),
    null,
    "before kickoff the window still opens at kickoff",
  );
});

test("nothing for a finished game or a league no reader covers", async () => {
  assert.equal(await gameWeather(game({ status: "final" }), NOW, deps([hour(0)])), null);
  // Every schedule league is read now (schedule-weather.test.ts); an unknown one is not.
  assert.equal(await gameWeather(game({ league: "cricket" }), NOW, deps([hour(0)])), null);
});

test("the production reads are cached and shared", async () => {
  let points = 0;
  let forecasts = 0;
  const fake = ((url: string) => {
    if (url.includes("/points/")) {
      points += 1;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            properties: {
              forecastHourly: "https://api.weather.gov/gridpoints/BUF/1,2/forecast/hourly",
            },
          }),
        ),
      );
    }
    forecasts += 1;
    return Promise.resolve(new Response(JSON.stringify({ properties: { periods: [] } })));
  }) as typeof fetch;
  const d = productionWeatherDeps(fake);
  const [a, b] = await Promise.all([d.hourlyUrl(42.774, -78.787), d.hourlyUrl(42.774, -78.787)]);
  assert.equal(a, b);
  await d.hourly(a);
  await d.hourly(a);
  assert.equal(points, 1);
  assert.equal(forecasts, 1);
});

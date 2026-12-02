import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { distanceKm, homePlace } from "./geo.ts";
import { restTravelFeatures, type SituationInput } from "./rest-travel.ts";

const base: SituationInput = {
  season: 2024,
  home: "NYJ",
  away: "SF",
  neutral: false,
  homeRest: 7,
  awayRest: 7,
  kickoffHourEt: 13,
};

void describe("geo (Task 004 WS2)", () => {
  void it("relocations follow the season", () => {
    assert.equal(homePlace("LV", 2019)?.lat, 37.752);
    assert.equal(homePlace("LV", 2020)?.lat, 36.091);
    assert.equal(homePlace("LA", 2015)?.tz, -1);
    assert.equal(homePlace("LA", 2016)?.tz, -3);
    assert.equal(homePlace("XYZ", 2024), null);
  });
  void it("haversine distance: London–Paris ≈ 343 km; MetLife to Levi's Stadium ≈ 4,099 km", () => {
    const london = { lat: 51.5, lon: -0.12, tz: 0 };
    const paris = { lat: 48.86, lon: 2.35, tz: 0 };
    assert.ok(Math.abs(distanceKm(london, paris) - 343) < 3);
    const nyj = homePlace("NYJ", 2024);
    const sf = homePlace("SF", 2024);
    const nyg = homePlace("NYG", 2024);
    assert.ok(nyj && sf && nyg);
    const d = distanceKm(nyj, sf);
    assert.ok(Math.abs(d - 4099) < 5, String(d));
    assert.equal(distanceKm(nyj, nyg), 0);
  });
});

void describe("restTravelFeatures", () => {
  void it("equal rest, West Coast visitor in a 1 pm ET game", () => {
    const f = restTravelFeatures(base);
    assert.equal(f.restDiff, 0);
    assert.equal(f.byeDiff, 0);
    assert.equal(f.shortDiff, 0);
    assert.ok(Math.abs(f.awayKm1000 - 4.099) < 0.005);
    assert.equal(f.tzShift, 3);
    assert.equal(f.earlyWest, 1);
  });
  void it("home off a bye, visitor on a Thursday short week: diffs clamp to [−7, 7] and scale by 7", () => {
    const f = restTravelFeatures({ ...base, homeRest: 14, awayRest: 4 });
    assert.equal(f.restDiff, 1); // (14 − 4) = 10, clamped to 7, / 7
    assert.equal(f.byeDiff, 1);
    assert.equal(f.shortDiff, -1);
  });
  void it("Monday-to-Sunday turnaround is a 6-day rest, not short", () => {
    const f = restTravelFeatures({ ...base, homeRest: 6, awayRest: 7 });
    assert.ok(Math.abs(f.restDiff - -1 / 7) < 1e-12);
    assert.equal(f.shortDiff, 0);
  });
  void it("a late game is not early for the West Coast team; an East visitor out West is never 'early west'", () => {
    assert.equal(restTravelFeatures({ ...base, kickoffHourEt: 16 }).earlyWest, 0);
    assert.equal(restTravelFeatures({ ...base, home: "SF", away: "NYJ" }).earlyWest, 0);
  });
  void it("neutral site: travel and time-zone terms are 0 (documented rule); rest still counts", () => {
    const f = restTravelFeatures({ ...base, neutral: true, homeRest: 14 });
    assert.equal(f.awayKm1000, 0);
    assert.equal(f.tzShift, 0);
    assert.equal(f.earlyWest, 0);
    assert.equal(f.restDiff, 1);
  });
  void it("missing rest or unknown team → zeros, never a guess", () => {
    const f = restTravelFeatures({ ...base, homeRest: null, away: "XYZ" });
    assert.deepEqual(f, {
      restDiff: 0,
      byeDiff: 0,
      shortDiff: 0,
      awayKm1000: 0,
      tzShift: 0,
      earlyWest: 0,
    });
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { teamKeyFromAbbreviation, teamKeyFromName, TEAM_NAME_KEYS } from "./team-map.ts";

void describe("teamKeyFromName (Task 001)", () => {
  void it("maps every current franchise name to a Mantua team key", () => {
    assert.equal(teamKeyFromName("Kansas City Chiefs"), "nfl:KC");
    assert.equal(teamKeyFromName("Jacksonville Jaguars"), "nfl:JAC");
    assert.equal(teamKeyFromName("Los Angeles Rams"), "nfl:LA");
    assert.equal(teamKeyFromName("Los Angeles Chargers"), "nfl:LAC");
    assert.equal(teamKeyFromName("Las Vegas Raiders"), "nfl:LV");
    assert.equal(teamKeyFromName("Washington Commanders"), "nfl:WAS");
    assert.equal(new Set(Object.values(TEAM_NAME_KEYS)).size, 32);
  });
  void it("relocations and renames land on the same franchise", () => {
    assert.equal(teamKeyFromName("Oakland Raiders"), "nfl:LV");
    assert.equal(teamKeyFromName("San Diego Chargers"), "nfl:LAC");
    assert.equal(teamKeyFromName("St. Louis Rams"), "nfl:LA");
    assert.equal(teamKeyFromName("St Louis Rams"), "nfl:LA");
    assert.equal(teamKeyFromName("Washington Football Team"), "nfl:WAS");
    assert.equal(teamKeyFromName("Washington Redskins"), "nfl:WAS");
  });
  void it("is case- and whitespace-insensitive, and null for an unknown name", () => {
    assert.equal(teamKeyFromName("  kansas city chiefs "), "nfl:KC");
    assert.equal(teamKeyFromName("Kansas City"), null);
    assert.equal(teamKeyFromName(""), null);
  });
});

void describe("teamKeyFromAbbreviation", () => {
  void it("nflverse spellings, historic codes and provider aliases", () => {
    assert.equal(teamKeyFromAbbreviation("KC"), "nfl:KC");
    assert.equal(teamKeyFromAbbreviation("JAX"), "nfl:JAC");
    assert.equal(teamKeyFromAbbreviation("WSH"), "nfl:WAS");
    assert.equal(teamKeyFromAbbreviation("LAR"), "nfl:LA");
    assert.equal(teamKeyFromAbbreviation("OAK"), "nfl:LV");
    assert.equal(teamKeyFromAbbreviation("SD"), "nfl:LAC");
    assert.equal(teamKeyFromAbbreviation("STL"), "nfl:LA");
    assert.equal(teamKeyFromAbbreviation("la"), "nfl:LA");
  });
});

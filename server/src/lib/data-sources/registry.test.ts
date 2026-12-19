import assert from "node:assert/strict";
import { test } from "node:test";

import { LEAGUE_REGISTRY } from "../schedule/registry.ts";
import {
  DATA_SOURCES,
  DataUseRefused,
  assertProfile,
  assertUse,
  getDataSource,
} from "./registry.ts";

const LEAGUE_IDS = new Set<string>(LEAGUE_REGISTRY.map((l) => l.leagueId));

void test("source ids are unique", () => {
  const ids = DATA_SOURCES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
});

void test("every source names only leagues the league registry lists", () => {
  for (const s of DATA_SOURCES) {
    for (const l of s.leagues) assert.ok(LEAGUE_IDS.has(l), `${s.id}: unknown league ${l}`);
  }
});

void test("only sources in use or approved carry uses", () => {
  for (const s of DATA_SOURCES) {
    if (s.status !== "in_use" && s.status !== "approved") {
      assert.deepEqual(s.uses, [], `${s.id} is ${s.status} but lists uses`);
    }
  }
});

void test("an approved source without an owner-signed decision has a licence read that permits commercial use", () => {
  for (const s of DATA_SOURCES.filter((x) => x.status === "approved")) {
    assert.ok(s.approvedBy, `${s.id}: approved without approvedBy`);
    assert.ok(s.licenceCheck, `${s.id}: approved without a licence check`);
    assert.ok(
      s.commercial === "permitted" || s.commercial === "permitted_with_conditions",
      `${s.id}: approved but commercial is ${s.commercial}`,
    );
    // Engineering approval covers storing and research only.
    for (const u of s.uses)
      assert.ok(u === "ingest_store" || u === "model_training", `${s.id}: ${u}`);
  }
});

void test("a source marked permitted rests on a licence read or a signed decision", () => {
  for (const s of DATA_SOURCES) {
    if (s.commercial !== "permitted" && s.commercial !== "permitted_with_conditions") continue;
    assert.ok(
      s.licenceCheck !== null || s.ownerDecision.some((d) => d.startsWith("D-")),
      `${s.id}: commercial ${s.commercial} with no basis`,
    );
  }
});

void test("a conditional licence names its attribution when it asks for one", () => {
  for (const s of DATA_SOURCES) {
    if (s.licence.startsWith("CC-BY"))
      assert.ok(s.attribution, `${s.id}: CC licence without attribution`);
  }
});

void test("paid sources not already paid for are never usable", () => {
  for (const s of DATA_SOURCES.filter((x) => x.cost === "paid_needs_approval")) {
    assert.notEqual(s.status, "in_use", s.id);
    assert.notEqual(s.status, "approved", s.id);
  }
});

void test("assertUse allows what the registry allows", () => {
  assert.equal(assertUse("sdv-hoopr-nba", "ingest_store").id, "sdv-hoopr-nba");
  assert.equal(assertUse("sdv-hoopr-mbb", "model_training").id, "sdv-hoopr-mbb");
});

void test("assertUse refuses unknown sources, unapproved sources and unlisted uses", () => {
  assert.throws(() => assertUse("nope", "ingest_store"), DataUseRefused);
  assert.throws(() => assertUse("moneypuck", "ingest_store"), /status is needs_owner/);
  // OD-10 (2026-12-16): stored at the owner's confirmed decision.
  assert.equal(assertUse("sdv-fastrhockey", "ingest_store").id, "sdv-fastrhockey");
  assert.throws(() => assertUse("sdv-hoopr-nba", "display"), /allowed uses/);
  assert.throws(() => assertUse("kalshi", "ingest_store"), /allowed uses/);
});

void test("getDataSource finds by id", () => {
  assert.equal(getDataSource("espn-site-api")?.status, "in_use");
  assert.equal(getDataSource("missing"), undefined);
});

void test("sources reached by the open-source candidates fail closed (terms read 2026-12-18)", () => {
  for (const id of ["nba-stats", "fangraphs", "sports-reference", "football-data-co-uk"]) {
    assert.equal(getDataSource(id)?.commercial, "not_permitted", id);
    assert.throws(() => assertProfile(id), /commercial use not permitted/, id);
    assert.throws(() => assertUse(id, "ingest_store"), /status is candidate/, id);
  }
  assert.throws(() => assertProfile("understat"), /licence not read/);
});

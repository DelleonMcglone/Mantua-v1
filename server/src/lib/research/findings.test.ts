/**
 * Task 030 — proposals to findings: validation, deduplication, versions,
 * retractions and conflicts.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { detectConflicts } from "./conflicts.ts";
import { espnInjuryRecords, espnNewsRecords } from "./records/espn.ts";
import { sportradarInjuryRecords } from "./records/sportradar.ts";
import { fixtureCrosswalk, fixtureGames, fixtureJson, NOW } from "./research-fake.ts";
import type { SourceRecord } from "./types.ts";
import { validateProposal, type Draft } from "./validate.ts";
import { assignVersions, type Versioned } from "./versioning.ts";

const espn = espnInjuryRecords(fixtureJson("espn-injuries.json"), NOW);
const sr = sportradarInjuryRecords(fixtureJson("sportradar-injuries.json"), NOW);
const all = new Map<string, SourceRecord>([...espn, ...sr].map((r) => [r.id, r]));
const beck = espn.find((r) => r.hints.names.includes("Carson Beck"));
const cw = fixtureCrosswalk();
const games = fixtureGames();

function draft(claim: string, rec: SourceRecord | undefined, excerpt: string): Draft {
  assert.ok(rec);
  const v = validateProposal(
    { claim, type: "injury_status", citations: [{ recordId: rec.id, excerpt }] },
    all,
    cw,
    games,
  );
  assert.ok(v.ok, v.ok ? "" : v.rejected.reasons.join("; "));
  return v.draft;
}

test("a valid proposal becomes a draft with entities and times from the record", () => {
  const d = draft("Carson Beck is listed as out.", beck, "Carson Beck (QB) status: Out.");
  assert.deepEqual(d.entities.playerIds, ["00-0041561"]);
  assert.deepEqual(d.entities.gameIds, ["2026_12_WAS_ARI"]);
  assert.equal(d.sources[0]?.tier, "established");
  assert.equal(d.publishedMs, beck?.publishedMs);
  assert.equal(d.statusClass, "out");
});

test("invented records, loose excerpts and unsupported claims are rejected with reasons", () => {
  const bad = validateProposal(
    {
      claim: "Carson Beck will definitely play Sunday.",
      type: "injury_status",
      citations: [
        { recordId: "espn_site:news:999", excerpt: "anything" },
        { recordId: beck?.id ?? "", excerpt: "Carson Beck is fine" },
      ],
    },
    all,
    cw,
    games,
  );
  assert.equal(bad.ok, false);
  const reasons = bad.rejected.reasons.join(" | ");
  assert.match(reasons, /not retrieved in this run/);
  assert.match(reasons, /not in the source text/);
  assert.match(reasons, /banned language/);
});

test("the same story twice is one finding; a new status is a new version; a retraction is a version too", () => {
  const out1 = draft("Carson Beck is listed as out.", beck, "Carson Beck (QB) status: Out.");
  const v1 = assignVersions([out1, { ...out1 }], new Map());
  assert.equal(v1.length, 1);
  assert.equal(v1[0]?.version, 1);
  const stored = new Map<string, Versioned>([[v1[0].key, v1[0]]]);
  assert.equal(assignVersions([out1], stored).length, 0, "nothing new, no version");
  const q = {
    ...out1,
    claim: "Carson Beck is questionable.",
    statusClass: "questionable",
    publishedMs: NOW,
  };
  const [v2] = assignVersions([q], stored);
  assert.equal(v2.key, v1[0].key);
  assert.equal(v2.version, 2);
  const [r] = assignVersions([{ ...out1, retracts: v1[0]?.key ?? null }], stored);
  assert.equal(r.status, "retracted");
  assert.equal(r.version, 2);
  assert.equal(r.claim, v1[0].claim, "a retraction keeps what it retracts");
});

test("contradicting findings are both shown; official-and-newer wins, otherwise unresolved", () => {
  const williams = sr.find((r) => r.hints.names.includes("Caleb Williams"));
  const news = espnNewsRecords(fixtureJson("espn-news.json"), NOW)[0];
  assert.ok(williams && news);
  const f = (
    key: string,
    cls: string,
    tier: "official" | "established",
    at: number,
  ): Versioned => ({
    key,
    version: 1,
    status: "active",
    claim: "",
    type: "injury_status",
    entities: { gameIds: ["2026_12_CHI_DET"], teamKeys: ["nfl:CHI"], playerIds: ["00-0039918"] },
    publishedMs: at,
    retrievedMs: at,
    sources: [
      { recordId: key, sourceId: "s", url: null, outlet: "o", tier, publishedMs: at, excerpt: "" },
    ],
    statusClass: cls,
  });
  const t0 = Date.parse("2026-11-24T12:00:00Z");
  const [c1] = detectConflicts([
    f("A", "available", "established", t0),
    f("B", "out", "official", t0 + 7_200_000),
  ]);
  assert.equal(c1.status, "resolved");
  assert.equal(c1.preferred, "B");
  const [c2] = detectConflicts([
    f("A", "out", "official", t0),
    f("B", "available", "established", t0 + 7_200_000),
  ]);
  assert.equal(c2.status, "unresolved");
  assert.match(c2.why, /official report is older/);
  const [c3] = detectConflicts([
    f("A", "out", "established", t0),
    f("B", "available", "established", t0 + 60_000),
  ]);
  assert.equal(c3.status, "unresolved");
  assert.equal(
    detectConflicts([f("A", "out", "official", t0), f("B", "questionable", "established", t0)])
      .length,
    0,
  );
});

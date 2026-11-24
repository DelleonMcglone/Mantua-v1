import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { exposureSettingsAt, readExposureSettings } from "../exposure/settings.ts";
import { readSettings, settingsAt, KELLY_CAP_KEYS, LIMIT_KEYS } from "../sizing/settings.ts";
import { looseningsOf } from "./changes.ts";
import { policyAt, readPolicy, type Limits } from "./policy.ts";

const HOUR = 3_600_000;
const committed = readPolicy();
const latest = committed.versions.at(-1);
assert.ok(latest);
const base: Limits = latest.limits;
const NEXT = latest.version + 1;
/** A policy file with the committed versions and one more, read back. */
function withVersion(extra: {
  limits: Partial<Limits>;
  ownerConfirmed?: boolean;
  note?: string;
  recordedAt: string;
  effectiveFrom: string;
}) {
  const doc = JSON.parse(
    readFileSync(new URL("../../../../docs/risk/policy.json", import.meta.url), "utf8"),
  ) as { versions: object[] };
  doc.versions.push({
    version: NEXT,
    setBy: "owner",
    ownerConfirmed: false,
    note: "",
    ...extra,
    limits: { ...base, ...extra.limits },
  });
  const dir = mkdtempSync(join(tmpdir(), "policy-"));
  writeFileSync(join(dir, "policy.json"), JSON.stringify(doc));
  return readPolicy(pathToFileURL(join(dir, "policy.json")));
}

void describe("the risk policy (Task 026)", () => {
  void it("loads its versions; each has an effective time; the one in force is used", () => {
    assert.deepEqual(
      committed.versions.map((v) => v.version),
      [1, 2, 3],
    );
    assert.deepEqual(committed.refused, []);
    assert.equal(policyAt(committed, Date.parse("2026-11-22T12:00:00Z")).version, 1);
    assert.equal(policyAt(committed, Date.parse("2026-11-24T00:00:00Z")).version, 2);
    assert.equal(policyAt(committed, Date.parse("2026-11-25T00:00:00Z")).version, 3);
    assert.deepEqual(
      base.drawdownResponses.map((r) => [r.level, r.response]),
      [
        [0.1, "reduce_kelly"],
        [0.2, "require_investigate"],
        [0.3, "stop_actionable"],
      ],
    );
  });
  void it("Tasks 018 and 024 read their limits from it, and their own files define none", () => {
    const s = settingsAt(readSettings().versions, Date.parse("2026-11-24T00:00:00Z"));
    assert.deepEqual(
      [s?.settings.maxPctPerGame, s?.settings.maxPctNflExposure, s?.policyVersion],
      [base.maxPctPerGame, base.maxPctNflExposure, 2],
    );
    const e = exposureSettingsAt(readExposureSettings(), Date.parse("2026-11-24T00:00:00Z"));
    assert.deepEqual(
      [e.warnLevel, e.concentration, e.policyVersion],
      [base.warnLevel, base.concentration, 2],
    );
    const sizing = readFileSync(
      new URL("../../../../docs/sizing/risk-settings.json", import.meta.url),
      "utf8",
    );
    const exposure = readFileSync(
      new URL("../../../../docs/exposure/settings.json", import.meta.url),
      "utf8",
    );
    for (const k of LIMIT_KEYS) assert.ok(!sizing.includes(`"${k}"`), k);
    // D-177: the Kelly caps too, from policy version 3 on (kelly-caps.test.ts has the rest)
    const later = settingsAt(readSettings().versions, Date.parse("2026-11-25T00:00:00Z"));
    assert.deepEqual(
      KELLY_CAP_KEYS.map((k) => later?.settings[k]),
      KELLY_CAP_KEYS.map((k) => base[k]),
    );
    assert.equal(later?.policyVersion, 3);
    for (const k of ["warnLevel", "weeklyRiskBudgetPct", "badWeekPercentile", "concentration"])
      assert.ok(!exposure.includes(`"${k}"`), k);
  });
  void it("a tightening version takes effect at once, without confirmation", () => {
    const p = withVersion({
      limits: { maxPctPerGame: 0.02, capitalFloorUsd: 5000 },
      recordedAt: "2026-12-01T00:00:00Z",
      effectiveFrom: "2026-12-01T00:00:00Z",
    });
    assert.deepEqual(
      [p.refused, policyAt(p, Date.parse("2026-12-01T00:00:00Z")).version],
      [[], NEXT],
    );
  });
  void it("a loosening version needs the owner's confirmation, a note and the delay; otherwise it is refused", () => {
    const at = { recordedAt: "2026-12-01T00:00:00Z" };
    const unconfirmed = withVersion({
      ...at,
      limits: { maxPctPerGame: 0.05 },
      effectiveFrom: "2026-12-03T00:00:00Z",
    });
    assert.match(
      unconfirmed.refused.at(0)?.why ?? "",
      /^loosens maxPctPerGame without the owner's confirmation and note$/,
    );
    assert.equal(policyAt(unconfirmed, Date.parse("2026-12-05T00:00:00Z")).version, latest.version);
    const early = withVersion({
      ...at,
      limits: { maxPctPerGame: 0.05 },
      ownerConfirmed: true,
      note: "more room per game",
      effectiveFrom: "2026-12-01T12:00:00Z",
    });
    assert.match(early.refused.at(0)?.why ?? "", /sooner than 24 hours after it was recorded$/);
    const ok = withVersion({
      ...at,
      limits: { maxPctPerGame: 0.05 },
      ownerConfirmed: true,
      note: "more room per game",
      effectiveFrom: "2026-12-02T00:00:00Z",
    });
    assert.deepEqual(ok.refused, []);
    assert.equal(policyAt(ok, Date.parse("2026-12-01T23:00:00Z")).version, latest.version);
    assert.equal(policyAt(ok, Date.parse("2026-12-02T00:00:00Z") + HOUR).version, NEXT);
  });
  void it("what counts as loosening, limit by limit", () => {
    const l = (o: Partial<Limits>) => looseningsOf(base, { ...base, ...o });
    assert.deepEqual(l({ maxPctPerTeam: 0.06 }), ["maxPctPerTeam"]);
    assert.deepEqual(l({ maxLossPctPerDay: null }), ["maxLossPctPerDay"]);
    assert.deepEqual(l({ maxPctPerFactor: 0.1 }), []);
    assert.deepEqual(l({ concentration: { ...base.concentration, team: 0.6 } }), [
      "concentration.team",
    ]);
    assert.deepEqual(l({ drawdownResponses: base.drawdownResponses.slice(0, 2) }), [
      "drawdown response at 30%",
    ]);
    assert.deepEqual(
      l({
        drawdownResponses: [
          { level: 0.1, response: "reduce_kelly", kellyMultiplier: 0.75 },
          ...base.drawdownResponses.slice(1),
        ],
      }),
      ["Kelly multiplier at 10%"],
    );
    assert.deepEqual(l({ drawdownResponses: [{ level: 0.1, response: "stop_actionable" }] }), []);
    assert.deepEqual(
      looseningsOf({ ...base, capitalFloorUsd: 5000 }, { ...base, capitalFloorUsd: 4000 }),
      ["capitalFloorUsd"],
    );
    assert.deepEqual(l({ maxPctPerGame: 0.02, warnLevel: 0.7 }), []);
  });
  void it("no code writes the policy: the agent never changes it", () => {
    const lib = new URL("../", import.meta.url);
    const scripts = new URL("../../scripts/", import.meta.url);
    const files = [
      ...readdirSync(lib, { recursive: true }).map((f) => new URL(String(f), lib)),
      ...readdirSync(scripts).map((f) => new URL(f, scripts)),
    ].filter((u) => u.pathname.endsWith(".ts") && !u.pathname.endsWith(".test.ts"));
    for (const u of files) {
      const src = readFileSync(u, "utf8");
      if (src.includes("policy.json") || src.includes("POLICY_URL"))
        assert.ok(!/writeFileSync|appendFileSync|createWriteStream/.test(src), u.pathname);
    }
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { KELLY_CAP_KEYS, readSettings, settingsAt, SETTINGS_URL } from "../sizing/settings.ts";
import { looseningsOf } from "./changes.ts";
import { POLICY_URL, readPolicy, type Limits, type Policy } from "./policy.ts";

/** D-177 (Stage 2 gate finding F5-1): the two Kelly caps are risk limits, in the policy. */
const V3_FROM = Date.parse("2026-11-24T02:00:00Z");
const committed = readPolicy();
const v2 = committed.versions.find((v) => v.version === 2);
const v3 = committed.versions.find((v) => v.version === 3);
assert.ok(v2 && v3);
const write = (name: string, doc: unknown) => {
  const dir = mkdtempSync(join(tmpdir(), "kelly-caps-"));
  writeFileSync(join(dir, name), JSON.stringify(doc));
  return pathToFileURL(join(dir, name));
};
const sizingDoc = () =>
  JSON.parse(readFileSync(SETTINGS_URL, "utf8")) as {
    versions: { validFrom: string; settings: Record<string, unknown> }[];
  };

/** The committed policy with a version 4 recorded 2026-12-01, read back. */
function policyWith(limits: Partial<Limits>, extra: object = {}) {
  const doc = JSON.parse(readFileSync(POLICY_URL, "utf8")) as { versions: object[] };
  doc.versions.push({
    version: 4,
    recordedAt: "2026-12-01T00:00:00Z",
    effectiveFrom: "2026-12-01T00:00:00Z",
    setBy: "owner",
    ownerConfirmed: false,
    note: "",
    ...extra,
    limits: { ...v3?.limits, ...limits },
  });
  return readPolicy(write("policy.json", doc));
}
/** The slate budget, the Kelly ceiling and the policy version sizing uses on 2026-12-03. */
function capsAt(policy: Policy) {
  const s = settingsAt(
    readSettings(SETTINGS_URL, policy).versions,
    Date.parse("2026-12-03T00:00:00Z"),
    policy,
  );
  return [s?.settings.totalKellyBudget, s?.settings.maxKellyStake, s?.policyVersion];
}

void describe("the Kelly caps are risk limits (D-177)", () => {
  void it("policy version 3 sets both at 0.10, keeps every other limit, and is in force at once", () => {
    assert.deepEqual(committed.refused, []);
    assert.deepEqual([v3.limits.totalKellyBudget, v3.limits.maxKellyStake], [0.1, 0.1]);
    assert.equal(v3.effectiveFrom, V3_FROM);
    const { totalKellyBudget: _t, maxKellyStake: _m, ...rest } = v3.limits;
    const { totalKellyBudget: t2, maxKellyStake: m2, ...rest2 } = v2.limits;
    assert.deepEqual(rest, rest2);
    assert.deepEqual([t2, m2], [null, null]);
  });
  void it("sizing takes them from the policy from version 3 on, and from settings version 1 before; the values do not change", () => {
    const { versions } = readSettings();
    const before = settingsAt(versions, V3_FROM - 1);
    const after = settingsAt(versions, V3_FROM);
    assert.deepEqual(
      [before?.settings.totalKellyBudget, before?.settings.maxKellyStake, before?.policyVersion],
      [0.1, 0.1, 2],
    );
    assert.deepEqual(
      [after?.settings.totalKellyBudget, after?.settings.maxKellyStake, after?.policyVersion],
      [0.1, 0.1, 3],
    );
  });
  void it("no sizing settings version in force under policy version 3 defines them", () => {
    for (const v of sizingDoc().versions)
      if (Date.parse(v.validFrom) >= V3_FROM)
        for (const k of KELLY_CAP_KEYS) assert.ok(!(k in v.settings), `${v.validFrom} ${k}`);
  });
  void it("a policy change reaches the slate budget and the Kelly ceiling", () => {
    const policy = policyWith({ totalKellyBudget: 0.05, maxKellyStake: 0.08 });
    assert.deepEqual(capsAt(policy), [0.05, 0.08, 4]);
  });
  void it("a raise without the owner's confirmation is refused; sizing keeps the caps in force", () => {
    const policy = policyWith({ totalKellyBudget: 0.2 });
    assert.match(policy.refused.at(0)?.why ?? "", /^loosens totalKellyBudget without/);
    assert.deepEqual(capsAt(policy), [0.1, 0.1, 3]);
  });
  void it("a confirmed removal leaves sizing no ceiling, so sizing refuses rather than size without one", () => {
    const policy = policyWith(
      { maxKellyStake: null },
      { ownerConfirmed: true, note: "no Kelly ceiling", effectiveFrom: "2026-12-02T00:00:00Z" },
    );
    assert.deepEqual(policy.refused, []);
    assert.throws(() => capsAt(policy), /maxKellyStake is set neither in risk policy version 4/);
  });
  void it("the sizing reader refuses a settings version that defines a cap the policy sets", () => {
    const doc = sizingDoc();
    const last = doc.versions.at(-1);
    assert.ok(last);
    doc.versions.push({
      ...last,
      validFrom: "2026-12-01T00:00:00Z",
      settings: { ...last.settings, maxKellyStake: 0.2 },
    });
    assert.throws(
      () => readSettings(write("risk-settings.json", doc)),
      /define maxKellyStake: since D-177 it is defined only in docs\/risk\/policy\.json/,
    );
  });
  void it("raising or removing either cap is loosening; lowering or adding one is not", () => {
    const l = (o: Partial<Limits>) => looseningsOf(v3.limits, { ...v3.limits, ...o });
    assert.deepEqual(l({ totalKellyBudget: 0.15 }), ["totalKellyBudget"]);
    assert.deepEqual(l({ maxKellyStake: null }), ["maxKellyStake"]);
    assert.deepEqual(l({ totalKellyBudget: 0.05, maxKellyStake: 0.05 }), []);
    assert.deepEqual(looseningsOf(v2.limits, v3.limits), []);
  });
});

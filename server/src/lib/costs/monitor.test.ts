import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { estimateCosts } from "./estimate.ts";
import { input } from "./estimate-fake.ts";
import { detectChange, feeScheduleAlerts } from "./monitor.ts";
import { fileVersions, scheduleAt } from "./schedule.ts";

const versions = fileVersions("polymarket");
const T = Date.parse("2026-12-05T00:00:00Z");
const seen = (over = {}) => ({
  feeType: "sports_fees_v3",
  enabled: true,
  rate: 0.05,
  exponent: 1,
  takerOnly: true,
  rebateRate: 0.15,
  ...over,
});
const URL_ = "https://gamma-api.polymarket.com/markets";

void describe("fee schedule monitor (Task 016)", () => {
  void it("published parameters equal to the version in force: no new version", () => {
    assert.equal(detectChange(versions, [seen(), seen({ rebateRate: 0.2 })], T, URL_), null);
  });
  void it("a changed rate creates a new version from that moment, with the diff", () => {
    const c = detectChange(versions, [seen({ rate: 0.07 })], T, URL_);
    assert.ok(c);
    assert.deepEqual(c.diff, [
      { feeType: "sports_fees_v3", field: "takerRate", from: 0.05, to: 0.07 },
    ]);
    assert.deepEqual(
      [c.version.version, c.version.validFrom, c.version.review],
      [3, T, "detected"],
    );
    assert.equal(c.version.feeTypes["sports_fees_v3"]?.takerRate, 0.07);
  });
  void it("no look-ahead: an as_of before the change still uses the old fees; after it, the new ones", () => {
    const c = detectChange(versions, [seen({ rate: 0.07 })], T, URL_);
    assert.ok(c);
    const all = [...versions, c.version];
    assert.equal(scheduleAt(all, T - 1)?.version, 2);
    const fee = (asOf: number) => {
      const r = estimateCosts(input({ versions: all, asOf }));
      return r.available ? r.components.find((x) => x.name === "fees")?.usd : null;
    };
    assert.deepEqual([fee(T - 1), fee(T)], [0.12317, 0.17244]);
  });
  void it("a fee waiver (fees disabled) is a version like any other: rate 0", () => {
    const c = detectChange(versions, [seen({ enabled: false })], T, URL_);
    assert.deepEqual(c?.diff, [
      { feeType: "sports_fees_v3", field: "takerRate", from: 0.05, to: 0 },
    ]);
  });
  void it("a new fee type and an undocumented exponent are recorded; the exponent is then refused by the estimator", () => {
    const c = detectChange(versions, [seen({ feeType: "sports_fees_v4", exponent: 2 })], T, URL_);
    assert.equal(c?.diff[0]?.field, "new fee type");
    assert.ok(c);
    const r = estimateCosts(
      input({ versions: [...versions, c.version], asOf: T, feeType: "sports_fees_v4" }),
    );
    assert.deepEqual(r, {
      available: false,
      reason: "fee parameters outside the documented formula (exponent 1)",
    });
  });
  void it("incomplete published parameters are ignored, not guessed", () => {
    assert.equal(detectChange(versions, [seen({ rate: null })], T, URL_), null);
  });
  void it("a detected version raises an alert until acknowledged", () => {
    const c = detectChange(versions, [seen({ rate: 0.07 })], T, URL_);
    assert.ok(c);
    const a = feeScheduleAlerts([
      { venue: "polymarket", version: c.version.version, diff: c.diff },
    ]);
    assert.deepEqual([a[0]?.id, a[0]?.severity], ["fee-schedule-changed", "warn"]);
    assert.match(
      a[0]?.detail ?? "",
      /^polymarket version 3: sports_fees_v3 takerRate 0\.05 → 0\.07\./,
    );
    assert.deepEqual(feeScheduleAlerts([]), []);
  });
});

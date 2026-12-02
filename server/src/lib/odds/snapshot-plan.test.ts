import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { planSeasonSnapshots, SLOT_OFFSETS_MS } from "./snapshot-plan.ts";

const H = 3_600_000;
const K1 = Date.parse("2025-09-07T17:00:00Z"); // Sunday 1 pm ET slot
const K2 = Date.parse("2025-09-07T20:25:00Z"); // late slot
const K3 = Date.parse("2025-09-14T17:00:00Z"); // next week

void describe("planSeasonSnapshots (Task 001)", () => {
  void it("per distinct kickoff slot: T−24 h, T−6 h, T−1 h, T−5 min, all before kickoff", () => {
    assert.deepEqual(SLOT_OFFSETS_MS, [24 * H, 6 * H, H, 5 * 60_000]);
    const plan = planSeasonSnapshots([K1, K1, K1, K2], { leadDays: 0, dailyHourUtc: null });
    assert.equal(plan.length, 8); // two slots × four, three games in one slot share calls
    for (const t of plan) assert.ok(t < K2);
    assert.ok(plan.includes(K1 - 5 * 60_000));
  });
  void it("daily grid from leadDays before the first kickoff to the last kickoff, at the hour given", () => {
    const plan = planSeasonSnapshots([K1, K3], { leadDays: 2, dailyHourUtc: 16 });
    const daily = plan.filter(
      (t) => new Date(t).getUTCHours() === 16 && new Date(t).getUTCMinutes() === 0,
    );
    // 2025-09-05 … 2025-09-14 inclusive = 10 days
    assert.equal(daily.length, 10);
    assert.equal(daily[0], Date.parse("2025-09-05T16:00:00Z"));
  });
  void it("sorted ascending and unique", () => {
    const plan = planSeasonSnapshots([K1, K2, K3]);
    for (let i = 1; i < plan.length; i += 1) assert.ok(plan[i] > plan[i - 1]);
    assert.equal(new Set(plan).size, plan.length);
  });
  void it("empty schedule → empty plan", () => {
    assert.deepEqual(planSeasonSnapshots([]), []);
  });
});

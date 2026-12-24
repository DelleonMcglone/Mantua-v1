import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryLog } from "./order-log.ts";
import { seededRng } from "./rng.ts";
import { executor, intent, manualClock, T0, venue } from "./test-kit.ts";
import { noTally, randomFault, scenario, type Tally } from "./test-scenario.ts";

void test("600 seeded failure schedules, half under tight limits, with changing eligibility, an unread fill feed and late-landing submits, and write-offs: one venue order per key, no overfill, no limit breach at the venue, nothing sent for a caller not eligible, and local state equals the venue's after reconcile", async () => {
  const total = noTally();
  for (let seed = 1; seed <= 600; seed++) {
    const log = memoryLog();
    const r = await scenario(seed, () => log);
    for (const k of Object.keys(total) as (keyof Tally)[]) total[k] += r[k];
  }
  // The schedules must actually exercise the system, not pass vacuously.
  assert.ok(total.orders > 2_000, `only ${String(total.orders)} venue orders`);
  assert.ok(total.fills > 1_000, `only ${String(total.fills)} fills`);
  assert.ok(total.faults > 5_000, `only ${String(total.faults)} faults`);
  // And the new conditions must actually occur: limits that bind, callers who are not eligible,
  // submits that land after "absent", and stretches with the fill feed unread.
  assert.ok(total.limitRefusals > 1_000, `only ${String(total.limitRefusals)} limit refusals`);
  assert.ok(
    total.ineligibleCalls > 1_000,
    `only ${String(total.ineligibleCalls)} ineligible calls`,
  );
  assert.ok(total.lateLandings > 80, `only ${String(total.lateLandings)} late landings`);
  assert.ok(
    total.feedDownSteps > 3_000,
    `only ${String(total.feedDownSteps)} steps with the feed down`,
  );
  assert.ok(total.writeOffs > 40, `only ${String(total.writeOffs)} write-offs`);
  assert.ok(
    total.landedAfterWriteOff > 5,
    `only ${String(total.landedAfterWriteOff)} landed after a write-off`,
  );
});

void test("a schedule is reproducible: the same seed gives the same log", async () => {
  const run = async (): Promise<string> => {
    const rng = seededRng(7);
    const clock = manualClock(T0);
    const v = venue(clock, { uniqueClientOrderIds: false });
    const e = await executor(clock, [v]);
    for (let i = 0; i < 20; i++) {
      v.inject(randomFault(rng));
      await e.submit(intent(`k${String(i)}`, { qty: BigInt(1 + rng.int(30)) }));
      clock.advance(rng.int(100));
    }
    await e.reconcile();
    return JSON.stringify(await e.log.readAll(), (_k, x: unknown) =>
      typeof x === "bigint" ? `${String(x)}n` : x,
    );
  };
  assert.equal(await run(), await run());
});

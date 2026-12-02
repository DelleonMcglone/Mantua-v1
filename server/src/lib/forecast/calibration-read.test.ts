import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "./fixture.ts";
import { CSV_COLUMNS, forecastsCsv, strictClosing } from "./calibration-read.ts";

void describe("forecastsCsv", () => {
  void it("one header, one line per record oldest first, nulls empty, quotes escaped", () => {
    const csv = forecastsCsv([
      rec({ id: "b", createdAt: new Date("2026-10-24T18:00:00Z"), outcome: null }),
      rec({ id: "a", createdAt: new Date("2026-10-24T17:00:00Z"), sessionId: 's,"q"' }),
    ]);
    const lines = csv.trimEnd().split("\n");
    assert.equal(lines[0], CSV_COLUMNS.join(","));
    assert.equal(lines.length, 3);
    assert.ok(lines[1]?.startsWith("a,2026-10-24T17:00:00.000Z,"));
    assert.ok(lines[1]?.includes('"s,""q"""'));
    assert.ok(lines[2]?.startsWith("b,2026-10-24T18:00:00.000Z,"));
    const cells = lines[2]?.split(",") ?? [];
    assert.equal(cells.at(-2), "", "an open record's outcome is empty");
  });
});

void describe("strictClosing (Task 089)", () => {
  const kickoff = new Date("2026-11-08T18:00:00Z");
  void it("keeps a closing reference captured before kickoff, book first then pool", () => {
    assert.deepEqual(
      strictClosing(
        {
          closingBookBps: 6100,
          closingPoolBps: 5800,
          closingCapturedAt: new Date("2026-11-08T17:55:00Z"),
        },
        kickoff,
      ),
      { closingBps: 6100, capturedAfterKickoff: false },
    );
    assert.deepEqual(
      strictClosing(
        {
          closingBookBps: null,
          closingPoolBps: 5800,
          closingCapturedAt: new Date("2026-11-08T17:55:00Z"),
        },
        kickoff,
      ),
      { closingBps: 5800, capturedAfterKickoff: false },
    );
  });

  void it("drops a closing reference captured at or after kickoff and says so", () => {
    assert.deepEqual(
      strictClosing(
        { closingBookBps: 6100, closingPoolBps: 5800, closingCapturedAt: kickoff },
        kickoff,
      ),
      { closingBps: null, capturedAfterKickoff: true },
    );
    assert.deepEqual(
      strictClosing(
        {
          closingBookBps: 6100,
          closingPoolBps: null,
          closingCapturedAt: new Date("2026-11-08T18:09:00Z"),
        },
        kickoff,
      ),
      { closingBps: null, capturedAfterKickoff: true },
    );
  });

  void it("no outcome row, or a row with no capture time, carries no closing reference", () => {
    assert.deepEqual(strictClosing(null, kickoff), {
      closingBps: null,
      capturedAfterKickoff: false,
    });
    assert.deepEqual(
      strictClosing(
        { closingBookBps: 6100, closingPoolBps: null, closingCapturedAt: null },
        kickoff,
      ),
      { closingBps: null, capturedAfterKickoff: false },
    );
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { officialReportAsOf, parseInjuries, rowsKnownAt } from "./injuries.ts";

const CSV = `season,game_type,team,week,gsis_id,position,full_name,first_name,last_name,report_primary_injury,report_secondary_injury,report_status,practice_primary_injury,practice_secondary_injury,practice_status,date_modified
2024,REG,JAX,1,00-1,QB,A,A,A,Knee,,Questionable,Knee,,Limited,2024-09-06T19:05:30Z
2024,REG,JAX,1,00-2,WR,B,B,B,Knee,,Out,Knee,,DNP,2024-09-08T16:00:00Z
2024,REG,OAK,1,00-3,CB,C,C,C,Knee,,,Knee,,Full,2024-09-06T19:00:00Z
2024,PRE,JAX,1,00-4,CB,D,D,D,Knee,,Out,Knee,,DNP,2024-08-06T19:00:00Z
2025,REG,LAR,1,00-5,T,E,E,E,Knee,,Doubtful,Knee,,DNP,`;

const KICKOFF = Date.parse("2024-09-08T17:00:00Z"); // Sunday 1 pm ET

void describe("parseInjuries (Task 004)", () => {
  const rows = parseInjuries(CSV);
  void it("keeps Out/Doubtful/Questionable rows, canonical team codes, drops blanks and preseason", () => {
    assert.deepEqual(
      rows.map((r) => [r.playerId, r.team, r.status, r.position]),
      [
        ["00-1", "JAC", "Questionable", "QB"],
        ["00-2", "JAC", "Out", "WR"],
        ["00-5", "LA", "Doubtful", "T"],
      ],
    );
    assert.equal(rows[2]?.filedMs, null);
  });
  void it("no look-ahead: a row filed on game morning is invisible to the kickoff − 24 h forecast", () => {
    const at24 = rowsKnownAt(rows.slice(0, 2), KICKOFF, KICKOFF - 24 * 3_600_000);
    assert.deepEqual(
      at24.map((r) => r.playerId),
      ["00-1"],
    );
    const at1 = rowsKnownAt(rows.slice(0, 2), KICKOFF, KICKOFF - 3_600_000);
    assert.deepEqual(
      at1.map((r) => r.playerId),
      ["00-1", "00-2"],
    );
  });
});

void describe("officialReportAsOf", () => {
  void it("Sunday 1 pm ET → Friday 5 pm ET (21:00 UTC in September)", () => {
    assert.equal(new Date(officialReportAsOf(KICKOFF)).toISOString(), "2024-09-06T21:00:00.000Z");
  });
  void it("Thursday night → Wednesday 5 pm ET; Monday night → Saturday 5 pm ET; EST in December", () => {
    assert.equal(
      new Date(officialReportAsOf(Date.parse("2024-09-13T00:15:00Z"))).toISOString(),
      "2024-09-11T21:00:00.000Z",
    );
    assert.equal(
      new Date(officialReportAsOf(Date.parse("2024-12-10T01:15:00Z"))).toISOString(),
      "2024-12-07T22:00:00.000Z",
    );
  });
  void it("a row without a filing time takes the rule; 24 h before a Sunday game it is known", () => {
    const r = parseInjuries(CSV)[2];
    assert.ok(r);
    const k = Date.parse("2025-09-07T17:00:00Z");
    assert.equal(rowsKnownAt([r], k, k - 24 * 3_600_000).length, 1);
    assert.equal(rowsKnownAt([r], k, k - 48 * 3_600_000).length, 0);
  });
});

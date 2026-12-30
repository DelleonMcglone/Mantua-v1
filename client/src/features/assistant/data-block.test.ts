/** The operator page's figures: the server's markdown read back into tables. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dataParts } from "./data-block.ts";

void describe("dataParts", () => {
  void it("reads each table under its tool, and each list under its name", () => {
    const parts = dataParts(
      [
        "**pnl** (R1)",
        "",
        "| field | value |",
        "| --- | --- |",
        "| net | 4.20 |",
        "",
        "rows:",
        "",
        "| team | note |",
        "| --- | --- |",
        "| Harbor Gulls | a \\| b |",
        "| Mesa Foxes |",
        "",
        "Not listed: 2 more rows.",
        "",
        "**exposure** (R2)",
        "",
        "No values to show.",
      ].join("\n"),
    );
    assert.deepEqual(
      parts.map((p) => (p.kind === "table" ? p.table.heading : p.text)),
      [
        "pnl (R1)",
        "pnl (R1): rows",
        "Not listed: 2 more rows.",
        "exposure (R2)",
        "No values to show.",
      ],
    );
    assert.ok(parts[1].kind === "table");
    assert.deepEqual(parts[1].table.rows, [
      ["Harbor Gulls", "a | b"],
      ["Mesa Foxes", ""],
    ]);
  });
  void it("keeps what is no table as text", () => {
    assert.deepEqual(dataParts(""), []);
    assert.deepEqual(dataParts("| lone |"), [{ kind: "text", text: "| lone |" }]);
  });
});

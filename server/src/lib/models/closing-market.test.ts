import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closingMarket } from "./closing-market.ts";

const CSV = `game_id,game_type,home_moneyline,away_moneyline
2024_01_A_B,REG,-150,130
2024_19_C_D,WC,-110,-110
2024_02_E_F,REG,NA,120`;

void describe("closingMarket (Task 005)", () => {
  void it("de-vigs each closing pair proportionally, playoffs included, missing prices skipped", () => {
    const m = closingMarket(CSV);
    assert.ok(Math.abs((m.get("2024_01_A_B") ?? 0) - 0.6 / (0.6 + 100 / 230)) < 1e-12);
    assert.ok(Math.abs((m.get("2024_19_C_D") ?? 0) - 0.5) < 1e-12);
    assert.equal(m.has("2024_02_E_F"), false);
  });
});

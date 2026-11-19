import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertTrainable,
  isVaultSeason,
  requireSeasons,
  trainFor,
  VAULT_SEASONS,
  visibleSeason,
} from "./seasons.ts";
import { openVault, PLAN_ID } from "./access.ts";
import { parseCanonicalGames } from "../odds/schedule.ts";
import { parseGameExtras } from "../adjust/schedule-extras.ts";
import { closingMarket } from "../models/closing-market.ts";
import { loadAdjustData } from "../../scripts/adjust-data.ts";
import { CSV, deps } from "./fixtures.test-helper.ts";

void describe("vault seasons and training plans (Task 007)", () => {
  void it("the vault is 2006–2009", () => {
    assert.deepEqual([...VAULT_SEASONS], [2006, 2007, 2008, 2009]);
    assert.equal(isVaultSeason(2008), true);
    assert.equal(isVaultSeason(2010), false);
  });
  void it("asking for a vault season without access throws; other seasons pass", () => {
    assert.throws(() => {
      requireSeasons([2005, 2007]);
    }, /vault/);
    assert.doesNotThrow(() => {
      requireSeasons([2005, 2010]);
    });
    assert.equal(visibleSeason(2007), false);
    assert.equal(visibleSeason(2011), true);
  });
  void it("training on a vault season throws, even with vault access", () => {
    const access = openVault({ planId: PLAN_ID, purpose: "evaluation" }, deps());
    assert.throws(() => {
      assertTrainable([2004, 2006], "test");
    }, /vault/);
    assert.throws(() => {
      assertTrainable([2008], "test", access);
    }, /vault/);
    assert.doesNotThrow(() => {
      assertTrainable([2001, 2005], "test");
    });
  });
  void it("training plans: rolling from a first season, or one fixed window that must precede the test", () => {
    assert.deepEqual(trainFor(2021, 2016), [2016, 2017, 2018, 2019, 2020]);
    assert.deepEqual(
      trainFor(2008, { fixed: [2001, 2002, 2003, 2004, 2005] }),
      [2001, 2002, 2003, 2004, 2005],
    );
    assert.throws(() => trainFor(2004, { fixed: [2001, 2002, 2003, 2004, 2005] }), /precede/);
    assert.throws(() => trainFor(2008, 2001), /vault/); // a rolling window would reach into the vault
  });
});

void describe("vault data is invisible to every reader without access", () => {
  void it("schedule parser: vault rows dropped from a full read; asking for a vault season throws", () => {
    assert.deepEqual(
      parseCanonicalGames(CSV, null).map((g) => g.season),
      [2005, 2010],
    );
    assert.throws(() => parseCanonicalGames(CSV, new Set([2007])), /vault/);
    const access = openVault({ planId: PLAN_ID, purpose: "evaluation" }, deps());
    assert.deepEqual(
      parseCanonicalGames(CSV, new Set([2007]), access).map((g) => g.season),
      [2007],
    );
  });
  void it("schedule extras and the closing-line parser drop vault rows without access", () => {
    assert.deepEqual([...parseGameExtras(CSV).keys()].sort(), ["2005_01_DET_KC", "2010_01_DET_KC"]);
    assert.deepEqual([...closingMarket(CSV).keys()].sort(), ["2005_01_DET_KC", "2010_01_DET_KC"]);
    const access = openVault({ planId: PLAN_ID, purpose: "evaluation" }, deps());
    assert.equal(closingMarket(CSV, access).has("2007_01_DET_KC"), true);
  });
  void it("the data loader refuses vault seasons before reading anything", async () => {
    await assert.rejects(loadAdjustData("/nonexistent-dir", [2007], 2007), /vault/);
  });
});

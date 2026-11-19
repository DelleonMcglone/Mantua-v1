import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  assertTrainable,
  isVaultSeason,
  requireSeasons,
  trainFor,
  VAULT_SEASONS,
  visibleSeason,
} from "./seasons.ts";
import { openVault, PLAN_ID, type VaultDeps, type VaultLogEntry } from "./access.ts";
import { parseCanonicalGames } from "../odds/schedule.ts";
import { parseGameExtras } from "../adjust/schedule-extras.ts";
import { closingMarket } from "../models/closing-market.ts";
import { selectAndFit, walkForward } from "../models/fit-select.ts";
import { chooseElo } from "../adjust/elo-tune.ts";
import { runFold, walkForwardFolds } from "../adjust/walk-forward.ts";
import { estimatePlayProbs } from "../adjust/play-probs.ts";
import { forecasterForVersion } from "../benchmark/version-forecaster.ts";
import { V_CURRENT } from "../benchmark/versions.ts";
import { loadAdjustData } from "../../scripts/adjust-data.ts";

const HEADER =
  "game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team,home_score,location,result,total,overtime,old_game_id,gsis,nfl_detail_id,pfr,pff,espn,ftn,away_rest,home_rest,away_moneyline,home_moneyline,spread_line,away_spread_odds,home_spread_odds,total_line,under_odds,over_odds,div_game,roof,surface,temp,wind,away_qb_id,home_qb_id,away_qb_name,home_qb_name,away_coach,home_coach,referee,stadium_id,stadium";
const row = (season: number) =>
  `${String(season)}_01_DET_KC,${String(season)},REG,1,${String(season)}-09-07,Thursday,20:20,DET,21,KC,20,Home,-1,41,0,,,,,,,,7,7,205,-250,4.5,-110,-110,53,-105,-115,0,outdoors,grass,,,,,,,,,,KAN00,Arrowhead`;
const CSV = [HEADER, row(2005), row(2007), row(2010)].join("\n");

/** Fake vault dependencies: an in-memory log and a plan status. */
function deps(
  over: Partial<{ tracked: boolean; clean: boolean; log: VaultLogEntry[] }> = {},
): VaultDeps & { log: VaultLogEntry[] } {
  const log = over.log ?? [];
  return {
    log,
    planStatus: () => ({
      exists: true,
      tracked: over.tracked ?? true,
      clean: over.clean ?? true,
      commit: "abc123",
      sha256: "f00d",
    }),
    readLog: () => [...log],
    appendLog: (e) => {
      log.push(e);
    },
    now: () => new Date("2026-11-18T12:00:00Z"),
    gitHead: () => "def456",
  };
}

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

void describe("no training, tuning or calibration code accepts a vault season", () => {
  void it("model selection, Elo choice, walk-forward folds, play probabilities, calibrators", () => {
    assert.throws(() => selectAndFit([], [2005, 2006]), /vault/);
    assert.throws(() => walkForward([], [2010], 2001), /vault/);
    assert.throws(() => chooseElo([], [2007]), /vault/);
    assert.throws(() => walkForwardFolds([2010], 2004), /vault/);
    assert.throws(() => runFold([], [], { test: 2010, train: [2009] }, []), /vault/);
    assert.throws(
      () =>
        estimatePlayProbs(
          {
            games: [],
            extras: new Map(),
            kickoffOf: () => undefined,
            startsByTeam: new Map(),
            injuries: new Map(),
            qbGames: new Map(),
            snaps: { byPlayer: new Map(), played: new Set() },
          },
          [2009],
        ),
      /vault/,
    );
    void assert.rejects(
      forecasterForVersion(
        V_CURRENT,
        [],
        { trainSeasons: [2003], calibrationSeasons: [2005, 2006], testSeasons: [2010] },
        { kind: "closing" },
      ),
      /vault/,
    );
  });
});

void describe("vault access: one guarded door, logged, used once", () => {
  void it("refuses a wrong plan id, an uncommitted plan and an edited plan", () => {
    assert.throws(() => openVault({ planId: "other", purpose: "evaluation" }, deps()), /plan id/);
    assert.throws(
      () => openVault({ planId: PLAN_ID, purpose: "evaluation" }, deps({ tracked: false })),
      /committed/,
    );
    assert.throws(
      () => openVault({ planId: PLAN_ID, purpose: "evaluation" }, deps({ clean: false })),
      /committed/,
    );
  });
  void it("logs every opening with the plan commit and hash, and every completion", () => {
    const d = deps();
    const a = openVault({ planId: PLAN_ID, purpose: "evaluation" }, d);
    a.complete("report written");
    assert.deepEqual(
      d.log.map((e) => [e.event, e.planCommit, e.planSha256, e.gitHead]),
      [
        ["opened", "abc123", "f00d", "def456"],
        ["completed", "abc123", "f00d", "def456"],
      ],
    );
  });
  void it("a second evaluation is refused unless it names a documented evaluation-code bug, which is logged", () => {
    const d = deps();
    openVault({ planId: PLAN_ID, purpose: "evaluation" }, d).complete("done");
    assert.throws(() => openVault({ planId: PLAN_ID, purpose: "evaluation" }, d), /once/);
    openVault(
      {
        planId: PLAN_ID,
        purpose: "evaluation",
        rerunReason: "bug: CLV sign flipped in evaluation code",
      },
      d,
    );
    assert.equal(d.log.at(-1)?.rerunReason, "bug: CLV sign flipped in evaluation code");
  });
  void it("access cannot be forged", () => {
    assert.throws(() => {
      requireSeasons([2007], { planId: PLAN_ID } as never);
    }, /vault/);
  });
  void it("only the vault script opens the vault; only access.ts mints access", () => {
    const root = join(import.meta.dirname, "..", "..");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p);
      }
    };
    walk(root);
    const users = (re: RegExp) =>
      files.filter((f) => re.test(readFileSync(f, "utf8"))).map((f) => f.slice(root.length + 1));
    assert.deepEqual(users(/\bissueAccess\b/).sort(), [
      "lib/vault/access.ts",
      "lib/vault/seasons.ts",
    ]);
    assert.deepEqual(users(/\bopenVault\(/).sort(), [
      "lib/vault/access.ts",
      "scripts/vault-evaluate.ts",
    ]);
  });
});

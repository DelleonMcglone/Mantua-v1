import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { requireSeasons } from "./seasons.ts";
import { openVault, PLAN_ID } from "./access.ts";
import { selectAndFit, walkForward } from "../models/fit-select.ts";
import { chooseElo } from "../adjust/elo-tune.ts";
import { runFold, walkForwardFolds } from "../adjust/walk-forward.ts";
import { estimatePlayProbs } from "../adjust/play-probs.ts";
import { forecasterForVersion } from "../benchmark/version-forecaster.ts";
import { V_CURRENT } from "../benchmark/versions.ts";
import { deps } from "./fixtures.test-helper.ts";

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

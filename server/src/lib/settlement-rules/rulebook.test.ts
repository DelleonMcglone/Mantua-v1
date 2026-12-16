/**
 * Track A3 — the settlement code is pinned to the rule sets it applies.
 *
 * If this fails after you changed settlement code, decide which it is:
 *  - The terms a market settles on are the same (a refactor, a comment):
 *    put the new digest printed below into that rule set's `codeDigest`.
 *  - The terms changed: edit that rule set's `terms`, bump its `version`
 *    and update `codeDigest`. Markets already open under the old version
 *    will then be held for a person instead of settling under new terms.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  RULE_SETS,
  checkRuleSnapshot,
  ruleHash,
  ruleSetForSport,
  type RuleSet,
} from "./rulebook.ts";

const ROOT = resolve(fileURLToPath(import.meta.url), "../../../../..");

/** The text of `export function name(...` up to its closing brace line. */
function symbolText(source: string, name: string): string {
  const start = source.search(new RegExp(`^export function ${name}\\(`, "m"));
  assert.notEqual(start, -1, `function ${name} not found`);
  const end = source.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `end of ${name} not found`);
  return source.slice(start, end + 2);
}

export function codeDigest(rs: RuleSet): string {
  const h = createHash("sha256");
  for (const part of rs.code) {
    const src = readFileSync(resolve(ROOT, part.file), "utf8");
    h.update(part.file);
    if (!part.symbols) h.update(src);
    else for (const s of part.symbols) h.update(symbolText(src, s));
  }
  return h.digest("hex");
}

void describe("settlement rulebook (Track A3)", () => {
  for (const rs of Object.values(RULE_SETS)) {
    void it(`${rs.id}: the code that applies it is unchanged`, () => {
      const digest = codeDigest(rs);
      assert.equal(
        rs.codeDigest,
        digest,
        `settlement code for ${rs.id} changed; new digest ${digest}. See this file's header.`,
      );
    });
  }

  void it("hash depends on terms and version, not the code digest", () => {
    const rs = RULE_SETS["schedule-soccer-90"];
    assert.equal(ruleHash({ ...rs, codeDigest: "other" }), ruleHash(rs));
    assert.notEqual(ruleHash({ ...rs, version: rs.version + 1 }), ruleHash(rs));
    assert.notEqual(
      ruleHash({ ...rs, terms: { ...rs.terms, postponed: "Stay open 7 days." } }),
      ruleHash(rs),
    );
  });

  void it("picks the rule set by sport", () => {
    assert.equal(ruleSetForSport(null), "nfl-moneyline");
    assert.equal(ruleSetForSport("soccer"), "schedule-soccer-90");
    assert.equal(ruleSetForSport("hockey"), "schedule-played-to-winner");
  });

  void it("settles a market whose terms are unchanged, holds one whose terms changed", () => {
    const rs = RULE_SETS["nfl-moneyline"];
    const snap = {
      marketId: "0x1",
      ruleSetId: rs.id,
      ruleVersion: rs.version,
      ruleHash: ruleHash(rs),
    };
    assert.deepEqual(checkRuleSnapshot(snap), { ok: true, legacy: false });
    assert.deepEqual(checkRuleSnapshot(null), { ok: true, legacy: true });
    const changed = checkRuleSnapshot({ ...snap, ruleHash: "0".repeat(64) });
    assert.equal(changed.ok, false);
    const gone = checkRuleSnapshot({ ...snap, ruleSetId: "retired" });
    assert.equal(gone.ok, false);
  });
});

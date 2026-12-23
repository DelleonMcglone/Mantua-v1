/**
 * Task 010 — isolation, default-deny: only evaluation and monitoring code
 * may import the shadow stores (the live model-forecast table, the
 * synthesis registry, the shadow readers); no user-facing module (routes,
 * agents, sports tools, trading, paper, the client) does; and every
 * user-facing reader of the forecast ledger drops shadow rows.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { planRejected, planUnfilled } from "../forecast/proposal-followup.ts";
import { isShadowSource, SHADOW_STORE_IMPORTS, userFacing } from "./isolation.ts";

const SRC = resolve(import.meta.dirname, "..", "..");
const CLIENT = resolve(SRC, "..", "..", "client", "src");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : files(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/** Evaluation and monitoring code: the only importers allowed. */
const ALLOWED = [
  /^scripts\//,
  /^db\/schema\//,
  /^lib\/calibration\/live-store\.ts$/,
  /^lib\/lifecycle\/(isolation|shadow-read|store)\.ts$/,
  // Task 029's read-only production audit: names the tables only to check
  // their insert-only triggers in pg_trigger; reads no shadow row.
  /^lib\/gate2\/prod-reads\.ts$/,
];

describe("shadow stores are default-deny", () => {
  it("only evaluation and monitoring modules import a shadow store", () => {
    const bad = files(SRC).flatMap((f) => {
      const rel = relative(SRC, f);
      const text = readFileSync(f, "utf8");
      const hits = SHADOW_STORE_IMPORTS.filter((s) => text.includes(s));
      return hits.length && !ALLOWED.some((a) => a.test(rel)) ? [`${rel}: ${hits.join(", ")}`] : [];
    });
    assert.deepEqual(bad, []);
  });

  it("only the paired panel and research scripts can read experimental benchmark output", () => {
    const bad = [...files(SRC), ...files(CLIENT)].filter((f) => {
      const rel = relative(SRC, f);
      if (rel.startsWith("scripts/") || rel === "lib/benchmark/specialist-panel.ts") return false;
      return /["'][^"']*\/(?:specialist-panel|horizon-report)(?:\.[jt]s)?["']/.test(
        readFileSync(f, "utf8"),
      );
    });
    assert.deepEqual(bad, []);
  });

  it("the client imports no shadow store", () => {
    const bad = files(CLIENT).filter((f) =>
      SHADOW_STORE_IMPORTS.some((s) => readFileSync(f, "utf8").includes(s)),
    );
    assert.deepEqual(bad, []);
  });
});

describe("user-facing ledger readers drop shadow rows", () => {
  const row = (source: string, action = "proposed") => ({
    id: source,
    sessionId: "s",
    providerEventId: "e",
    outcomeIndex: 0,
    action,
    source,
    createdAt: new Date(0),
  });

  it("isShadowSource covers the shadow and evaluation sources", () => {
    assert.equal(isShadowSource("shadow_elo"), true);
    assert.equal(isShadowSource("checkpoint"), true);
    assert.equal(isShadowSource("analysis"), false);
  });

  it("userFacing keeps production rows only", () => {
    assert.deepEqual(
      userFacing([row("analysis"), row("shadow_elo")]).map((r) => r.source),
      ["analysis"],
    );
  });

  it("proposal follow-ups never act on a shadow row, even one marked proposed", () => {
    const rows = [row("shadow_elo"), row("analysis")];
    assert.deepEqual(
      planRejected(rows, "s", 1).map((r) => r.source),
      ["analysis"],
    );
    assert.deepEqual(
      planUnfilled(rows, 10 ** 9, 1).map((r) => r.source),
      ["analysis"],
    );
  });
});

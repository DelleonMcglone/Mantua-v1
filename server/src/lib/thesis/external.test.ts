/**
 * Task 030 in Task 021 — the thesis's "External evidence" section: built
 * from findings with attribution, retracted findings left out, a new
 * finding version making a new thesis version, and a sentence that fails
 * the citation check refusing the thesis.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { EvidenceFinding } from "./build-external.ts";
import { generateThesis } from "./generate.ts";
import { renderThesis } from "./render.ts";
import { samples } from "./samples.ts";
import { changes, keyOf } from "./version.ts";

const base = samples().find((s) => s.input.assessment.call !== "Pass")?.input;
const T = Date.parse("2026-11-27T12:00:00Z");
const finding = (over: Partial<EvidenceFinding> = {}): EvidenceFinding => ({
  key: "F-0123456789abcdef",
  version: 1,
  status: "active",
  claim: "ESPN lists Carson Beck as out.",
  publishedMs: T,
  importance: "high",
  inMantua: "no: Mantua's input says Questionable",
  sources: [{ outlet: "ESPN", tier: "established", url: "https://www.espn.com/x", publishedMs: T }],
  ...over,
});

test("findings become the External evidence section, cited and attributed", () => {
  assert.ok(base);
  const g = generateThesis({
    ...base,
    findings: [finding(), finding({ key: "F-r", status: "retracted" })],
  });
  assert.ok(g.ok, g.ok ? "" : g.reason);
  const e = g.thesis.externalEvidence;
  assert.deepEqual(e.sentences, [
    { text: "ESPN lists Carson Beck as out.", findingIds: ["F-0123456789abcdef"] },
  ]);
  assert.match(e.rows[0]?.sources ?? "", /ESPN \(established\) https:\/\/www\.espn\.com\/x/);
  const md = renderThesis(g.thesis).join("\n");
  assert.match(md, /\*\*External evidence\.\*\*/);
  assert.match(md, /ESPN lists Carson Beck as out\. \[F-0123456789abcdef\]/);
  assert.doesNotMatch(e.sentences.map((s) => s.text).join(" "), /\d+%|probability|edge/);
});

test("no findings: the section says so and nothing else", () => {
  assert.ok(base);
  const g = generateThesis(base);
  assert.ok(g.ok);
  assert.equal(g.thesis.externalEvidence.note, "No external findings for this game.");
  assert.deepEqual(g.thesis.externalEvidence.sentences, []);
});

test("a new finding version makes a new thesis version", () => {
  assert.ok(base);
  const a = keyOf({ ...base, findings: [finding()] });
  const b = keyOf({ ...base, findings: [finding({ version: 2 })] });
  assert.deepEqual(
    changes(a, b).map((c) => c.field),
    ["findings"],
  );
});

test("a finding that fails the citation check refuses the thesis", () => {
  assert.ok(base);
  const g = generateThesis({
    ...base,
    findings: [finding({ claim: "Huge: bet the Cardinals now." })],
  });
  assert.equal(g.ok, false);
  assert.match(g.reason, /external evidence/);
});

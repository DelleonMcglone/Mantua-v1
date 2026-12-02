/**
 * Task 021 — `generate_thesis(contract_id, side, as_of)` from stored
 * data, and the recording run for the week's slate.
 *
 * One run, for each contract on the slate:
 *  - a Pass has no thesis; if a thesis was open (draft or active) it is
 *    marked invalidated, with Task 020's reasons;
 *  - otherwise the thesis is generated and, when its key inputs changed,
 *    recorded as a new version linked to the one before;
 *  - a thesis that fails a check is listed as refused and not recorded.
 *
 * Versions are recorded only before kickoff. No order is placed.
 */

import { riskResponsesAt } from "../risk/responses-read.ts";
import type { DB } from "../../db/client.ts";
import { costModelFromDb } from "../costs/store.ts";
import { slateScope } from "../ev/slate.ts";
import { assessDetailed, type AssessOpts } from "../trade-quality/assess-read.ts";
import { latestFindings, type Stored } from "../research/store-read.ts";
import type { EvidenceFinding } from "./build-external.ts";
import { detailOf } from "./detail-read.ts";
import { generateThesis } from "./generate.ts";
import { moveTo, recordThesis, stateOf } from "./record.ts";
import type { Thesis, ThesisInput } from "./types.ts";
import { keyOf } from "./version.ts";

/** A stored research finding (Task 030) as the thesis shows it. */
const evidenceOf = (f: Stored): EvidenceFinding => ({
  key: f.key,
  version: f.version,
  status: f.status,
  claim: f.claim,
  publishedMs: f.publishedMs,
  importance: f.importance,
  inMantua: `${f.inMantua.reflected}: ${f.inMantua.detail}`,
  sources: f.sources.map((s) => ({
    outlet: s.outlet,
    tier: s.tier,
    url: s.url,
    publishedMs: s.publishedMs,
  })),
});

/**
 * @param db the Drizzle client
 * @param contractId the YES contract
 * @param side yes, or no (the other outcome token)
 * @param asOf unix ms
 * @returns the input, the generated thesis (or why it was refused) and its key; null when the contract is unknown
 */
export async function generateThesisAt(
  db: DB,
  contractId: string,
  side: "yes" | "no",
  asOf: number,
  opts: AssessOpts = {},
) {
  const d = await assessDetailed(db, contractId, side, asOf, opts);
  if (!d) return null;
  const findings = (await latestFindings(db, [d.assessment.gameId], asOf)).map(evidenceOf);
  const input: ThesisInput = {
    assessment: d.assessment,
    facts: d.facts,
    detail: detailOf(d),
    findings,
  };
  return { input, generated: generateThesis(input), key: keyOf(input) };
}

/**
 * @param db the Drizzle client
 * @param now unix ms
 * @param opts `record: false` generates without writing
 * @returns what the run generated, recorded, refused and invalidated
 */
export async function runTheses(db: DB, now: number, opts: AssessOpts & { record?: boolean } = {}) {
  const record = opts.record ?? true;
  const costs = opts.costs ?? (await costModelFromDb(db));
  const theses: Thesis[] = [];
  const recorded: { contractId: string; version: number; changed: string[] }[] = [];
  const refused: { contractId: string; reason: string }[] = [];
  const invalidated: string[] = [];
  const calls: Record<string, number> = { Actionable: 0, Investigate: 0, Wait: 0, Pass: 0 };
  // Task 026: the paper portfolio's risk policy responses, read once for the run
  const responses = opts.responses ?? (await riskResponsesAt(db, "paper", now));
  for (const id of (await slateScope(db, now)).contractIds) {
    const g = await generateThesisAt(db, id, "yes", now, { ...opts, costs, responses });
    if (!g) continue;
    const a = g.input.assessment;
    calls[a.call] = (calls[a.call] ?? 0) + 1;
    if (a.asOf >= a.kickoffMs) continue;
    if (a.call === "Pass") {
      const state = record ? ((await stateOf(db, id, "yes"))?.state ?? null) : null;
      if (state === "draft" || state === "active") {
        await moveTo(db, id, "yes", "invalidated", now, { reasons: a.reasons });
        invalidated.push(id);
      }
      continue;
    }
    if (!g.generated.ok) {
      refused.push({ contractId: id, reason: g.generated.reason });
      continue;
    }
    theses.push(g.generated.thesis);
    const r = record ? await recordThesis(db, g.generated.thesis, g.key) : null;
    if (r)
      recorded.push({ contractId: id, version: r.version, changed: r.changes.map((c) => c.field) });
  }
  return { at: now, calls, theses, recorded, refused, invalidated };
}

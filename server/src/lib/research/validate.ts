/**
 * Task 030 — agent proposals to finding drafts. The agent proposes a
 * claim, a type and the records it rests on with an excerpt of each; the
 * runtime decides everything else. A proposal is rejected, with every
 * reason, when it cites a record not retrieved in this run, an excerpt
 * that is not verbatim or too long, a claim its excerpts do not support,
 * a name entity linking could not confirm, or no linked game, team or
 * player. Entities, times and tiers come from the records, never from
 * the agent.
 */

import { excerptProblem, wordCount } from "./excerpt.ts";
import { claimProblems } from "./faithful.ts";
import { link, normName, type Crosswalk } from "./linking.ts";
import type { Proposal } from "./agent/output.ts";
import { statusClass } from "./status.ts";
import type { CanonicalGame } from "../odds/schedule.ts";
import type { Entities, FindingSource, FindingType, SourceRecord } from "./types.ts";

export interface Draft {
  claim: string;
  type: FindingType;
  entities: Entities;
  sources: FindingSource[];
  publishedMs: number;
  retrievedMs: number;
  statusClass: string | null;
  sourceId: string;
  /** Key of an earlier finding this one retracts. */
  retracts: string | null;
}
export interface Rejected {
  claim: string;
  reasons: string[];
}

const union = (xs: string[][]): string[] => [...new Set(xs.flat())].sort();

/**
 * @param p one proposal
 * @param records the records retrieved in this run, by id
 * @param cw roster crosswalk
 * @param games canonical schedule
 * @param suspicious records whose text looked like an instruction
 */
export function validateProposal(
  p: Proposal,
  records: ReadonlyMap<string, SourceRecord>,
  cw: Crosswalk,
  games: readonly CanonicalGame[],
  suspicious: ReadonlySet<string> = new Set(),
): { ok: true; draft: Draft } | { ok: false; rejected: Rejected } {
  const reasons: string[] = [];
  if (/(?<!\b[A-Z]|\bJr|\bSr|\bvs|\bSt)[.!?]\s+\S/.test(p.claim.trim()))
    reasons.push("the claim is more than one sentence");
  if (wordCount(p.claim) > 40) reasons.push("the claim is longer than 40 words");
  const used: SourceRecord[] = [];
  const sources: FindingSource[] = [];
  for (const c of p.citations) {
    const r = records.get(c.recordId);
    if (!r) {
      reasons.push(`record ${c.recordId} was not retrieved in this run`);
      continue;
    }
    if (suspicious.has(r.id))
      reasons.push(`${c.recordId} contains instruction-like text and may not be cited`);
    const why = excerptProblem(c.excerpt, r.text);
    if (why) reasons.push(`${c.recordId}: ${why}`);
    used.push(r);
    sources.push({
      recordId: r.id,
      sourceId: r.sourceId,
      url: r.url,
      outlet: r.outlet,
      tier: r.tier,
      publishedMs: r.publishedMs,
      excerpt: c.excerpt,
    });
  }
  if (used.length === 0) reasons.push("the proposal cites no record");
  const sourceIds = [...new Set(used.map((r) => r.sourceId))];
  if (sourceIds.length > 1) reasons.push("a finding rests on one source; cite others separately");
  // Attribution ("ESPN reports…") may name the outlet; nothing else beyond the excerpts.
  const outlets = used.map((r) => r.outlet);
  reasons.push(...claimProblems(p.claim, [...sources.map((s) => s.excerpt), ...outlets]));
  const links = used.map((r) => link(r, cw, games));
  const unconfirmed = links.flatMap((l) => l.unconfirmed);
  const claimNorm = normName(p.claim);
  for (const n of unconfirmed)
    if (claimNorm.includes(normName(n)))
      reasons.push(`"${n}" could not be linked to one player; the link needs confirmation`);
  const entities: Entities = {
    gameIds: union(links.map((l) => l.entities.gameIds)),
    teamKeys: union(links.map((l) => l.entities.teamKeys)),
    playerIds: union(links.map((l) => l.entities.playerIds)),
  };
  if (entities.playerIds.length + entities.teamKeys.length === 0)
    reasons.push("no team or player could be linked");
  if (reasons.length > 0) return { ok: false, rejected: { claim: p.claim, reasons } };
  return {
    ok: true,
    draft: {
      claim: p.claim.trim(),
      type: p.type,
      entities,
      sources,
      publishedMs: Math.min(...used.map((r) => r.publishedMs)),
      retrievedMs: Math.max(...used.map((r) => r.retrievedMs)),
      statusClass: statusClass(p.claim),
      sourceId: sourceIds[0] ?? "",
      retracts: p.retracts ?? null,
    },
  };
}

/**
 * Task 012 (D-164) — the owner's review queue, grouped by wording
 * template: each template's text, its market kind, the reasons, how many
 * contracts and games it covers, and one contract's raw wording verbatim.
 * Approving a template is the owner's decision, recorded in `templates.ts`;
 * this read only shows the queue.
 */

import { and, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueContractMappings, venueContracts } from "../../db/schema/venue-data-contracts.ts";

/**
 * The review queue for a venue.
 * @param db the Drizzle client
 * @param venue the venue id
 */
export async function reviewQueueByTemplate(db: DB, venue: string) {
  const rows = await db
    .select({ m: venueContractMappings, c: venueContracts })
    .from(venueContractMappings)
    .innerJoin(
      venueContracts,
      and(
        eq(venueContracts.venue, venueContractMappings.venue),
        eq(venueContracts.contractId, venueContractMappings.contractId),
      ),
    )
    .where(and(eq(venueContractMappings.venue, venue), eq(venueContractMappings.status, "review")));
  const groups = new Map<
    string,
    {
      templateId: string;
      marketKind: string;
      template: string;
      reasons: Set<string>;
      contracts: number;
      games: Set<string>;
      example: string;
    }
  >();
  for (const { m, c } of rows) {
    const g = groups.get(m.templateId) ?? {
      templateId: m.templateId,
      marketKind: c.marketKind,
      template: m.template,
      reasons: new Set<string>(),
      contracts: 0,
      games: new Set<string>(),
      example: c.rawWording,
    };
    for (const r of m.reasons as string[]) g.reasons.add(r);
    g.contracts += 1;
    if (m.canonicalGameId) g.games.add(m.canonicalGameId);
    groups.set(m.templateId, g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, reasons: [...g.reasons].sort(), games: [...g.games].sort() }))
    .sort((a, b) => b.contracts - a.contracts);
}

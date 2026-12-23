import { and, desc, eq, isNotNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { eventRevisions as revisions } from "../../db/schema/event-revisions.ts";
import { eventLineHistory as lines } from "../../db/schema/event-lines.ts";

// Strict replay requires both clocks. SQL comparisons exclude legacy NULL
// availability and retain database precision before conversion to JS dates.
// IDs are immutable revision identifiers, including when observations tie.
export async function eventAt(db: Pick<DB, "select">, eventId: string, at: Date) {
  if (!Number.isFinite(at.getTime())) return null;
  const rows = await db
    .select()
    .from(revisions)
    .where(
      and(
        eq(revisions.eventId, eventId),
        lte(revisions.observedAt, at),
        lte(revisions.availableAt, at),
      ),
    )
    .orderBy(desc(revisions.observedAt), desc(revisions.id))
    .limit(1);
  return rows.at(0) ?? null;
}

export interface LineIdentity {
  provider: string;
  leagueSlug: string;
  providerEventId: string;
  book: string;
  kind: "open" | "current";
}

export async function lineAt(db: Pick<DB, "select">, key: LineIdentity, at: Date) {
  if (!Number.isFinite(at.getTime())) return null;
  const rows = await db
    .select()
    .from(lines)
    .where(
      and(
        eq(lines.provider, key.provider),
        eq(lines.leagueSlug, key.leagueSlug),
        eq(lines.providerEventId, key.providerEventId),
        eq(lines.book, key.book),
        eq(lines.kind, key.kind),
        lte(lines.readAt, at),
        lte(lines.availableAt, at),
        isNotNull(lines.contentHash),
      ),
    )
    .orderBy(desc(lines.readAt), desc(lines.id))
    .limit(1);
  return rows.at(0) ?? null;
}

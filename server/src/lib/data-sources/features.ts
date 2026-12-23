import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, leagues } from "../../db/schema/markets.ts";
import { registryLeague } from "../schedule/registry.ts";
import { lineContentHash } from "../schedule/line-history.ts";
import { eventContentHash } from "../sports/event-revisions.ts";
import { eventAt, lineAt, type LineIdentity } from "./history-at.ts";
import { featureSource, type FeaturePurpose } from "./feature-rights.ts";

const definition = Object.freeze({
  version: "pregame-moneyline-v1",
  join: "same provider, league, game and kickoff; latest observed and available by cutoff; highest ID breaks observation ties",
  pricesBps: "vig-removed book shares in home, away, optional draw order; sum 10000",
  leadMs: "scheduled kickoff minus cutoff",
  lineAgeMs: "cutoff minus time read; age of stored observation, not feed health",
});
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export interface FeatureRequest extends LineIdentity {
  asOf: Date;
}

function lineage(id: number, hash: string, observed: Date, available: Date) {
  return { id, hash, observedAt: observed.toISOString(), availableAt: available.toISOString() };
}

// Only identity comes from the current events row. Never read its score, start or line.
// A missing revision aborts the batch so that replay cannot silently shrink a cohort.
async function materializeOne(db: Pick<DB, "select">, key: FeatureRequest, source: string) {
  const { provider, leagueSlug, providerEventId, book, kind, asOf } = key;
  const league = registryLeague(leagueSlug);
  if (
    !league ||
    !Number.isFinite(asOf.getTime()) ||
    !providerEventId ||
    !book ||
    !["current", "open"].includes(kind)
  )
    throw new Error("Invalid feature key");
  const identities = await db
    .select({ id: events.id })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(
        eq(events.provider, provider),
        eq(events.providerEventId, providerEventId),
        eq(leagues.slug, leagueSlug),
      ),
    );
  const identity = identities.at(0);
  if (!identity || identities.length !== 1) throw new Error("Unknown event identity");
  const event = await eventAt(db, identity.id, asOf);
  const line = await lineAt(db, key, asOf);
  if (!event?.availableAt || !line?.availableAt || !line.contentHash)
    throw new Error("Incomplete point-in-time history");
  if (
    event.provider !== provider ||
    eventContentHash(event) !== event.contentHash ||
    lineContentHash(line) !== line.contentHash
  )
    throw new Error("History identity or hash mismatch");
  if (
    event.status !== "scheduled" ||
    event.startsAt <= asOf ||
    event.startsAt.getTime() !== line.startsAt.getTime() ||
    (event.sourceTime && event.sourceTime > asOf)
  )
    throw new Error("Ineligible kickoff or event state");
  const pricesBps = [line.homeBps, line.awayBps];
  if (line.drawBps !== null) pricesBps.push(line.drawBps);
  if (
    (line.drawBps !== null) !== (league.sportId === "soccer") ||
    pricesBps.some((p) => !Number.isInteger(p) || p <= 0 || p >= 10000) ||
    pricesBps.reduce((a, b) => a + b, 0) !== 10000
  )
    throw new Error("Invalid moneyline outcomes");
  return {
    source,
    provider,
    league: leagueSlug,
    eventId: identity.id,
    providerEventId,
    book,
    kind,
    asOf: asOf.toISOString(),
    kickoff: event.startsAt.toISOString(),
    event: lineage(event.id, event.contentHash, event.observedAt, event.availableAt),
    line: lineage(line.id, line.contentHash, line.readAt, line.availableAt),
    pricesBps,
    leadMs: event.startsAt.getTime() - asOf.getTime(),
    lineAgeMs: asOf.getTime() - line.readAt.getTime(),
  };
}

export type FeatureRow = Awaited<ReturnType<typeof materializeOne>>;

/** On-demand materialization from migration 0091. No vendor payloads or persistent cache. */
export async function materializeFeatures(
  db: Pick<DB, "transaction">,
  requests: readonly FeatureRequest[],
  purpose: FeaturePurpose,
) {
  if (!requests.length) throw new Error("Empty feature batch");
  const keys = requests
    .map(({ provider, leagueSlug, providerEventId, book, kind, asOf }) => {
      const source = featureSource(provider, leagueSlug, purpose);
      const key = {
        provider,
        leagueSlug,
        providerEventId,
        book,
        kind,
        asOf: new Date(asOf.getTime()),
      };
      return { key, source, order: JSON.stringify(key) };
    })
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  if (new Set(keys.map((k) => k.order)).size !== keys.length)
    throw new Error("Duplicate feature key");
  return db.transaction(
    async (tx) => {
      const rows: FeatureRow[] = [];
      for (const { key, source } of keys) rows.push(await materializeOne(tx, key, source));
      const manifest = { definition, purpose, rows };
      return { ...manifest, datasetHash: digest(manifest) };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export type FeatureDataset = Awaited<ReturnType<typeof materializeFeatures>>;

/** Recheck authorization at consumption. A checksum detects drift, not authenticity. */
export function verifyEvaluationDataset(dataset: FeatureDataset) {
  const { purpose, rows, datasetHash } = dataset;
  if (
    purpose !== "evaluation" ||
    !rows.length ||
    JSON.stringify(dataset.definition) !== JSON.stringify(definition) ||
    digest({ definition, purpose, rows }) !== datasetHash
  )
    throw new Error("Invalid evaluation manifest");
  for (const row of rows) {
    if (featureSource(row.provider, row.league, purpose) !== row.source)
      throw new Error("Feature source changed");
  }
}

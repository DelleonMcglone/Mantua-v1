import { z } from "zod";
import { getDataSource } from "./registry.ts";
import { permissionFor } from "./rights-registry.ts";

const count = z.number().int().nonnegative();
const id = z.string().trim().min(1);
const feed = z
  .object({
    // All costs in USD cents for the entire comparison window.
    costs: z
      .object({
        licence: count.nullable(),
        usage: count.nullable(),
        operations: count.nullable(),
        integration: count.nullable(),
      })
      .strict(),
    polls: z.array(z.object({ at: count, ok: z.boolean() }).strict()),
    finals: z.array(z.object({ event: id, received: count, home: count, away: count }).strict()),
  })
  .strict();
const windowSchema = z
  .object({
    polls: z.array(count).min(1),
    expected: z.array(z.object({ event: id, finalAt: count }).strict()).min(1),
    incumbent: feed,
    candidate: feed,
  })
  .strict();

function profile(source: string, league: string) {
  const entry = getDataSource(source);
  if (!entry || !entry.leagues.includes(league))
    throw new Error("Unknown source or unsupported league");
  return {
    source,
    licence: entry.licence,
    commercial: entry.commercial,
    upstream: entry.upstream ?? null,
    cost: entry.cost,
    storage: permissionFor(source, "ingest_store"),
    evaluation: permissionFor(source, "evaluation"),
    settlement: permissionFor(source, "settlement"),
  };
}

function unique(keys: readonly unknown[]) {
  if (new Set(keys).size !== keys.length) throw new Error("Duplicate observation key");
}

function compare(input: unknown) {
  const data = windowSchema.parse(input);
  unique(data.polls);
  unique(data.expected.map((e) => e.event));
  const expected = new Map(data.expected.map((e) => [e.event, e.finalAt]));
  const polls = new Set(data.polls);
  function summarize(f: z.infer<typeof feed>) {
    unique(f.polls.map((p) => p.at));
    if (f.polls.some((p) => !polls.has(p.at))) throw new Error("Unexpected poll");
    const latest = new Map<string, { score: string; received: number }>();
    const corrected = new Set<string>();
    const latency: number[] = [];
    for (const row of [...f.finals].sort((a, b) => a.received - b.received)) {
      const start = expected.get(row.event);
      if (start === undefined || row.received < start)
        throw new Error("Unexpected or premature final");
      const prior = latest.get(row.event);
      const score = JSON.stringify([row.home, row.away]);
      if (prior?.received === row.received) throw new Error("Ambiguous revision");
      if (!prior) latency.push(row.received - start);
      else if (prior.score !== score) corrected.add(row.event);
      latest.set(row.event, { score, received: row.received });
    }
    latency.sort((a, b) => a - b);
    const costs = Object.values(f.costs);
    const total = costs.reduce<number>((a, b) => a + (b ?? 0), 0);
    if (!Number.isSafeInteger(total)) throw new Error("Cost overflow");
    return {
      latest,
      metrics: {
        observed: latest.size,
        completeness: latest.size / expected.size,
        p95FirstFinalMs: latency[Math.ceil(latency.length * 0.95) - 1] ?? null,
        correctedEvents: corrected.size,
        correctionRate: latest.size ? corrected.size / latest.size : null,
        reliability: f.polls.filter((p) => p.ok).length / polls.size,
        missingPolls: polls.size - f.polls.length,
        costsUsdCents: f.costs,
        totalUsdCents: costs.includes(null) ? null : total,
      },
    };
  }
  const a = summarize(data.incumbent),
    b = summarize(data.candidate);
  let paired = 0,
    disagreements = 0;
  for (const [event, row] of a.latest) {
    const other = b.latest.get(event);
    if (!other) continue;
    paired++;
    if (other.score !== row.score) disagreements++;
  }
  return {
    expected: expected.size,
    scheduledPolls: polls.size,
    incumbent: a.metrics,
    candidate: b.metrics,
    paired,
    disagreements,
    // Matching scores cannot establish independent upstream provenance.
    independentCorroboration: "unverified",
    replacementAuthorized: false,
  };
}

/** Read only after both sources clear the exact uses. Never change the provider chain. */
export function providerShadow(
  league: string,
  incumbent: string,
  candidate: string,
  read: () => unknown,
) {
  if (incumbent === candidate) throw new Error("Distinct providers required");
  const sources = [profile(incumbent, league), profile(candidate, league)];
  const blocked = sources.some((p) => p.storage !== "authorized" || p.evaluation !== "authorized");
  return { league, sources, blocked, comparison: blocked ? null : compare(read()) };
}

export function syntheticWindow() {
  const base = {
    costs: { licence: 100, usage: 20, operations: 30, integration: 50 },
    polls: [
      { at: 100, ok: true },
      { at: 200, ok: false },
    ],
    finals: [
      { event: "a", received: 180, home: 2, away: 1 },
      { event: "a", received: 110, home: 1, away: 1 },
    ],
  };
  return {
    polls: [100, 200, 300],
    expected: [
      { event: "a", finalAt: 100 },
      { event: "b", finalAt: 200 },
    ],
    incumbent: base,
    candidate: {
      ...base,
      costs: { ...base.costs, licence: null },
      polls: [
        { at: 100, ok: true },
        { at: 200, ok: true },
        { at: 300, ok: true },
      ],
      finals: [
        { event: "a", received: 120, home: 1, away: 1 },
        { event: "b", received: 230, home: 0, away: 1 },
      ],
    },
  };
}

export function syntheticShadow() {
  return compare(syntheticWindow());
}

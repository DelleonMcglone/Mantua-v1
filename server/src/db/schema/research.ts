import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 030 — research agents (migration 0054). Runs with their pinned
 * model and prompt versions; the records read (metadata, a short excerpt
 * and a content hash, never the text); findings by key and version;
 * conflicts; summaries; and the rule actions. All insert-only.
 */
const at = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const recordedAt = () => timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow();

export const researchRuns = pgTable("research_runs", {
  id: varchar("id", { length: 40 }).primaryKey(),
  startedAt: at("started_at").notNull(),
  finishedAt: at("finished_at").notNull(),
  asOf: at("as_of").notNull(),
  scope: jsonb("scope").notNull(),
  model: varchar("model", { length: 64 }).notNull(),
  promptVersion: varchar("prompt_version", { length: 40 }).notNull(),
  summaryPromptVersion: varchar("summary_prompt_version", { length: 40 }).notNull(),
  sourcesVersion: integer("sources_version").notNull(),
  rulesVersion: integer("rules_version").notNull(),
  budget: jsonb("budget").notNull(),
  usage: jsonb("usage").notNull(),
  status: varchar("status", { length: 20 }).notNull(),
  detail: text("detail").notNull(),
  proposals: integer("proposals").notNull(),
  accepted: integer("accepted").notNull(),
  rejected: jsonb("rejected").notNull(),
  recordedAt: recordedAt(),
});

export const researchRecords = pgTable(
  "research_records",
  {
    id: serial("id").primaryKey(),
    recordId: varchar("record_id", { length: 200 }).notNull(),
    revision: varchar("revision", { length: 200 }).notNull(),
    runId: varchar("run_id", { length: 40 }).notNull(),
    sourceId: varchar("source_id", { length: 40 }).notNull(),
    feed: varchar("feed", { length: 40 }).notNull(),
    url: text("url"),
    outlet: varchar("outlet", { length: 80 }).notNull(),
    tier: varchar("tier", { length: 16 }).notNull(),
    publishedAt: at("published_at").notNull(),
    retrievedAt: at("retrieved_at").notNull(),
    status: varchar("status", { length: 40 }),
    excerpt: varchar("excerpt", { length: 300 }).notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    paywalled: boolean("paywalled").notNull(),
    suspicious: boolean("suspicious").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [uniqueIndex("research_records_revision").on(t.recordId, t.revision)],
);

export const researchFindings = pgTable(
  "research_findings",
  {
    id: serial("id").primaryKey(),
    key: varchar("key", { length: 20 }).notNull(),
    version: integer("version").notNull(),
    runId: varchar("run_id", { length: 40 }).notNull(),
    status: varchar("status", { length: 12 }).notNull(),
    claim: text("claim").notNull(),
    type: varchar("type", { length: 16 }).notNull(),
    entities: jsonb("entities").notNull(),
    publishedAt: at("published_at").notNull(),
    retrievedAt: at("retrieved_at").notNull(),
    sources: jsonb("sources").notNull(),
    statusClass: varchar("status_class", { length: 20 }),
    importance: varchar("importance", { length: 8 }).notNull(),
    inMantua: jsonb("in_mantua").notNull(),
    priced: jsonb("priced").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [uniqueIndex("research_findings_version").on(t.key, t.version)],
);

export const researchConflicts = pgTable(
  "research_conflicts",
  {
    id: serial("id").primaryKey(),
    runId: varchar("run_id", { length: 40 }).notNull(),
    keyA: varchar("key_a", { length: 20 }).notNull(),
    versionA: integer("version_a").notNull(),
    keyB: varchar("key_b", { length: 20 }).notNull(),
    versionB: integer("version_b").notNull(),
    playerId: varchar("player_id", { length: 20 }).notNull(),
    gameId: varchar("game_id", { length: 32 }).notNull(),
    status: varchar("status", { length: 12 }).notNull(),
    preferred: varchar("preferred", { length: 20 }),
    why: text("why").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [index("research_conflicts_game").on(t.gameId, t.id)],
);

export const researchSummaries = pgTable("research_summaries", {
  id: serial("id").primaryKey(),
  runId: varchar("run_id", { length: 40 }).notNull(),
  kind: varchar("kind", { length: 8 }).notNull(),
  gameIds: jsonb("game_ids").notNull(),
  writer: varchar("writer", { length: 10 }).notNull(),
  model: varchar("model", { length: 64 }),
  promptVersion: varchar("prompt_version", { length: 40 }).notNull(),
  sentences: jsonb("sentences").notNull(),
  rejected: jsonb("rejected").notNull(),
  recordedAt: recordedAt(),
});

export const researchActions = pgTable(
  "research_actions",
  {
    id: serial("id").primaryKey(),
    runId: varchar("run_id", { length: 40 }).notNull(),
    rule: varchar("rule", { length: 4 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    findingKey: varchar("finding_key", { length: 20 }).notNull(),
    gameId: varchar("game_id", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }),
    side: varchar("side", { length: 4 }),
    detail: jsonb("detail").notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [index("research_actions_game").on(t.gameId, t.id)],
);
